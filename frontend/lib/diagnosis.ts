// KHOANH VÙNG THIẾT BỊ HỎNG TRONG TỦ khi mỗi tủ chỉ có MỘT PZEM + CT đo tổng (sau cầu dao tổng).
//
// Ý tưởng: tổng công suất của tủ = nền (nguồn điều khiển) + công suất của các "khối đóng cắt" đang có điện
// (relay A2 của tủ tầng 1, contactor K1/K2 của tủ RTU). Web biết chính xác khối nào đang đóng (bit relays[]),
// nên mỗi lần một khối đóng/cắt, bậc nhảy ΔP của tổng chính là công suất của khối đó ("chữ ký tải").
//  1. Học chữ ký: bậc nhảy hợp lệ được lấy trung bình trượt cho từng khối (mặc định = công suất định mức
//     trong bảng tính Tinh_toan cho tới khi học được).
//  2. Bậc nhảy bất thường: bật mà ΔP ≈ 0 -> khối không có tải (bóng cháy, quạt đứt dây, tiếp điểm hỏng);
//     ΔP < 70 % -> thiếu một phần tải; ΔP > 160 % -> kẹt rô-to / chạm chập.
//  3. Công suất tụt KHÔNG do lệnh: phần công suất mất đi được so với từng tải / từng nhóm tải (cùng MCB,
//     cùng contactor, cùng bộ nguồn). Thiết bị nào có công suất khớp nhất là nghi vấn số 1.
//  4. Bit trạng thái (Q0 nhảy, SPD hỏng, cửa gió lỗi, có lệnh mà contactor không hút) có sẵn danh sách nghi vấn.
//  5. Tự kiểm tra: web tự tắt hết rồi bật lần lượt từng khối, đo ΔP – thay cho việc đội sửa chữa thử tay
//     từng thiết bị.
// File thuần (không import), dùng chung cho backend (Node chạy thẳng file .ts) và chế độ xem thử của web.

export type PartKind =
  | "rcd" | "breaker" | "fuse" | "spd" | "relay" | "contactor" | "switch" | "psu" | "lamp" | "fan"
  | "pump" | "tec" | "damper" | "driver" | "limit" | "opto" | "meter" | "node" | "radio";

export type Part = {
  tag: string;
  name: string;
  kind: PartKind;
  /** Công suất nhìn từ phía 230 V khi tải chạy (W). */
  ratedW?: number;
  /** Hệ số công suất định mức (để tính công suất phản kháng Q kỳ vọng). */
  pf?: number;
  /** Thiết bị phía trước, từ gần nguồn tới gần tải. */
  via?: string[];
  /** Khối đóng cắt quyết định tải có điện. */
  unit?: string;
  /** Luôn có điện khi tủ có điện (nguồn điều khiển, đèn báo). */
  always?: boolean;
  /** Cách kiểm tra nhanh tại hiện trường. */
  test: string;
};
export type Unit = {
  tag: string;
  label: string;
  /** Bit relays[] = khối đang có điện (relay đóng / contactor hút theo opto A5). */
  bit: number;
  /** Bit relays[] = đang có lệnh (KA1/KA2 của tủ RTU). */
  cmdBit?: number;
  /** Kênh lệnh PATCH /api/devices/:id/relays/:channel. */
  channel?: number;
};
export type CabinetModel = { cabinetId: string; parts: Part[]; units: Unit[] };

export type Sample = {
  timestamp: string;
  voltage: number;
  current: number;
  powerW: number;
  powerFactor?: number;
  relays?: boolean[];
};
export type Suspect = {
  /** Tủ chứa thiết bị nghi vấn (có thể là tủ khác, ví dụ Q0 tủ tổng). */
  cabinetId: string;
  tag: string;
  name: string;
  /** Khả năng tương đối 0…1 (các nghi vấn của một sự cố cộng lại ≈ 1). */
  score: number;
  reason: string;
  test: string;
};
export type Fault = {
  code: string;
  message: string;
  severity: "critical" | "warning";
  suspects?: Suspect[];
};
export type Sig = { p: number; q: number; i: number; n: number; at: string };
export type Verdict = "ok" | "dead" | "weak" | "over" | "no_feedback" | "timeout";
export type StepResult = {
  unit: string;
  label: string;
  /** Công suất đo được của khối (W). */
  c: number;
  /** Công suất kỳ vọng (W). */
  e: number;
  /** Công suất phản kháng đo được / kỳ vọng (var). */
  cq?: number;
  eq?: number;
  verdict: Verdict;
  at: string;
};
export type UnitState = {
  sig?: Sig | null;
  last?: StepResult | null;
  dead?: boolean;
  weak?: { c: number; e: number; cq: number; eq: number } | null;
  over?: { c: number; e: number } | null;
  /** Vừa thay mới: lần đóng đầu tiên có tải được lấy làm chữ ký. */
  relearn?: boolean;
};
export type SelfTest = {
  id: string;
  mode: "check" | "learn";
  status: "running" | "done" | "failed" | "cancelled";
  by: string;
  startedAt: string;
  finishedAt?: string | null;
  restore: Record<string, boolean>;
  order: string[];
  idx: number;
  phase: "base" | "on" | "off";
  phaseAt: string;
  confirmAt: string | null;
  pBase: number | null;
  qBase?: number | null;
  results: StepResult[];
  error?: string | null;
};
export type DevState = {
  units?: Record<string, UnitState>;
  base?: Sig | null;
  pending?: { unit: string; on: boolean; p: number; q: number; i: number; at: string } | null;
  deficitStreak?: number;
  drop?: { at: string; w: number; suspects: Suspect[] } | null;
  noRun?: Record<string, number>;
  test?: SelfTest | null;
  verify?: { repairId: string; since: string; streak: number } | null;
};
export type Command = { channel: number; state: boolean };

