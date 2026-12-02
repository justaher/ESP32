// Kiểu dữ liệu khớp đúng phản hồi của backend (backend/src/app.js, docs/API.md).
import type { Diagnosis, SelfTest, Suspect } from "./diagnosis";
export type { Diagnosis, SelfTest, Suspect } from "./diagnosis";
export type Reading = {
  deviceId: string;
  timestamp: string;
  voltage: number;
  current: number;
  powerW: number;
  energyKwh: number;
  frequency?: number;
  powerFactor?: number;
  temperature?: number;
  /** relayMask đã tách bit: lệnh relay + bit trạng thái (xem lib/model.ts). */
  relays?: boolean[];
  /** null = đo bình thường; "baseline" | "gap" | "counter_reset" = mốc mới của bộ đếm kWh. */
  quality?: string | null;
  receivedAt?: string;
};
export type Cabinet = {
  id: string;
  name: string;
  location: string;
  description: string;
};
export type Device = {
  id: string;
  cabinetId: string;
  name: string;
  type: string;
  ratedPowerW: number;
  relayNames?: string[];
  thresholds: {
    minVoltage: number;
    maxVoltage: number;
    maxCurrent: number;
    maxTemperature: number;
  };
  latest: Reading | null;
  online: boolean;
};
export type Incident = {
  id: string;
  deviceId: string;
  cabinetId: string;
  code?: string;
  message: string;
  severity: string;
  status: string;
  active: boolean;
  createdAt: string;
  lastSeenAt?: string;
  recoveredAt: string | null;
  resolvedAt: string | null;
  note: string | null;
  resolvedBy?: string;
  /** Thiết bị trong tủ bị nghi (khoanh vùng), xếp theo khả năng. */
  suspects?: Suspect[];
  /** Thông số lúc phát sinh và lúc chạy lại bình thường. */
  reading?: ReadingSnap | null;
  recoveredReading?: ReadingSnap | null;
  /** Phiếu sửa chữa đã đóng sự cố này. */
  repairId?: string;
  autoResolved?: boolean;
};
export type ReadingSnap = {
  timestamp: string;
  voltage: number;
  current: number;
  powerW: number;
  powerFactor?: number;
  frequency?: number;
  relays?: boolean[];
};
/** Thiết bị bên trong tủ (danh mục theo bản vẽ + lịch sử sửa/thay). */
export type Component = {
  id: string;
  cabinetId: string;
  tag: string;
  name: string;
  kind: string;
  ratedW: number | null;
  unit: string | null;
  test: string;
  model: string | null;
  serial: string | null;
  installedAt: string | null;
  repairCount: number;
  replaceCount: number;
  lastRepairAt: string | null;
  lastAction: { action: "repair" | "replace"; note: string | null; at: string; by: string; repairId: string } | null;
  status: "ok" | "verifying";
};
export type RepairAction = { tag: string; action: "repair" | "replace"; model?: string; serial?: string; note?: string; name?: string };
export type RepairInput = { cabinetId: string; actions: RepairAction[]; note: string; selfTest?: boolean };
export type Repair = {
  id: string;
  cabinetId: string;
  actions: RepairAction[];
  note: string;
  createdBy: string;
  createdAt: string;
  status: "verifying" | "done" | "cancelled" | "superseded";
  devices: string[];
  incidentIds: string[];
  before: Record<string, ReadingSnap | null>;
  verified: Record<string, { at: string; reading: ReadingSnap | null }>;
  after: Record<string, ReadingSnap | null> | null;
  closedIncidents?: string[];
  doneAt?: string;
  selfTest?: boolean;
};
export type Snapshot = {
  cabinets: Cabinet[];
  devices: Device[];
  incidents: Incident[];
  incidentHistoryLimit?: number;
  todayKwh: number | null;
  monthKwh: number | null;
  dailyByDevice: Record<string, number | null>;
  serverTime: string;
  /** Khoanh vùng & sửa chữa (backend mới; bản cũ không có các trường này). */
  components?: Component[];
  repairs?: Repair[];
  diagnoses?: Record<string, Diagnosis>;
  selfTests?: Record<string, SelfTest | null>;
  verifying?: Record<string, { repairId: string; since: string; streak: number } | null>;
};
export type EnergyRow = {
  date: string;
  cabinet1: number | null;
  cabinet2: number | null;
  cabinetMain?: number | null;
  total: number | null;
  coverageSeconds?: number;
};
export type Period = "week" | "month" | "year";

/** Nguồn dữ liệu của bảng điều khiển: backend thật (Firebase + API) hoặc mô phỏng xem thử. */
export interface DataSource {
  kind: "live" | "demo";
  /** Chu kỳ làm mới /api/bootstrap (ms). */
  pollMs: number;
  bootstrap(signal?: AbortSignal): Promise<Snapshot>;
  energy(
    query: { period: Period; anchor: string; deviceId?: string },
    signal?: AbortSignal,
  ): Promise<EnergyRow[]>;
  setRelay(deviceId: string, channel: number, state: boolean): Promise<void>;
  resolve(incidentId: string, note: string): Promise<void>;
  startSelfTest(deviceId: string, mode?: "check" | "learn"): Promise<void>;
  cancelSelfTest(deviceId: string): Promise<void>;
  createRepair(input: RepairInput): Promise<Repair>;
  cancelRepair(id: string): Promise<void>;
  updateComponent(id: string, patch: { model?: string | null; serial?: string | null; installedAt?: string | null }): Promise<void>;
}
