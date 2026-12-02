import test from "node:test";
import assert from "node:assert/strict";
import { firestoreStore } from "../src/store.js";
import { fakeFirestore } from "./fake-firestore.js";

const th = { minVoltage: 200, maxVoltage: 250, maxCurrent: 25, maxTemperature: 70 };
const DEVICES = [
  { id: "main-cabinet", cabinetId: "cabinet-main", name: "Tủ tổng", type: "power", ratedPowerW: 830, thresholds: th },
  { id: "esp32-node-01", cabinetId: "cabinet-1", name: "Tủ tầng 1", type: "power", ratedPowerW: 180, thresholds: th },
];
const U = 228;
const tan = (pf) => Math.tan(Math.acos(pf));
// Tủ tầng 1: nền 10 W, E1/E2 20 W, M1/M2 45 W PF 0,8.
function db1Sample(k, relays, { deadE2 = false } = {}) {
  let p = 10,
    q = 10 * tan(0.6);
  [[20, 0], [20, 0], [45, 45 * tan(0.8)], [45, 45 * tan(0.8)]].forEach(([lp, lq], i) => {
    if (relays[i] && !(i === 1 && deadE2)) {
      p += lp;
      q += lq;
    }
  });
  return {
    sampleId: "s" + k,
    deviceId: "esp32-node-01",
    timestamp: new Date(Date.now() - 600000 + k * 5000).toISOString(),
    voltage: U,
    current: Math.hypot(p, q) / U,
    powerW: p,
    energyKwh: 10 + k * 0.0001,
    relays,
  };
}
async function setup() {
  const db = fakeFirestore();
  for (const d of DEVICES) await db.collection("devices").doc(d.id).set(d);
  const store = firestoreStore(db);
  return { db, store, dev: DEVICES[1] };
}
const docs = (db, col) => [...db.data.entries()].filter(([p]) => p.startsWith(col + "/")).map(([p, v]) => ({ id: p.split("/")[1], ...v }));

test("end to end: dead lamp -> incident with suspects -> repair (replace E2) -> verified -> incidents auto-closed, counters updated", async () => {
  const { db, store, dev } = await setup();
  const E1 = [true, false, false, false];
  const E12 = [true, true, false, false];
  let k = 0;
  const send = (relays, opt) => store.ingest(db1Sample(k++, relays, opt), dev);
  await send([false, false, false, false]);
  await send(E1);
  await send(E1);
  await send(E12, { deadE2: true });
  await send(E12, { deadE2: true });
  let inc = docs(db, "incidents").find((i) => i.code === "unit_dead_E2");
  assert.ok(inc, "có sự cố E2");
  assert.equal(inc.active, true);
  assert.equal(inc.suspects[0].tag, "E2");
  assert.ok(inc.reading.powerW > 0, "lưu thông số lúc sự cố");

  // Đội sửa chữa thay bóng E2 và ghi phiếu.
  const { repair } = await store.createRepair(
    { cabinetId: "cabinet-1", actions: [{ tag: "E2", action: "replace", model: "LED 20 W", serial: "SN-1" }], note: "Thay bóng E2 bị cháy" },
    "kt@toanha.vn",
  );
  assert.equal(repair.status, "verifying");
  assert.deepEqual(repair.incidentIds, [inc.id]);
  let comp = (await store.listComponents()).find((c) => c.id === "cabinet-1__E2");
  assert.equal(comp.repairCount, 1);
  assert.equal(comp.replaceCount, 1);
  assert.equal(comp.model, "LED 20 W");
  assert.equal(comp.status, "verifying");

  // Bóng mới sáng ngay: tổng công suất lại khớp chữ ký -> hết lỗi, chưa đủ 3 mẫu thì chưa đạt.
  await send(E12);
  assert.equal(docs(db, "repairs")[0].status, "verifying");
  await send(E12);
  // Tắt E2: bậc nhảy 20 W được học lại làm chữ ký của bóng mới; đủ 3 mẫu bình thường -> phiếu đạt.
  await send(E1);
  await send(E1);
  await send(E1);
  const rep = docs(db, "repairs").find((r) => r.id === repair.id);
  assert.equal(rep.status, "done");
  assert.ok(rep.after["esp32-node-01"].powerW >= 30);
  assert.equal(docs(db, "deviceStates").find((s) => s.id === "esp32-node-01").units.E2.sig.p, 20);
  inc = docs(db, "incidents").find((i) => i.id === inc.id);
  assert.equal(inc.active, false);
  assert.equal(inc.status, "resolved");
  assert.equal(inc.autoResolved, true);
  assert.ok(inc.recoveredReading.powerW > 40, "lưu thông số khi chạy lại");
  comp = (await store.listComponents()).find((c) => c.id === "cabinet-1__E2");
  assert.equal(comp.status, "ok");
  assert.equal(comp.repairCount, 1);
});

test("a repair at the main cabinet waits for every cabinet; offline incidents get suspects from the sweep", async () => {
  const { db, store } = await setup();
  const old = new Date(Date.now() - 120000).toISOString();
  await db.collection("readings").doc("main-cabinet").set({ deviceId: "main-cabinet", timestamp: old, receivedAt: new Date().toISOString(), voltage: 228, current: 1, powerW: 200, energyKwh: 1, relays: [false, true, false, false] });
  await db.collection("readings").doc("esp32-node-01").set({ deviceId: "esp32-node-01", timestamp: old, receivedAt: old, voltage: 228, current: 0.5, powerW: 100, energyKwh: 1, relays: [true, true, true, true] });
  await store.sweep();
  const off = docs(db, "incidents").find((i) => i.code === "offline");
  assert.equal(off.deviceId, "esp32-node-01");
  assert.equal(off.suspects[0].tag, "Q0");
  assert.equal(off.suspects[0].cabinetId, "cabinet-main");
  // Sweep lặp lại không tạo trùng.
  await store.sweep();
  assert.equal(docs(db, "incidents").filter((i) => i.code === "offline").length, 1);
  const { repair } = await store.createRepair({ cabinetId: "cabinet-main", actions: [{ tag: "QF1", action: "repair" }], note: "Xử lý rò ở nhánh QF1, đóng lại Q0" }, "kt@x");
  assert.deepEqual(repair.devices.sort(), ["esp32-node-01", "main-cabinet"]);
  assert.deepEqual(repair.incidentIds, [off.id]);
});

test("self-test runs through the store: commands are queued for the master and manual relay commands are refused meanwhile", async () => {
  const { db, store, dev } = await setup();
  await store.ingest(db1Sample(0, [true, true, false, false]), dev);
  const r = await store.startSelfTest(dev, "kt@x");
  assert.equal(r.status, "ok");
  const cmds = docs(db, "relayCommands");
  assert.equal(cmds.length, 4);
  assert.ok(cmds.every((c) => c.state === false && c.source === "self-test"));
  assert.equal(await store.selfTestRunning(dev.id), true);
  assert.equal((await store.startSelfTest(dev, "kt@x")).status, "busy");
  assert.equal((await store.cancelSelfTest(dev, "kt@x")).status, "ok");
  assert.equal(await store.selfTestRunning(dev.id), false);
  // Huỷ: trả lại trạng thái ban đầu (E1, E2 bật).
  const back = docs(db, "relayCommands").sort((a, b) => a.channel - b.channel).map((c) => c.state);
  assert.deepEqual(back, [true, true, false, false]);
  assert.equal(docs(db, "selfTests")[0].status, "cancelled");
});