/* ------------------------------------------------------------------ Mô hình 3 tủ (bản vẽ + Tinh_toan) */
const T = {
  rcd: "Xem cần gạt. Nếu đã nhảy: cắt hết MCB nhánh, đóng lại cầu dao tổng rồi đóng từng nhánh – nhánh nào đóng vào làm nhảy là nhánh rò; đo cách điện nhánh đó (≥ 1 MΩ, 500 VDC).",
  breaker: "Xem cần gạt có ở OFF/giữa không; đo điện áp ngõ ra. Nhảy lại ngay khi đóng → đo cách điện tải phía sau.",
  fuse: "Tháo ống chì, đo thông mạch.",
  lamp: "Đo điện áp tại đui khi kênh đang BẬT: có 220 V → bóng/driver hỏng, thay bóng; không có → kiểm tra relay và dây.",
  fan: "Đo điện áp tại quạt khi kênh BẬT; quay tay cánh xem kẹt; đo tụ (µF) và điện trở cuộn dây.",
  relayA2: "Bật kênh tương ứng từ web: nghe tiếng relay, đo thông mạch COM–NO khi đèn báo kênh sáng.",
  contactor: "Có lệnh mà không hút: đo 24 VDC/220 VAC ở cuộn A1–A2. Hút mà tải không chạy: đo sụt áp từng cặp tiếp điểm chính.",
  ka: "Đo 24 VDC ở cuộn KA khi có lệnh; đo thông mạch tiếp điểm KA cấp cho cuộn K.",
  psu: "Đo điện áp ngõ ra DC khi K1 hút; ngõ ra 0 V → kiểm tra cầu chì ngõ vào rồi thay nguồn.",
  tec: "Đo 12 V tại cos sò khi K1 hút; kiểm tra dây đỏ/đen siết chặt trên +V/–V của U5 và quạt tản M3/M4 chạy.",
  pump: "Đo 12 VDC tại bơm; nghe/thử tay dòng nước ra; vệ sinh cánh bơm nếu kẹt cặn.",
  node: "Xem đèn nguồn của ESP32; đo 5 V/3,3 V; cắm USB đọc Serial để xem lỗi.",
  supply: "Đo điện áp ngõ ra (5 V / 24 V) khi tủ có điện.",
  meter: "So số đo với ampe kìm; kiểm tra CT kẹp đúng dây L, đúng chiều, dây CT không lỏng.",
  radio: "Xem RSSI trên Serial của master; kiểm tra anten, đầu SMA; thử đưa node lại gần master.",
};
const MODELS: CabinetModel[] = [
  {
    cabinetId: "cabinet-main",
    units: [],
    parts: [
      { tag: "Q0", name: "RCCB 4P 40 A 30 mA – cầu dao tổng tòa nhà", kind: "rcd", test: T.rcd },
      { tag: "QF1", name: "MCB QF1 → tủ tầng 1", kind: "breaker", test: T.breaker },
      { tag: "QF2", name: "MCB QF2 → tủ tầng 2 (RTU)", kind: "breaker", test: T.breaker },
      { tag: "QF3", name: "MCB QF3 → tủ phòng điều khiển", kind: "breaker", test: T.breaker },
      { tag: "QF4", name: "MCB QF4 C20 bảo vệ chống sét", kind: "breaker", test: T.breaker },
      { tag: "FA1", name: "Chống sét lan truyền SPD FA1", kind: "spd", test: "Xem cửa sổ báo của module SPD (xanh = tốt, đỏ = thay); tiếp điểm 11-12 hở là đã hỏng." },
      { tag: "F1", name: "Cầu chì F1 1 A – lấy áp cho PZEM0", kind: "fuse", test: T.fuse },
      { tag: "F2", name: "Cầu chì F2 – nguồn node (trước Q0)", kind: "fuse", test: T.fuse },
      { tag: "U1", name: "Nguồn HLK-5M05 5 V của node", kind: "psu", test: T.supply },
      { tag: "PZEM0", name: "Đồng hồ PZEM-004T + CT0", kind: "meter", test: T.meter },
      { tag: "A1", name: "ESP32 node 1 (tủ tổng)", kind: "node", test: T.node },
      { tag: "RF", name: "Đường ESP-NOW tủ tổng ↔ master", kind: "radio", test: T.radio },
    ],
  },
  {
    cabinetId: "cabinet-1",
    units: [
      { tag: "E1", label: "Đèn E1", bit: 0, channel: 0 },
      { tag: "E2", label: "Đèn E2", bit: 1, channel: 1 },
      { tag: "M1", label: "Quạt M1", bit: 2, channel: 2 },
      { tag: "M2", label: "Quạt M2", bit: 3, channel: 3 },
    ],
    parts: [
      { tag: "Q1", name: "RCBO 2P C16 30 mA – cầu dao tổng tủ", kind: "rcd", test: T.rcd },
      { tag: "Q2", name: "MCB 1P C6 – nhánh đèn E1, E2", kind: "breaker", test: T.breaker },
      { tag: "Q3", name: "MCB 1P C10 – nhánh quạt M1, M2", kind: "breaker", test: T.breaker },
      { tag: "Q4", name: "MCB 1P C2 – nguồn điều khiển", kind: "breaker", test: T.breaker },
      { tag: "A2", name: "Module relay 4 kênh A2", kind: "relay", test: T.relayA2 },
      { tag: "E1", name: "Đèn E1 220 V 20 W", kind: "lamp", ratedW: 20, pf: 1, via: ["Q2", "A2"], unit: "E1", test: T.lamp },
      { tag: "E2", name: "Đèn E2 220 V 20 W", kind: "lamp", ratedW: 20, pf: 1, via: ["Q2", "A2"], unit: "E2", test: T.lamp },
      { tag: "M1", name: "Quạt M1 220 V 45 W", kind: "fan", ratedW: 45, pf: 0.8, via: ["Q3", "A2"], unit: "M1", test: T.fan },
      { tag: "M2", name: "Quạt M2 220 V 45 W", kind: "fan", ratedW: 45, pf: 0.8, via: ["Q3", "A2"], unit: "M2", test: T.fan },
      { tag: "U1", name: "Nguồn HLK-5M05 + đèn báo", kind: "psu", ratedW: 10, pf: 0.6, via: ["Q4"], always: true, test: T.supply },
      { tag: "F1", name: "Cầu chì F1 1 A – lấy áp cho PZEM1", kind: "fuse", test: T.fuse },
      { tag: "PZEM1", name: "Đồng hồ PZEM-004T + CT1", kind: "meter", test: T.meter },
      { tag: "A1", name: "ESP32 node 2 (tủ tầng 1)", kind: "node", test: T.node },
      { tag: "RF", name: "Đường ESP-NOW tủ tầng 1 ↔ master", kind: "radio", test: T.radio },
    ],
  },
  {
    cabinetId: "cabinet-2",
    units: [
      { tag: "K1", label: "Cụm làm lạnh (K1)", bit: 4, cmdBit: 0, channel: 0 },
      { tag: "K2", label: "Quạt hút M5 (K2)", bit: 5, cmdBit: 1, channel: 1 },
    ],
    parts: [
      { tag: "Q0", name: "RCBO 2P C16 30 mA – cầu dao tổng tủ", kind: "rcd", test: T.rcd },
      { tag: "Q1", name: "MCB 2P C10 – nhánh quạt hút M5 (K2)", kind: "breaker", test: T.breaker },
      { tag: "Q2", name: "MCB 2P C10 – nhánh làm lạnh (K1)", kind: "breaker", test: T.breaker },
      { tag: "Q3", name: "MCB 2P C10 – điều khiển", kind: "breaker", test: T.breaker },
      { tag: "SA", name: "Công tắc AUTO/MAN/OFF", kind: "switch", test: "Đặt về AUTO: ở MAN/OFF lệnh của web không tác động tới contactor." },
      { tag: "KA1", name: "Relay trung gian KA1 24 VDC", kind: "relay", test: T.ka },
      { tag: "KA2", name: "Relay trung gian KA2 24 VDC", kind: "relay", test: T.ka },
      { tag: "K1", name: "Contactor K1 NXC-16 (làm lạnh)", kind: "contactor", test: T.contactor },
      { tag: "K2", name: "Contactor K2 NXC-12 (quạt hút)", kind: "contactor", test: T.contactor },
      { tag: "U3", name: "Nguồn U3 HDR-60-12 (bơm)", kind: "psu", ratedW: 3, pf: 0.6, via: ["Q2", "K1"], unit: "K1", test: T.psu },
      { tag: "M1", name: "Bơm M1 12 VDC → khối nước TEC", kind: "pump", ratedW: 14, pf: 0.6, via: ["Q2", "K1", "U3"], unit: "K1", test: T.pump },
      { tag: "M2", name: "Bơm M2 12 VDC → dàn lạnh", kind: "pump", ratedW: 14, pf: 0.6, via: ["Q2", "K1", "U3"], unit: "K1", test: T.pump },
      { tag: "M3", name: "Quạt tản nhiệt TEC1 (M3) 38 W", kind: "fan", ratedW: 38, pf: 0.75, via: ["Q2", "K1"], unit: "K1", test: T.fan },
      { tag: "M4", name: "Quạt tản nhiệt TEC2 (M4) 38 W", kind: "fan", ratedW: 38, pf: 0.75, via: ["Q2", "K1"], unit: "K1", test: T.fan },
      { tag: "U5", name: "Nguồn tổ ong U5 12 V 30 A (sò TEC)", kind: "psu", via: ["Q2", "K1"], unit: "K1", test: T.psu },
      { tag: "TEC1", name: "Sò TEC1 138 W", kind: "tec", ratedW: 162, pf: 0.6, via: ["Q2", "K1", "U5"], unit: "K1", test: T.tec },
      { tag: "TEC2", name: "Sò TEC2 138 W", kind: "tec", ratedW: 162, pf: 0.6, via: ["Q2", "K1", "U5"], unit: "K1", test: T.tec },
      { tag: "M5", name: "Quạt hút M5 60 W", kind: "fan", ratedW: 60, pf: 0.8, via: ["Q1", "K2"], unit: "K2", test: T.fan },
      { tag: "Y1", name: "Cửa gió Y1 (motor bước NEMA17)", kind: "damper", test: "Cấp lệnh mở/đóng, quan sát trục; đo cuộn dây motor (2 cặp, vài Ω)." },
      { tag: "A4988", name: "Driver A4988 của cửa gió", kind: "driver", test: "Đo VMOT 24 V, chân /EN mức thấp khi chạy; thay driver nếu nóng bất thường." },
      { tag: "SQ", name: "Công tắc hành trình SQ1/SQ2", kind: "limit", test: "Ấn tay từng công tắc, xem bit trên web đổi trạng thái; kiểm tra cữ chặn." },
      { tag: "A5", name: "Opto A5 PC817 – phản hồi K1/K2", kind: "opto", test: "Khi K hút, đo mức GPIO34/35 phải xuống LOW; kiểm tra điện trở hạn dòng phía 24 V." },
      { tag: "U2", name: "Nguồn U2 24 VDC + điều khiển", kind: "psu", ratedW: 18, pf: 0.6, via: ["Q3"], always: true, test: T.supply },
      { tag: "PZEM0", name: "Đồng hồ PZEM-004T + CT0", kind: "meter", test: T.meter },
      { tag: "A0", name: "ESP32 node 3 (tủ RTU)", kind: "node", test: T.node },
      { tag: "RF", name: "Đường LoRa E32 434 MHz ↔ master", kind: "radio", test: T.radio },
    ],
  },
];
export const FEEDER: Record<string, string> = { "cabinet-1": "QF1", "cabinet-2": "QF2" };
export const MAIN_ID = "cabinet-main";

