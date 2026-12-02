// Chế độ xem thử: mô phỏng đúng hành vi của hệ thống thật để khách hàng/hội đồng thấy web phản ứng thế nào.
// Số liệu bám theo bảng tính thiết kế (Tinh_toan): tủ 1 ≈ 141 W, tủ 2 ≈ 514 W (K1 ≈ 450 W gồm sò TEC qua U5,
// K2 quạt M5 ≈ 46 W), tủ tổng = tủ 1 + tủ 2 + node/tổn hao. Ngưỡng lấy theo master_config.h.
// Trình tự lệnh mô phỏng theo firmware: lệnh đi qua MASTER (LoRa ≥ 3 s/lệnh), quạt M5 chỉ chạy sau khi cửa gió mở,
// opto A5 báo K1/K2 hút; mất liên lạc 120 s node tự nhả KA1/KA2 và đóng cửa gió.
// Khoanh vùng thiết bị hỏng, tự kiểm tra và phiếu sửa chữa chạy CÙNG bộ phân tích với backend (lib/diagnosis.ts):
// mỗi mẫu 5 s của mô phỏng được đưa qua processSample() như backend làm với mẫu thật.
import type { Component, DataSource, EnergyRow, Incident, Period, ReadingSnap, Repair, RepairInput, Snapshot } from "./types";
import { cabinetKind, FAILSAFE_MS, ONLINE_MS, SAMPLE_MS } from "./model";
import {
  allModels,
  cabinetModel,
  diagnose,
  MAIN_ID,
  offlineFault,
  onReplaced,
  processSample,
  restoreCommands,
  selfTestStartCommands,
  startSelfTest,
  thresholdSuspects,
  verifyAdvance,
} from "./diagnosis";
import type { DevState, Fault, Sample, SelfTest, StepResult } from "./diagnosis";

export const dayKey = (date = new Date()) =>
  new Date(date.getTime() + 7 * 3600000).toISOString().slice(0, 10);

export type ScenarioId = "trip" | "overload" | "k1off" | "lora2" | "lamp2" | "tec1";
export const SCENARIOS: { id: ScenarioId; label: string; hint: string }[] = [
  {
    id: "lamp2",
    label: "Bóng đèn E2 cháy",
    hint: "E2 vẫn có lệnh BẬT nhưng không tiêu thụ. Tủ thiếu ≈ 22 W và không đổi công suất phản kháng → web nghi E1/E2; bấm Tự kiểm tra để chỉ đích danh E2.",
  },
  {
    id: "tec1",
    label: "Sò TEC1 hở mạch (đứt dây / tuột cos)",
    hint: "Cụm K1 mất ≈ 170 W: web khớp phần mất với một sò TEC chứ không phải cả bộ nguồn U5 hay contactor K1.",
  },
  {
    id: "trip",
    label: "Cầu dao tổng Q0 nhảy",
    hint: "Tủ tổng vẫn báo về vì node lấy nguồn trước Q0; hai tủ tầng mất nguồn và mất kết nối sau 60 s.",
  },
  {
    id: "overload",
    label: "Quá dòng tủ tầng 2",
    hint: "Bơm bị kẹt làm dòng vượt ngưỡng 4,5 A. Cảnh báo tự mở, tự ghi thời điểm khôi phục.",
  },
  {
    id: "k1off",
    label: "Công tắc K1 để OFF tại tủ",
    hint: "Web vẫn gửi lệnh AUTO nhưng opto A5 thấy K1 không hút, web báo lệch trạng thái.",
  },
  {
    id: "lora2",
    label: "Mất sóng LoRa tủ tầng 2",
    hint: "Sau 60 s web báo mất kết nối; sau 120 s node tự nhả KA1/KA2, đóng cửa gió (fail-safe).",
  },
];
/** Ghi phiếu sửa đúng thiết bị thì mô phỏng coi như đã khắc phục tình huống (sửa nhầm thì vẫn hỏng). */
const FIX: Record<ScenarioId, [string, string[]]> = {
  lamp2: ["cabinet-1", ["E2"]],
  tec1: ["cabinet-2", ["TEC1"]],
  overload: ["cabinet-2", ["M1", "M2"]],
  k1off: ["cabinet-2", ["SA"]],
  lora2: ["cabinet-2", ["RF", "A0"]],
  trip: ["cabinet-main", ["Q0", "QF1", "QF2", "QF3"]],
};

type Dev = {
  id: string;
  cabinetId: string;
  name: string;
  type: string;
  ratedPowerW: number;
  maxCurrent: number;
  relays: boolean[];
  energyKwh: number;
  todayKwh: number;
  lastSample: number;
  frozenAt: number | null;
  active: Record<string, string>;
  drop: number;
};

type PQ = [number, number];
const pq = (p: number, pf: number): PQ => [p, p * Math.tan(Math.acos(pf))];
const add = (a: PQ, b: PQ): PQ => [a[0] + b[0], a[1] + b[1]];
const ZERO: PQ = [0, 0];
// Tải thật (P, Q) của mô phỏng – lệch nhẹ so với định mức trong bộ phân tích, như ngoài thực tế.
const T1_LOADS: PQ[] = [pq(22, 1), pq(22, 1), pq(46, 0.8), pq(46, 0.8)]; // đèn E1, E2, quạt M1, M2
const T1_IDLE = pq(5, 0.6);
const T2_IDLE = pq(18, 0.6);
const T2_K1: Record<string, PQ> = {
  U3: pq(3, 0.6),
  M1: pq(15, 0.6),
  M2: pq(15, 0.6),
  M3: pq(38, 0.75),
  M4: pq(38, 0.75),
  TEC1: pq(170, 0.6),
  TEC2: pq(170, 0.6),
};
const T2_K1_ALL = Object.values(T2_K1).reduce(add, ZERO);
const T2_K2 = pq(46, 0.8); // quạt hút M5
const JAM = pq(760, 0.75); // tải thêm khi mô phỏng bơm kẹt
const r1 = (x: number) => Math.round(x * 10) / 10;

