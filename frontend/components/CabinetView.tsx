"use client";
// Trang chi tiết một tủ: thông số điện theo ngưỡng, trạng thái/điều khiển theo loại tủ, sơ đồ mạch, lịch sử.
import { useState } from "react";
import type { ReactNode } from "react";
import {
  ArrowUpRight,
  Building2,
  Cable,
  Fan,
  Lightbulb,
  LoaderCircle,
  Power,
  ShieldCheck,
  Snowflake,
  Wind,
  Zap,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { Cabinet, DataSource, Device, Incident, Snapshot } from "../lib/types";
import type { Level } from "../lib/model";
import {
  ago,
  cabinetKind,
  cabinetMeta,
  contactorView,
  dateTime,
  duration,
  FAILSAFE_MS,
  fmt,
  mainState,
  relayChannelCount,
  relayName,
  rtuState,
  sampleAge,
  sum,
} from "../lib/model";
import { DEVICE_SERIES, SERIES, TrendChart } from "./Charts";
import type { TrendPoint } from "./Charts";
import { EnergyPanel } from "./Energy";
import { Dot, Meter, Segmented, StatusPill } from "./ui";
import { IncidentList } from "./Events";
import { ComponentsCard, DiagnosisCard, RepairCard } from "./Repair";
import type { Notify } from "./Repair";

export type RelayUi = {
  saving: Record<string, boolean>;
  pending: Record<string, boolean>;
  request: (device: Device, channel: number, state: boolean) => void;
};

export function CabinetView({
  cabinet,
  data,
  source,
  tick,
  now,
  fetchedAt,
  stale,
  trend,
  relay,
  onResolve,
  onOpenEvents,
  onOpenCabinet,
  notify,
  onChanged,
}: {
  cabinet: Cabinet;
  data: Snapshot;
  source: DataSource;
  tick: number;
  now: number;
  fetchedAt: number;
  stale: boolean;
  trend: TrendPoint[];
  relay: RelayUi;
  onResolve: (i: Incident) => void;
  onOpenEvents: () => void;
  onOpenCabinet: (id: string) => void;
  notify: Notify;
  onChanged: () => void;
}) {
  const devices = data.devices.filter((d) => d.cabinetId === cabinet.id);
  const [chosen, setChosen] = useState<string | null>(null);
  const device = devices.find((d) => d.id === chosen) ?? devices[0];
  const meta = cabinetMeta(cabinet.id, cabinet.location);
  const kind = cabinetKind(cabinet.id);
  const incidents = data.incidents.filter((i) => i.cabinetId === cabinet.id);

  if (!device)
    return (
      <section className="card empty-state">
        <Building2 size={28} />
        <h2>Tủ chưa có thiết bị</h2>
        <p>
          Node sẽ xuất hiện sau khi MASTER gọi <code>POST /api/devices/register</code> với mã tủ <code>{cabinet.id}</code>.
        </p>
      </section>
    );

  const age = sampleAge(device, data.serverTime, now, fetchedAt);
  const live = device.online && !stale;
  const r = device.latest;
  const t = device.thresholds;
  const series = DEVICE_SERIES[device.id] ?? "cabinet-1";

  return (
    <div className="stack">
      {devices.length > 1 && (
        <Segmented
          label="Chọn thiết bị trong tủ"
          value={device.id}
          options={devices.map((d) => ({ value: d.id, label: d.name }))}
          onChange={setChosen}
        />
      )}

      <section className="card cab-hero">
        <div className="cab-hero-main">
          <div className="cab-hero-top">
            <StatusPill level={!r ? "off" : live ? "ok" : "crit"} pulse={live}>
              {!r ? "Chưa có dữ liệu" : live ? "Trực tuyến" : "Mất kết nối"}
            </StatusPill>
            <span className="chip">{meta.linkDetail}</span>
            <span className="chip mono">{device.id}</span>
          </div>
          <h2 className="cab-name">{cabinet.name}</h2>
          <p className="cab-desc">{cabinet.description}</p>
        </div>
        <dl className="cab-facts">
          <div>
            <dt>Lần đo gần nhất</dt>
            <dd>
              {r ? dateTime(r.timestamp) : "—"}
              <small>{r ? ago(age) : "Node chưa gửi số đo"}</small>
            </dd>
          </div>
          <div>
            <dt>Vị trí</dt>
            <dd>
              {meta.floor}
              <small>{meta.role}</small>
            </dd>
          </div>
          <div>
            <dt>Ngưỡng cảnh báo</dt>
            <dd>
              {t.minVoltage}–{t.maxVoltage} V · {fmt(t.maxCurrent)} A
              <small>Khai báo từ MASTER khi đăng ký</small>
            </dd>
          </div>
        </dl>
      </section>

      {r && !live && (
        <div className="notice lv-crit" role="status">
          <b>{stale ? "Mất kết nối máy chủ." : `Không nhận được số đo ${ago(age)}.`}</b> Các thông số dưới đây là lần đo
          gần nhất, không phải giá trị hiện tại.
          {kind === "rtu" && !stale && (
            <>
              {" "}
              Nếu node mất liên lạc với MASTER quá {FAILSAFE_MS / 1000} s, node tự nhả KA1/KA2 và đóng cửa gió
              {Number.isFinite(age) && age > FAILSAFE_MS
                ? ` (đã quá ${duration(age)}, fail-safe nhiều khả năng đã tác động).`
                : ` (còn khoảng ${Math.max(0, Math.round((FAILSAFE_MS - age) / 1000))} s).`}
            </>
          )}
        </div>
      )}
      {r?.quality && r.quality !== "measured" && (
        <div className="notice lv-info">
          Bộ đếm điện năng vừa lấy mốc mới ({r.quality === "gap" ? "mất dữ liệu trên 15 phút" : r.quality === "counter_reset" ? "bộ đếm PZEM bị đặt lại" : "mẫu đầu tiên"}). Khoảng này không được cộng vào thống kê.
        </div>
      )}

      <section className="card">
        <header className="card-head">
          <div>
            <h2>Thông số điện</h2>
            <p className="caption">
              {kind === "main"
                ? "PZEM-004T 100A · áp đo trước Q0, dòng đo sau Q0 = cả tòa nhà"
                : kind === "rtu"
                  ? "PZEM0 + CT0 · đo cả tủ sau Q0, trước thanh cái"
                  : "PZEM-004T + CT · đo tổng tủ sau Q1"}
            </p>
          </div>
          <span className={"live-tag" + (live ? " on" : "")}>
            <Dot level={live ? "ok" : "off"} pulse={live} /> {live ? "Trực tiếp" : "Lần đo cuối"}
          </span>
        </header>
        <div className="meters">
          <Meter label="Điện áp" value={r?.voltage} unit="V" min={180} max={260} low={t.minVoltage} high={t.maxVoltage} note={`ngưỡng ${t.minVoltage}–${t.maxVoltage} V`} />
          <Meter label="Dòng điện" value={r?.current} unit="A" digits={2} min={0} max={Math.ceil(t.maxCurrent * 1.4)} high={t.maxCurrent} warnAt={t.maxCurrent * 0.85} note={`ngưỡng ${fmt(t.maxCurrent)} A`} />
          <Meter label="Công suất" value={r?.powerW} unit="W" digits={0} min={0} max={Math.ceil((device.ratedPowerW * 1.25) / 50) * 50} warnAt={device.ratedPowerW} note={`định mức ${fmt(device.ratedPowerW, 0)} W`} />
        </div>
        <div className="mini-stats">
          <Mini label="Hôm nay" value={fmt(data.dailyByDevice[device.id], 2)} unit="kWh" />
          <Mini label="Chỉ số công tơ" value={fmt(r?.energyKwh, 2)} unit="kWh" />
          <Mini label="Hệ số công suất" value={fmt(r?.powerFactor, 2)} unit="cos φ" />
          <Mini label="Tần số" value={fmt(r?.frequency, 2)} unit="Hz" />
          {r?.temperature != null && <Mini label="Nhiệt độ" value={fmt(r.temperature, 1)} unit="°C" />}
        </div>
      </section>

      {kind === "main" && <MainPanel device={device} data={data} stale={stale} onOpenCabinet={onOpenCabinet} />}
      {kind === "rtu" && <RtuPanel device={device} live={live} relay={relay} />}
      {(kind === "floor1" || kind === "generic") && relayChannelCount(device) > 0 && (
        <RelayPanel device={device} live={live} relay={relay} />
      )}

      <DiagnosisCard device={device} data={data} source={source} live={live} notify={notify} onChanged={onChanged} />

      <div className="grid-2">
        <section className="card">
          <header className="card-head">
            <div>
              <h2>Mạch động lực & thiết bị</h2>
              <p className="caption">Theo bản vẽ tủ · trạng thái lấy từ node</p>
            </div>
            <Cable size={18} className="muted" />
          </header>
          <CircuitTree device={device} data={data} live={live} />
        </section>
        <section className="card">
          <header className="card-head">
            <div>
              <h2>Công suất gần đây</h2>
              <p className="caption">
                {source.kind === "demo" ? "W · 60 phút gần nhất (mô phỏng)" : "W · ghi nhận từ khi mở trang, mỗi 10 s"}
              </p>
            </div>
          </header>
          <TrendChart
            points={trend}
            height={250}
            series={[{ key: device.id, label: SERIES[series].label, color: SERIES[series].color }]}
          />
        </section>
      </div>

      <EnergyPanel
        source={source}
        tick={tick}
        deviceId={device.id}
        single={series}
        caption={`${meta.short} · kWh theo ngày/tháng`}
        idPrefix={"energy-" + cabinet.id}
      />

      <section className="card">
        <header className="card-head">
          <div>
            <h2>Cảnh báo của tủ</h2>
            <p className="caption">Phát sinh, khôi phục và ghi chú xử lý được lưu trên máy chủ</p>
          </div>
          <button type="button" className="text-btn" onClick={onOpenEvents}>
            Tất cả nhật ký <ArrowUpRight size={14} />
          </button>
        </header>
        <IncidentList incidents={incidents.slice(0, 6)} data={data} onResolve={onResolve} compact />
      </section>

      <RepairCard device={device} data={data} source={source} live={live} notify={notify} onChanged={onChanged} />
      <ComponentsCard device={device} data={data} source={source} live={live} notify={notify} onChanged={onChanged} />
    </div>
  );
}

function Mini({ label, value, unit }: { label: string; value: string; unit: string }) {
  return (
    <div className="mini">
      <span className="label">{label}</span>
      <b>{value}</b>
      <small>{unit}</small>
    </div>
  );
}

/* ---------- Tủ tổng: điện lưới, Q0, SPD, phân bổ công suất ---------- */
function MainPanel({
  device,
  data,
  stale,
  onOpenCabinet,
}: {
  device: Device;
  data: Snapshot;
  stale: boolean;
  onOpenCabinet: (id: string) => void;
}) {
  const s = mainState(device);
  const v = device.latest?.voltage;
  const tiles: { icon: LucideIcon; label: string; value: string; level: Level; hint: string }[] = [
    {
      icon: Zap,
      label: "Điện lưới",
      value: s.grid == null ? "—" : s.grid ? `Có điện · ${fmt(v, 1)} V` : "MẤT ĐIỆN",
      level: s.grid == null ? "off" : s.grid ? "ok" : "crit",
      hint: "Đo trước Q0 qua cầu chì F1",
    },
    {
      icon: Power,
      label: "Cầu dao tổng Q0",
      value: !s.known ? "—" : s.tripped ? "NHẢY do sự cố" : s.closed ? "ĐÓNG · tòa nhà có điện" : "CẮT bằng tay",
      level: !s.known ? "off" : s.tripped ? "crit" : s.closed ? "ok" : "warn",
      hint: "Tiếp điểm phụ iOF (đóng) · iSD (nhảy)",
    },
    {
      icon: ShieldCheck,
      label: "Chống sét SPD",
      value: !s.known ? "—" : s.spdFault ? "HỎNG · cần thay" : "Bình thường",
      level: !s.known ? "off" : s.spdFault ? "warn" : "ok",
      hint: "Tiếp điểm báo từ xa của SPD (qua QF4)",
    },
  ];
  // Phân bổ công suất: MSB = tủ 1 + tủ 2 + tải chung/tổn hao (kiểm tra chéo giữa các đồng hồ).
  const pick = (id: string) => {
    const d = data.devices.find((x) => x.cabinetId === id);
    return d?.online && !stale ? (d.latest?.powerW ?? null) : null;
  };
  const total = device.online && !stale ? (device.latest?.powerW ?? null) : null;
  const p1 = pick("cabinet-1"),
    p2 = pick("cabinet-2");
  const floors = sum([p1, p2]);
  const other = total != null && floors != null ? Math.max(0, total - floors) : null;
  const parts = [
    { id: "cabinet-1", label: "Tủ tầng 1", value: p1, color: SERIES["cabinet-1"].color },
    { id: "cabinet-2", label: "Tủ tầng 2", value: p2, color: SERIES["cabinet-2"].color },
    { id: "", label: "Tải chung & tổn hao", value: other, color: SERIES.other.color },
  ];
  return (
    <div className="grid-2">
      <section className="card">
        <header className="card-head">
          <div>
            <h2>Trạng thái tủ tổng</h2>
            <p className="caption">Chỉ giám sát · không cho cắt điện tòa nhà từ xa (chủ ý an toàn)</p>
          </div>
        </header>
        <div className="state-tiles">
          {tiles.map((x) => (
            <div key={x.label} className={`state-tile lv-${x.level}`}>
              <span className="state-icon">
                <x.icon size={20} />
              </span>
              <div>
                <span className="label">{x.label}</span>
                <b>{x.value}</b>
                <small>{x.hint}</small>
              </div>
              <StatusPill level={x.level} />
            </div>
          ))}
        </div>
      </section>
      <section className="card">
        <header className="card-head">
          <div>
            <h2>Công suất được chia cho đâu</h2>
            <p className="caption">Đối chiếu đồng hồ tổng với đồng hồ từng tầng</p>
          </div>
        </header>
        {total == null ? (
          <div className="empty">Cần số đo trực tuyến của tủ tổng.</div>
        ) : (
          <>
            <div className="split-total">
              <b>{fmt(total, 0)}</b> <small>W toàn tòa nhà</small>
            </div>
            <div className="split-bar" role="img" aria-label="Tỷ trọng công suất theo tủ">
              {parts.map((p) =>
                p.value ? (
                  <span key={p.label} style={{ width: `${(p.value / Math.max(total, 1)) * 100}%`, background: p.color }} />
                ) : null,
              )}
            </div>
            <ul className="split-list">
              {parts.map((p) => (
                <li key={p.label}>
                  <i style={{ background: p.color }} />
                  {p.id ? (
                    <button type="button" className="link" onClick={() => onOpenCabinet(p.id)}>
                      {p.label}
                    </button>
                  ) : (
                    <span>{p.label}</span>
                  )}
                  <b>{fmt(p.value, 0)} W</b>
                  <small>{p.value != null && total ? Math.round((p.value / total) * 100) + " %" : "—"}</small>
                </li>
              ))}
            </ul>
            <p className="footnote">
              Tải chung & tổn hao = tủ tổng − (tủ 1 + tủ 2): gồm node, dây dẫn và sai số giữa các PZEM. Giá trị
              lớn bất thường là dấu hiệu rò rỉ hoặc tải lạ cần kiểm tra.
            </p>
          </>
        )}
      </section>
    </div>
  );
}

/* ---------- Tủ tầng 2: lệnh AUTO KA1/KA2 + phản hồi K1/K2 (opto A5) + cửa gió ---------- */
function RtuPanel({ device, live, relay }: { device: Device; live: boolean; relay: RelayUi }) {
  const s = rtuState(device);
  const damper = s.damperFault ? "fault" : s.damperOpen ? "open" : "closed";
  const channels = [
    {
      index: 0,
      icon: Snowflake,
      anim: "cool",
      title: "Cụm làm lạnh",
      code: "K1 · NXC-16",
      sub: "Bơm 12 VDC · quạt TEC M3/M4 · nguồn sò TEC U5",
      cmd: s.ka1,
      run: s.k1,
      ka: "KA1",
      k: "K1",
    },
    {
      index: 1,
      icon: Fan,
      anim: "fan",
      title: "Quạt hút M5",
      code: "K2 · NXC-12",
      sub: "Chỉ chạy khi cửa gió Y1 đã mở",
      cmd: s.ka2,
      run: s.k2,
      ka: "KA2",
      k: "K2",
    },
  ];
  return (
    <section className="card">
      <header className="card-head">
        <div>
          <h2>Điều khiển cụm RTU</h2>
          <p className="caption">
            Lệnh từ web đóng relay KA1/KA2 · chỉ có tác dụng khi công tắc tại tủ ở <b>AUTO</b> · trạng thái thật đọc từ
            opto A5
          </p>
        </div>
        <span className={`chip damper lv-${damper === "fault" ? "crit" : damper === "open" ? "ok" : "off"}`}>
          <Wind size={14} /> Cửa gió Y1: {damper === "fault" ? "LỖI" : damper === "open" ? "MỞ" : "ĐÓNG"}
        </span>
      </header>
      <div className="ctl-grid">
        {channels.map((c) => {
          const key = `${device.id}:${c.index}`;
          const view = contactorView(c.cmd, c.run, c.k);
          const waiting = relay.saving[key] || Object.hasOwn(relay.pending, key);
          const target = Object.hasOwn(relay.pending, key) ? relay.pending[key] : null;
          return (
            <article key={c.index} className={`ctl-card lv-${view.level}`}>
              <div className="ctl-head">
                <span className={`ctl-icon ${c.anim} ${c.run ? "running" : ""}`}>
                  <c.icon size={24} />
                </span>
                <div>
                  <h3>{c.title}</h3>
                  <small className="mono">{c.code}</small>
                </div>
                <StatusPill level={view.level}>{view.label}</StatusPill>
              </div>
              <p className="ctl-sub">{c.sub}</p>
              <dl className="ctl-rows">
                <div>
                  <dt>Lệnh AUTO ({c.ka})</dt>
                  <dd className={c.cmd ? "on" : ""}>{s.known ? (c.cmd ? "BẬT" : "TẮT") : "—"}</dd>
                </div>
                <div>
                  <dt>Contactor {c.k} · opto A5</dt>
                  <dd className={c.run ? "on" : ""}>{s.known ? (c.run ? "ĐANG HÚT" : "NHẢ") : "—"}</dd>
                </div>
              </dl>
              <p className="ctl-hint">{view.hint}</p>
              <SwitchButton
                on={c.cmd}
                waiting={waiting}
                target={target}
                disabled={!live || waiting}
                reason={!live ? "Node đang mất kết nối, lệnh sẽ không tới được tủ." : undefined}
                onClick={() => relay.request(device, c.index, !c.cmd)}
                label={c.title}
              />
            </article>
          );
        })}
      </div>
      <p className="footnote">
        An toàn: nếu node mất liên lạc với MASTER quá 120 s, node tự nhả KA1/KA2 và đóng cửa gió. Chạy tay (MAN) tại
        tủ luôn được ưu tiên; web chỉ hiển thị.
      </p>
    </section>
  );
}

/* ---------- Tủ tầng 1: 4 relay đèn/quạt ---------- */
function RelayPanel({ device, live, relay }: { device: Device; live: boolean; relay: RelayUi }) {
  const relays = device.latest?.relays;
  const count = relayChannelCount(device);
  return (
    <section className="card">
      <header className="card-head">
        <div>
          <h2>Điều khiển phụ tải</h2>
          <p className="caption">Module relay 4 kênh · trạng thái do node xác nhận lại sau mỗi lệnh</p>
        </div>
      </header>
      <div className="relay-grid">
        {Array.from({ length: count }, (_, index) => {
          const key = `${device.id}:${index}`;
          const on = Boolean(relays?.[index]);
          const name = relayName(device, index);
          const lamp = /đèn/i.test(name) || (index < 2 && !/quạt/i.test(name));
          const Icon = lamp ? Lightbulb : Fan;
          const waiting = relay.saving[key] || Object.hasOwn(relay.pending, key);
          const target = Object.hasOwn(relay.pending, key) ? relay.pending[key] : null;
          return (
            <article key={index} className={"relay-card" + (on ? " on" : "")}>
              <span className={`ctl-icon ${lamp ? "lamp" : "fan"} ${on ? "running" : ""}`}>
                <Icon size={22} />
              </span>
              <div className="relay-text">
                <h3>{name}</h3>
                <small>Kênh {index + 1} · {relays ? (on ? "Đang BẬT" : "Đang TẮT") : "Chưa rõ"}</small>
              </div>
              <SwitchButton
                on={on}
                waiting={waiting}
                target={target}
                disabled={!live || waiting}
                reason={!live ? "Node đang mất kết nối." : undefined}
                onClick={() => relay.request(device, index, !on)}
                label={name}
                compact
              />
            </article>
          );
        })}
      </div>
    </section>
  );
}

function SwitchButton({
  on,
  waiting,
  target,
  disabled,
  reason,
  onClick,
  label,
  compact = false,
}: {
  on: boolean;
  waiting: boolean;
  target: boolean | null;
  disabled: boolean;
  reason?: string;
  onClick: () => void;
  label: string;
  compact?: boolean;
}) {
  return (
    <div className={"switch-row" + (compact ? " compact" : "")}>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label={`${label}: ${on ? "đang bật" : "đang tắt"}`}
        className={"switch" + (on ? " on" : "") + (waiting ? " waiting" : "")}
        disabled={disabled}
        title={reason}
        onClick={onClick}
      >
        <span className="switch-knob">{waiting && <LoaderCircle size={12} className="spin" />}</span>
      </button>
      {!compact && (
        <span className="switch-text">
          {waiting
            ? `Đang chờ tủ xác nhận lệnh ${target ? "BẬT" : "TẮT"}…`
            : reason
              ? reason
              : on
                ? "Bấm để gửi lệnh TẮT"
                : "Bấm để gửi lệnh BẬT"}
        </span>
      )}
      {compact && waiting && <span className="switch-text">Chờ xác nhận…</span>}
    </div>
  );
}

/* ---------- Sơ đồ mạch động lực (theo bản vẽ) ---------- */
type TreeNode = { label: string; sub?: string; state?: { text: string; level: Level }; children?: TreeNode[] };
function CircuitTree({ device, data, live }: { device: Device; data: Snapshot; live: boolean }) {
  const kind = cabinetKind(device.cabinetId);
  const st = (on: boolean | null, yes: string, no: string, bad = false): TreeNode["state"] =>
    on == null || !live ? { text: "—", level: "off" } : on ? { text: yes, level: bad ? "crit" : "ok" } : { text: no, level: "off" };
  let root: TreeNode;
  if (kind === "main") {
    const s = mainState(device);
    const floor = (id: string) => {
      const d = data.devices.find((x) => x.cabinetId === id);
      return d?.online ? { text: `${fmt(d.latest?.powerW, 0)} W`, level: "ok" as Level } : { text: "mất kết nối", level: "off" as Level };
    };
    root = {
      label: "Lưới điện 1 pha 230 V",
      sub: "Cầu chì F1 → PZEM đo điện áp (trước Q0)",
      state: s.grid == null ? undefined : s.grid ? { text: "có điện", level: "ok" } : { text: "mất điện", level: "crit" },
      children: [
        {
          label: "Q0 · RCCB 4P 40A 30mA",
          sub: "Cầu dao tổng tòa nhà · tiếp điểm iOF / iSD",
          state: !s.known || !live ? { text: "—", level: "off" } : s.tripped ? { text: "nhảy", level: "crit" } : s.closed ? { text: "đóng", level: "ok" } : { text: "cắt", level: "warn" },
          children: [
            {
              label: "CT PZEM · dòng cả tòa nhà",
              sub: "Đặt sau Q0",
              children: [
                { label: "Trục lên tủ tầng 1", state: floor("cabinet-1") },
                { label: "Trục lên tủ tầng 2", state: floor("cabinet-2") },
                { label: "QF4 C20 → SPD chống sét", state: st(s.known ? !s.spdFault : null, "bình thường", "hỏng") },
              ],
            },
          ],
        },
        { label: "Node MSB · ESP-NOW node 1", sub: "Nguồn lấy trước Q0 (F2 → HLK-5M05): Q0 nhảy vẫn báo về được" },
      ],
    };
  } else if (kind === "rtu") {
    const s = rtuState(device);
    root = {
      label: "Q0 · RCBO 2P C16 30mA",
      sub: "Cầu dao tổng tủ tầng 2",
      children: [
        {
          label: "PZEM0 + CT0",
          sub: "Đo cả tủ · áp qua cầu chì F6 1 A",
          children: [
            {
              label: "K1 · NXC-16 · cụm làm lạnh",
              sub: "Cuộn hút do KA1 (AUTO) hoặc công tắc MAN",
              state: st(s.known ? s.k1 : null, "đang hút", "nhả"),
              children: [
                { label: "Bơm tuần hoàn 12 VDC", sub: "Nguồn HDR-60-12" },
                { label: "Quạt tản nhiệt TEC M3/M4" },
                { label: "Nguồn U5 12 V 30 A → sò TEC", sub: "F7 6 A · sò đấu thẳng vào 2 cặp +V/–V" },
              ],
            },
            {
              label: "K2 · NXC-12 · quạt hút M5",
              sub: "Cuộn hút do KA2 (AUTO) hoặc công tắc MAN",
              state: st(s.known ? s.k2 : null, "đang hút", "nhả"),
            },
            {
              label: "Cửa gió Y1 · NEMA17 + A4988",
              sub: "Mở trước khi quạt M5 chạy",
              state: !s.known || !live ? { text: "—", level: "off" } : s.damperFault ? { text: "lỗi", level: "crit" } : s.damperOpen ? { text: "mở", level: "ok" } : { text: "đóng", level: "off" },
            },
          ],
        },
        { label: "Opto A5 → GPIO34/35", sub: "Đọc điện áp cuộn K1/K2: trạng thái thật kể cả khi chạy MAN" },
      ],
    };
  } else {
    const r = device.latest?.relays;
    root = {
      label: kind === "floor1" ? "Q1 · RCBO 2P C16 30mA" : "Cầu dao tổng tủ",
      sub: "Cầu dao tổng tủ tầng 1",
      children: [
        {
          label: "PZEM-004T + CT",
          sub: "Đo tổng tủ",
          children: [
            {
              label: "Module relay 4 kênh",
              sub: "GPIO18/19/22/23",
              children: Array.from({ length: relayChannelCount(device) }, (_, i) => ({
                label: relayName(device, i),
                state: st(r ? Boolean(r[i]) : null, "bật", "tắt"),
              })),
            },
          ],
        },
        { label: "Node tủ 1 · ESP-NOW", sub: "Gửi số đo và nhận lệnh trực tiếp từ MASTER" },
      ],
    };
  }
  return (
    <ul className="tree">
      <TreeItem node={root} />
    </ul>
  );
}
function TreeItem({ node }: { node: TreeNode }): ReactNode {
  return (
    <li>
      <div className="tree-node">
        <div>
          <b>{node.label}</b>
          {node.sub && <small>{node.sub}</small>}
        </div>
        {node.state && <span className={`tree-state lv-${node.state.level}`}>{node.state.text}</span>}
      </div>
      {node.children && (
        <ul>
          {node.children.map((c) => (
            <TreeItem key={c.label} node={c} />
          ))}
        </ul>
      )}
    </li>
  );
}

export const CabinetIcons: Record<string, LucideIcon> = {
  "cabinet-main": Building2,
  "cabinet-1": Lightbulb,
  "cabinet-2": Snowflake,
};