export function cabinetModel(cabinetId: string): CabinetModel {
  return MODELS.find((m) => m.cabinetId === cabinetId) ?? { cabinetId, parts: [], units: [] };
}
export const allModels = () => MODELS;
const partOf = (m: CabinetModel, tag: string) => m.parts.find((p) => p.tag === tag);

/* ------------------------------------------------------------------ Ngưỡng */
/** Bậc nhảy chỉ được tính khi 2 mẫu liên tiếp cách nhau ≤ 20 s và điện áp lệch ≤ 10 V. */
const STEP_GAP_MS = 20_000;
const SETTLE_MS = 4_000;
const PHASE_TIMEOUT_MS = 45_000;
const FEEDBACK_MS = 25_000;
export const VERIFY_SAMPLES = 3;
const DEFICIT_SAMPLES = 3;

const bitOf = (r: boolean[] | undefined, b: number | undefined) => (b == null ? false : Boolean(r?.[b]));
const round1 = (x: number) => Math.round(x * 10) / 10;
/** Số cho câu chữ hiển thị: 1 chữ số thập phân, dấu phẩy kiểu Việt. */
const vn = (x: number) => String(round1(x)).replace(".", ",");

/* ------------------------------------------------------------------ Kỳ vọng công suất */
const unitLoads = (m: CabinetModel, unit: string) => m.parts.filter((p) => p.unit === unit && p.ratedW);
const ratedOf = (m: CabinetModel, unit: string) => unitLoads(m, unit).reduce((s, p) => s + (p.ratedW ?? 0), 0);
/** Q định mức (var) = P·tan(arccos PF). */
const qRated = (p: Part) => {
  const pf = Math.min(1, Math.max(0.05, p.pf ?? 0.9));
  return (p.ratedW ?? 0) * Math.tan(Math.acos(pf));
};
const ratedQOf = (m: CabinetModel, unit: string) => unitLoads(m, unit).reduce((s, p) => s + qRated(p), 0);
/** Công suất phản kháng tính từ U, I, P của PZEM: Q = √(S² − P²). */
export const qOf = (s: { voltage: number; current: number; powerW: number }) =>
  Math.sqrt(Math.max(0, (s.voltage * s.current) ** 2 - s.powerW ** 2));
/** Công suất kỳ vọng của khối: chữ ký đã học, nếu chưa có thì tổng định mức. */
export function expectedUnit(m: CabinetModel, st: DevState, unit: string) {
  const sig = st.units?.[unit]?.sig;
  return sig && sig.n >= 1 ? sig.p : ratedOf(m, unit);
}
export function expectedUnitQ(m: CabinetModel, st: DevState, unit: string) {
  const sig = st.units?.[unit]?.sig;
  return sig && sig.n >= 1 && Number.isFinite(sig.q) ? sig.q : ratedQOf(m, unit);
}
export function expectedBaseQ(m: CabinetModel, st: DevState) {
  return st.base && st.base.n >= 1 && Number.isFinite(st.base.q)
    ? st.base.q
    : m.parts.filter((p) => p.always).reduce((s, p) => s + qRated(p), 0);
}
export function expectedBase(m: CabinetModel, st: DevState) {
  return st.base && st.base.n >= 1
    ? st.base.p
    : m.parts.filter((p) => p.always).reduce((s, p) => s + (p.ratedW ?? 0), 0);
}
/** Công suất kỳ vọng của từng tải trong khối (định mức × hệ số chữ ký/định mức của khối). */
function expectedLoad(m: CabinetModel, st: DevState, p: Part) {
  const rated = ratedOf(m, p.unit!);
  return rated > 0 ? ((p.ratedW ?? 0) * expectedUnit(m, st, p.unit!)) / rated : 0;
}
function expectedLoadQ(m: CabinetModel, st: DevState, p: Part) {
  const rated = ratedQOf(m, p.unit!);
  return rated > 0 ? (qRated(p) * expectedUnitQ(m, st, p.unit!)) / rated : 0;
}

