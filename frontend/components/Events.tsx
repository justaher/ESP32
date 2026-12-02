"use client";
// Cảnh báo (lưu trên máy chủ, có vòng đời phát sinh → khôi phục → xử lý) và nhật ký vận hành (trình duyệt).
import { useState } from "react";
import { Check, History, ShieldCheck, Trash2 } from "lucide-react";
import type { Incident, Snapshot } from "../lib/types";
import type { LogEvent } from "../lib/model";
import { cabinetMeta, clock, dateTime, incidentStage } from "../lib/model";
import { LEVEL_ICON, SearchBox, Segmented, StatusPill } from "./ui";
import { ReadingCompare } from "./Repair";

const STAGE = {
  active: { level: "crit" as const, text: "Đang xảy ra" },
  recovered: { level: "warn" as const, text: "Chờ xác nhận" },
  resolved: { level: "ok" as const, text: "Đã xử lý" },
};

export function IncidentList({
  incidents,
  data,
  onResolve,
  compact = false,
}: {
  incidents: Incident[];
  data: Snapshot;
  onResolve: (i: Incident) => void;
  compact?: boolean;
}) {
  if (!incidents.length)
    return (
      <div className="empty">
        <ShieldCheck size={20} /> Không có cảnh báo nào phù hợp.
      </div>
    );
  return (
    <ol className={"incidents" + (compact ? " compact" : "")}>
      {incidents.map((i) => {
        const stage = incidentStage(i);
        const s = STAGE[stage];
        const device = data.devices.find((d) => d.id === i.deviceId);
        return (
          <li key={i.id} className={`incident sev-${i.severity === "critical" ? "crit" : "warn"} st-${stage}`}>
            <div className="incident-head">
              <div>
                <h3>{i.message}</h3>
                <p className="muted">
                  {cabinetMeta(i.cabinetId).short} · <span className="mono">{device?.id ?? i.deviceId}</span>
                </p>
              </div>
              <div className="incident-tags">
                <span className={`sev-tag ${i.severity === "critical" ? "crit" : "warn"}`}>
                  {i.severity === "critical" ? "Nghiêm trọng" : "Cảnh báo"}
                </span>
                <StatusPill level={s.level} pulse={stage === "active"}>
                  {s.text}
                </StatusPill>
              </div>
            </div>
            <ol className="lifecycle" aria-label="Vòng đời sự cố">
              <li className="done">
                <span>Phát sinh</span>
                <time dateTime={i.createdAt}>{dateTime(i.createdAt)}</time>
              </li>
              <li className={i.active ? "now" : "done"}>
                <span>{i.active ? "Đang xảy ra" : "Thông số bình thường lại"}</span>
                <time>{i.active ? `cập nhật ${clock(i.lastSeenAt ?? i.createdAt, true)}` : i.recoveredAt ? dateTime(i.recoveredAt) : "—"}</time>
              </li>
              <li className={stage === "resolved" ? "done" : ""}>
                <span>Xử lý</span>
                {stage === "resolved" ? (
                  <time>
                    {i.resolvedAt ? dateTime(i.resolvedAt) : ""}
                    {i.resolvedBy ? ` · ${i.resolvedBy}` : ""}
                    {i.autoResolved ? " · tự đóng theo phiếu sửa chữa" : ""}
                  </time>
                ) : (
                  <button
                    type="button"
                    className="btn small"
                    disabled={i.active}
                    title={i.active ? "Chờ thông số trở về bình thường" : "Nhập ghi chú xử lý"}
                    onClick={() => onResolve(i)}
                  >
                    <Check size={14} /> Hoàn tất xử lý
                  </button>
                )}
              </li>
            </ol>
            {i.suspects && i.suspects.length > 0 && (
              <div className="incident-suspects">
                <span className="label">Nghi ở</span>
                {i.suspects.slice(0, 3).map((x) => (
                  <span key={x.cabinetId + x.tag} className="chip" title={x.reason}>
                    {x.cabinetId !== i.cabinetId ? `${cabinetMeta(x.cabinetId).short} · ` : ""}
                    <b>{x.tag}</b> {x.name} · {Math.round(x.score * 100)} %
                  </span>
                ))}
              </div>
            )}
            {i.note && <p className="incident-note">“{i.note}”</p>}
            {(i.reading || i.recoveredReading) && (
              <details className="incident-readings">
                <summary>Thông số lúc sự cố{i.recoveredReading ? " và khi bình thường lại" : ""}</summary>
                <ReadingCompare
                  rows={[
                    { label: `Sự cố · ${i.reading ? clock(i.reading.timestamp, true) : "—"}`, s: i.reading },
                    ...(i.recoveredReading
                      ? [{ label: `Bình thường · ${clock(i.recoveredReading.timestamp, true)}`, s: i.recoveredReading }]
                      : []),
                  ]}
                />
              </details>
            )}
          </li>
        );
      })}
    </ol>
  );
}