export class DemoSim {
  private devs: Dev[];
  private incidents: Incident[];
  private queue: { at: number; run: () => void }[] = [];
  private last: number;
  private seq = 0;
  scenarios = new Set<ScenarioId>();
  private fanWanted = true;
  private damperCloseAt: number | null = null;
  /** Trạng thái bộ phân tích của từng tủ (như deviceStates ở backend). */
  private est: Record<string, DevState> = {};
  private prev: Record<string, Sample> = {};
  private done: Record<string, number> = {};
  private repairs: Repair[] = [];
  private comps: Record<string, Partial<Component>> = {};

  constructor(now = Date.now()) {
    this.last = now;
    const dayFrac = ((now / 3600000 + 7) % 24) / 24;
    const mk = (
      id: string,
      cabinetId: string,
      name: string,
      type: string,
      ratedPowerW: number,
      maxCurrent: number,
      relays: boolean[],
      energyKwh: number,
      today: number,
      drop: number,
    ): Dev => ({
      id,
      cabinetId,
      name,
      type,
      ratedPowerW,
      maxCurrent,
      relays,
      energyKwh,
      todayKwh: today,
      lastSample: now - 1500,
      frozenAt: null,
      active: {},
      drop,
    });
    this.devs = [
      mk("main-cabinet", "cabinet-main", "Tủ tổng MSB – cầu dao tổng tòa nhà", "power", 830, 5.4,
        [true, false, false, false, false, false, false, false], 412.37, 6.9 * dayFrac + 0.4, 0),
      mk("esp32-node-01", "cabinet-1", "Tủ tầng 1 – MCB tổng & 4 tải", "power", 180, 0.95,
        [true, true, true, true], 96.12, 1.75 * dayFrac + 0.1, 0.7),
      mk("cabinet-2-mcb-01", "cabinet-2", "Tủ tầng 2 – tổng (làm lạnh + quạt hút)", "cooling", 650, 4.5,
        [true, true, true, false, true, true, false, false], 287.54, 5.0 * dayFrac + 0.2, 1.1),
    ];
    const ago = (h: number) => new Date(now - h * 3600000).toISOString();
    this.incidents = [
      {
        id: "demo-a", deviceId: "esp32-node-01", cabinetId: "cabinet-1", code: "gap",
        message: "Khoảng đo bị gián đoạn trên 15 phút", severity: "warning", status: "open", active: false,
        createdAt: ago(2.3), recoveredAt: ago(2.3), resolvedAt: null, note: null,
      },
      {
        id: "demo-b", deviceId: "cabinet-2-mcb-01", cabinetId: "cabinet-2", code: "overcurrent",
        message: "Dòng điện vượt ngưỡng", severity: "critical", status: "resolved", active: false,
        createdAt: ago(27.5), recoveredAt: ago(27.1), resolvedAt: ago(25.8),
        note: "Tự đóng sau sửa chữa: Bơm tuần hoàn M1 bị kẹt cặn. Đã vệ sinh cánh bơm, chạy thử 30 phút, dòng 3,5 A ổn định.",
        resolvedBy: "kythuat@toanha.vn", repairId: "rp-seed", autoResolved: true,
        suspects: [
          { cabinetId: "cabinet-2", tag: "M1", name: "Bơm M1 12 VDC → khối nước TEC", score: 0.42, reason: "M1 đang chạy: kẹt cánh/hỏng tụ làm dòng tăng mạnh.", test: "" },
          { cabinetId: "cabinet-2", tag: "M2", name: "Bơm M2 12 VDC → dàn lạnh", score: 0.42, reason: "M2 đang chạy: kẹt cánh/hỏng tụ làm dòng tăng mạnh.", test: "" },
          { cabinetId: "cabinet-2", tag: "M5", name: "Quạt hút M5 60 W", score: 0.16, reason: "M5 đang chạy.", test: "" },
        ],
        reading: { timestamp: ago(27.5), voltage: 228.4, current: 6.12, powerW: 1268, powerFactor: 0.91 },
        recoveredReading: { timestamp: ago(27.1), voltage: 229.6, current: 2.31, powerW: 470, powerFactor: 0.89 },
      },
      {
        id: "demo-c", deviceId: "main-cabinet", cabinetId: "cabinet-main", code: "undervoltage",
        message: "Điện áp dưới ngưỡng", severity: "warning", status: "resolved", active: false,
        createdAt: ago(74), recoveredAt: ago(73.9), resolvedAt: ago(72),
        note: "Sụt áp lưới giờ cao điểm, điện áp tự phục hồi sau 6 phút. Đã báo điện lực khu vực.",
        resolvedBy: "vanhanh@toanha.vn",
      },
      {
        id: "demo-d", deviceId: "esp32-node-01", cabinetId: "cabinet-1", code: "counter_reset",
        message: "Bộ đếm điện năng bị đặt lại", severity: "warning", status: "resolved", active: false,
        createdAt: ago(121), recoveredAt: ago(121), resolvedAt: ago(119),
        note: "Thay PZEM tủ 1 trong đợt bảo trì định kỳ, hệ thống tự lấy mốc kWh mới.",
        resolvedBy: "kythuat@toanha.vn",
      },
    ];
    // Chữ ký tải đã học trong 2 ngày chạy trước đó.
    const sig = ([p, q]: PQ, n: number) => ({ p: r1(p), q: r1(q), i: r1(Math.hypot(p, q) / 230), n, at: ago(30) });
    this.est["esp32-node-01"] = {
      base: sig(T1_IDLE, 40),
      units: Object.fromEntries(["E1", "E2", "M1", "M2"].map((tag, i) => [tag, { sig: sig(T1_LOADS[i], 14 + i) }])),
    };
    this.est["cabinet-2-mcb-01"] = { base: sig(T2_IDLE, 22), units: { K1: { sig: sig(T2_K1_ALL, 12) }, K2: { sig: sig(T2_K2, 9) } } };
    this.est["main-cabinet"] = {};
    this.repairs = [
      {
        id: "rp-seed", cabinetId: "cabinet-2", status: "done", createdBy: "kythuat@toanha.vn", createdAt: ago(26.2), doneAt: ago(25.8),
        actions: [{ tag: "M1", action: "repair", name: "Bơm M1 12 VDC → khối nước TEC", note: "Vệ sinh cánh bơm, xả cặn" }],
        note: "Bơm tuần hoàn M1 bị kẹt cặn. Đã vệ sinh cánh bơm, chạy thử 30 phút, dòng 3,5 A ổn định.",
        devices: ["cabinet-2-mcb-01"], incidentIds: ["demo-b"], closedIncidents: ["demo-b"],
        before: { "cabinet-2-mcb-01": { timestamp: ago(26.3), voltage: 228.4, current: 6.12, powerW: 1268, powerFactor: 0.91 } },
        verified: { "cabinet-2-mcb-01": { at: ago(25.8), reading: { timestamp: ago(25.8), voltage: 229.6, current: 2.31, powerW: 470, powerFactor: 0.89 } } },
        after: { "cabinet-2-mcb-01": { timestamp: ago(25.8), voltage: 229.6, current: 2.31, powerW: 470, powerFactor: 0.89 } },
      },
    ];
    this.comps = {
      "cabinet-2__M1": { repairCount: 1, lastRepairAt: ago(26.2), lastAction: { action: "repair", note: "Vệ sinh cánh bơm, xả cặn", at: ago(26.2), by: "kythuat@toanha.vn", repairId: "rp-seed" } },
      "cabinet-1__PZEM1": { repairCount: 1, replaceCount: 1, model: "PZEM-004T v3.0", serial: "PZ-2311-087", installedAt: ago(120).slice(0, 10), lastRepairAt: ago(120), lastAction: { action: "replace", note: "Bảo trì định kỳ", at: ago(120), by: "kythuat@toanha.vn", repairId: "rp-old" } },
    };
  }