const PRIOR: Partial<Record<PartKind, number>> = {
  lamp: 1, fan: 1, pump: 1, tec: 1, psu: 0.8, breaker: 0.6, contactor: 0.5, relay: 0.5, rcd: 0.3,
};
/**
 * Độ khớp của phần mất (P, Q) với một tải/nhóm tải (e, eq). Q tách tải thuần trở (đèn) khỏi động cơ (quạt, bơm)
 * khi công suất tác dụng gần bằng nhau. `sure` = các chữ ký đã học được (tin cậy hơn định mức).
 */
const gauss2 = (w: number, wq: number | null, e: number, eq: number, sure: boolean) => {
  const sp = Math.max(4, 0.15 * e);
  let d = ((w - e) / sp) ** 2;
  if (wq != null) {
    const sq = sure ? Math.max(5, 0.2 * eq + 0.1 * e) : Math.max(8, 0.5 * eq + 0.2 * e);
    d += ((wq - eq) / sq) ** 2;
  }
  return Math.exp(-0.5 * d);
};
function share(list: Suspect[]): Suspect[] {
  const sum = list.reduce((s, x) => s + x.score, 0);
  return sum > 0
    ? list
        .map((x) => ({ ...x, score: Math.round((x.score / sum) * 100) / 100 }))
        .filter((x) => x.score >= 0.03)
        .sort((a, b) => b.score - a.score)
        .slice(0, 6)
    : [];
}
const sus = (m: CabinetModel, tag: string, score: number, reason: string, cabinetId = m.cabinetId): Suspect => {
  const p = cabinetId === m.cabinetId ? partOf(m, tag) : partOf(cabinetModel(cabinetId), tag);
  return { cabinetId, tag, name: p?.name ?? tag, score, reason, test: p?.test ?? "" };
};

/**
 * So phần công suất mất đi (w > 0) với từng tải đang có điện và từng nhóm tải (cùng MCB / contactor / bộ nguồn).
 * `onUnits` = các khối đang đóng và không bị đánh dấu hỏng.
 */
export function matchDeficit(m: CabinetModel, st: DevState, w: number, onUnits: string[], wq: number | null = null): Suspect[] {
  const loads = m.parts.filter((p) => p.unit && onUnits.includes(p.unit) && p.ratedW);
  const groups = new Map<string, number>();
  const groupsQ = new Map<string, number>();
  const sure = onUnits.every((u) => (st.units?.[u]?.sig?.n ?? 0) >= 1);
  for (const p of loads) {
    const e = expectedLoad(m, st, p);
    const eq = expectedLoadQ(m, st, p);
    for (const tag of [p.tag, ...(p.via ?? [])]) {
      groups.set(tag, (groups.get(tag) ?? 0) + e);
      groupsQ.set(tag, (groupsQ.get(tag) ?? 0) + eq);
    }
  }
  // Thiết bị trung gian chỉ là nghi vấn khi KHÔNG còn tải nào khác phía sau nó đang chạy tốt ngoài phần đã mất:
  // điều này đã nằm trong phép so công suất (nhóm Q2 = E1 + E2, mất 20 W thì Q2 không khớp).
  const out: Suspect[] = [];
  for (const [tag, e] of groups) {
    if (e <= 0) continue;
    const p = partOf(m, tag);
    const kind = p?.kind ?? "relay";
    // Khối relay A2 dùng chung cho 4 kênh: một kênh hỏng chỉ mất đúng tải của kênh đó.
    if (kind === "relay" && tag === "A2") continue;
    const score = gauss2(w, wq, e, groupsQ.get(tag) ?? 0, sure) * (PRIOR[kind] ?? 0.4);
    if (score < 0.02) continue;
    const what =
      kind === "breaker" || kind === "rcd"
        ? `nhánh sau ${tag} có tổng ≈ ${vn(e)} W – có thể đã nhảy`
        : kind === "contactor"
          ? `cụm tải qua ${tag} ≈ ${vn(e)} W – tiếp điểm chính có thể hở`
          : kind === "psu"
            ? `tải sau bộ nguồn ${tag} ≈ ${vn(e)} W – nguồn có thể mất ngõ ra`
            : `${tag} tiêu thụ ≈ ${vn(e)} W`;
    out.push(sus(m, tag, score, `Mất ${vn(w)} W${wq != null ? ` / ${vn(wq)} var` : ""}, khớp với ${what}.`));
  }
  return share(out);
}

/** Phán đoán bậc nhảy của một khối: c = công suất đo được, e = kỳ vọng. */
export function judge(c: number, e: number, relearn = false): Verdict {
  if (c < Math.max(3, 0.3 * e)) return "dead";
  if (relearn) return "ok";
  if (c < 0.7 * e) return "weak";
  if (c > 1.6 * e + 5) return "over";
  return "ok";
}
const VERDICT_TEXT: Record<Verdict, string> = {
  ok: "bình thường",
  dead: "không tiêu thụ điện",
  weak: "thiếu tải",
  over: "tiêu thụ vượt chữ ký",
  no_feedback: "có lệnh nhưng contactor không hút",
  timeout: "thiết bị không xác nhận lệnh",
};
export const verdictText = (v: Verdict) => VERDICT_TEXT[v];

function learn(sig: Sig | null | undefined, p: number, q: number, i: number, at: string): Sig {
  if (!sig || sig.n < 1) return { p: round1(p), q: round1(q), i: Math.round(i * 1000) / 1000, n: 1, at };
  const a = sig.n < 5 ? 1 / (sig.n + 1) : 0.3;
  const q0 = Number.isFinite(sig.q) ? sig.q : q;
  return {
    p: round1(sig.p + a * (p - sig.p)),
    q: round1(q0 + a * (q - q0)),
    i: Math.round((sig.i + a * (i - sig.i)) * 1000) / 1000,
    n: sig.n + 1,
    at,
  };
}

/** Ghi kết quả một bậc nhảy (bật/tắt thường ngày hoặc trong tự kiểm tra) vào trạng thái khối. */
function applyStep(m: CabinetModel, st: DevState, unit: string, c: number, cq: number, di: number, at: string, mode: "check" | "learn" = "check"): StepResult {
  const u = m.units.find((x) => x.tag === unit)!;
  const us: UnitState = { ...(st.units?.[unit] ?? {}) };
  const e = expectedUnit(m, st, unit);
  const eq = expectedUnitQ(m, st, unit);
  const verdict = judge(c, e, mode === "learn" || Boolean(us.relearn));
  us.last = { unit, label: u.label, c: round1(c), e: round1(e), cq: round1(cq), eq: round1(eq), verdict, at };
  if (verdict === "ok") {
    us.sig = mode === "learn" || us.relearn ? learn(null, c, cq, di, at) : learn(us.sig, c, cq, di, at);
    us.dead = false;
    us.weak = null;
    us.over = null;
    us.relearn = false;
  } else if (verdict === "dead") us.dead = true;
  else if (verdict === "weak") us.weak = { c: round1(c), e: round1(e), cq: round1(cq), eq: round1(eq) };
  else if (verdict === "over") us.over = { c: round1(c), e: round1(e) };
  st.units = { ...(st.units ?? {}), [unit]: us };
  return us.last;
}

