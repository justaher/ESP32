// Mô hình hệ thống thật (bản vẽ Ban_ve/Tu_tong, Tu_1, Tu_2 · firmware powergrid_*):
//  - Tủ tổng MSB (cabinet-main, node "main-cabinet", ESP-NOW node 1): PZEM đo cả tòa nhà, trạng thái cầu dao tổng Q0.
//  - Tủ tầng 1  (cabinet-1, node "esp32-node-01", ESP-NOW): PZEM tổng tủ sau Q1, 4 relay đèn/quạt.
//  - Tủ tầng 2  (cabinet-2, node "cabinet-2-mcb-01", LoRa node 3): PZEM0 + CT0 cả tủ, lệnh AUTO KA1/KA2,
//    phản hồi contactor K1/K2 qua opto A5 (GPIO34/35), cửa gió Y1.
// Mọi suy luận trạng thái của web nằm ở file này để kiểm tra được và dùng chung cho bản thật lẫn bản xem thử.
import type { Device, Incident, Snapshot } from "./types";

export type Level = "ok" | "info" | "warn" | "crit" | "off";
export type CabinetKind = "main" | "floor1" | "rtu" | "generic";

/** Backend coi thiết bị trực tuyến khi lần đo gần nhất < 60 s (app.js). */
export const ONLINE_MS = 60_000;
/** Node gửi số đo mỗi ~5 s (SEND_INTERVAL_MS). */
export const SAMPLE_MS = 5_000;
/** Node tủ 2 mất liên lạc MASTER quá 120 s -> tự nhả KA1/KA2, đóng cửa gió (LINK_FAILSAFE_MS). */
export const FAILSAFE_MS = 120_000;
/** Lệnh relay chưa được thiết bị xác nhận sau khoảng này thì báo lỗi (server bỏ lệnh sau 30 s). */
export const RELAY_CONFIRM_TIMEOUT_MS = 35_000;

export const cabinetKind = (cabinetId: string): CabinetKind =>
  cabinetId === "cabinet-main"
    ? "main"
    : cabinetId === "cabinet-1"
      ? "floor1"
      : cabinetId === "cabinet-2"
        ? "rtu"
        : "generic";

export type CabinetMeta = {
  short: string;
  floor: string;
  role: string;
  link: "LoRa" | "ESP-NOW";
  linkDetail: string;
  order: number;
};
const META: Record<string, CabinetMeta> = {
  "cabinet-main": {
    short: "Tủ tổng MSB",
    floor: "Tầng hầm",
    role: "Cấp điện cả tòa nhà",
    link: "ESP-NOW",
    linkDetail: "ESP-NOW · 2,4 GHz",
    order: 0,
  },
  "cabinet-1": {
    short: "Tủ tầng 1",
    floor: "Tầng 1",
    role: "Chiếu sáng & quạt",
    link: "ESP-NOW",
    linkDetail: "ESP-NOW · 2,4 GHz",
    order: 1,
  },
  "cabinet-2": {
    short: "Tủ tầng 2",
    floor: "Tầng 2 · mái",
    role: "Điều hòa gió tươi RTU",
    link: "LoRa",
    linkDetail: "LoRa E32 · 434 MHz",
    order: 2,
  },
};
export function cabinetMeta(id: string, location = ""): CabinetMeta {
  return (
    META[id] ?? {
      short: id,
      floor: "—",
      role: "",
      link: /lora/i.test(location) ? "LoRa" : "ESP-NOW",
      linkDetail: location || "—",
      order: 9,
    }
  );
}

export const relayChannelCount = (device: Device) => {
  const kind = cabinetKind(device.cabinetId);
  return kind === "main" ? 0 : kind === "rtu" ? 2 : 4;
};
export const FLOOR1_RELAYS = ["Đèn 1", "Đèn 2", "Quạt 1", "Quạt 2"];
export const relayName = (device: Device, index: number) =>
  device.relayNames?.[index] ||
  (cabinetKind(device.cabinetId) === "floor1"
    ? FLOOR1_RELAYS[index]
    : `Relay ${index + 1}`);

