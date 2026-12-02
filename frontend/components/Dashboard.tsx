"use client";
// Bảng điều khiển sau đăng nhập. Một mã nguồn cho cả hai nguồn dữ liệu: backend thật (DataSource "live")
// và mô phỏng xem thử ("demo"). Không gọi Firebase trực tiếp ở đây.
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { FormEvent } from "react";
import {
  ArrowUpRight,
  Bell,
  Bolt,
  Building2,
  ChartColumnBig,
  Check,
  ChevronRight,
  Download,
  FlaskConical,
  History,
  LayoutDashboard,
  Lightbulb,
  LoaderCircle,
  LogOut,
  RefreshCw,
  RotateCcw,
  Send,
  Snowflake,
  X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { DataSource, Device, Incident, Period, Snapshot } from "../lib/types";
import type { Check as HealthCheck, Level, LogEvent } from "../lib/model";
import {
  ago,
  cabinetKind,
  cabinetMeta,
  dateTime,
  diffSnapshots,
  fmt,
  headline,
  healthChecks,
  LEVEL_TEXT,
  mainState,
  newEventId,
  ONLINE_MS,
  relayName,
  RELAY_CONFIRM_TIMEOUT_MS,
  rtuState,
  sampleAge,
  sum,
  worst,
} from "../lib/model";
import type { DemoSim, ScenarioId } from "../lib/demo";
import { dayKey, demoEvents, SCENARIOS } from "../lib/demo";
import { DEVICE_SERIES, EnergyChart, SERIES, Sparkline, splitRows, TrendChart } from "./Charts";
import type { TrendPoint } from "./Charts";
import { EnergyControls, EnergyPanel, useEnergy } from "./Energy";
import { CabinetView } from "./CabinetView";
import type { RelayUi } from "./CabinetView";
import { EventLog, EventsPage, IncidentList } from "./Events";
import { SystemDiagram } from "./SystemDiagram";
import type { DiagramNode } from "./SystemDiagram";
import { Dot, LEVEL_ICON, Modal, StatusPill, ThemeToggle } from "./ui";

type PageId = "overview" | "cabinet-main" | "cabinet-1" | "cabinet-2" | "energy" | "events";
const NAV: { id: PageId; label: string; short: string; icon: LucideIcon }[] = [
  { id: "overview", label: "Tổng quan", short: "Tổng quan", icon: LayoutDashboard },
  { id: "cabinet-main", label: "Tủ tổng MSB", short: "MSB", icon: Building2 },
  { id: "cabinet-1", label: "Tủ tầng 1", short: "Tủ 1", icon: Lightbulb },
  { id: "cabinet-2", label: "Tủ tầng 2 · RTU", short: "Tủ 2", icon: Snowflake },
  { id: "energy", label: "Điện năng", short: "Điện năng", icon: ChartColumnBig },
  { id: "events", label: "Cảnh báo & nhật ký", short: "Nhật ký", icon: History },
];
const PAGE_IDS = NAV.map((n) => n.id) as string[];

/* Điều hướng theo #hash để chia sẻ/đánh dấu từng trang. */
const subscribeHash = (cb: () => void) => {
  window.addEventListener("hashchange", cb);
  return () => window.removeEventListener("hashchange", cb);
};
function usePage(): [PageId, (p: PageId) => void] {
  const hash = useSyncExternalStore(subscribeHash, () => window.location.hash.slice(1), () => "");
  const page = (PAGE_IDS.includes(hash) ? hash : "overview") as PageId;
  const go = useCallback((p: PageId) => {
    if (window.location.hash.slice(1) !== p) window.location.hash = p;
    document.querySelector(".main")?.scrollTo?.({ top: 0 });
    window.scrollTo({ top: 0 });
  }, []);
  return [page, go];
}

const store = {
  read<T>(kind: "local" | "session", key: string, fallback: T): T {
    try {
      const raw = (kind === "local" ? localStorage : sessionStorage).getItem(key);
      return raw ? (JSON.parse(raw) as T) : fallback;
    } catch {
      return fallback;
    }
  },
  write(kind: "local" | "session", key: string, value: unknown) {
    try {
      (kind === "local" ? localStorage : sessionStorage).setItem(key, JSON.stringify(value));
    } catch {
      /* bộ nhớ trình duyệt bị chặn: bỏ qua, chỉ mất tiện ích lưu tạm */
    }
  },
};
const TREND_MAX = 720;
const EVENTS_MAX = 300;
type Toast = { id: string; level: Level; text: string };

export function Dashboard({
  source,
  userLabel,
  onExit,
  sim,
}: {
  source: DataSource;
  userLabel: string;
  onExit: () => void;
  sim?: DemoSim;
}) {
  const demo = source.kind === "demo";
  const [page, go] = usePage();
  const [data, setData] = useState<Snapshot | null>(null);
  const [error, setError] = useState("");
  const [fetchedAt, setFetchedAt] = useState(0);
  const [latency, setLatency] = useState<number | null>(null);
  const [busy, setBusy] = useState(true);
  const [tick, setTick] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [relaySaving, setRelaySaving] = useState<Record<string, boolean>>({});
  const [relayPending, setRelayPending] = useState<Record<string, boolean>>({});
  const pendingRef = useRef<Record<string, { state: boolean; at: number; label: string }>>({});
  const [trend, setTrend] = useState<TrendPoint[]>(() =>
    sim ? (sim.history() as TrendPoint[]) : store.read<TrendPoint[]>("session", "pg-trend", []),
  );
  const [events, setEvents] = useState<LogEvent[]>(() =>
    sim ? demoEvents() : store.read<LogEvent[]>("local", "pg-events", []),
  );
  const prevRef = useRef<Snapshot | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [confirm, setConfirm] = useState<{ device: Device; channel: number; state: boolean } | null>(null);
  const [resolveTarget, setResolveTarget] = useState<Incident | null>(null);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [resolveError, setResolveError] = useState("");
  const [eventsFilter, setEventsFilter] = useState<"all" | "open">("all");
  const [scenarios, setScenarios] = useState<ScenarioId[]>([]);

  const toast = useCallback((level: Level, text: string) => {
    const id = newEventId();
    setToasts((t) => [...t.slice(-3), { id, level, text }]);
    window.setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 6000);
  }, []);
  const log = useCallback(
    (items: LogEvent[]) => {
      if (!items.length) return;
      setEvents((prev) => {
        const next = [...items.sort((a, b) => b.at.localeCompare(a.at)), ...prev].slice(0, EVENTS_MAX);
        if (!demo) store.write("local", "pg-events", next);
        return next;
      });
    },
    [demo],
  );

  // Đồng hồ 1 s cho "cập nhật x giây trước".
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);
  // Điện năng làm mới mỗi phút.
  useEffect(() => {
    const id = window.setInterval(() => setTick((t) => t + 1), 60000);
    return () => window.clearInterval(id);
  }, []);

  // Vòng làm mới /api/bootstrap.
  const [refreshKey, setRefreshKey] = useState(0);
  useEffect(() => {
    let cancelled = false;
    let timer: number | undefined;
    let controller: AbortController | undefined;
    const refresh = async () => {
      controller = new AbortController();
      const started = performance.now();
      try {
        const result = await source.bootstrap(controller.signal);
        if (cancelled) return;
        const at = Date.now();
        setLatency(Math.round(performance.now() - started));
        setData(result);
        setFetchedAt(at);
        // Mô phỏng: phiếu sửa chữa đúng thiết bị sẽ tự kết thúc tình huống lỗi.
        if (sim)
          setScenarios((prev) => {
            const cur = [...sim.scenarios];
            return cur.length === prev.length && cur.every((x) => prev.includes(x)) ? prev : cur;
          });
        setError("");
        // Nhật ký: so sánh với lần đồng bộ trước.
        if (prevRef.current) log(diffSnapshots(prevRef.current, result));
        prevRef.current = result;
        // Đệm công suất cho biểu đồ xu hướng.
        const point: TrendPoint = { t: Date.parse(result.serverTime) } as TrendPoint;
        for (const d of result.devices) if (d.online && d.latest) point[d.id] = d.latest.powerW;
        setTrend((prev) => {
          const next = [...prev.filter((p) => p.t < point.t), point].slice(-TREND_MAX);
          if (!demo) store.write("session", "pg-trend", next);
          return next;
        });
        // Lệnh relay đã được thiết bị xác nhận?
        const confirmed: string[] = [];
        for (const [key, p] of Object.entries(pendingRef.current)) {
          const [deviceId, ch] = key.split(":");
          const value = result.devices.find((d) => d.id === deviceId)?.latest?.relays?.[Number(ch)];
          if (value === p.state) confirmed.push(key);
        }
        if (confirmed.length) {
          const items: LogEvent[] = [];
          for (const key of confirmed) {
            const p = pendingRef.current[key];
            delete pendingRef.current[key];
            const device = result.devices.find((d) => d.id === key.split(":")[0]);
            const secs = ((at - p.at) / 1000).toLocaleString("vi-VN", { maximumFractionDigits: 1 });
            toast("ok", `${p.label}: tủ đã xác nhận ${p.state ? "BẬT" : "TẮT"} sau ${secs} s`);
            items.push({
              id: newEventId(),
              at: result.serverTime,
              level: "ok",
              kind: "command",
              cabinetId: device?.cabinetId,
              title: `Tủ xác nhận lệnh: ${p.label} · ${p.state ? "BẬT" : "TẮT"}`,
              detail: `Sau ${secs} s kể từ khi gửi`,
            });
          }
          log(items);
          setRelayPending((prev) => {
            const next = { ...prev };
            confirmed.forEach((k) => delete next[k]);
            return next;
          });
        }
      } catch (e) {
        if (cancelled || controller?.signal.aborted) return;
        setError(e instanceof Error ? e.message : "Không thể kết nối máy chủ");
      } finally {
        if (!cancelled) {
          setBusy(false);
          timer = window.setTimeout(refresh, Object.keys(pendingRef.current).length ? 2000 : source.pollMs);
        }
      }
    };
    void refresh();
    return () => {
      cancelled = true;
      controller?.abort();
      window.clearTimeout(timer);
    };
  }, [source, refreshKey, log, toast, demo, sim]);

  const refreshSoon = useCallback(() => setRefreshKey((k) => k + 1), []);
  const refreshNow = () => {
    setBusy(true);
    setRefreshKey((k) => k + 1);
    setTick((t) => t + 1);
  };

  /* ---------- Lệnh relay ---------- */
  const requestRelay = useCallback((device: Device, channel: number, state: boolean) => {
    setConfirm({ device, channel, state });
  }, []);
  async function sendRelay() {
    if (!confirm) return;
    const { device, channel, state } = confirm;
    setConfirm(null);
    const key = `${device.id}:${channel}`;
    const label = commandLabel(device, channel);
    setRelaySaving((p) => ({ ...p, [key]: true }));
    setRelayPending((p) => ({ ...p, [key]: state }));
    pendingRef.current[key] = { state, at: Date.now(), label };
    log([
      {
        id: newEventId(),
        at: new Date().toISOString(),
        level: "info",
        kind: "command",
        cabinetId: device.cabinetId,
        title: `Gửi lệnh: ${label} · ${state ? "BẬT" : "TẮT"}`,
        detail: userLabel,
      },
    ]);
    try {
      await source.setRelay(device.id, channel, state);
      setRefreshKey((k) => k + 1);
      window.setTimeout(() => {
        const p = pendingRef.current[key];
        if (!p || p.state !== state) return;
        delete pendingRef.current[key];
        setRelayPending((prev) => {
          const next = { ...prev };
          delete next[key];
          return next;
        });
        const msg = `${label}: tủ chưa xác nhận lệnh sau ${RELAY_CONFIRM_TIMEOUT_MS / 1000} s. Kiểm tra công tắc AUTO/MAN và liên lạc với node.`;
        toast("crit", msg);
        log([{ id: newEventId(), at: new Date().toISOString(), level: "crit", kind: "command", cabinetId: device.cabinetId, title: `Lệnh không được xác nhận: ${label}`, detail: msg }]);
      }, RELAY_CONFIRM_TIMEOUT_MS);
    } catch (e) {
      delete pendingRef.current[key];
      setRelayPending((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
      toast("crit", e instanceof Error ? e.message : "Không gửi được lệnh");
    } finally {
      setRelaySaving((p) => ({ ...p, [key]: false }));
    }
  }
  const relay: RelayUi = { saving: relaySaving, pending: relayPending, request: requestRelay };

  /* ---------- Xử lý sự cố ---------- */
  const openResolve = useCallback((i: Incident) => {
    setResolveTarget(i);
    setNote("");
    setResolveError("");
  }, []);
  async function resolve(e: FormEvent) {
    e.preventDefault();
    if (!resolveTarget) return;
    setSaving(true);
    setResolveError("");
    try {
      await source.resolve(resolveTarget.id, note.trim());
      toast("ok", "Đã lưu kết quả xử lý sự cố.");
      setResolveTarget(null);
      setRefreshKey((k) => k + 1);
    } catch (err) {
      setResolveError(err instanceof Error ? err.message : "Không thể lưu xử lý");
    } finally {
      setSaving(false);
    }
  }

  /* ---------- Tình huống mô phỏng (xem thử) ---------- */
  function toggleScenario(id: ScenarioId) {
    if (!sim) return;
    const on = !scenarios.includes(id);
    sim.setScenario(id, on);
    setScenarios(on ? [...scenarios, id] : scenarios.filter((s) => s !== id));
    log([
      {
        id: newEventId(),
        at: new Date().toISOString(),
        level: "info",
        kind: "system",
        title: `${on ? "Bắt đầu" : "Kết thúc"} mô phỏng: ${SCENARIOS.find((s) => s.id === id)?.label}`,
      },
    ]);
    setRefreshKey((k) => k + 1);
  }
  function resetScenarios() {
    if (!sim) return;
    scenarios.forEach((s) => sim.setScenario(s, false));
    log([{ id: newEventId(), at: new Date().toISOString(), level: "ok", kind: "system", title: "Kết thúc mọi tình huống mô phỏng" }]);
    setScenarios([]);
    setRefreshKey((k) => k + 1);
  }

  /* ---------- Số liệu dẫn xuất ---------- */
  const stale = Boolean(error);
  const checks = useMemo(
    () => (data ? healthChecks(data, { apiError: error, now, fetchedAt }) : []),
    [data, error, now, fetchedAt],
  );
  const overall: Level = !data ? "off" : worst(checks.map((c) => c.level));
  const openIncidents = data?.incidents.filter((i) => i.status === "open") ?? [];
  const syncAge = fetchedAt ? now - fetchedAt : Infinity;

  const cabinets = useMemo(
    () => [...(data?.cabinets ?? [])].sort((a, b) => cabinetMeta(a.id).order - cabinetMeta(b.id).order),
    [data],
  );
  const cabinetLevel = (id: string): Level => worst(checks.filter((c) => c.cabinetId === id).map((c) => c.level));
  const pageMeta = NAV.find((n) => n.id === page)!;
  const cabinet = cabinets.find((c) => c.id === page);

  return (
    <div className={"shell" + (demo ? " is-demo" : "")}>
      <aside className="sidebar" aria-label="Điều hướng">
        <div className="brand">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/hcmute-logo.png" alt="HCMUTE" width={34} height={34} />
          <div>
            <b>
              <Bolt size={14} /> PowerGrid
            </b>
            <small>Giám sát tủ điện tòa nhà</small>
          </div>
        </div>
        <nav className="nav">
          {NAV.map((n) => {
            const lv = n.id.startsWith("cabinet") ? cabinetLevel(n.id) : null;
            return (
              <a
                key={n.id}
                href={"#" + n.id}
                className={page === n.id ? "active" : ""}
                aria-current={page === n.id ? "page" : undefined}
              >
                <n.icon size={18} />
                <span>{n.label}</span>
                {lv && data && <Dot level={lv} pulse={lv === "crit"} />}
                {n.id === "events" && openIncidents.length > 0 && <b className="badge">{openIncidents.length}</b>}
              </a>
            );
          })}
        </nav>
        <div className="side-foot">
          <div className={`sync-card lv-${stale ? "crit" : data ? "ok" : "off"}`}>
            <Dot level={stale ? "crit" : data ? "ok" : "off"} pulse={!stale && !!data} />
            <div>
              <b>{stale ? "Mất kết nối máy chủ" : demo ? "Dữ liệu mô phỏng" : "Đồng bộ trực tiếp"}</b>
              <small>
                {data ? `Cập nhật ${ago(syncAge)} · mỗi ${source.pollMs / 1000} s` : "Đang kết nối…"}
              </small>
            </div>
          </div>
          <ThemeToggle />
          <div className="account">
            <span className="avatar">{userLabel.slice(0, 2).toUpperCase()}</span>
            <div>
              <b>{userLabel}</b>
              <small>{demo ? "Chế độ xem thử" : "Firebase Authentication"}</small>
            </div>
            <button type="button" className="icon-btn" onClick={onExit} title={demo ? "Thoát xem thử" : "Đăng xuất"} aria-label={demo ? "Thoát xem thử" : "Đăng xuất"}>
              <LogOut size={16} />
            </button>
          </div>
        </div>
      </aside>

      <div className="main">
        <header className="topbar">
          <div className="topbar-title">
            <span className="mobile-brand">
              <Bolt size={15} /> PowerGrid
            </span>
            <h1>{page === "overview" ? "Tổng quan hệ thống" : pageMeta.label}</h1>
          </div>
          <div className="topbar-actions">
            <span className={`sync-chip lv-${stale ? "crit" : data ? "ok" : "off"}`} title={data ? `Máy chủ: ${dateTime(data.serverTime)}` : undefined}>
              <Dot level={stale ? "crit" : data ? "ok" : "off"} pulse={!stale && !!data} />
              <span className="sync-text">{stale ? "Mất kết nối" : data ? ago(syncAge) : "Đang kết nối"}</span>
            </span>
            <button type="button" className="icon-btn" onClick={refreshNow} disabled={busy} title="Làm mới" aria-label="Làm mới">
              <RefreshCw size={16} className={busy ? "spin" : ""} />
            </button>
            <button
              type="button"
              className="icon-btn bell"
              aria-label={`${openIncidents.length} cảnh báo chưa xử lý`}
              title="Cảnh báo chưa xử lý"
              onClick={() => {
                setEventsFilter("open");
                go("events");
              }}
            >
              <Bell size={17} />
              {openIncidents.length > 0 && <b className="badge">{openIncidents.length}</b>}
            </button>
            <span className="only-mobile">
              <ThemeToggle compact />
            </span>
            <button type="button" className="icon-btn only-mobile" onClick={onExit} aria-label={demo ? "Thoát xem thử" : "Đăng xuất"}>
              <LogOut size={16} />
            </button>
          </div>
        </header>

        <main className="content" id="noi-dung">
          {demo && (
            <div className="demo-strip">
              <FlaskConical size={15} />
              <span>
                <b>Chế độ xem thử.</b> Số liệu mô phỏng theo thiết kế thật của tòa nhà; lệnh và ghi chú chỉ có hiệu lực
                trong trang này.
              </span>
            </div>
          )}
          {stale && (
            <div className="notice lv-crit" role="alert">
              <b>{error}</b> {data ? `Đang hiển thị bản đồng bộ lúc ${dateTime(data.serverTime)}.` : "Kiểm tra máy chủ API và quyền truy cập, sau đó bấm Làm mới."}
            </div>
          )}
          {!data ? (
            <div className="loading-block">
              <LoaderCircle className="spin" size={20} /> {stale ? "Chưa tải được dữ liệu hệ thống." : "Đang tải dữ liệu hệ thống…"}
            </div>
          ) : page === "overview" ? (
            <Overview
              data={data}
              checks={checks}
              overall={overall}
              stale={stale}
              now={now}
              fetchedAt={fetchedAt}
              syncAge={syncAge}
              latency={latency}
              trend={trend}
              events={events}
              source={source}
              tick={tick}
              go={go}
              onOpenAlerts={() => {
                setEventsFilter("open");
                go("events");
              }}
              onResolve={openResolve}
              scenarioUi={
                sim ? { active: scenarios, toggle: toggleScenario, reset: resetScenarios } : undefined
              }
            />
          ) : cabinet ? (
            <CabinetView
              key={cabinet.id}
              cabinet={cabinet}
              data={data}
              source={source}
              tick={tick}
              now={now}
              fetchedAt={fetchedAt}
              stale={stale}
              trend={trend}
              relay={relay}
              onResolve={openResolve}
              onOpenEvents={() => go("events")}
              onOpenCabinet={(id) => go(id as PageId)}
              notify={toast}
              onChanged={refreshSoon}
            />
          ) : page === "energy" ? (
            <EnergyPage source={source} tick={tick} data={data} toast={toast} />
          ) : page === "events" ? (
            <EventsPage
              key={eventsFilter}
              data={data}
              events={events}
              onResolve={openResolve}
              demo={demo}
              initialFilter={eventsFilter}
              onClearLog={() => {
                setEvents([]);
                store.write("local", "pg-events", []);
              }}
            />
          ) : (
            <div className="card empty-state">
              <h2>Không tìm thấy tủ</h2>
              <p>Tủ này chưa được khai báo trên máy chủ.</p>
            </div>
          )}
          <footer className="foot">
            <span>PowerGrid · Đồ án tốt nghiệp HCMUTE · ESP32 + PZEM-004T · ESP-NOW & LoRa 434 MHz</span>
            <span>Giờ Việt Nam (UTC+7)</span>
          </footer>
        </main>
      </div>

      <nav className="tabbar" aria-label="Điều hướng nhanh">
        {NAV.map((n) => {
          const lv = n.id.startsWith("cabinet") && data ? cabinetLevel(n.id) : null;
          return (
            <a key={n.id} href={"#" + n.id} className={page === n.id ? "active" : ""} aria-current={page === n.id ? "page" : undefined}>
              <span className="tab-icon">
                <n.icon size={19} />
                {lv && lv !== "ok" && lv !== "info" && <Dot level={lv} />}
                {n.id === "events" && openIncidents.length > 0 && <b className="badge">{openIncidents.length}</b>}
              </span>
              <span>{n.short}</span>
            </a>
          );
        })}
      </nav>

      <div className="toasts" role="status" aria-live="polite">
        {toasts.map((t) => {
          const Icon = LEVEL_ICON[t.level];
          return (
            <div key={t.id} className={`toast lv-${t.level}`}>
              <Icon size={16} />
              <span>{t.text}</span>
              <button type="button" className="icon-btn" aria-label="Đóng thông báo" onClick={() => setToasts((x) => x.filter((y) => y.id !== t.id))}>
                <X size={14} />
              </button>
            </div>
          );
        })}
      </div>

      {confirm && (
        <Modal title={`${confirm.state ? "Bật" : "Tắt"} ${commandLabel(confirm.device, confirm.channel)}?`} eyebrow="Gửi lệnh điều khiển" onClose={() => setConfirm(null)}>
          <CommandPath device={confirm.device} channel={confirm.channel} state={confirm.state} />
          <div className="modal-actions">
            <button type="button" className="btn ghost" onClick={() => setConfirm(null)}>
              Hủy
            </button>
            <button type="button" className="btn primary" data-autofocus onClick={sendRelay}>
              <Send size={15} /> Gửi lệnh {confirm.state ? "BẬT" : "TẮT"}
            </button>
          </div>
        </Modal>
      )}

      {resolveTarget && (
        <Modal title="Hoàn tất xử lý sự cố" eyebrow={cabinetMeta(resolveTarget.cabinetId).short} onClose={() => setResolveTarget(null)} busy={saving}>
          <p className="modal-text">
            <b>{resolveTarget.message}</b> · phát sinh {dateTime(resolveTarget.createdAt)}
          </p>
          <form onSubmit={resolve} className="form">
            <label htmlFor="resolution">Ghi chú xử lý</label>
            <textarea
              id="resolution"
              required
              minLength={5}
              maxLength={1000}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Nguyên nhân và việc đã làm, ví dụ: siết lại đầu cốt pha L tại Q0, đo lại 229 V."
            />
            <small className="muted">
              {note.trim().length}/1000 ký tự · tối thiểu 5 · lưu kèm tài khoản và thời điểm xử lý
            </small>
            {resolveError && (
              <div className="notice lv-crit" role="alert">
                {resolveError}
              </div>
            )}
            <div className="modal-actions">
              <button type="button" className="btn ghost" disabled={saving} onClick={() => setResolveTarget(null)}>
                Hủy
              </button>
              <button className="btn primary" disabled={saving || note.trim().length < 5}>
                {saving ? <LoaderCircle className="spin" size={15} /> : <Check size={15} />} Lưu kết quả xử lý
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}

function commandLabel(device: Device, channel: number) {
  if (cabinetKind(device.cabinetId) === "rtu") return channel === 0 ? "Cụm làm lạnh K1" : "Quạt hút M5 (K2)";
  return `${relayName(device, channel)} · ${cabinetMeta(device.cabinetId).short}`;
}

function CommandPath({ device, channel, state }: { device: Device; channel: number; state: boolean }) {
  const kind = cabinetKind(device.cabinetId);
  const meta = cabinetMeta(device.cabinetId);
  const steps = [
    "Web",
    "Máy chủ API",
    "MASTER ESP32",
    meta.link === "LoRa" ? "LoRa 434 MHz" : "ESP-NOW",
    `Node ${meta.short.toLowerCase()}`,
    kind === "rtu" ? `Relay ${channel === 0 ? "KA1 → K1" : "KA2 → K2"}` : `Relay kênh ${channel + 1}`,
  ];
  return (
    <div className="cmd">
      <ol className="cmd-path" aria-label="Đường đi của lệnh">
        {steps.map((s, i) => (
          <li key={s}>
            {s}
            {i < steps.length - 1 && <ChevronRight size={13} aria-hidden />}
          </li>
        ))}
      </ol>
      <ul className="cmd-notes">
        {kind === "rtu" && (
          <li>
            Chỉ có tác dụng khi công tắc chọn chế độ tại tủ ở <b>AUTO</b>. Ở MAN/OFF, web vẫn nhận lệnh nhưng opto A5 sẽ
            báo contactor không hút.
          </li>
        )}
        {kind === "rtu" && channel === 1 && state && <li>Node mở cửa gió Y1 trước (khoảng 3 s), sau đó mới đóng KA2 cho quạt M5.</li>}
        <li>
          Thời gian xác nhận dự kiến {meta.link === "LoRa" ? "3–10 s (LoRa, mỗi lệnh cách nhau ≥ 3 s)" : "1–3 s"}. Máy
          chủ giữ lệnh tối đa 30 s; quá hạn sẽ báo lỗi để không ghi đè thao tác tại tủ.
        </li>
      </ul>
    </div>
  );
}

/* ====================== TỔNG QUAN ====================== */
function Overview({
  data,
  checks,
  overall,
  stale,
  now,
  fetchedAt,
  syncAge,
  latency,
  trend,
  events,
  source,
  tick,
  go,
  onOpenAlerts,
  onResolve,
  scenarioUi,
}: {
  data: Snapshot;
  checks: HealthCheck[];
  overall: Level;
  stale: boolean;
  now: number;
  fetchedAt: number;
  syncAge: number;
  latency: number | null;
  trend: TrendPoint[];
  events: LogEvent[];
  source: DataSource;
  tick: number;
  go: (p: PageId) => void;
  onOpenAlerts: () => void;
  onResolve: (i: Incident) => void;
  scenarioUi?: { active: ScenarioId[]; toggle: (id: ScenarioId) => void; reset: () => void };
}) {
  const devices = data.devices;
  const online = devices.filter((d) => d.online && !stale);
  const mainDev = devices.find((d) => cabinetKind(d.cabinetId) === "main");
  const mainOnline = online.filter((d) => cabinetKind(d.cabinetId) === "main");
  // Tủ tổng đo cả tòa nhà: có số liệu thì lấy tủ tổng, không cộng thêm tủ tầng (tránh đếm 2 lần).
  const power = sum((mainOnline.length ? mainOnline : online).map((d) => d.latest?.powerW));
  const issues = checks.filter((c) => c.level !== "ok").sort((a, b) => rankOf(b.level) - rankOf(a.level));
  const OverallIcon = LEVEL_ICON[overall];
  const openIncidents = data.incidents.filter((i) => i.status === "open");
  const cabinets = [...data.cabinets].sort((a, b) => cabinetMeta(a.id).order - cabinetMeta(b.id).order);
  const freshest = Math.min(...devices.map((d) => sampleAge(d, data.serverTime, now, fetchedAt)));

  const nodeOf = (cabinetId: string): DiagramNode | undefined => {
    const d = devices.find((x) => x.cabinetId === cabinetId);
    if (!d) return undefined;
    const age = sampleAge(d, data.serverTime, now, fetchedAt);
    const lv = worst(checks.filter((c) => c.cabinetId === cabinetId).map((c) => c.level));
    return {
      level: !d.latest ? "off" : lv,
      powerW: d.online && !stale ? (d.latest?.powerW ?? null) : null,
      online: d.online && !stale,
      status: !d.latest ? "Chưa có dữ liệu" : d.online && !stale ? ago(age) : "Mất kết nối",
    };
  };
  const rtuDev = devices.find((d) => cabinetKind(d.cabinetId) === "rtu");
  const rs = rtuState(rtuDev);
  const ms = mainState(mainDev);
  const masterLevel: Level = stale ? "off" : freshest < ONLINE_MS ? "ok" : devices.some((d) => d.latest) ? "crit" : "off";

  return (
    <div className="stack">
      <section className={`hero lv-${overall}`}>
        <div className="hero-status">
          <div className="hero-head">
            <span className="hero-icon">
              <OverallIcon size={26} />
            </span>
            <div>
              <span className="eyebrow">Sức khỏe hệ thống · {LEVEL_TEXT[overall]}</span>
              <h2>{headline(overall, stale)}</h2>
            </div>
          </div>
          <p className="hero-sub">
            <b>
              {online.length}/{devices.length}
            </b>{" "}
            tủ đang gửi số liệu · đồng bộ {ago(syncAge)}
            {latency != null && !stale ? ` · máy chủ phản hồi ${latency} ms` : ""}
          </p>
          <ul className="checks">
            {[...issues.slice(0, 5), ...checks.filter((c) => c.level === "ok").slice(0, Math.max(0, 4 - issues.length))].map((c) => {
              const Icon = LEVEL_ICON[c.level];
              return (
                <li key={c.id} className={`lv-${c.level}`}>
                  <button type="button" onClick={() => c.cabinetId && go(c.cabinetId as PageId)} disabled={!c.cabinetId}>
                    <Icon size={16} />
                    <span>
                      <b>{c.title}</b>
                      <small>{c.detail}</small>
                    </span>
                    {c.cabinetId && <ChevronRight size={15} />}
                  </button>
                </li>
              );
            })}
            {issues.length > 5 && <li className="more">+ {issues.length - 5} mục khác</li>}
          </ul>
        </div>
        <div className="hero-kpis">
          <div className="kpi big">
            <span className="label">Công suất toàn tòa nhà</span>
            <b>
              {fmt(power == null ? null : power / 1000, 3)} <small>kW</small>
            </b>
            <Sparkline
              values={trend.slice(-120).map((p) => p["main-cabinet"] ?? null)}
              color={SERIES["cabinet-main"].color}
              label="Công suất tủ tổng gần đây"
              height={42}
            />
            <small>{mainOnline.length ? "Theo PZEM tủ tổng MSB" : "Cộng các tủ tầng (tủ tổng chưa có số đo)"}</small>
          </div>
          <div className="kpi">
            <span className="label">Hôm nay</span>
            <b>
              {fmt(data.todayKwh, 2)} <small>kWh</small>
            </b>
            <small>Không cộng trùng tủ tầng</small>
          </div>
          <div className="kpi">
            <span className="label">Tháng này</span>
            <b>
              {fmt(data.monthKwh, 1)} <small>kWh</small>
            </b>
            <small>Từ ngày 01</small>
          </div>
          <button type="button" className={`kpi clickable lv-${openIncidents.some((i) => i.active) ? "crit" : openIncidents.length ? "warn" : "ok"}`} onClick={onOpenAlerts}>
            <span className="label">Cảnh báo chưa xử lý</span>
            <b>{openIncidents.length}</b>
            <small>
              {openIncidents.filter((i) => i.active).length} đang xảy ra <ArrowUpRight size={12} />
            </small>
          </button>
        </div>
      </section>

      {scenarioUi && (
        <section className="card scenario">
          <header className="card-head">
            <div>
              <h2>
                <FlaskConical size={17} /> Thử tình huống vận hành
              </h2>
              <p className="caption">Bật một tình huống để xem web cảnh báo và phản ứng ra sao. Số liệu cập nhật mỗi 5 s như node thật.</p>
            </div>
            {scenarioUi.active.length > 0 && (
              <button type="button" className="btn ghost small" onClick={scenarioUi.reset}>
                <RotateCcw size={14} /> Khôi phục bình thường
              </button>
            )}
          </header>
          <div className="scenario-grid">
            {SCENARIOS.map((s) => {
              const on = scenarioUi.active.includes(s.id);
              return (
                <button type="button" key={s.id} className={"scenario-btn" + (on ? " on" : "")} aria-pressed={on} onClick={() => scenarioUi.toggle(s.id)}>
                  <span className="scenario-top">
                    <b>{s.label}</b>
                    <span className={"switch mini" + (on ? " on" : "")} aria-hidden>
                      <span className="switch-knob" />
                    </span>
                  </span>
                  <small>{s.hint}</small>
                </button>
              );
            })}
          </div>
        </section>
      )}

      <section className="card">
        <header className="card-head">
          <div>
            <h2>Sơ đồ hệ thống</h2>
            <p className="caption">Đường nâu: trục cáp động lực · đường chấm chuyển động: dữ liệu đang truyền về · bấm vào tủ để xem chi tiết</p>
          </div>
        </header>
        <SystemDiagram
          nodes={{ "cabinet-main": nodeOf("cabinet-main"), "cabinet-1": nodeOf("cabinet-1"), "cabinet-2": nodeOf("cabinet-2") }}
          mainClosed={mainDev?.latest && ms.known ? ms.closed && !ms.tripped : null}
          rtu={{ known: rs.known && Boolean(rtuDev?.online), k1: rs.k1, k2: rs.k2, damper: rs.damperFault ? "fault" : rs.damperOpen ? "open" : "closed" }}
          master={{ level: masterLevel, text: masterLevel === "ok" ? `mẫu mới nhất ${ago(freshest)}` : stale ? "chưa rõ" : "không có mẫu mới" }}
          server={{ level: stale ? "crit" : "ok", text: stale ? "không phản hồi" : latency != null ? `phản hồi ${latency} ms` : "đang kết nối" }}
          onOpen={(id) => go(id as PageId)}
        />
      </section>

      <div className="cab-cards">
        {cabinets.map((c) => (
          <CabinetCard key={c.id} id={c.id} data={data} checks={checks} stale={stale} now={now} fetchedAt={fetchedAt} trend={trend} onOpen={() => go(c.id as PageId)} />
        ))}
      </div>

      <div className="grid-2 wide-left">
        <section className="card">
          <header className="card-head">
            <div>
              <h2>Công suất theo thời gian thực</h2>
              <p className="caption">
                W ·{" "}
                {source.kind === "demo" ? "60 phút gần nhất, cập nhật mỗi 5 s" : "ghi nhận từ khi mở trang trên trình duyệt này, mỗi 10 s"}
              </p>
            </div>
          </header>
          <TrendChart
            points={trend}
            height={300}
            series={(["main-cabinet", "esp32-node-01", "cabinet-2-mcb-01"] as const)
              .filter((id) => devices.some((d) => d.id === id))
              .map((id) => ({ key: id, label: SERIES[DEVICE_SERIES[id]].label, color: SERIES[DEVICE_SERIES[id]].color }))}
          />
        </section>
        <section className="card">
          <header className="card-head">
            <div>
              <h2>Hoạt động gần đây</h2>
              <p className="caption">Đóng/cắt, lệnh điều khiển, cảnh báo</p>
            </div>
            <button type="button" className="text-btn" onClick={() => go("events")}>
              Xem tất cả <ArrowUpRight size={14} />
            </button>
          </header>
          {openIncidents.length > 0 && (
            <IncidentList incidents={openIncidents.slice(0, 2)} data={data} onResolve={onResolve} compact />
          )}
          <EventLog events={events.slice(0, openIncidents.length ? 5 : 8)} empty="Chưa có thay đổi trạng thái nào từ khi mở trang." />
        </section>
      </div>

      <EnergyPanel source={source} tick={tick} caption="Các tủ tầng và phần tải chung/tổn hao, cộng lại bằng đồng hồ tủ tổng · kWh" idPrefix="energy-overview" />
    </div>
  );
}
const rankOf = (l: Level) => ({ ok: 0, info: 1, off: 2, warn: 3, crit: 4 })[l];

function CabinetCard({
  id,
  data,
  checks,
  stale,
  now,
  fetchedAt,
  trend,
  onOpen,
}: {
  id: string;
  data: Snapshot;
  checks: HealthCheck[];
  stale: boolean;
  now: number;
  fetchedAt: number;
  trend: TrendPoint[];
  onOpen: () => void;
}) {
  const cab = data.cabinets.find((c) => c.id === id)!;
  const meta = cabinetMeta(id, cab.location);
  const devices = data.devices.filter((d) => d.cabinetId === id);
  const d = devices[0];
  const kind = cabinetKind(id);
  const level: Level = !d ? "off" : worst(checks.filter((c) => c.cabinetId === id).map((c) => c.level));
  const live = Boolean(d?.online && !stale);
  const r = d?.latest;
  const age = d ? sampleAge(d, data.serverTime, now, fetchedAt) : Infinity;
  const series = SERIES[(DEVICE_SERIES[d?.id ?? ""] ?? id) as keyof typeof SERIES] ?? SERIES["cabinet-1"];
  const chips: { label: string; level: Level }[] = [];
  if (d && r?.relays) {
    if (kind === "main") {
      const s = mainState(d);
      chips.push({ label: s.tripped ? "Q0 nhảy" : s.closed ? "Q0 đóng" : "Q0 cắt", level: s.tripped ? "crit" : s.closed ? "ok" : "warn" });
      chips.push({ label: s.spdFault ? "SPD hỏng" : "SPD tốt", level: s.spdFault ? "warn" : "ok" });
    } else if (kind === "rtu") {
      const s = rtuState(d);
      chips.push({ label: s.k1 ? "K1 chạy" : "K1 dừng", level: s.k1 ? "ok" : s.ka1 ? "warn" : "off" });
      chips.push({ label: s.k2 ? "K2 chạy" : "K2 dừng", level: s.k2 ? "ok" : s.ka2 ? "warn" : "off" });
      chips.push({ label: s.damperFault ? "Cửa lỗi" : s.damperOpen ? "Cửa mở" : "Cửa đóng", level: s.damperFault ? "crit" : s.damperOpen ? "ok" : "off" });
    } else {
      const on = r.relays.slice(0, 4).filter(Boolean).length;
      chips.push({ label: `${on}/4 tải bật`, level: on ? "ok" : "off" });
    }
  }
  return (
    <button type="button" className={`cab-card lv-${level}`} onClick={onOpen}>
      <div className="cab-card-head">
        <div>
          <span className="eyebrow">
            {meta.floor} · {meta.link}
          </span>
          <h3>{meta.short}</h3>
          <small>{meta.role}</small>
        </div>
        <StatusPill level={level} pulse={level === "crit"} />
      </div>
      <div className="cab-card-power">
        <b>{live ? fmt(r?.powerW, 0) : "—"}</b>
        <small>W</small>
        <Sparkline values={trend.slice(-120).map((p) => (d ? (p[d.id] ?? null) : null))} color={series.color} label={`Công suất ${meta.short} gần đây`} />
      </div>
      <dl className="cab-card-stats">
        <div>
          <dt>Điện áp</dt>
          <dd>{fmt(r?.voltage, 1)} V</dd>
        </div>
        <div>
          <dt>Dòng</dt>
          <dd>{fmt(r?.current, 2)} A</dd>
        </div>
        <div>
          <dt>Hôm nay</dt>
          <dd>{fmt(d ? data.dailyByDevice[d.id] : null, 2)} kWh</dd>
        </div>
      </dl>
      {chips.length > 0 && (
        <div className="chips">
          {chips.map((c) => (
            <span key={c.label} className={`chip lv-${c.level}`}>
              <Dot level={c.level} /> {c.label}
            </span>
          ))}
        </div>
      )}
      <div className="cab-card-foot">
        <span>
          <Dot level={live ? "ok" : r ? "crit" : "off"} pulse={live} /> {meta.linkDetail}
        </span>
        <span>{!r ? "chưa có số đo" : live ? ago(age) : `mất kết nối · ${ago(age)}`}</span>
      </div>
    </button>
  );
}

/* ====================== ĐIỆN NĂNG ====================== */
const PRICE_KEY = "pg-price";
function EnergyPage({
  source,
  tick,
  data,
  toast,
}: {
  source: DataSource;
  tick: number;
  data: Snapshot;
  toast: (level: Level, text: string) => void;
}) {
  const [period, setPeriod] = useState<Period>("month");
  const [anchor, setAnchor] = useState(dayKey());
  const [deviceId, setDeviceId] = useState("");
  const [price, setPrice] = useState<number>(() => store.read("local", PRICE_KEY, 3000));
  const { rows, error, loading } = useEnergy(source, period, anchor, deviceId || undefined, tick);
  const split = splitRows(rows);
  const total = sum(rows.map((r) => r.total));
  const c1 = sum(rows.map((r) => r.cabinet1));
  const c2 = sum(rows.map((r) => r.cabinet2));
  const other = sum(split.map((r) => r.other));
  const counted = rows.filter((r) => r.total != null);
  const peak = counted.reduce<(typeof rows)[number] | null>((m, r) => (!m || (r.total ?? 0) > (m.total ?? 0) ? r : m), null);
  const device = data.devices.find((d) => d.id === deviceId);
  const single = device ? (DEVICE_SERIES[device.id] ?? "cabinet-1") : undefined;
  const unit = period === "year" ? "tháng" : "ngày";
  function exportCsv() {
    const head = "﻿Kỳ,Tủ tầng 1 (kWh),Tủ tầng 2 (kWh),Tủ tổng MSB (kWh),Tải chung & tổn hao (kWh),Tổng tòa nhà (kWh)\r\n";
    const body = split
      .map((r) => [r.date, r.cabinet1 ?? "", r.cabinet2 ?? "", r.cabinetMain ?? "", r.other ?? "", r.total ?? ""].join(","))
      .join("\r\n");
    // Trang nhúng (bản demo trong khung sandbox) không cho tải file: sao chép CSV vào bộ nhớ tạm.
    if ((window as { __PG_EMBED__?: boolean }).__PG_EMBED__) {
      navigator.clipboard
        .writeText(head.slice(1) + body)
        .then(() => toast("ok", "Đã sao chép bảng CSV, dán vào Excel/Sheets để xem"))
        .catch(() => toast("warn", "Trình duyệt chặn sao chép; hãy dùng bản chạy thật để tải file CSV"));
      return;
    }
    const url = URL.createObjectURL(new Blob([head + body], { type: "text/csv;charset=utf-8;" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `powergrid-${source.kind === "demo" ? "demo-" : ""}${deviceId || "toa-nha"}-${period}-${anchor}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }
  return (
    <div className="stack">
      <section className="card">
        <header className="card-head wrap">
          <div>
            <h2>Bộ lọc</h2>
            <p className="caption">Kỳ thống kê, ngày trong kỳ và phạm vi</p>
          </div>
          <div className="toolbar">
            <EnergyControls period={period} anchor={anchor} onPeriod={setPeriod} onAnchor={setAnchor} idPrefix="energy-page" />
            <select id="energy-device" className="select" aria-label="Phạm vi" value={deviceId} onChange={(e) => setDeviceId(e.target.value)}>
              <option value="">Cả tòa nhà</option>
              {[...data.devices]
                .sort((a, b) => cabinetMeta(a.cabinetId).order - cabinetMeta(b.cabinetId).order)
                .map((d) => (
                  <option key={d.id} value={d.id}>
                    {cabinetMeta(d.cabinetId).short}
                  </option>
                ))}
            </select>
            <button type="button" className="btn primary small" onClick={exportCsv} disabled={loading || !rows.length}>
              <Download size={14} /> Xuất CSV
            </button>
          </div>
        </header>
        <div className="kpis">
          <div className="kpi">
            <span className="label">{device ? cabinetMeta(device.cabinetId).short : "Tổng tòa nhà"}</span>
            <b>
              {fmt(total, 2)} <small>kWh</small>
            </b>
            <small>≈ {fmt(total == null ? null : total * price, 0)} đ tạm tính</small>
          </div>
          {!device && (
            <>
              <div className="kpi">
                <span className="label">
                  <i className="sw" style={{ background: SERIES["cabinet-1"].color }} /> Tủ tầng 1
                </span>
                <b>
                  {fmt(c1, 2)} <small>kWh</small>
                </b>
                <small>{total && c1 != null ? Math.round((c1 / total) * 100) + " % tổng" : "—"}</small>
              </div>
              <div className="kpi">
                <span className="label">
                  <i className="sw" style={{ background: SERIES["cabinet-2"].color }} /> Tủ tầng 2
                </span>
                <b>
                  {fmt(c2, 2)} <small>kWh</small>
                </b>
                <small>{total && c2 != null ? Math.round((c2 / total) * 100) + " % tổng" : "—"}</small>
              </div>
              <div className="kpi">
                <span className="label">
                  <i className="sw" style={{ background: SERIES.other.color }} /> Tải chung & tổn hao
                </span>
                <b>
                  {fmt(other, 2)} <small>kWh</small>
                </b>
                <small>{total && other != null ? Math.round((other / total) * 100) + " % tổng" : "—"}</small>
              </div>
            </>
          )}
          <div className="kpi">
            <span className="label">Trung bình / {unit}</span>
            <b>
              {fmt(total != null && counted.length ? total / counted.length : null, 2)} <small>kWh</small>
            </b>
            <small>
              Cao nhất: {peak ? `${fmt(peak.total, 2)} kWh (${peak.date.length === 7 ? "T" + Number(peak.date.slice(5)) : peak.date.slice(8) + "/" + peak.date.slice(5, 7)})` : "—"}
            </small>
          </div>
        </div>
      </section>

      <section className="card">
        <header className="card-head">
          <div>
            <h2>Điện năng theo {unit}</h2>
            <p className="caption">{device ? cabinetMeta(device.cabinetId).short : "Tủ 1 + tủ 2 + tải chung/tổn hao = đồng hồ tủ tổng"} · kWh</p>
          </div>
        </header>
        {error ? (
          <div className="notice lv-crit" role="alert">
            {error}
          </div>
        ) : loading ? (
          <div className="empty chart-empty">
            <LoaderCircle className="spin" size={18} /> Đang tải…
          </div>
        ) : (
          <EnergyChart rows={rows} single={single} height={300} />
        )}
      </section>

      <section className="card">
        <header className="card-head wrap">
          <div>
            <h2>Bảng số liệu</h2>
            <p className="caption">“—” là chưa có mẫu đo hợp lệ, khác với 0 là có đo nhưng không tiêu thụ</p>
          </div>
          <label className="price" htmlFor="energy-price">
            Đơn giá tạm tính
            <input
              id="energy-price"
              type="number"
              min={0}
              step={50}
              value={price}
              onChange={(e) => {
                const v = Math.max(0, Number(e.target.value) || 0);
                setPrice(v);
                store.write("local", PRICE_KEY, v);
              }}
            />
            đ/kWh
          </label>
        </header>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>{period === "year" ? "Tháng" : "Ngày"}</th>
                <th className="num">Tủ tầng 1</th>
                <th className="num">Tủ tầng 2</th>
                <th className="num">Tủ tổng MSB</th>
                <th className="num">Tải chung & tổn hao</th>
                <th className="num">Tổng</th>
                <th className="num">Chi phí (đ)</th>
              </tr>
            </thead>
            <tbody>
              {split.map((r) => (
                <tr key={r.date} className={r.total == null ? "dim" : ""}>
                  <td>{r.date.length === 7 ? `Tháng ${Number(r.date.slice(5))}/${r.date.slice(0, 4)}` : `${r.date.slice(8)}/${r.date.slice(5, 7)}/${r.date.slice(0, 4)}`}</td>
                  <td className="num">{fmt(r.cabinet1)}</td>
                  <td className="num">{fmt(r.cabinet2)}</td>
                  <td className="num">{fmt(r.cabinetMain)}</td>
                  <td className="num">{fmt(r.other)}</td>
                  <td className="num strong">{fmt(r.total)}</td>
                  <td className="num">{fmt(r.total == null ? null : r.total * price, 0)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="footnote">
          Tổng tòa nhà lấy theo đồng hồ tủ tổng khi có số liệu; tủ tầng là đồng hồ con nên không cộng thêm. Chi phí chỉ
          để tham khảo, sửa đơn giá theo hóa đơn điện thực tế.
        </p>
      </section>
    </div>
  );
}