  private dev(id: string) {
    return this.devs.find((d) => d.id === id)!;
  }
  private get main() {
    return this.devs[0];
  }
  private get t1() {
    return this.devs[1];
  }
  private get t2() {
    return this.devs[2];
  }
  private powered(d: Dev) {
    return d.cabinetId === "cabinet-main" || (!this.scenarios.has("trip") && this.main.relays[0]);
  }
  /** Node còn gửi được số đo về MASTER không. */
  private linked(d: Dev) {
    if (!this.powered(d)) return false;
    if (d.id === this.t2.id && this.scenarios.has("lora2")) return false;
    return true;
  }
  /** Công suất tác dụng P (W) và phản kháng Q (var) mà PZEM của tủ thấy. */
  private pqOf(d: Dev, t: number): PQ {
    const wobble = (k: number, a: number) => Math.sin(t / 47000 + k) * a + Math.sin(t / 13000 + k * 2) * a * 0.35;
    if (!this.powered(d)) return ZERO;
    if (d.id === this.t1.id) {
      let s = add(T1_IDLE, [wobble(1, 1.2), 0]);
      d.relays.slice(0, 4).forEach((on, i) => {
        if (on && !(i === 1 && this.scenarios.has("lamp2"))) s = add(s, T1_LOADS[i]);
      });
      return s;
    }
    if (d.id === this.t2.id) {
      const [, , , , k1, k2] = d.relays;
      let s = T2_IDLE;
      if (k1) {
        s = add(s, add(T2_K1_ALL, [wobble(2, 9), 0]));
        if (this.scenarios.has("tec1")) s = add(s, [-T2_K1.TEC1[0], -T2_K1.TEC1[1]]);
        if (this.scenarios.has("overload")) s = add(s, add(JAM, [wobble(5, 25), 0]));
      }
      if (k2) s = add(s, add(T2_K2, [wobble(3, 1.5), 0]));
      return s;
    }
    if (!this.main.relays[0]) return ZERO;
    return add(add(this.pqOf(this.t1, t), this.pqOf(this.t2, t)), [2.4 + wobble(4, 0.6), 3]);
  }
  private powerOf(d: Dev, t: number) {
    return this.pqOf(d, t)[0];
  }
  private voltage(d: Dev, t: number) {
    const base = 230.2 + Math.sin(t / 61000) * 1.6 + Math.sin(t / 9100) * 0.35;
    return base - d.drop - (this.scenarios.has("overload") && d.id !== this.main.id ? 1.4 : 0);
  }
  private currentOf(d: Dev, t: number): number {
    const [p, q] = this.pqOf(d, t);
    if (p <= 0) return 0;
    return Math.hypot(p, q) / this.voltage(d, t);
  }
  /** Mẫu đo như node gửi lên (cùng cấu trúc /api/telemetry). */
  private sampleOf(d: Dev, t: number): Sample & { powerFactor: number; frequency: number; energyKwh: number } {
    const power = this.powerOf(d, t);
    const voltage = d.id === this.main.id || this.powered(d) ? this.voltage(d, t) : 0;
    const current = this.currentOf(d, t);
    const r = (x: number, k: number) => Math.round(x * k) / k;
    return {
      timestamp: new Date(t).toISOString(),
      voltage: r(voltage, 10),
      current: r(current, 1000),
      powerW: r(power, 10),
      energyKwh: r(d.energyKwh, 1000),
      frequency: r(50 + Math.sin(t / 13000) * 0.03, 100),
      powerFactor: current > 0 ? r(Math.min(1, power / (voltage * current)), 100) : 0,
      relays: [...d.relays],
    };
  }

