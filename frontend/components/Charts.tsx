"use client";
// Biểu đồ: điện năng theo ngày/tháng (cột chồng), công suất trực tiếp (đường), sparkline.
// Màu theo thực thể, cố định ở mọi biểu đồ: tủ tầng 1 = --s1, tủ tầng 2 = --s2, tủ tổng MSB = --s3,
// "tải chung & tổn hao" = --s-other (xám). Chữ luôn dùng màu chữ, không dùng màu chuỗi.
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { EnergyRow } from "../lib/types";
import { clock, fmt } from "../lib/model";

export const SERIES = {
  "cabinet-1": { color: "var(--s1)", label: "Tủ tầng 1" },
  "cabinet-2": { color: "var(--s2)", label: "Tủ tầng 2" },
  "cabinet-main": { color: "var(--s3)", label: "Tủ tổng MSB" },
  other: { color: "var(--s-other)", label: "Tải chung & tổn hao" },
} as const;
export const DEVICE_SERIES: Record<string, keyof typeof SERIES> = {
  "esp32-node-01": "cabinet-1",
  "cabinet-2-mcb-01": "cabinet-2",
  "main-cabinet": "cabinet-main",
};

const axis = { stroke: "var(--muted)", fontSize: 11, tickLine: false, axisLine: false } as const;

type TipItem = {
  name?: string | number;
  value?: unknown;
  color?: string;
  dataKey?: unknown;
  payload?: { total?: number | null };
};
function Tip({
  active,
  payload,
  label,
  unit,
  labelFormat,
  total,
}: {
  active?: boolean;
  payload?: TipItem[];
  label?: unknown;
  unit: string;
  labelFormat: (l: string) => string;
  total?: (payload: TipItem[]) => number | null;
}) {
  if (!active || !payload?.length) return null;
  const sumValue = total?.(payload);
  return (
    <div className="chart-tip">
      <div className="chart-tip-head">{labelFormat(String(label))}</div>
      {payload
        .filter((p) => p.value != null)
        .map((p) => (
          <div className="chart-tip-row" key={String(p.dataKey)}>
            <i style={{ background: p.color }} />
            <span>{p.name}</span>
            <b>
              {fmt(Number(p.value), unit === "W" ? 0 : 2)} {unit}
            </b>
          </div>
        ))}
      {sumValue != null && (
        <div className="chart-tip-row total">
          <span>Tổng tòa nhà</span>
          <b>
            {fmt(sumValue, 2)} {unit}
          </b>
        </div>
      )}
    </div>
  );
}

export function Legend({ items }: { items: { color: string; label: string }[] }) {
  return (
    <ul className="legend">
      {items.map((i) => (
        <li key={i.label}>
          <i style={{ background: i.color }} />
          {i.label}
        </li>
      ))}
    </ul>
  );
}

const dayLabel = (s: string) =>
  s.length === 7 ? "Tháng " + Number(s.slice(5)) : `${s.slice(8)}/${s.slice(5, 7)}`;
const dayTitle = (s: string) => {
  if (s.length === 7) return `Tháng ${Number(s.slice(5))}/${s.slice(0, 4)}`;
  const d = new Date(s + "T00:00:00Z");
  const wd = ["Chủ nhật", "Thứ hai", "Thứ ba", "Thứ tư", "Thứ năm", "Thứ sáu", "Thứ bảy"][d.getUTCDay()];
  return `${wd}, ${s.slice(8)}/${s.slice(5, 7)}/${s.slice(0, 4)}`;
};

/** Phần "tải chung & tổn hao" = MSB − (tủ 1 + tủ 2), chỉ khi có đủ số liệu. */
export function splitRows(rows: EnergyRow[]) {
  return rows.map((r) => {
    const floors = r.cabinet1 != null || r.cabinet2 != null ? (r.cabinet1 ?? 0) + (r.cabinet2 ?? 0) : null;
    const other =
      r.cabinetMain != null && floors != null ? Math.max(0, Math.round((r.cabinetMain - floors) * 100) / 100) : null;
    return { ...r, other };
  });
}

