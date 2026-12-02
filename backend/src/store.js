import { FieldValue } from "firebase-admin/firestore";
import {
  energyDelta,
  detectedFaults,
  localDay,
  relayCommandExpired,
  relayCommandSettled,
} from "./domain.js";
import { deviceDefinition } from "./registry.js";
import { isDeepStrictEqual } from "node:util";
import { liveView } from "./live.js";
import {
  cabinetModel,
  processSample,
  verifyAdvance,
  startSelfTest,
  selfTestStartCommands,
  selfTestTimeout,
  offlineFault,
  onReplaced,
  thresholdSuspects,
  MAIN_ID,
} from "./diagnosis.js";
import {
  componentId,
  mergeComponents,
  findComponent,
  affectedDeviceIds,
  pickReading,
} from "./components.js";

export const ONLINE_MS = 60000;
// Firestore không nhận undefined: bỏ hết trường undefined trước khi ghi trạng thái/sự cố.
const clean = (o) => JSON.parse(JSON.stringify(o));
const seenAt = (r) => (r ? Date.parse(r.receivedAt || r.timestamp) : NaN);
const isOnline = (r, now = Date.now()) => now - seenAt(r) <= ONLINE_MS;
// Sự cố đang diễn ra: chỉ ghi lại lastSeenAt tối đa 1 lần/phút (trừ khi nội dung/nghi vấn đổi).
const SEEN_REFRESH_MS = 60000;
const faultSig = (f) => (f.suspects ? JSON.stringify([f.message, f.suspects]) : "");
// Điện năng các ngày đã qua gần như không đổi: giữ kết quả truy vấn 10 phút.
const RANGE_TTL_MS = 10 * 60000;
const prevDay = (day) => new Date(Date.parse(day + "T00:00:00Z") - 86400000).toISOString().slice(0, 10);
const docsOf = (view) => view.entries().map(([id, data]) => ({ id, data: () => data }));

/**
 * live = true (server.js): giữ bản sao bộ nhớ bằng onSnapshot cho các collection nhỏ (xem live.js),
 * bootstrap/lệnh relay/quét định kỳ đọc từ đó. live = false (test, script): luôn truy vấn trực tiếp.
 */