  /** Tiến mô phỏng tới thời điểm `now`. */
  advance(now = Date.now()) {
    this.queue.sort((a, b) => a.at - b.at);
    while (this.queue.length && this.queue[0].at <= now) this.queue.shift()!.run();
    if (this.damperCloseAt && now >= this.damperCloseAt) {
      this.t2.relays[2] = false;
      this.damperCloseAt = null;
    }
    // MAN/OFF tại tủ: K1 không hút dù có lệnh AUTO.
    if (this.scenarios.has("k1off")) this.t2.relays[4] = false;
    else this.t2.relays[4] = this.t2.relays[0] && this.powered(this.t2);
    this.t2.relays[5] = this.t2.relays[1] && this.powered(this.t2);
    // Q0 nhảy: tiếp điểm OF mở, SD đóng.
    this.main.relays[0] = !this.scenarios.has("trip");
    this.main.relays[1] = this.scenarios.has("trip");
    // Fail-safe của node tủ 2: mất liên lạc MASTER quá 120 s -> nhả KA1/KA2, đóng cửa gió.
    const t2 = this.t2;
    if (t2.frozenAt && now - t2.frozenAt > FAILSAFE_MS && (t2.relays[0] || t2.relays[1])) {
      t2.relays[0] = t2.relays[1] = t2.relays[4] = t2.relays[5] = false;
      this.fanWanted = false;
      this.damperCloseAt = now + 5000;
    }
    const dt = Math.max(0, now - this.last);
    for (const d of this.devs) {
      const kwh = (this.powerOf(d, now) * dt) / 3.6e9;
      d.energyKwh += kwh;
      d.todayKwh += kwh;
      if (this.linked(d)) {
        d.frozenAt = null;
        d.lastSample = now - ((now + this.devs.indexOf(d) * 1700) % SAMPLE_MS);
        if (this.done[d.id] !== d.lastSample) this.process(d, d.lastSample, now);
      } else {
        if (!d.frozenAt) d.frozenAt = d.lastSample;
        this.offline(d, now);
      }
    }
    this.last = now;
  }

  private snap(s: Sample | undefined): ReadingSnap | null {
    return s ? { timestamp: s.timestamp, voltage: s.voltage, current: s.current, powerW: s.powerW, ...(s.powerFactor != null ? { powerFactor: s.powerFactor } : {}), relays: s.relays } : null;
  }

  /** Một mẫu mới của tủ: giống store.ingest() ở backend. */
  private process(d: Dev, t: number, now: number) {
    const s = this.sampleOf(d, t);
    const model = cabinetModel(d.cabinetId);
    const prev = this.prev[d.id];
    const res = processSample(model, this.est[d.id], prev, s);
    const st = res.state;
    this.est[d.id] = st;
    this.prev[d.id] = s;
    this.done[d.id] = t;
    for (const c of res.commands) this.command(d.id, c.channel, c.state, now);
    const thr: Fault[] = [];
    if (s.voltage > 240) thr.push({ code: "overvoltage", message: "Điện áp vượt ngưỡng", severity: "critical" });
    if (s.voltage < 200) thr.push({ code: "undervoltage", message: "Điện áp dưới ngưỡng", severity: "warning" });
    if (s.current > d.maxCurrent) thr.push({ code: "overcurrent", message: "Dòng điện vượt ngưỡng", severity: "critical" });
    for (const f of thr) f.suspects = thresholdSuspects(model, st, f.code, s.relays);
    const faults = [...thr, ...res.faults];
    this.applyFaults(d, faults, s, prev);
    const repairId = st.verify?.repairId;
    if (verifyAdvance(st, !faults.length && st.test?.status !== "running") && repairId) {
      st.verify = null;
      this.verified(d, s, repairId);
    }
  }