/** Tủ tầng 2 – relayMask: bit0 KA1 · bit1 KA2 · bit2 cửa MỞ · bit3 cửa LỖI · bit4 K1 HÚT · bit5 K2 HÚT. */
export function rtuState(device?: Device | null) {
  const r = device?.latest?.relays;
  return {
    known: Array.isArray(r),
    ka1: Boolean(r?.[0]),
    ka2: Boolean(r?.[1]),
    damperOpen: Boolean(r?.[2]),
    damperFault: Boolean(r?.[3]),
    k1: Boolean(r?.[4]),
    k2: Boolean(r?.[5]),
  };
}
/** Tủ tổng – relayMask: bit0 Q0 ĐÓNG (OF) · bit1 Q0 NHẢY (SD) · bit2 SPD HỎNG. */
export function mainState(device?: Device | null) {
  const r = device?.latest?.relays;
  const v = device?.latest?.voltage;
  return {
    known: Array.isArray(r),
    closed: Boolean(r?.[0]),
    tripped: Boolean(r?.[1]),
    spdFault: Boolean(r?.[2]),
    grid: v == null ? null : v > 150,
  };
}
export type ContactorView = {
  level: Level;
  label: string;
  hint: string;
};
/** Đối chiếu lệnh AUTO của web (KA) với phản hồi thật của contactor (opto A5). */
export function contactorView(command: boolean, running: boolean, name: string): ContactorView {
  if (command && running)
    return { level: "ok", label: "Đang chạy theo lệnh", hint: `${name} đã hút, khớp với lệnh AUTO.` };
  if (command && !running)
    return {
      level: "warn",
      label: "Có lệnh nhưng chưa hút",
      hint: `Công tắc tại tủ có thể đang ở MAN/OFF, hoặc mạch điều khiển ${name} mất nguồn.`,
    };
  if (!command && running)
    return { level: "info", label: "Đang chạy tay (MAN)", hint: `${name} được bật tại tủ, không theo lệnh web.` };
  return { level: "off", label: "Đang dừng", hint: `Không có lệnh AUTO, ${name} đang nhả.` };
}

/* ---------- Định dạng ---------- */
export const fmt = (n: number | null | undefined, digits = 2) =>
  n == null || !Number.isFinite(n)
    ? "—"
    : n.toLocaleString("vi-VN", { maximumFractionDigits: digits, minimumFractionDigits: 0 });
export const fmtFixed = (n: number | null | undefined, digits = 1) =>
  n == null || !Number.isFinite(n)
    ? "—"
    : n.toLocaleString("vi-VN", { maximumFractionDigits: digits, minimumFractionDigits: digits });
export const dateTime = (s: string | number) =>
  new Date(s).toLocaleString("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
export const clock = (s: string | number, seconds = false) =>
  new Date(s).toLocaleTimeString("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    hour: "2-digit",
    minute: "2-digit",
    ...(seconds ? { second: "2-digit" } : {}),
  });
export function ago(ms: number) {
  if (!Number.isFinite(ms)) return "—";
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 5) return "vừa xong";
  if (s < 60) return `${s} giây trước`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} phút trước`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h} giờ trước`;
  return `${Math.floor(h / 24)} ngày trước`;
}
export function duration(ms: number) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s} giây`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} phút ${s % 60 ? (s % 60) + " giây" : ""}`.trim();
  const h = Math.floor(m / 60);
  return `${h} giờ ${m % 60} phút`;
}
export const sum = (values: (number | null | undefined)[]) =>
  values.some((v) => v != null)
    ? values.reduce<number>((s, v) => s + (v ?? 0), 0)
    : null;

/** Tuổi lần đo theo đồng hồ máy chủ (tránh lệch giờ máy người xem). */
export function sampleAge(device: Device, serverTime: string, now: number, fetchedAt: number) {
  if (!device.latest?.timestamp) return Infinity;
  const serverNow = Date.parse(serverTime) + (now - fetchedAt);
  return serverNow - Date.parse(device.latest.timestamp);
}