export function EventLog({ events, empty }: { events: LogEvent[]; empty: string }) {
  if (!events.length)
    return (
      <div className="empty">
        <History size={20} /> {empty}
      </div>
    );
  return (
    <ol className="timeline">
      {events.map((e) => {
        const Icon = LEVEL_ICON[e.level];
        return (
          <li key={e.id} className={`lv-${e.level}`}>
            <span className="tl-icon">
              <Icon size={14} />
            </span>
            <div className="tl-body">
              <b>{e.title}</b>
              {e.detail && <small>{e.detail}</small>}
            </div>
            <time dateTime={e.at} title={dateTime(e.at)}>
              {clock(e.at, true)}
              <small>{new Date(e.at).toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", day: "2-digit", month: "2-digit" })}</small>
            </time>
          </li>
        );
      })}
    </ol>
  );
}

type StatusFilter = "all" | "open" | "resolved";
export function EventsPage({
  data,
  events,
  onResolve,
  onClearLog,
  demo,
  initialFilter = "all",
}: {
  data: Snapshot;
  events: LogEvent[];
  onResolve: (i: Incident) => void;
  onClearLog: () => void;
  demo: boolean;
  initialFilter?: StatusFilter;
}) {
  const [status, setStatus] = useState<StatusFilter>(initialFilter);
  const [cabinet, setCabinet] = useState("all");
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const all = data.incidents;
  const active = all.filter((i) => i.status === "open" && i.active).length;
  const waiting = all.filter((i) => i.status === "open" && !i.active).length;
  const resolved = all.filter((i) => i.status === "resolved").length;
  const list = all.filter(
    (i) =>
      (status === "all" || i.status === status) &&
      (cabinet === "all" || i.cabinetId === cabinet) &&
      (!q ||
        (i.message + " " + (i.note ?? "") + " " + cabinetMeta(i.cabinetId).short + " " + i.deviceId)
          .toLowerCase()
          .includes(q)),
  );
  const log = events.filter((e) => cabinet === "all" || e.cabinetId === cabinet);
  return (
    <div className="stack">
      <div className="kpis three">
        <div className={`kpi lv-${active ? "crit" : "ok"}`}>
          <span className="label">Đang xảy ra</span>
          <b>{active}</b>
          <small>Thông số vẫn ngoài ngưỡng</small>
        </div>
        <div className={`kpi lv-${waiting ? "warn" : "ok"}`}>
          <span className="label">Chờ xác nhận</span>
          <b>{waiting}</b>
          <small>Đã bình thường, cần ghi chú xử lý</small>
        </div>
        <div className="kpi lv-ok">
          <span className="label">Đã xử lý</span>
          <b>{resolved}</b>
          <small>Trong {data.incidentHistoryLimit ?? 200} bản ghi gần nhất</small>
        </div>
      </div>
      <div className="grid-events">
        <section className="card">
          <header className="card-head wrap">
            <div>
              <h2>Cảnh báo & sự cố</h2>
              <p className="caption">Lưu trên máy chủ: ai xử lý, khi nào, ghi chú gì</p>
            </div>
            <div className="toolbar">
              <Segmented
                label="Lọc theo trạng thái"
                value={status}
                onChange={setStatus}
                options={[
                  { value: "all", label: "Tất cả", count: all.length },
                  { value: "open", label: "Chưa xử lý", count: active + waiting },
                  { value: "resolved", label: "Đã xử lý", count: resolved },
                ]}
              />
              <select id="events-cabinet" className="select" aria-label="Lọc theo tủ" value={cabinet} onChange={(e) => setCabinet(e.target.value)}>
                <option value="all">Tất cả tủ</option>
                {data.cabinets.map((c) => (
                  <option key={c.id} value={c.id}>
                    {cabinetMeta(c.id, c.location).short}
                  </option>
                ))}
              </select>
              <SearchBox id="events-search" value={query} onChange={setQuery} placeholder="Tìm cảnh báo, ghi chú…" />
            </div>
          </header>
          <IncidentList incidents={list} data={data} onResolve={onResolve} />
        </section>
        <section className="card">
          <header className="card-head">
            <div>
              <h2>Nhật ký vận hành</h2>
              <p className="caption">
                {demo
                  ? "Sự kiện đóng/cắt, lệnh và kết nối (mô phỏng)"
                  : "Ghi lại trên trình duyệt này khi trạng thái thay đổi giữa các lần đồng bộ"}
              </p>
            </div>
            {!demo && events.length > 0 && (
              <button type="button" className="icon-btn" title="Xóa nhật ký trên trình duyệt này" aria-label="Xóa nhật ký trên trình duyệt này" onClick={onClearLog}>
                <Trash2 size={16} />
              </button>
            )}
          </header>
          <EventLog events={log.slice(0, 80)} empty="Chưa có thay đổi trạng thái nào từ khi mở trang." />
        </section>
      </div>
    </div>
  );
}