export function EnergyChart({
  rows,
  single,
  height = 260,
}: {
  rows: EnergyRow[];
  /** Chỉ một tủ: vẽ một chuỗi theo màu của tủ đó. */
  single?: keyof typeof SERIES;
  height?: number;
}) {
  if (!rows.some((r) => r.total !== null))
    return <div className="empty chart-empty">Chưa có dữ liệu điện năng trong khoảng thời gian này.</div>;
  const data = splitRows(rows);
  const onlyMain = !single && data.every((r) => r.cabinet1 == null && r.cabinet2 == null);
  const bars: { key: string; series: keyof typeof SERIES }[] = single
    ? [{ key: "total", series: single }]
    : onlyMain
      ? [{ key: "cabinetMain", series: "cabinet-main" }]
      : [
          { key: "cabinet1", series: "cabinet-1" },
          { key: "cabinet2", series: "cabinet-2" },
          { key: "other", series: "other" },
        ];
  return (
    <figure className="chart-figure">
      {!single && <Legend items={bars.map((b) => SERIES[b.series])} />}
      <div className="chart" style={{ height }}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} barCategoryGap="22%" margin={{ top: 8, right: 4, left: -14, bottom: 0 }}>
            <CartesianGrid stroke="var(--grid)" vertical={false} />
            <XAxis dataKey="date" {...axis} tickFormatter={dayLabel} minTickGap={14} />
            <YAxis {...axis} width={48} tickFormatter={(v) => fmt(Number(v), 1)} />
            <Tooltip
              cursor={{ fill: "var(--hover)" }}
              content={
                <Tip
                  unit="kWh"
                  labelFormat={dayTitle}
                  total={single ? undefined : (p) => p[0]?.payload?.total ?? null}
                />
              }
            />
            {bars.map((b, i) => (
              <Bar
                key={b.key}
                dataKey={b.key}
                name={SERIES[b.series].label}
                stackId="kwh"
                fill={SERIES[b.series].color}
                stroke="var(--surface)"
                strokeWidth={1}
                radius={i === bars.length - 1 ? [4, 4, 0, 0] : 0}
                maxBarSize={42}
                isAnimationActive={false}
              />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
    </figure>
  );
}

export type TrendPoint = { t: number } & Record<string, number>;
export function TrendChart({
  points,
  series,
  height = 240,
}: {
  points: TrendPoint[];
  series: { key: string; label: string; color: string }[];
  height?: number;
}) {
  if (points.length < 2)
    return (
      <div className="empty chart-empty">
        Đang ghi dữ liệu công suất… biểu đồ xuất hiện sau 2 lần cập nhật.
      </div>
    );
  return (
    <figure className="chart-figure">
      <Legend items={series} />
      <div className="chart" style={{ height }}>
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={points} margin={{ top: 8, right: 8, left: -6, bottom: 0 }}>
            <CartesianGrid stroke="var(--grid)" vertical={false} />
            <XAxis
              dataKey="t"
              type="number"
              scale="time"
              domain={["dataMin", "dataMax"]}
              {...axis}
              tickFormatter={(t) => clock(Number(t))}
              minTickGap={40}
            />
            <YAxis {...axis} width={46} tickFormatter={(v) => fmt(Number(v), 0)} />
            <Tooltip
              cursor={{ stroke: "var(--line-strong)", strokeWidth: 1 }}
              content={<Tip unit="W" labelFormat={(l) => clock(Number(l), true)} />}
            />
            {series.map((s) => (
              <Line
                key={s.key}
                type="monotone"
                dataKey={s.key}
                name={s.label}
                stroke={s.color}
                strokeWidth={2}
                dot={false}
                activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--surface)" }}
                connectNulls={false}
                isAnimationActive={false}
              />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
    </figure>
  );
}

/** Sparkline SVG nhẹ cho thẻ tủ: đường + vùng tô + điểm cuối nhấn mạnh. */
export function Sparkline({
  values,
  color,
  height = 36,
  label,
}: {
  values: (number | null | undefined)[];
  color: string;
  height?: number;
  label: string;
}) {
  const v = values.filter((x): x is number => x != null && Number.isFinite(x));
  if (v.length < 2) return <div className="spark-empty" style={{ height }} aria-hidden />;
  const w = 160;
  const lo = Math.min(...v),
    hi = Math.max(...v);
  // Biên độ tối thiểu 25 % giá trị: dao động nhỏ không bị phóng thành răng cưa.
  const span = Math.max(hi - lo, Math.abs(hi) * 0.25, 1);
  const pts = v.map((y, i) => [(i / (v.length - 1)) * w, height - 4 - ((y - lo + (span - (hi - lo)) / 2) / span) * (height - 8)] as const);
  const line = pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`).join("");
  const [ex, ey] = pts[pts.length - 1];
  return (
    <svg className="spark" viewBox={`0 0 ${w} ${height}`} preserveAspectRatio="none" role="img" aria-label={label} style={{ height }}>
      <path d={`${line}L${w},${height}L0,${height}Z`} fill={color} opacity={0.12} />
      <path d={line} fill="none" stroke={color} strokeWidth={1.6} vectorEffect="non-scaling-stroke" />
      <circle cx={ex} cy={ey} r={2.6} fill={color} stroke="var(--surface)" strokeWidth={1.2} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