/* ------------------------------------------------------------------ Sự cố theo khối & bit trạng thái */
function unitFaults(m: CabinetModel, st: DevState, relays: boolean[] | undefined): Fault[] {
  const out: Fault[] = [];
  const working = m.units.filter((u) => bitOf(relays, u.bit) && !st.units?.[u.tag]?.dead).map((u) => u.tag);
  for (const u of m.units) {
    const us = st.units?.[u.tag];
    if (!us) continue;
    const loads = unitLoads(m, u.tag);
    if (us.dead) {
      // Tải của khối + thiết bị phía trước KHÔNG nuôi tải nào khác đang chạy tốt.
      const ups = new Set(loads.flatMap((p) => p.via ?? []));
      const list: Suspect[] = [];
      if (loads.length === 1) list.push(sus(m, loads[0].tag, 0.55, `Đóng ${u.label} mà công suất gần như không đổi.`));
      else list.push(...loads.map((p) => sus(m, p.tag, 0.05, "Hiếm khi mọi tải trong cụm cùng hỏng.")));
      for (const v of ups) {
        const p = partOf(m, v);
        if (!p) continue;
        // Relay nhiều kênh: mỗi kênh có tiếp điểm riêng nên kênh khác chạy tốt không loại trừ được nó.
        const feedsWorking = m.parts.some((x) => x.unit && working.includes(x.unit) && x.unit !== u.tag && x.via?.includes(v));
        if (feedsWorking && p.kind !== "relay") continue;
        const base = p.kind === "breaker" ? 0.3 : p.kind === "contactor" ? 0.3 : p.kind === "relay" ? 0.25 : 0.15;
        list.push(
          sus(
            m,
            v,
            base,
            p.kind === "relay"
              ? `Tiếp điểm kênh ${u.tag} của ${v} có thể không đóng.`
              : p.kind === "contactor"
                ? `${v} báo đã hút (opto A5) nhưng tải không có điện – tiếp điểm chính.`
                : `${v} có thể đã nhảy/hở (không còn tải nào khác phía sau đang chạy để đối chứng).`,
          ),
        );
      }
      const last = us.last;
      out.push({
        code: `unit_dead_${u.tag}`,
        message: `${u.label} không tiêu thụ điện khi đóng${last ? ` (đo ${vn(last.c)} W, kỳ vọng ${vn(last.e)} W)` : ""}`,
        severity: "critical",
        suspects: share(list),
      });
    } else if (us.weak) {
      const missing = us.weak.e - us.weak.c;
      const list = loads.length > 1 ? matchDeficit(m, st, missing, [u.tag], us.weak.eq - us.weak.cq) : [sus(m, loads[0]?.tag ?? u.tag, 1, "Tải chạy yếu.")];
      out.push({
        code: `unit_weak_${u.tag}`,
        message: `${u.label} thiếu tải: đo ${vn(us.weak.c)} W, kỳ vọng ${vn(us.weak.e)} W (thiếu ≈ ${vn(missing)} W)`,
        severity: "warning",
        suspects: list,
      });
    } else if (us.over) {
      const motors = loads.filter((p) => p.kind === "fan" || p.kind === "pump");
      const list = (motors.length ? motors : loads).map((p) =>
        sus(m, p.tag, p.kind === "fan" || p.kind === "pump" ? 1 : 0.4, "Động cơ kẹt hoặc tụ hỏng làm dòng tăng."),
      );
      out.push({
        code: `unit_over_${u.tag}`,
        message: `${u.label} tiêu thụ vượt chữ ký: đo ${vn(us.over.c)} W, kỳ vọng ${vn(us.over.e)} W`,
        severity: "warning",
        suspects: share(list),
      });
    }
  }
  if (st.drop)
    out.push({
      code: "load_drop",
      message: `Công suất tủ thấp hơn kỳ vọng ≈ ${vn(st.drop.w)} W mà không có lệnh tắt`,
      severity: "warning",
      suspects: st.drop.suspects,
    });
  return out;
}

function statusFaults(m: CabinetModel, st: DevState, s: Sample): Fault[] {
  const r = s.relays;
  if (!r) return [];
  const out: Fault[] = [];
  if (m.cabinetId === MAIN_ID) {
    if (r[1])
      out.push({
        code: "q0_tripped",
        message: "Cầu dao tổng Q0 đã nhảy (RCCB tác động do dòng rò)",
        severity: "critical",
        suspects: share([
          sus(m, "QF1", 0.3, "Rò điện ở nhánh tủ tầng 1."),
          sus(m, "QF2", 0.3, "Rò điện ở nhánh tủ tầng 2 (động cơ, bơm nước)."),
          sus(m, "QF3", 0.2, "Rò điện ở nhánh tủ phòng điều khiển."),
          sus(m, "Q0", 0.1, "RCCB nhảy sai (nút TEST, mỏi cơ)."),
        ]),
      });
    if (r[2])
      out.push({
        code: "spd_fault",
        message: "Chống sét SPD báo hỏng",
        severity: "warning",
        suspects: share([sus(m, "FA1", 0.9, "Tiếp điểm báo từ xa của SPD đã hở."), sus(m, "QF4", 0.1, "QF4 cắt làm SPD mất điện.")]),
      });
  }
  if (m.cabinetId === "cabinet-2") {
    if (r[3])
      out.push({
        code: "damper_fault",
        message: "Cửa gió Y1 không về đúng vị trí",
        severity: "critical",
        suspects: share([
          sus(m, "Y1", 0.35, "Motor bước kẹt hoặc đứt cuộn dây."),
          sus(m, "SQ", 0.25, "Công tắc hành trình không tác động."),
          sus(m, "A4988", 0.25, "Driver không cấp dòng cho motor."),
          sus(m, "U2", 0.15, "Mất 24 V cấp VMOT."),
        ]),
      });
    const noRun = { ...(st.noRun ?? {}) };
    for (const u of m.units) {
      const miss = bitOf(r, u.cmdBit) && !bitOf(r, u.bit);
      noRun[u.tag] = miss ? (noRun[u.tag] ?? 0) + 1 : 0;
      if (noRun[u.tag] >= 2) {
        // Có điện vào tải dù opto báo không hút -> lỗi ở opto, không phải contactor.
        const draw = s.powerW - expectedBase(m, st) - m.units.filter((x) => x.tag !== u.tag && bitOf(r, x.bit)).reduce((a, x) => a + expectedUnit(m, st, x.tag), 0);
        const e = expectedUnit(m, st, u.tag);
        const optoFault = e > 0 && draw > 0.6 * e;
        out.push({
          code: `no_run_${u.tag}`,
          message: `Có lệnh AUTO nhưng ${u.tag} không hút`,
          severity: "warning",
          suspects: share(
            optoFault
              ? [sus(m, "A5", 0.8, `Tủ vẫn tiêu thụ thêm ≈ ${vn(draw)} W như khi ${u.tag} chạy – phản hồi opto sai.`), sus(m, u.tag, 0.2, "Tiếp điểm phụ.")]
              : [
                  sus(m, "SA", 0.35, "Công tắc đang ở MAN/OFF."),
                  sus(m, u.tag, 0.25, "Cuộn hút hỏng."),
                  sus(m, u.tag === "K1" ? "KA1" : "KA2", 0.2, "Relay trung gian không đóng."),
                  sus(m, "U2", 0.1, "Mất 24 VDC điều khiển."),
                  sus(m, "A5", 0.1, "Opto báo sai."),
                ],
          ),
        });
      }
    }
    st.noRun = noRun;
  }
  return out;
}