/* ---------- Sức khỏe hệ thống ---------- */
export type Check = {
  id: string;
  level: Level;
  title: string;
  detail: string;
  cabinetId?: string;
};
const rank: Record<Level, number> = { ok: 0, info: 1, off: 2, warn: 3, crit: 4 };
export const worst = (levels: Level[]): Level =>
  levels.reduce<Level>((w, l) => (rank[l] > rank[w] ? l : w), "ok");

export function deviceLevel(device: Device, stale: boolean): Level {
  if (!device.latest) return "off";
  if (!device.online || stale) return "crit";
  return "ok";
}

export function healthChecks(
  data: Snapshot,
  opts: { apiError: string; now: number; fetchedAt: number },
): Check[] {
  const checks: Check[] = [];
  const stale = Boolean(opts.apiError);
  if (stale)
    checks.push({
      id: "api",
      level: "crit",
      title: "Mất kết nối máy chủ",
      detail: `Số liệu đang hiển thị là bản đồng bộ lúc ${clock(data.serverTime, true)}.`,
    });
  const devices = [...data.devices].sort(
    (a, b) => cabinetMeta(a.cabinetId).order - cabinetMeta(b.cabinetId).order,
  );
  const mainDevice = devices.find((d) => cabinetKind(d.cabinetId) === "main");
  const main = mainState(mainDevice);
  const mainCut = Boolean(mainDevice?.online && main.known && (!main.closed || main.tripped));
  for (const d of devices) {
    const meta = cabinetMeta(d.cabinetId);
    const age = sampleAge(d, data.serverTime, opts.now, opts.fetchedAt);
    if (!d.latest) {
      checks.push({
        id: d.id + ":none",
        level: "off",
        title: `${meta.short}: chưa có dữ liệu`,
        detail: "Node đã khai báo nhưng chưa gửi số đo nào.",
        cabinetId: d.cabinetId,
      });
      continue;
    }
    if (!d.online) {
      checks.push({
        id: d.id + ":offline",
        level: "crit",
        title: `${meta.short}: mất kết nối`,
        detail:
          mainCut && cabinetKind(d.cabinetId) !== "main"
            ? "Cầu dao tổng Q0 đang cắt nên node tủ tầng mất nguồn."
            : `Không nhận số đo qua ${meta.link} ${Number.isFinite(age) ? ago(age) : ""}.`,
        cabinetId: d.cabinetId,
      });
      continue;
    }
    const r = d.latest;
    const t = d.thresholds;
    const kind = cabinetKind(d.cabinetId);
    let fine = true;
    // Tủ tổng đo U trước Q0: U thấp = mất điện lưới.
    if (kind === "main" && main.grid === false) {
      fine = false;
      checks.push({
        id: d.id + ":grid",
        level: "crit",
        title: "Mất điện lưới",
        detail: `Điện áp đầu vào tủ tổng ${fmt(r.voltage, 1)} V.`,
        cabinetId: d.cabinetId,
      });
    } else if (r.voltage > t.maxVoltage || r.voltage < t.minVoltage) {
      fine = false;
      checks.push({
        id: d.id + ":voltage",
        level: r.voltage > t.maxVoltage ? "crit" : "warn",
        title: `${meta.short}: điện áp ${r.voltage > t.maxVoltage ? "cao" : "thấp"}`,
        detail: `${fmt(r.voltage, 1)} V, ngưỡng ${t.minVoltage}–${t.maxVoltage} V.`,
        cabinetId: d.cabinetId,
      });
    }
    if (r.current > t.maxCurrent) {
      fine = false;
      checks.push({
        id: d.id + ":current",
        level: "crit",
        title: `${meta.short}: quá dòng`,
        detail: `${fmt(r.current, 2)} A, ngưỡng ${fmt(t.maxCurrent)} A.`,
        cabinetId: d.cabinetId,
      });
    } else if (r.current > t.maxCurrent * 0.85) {
      fine = false;
      checks.push({
        id: d.id + ":current-near",
        level: "warn",
        title: `${meta.short}: dòng gần ngưỡng`,
        detail: `${fmt(r.current, 2)} A, đã đạt ${Math.round((r.current / t.maxCurrent) * 100)} % ngưỡng ${fmt(t.maxCurrent)} A.`,
        cabinetId: d.cabinetId,
      });
    }
    if (kind === "main" && main.known) {
      if (main.tripped) {
        fine = false;
        checks.push({
          id: d.id + ":trip",
          level: "crit",
          title: "Cầu dao tổng Q0 đã nhảy",
          detail: "Tiếp điểm báo sự cố (SD) tác động. Kiểm tra tại tủ tổng trước khi đóng lại.",
          cabinetId: d.cabinetId,
        });
      } else if (!main.closed) {
        fine = false;
        checks.push({
          id: d.id + ":open",
          level: "warn",
          title: "Cầu dao tổng Q0 đang cắt",
          detail: "Q0 được cắt bằng tay, các tủ tầng không có điện.",
          cabinetId: d.cabinetId,
        });
      }
      if (main.spdFault) {
        fine = false;
        checks.push({
          id: d.id + ":spd",
          level: "warn",
          title: "Chống sét SPD hỏng",
          detail: "Tiếp điểm báo từ xa của SPD đã hở. Cần thay module SPD.",
          cabinetId: d.cabinetId,
        });
      }
    }
    if (kind === "rtu") {
      const s = rtuState(d);
      if (s.damperFault) {
        fine = false;
        checks.push({
          id: d.id + ":damper",
          level: "crit",
          title: "Cửa gió Y1 báo lỗi",
          detail: "Motor bước không về đúng vị trí. Quạt M5 sẽ không chạy AUTO.",
          cabinetId: d.cabinetId,
        });
      }
      for (const [cmd, run, name] of [
        [s.ka1, s.k1, "K1"],
        [s.ka2, s.k2, "K2"],
      ] as const) {
        const v = contactorView(cmd, run, name);
        if (v.level === "warn" || v.level === "info") {
          if (v.level === "warn") fine = false;
          checks.push({
            id: d.id + ":" + name,
            level: v.level,
            title: `${name}: ${v.label.toLowerCase()}`,
            detail: v.hint,
            cabinetId: d.cabinetId,
          });
        }
      }
    }
    if (fine)
      checks.push({
        id: d.id + ":ok",
        level: stale ? "off" : "ok",
        title: `${meta.short}: bình thường`,
        detail: `Số đo trong ngưỡng, cập nhật ${ago(age)} qua ${meta.link}.`,
        cabinetId: d.cabinetId,
      });
  }
  const active = data.incidents.filter((i) => i.status === "open" && i.active);
  for (const i of active)
    if (!checks.some((c) => c.cabinetId === i.cabinetId && c.level === "crit"))
      checks.push({
        id: "incident:" + i.id,
        level: i.severity === "critical" ? "crit" : "warn",
        title: i.message,
        detail: `Đang xảy ra từ ${clock(i.createdAt)}.`,
        cabinetId: i.cabinetId,
      });
  return checks;
}

