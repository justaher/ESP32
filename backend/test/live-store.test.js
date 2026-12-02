// Chế độ listener (server.js bật mặc định): cùng kết quả với truy vấn trực tiếp nhưng không tốn lượt đọc.
import test from "node:test";
import assert from "node:assert/strict";
import { firestoreStore } from "../src/store.js";
import { localDay } from "../src/domain.js";
import { fakeFirestore } from "./fake-firestore.js";

const th = { minVoltage: 200, maxVoltage: 250, maxCurrent: 25, maxTemperature: 70 };
const DEVICES = [
  { id: "main-cabinet", cabinetId: "cabinet-main", name: "Tủ tổng", type: "power", ratedPowerW: 830, thresholds: th },
  { id: "esp32-node-01", cabinetId: "cabinet-1", name: "Tủ tầng 1", type: "power", ratedPowerW: 180, thresholds: th },
];
const settle = () => new Promise((r) => setImmediate(r));
let k = 0;
const sample = (deviceId, voltage = 228, relays = [true, false, false, false]) => ({
  sampleId: "s" + ++k,
  deviceId,
  timestamp: new Date(Date.now() - 300000 + k * 5000).toISOString(),
  voltage,
  current: 0.3,
  powerW: 60,
  energyKwh: 10 + k * 0.0001,
  relays,
});

async function setup() {
  const db = fakeFirestore();
  for (const d of DEVICES) await db.collection("devices").doc(d.id).set(d);
  const direct = firestoreStore(db);
  const live = firestoreStore(db, { live: true });
  live.snapshot(localDay()); // đăng ký listener điện năng của tháng
  await settle();
  return { db, direct, live };
}

test("live store: bootstrap, devices, relay commands and the sweep read nothing from Firestore", async (t) => {
  const { db, direct, live } = await setup();
  t.after(() => live.close());
  for (let i = 0; i < 3; i++) {
    await live.ingest(sample("esp32-node-01"), DEVICES[1]);
    await live.ingest(sample("main-cabinet"), DEVICES[0]);
  }
  await live.setRelayCommand("esp32-node-01", 1, true);
  await settle();
  const today = localDay();
  const before = db.stats.reads;
  const snap = await live.snapshot(today);
  const devices = await live.listDevices();
  const device = await live.getDevice("esp32-node-01");
  const commands = await live.listRelayCommands("esp32-node-01");
  const running = await live.selfTestRunning("esp32-node-01");
  await live.sweep();
  assert.equal(db.stats.reads, before, "không có lượt đọc nào");
  assert.equal(devices.length, 2);
  assert.equal(device.id, "esp32-node-01");
  assert.deepEqual(commands.map((c) => [c.channel, c.state]), [[1, true]]);
  assert.equal(running, false);
  assert.deepEqual(snap, await direct.snapshot(today), "cùng dữ liệu với truy vấn trực tiếp");
  assert.deepEqual(await live.listRelayCommands("main-cabinet"), []);
});

test("live store: relay state reads only pending commands and skips unchanged repeats", async (t) => {
  const { db, live } = await setup();
  t.after(() => live.close());
  const off = [false, false, false, false];
  await live.updateRelayState("esp32-node-01", off);
  await settle();
  let r = db.stats.reads;
  let w = db.stats.writes;
  await live.updateRelayState("esp32-node-01", off);
  assert.equal(db.stats.reads - r, 0, "không có lệnh chờ: không đọc");
  assert.equal(db.stats.writes - w, 0, "cùng trạng thái trong 60 s: không ghi lại");

  await live.setRelayCommand("esp32-node-01", 2, true);
  await settle();
  r = db.stats.reads;
  await live.updateRelayState("esp32-node-01", [false, false, true, false]);
  assert.equal(db.stats.reads - r, 1, "chỉ đọc đúng lệnh đang chờ (kênh 2)");
  assert.equal(db.data.has("relayCommands/esp32-node-01_2"), false, "lệnh đã thực hiện được xoá");
  assert.deepEqual(db.data.get("relayStates/esp32-node-01").relays, [false, false, true, false]);
});

test("live store: an ongoing fault refreshes the incident at most once a minute", async (t) => {
  const { db, live } = await setup();
  t.after(() => live.close());
  await live.ingest(sample("esp32-node-01"), DEVICES[1]);
  for (let i = 0; i < 4; i++) await live.ingest(sample("esp32-node-01", 262), DEVICES[1]);
  const incidents = [...db.data.entries()].filter(([p, v]) => p.startsWith("incidents/") && v.code === "overvoltage");
  assert.equal(incidents.length, 1);
  const [, inc] = incidents[0];
  assert.equal(inc.lastSeenAt, inc.createdAt, "không ghi lại lastSeenAt mỗi mẫu");
  const state = db.data.get("deviceStates/esp32-node-01");
  assert.equal(state.active.overvoltage, incidents[0][0].split("/")[1]);
  assert.ok(state.activeSeen.overvoltage.at);

  await live.ingest(sample("esp32-node-01", 228), DEVICES[1]);
  const after = db.data.get(incidents[0][0]);
  assert.equal(after.active, false, "hết lỗi thì sự cố khôi phục");
  assert.equal(db.data.get("deviceStates/esp32-node-01").activeSeen.overvoltage, undefined);
});

test("live store: energy for past days is cached, today comes from the listener", async (t) => {
  const { db, live } = await setup();
  t.after(() => live.close());
  const today = localDay();
  const yesterday = new Date(Date.parse(today + "T00:00:00Z") - 86400000).toISOString().slice(0, 10);
  const row = (date, kwh) => ({ deviceId: "esp32-node-01", cabinetId: "cabinet-1", date, kwh, coverageSeconds: 60 });
  await db.collection("energyDaily").doc("esp32-node-01_" + yesterday).set(row(yesterday, 1.5));
  await db.collection("energyDaily").doc("esp32-node-01_" + today).set(row(today, 0.25));
  await settle();
  const start = new Date(Date.parse(today + "T00:00:00Z") - 6 * 86400000).toISOString().slice(0, 10);
  const first = await live.energy(start, today);
  const r = db.stats.reads;
  const second = await live.energy(start, today);
  assert.equal(db.stats.reads, r, "lần hỏi lại trong 10 phút không đọc Firestore");
  const sum = (rows) => rows.reduce((s, x) => s + x.kwh, 0);
  // Tháng mới bắt đầu hôm nay thì listener tháng chưa có hôm qua: vẫn đúng vì hôm qua đi qua truy vấn.
  assert.equal(sum(first), 1.75);
  assert.deepEqual(second, first);
});