/* ------------------------------------------------------------------ Tự kiểm tra */
export function startSelfTest(m: CabinetModel, relays: boolean[] | undefined, by: string, now: string, mode: "check" | "learn" = "check", id = "t" + Date.parse(now).toString(36)): SelfTest | null {
  const units = m.units.filter((u) => u.channel != null);
  if (!units.length) return null;
  return {
    id,
    mode,
    status: "running",
    by,
    startedAt: now,
    finishedAt: null,
    restore: Object.fromEntries(units.map((u) => [String(u.channel), bitOf(relays, u.cmdBit ?? u.bit)])),
    order: units.map((u) => u.tag),
    idx: 0,
    phase: "base",
    phaseAt: now,
    confirmAt: null,
    pBase: null,
    results: [],
    error: null,
  };
}
export const selfTestStartCommands = (m: CabinetModel): Command[] =>
  m.units.filter((u) => u.channel != null).map((u) => ({ channel: u.channel!, state: false }));
export const restoreCommands = (t: SelfTest): Command[] =>
  Object.entries(t.restore).map(([ch, state]) => ({ channel: Number(ch), state }));

/** Hết thời gian chờ một bước (gọi cả khi không có mẫu mới). */
export function selfTestTimeout(m: CabinetModel, st: DevState, now: string): Command[] {
  const t = st.test;
  if (!t || t.status !== "running" || Date.parse(now) - Date.parse(t.phaseAt) <= PHASE_TIMEOUT_MS) return [];
  if (t.phase === "on") {
    const u = m.units.find((x) => x.tag === t.order[t.idx])!;
    t.results = [...t.results, { unit: u.tag, label: u.label, c: 0, e: round1(expectedUnit(m, st, u.tag)), verdict: "timeout", at: now }];
    t.phase = "off";
    t.phaseAt = now;
    t.confirmAt = null;
    return [{ channel: u.channel!, state: false }];
  }
  t.status = "failed";
  t.finishedAt = now;
  t.error = "Thiết bị không xác nhận lệnh tắt trong 45 s (tủ RTU ở MAN, mất liên lạc hoặc relay kẹt).";
  return restoreCommands(t);
}

function selfTestSample(m: CabinetModel, st: DevState, s: Sample): Command[] {
  const t = st.test!;
  const r = s.relays;
  const now = s.timestamp;
  if (!r) return [];
  const u = m.units.find((x) => x.tag === t.order[t.idx]);
  const allOff = m.units.every((x) => !bitOf(r, x.bit) && !bitOf(r, x.cmdBit));
  let confirmed = false;
  if (t.phase === "base") confirmed = allOff;
  else if (t.phase === "off") confirmed = !!u && !bitOf(r, u.bit) && !bitOf(r, u.cmdBit);
  else if (u) {
    confirmed = bitOf(r, u.bit) && (u.cmdBit == null || bitOf(r, u.cmdBit));
    if (!confirmed && u.cmdBit != null && bitOf(r, u.cmdBit) && Date.parse(now) - Date.parse(t.phaseAt) > FEEDBACK_MS) {
      t.results = [...t.results, { unit: u.tag, label: u.label, c: 0, e: round1(expectedUnit(m, st, u.tag)), verdict: "no_feedback", at: now }];
      t.phase = "off";
      t.phaseAt = now;
      t.confirmAt = null;
      return [{ channel: u.channel!, state: false }];
    }
  }
  if (!confirmed) {
    t.confirmAt = null;
    return selfTestTimeout(m, st, now);
  }
  if (!t.confirmAt) {
    t.confirmAt = now;
    return [];
  }
  if (Date.parse(now) - Date.parse(t.confirmAt) < SETTLE_MS) return [];
  // Đã ổn định: đo.
  if (t.phase === "base" || t.phase === "off") {
    t.pBase = s.powerW;
    t.qBase = qOf(s);
    if (t.phase === "base") st.base = learn(st.base, s.powerW, qOf(s), s.current, now);
    if (t.phase === "off") t.idx += 1;
    if (t.idx >= t.order.length) {
      t.status = "done";
      t.finishedAt = now;
      return restoreCommands(t);
    }
    const next = m.units.find((x) => x.tag === t.order[t.idx])!;
    t.phase = "on";
    t.phaseAt = now;
    t.confirmAt = null;
    return [{ channel: next.channel!, state: true }];
  }
  const c = s.powerW - (t.pBase ?? 0);
  const res = applyStep(m, st, u!.tag, c, qOf(s) - (t.qBase ?? 0), s.current, now, t.mode);
  t.results = [...t.results, res];
  t.phase = "off";
  t.phaseAt = now;
  t.confirmAt = null;
  return [{ channel: u!.channel!, state: false }];
}

/* ------------------------------------------------------------------ Xử lý một mẫu đo */
export type ProcessResult = { state: DevState; faults: Fault[]; commands: Command[]; testFinished: SelfTest | null };

/**
 * Gọi cho MỖI mẫu đo của một tủ (sau khi kiểm tra ngưỡng U/I).
 * Trả về trạng thái mới (lưu lại), các sự cố đang tồn tại do khoanh vùng/bit trạng thái, lệnh relay cần gửi.
 */