export const LEVEL_TEXT: Record<Level, string> = {
  ok: "Bình thường",
  info: "Lưu ý",
  warn: "Cần chú ý",
  crit: "Sự cố",
  off: "Không có dữ liệu",
};

export function headline(level: Level, stale: boolean) {
  if (stale) return "Đang mất kết nối máy chủ";
  return level === "ok" || level === "info"
    ? "Hệ thống đang hoạt động bình thường"
    : level === "warn"
      ? "Hệ thống cần được chú ý"
      : level === "crit"
        ? "Có sự cố cần xử lý"
        : "Đang chờ dữ liệu từ thiết bị";
}

export const incidentStage = (i: Incident) =>
  i.status === "resolved" ? "resolved" : i.active ? "active" : "recovered";

/* ---------- Nhật ký vận hành (so sánh 2 lần đồng bộ liên tiếp) ---------- */
export type LogEvent = {
  id: string;
  at: string;
  level: Level;
  kind: "device" | "command" | "incident" | "system";
  cabinetId?: string;
  title: string;
  detail?: string;
};
const BIT_TEXT: Record<CabinetKind, [string, string][]> = {
  main: [
    ["Cầu dao tổng Q0 ĐÓNG", "Cầu dao tổng Q0 CẮT"],
    ["Q0 báo NHẢY (SD)", "Q0 hết báo nhảy"],
    ["SPD báo HỎNG", "SPD trở lại bình thường"],
  ],
  rtu: [
    ["Lệnh AUTO KA1 (cụm làm lạnh) BẬT", "Lệnh AUTO KA1 (cụm làm lạnh) TẮT"],
    ["Lệnh AUTO KA2 (quạt hút M5) BẬT", "Lệnh AUTO KA2 (quạt hút M5) TẮT"],
    ["Cửa gió Y1 MỞ", "Cửa gió Y1 ĐÓNG"],
    ["Cửa gió Y1 báo LỖI", "Cửa gió Y1 hết lỗi"],
    ["Contactor K1 HÚT (opto A5)", "Contactor K1 NHẢ (opto A5)"],
    ["Contactor K2 HÚT (opto A5)", "Contactor K2 NHẢ (opto A5)"],
  ],
  floor1: FLOOR1_RELAYS.map((n) => [`${n} BẬT`, `${n} TẮT`] as [string, string]),
  generic: [],
};
const BIT_LEVEL: Partial<Record<CabinetKind, Level[][]>> = {
  main: [
    ["ok", "warn"],
    ["crit", "ok"],
    ["warn", "ok"],
  ],
  rtu: [
    ["info", "info"],
    ["info", "info"],
    ["info", "info"],
    ["crit", "ok"],
    ["ok", "off"],
    ["ok", "off"],
  ],
};
let seq = 0;
const eid = () => `${Date.now().toString(36)}-${(seq++).toString(36)}`;
export function diffSnapshots(prev: Snapshot, next: Snapshot): LogEvent[] {
  const out: LogEvent[] = [];
  const at = next.serverTime;
  for (const d of next.devices) {
    const p = prev.devices.find((x) => x.id === d.id);
    if (!p) continue;
    const meta = cabinetMeta(d.cabinetId);
    if (p.online !== d.online && d.latest)
      out.push({
        id: eid(),
        at,
        level: d.online ? "ok" : "crit",
        kind: "device",
        cabinetId: d.cabinetId,
        title: d.online ? `${meta.short} kết nối lại` : `${meta.short} mất kết nối`,
        detail: d.online ? `Nhận lại số đo qua ${meta.linkDetail}.` : `Quá 60 s không có số đo qua ${meta.linkDetail}.`,
      });
    const kind = cabinetKind(d.cabinetId);
    const a = p.latest?.relays,
      b = d.latest?.relays;
    if (!a || !b) continue;
    b.forEach((value, i) => {
      if (Boolean(a[i]) === value) return;
      const text = BIT_TEXT[kind][i] ?? [`${relayName(d, i)} BẬT`, `${relayName(d, i)} TẮT`];
      out.push({
        id: eid(),
        at,
        level: BIT_LEVEL[kind]?.[i]?.[value ? 0 : 1] ?? "info",
        kind: "device",
        cabinetId: d.cabinetId,
        title: `${meta.short}: ${value ? text[0] : text[1]}`,
      });
    });
  }
  for (const i of next.incidents) {
    const p = prev.incidents.find((x) => x.id === i.id);
    const meta = cabinetMeta(i.cabinetId);
    if (!p)
      out.push({
        id: eid(),
        at: i.createdAt,
        level: i.severity === "critical" ? "crit" : "warn",
        kind: "incident",
        cabinetId: i.cabinetId,
        title: `Cảnh báo mới · ${meta.short}`,
        detail: i.message,
      });
    else if (p.active && !i.active)
      out.push({
        id: eid(),
        at: i.recoveredAt || at,
        level: "ok",
        kind: "incident",
        cabinetId: i.cabinetId,
        title: `Thông số trở lại bình thường · ${meta.short}`,
        detail: i.message,
      });
    else if (p.status !== "resolved" && i.status === "resolved")
      out.push({
        id: eid(),
        at: i.resolvedAt || at,
        level: "ok",
        kind: "incident",
        cabinetId: i.cabinetId,
        title: `Đã hoàn tất xử lý · ${meta.short}`,
        detail: i.note ? `${i.message} – ${i.note}` : i.message,
      });
  }
  return out;
}
export const newEventId = eid;
