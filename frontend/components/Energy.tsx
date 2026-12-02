"use client";
// Điện năng theo tuần / tháng / năm (GET /api/energy). Dùng chung cho tổng quan, trang tủ và trang phân tích.
import { useEffect, useState } from "react";
import { LoaderCircle } from "lucide-react";
import type { DataSource, EnergyRow, Period } from "../lib/types";
import { dayKey } from "../lib/demo";
import { EnergyChart, SERIES } from "./Charts";
import { Segmented } from "./ui";

export function useEnergy(source: DataSource, period: Period, anchor: string, deviceId: string | undefined, tick: number) {
  const key = `${period}/${anchor}/${deviceId ?? "all"}/${tick}`;
  const [result, setResult] = useState<{ key: string; rows: EnergyRow[]; error: string } | null>(null);
  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    source
      .energy({ period, anchor, deviceId }, controller.signal)
      .then((rows) => !cancelled && setResult({ key, rows, error: "" }))
      .catch((e) => {
        if (!cancelled)
          setResult({ key, rows: [], error: e instanceof Error ? e.message : "Không tải được số liệu điện năng" });
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [source, period, anchor, deviceId, key]);
  const ready = result?.key === key;
  // Giữ số liệu cũ trong lúc tải lại (tránh biểu đồ nhấp nháy mỗi phút).
  const [shown, setShown] = useState<{ rows: EnergyRow[]; scope: string }>({ rows: [], scope: "" });
  const scope = `${period}/${anchor}/${deviceId ?? "all"}`;
  if (ready && !result.error && shown.rows !== result.rows) setShown({ rows: result.rows, scope });
  const rows = ready ? result.rows : shown.scope === scope ? shown.rows : [];
  return {
    rows,
    error: ready ? result.error : "",
    loading: !ready && !rows.length,
  };
}

export const PERIODS: { value: Period; label: string }[] = [
  { value: "week", label: "Tuần" },
  { value: "month", label: "Tháng" },
  { value: "year", label: "Năm" },
];

export function EnergyControls({
  period,
  anchor,
  onPeriod,
  onAnchor,
  idPrefix,
}: {
  period: Period;
  anchor: string;
  onPeriod: (p: Period) => void;
  onAnchor: (a: string) => void;
  idPrefix: string;
}) {
  return (
    <div className="toolbar">
      <Segmented label="Khoảng thống kê" value={period} options={PERIODS} onChange={onPeriod} />
      <input
        id={idPrefix + "-anchor"}
        className="date-input"
        aria-label="Ngày trong khoảng thống kê"
        type="date"
        value={anchor}
        max={dayKey()}
        min="2020-01-01"
        onChange={(e) => e.target.value && onAnchor(e.target.value)}
      />
    </div>
  );
}

export function EnergyPanel({
  source,
  tick,
  deviceId,
  single,
  title = "Điện năng tiêu thụ",
  caption,
  idPrefix,
}: {
  source: DataSource;
  tick: number;
  deviceId?: string;
  single?: keyof typeof SERIES;
  title?: string;
  caption: string;
  idPrefix: string;
}) {
  const [period, setPeriod] = useState<Period>("month");
  const [anchor, setAnchor] = useState(dayKey());
  const { rows, error, loading } = useEnergy(source, period, anchor, deviceId, tick);
  return (
    <section className="card">
      <header className="card-head">
        <div>
          <h2>{title}</h2>
          <p className="caption">{caption}</p>
        </div>
        <EnergyControls period={period} anchor={anchor} onPeriod={setPeriod} onAnchor={setAnchor} idPrefix={idPrefix} />
      </header>
      {error ? (
        <div className="notice lv-crit" role="alert">
          {error}
        </div>
      ) : loading ? (
        <div className="empty chart-empty">
          <LoaderCircle className="spin" size={18} /> Đang tải số liệu điện năng…
        </div>
      ) : (
        <EnergyChart rows={rows} single={single} />
      )}
      <p className="footnote">
        {source.kind === "demo"
          ? "Dữ liệu minh họa theo công suất thiết kế, không phải số đo thật."
          : "Giờ Việt Nam (UTC+7). Khoảng mất dữ liệu trên 15 phút không được cộng. Tự cập nhật mỗi phút."}
      </p>
    </section>
  );
}