export function processSample(m: CabinetModel, state: DevState | null | undefined, prev: Sample | null | undefined, s: Sample): ProcessResult {
  const st: DevState = JSON.parse(JSON.stringify(state ?? {}));
  let commands: Command[] = [];
  let testFinished: SelfTest | null = null;
  const r = s.relays ?? prev?.relays;
  const gapOk =
    !!prev &&
    Date.parse(s.timestamp) - Date.parse(prev.timestamp) <= STEP_GAP_MS &&
    Date.parse(s.timestamp) > Date.parse(prev.timestamp) &&
    Math.abs(s.voltage - prev.voltage) <= 10 &&
    s.voltage > 150;
  const changed = prev?.relays && r ? m.units.filter((u) => bitOf(prev.relays, u.bit) !== bitOf(r, u.bit)) : [];

  if (st.test?.status === "running") {
    commands = selfTestSample(m, st, { ...s, relays: r });
    st.pending = null;
    st.deficitStreak = 0;
    if (st.test.status !== "running") {
      testFinished = st.test;
      st.drop = null;
    }
  } else if (m.units.length && gapOk) {
    // 1) Bậc nhảy chờ xác nhận ở mẫu trước: đo ở mẫu này (tránh dòng khởi động).
    if (st.pending && !changed.length && Date.parse(s.timestamp) - Date.parse(st.pending.at) <= STEP_GAP_MS) {
      const pd = st.pending;
      const c = pd.on ? s.powerW - pd.p : pd.p - s.powerW;
      const cq = pd.on ? qOf(s) - pd.q : pd.q - qOf(s);
      const di = Math.abs(s.current - pd.i);
      applyStep(m, st, pd.unit, c, cq, di, s.timestamp);
      st.pending = null;
      st.deficitStreak = 0;
    } else if (changed.length === 1) {
      st.pending = { unit: changed[0].tag, on: bitOf(r, changed[0].bit), p: prev!.powerW, q: qOf(prev!), i: prev!.current, at: s.timestamp };
    } else st.pending = null;
    // 2) Không có lệnh nào mà công suất lệch kỳ vọng: so với chữ ký.
    if (!changed.length && !st.pending) {
      const on = m.units.filter((u) => bitOf(r, u.bit));
      const healthy = on.filter((u) => !st.units?.[u.tag]?.dead);
      const exp =
        expectedBase(m, st) +
        healthy.reduce((a, u) => {
          const w = st.units?.[u.tag]?.weak;
          return a + (w ? w.c : expectedUnit(m, st, u.tag));
        }, 0);
      const expQ =
        expectedBaseQ(m, st) +
        healthy.reduce((a, u) => {
          const w = st.units?.[u.tag]?.weak;
          return a + (w ? w.cq : expectedUnitQ(m, st, u.tag));
        }, 0);
      const learned = healthy.every((u) => (st.units?.[u.tag]?.sig?.n ?? 0) >= 1);
      const tol = learned ? Math.max(6, 0.08 * exp) : Math.max(12, 0.2 * exp);
      const deficit = exp - s.powerW;
      // Khối đã báo hỏng mà nay lại có tải đúng kỳ vọng (tiếp xúc chập chờn / đã sửa): xoá cờ hỏng.
      for (const u of on.filter((x) => st.units?.[x.tag]?.dead)) {
        const e = expectedUnit(m, st, u.tag);
        if (Math.abs(-deficit - e) < Math.max(6, 0.3 * e)) st.units![u.tag] = { ...st.units![u.tag], dead: false };
      }
      if (deficit > tol) {
        st.deficitStreak = (st.deficitStreak ?? 0) + 1;
        if (st.deficitStreak >= DEFICIT_SAMPLES) {
          const list = matchDeficit(m, st, deficit, healthy.map((u) => u.tag), expQ - qOf(s));
          // Một khối giải thích gần trọn vẹn phần thiếu -> đánh dấu khối đó hỏng, không cần "load_drop" chung chung.
          const top = list[0];
          const topUnit = top && healthy.find((u) => u.tag === top.tag);
          if (topUnit && top.score >= 0.75 && Math.abs(deficit - expectedUnit(m, st, topUnit.tag)) < Math.max(6, 0.3 * expectedUnit(m, st, topUnit.tag))) {
            const us = { ...(st.units?.[topUnit.tag] ?? {}) };
            us.dead = true;
            us.last = { unit: topUnit.tag, label: topUnit.label, c: round1(expectedUnit(m, st, topUnit.tag) - deficit), e: round1(expectedUnit(m, st, topUnit.tag)), verdict: "dead", at: s.timestamp };
            st.units = { ...(st.units ?? {}), [topUnit.tag]: us };
            st.drop = null;
          } else st.drop = { at: st.drop?.at ?? s.timestamp, w: round1(deficit), suspects: list };
        }
      } else {
        st.deficitStreak = 0;
        st.drop = null;
        // Khối đang tắt hết: học công suất nền.
        if (!on.length && Math.abs(s.powerW - expectedBase(m, st)) < Math.max(10, 0.5 * expectedBase(m, st)))
          st.base = learn(st.base, s.powerW, qOf(s), s.current, s.timestamp);
      }
    }
  } else st.pending = null;

  const faults = [...statusFaults(m, st, { ...s, relays: r }), ...unitFaults(m, st, r)];
  return { state: st, faults, commands, testFinished };
}

/** Sau khi ghi nhận sửa chữa: đếm số mẫu bình thường liên tiếp. */
export function verifyAdvance(st: DevState, normal: boolean): boolean {
  if (!st.verify) return false;
  st.verify = { ...st.verify, streak: normal ? st.verify.streak + 1 : 0 };
  return st.verify.streak >= VERIFY_SAMPLES;
}

/** Thay thiết bị: xoá chữ ký của khối chứa nó để học lại, xoá cờ hỏng (sẽ được xác nhận lại ở lần đóng sau). */
export function onReplaced(m: CabinetModel, st: DevState, tags: string[]): DevState {
  const out: DevState = JSON.parse(JSON.stringify(st ?? {}));
  for (const tag of tags) {
    const p = partOf(m, tag);
    const unit = p?.unit ?? (m.units.some((u) => u.tag === tag) ? tag : null);
    if (unit) out.units = { ...(out.units ?? {}), [unit]: { ...(out.units?.[unit] ?? {}), relearn: true, weak: null, over: null } };
  }
  return out;
}

/* ------------------------------------------------------------------ Vượt ngưỡng U / I (ngưỡng ở backend) */
/**
 * Nghi vấn cho sự cố vượt ngưỡng: quá dòng -> động cơ đang chạy (kẹt rô-to / hỏng tụ làm dòng tăng),
 * ưu tiên khối vừa đóng gần nhất; điện áp sai -> phía nguồn cấp, không phải thiết bị trong tủ.
 */
export function thresholdSuspects(m: CabinetModel, st: DevState | null | undefined, code: string, relays: boolean[] | undefined): Suspect[] {
  const s = st ?? {};
  if (code === "overcurrent") {
    if (!m.units.length)
      return share(
        (m.cabinetId === MAIN_ID ? ["QF1", "QF2", "QF3"] : []).map((tag) => sus(m, tag, 1, "Nhánh có tải tăng bất thường – so dòng các tủ tầng để biết nhánh nào.")),
      );
    const on = m.units.filter((u) => bitOf(relays, u.bit));
    const last = on
      .map((u) => s.units?.[u.tag]?.last)
      .filter((x): x is StepResult => !!x)
      .sort((a, b) => b.at.localeCompare(a.at))[0];
    const loads = m.parts.filter((p) => p.unit && on.some((u) => u.tag === p.unit) && p.ratedW);
    return share(
      loads.map((p) => {
        const motor = p.kind === "fan" || p.kind === "pump";
        const recent = last && last.unit === p.unit;
        return sus(
          m,
          p.tag,
          (motor ? 1 : p.kind === "tec" ? 0.4 : 0.2) * (recent ? 2 : 1),
          motor ? `${p.tag} đang chạy: kẹt cánh/hỏng tụ làm dòng tăng mạnh.` : `${p.tag} đang có điện.`,
        );
      }),
    );
  }
  if (code === "overvoltage" || code === "undervoltage") {
    const grid = { cabinetId: m.cabinetId, tag: "LUOI", name: "Điện lưới cấp vào tòa nhà", score: m.cabinetId === MAIN_ID ? 0.7 : 0.4, reason: "Điện áp lưới dao động.", test: "So với điện áp tủ tổng; đo tại đầu vào tòa nhà." };
    return share(
      m.cabinetId === MAIN_ID
        ? [grid, sus(m, "Q0", 0.3, "Đầu cốt vào/ra Q0 lỏng gây sụt áp.")]
        : [
            grid,
            sus(cabinetModel(MAIN_ID), FEEDER[m.cabinetId] ?? "QF1", 0.35, "Tủ tổng bình thường mà tủ này sai: kiểm tra MCB và đầu cốt cấp tủ.", MAIN_ID),
            sus(m, m.parts.find((p) => p.kind === "rcd")?.tag ?? "Q0", 0.25, "Đầu cốt cầu dao tổng tủ lỏng."),
          ],
    );
  }
  return [];
}

