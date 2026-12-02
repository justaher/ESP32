import test from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../src/app.js";
import { firestoreStore } from "../src/store.js";
import { fakeFirestore } from "./fake-firestore.js";

const th = { minVoltage: 200, maxVoltage: 250, maxCurrent: 25, maxTemperature: 70 };

test("repair, component and self-test APIs validate input and expose diagnosis data in /api/bootstrap", async (t) => {
  const db = fakeFirestore();
  await db.collection("devices").doc("esp32-node-01").set({ id: "esp32-node-01", cabinetId: "cabinet-1", name: "Tủ tầng 1", type: "power", ratedPowerW: 180, thresholds: th });
  const store = firestoreStore(db);
  const app = createApp({
    store,
    verifyToken: async () => ({ email: "kt@toanha.vn" }),
    accessMode: "registered",
    deviceKeys: {},
  });
  const server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  t.after(() => new Promise((r) => server.close(r)));
  const url = `http://127.0.0.1:${server.address().port}`;
  const call = (method, path, body) =>
    fetch(url + path, {
      method,
      headers: { Authorization: "Bearer x", "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    }).then(async (r) => ({ status: r.status, body: await r.json() }));

  // Thiết bị không thuộc tủ / ghi chú quá ngắn / thao tác lạ -> 400.
  assert.equal((await call("POST", "/api/repairs", { cabinetId: "cabinet-1", actions: [{ tag: "TEC1", action: "repair" }], note: "Sửa sò" })).status, 400);
  assert.equal((await call("POST", "/api/repairs", { cabinetId: "cabinet-1", actions: [], note: "ok" })).status, 400);
  assert.equal((await call("POST", "/api/repairs", { cabinetId: "cabinet-1", actions: [{ tag: "E1", action: "burn" }], note: "Sửa đèn E1" })).status, 400);
  const created = await call("POST", "/api/repairs", { cabinetId: "cabinet-1", actions: [{ tag: "M1", action: "repair", note: "Thay tụ 2 µF" }], note: "Quạt M1 không quay, thay tụ" });
  assert.equal(created.status, 201);
  assert.equal(created.body.repair.actions[0].name, "Quạt M1 220 V 45 W");

  // Tủ chưa có số đo -> không tự kiểm tra được.
  assert.equal((await call("POST", "/api/devices/esp32-node-01/self-test", {})).status, 409);
  assert.equal((await call("POST", "/api/devices/khong-co/self-test", {})).status, 404);

  assert.equal((await call("PATCH", "/api/components/cabinet-1__M1", { model: "KDK 30 cm", serial: "A12" })).status, 200);
  assert.equal((await call("PATCH", "/api/components/cabinet-1__ZZ", { model: "x" })).status, 404);
  assert.equal((await call("PATCH", "/api/components/cabinet-1__M1", { repairCount: 0 })).status, 400);

  const boot = await call("GET", "/api/bootstrap");
  assert.equal(boot.status, 200);
  const m1 = boot.body.components.find((c) => c.id === "cabinet-1__M1");
  assert.equal(m1.repairCount, 1);
  assert.equal(m1.model, "KDK 30 cm");
  assert.equal(m1.status, "verifying");
  assert.equal(boot.body.repairs[0].status, "verifying");
  assert.equal(boot.body.verifying["esp32-node-01"].repairId, created.body.repair.id);
  assert.deepEqual(boot.body.diagnoses["esp32-node-01"].units.map((u) => u.tag), ["E1", "E2", "M1", "M2"]);
  assert.equal(boot.body.diagnoses["esp32-node-01"].canSelfTest, true);

  assert.equal((await call("POST", `/api/repairs/${created.body.repair.id}/cancel`)).status, 200);
  assert.equal((await call("POST", `/api/repairs/${created.body.repair.id}/cancel`)).status, 409);
});