  private applyFaults(d: Dev, faults: Fault[], s: Sample, prev?: Sample) {
    const at = s.timestamp;
    for (const [code, id] of Object.entries(d.active))
      if (!faults.some((f) => f.code === code)) {
        const inc = this.incidents.find((x) => x.id === id);
        if (inc) Object.assign(inc, { active: false, recoveredAt: at, recoveredReading: this.snap(s) });
        delete d.active[code];
      }
    for (const f of faults) {
      const cur = d.active[f.code] && this.incidents.find((x) => x.id === d.active[f.code]);
      if (cur) Object.assign(cur, { lastSeenAt: at, message: f.message, ...(f.suspects ? { suspects: f.suspects } : {}) });
      else {
        const id = `sim-${++this.seq}`;
        d.active[f.code] = id;
        this.incidents.unshift({
          id, deviceId: d.id, cabinetId: d.cabinetId, ...f, status: "open", active: true,
          createdAt: at, lastSeenAt: at, recoveredAt: null, resolvedAt: null, note: null,
          reading: this.snap(prev ?? s),
        });
      }
    }
  }

  /** Tủ quá 60 s không gửi số đo: như store.sweep() ở backend. */
  private offline(d: Dev, now: number) {
    const st = this.est[d.id] ?? (this.est[d.id] = {});
    const iso = new Date(now).toISOString();
    if (st.test?.status === "running")
      st.test = { ...st.test, status: "failed", finishedAt: iso, error: "Mất kết nối với tủ trong khi tự kiểm tra." };
    if (now - (d.frozenAt ?? d.lastSample) <= ONLINE_MS || d.active.offline) return;
    const main = this.main;
    const mainInfo = d.id === main.id ? null : { online: this.linked(main), closed: main.relays[0], tripped: main.relays[1], voltage: this.voltage(main, now) };
    const others = this.devs.filter((x) => x.id !== d.id);
    const lastSteps = Object.values(st.units ?? {})
      .map((u) => u.last)
      .filter((x): x is StepResult => !!x && (d.frozenAt ?? 0) - Date.parse(x.at) < 120000)
      .sort((a, b) => b.at.localeCompare(a.at));
    const f = offlineFault(cabinetModel(d.cabinetId), mainInfo, others.every((x) => !this.linked(x)), lastSteps[0] ?? null);
    const id = `sim-${++this.seq}`;
    d.active.offline = id;
    this.incidents.unshift({
      id, deviceId: d.id, cabinetId: d.cabinetId, ...f, status: "open", active: true,
      createdAt: iso, lastSeenAt: iso, recoveredAt: null, resolvedAt: null, note: null,
      reading: this.snap(this.prev[d.id]),
    });
  }

  /** Một tủ đã đủ 3 mẫu bình thường sau sửa chữa. */
  private verified(d: Dev, s: Sample, repairId: string) {
    const rep = this.repairs.find((r) => r.id === repairId && r.status === "verifying");
    if (!rep) return;
    rep.verified = { ...rep.verified, [d.id]: { at: s.timestamp, reading: this.snap(s) } };
    if (!rep.devices.every((id) => rep.verified[id])) return;
    rep.status = "done";
    rep.doneAt = s.timestamp;
    rep.after = Object.fromEntries(Object.entries(rep.verified).map(([id, v]) => [id, v.reading]));
    rep.closedIncidents = [];
    for (const i of this.incidents)
      if (rep.devices.includes(i.deviceId) && i.status === "open" && !i.active) {
        Object.assign(i, {
          status: "resolved",
          note: `Tự đóng sau sửa chữa: ${rep.note}`,
          resolvedBy: rep.createdBy,
          resolvedAt: s.timestamp,
          repairId: rep.id,
          autoResolved: true,
        });
        rep.closedIncidents.push(i.id);
      }
    for (const a of rep.actions) this.comp(rep.cabinetId, a.tag).status = "ok";
  }

  private comp(cabinetId: string, tag: string) {
    const id = `${cabinetId}__${tag}`;
    return (this.comps[id] ??= {});
  }
  components(): Component[] {
    return allModels().flatMap((m) =>
      m.parts.map((p) => {
        const id = `${m.cabinetId}__${p.tag}`;
        return {
          id, cabinetId: m.cabinetId, tag: p.tag, name: p.name, kind: p.kind, ratedW: p.ratedW ?? null,
          unit: p.unit ?? null, test: p.test, model: null, serial: null, installedAt: null,
          repairCount: 0, replaceCount: 0, lastRepairAt: null, lastAction: null, status: "ok" as const,
          ...this.comps[id],
        };
      }),
    );
  }

  setScenario(id: ScenarioId, on: boolean, now = Date.now()) {
    this.advance(now);
    if (on) this.scenarios.add(id);
    else this.scenarios.delete(id);
    this.advance(now);
  }

  command(deviceId: string, channel: number, state: boolean, now = Date.now()) {
    const d = this.dev(deviceId);
    const kind = cabinetKind(d.cabinetId);
    // Lệnh nằm ở server tối đa 30 s; node mất liên lạc thì lệnh không tới.
    const delay = kind === "rtu" ? 3200 + Math.random() * 900 : 1300 + Math.random() * 500;
    const deliverBy = now + 30000;
    const deliver = (run: () => void) => {
      const attempt = (at: number) =>
        this.queue.push({
          at,
          run: () => {
            if (this.linked(d)) run();
            else if (at + 3000 < deliverBy) attempt(at + 3000);
          },
        });
      attempt(now + delay);
    };
    if (kind === "rtu" && channel === 1) {
      deliver(() => {
        this.fanWanted = state;
        if (state) {
          this.damperCloseAt = null;
          const open = () => {
            d.relays[2] = true;
            if (this.fanWanted) d.relays[1] = true;
          };
          if (d.relays[2]) open();
          else this.queue.push({ at: this.last + 2600, run: open }); // motor bước quay 90°
        } else {
          d.relays[1] = false;
          this.damperCloseAt = this.last + 5000; // FAN_RUNDOWN_MS
        }
      });
    } else deliver(() => (d.relays[channel] = state));
  }