/** Tiến độ tự kiểm tra để hiển thị. */
export function selfTestProgress(m: CabinetModel, t: SelfTest) {
  const total = t.order.length * 2 + 1;
  const done = t.phase === "base" ? 0 : 1 + t.idx * 2 + (t.phase === "off" ? 1 : 0);
  const unit = m.units.find((u) => u.tag === t.order[t.idx]);
  const text =
    t.status !== "running"
      ? ""
      : t.phase === "base"
        ? "Tắt tất cả kênh, đo công suất nền"
        : t.phase === "on"
          ? `Bật riêng ${unit?.label ?? t.order[t.idx]}, đo bậc nhảy`
          : `Tắt ${unit?.label ?? t.order[t.idx]}, đo lại nền`;
  // Mỗi bước cần ≈ 2 mẫu (xác nhận + ổn định), mẫu 5 s.
  return { done: Math.min(done, total), total, text, etaS: Math.max(0, (total - done) * 10) };
}

/* ------------------------------------------------------------------ Mất kết nối */
export type MainInfo = { online: boolean; closed: boolean; tripped: boolean; voltage: number | null };
export function offlineFault(m: CabinetModel, main: MainInfo | null, othersOffline: boolean, lastStep?: StepResult | null): Fault {
  const isMain = m.cabinetId === MAIN_ID;
  const node = m.parts.find((p) => p.kind === "node")?.tag ?? "A1";
  const psu = m.parts.find((p) => p.always)?.tag ?? "U1";
  let list: Suspect[];
  if (isMain)
    list = [
      sus(m, "F2", 0.15, "Cầu chì nguồn node đứt."),
      sus(m, "U1", 0.2, "Nguồn 5 V của node hỏng."),
      sus(m, node, 0.25, "ESP32 treo/hỏng."),
      sus(m, "RF", 0.15, "Sóng ESP-NOW yếu hoặc master đổi kênh WiFi."),
      { cabinetId: m.cabinetId, tag: "LUOI", name: "Điện lưới cấp vào tòa nhà", score: othersOffline ? 0.7 : 0.1, reason: othersOffline ? "Mọi tủ cùng mất kết nối: nhiều khả năng mất điện lưới." : "Node tủ tổng lấy nguồn trước Q0, chỉ mất khi mất lưới.", test: "Kiểm tra điện áp đầu vào tủ tổng, hỏi điện lực." },
    ];
  else if (main?.online && (main.tripped || !main.closed))
    list = [sus(cabinetModel(MAIN_ID), "Q0", 1, main.tripped ? "Q0 tủ tổng đã nhảy nên tủ này mất nguồn." : "Q0 tủ tổng đang cắt.", MAIN_ID)];
  else {
    const rcd = m.parts.find((p) => p.kind === "rcd")?.tag ?? "Q0";
    const leak = lastStep && lastStep.verdict !== "timeout" ? `Ngay trước khi mất kết nối, ${lastStep.label} vừa đóng – nghi rò điện ở tải này.` : "";
    list = [
      sus(m, rcd, leak ? 0.45 : 0.25, leak || "Cầu dao tổng tủ nhảy (node lấy nguồn sau cầu dao)."),
      ...(main?.online ? [sus(cabinetModel(MAIN_ID), FEEDER[m.cabinetId] ?? "QF1", 0.2, "MCB cấp tủ ở tủ tổng có thể đã nhảy.", MAIN_ID)] : []),
      sus(m, psu, 0.15, "Nguồn điều khiển / nguồn node hỏng."),
      sus(m, node, 0.15, "ESP32 treo/hỏng."),
      sus(m, "RF", 0.15, "Đường truyền vô tuyến tới master."),
    ];
  }
  return { code: "offline", message: "Mất kết nối với tủ quá 60 s", severity: "critical", suspects: share(list) };
}

/* ------------------------------------------------------------------ Tổng hợp cho trang tủ */
export type Diagnosis = {
  cabinetId: string;
  suspects: Suspect[];
  units: { tag: string; label: string; on: boolean; expected: number; learned: boolean; samples: number; last: StepResult | null; status: Verdict | "unknown" }[];
  baseW: number;
  expectedW: number | null;
  measuredW: number | null;
  /** Tủ tổng: phần công suất không thuộc 2 tủ tầng đo được (QF3 + tổn hao + rò). */
  balance?: { main: number; floors: number; other: number } | null;
  canSelfTest: boolean;
};
/** Gộp nghi vấn của các sự cố đang mở: thiết bị bị nhiều sự cố cùng chỉ tới xếp trên. */
export function mergeSuspects(faults: { severity: string; suspects?: Suspect[] }[]): Suspect[] {
  const map = new Map<string, Suspect & { miss: number }>();
  for (const f of faults) {
    const w = f.severity === "critical" ? 1 : 0.8;
    for (const s of f.suspects ?? []) {
      const k = s.cabinetId + ":" + s.tag;
      const cur = map.get(k);
      if (cur) {
        cur.miss *= 1 - s.score * w;
        if (!cur.reason.includes(s.reason)) cur.reason += " " + s.reason;
      } else map.set(k, { ...s, miss: 1 - s.score * w });
    }
  }
  return [...map.values()]
    .map(({ miss, ...s }) => ({ ...s, score: Math.round((1 - miss) * 100) / 100 }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 8);
}
export function diagnose(
  m: CabinetModel,
  st: DevState | null | undefined,
  reading: Sample | null | undefined,
  openFaults: { severity: string; suspects?: Suspect[] }[],
  balance?: Diagnosis["balance"],
): Diagnosis {
  const s = st ?? {};
  const r = reading?.relays;
  const units = m.units.map((u) => {
    const us = s.units?.[u.tag];
    const status: Verdict | "unknown" = us?.dead ? "dead" : us?.weak ? "weak" : us?.over ? "over" : us?.last ? "ok" : "unknown";
    return {
      tag: u.tag,
      label: u.label,
      on: bitOf(r, u.bit),
      expected: round1(expectedUnit(m, s, u.tag)),
      learned: (us?.sig?.n ?? 0) >= 1,
      samples: us?.sig?.n ?? 0,
      last: us?.last ?? null,
      status,
    };
  });
  const baseW = round1(expectedBase(m, s));
  const expectedW = m.units.length ? round1(baseW + units.filter((u) => u.on && u.status !== "dead").reduce((a, u) => a + u.expected, 0)) : null;
  return {
    cabinetId: m.cabinetId,
    suspects: mergeSuspects(openFaults),
    units,
    baseW,
    expectedW,
    measuredW: reading ? round1(reading.powerW) : null,
    balance: balance ?? null,
    canSelfTest: m.units.some((u) => u.channel != null),
  };
}