export function firestoreStore(db, { live = false, log = console } = {}) {
  const incidents = () => db.collection("incidents");
  const watch = (name, query) => liveView(query, { name, log });
  const views = live
    ? {
        devices: watch("devices", db.collection("devices")),
        readings: watch("readings", db.collection("readings")),
        relayStates: watch("relayStates", db.collection("relayStates")),
        deviceStates: watch("deviceStates", db.collection("deviceStates")),
        relayCommands: watch("relayCommands", db.collection("relayCommands")),
        components: watch("components", db.collection("components")),
        repairs: watch("repairs", db.collection("repairs").orderBy("createdAt", "desc").limit(30)),
        openIncidents: watch("openIncidents", incidents().where("status", "==", "open")),
        recentIncidents: watch("recentIncidents", incidents().orderBy("createdAt", "desc").limit(200)),
      }
    : null;
  const view = (name) => (views?.[name]?.ready ? views[name] : null);
  /** Kết quả truy vấn lấy từ listener nếu sẵn sàng, không thì đọc Firestore. */
  const fromView = async (name, query) => (view(name) ? { docs: docsOf(views[name]) } : query.get());
  // energyDaily của tháng hiện tại (đăng ký lại khi sang tháng mới).
  let energyView = null;
  function monthView(today) {
    if (!live) return null;
    const month = today.slice(0, 7);
    if (energyView?.month !== month) {
      energyView?.view.stop();
      energyView = {
        month,
        view: watch(
          "energyDaily",
          db.collection("energyDaily").where("date", ">=", `${month}-01`).where("date", "<=", `${month}-31`),
        ),
      };
    }
    return energyView.view.ready ? energyView.view : null;
  }
  const rangeCache = new Map();
  const queryRange = async (start, end) =>
    (await db.collection("energyDaily").where("date", ">=", start).where("date", "<=", end).get()).docs.map((d) => d.data());
  const stateRef = (id) => db.collection("deviceStates").doc(id);
  const commandRef = (id, ch) => db.collection("relayCommands").doc(`${id}_${ch}`);
  function writeCommands(tx, deviceId, commands, now) {
    for (const c of commands)
      tx.set(commandRef(deviceId, c.channel), {
        deviceId,
        channel: c.channel,
        state: c.state,
        updatedAt: now,
        source: "self-test",
      });
  }
  const writeTest = (tx, device, test) =>
    tx.set(db.collection("selfTests").doc(`${device.id}_${test.id}`), clean({ ...test, deviceId: device.id, cabinetId: device.cabinetId }));

  return {
    /** Dừng các listener (khi tắt server). */
    close() {
      for (const v of Object.values(views || {})) v.stop();
      energyView?.view.stop();
    },
    async listDevices() {
      const snapshot = await fromView("devices", db.collection("devices"));
      return snapshot.docs
        .map((doc) => deviceDefinition.parse({ ...doc.data(), id: doc.id }))
        .sort((a, b) => a.name.localeCompare(b.name, "vi"));
    },
    async getDevice(id) {
      const v = view("devices");
      if (v?.has(id)) return deviceDefinition.parse({ ...v.get(id), id });
      // Chưa có trong listener (vừa đăng ký, hoặc không dùng listener): đọc thẳng.
      const doc = await db.collection("devices").doc(id).get();
      return doc.exists
        ? deviceDefinition.parse({ ...doc.data(), id: doc.id })
        : null;
    },
    async registerDevice(definition) {
      const data = deviceDefinition.parse(definition);
      const ref = db.collection("devices").doc(data.id);
      return db.runTransaction(async (tx) => {
        const existing = await tx.get(ref);
        if (existing.exists)
          return isDeepStrictEqual(
            deviceDefinition.parse(existing.data()),
            data,
          )
            ? "existing"
            : "conflict";
        tx.set(ref, data);
        return "created";
      });
    },
    async ingest(sample, device) {
      const readingRef = db.collection("readings").doc(sample.deviceId);
      const sampleRef = db
        .collection("telemetry")
        .doc(`${sample.deviceId}_${sample.sampleId}`);
      const sRef = stateRef(sample.deviceId);
      const model = cabinetModel(device.cabinetId);
      return db.runTransaction(async (tx) => {
        const [previous, duplicate, stateDoc] = await tx.getAll(
          readingRef,
          sampleRef,
          sRef,
        );
        if (duplicate.exists) return { accepted: true, duplicate: true };
        const prevData = previous.data();
        const delta = energyDelta(prevData, sample, device.ratedPowerW);
        const { active: storedActive, activeSeen: storedSeen, ...engineState } = stateDoc.data() || {};
        const active = { ...(storedActive || {}) };
        const seen = { ...(storedSeen || {}) };
        const now = new Date().toISOString();
        // Khoanh vùng: học chữ ký tải, phát hiện khối hỏng, bit trạng thái, bước tự kiểm tra.
        const engine = processSample(model, engineState, prevData ?? null, sample);
        const st = engine.state;
        const faults = [
          ...detectedFaults(sample, device.thresholds).map((f) => ({
            ...f,
            suspects: thresholdSuspects(model, st, f.code, sample.relays ?? prevData?.relays),
          })),
          ...engine.faults,
        ];
        // Đang chờ xác nhận sau sửa chữa: đủ 3 mẫu liên tiếp bình thường thì tủ đạt.
        const normal = !faults.length && st.test?.status !== "running";
        const verifyRepairId = st.verify?.repairId;
        const passed = verifyAdvance(st, normal);
        let repairDoc = null,
          openDocs = null;
        if (passed) {
          repairDoc = await tx.get(db.collection("repairs").doc(verifyRepairId));
          openDocs = await tx.get(incidents().where("status", "==", "open"));
        }
        // ----- từ đây chỉ ghi
        const reading = pickReading(sample);
        for (const [code, id] of Object.entries(active)) {
          if (!faults.some((f) => f.code === code)) {
            tx.update(incidents().doc(id), {
              active: false,
              recoveredAt: now,
              recoveredReading: reading,
            });
            delete active[code];
          }
        }
        for (const fault of faults) {
          const sig = faultSig(fault);
          if (active[fault.code]) {
            const last = seen[fault.code];
            if (last?.sig === sig && Date.parse(now) - Date.parse(last.at) < SEEN_REFRESH_MS) continue;
            tx.update(incidents().doc(active[fault.code]), clean({
              lastSeenAt: now,
              ...(fault.suspects ? { suspects: fault.suspects, message: fault.message } : {}),
            }));
            seen[fault.code] = { at: now, sig };
          } else {
            const ref = incidents().doc();
            active[fault.code] = ref.id;
            seen[fault.code] = { at: now, sig };
            tx.set(ref, clean({
              ...fault,
              deviceId: device.id,
              cabinetId: device.cabinetId,
              status: "open",
              active: true,
              createdAt: now,
              lastSeenAt: now,
              recoveredAt: null,
              resolvedAt: null,
              note: null,
              reading: pickReading(prevData) ?? reading,
            }));
          }
        }
        const expectedReset = delta.reason === "counter_reset" && st.expectReset;
        if (delta.reason === "counter_reset" || delta.reason === "gap") delete st.expectReset;
        if ((delta.reason === "counter_reset" && !expectedReset) || delta.reason === "gap") {
          tx.set(incidents().doc(), {
            deviceId: device.id,
            cabinetId: device.cabinetId,
            code: delta.reason,
            message:
              delta.reason === "counter_reset"
                ? "Bộ đếm điện năng bị đặt lại"
                : "Khoảng đo bị gián đoạn trên 15 phút",
            severity: "warning",
            status: "open",
            active: false,
            createdAt: now,
            lastSeenAt: now,
            recoveredAt: now,
            resolvedAt: null,
            note: null,
          });
        }
        writeCommands(tx, device.id, engine.commands, now);
        if (engine.testFinished) writeTest(tx, device, engine.testFinished);
        if (passed) {
          st.verify = null;
          if (repairDoc?.exists && repairDoc.data().status === "verifying") {
            const rep = repairDoc.data();
            const verified = { ...(rep.verified || {}), [device.id]: { at: now, reading } };
            const update = { verified };
            if (rep.devices.every((id) => verified[id])) {
              // Mọi tủ bị ảnh hưởng đã chạy lại bình thường: tự đóng toàn bộ sự cố liên quan.
              const closed = [];
              for (const doc of openDocs.docs) {
                const i = doc.data();
                if (!rep.devices.includes(i.deviceId) || i.active || i.createdAt > now) continue;
                // Sự cố của chính tủ này vừa khôi phục trong mẫu này cũng được đóng.
                tx.update(doc.ref, {
                  status: "resolved",
                  note: `Tự đóng sau sửa chữa: ${rep.note}`,
                  resolvedBy: rep.createdBy,
                  resolvedAt: now,
                  repairId: repairDoc.id,
                  autoResolved: true,
                });
                closed.push(doc.id);
              }
              for (const doc of openDocs.docs) {
                const i = doc.data();
                if (i.deviceId === device.id && i.active && !Object.values(active).includes(doc.id)) {
                  tx.update(doc.ref, {
                    active: false,
                    status: "resolved",
                    note: `Tự đóng sau sửa chữa: ${rep.note}`,
                    resolvedBy: rep.createdBy,
                    resolvedAt: now,
                    recoveredAt: now,
                    recoveredReading: reading,
                    repairId: repairDoc.id,
                    autoResolved: true,
                  });
                  closed.push(doc.id);
                }
              }
              Object.assign(update, {
                status: "done",
                doneAt: now,
                closedIncidents: closed,
                after: Object.fromEntries(Object.entries(verified).map(([id, v]) => [id, v.reading])),
              });
              for (const a of rep.actions || [])
                tx.set(db.collection("components").doc(componentId(rep.cabinetId, a.tag)), { status: "ok" }, { merge: true });
            }
            tx.update(repairDoc.ref, clean(update));
          }
        }
        for (const part of delta.portions)
          tx.set(
            db.collection("energyDaily").doc(`${device.id}_${part.date}`),
            {
              deviceId: device.id,
              cabinetId: device.cabinetId,
              date: part.date,
              kwh: FieldValue.increment(part.kwh),
              coverageSeconds: FieldValue.increment(part.coverageSeconds),
            },
            { merge: true },
          );
        tx.set(readingRef, {
          ...sample,
          receivedAt: now,
          quality: delta.reason,
        });
        tx.set(sampleRef, {
          ...sample,
          receivedAt: now,
          expiresAt: new Date(Date.now() + 30 * 86400000),
        });
        for (const code of Object.keys(seen)) if (!active[code]) delete seen[code];
        const nextState = clean({ ...st, active, activeSeen: seen });
        if (!stateDoc.exists || !isDeepStrictEqual(nextState, clean(stateDoc.data())))
          tx.set(sRef, nextState);
        return {
          accepted: true,
          duplicate: false,
          energyQuality: delta.reason || "measured",
        };
      });
    },
    /** Quét định kỳ: tủ quá 60 s không gửi số đo -> sự cố mất kết nối kèm nghi vấn; hết giờ chờ của tự kiểm tra. */
    async sweep(nowMs = Date.now()) {
      const [devices, readingsSnap, statesSnap] = await Promise.all([
        this.listDevices(),
        fromView("readings", db.collection("readings")),
        fromView("deviceStates", db.collection("deviceStates")),
      ]);
      const readings = new Map(readingsSnap.docs.map((d) => [d.id, d.data()]));
      const states = new Map(statesSnap.docs.map((d) => [d.id, d.data()]));
      const off = (id) => readings.has(id) && !isOnline(readings.get(id), nowMs);
      const mainDev = devices.find((d) => d.cabinetId === MAIN_ID);
      const mainR = mainDev && readings.get(mainDev.id);
      const main = mainR
        ? { online: !off(mainDev.id), closed: Boolean(mainR.relays?.[0]), tripped: Boolean(mainR.relays?.[1]), voltage: mainR.voltage }
        : null;
      const nowIso = new Date(nowMs).toISOString();
      for (const d of devices) {
        if (!readings.has(d.id)) continue;
        const s = states.get(d.id) || {};
        const offline = off(d.id);
        if (!(offline && !s.active?.offline) && s.test?.status !== "running") continue;
        await db.runTransaction(async (tx) => {
          const doc = await tx.get(stateRef(d.id));
          const { active: a, ...eng } = doc.data() || {};
          const active = { ...(a || {}) };
          const model = cabinetModel(d.cabinetId);
          let commands = [];
          let finished = null;
          if (eng.test?.status === "running") {
            if (offline) {
              eng.test = { ...eng.test, status: "failed", finishedAt: nowIso, error: "Mất kết nối với tủ trong khi tự kiểm tra." };
              commands = Object.entries(eng.test.restore || {}).map(([ch, state]) => ({ channel: Number(ch), state }));
            } else commands = selfTestTimeout(model, eng, nowIso);
            if (eng.test.status !== "running") finished = eng.test;
          }
          if (offline && !active.offline) {
            const others = devices.filter((x) => x.id !== d.id && readings.has(x.id));
            const lastSteps = Object.values(eng.units || {})
              .map((u) => u.last)
              .filter((x) => x && seenAt(readings.get(d.id)) - Date.parse(x.at) < 120000)
              .sort((x, y) => y.at.localeCompare(x.at));
            const fault = offlineFault(
              model,
              d.cabinetId === MAIN_ID ? null : main,
              others.length > 0 && others.every((x) => off(x.id)),
              lastSteps[0] ?? null,
            );
            const ref = incidents().doc();
            active.offline = ref.id;
            tx.set(ref, clean({
              ...fault,
              deviceId: d.id,
              cabinetId: d.cabinetId,
              status: "open",
              active: true,
              createdAt: nowIso,
              lastSeenAt: nowIso,
              recoveredAt: null,
              resolvedAt: null,
              note: null,
              reading: pickReading(readings.get(d.id)),
            }));
          }
          writeCommands(tx, d.id, commands, nowIso);
          if (finished) writeTest(tx, d, finished);
          tx.set(stateRef(d.id), clean({ ...eng, active }));
        });
      }
    },
    async selfTestRunning(deviceId) {
      const v = view("deviceStates");
      if (v) return v.get(deviceId)?.test?.status === "running";
      const doc = await stateRef(deviceId).get();
      return doc.data()?.test?.status === "running";
    },
    async startSelfTest(device, by, mode = "check") {
      const model = cabinetModel(device.cabinetId);
      return db.runTransaction(async (tx) => {
        const [sdoc, rdoc] = await tx.getAll(stateRef(device.id), db.collection("readings").doc(device.id));
        const { active, ...eng } = sdoc.data() || {};
        if (eng.test?.status === "running") return { status: "busy" };
        const reading = rdoc.data();
        if (!reading || !isOnline(reading)) return { status: "offline" };
        const now = new Date().toISOString();
        const test = startSelfTest(model, reading.relays, by, now, mode);
        if (!test) return { status: "unsupported" };
        writeCommands(tx, device.id, selfTestStartCommands(model), now);
        tx.set(stateRef(device.id), clean({ ...eng, active: active || {}, test, pending: null, deficitStreak: 0 }));
        return { status: "ok", test };
      });
    },
    async cancelSelfTest(device, by) {
      return db.runTransaction(async (tx) => {
        const sdoc = await tx.get(stateRef(device.id));
        const { active, ...eng } = sdoc.data() || {};
        if (eng.test?.status !== "running") return { status: "idle" };
        const now = new Date().toISOString();
        eng.test = { ...eng.test, status: "cancelled", finishedAt: now, error: `Dừng bởi ${by}` };
        writeCommands(tx, device.id, Object.entries(eng.test.restore || {}).map(([ch, state]) => ({ channel: Number(ch), state })), now);
        writeTest(tx, device, eng.test);
        tx.set(stateRef(device.id), clean({ ...eng, active: active || {} }));
        return { status: "ok" };
      });
    },
    async listComponents() {
      const snap = await fromView("components", db.collection("components"));
      return mergeComponents(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
    },
    async updateComponent(id, patch, by) {
      const [cabinetId, tag] = id.split("__");
      if (!findComponent(cabinetId, tag)) return "missing";
      await db.collection("components").doc(id).set(
        clean({ ...patch, updatedAt: new Date().toISOString(), updatedBy: by }),
        { merge: true },
      );
      return "ok";
    },
    /**
     * Phiếu sửa chữa: ghi thiết bị đã sửa/thay (tăng số lần sửa/thay, cập nhật model/seri khi thay mới),
     * lưu thông số trước sửa, rồi chờ các tủ bị ảnh hưởng chạy lại bình thường để tự đóng sự cố.
     */
    async createRepair(input, by) {
      const devices = await this.listDevices();
      const affected = affectedDeviceIds(input.cabinetId, devices);
      if (!affected.length) return { status: "no_device" };
      const ref = db.collection("repairs").doc();
      const model = cabinetModel(input.cabinetId);
      return db.runTransaction(async (tx) => {
        const stateDocs = await tx.getAll(...affected.map(stateRef));
        const readingDocs = await tx.getAll(...affected.map((id) => db.collection("readings").doc(id)));
        const open = await tx.get(incidents().where("status", "==", "open"));
        const now = new Date().toISOString();
        const today = now.slice(0, 10);
        const linked = open.docs.filter((d) => affected.includes(d.data().deviceId));
        const replaced = input.actions.filter((a) => a.action === "replace").map((a) => a.tag);
        const actions = input.actions.map((a) => ({ ...a, name: findComponent(input.cabinetId, a.tag)?.name ?? a.tag }));
        const before = {};
        const testIds = [];
        affected.forEach((id, k) => {
          const reading = readingDocs[k].data();
          before[id] = pickReading(reading);
          const { active, ...eng0 } = stateDocs[k].data() || {};
          let eng = eng0;
          if (eng.verify?.repairId && eng.verify.repairId !== ref.id)
            tx.set(db.collection("repairs").doc(eng.verify.repairId), { status: "superseded", supersededBy: ref.id }, { merge: true });
          const device = devices.find((d) => d.id === id);
          if (device.cabinetId === input.cabinetId) {
            eng = onReplaced(model, eng, replaced);
            if (replaced.some((tag) => findComponent(input.cabinetId, tag)?.kind === "meter")) eng.expectReset = true;
            if (input.selfTest && eng.test?.status !== "running" && reading && isOnline(reading)) {
              const test = startSelfTest(model, reading.relays, by, now, "check");
              if (test) {
                eng.test = test;
                eng.pending = null;
                testIds.push(test.id);
                writeCommands(tx, id, selfTestStartCommands(model), now);
              }
            }
          }
          eng.verify = { repairId: ref.id, since: now, streak: 0 };
          tx.set(stateRef(id), clean({ ...eng, active: active || {} }));
        });
        for (const a of input.actions) {
          const update = {
            repairCount: FieldValue.increment(1),
            lastRepairAt: now,
            lastAction: clean({ action: a.action, note: a.note ?? null, at: now, by, repairId: ref.id }),
            status: "verifying",
            updatedAt: now,
            updatedBy: by,
          };
          if (a.action === "replace")
            Object.assign(update, {
              replaceCount: FieldValue.increment(1),
              installedAt: today,
              model: a.model || null,
              serial: a.serial || null,
            });
          tx.set(db.collection("components").doc(componentId(input.cabinetId, a.tag)), update, { merge: true });
        }
        for (const d of linked) tx.update(d.ref, { repairId: ref.id });
        const repair = clean({
          id: ref.id,
          cabinetId: input.cabinetId,
          actions,
          note: input.note,
          createdBy: by,
          createdAt: now,
          status: "verifying",
          devices: affected,
          incidentIds: linked.map((d) => d.id),
          before,
          verified: {},
          after: null,
          selfTest: Boolean(input.selfTest),
          testIds,
        });
        tx.set(ref, repair);
        return { status: "ok", repair };
      });
    },
    async cancelRepair(id, by) {
      return db.runTransaction(async (tx) => {
        const ref = db.collection("repairs").doc(id);
        const doc = await tx.get(ref);
        if (!doc.exists) return "missing";
        const rep = doc.data();
        if (rep.status !== "verifying") return "closed";
        const states = await tx.getAll(...rep.devices.map(stateRef));
        const now = new Date().toISOString();
        states.forEach((s) => {
          const data = s.data();
          if (data?.verify?.repairId === id) tx.set(s.ref, { verify: null }, { merge: true });
        });
        for (const a of rep.actions || [])
          tx.set(db.collection("components").doc(componentId(rep.cabinetId, a.tag)), { status: "ok" }, { merge: true });
        tx.update(ref, { status: "cancelled", cancelledBy: by, cancelledAt: now });
        return "ok";
      });
    },
    async updateRelayState(deviceId, relays) {
      const relayStateRef = db.collection("relayStates").doc(deviceId);
      const cv = view("relayCommands");
      // Biết từ listener kênh nào đang có lệnh chờ -> chỉ đọc các lệnh đó (không biết thì đọc mọi kênh như cũ).
      const channels = cv
        ? [...new Set(docsOf(cv).map((d) => d.data()).filter((c) => c.deviceId === deviceId).map((c) => c.channel))]
            .filter((ch) => Number.isInteger(ch) && ch >= 0 && ch < relays.length)
        : relays.map((_, channel) => channel);
      if (!channels.length) {
        // Không có lệnh chờ: bỏ qua lần gửi lặp lại cùng trạng thái trong 60 s, không cần transaction.
        const prev = view("relayStates")?.get(deviceId);
        if (prev && isDeepStrictEqual(prev.relays, relays) && Date.now() - Date.parse(prev.updatedAt) < 60000) return;
        await relayStateRef.set({ deviceId, relays, updatedAt: new Date().toISOString() }, { merge: true });
        return;
      }
      const commandRefs = channels.map((channel) => commandRef(deviceId, channel));
      await db.runTransaction(async (tx) => {
        const commands = await tx.getAll(...commandRefs);
        const now = Date.now();
        tx.set(
          relayStateRef,
          { deviceId, relays, updatedAt: new Date(now).toISOString() },
          { merge: true },
        );
        // Chỉ xoá lệnh đã thực hiện xong hoặc hết hạn; lệnh chưa khớp giữ lại để gửi lại.
        commands.forEach((doc, k) => {
          if (doc.exists && relayCommandSettled({ ...doc.data(), channel: channels[k] }, relays, now))
            tx.delete(commandRefs[k]);
        });
      });
    },
    async setRelayCommand(deviceId, channel, state) {
      await commandRef(deviceId, channel).set({
        deviceId,
        channel,
        state,
        updatedAt: new Date().toISOString(),
      });
    },
    async listRelayCommands(deviceId) {
      const now = Date.now();
      // MASTER hỏi 1 s/lần mỗi tủ: lấy từ listener thì không tốn lượt đọc (truy vấn rỗng vẫn tính 1 lượt).
      const cv = view("relayCommands");
      const docs = cv
        ? docsOf(cv).filter((d) => d.data().deviceId === deviceId)
        : (await db.collection("relayCommands").where("deviceId", "==", deviceId).get()).docs;
      return docs
        .map((doc) => doc.data())
        .filter((command) => !relayCommandExpired(command, now));
    },
    async snapshot(today) {
      const monthStart = today.slice(0, 7) + "-01";
      const ev = monthView(today);
      const [readings, open, recent, days, relayStates, states, components, repairs] = await Promise.all([
        fromView("readings", db.collection("readings")),
        fromView("openIncidents", incidents().where("status", "==", "open")),
        fromView("recentIncidents", incidents().orderBy("createdAt", "desc").limit(200)),
        ev
          ? { docs: docsOf(ev).filter((d) => d.data().date >= monthStart && d.data().date <= today) }
          : db.collection("energyDaily").where("date", ">=", monthStart).where("date", "<=", today).get(),
        fromView("relayStates", db.collection("relayStates")),
        fromView("deviceStates", db.collection("deviceStates")),
        this.listComponents(),
        fromView("repairs", db.collection("repairs").orderBy("createdAt", "desc").limit(30)),
      ]);
      const all = new Map(
        [...recent.docs, ...open.docs].map((d) => [
          d.id,
          { id: d.id, ...d.data() },
        ]),
      );
      return {
        readings: readings.docs.map((d) => d.data()),
        relayStates: relayStates.docs
          .map((d) => d.data())
          .filter((d) => Array.isArray(d.relays)),
        incidents: [...all.values()].sort((a, b) =>
          b.createdAt.localeCompare(a.createdAt),
        ),
        days: days.docs.map((d) => d.data()),
        states: Object.fromEntries(states.docs.map((d) => [d.id, d.data()])),
        components,
        repairs: repairs.docs.map((d) => ({ id: d.id, ...d.data() })),
      };
    },
    async energy(start, end) {
      if (!live) return queryRange(start, end);
      // Web hỏi lại mỗi phút: ngày đã qua lấy từ bộ nhớ đệm 10 phút, hôm nay lấy từ listener tháng.
      const today = localDay();
      const pastEnd = end < today ? end : prevDay(today);
      let rows = [];
      if (start <= pastEnd) {
        const key = `${start}|${pastEnd}`;
        let hit = rangeCache.get(key);
        if (!hit || Date.now() - hit.at > RANGE_TTL_MS) {
          if (rangeCache.size > 50) rangeCache.clear();
          hit = { at: Date.now(), rows: await queryRange(start, pastEnd) };
          rangeCache.set(key, hit);
        }
        rows = structuredClone(hit.rows);
      }
      if (start <= today && end >= today) {
        const ev = monthView(today);
        rows.push(
          ...(ev ? docsOf(ev).map((d) => d.data()).filter((r) => r.date === today) : await queryRange(today, today)),
        );
      }
      return rows;
    },
    async resolve(id, note, email) {
      return db.runTransaction(async (tx) => {
        const ref = incidents().doc(id),
          doc = await tx.get(ref);
        if (!doc.exists) return "missing";
        if (doc.data().active) return "active";
        if (doc.data().status === "resolved") return "ok";
        tx.update(ref, {
          status: "resolved",
          note,
          resolvedBy: email,
          resolvedAt: new Date().toISOString(),
        });
        return "ok";
      });
    },
  };
}