  resolve(id: string, note: string, now = Date.now()) {
    const inc = this.incidents.find((i) => i.id === id);
    if (!inc) throw new Error("Không tìm thấy sự cố");
    if (inc.active)
      throw new Error("Thiết bị vẫn đang báo lỗi. Chờ thông số trở về bình thường trước khi hoàn tất xử lý.");
    Object.assign(inc, {
      status: "resolved",
      note,
      resolvedAt: new Date(now).toISOString(),
      resolvedBy: "khach.thamquan@demo",
    });
  }

  selfTestRunning(deviceId: string) {
    return this.est[deviceId]?.test?.status === "running";
  }
  startSelfTest(deviceId: string, mode: "check" | "learn" = "check", now = Date.now()) {
    this.advance(now);
    const d = this.dev(deviceId);
    const st = this.est[d.id] ?? (this.est[d.id] = {});
    if (st.test?.status === "running") throw new Error("Tủ đang tự kiểm tra.");
    if (!this.linked(d)) throw new Error("Tủ đang mất kết nối, không gửi được lệnh tự kiểm tra.");
    const model = cabinetModel(d.cabinetId);
    const test = startSelfTest(model, d.relays, "khach.thamquan@demo", new Date(now).toISOString(), mode);
    if (!test) throw new Error("Tủ này không có ngõ ra điều khiển để tự kiểm tra.");
    st.test = test;
    st.pending = null;
    st.deficitStreak = 0;
    for (const c of selfTestStartCommands(model)) this.command(d.id, c.channel, c.state, now);
  }
  cancelSelfTest(deviceId: string, now = Date.now()) {
    const st = this.est[deviceId];
    if (st?.test?.status !== "running") return;
    st.test = { ...st.test, status: "cancelled", finishedAt: new Date(now).toISOString(), error: "Dừng bởi khach.thamquan@demo" };
    for (const c of restoreCommands(st.test)) this.command(deviceId, c.channel, c.state, now);
  }

  createRepair(input: RepairInput, now = Date.now()): Repair {
    this.advance(now);
    const model = cabinetModel(input.cabinetId);
    if (input.note.trim().length < 5) throw new Error("Nhập nội dung sửa chữa từ 5 đến 1000 ký tự");
    for (const a of input.actions)
      if (!model.parts.some((p) => p.tag === a.tag)) throw new Error("Thiết bị không thuộc tủ đã chọn");
    const by = "khach.thamquan@demo";
    const at = new Date(now).toISOString();
    const id = `rp-${++this.seq}`;
    const affected = this.devs.filter((d) => input.cabinetId === MAIN_ID || d.cabinetId === input.cabinetId);
    const replaced = input.actions.filter((a) => a.action === "replace").map((a) => a.tag);
    const linked = this.incidents.filter((i) => affected.some((d) => d.id === i.deviceId) && i.status === "open");
    for (const d of affected) {
      let st = this.est[d.id] ?? {};
      if (st.verify) {
        const old = this.repairs.find((r) => r.id === st.verify!.repairId && r.status === "verifying");
        if (old) old.status = "superseded";
      }
      if (d.cabinetId === input.cabinetId) {
        st = onReplaced(model, st, replaced);
        if (input.selfTest && st.test?.status !== "running" && this.linked(d)) {
          const test = startSelfTest(model, d.relays, by, at, "check");
          if (test) {
            st.test = test;
            st.pending = null;
            for (const c of selfTestStartCommands(model)) this.command(d.id, c.channel, c.state, now);
          }
        }
      }
      st.verify = { repairId: id, since: at, streak: 0 };
      this.est[d.id] = st;
    }
    for (const a of input.actions) {
      const c = this.comp(input.cabinetId, a.tag);
      c.repairCount = (c.repairCount ?? 0) + 1;
      c.lastRepairAt = at;
      c.lastAction = { action: a.action, note: a.note ?? null, at, by, repairId: id };
      c.status = "verifying";
      if (a.action === "replace") {
        c.replaceCount = (c.replaceCount ?? 0) + 1;
        c.installedAt = at.slice(0, 10);
        c.model = a.model || null;
        c.serial = a.serial || null;
      }
    }
    for (const i of linked) i.repairId = id;
    // Mô phỏng việc sửa ngoài hiện trường: đúng thiết bị thì hết hỏng sau ít giây.
    const tags = new Set(input.actions.map((a) => a.tag));
    for (const [sc, [cab, fix]] of Object.entries(FIX) as [ScenarioId, [string, string[]]][])
      if (this.scenarios.has(sc) && cab === input.cabinetId && fix.some((t) => tags.has(t)))
        this.queue.push({ at: now + 1500, run: () => this.scenarios.delete(sc) });
    const repair: Repair = {
      id,
      cabinetId: input.cabinetId,
      actions: input.actions.map((a) => ({ ...a, name: model.parts.find((p) => p.tag === a.tag)?.name ?? a.tag })),
      note: input.note.trim(),
      createdBy: by,
      createdAt: at,
      status: "verifying",
      devices: affected.map((d) => d.id),
      incidentIds: linked.map((i) => i.id),
      before: Object.fromEntries(affected.map((d) => [d.id, this.snap(this.prev[d.id])])),
      verified: {},
      after: null,
      selfTest: Boolean(input.selfTest),
    };
    this.repairs.unshift(repair);
    return repair;
  }
  cancelRepair(id: string) {
    const rep = this.repairs.find((r) => r.id === id);
    if (!rep) throw new Error("Không tìm thấy phiếu sửa chữa");
    if (rep.status !== "verifying") throw new Error("Phiếu đã hoàn tất hoặc đã huỷ.");
    rep.status = "cancelled";
    for (const d of rep.devices) if (this.est[d]?.verify?.repairId === id) this.est[d].verify = null;
    for (const a of rep.actions) this.comp(rep.cabinetId, a.tag).status = "ok";
  }
  updateComponent(id: string, patch: { model?: string | null; serial?: string | null; installedAt?: string | null }) {
    const [cabinetId, tag] = id.split("__");
    if (!cabinetModel(cabinetId).parts.some((p) => p.tag === tag)) throw new Error("Thiết bị không tồn tại");
    Object.assign(this.comp(cabinetId, tag), patch);
  }

  snapshot(now = Date.now()): Snapshot {
    this.advance(now);
    const monthStart = Number(dayKey(new Date(now)).slice(8, 10)) - 1;
    const devices = this.devs.map((d) => {
      const t = d.frozenAt ?? d.lastSample;
      return {
        id: d.id,
        cabinetId: d.cabinetId,
        name: d.name,
        type: d.type,
        ratedPowerW: d.ratedPowerW,
        thresholds: { minVoltage: 200, maxVoltage: 240, maxCurrent: d.maxCurrent, maxTemperature: 80 },
        online: now - t < ONLINE_MS,
        latest: { deviceId: d.id, ...this.sampleOf(d, t), quality: null },
      };
    });
    const incidents = this.incidents.map((i) => ({ ...i }));
    const all = devices.every((d) => d.online);
    const p = (id: string) => devices.find((d) => d.id === id)!.latest.powerW;
    const balance = all
      ? { main: p(this.main.id), floors: p(this.t1.id) + p(this.t2.id), other: p(this.main.id) - p(this.t1.id) - p(this.t2.id) }
      : null;
    return {
      cabinets: [
        {
          id: "cabinet-main",
          name: "Tủ tổng MSB – cầu dao tổng tòa nhà",
          location: "ESP-NOW 2,4 GHz · tầng hầm",
          description:
            "Q0 RCCB 4P 40A 30mA cắt toàn bộ tòa nhà · PZEM đo tổng · trạng thái iOF/iSD · chống sét SPD",
        },
        {
          id: "cabinet-1",
          name: "Tủ tầng 1 – Chiếu sáng & quạt",
          location: "ESP-NOW 2,4 GHz",
          description: "Q1 RCBO 2P C16 30mA · PZEM đo tổng tủ · 2 đèn, 2 quạt qua module relay",
        },
        {
          id: "cabinet-2",
          name: "Tủ tầng 2 – Điều hòa gió tươi RTU",
          location: "LoRa 434 MHz",
          description:
            "Q0 RCBO 2P C16 30mA · PZEM0 + CT0 đo cả tủ · K1 cụm làm lạnh, K2 quạt hút M5, cửa gió Y1",
        },
      ],
      devices,
      incidents,
      incidentHistoryLimit: 200,
      todayKwh: this.main.todayKwh,
      monthKwh: monthStart * 6.4 + this.main.todayKwh,
      dailyByDevice: Object.fromEntries(this.devs.map((d) => [d.id, Math.round(d.todayKwh * 1000) / 1000])),
      serverTime: new Date(now).toISOString(),
      components: this.components(),
      repairs: this.repairs.map((r) => structuredClone(r)),
      diagnoses: Object.fromEntries(
        devices.map((d) => [
          d.id,
          diagnose(
            cabinetModel(d.cabinetId),
            this.est[d.id],
            d.latest,
            incidents.filter((i) => i.deviceId === d.id && i.status === "open" && i.active),
            d.cabinetId === MAIN_ID ? balance : null,
          ),
        ]),
      ),
      selfTests: Object.fromEntries(this.devs.map((d) => [d.id, this.est[d.id]?.test ? (structuredClone(this.est[d.id].test) as SelfTest) : null])),
      verifying: Object.fromEntries(this.devs.map((d) => [d.id, this.est[d.id]?.verify ?? null])),
    };
  }

  /** Lịch sử công suất 60 phút gần nhất để biểu đồ xu hướng có sẵn dữ liệu khi mở trang. */
  history(now = Date.now(), minutes = 60, stepS = 30) {
    const rows: Record<string, number>[] = [];
    for (let k = (minutes * 60) / stepS; k > 0; k--) {
      const t = now - k * stepS * 1000;
      const m = (now - t) / 60000;
      const fanOn = m < 38; // quạt M5 được bật lúc 38 phút trước (khớp nhật ký mẫu)
      const lampsOn = m < 52 ? 2 : 1;
      const w = (k2: number, a: number) => Math.sin(t / 47000 + k2) * a + Math.sin(t / 13000 + k2 * 2) * a * 0.35;
      const p1 = T1_IDLE[0] + (lampsOn === 2 ? 44 : 22) + 92 + w(1, 1.2);
      const p2 = T2_IDLE[0] + T2_K1_ALL[0] + w(2, 9) + (fanOn ? T2_K2[0] + w(3, 1.5) : 0);
      rows.push({ t, "esp32-node-01": p1, "cabinet-2-mcb-01": p2, "main-cabinet": p1 + p2 + 2.4 + w(4, 0.6) });
    }
    return rows;
  }
}

/** Nhật ký mẫu khớp với lịch sử công suất ở trên. */
export function demoEvents(now = Date.now()) {
  const at = (min: number) => new Date(now - min * 60000).toISOString();
  return [
    { id: "ev-4", at: at(38), level: "ok" as const, kind: "device" as const, cabinetId: "cabinet-2", title: "Tủ tầng 2: Contactor K2 HÚT (opto A5)" },
    { id: "ev-3", at: at(38.05), level: "info" as const, kind: "device" as const, cabinetId: "cabinet-2", title: "Tủ tầng 2: Lệnh AUTO KA2 (quạt hút M5) BẬT" },
    { id: "ev-2", at: at(38.1), level: "info" as const, kind: "device" as const, cabinetId: "cabinet-2", title: "Tủ tầng 2: Cửa gió Y1 MỞ" },
    { id: "ev-1", at: at(38.2), level: "info" as const, kind: "command" as const, cabinetId: "cabinet-2", title: "Gửi lệnh: Quạt hút M5 · BẬT", detail: "kythuat@toanha.vn · chế độ AUTO" },
    { id: "ev-0", at: at(52), level: "info" as const, kind: "device" as const, cabinetId: "cabinet-1", title: "Tủ tầng 1: Đèn 2 BẬT" },
  ];
}

export function demoEnergy(period: Period, anchor: string, deviceId?: string, today?: Snapshot): EnergyRow[] {
  const date = new Date(anchor + "T00:00:00Z");
  let count = 12;
  if (period === "week") {
    date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
    count = 7;
  }
  if (period === "month") {
    date.setUTCDate(1);
    count = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  }
  const todayKey = dayKey();
  return Array.from({ length: count }, (_, i) => {
    const key =
      period === "year"
        ? `${anchor.slice(0, 4)}-${String(i + 1).padStart(2, "0")}`
        : new Date(date.getTime() + i * 86400000).toISOString().slice(0, 10);
    const future = key > (period === "year" ? todayKey.slice(0, 7) : todayKey);
    const seed = Number(key.replace(/-/g, "")) % 97;
    const weekend = period !== "year" && [0, 6].includes(new Date(key + "T00:00:00Z").getUTCDay());
    let a = 1.55 + Math.sin(seed * 1.7) * 0.18 - (weekend ? 0.35 : 0),
      b = 3.9 + Math.cos(seed * 1.3) * 0.7 + (seed % 5) * 0.08 - (weekend ? 0.9 : 0);
    if (period === "year") {
      const month = i + 1;
      const hot = [4, 5, 6, 7, 8].includes(month) ? 1.18 : month === 12 || month === 1 ? 0.82 : 1;
      a *= 30;
      b *= 30 * hot;
    }
    if (!future && period !== "year" && key === todayKey && today) {
      a = today.dailyByDevice["esp32-node-01"] ?? a;
      b = today.dailyByDevice["cabinet-2-mcb-01"] ?? b;
    }
    let m = (a + b) * 1.018 + (period === "year" ? 1.7 : 0.057);
    if (!future && period !== "year" && key === todayKey && today) m = today.dailyByDevice["main-cabinet"] ?? m;
    if (deviceId) {
      a = deviceId === "esp32-node-01" ? a : 0;
      b = deviceId === "cabinet-2-mcb-01" ? b : 0;
      m = deviceId === "main-cabinet" ? m : 0;
    }
    const r2 = (x: number) => (future ? null : Math.round(x * 100) / 100);
    const nil = (x: number, keep: boolean) => (keep ? r2(x) : null);
    return {
      date: key,
      cabinet1: nil(a, !deviceId || deviceId === "esp32-node-01"),
      cabinet2: nil(b, !deviceId || deviceId === "cabinet-2-mcb-01"),
      cabinetMain: nil(m, !deviceId || deviceId === "main-cabinet"),
      total: r2(deviceId ? a + b + m : m),
    };
  });
}

/** Nguồn dữ liệu xem thử: cùng giao diện DataSource như backend thật. */
export function createDemoSource(sim: DemoSim): DataSource {
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  return {
    kind: "demo",
    pollMs: SAMPLE_MS,
    async bootstrap() {
      await wait(120);
      return sim.snapshot();
    },
    async energy({ period, anchor, deviceId }) {
      await wait(160);
      return demoEnergy(period, anchor, deviceId, sim.snapshot());
    },
    async setRelay(deviceId, channel, state) {
      await wait(250);
      if (sim.selfTestRunning(deviceId))
        throw new Error("Tủ đang tự kiểm tra. Chờ xong hoặc dừng tự kiểm tra trước khi bật/tắt tay.");
      sim.command(deviceId, channel, state);
    },
    async resolve(id, note) {
      await wait(300);
      sim.resolve(id, note);
    },
    async startSelfTest(deviceId, mode) {
      await wait(250);
      sim.startSelfTest(deviceId, mode);
    },
    async cancelSelfTest(deviceId) {
      await wait(200);
      sim.cancelSelfTest(deviceId);
    },
    async createRepair(input) {
      await wait(350);
      return sim.createRepair(input);
    },
    async cancelRepair(id) {
      await wait(200);
      sim.cancelRepair(id);
    },
    async updateComponent(id, patch) {
      await wait(200);
      sim.updateComponent(id, patch);
    },
  };
}
