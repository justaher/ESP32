"use client";
// Thành phần giao diện dùng chung: nhãn trạng thái, thước đo theo ngưỡng, hộp thoại, chọn giao diện sáng/tối.
import { useEffect, useId, useRef, useSyncExternalStore } from "react";
import type { ReactNode } from "react";
import {
  CircleAlert,
  CircleCheck,
  CircleMinus,
  Info,
  Moon,
  Search,
  Sun,
  SunMoon,
  TriangleAlert,
  X,
} from "lucide-react";
import type { Level } from "../lib/model";
import { LEVEL_TEXT } from "../lib/model";

/* ---------- Giao diện sáng / tối (lưu theo trình duyệt) ---------- */
export type ThemeChoice = "system" | "light" | "dark";
const THEME_KEY = "pg-theme";
const listeners = new Set<() => void>();
function readTheme(): ThemeChoice {
  try {
    const v = localStorage.getItem(THEME_KEY);
    return v === "light" || v === "dark" ? v : "system";
  } catch {
    return "system";
  }
}
function applyTheme(choice: ThemeChoice) {
  const root = document.documentElement;
  if (choice === "system") delete root.dataset.theme;
  else root.dataset.theme = choice;
}
export function setTheme(choice: ThemeChoice) {
  try {
    if (choice === "system") localStorage.removeItem(THEME_KEY);
    else localStorage.setItem(THEME_KEY, choice);
  } catch {
    /* trình duyệt chặn lưu trữ: vẫn đổi giao diện cho phiên này */
  }
  applyTheme(choice);
  memo = choice;
  listeners.forEach((l) => l());
}
let memo: ThemeChoice | null = null;
export function useTheme(): ThemeChoice {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => (memo ??= readTheme()),
    () => "system",
  );
}
export function ThemeToggle({ compact = false }: { compact?: boolean }) {
  const theme = useTheme();
  const next: ThemeChoice = theme === "system" ? "dark" : theme === "dark" ? "light" : "system";
  const Icon = theme === "dark" ? Moon : theme === "light" ? Sun : SunMoon;
  const label = theme === "dark" ? "Giao diện tối" : theme === "light" ? "Giao diện sáng" : "Theo hệ thống";
  return (
    <button
      type="button"
      className={"icon-btn" + (compact ? "" : " with-label")}
      onClick={() => setTheme(next)}
      title={`${label} · bấm để đổi`}
      aria-label={`Giao diện: ${label}. Bấm để đổi.`}
    >
      <Icon size={17} />
      {!compact && <span>{label}</span>}
    </button>
  );
}

/* ---------- Trạng thái ---------- */
export const LEVEL_ICON = {
  ok: CircleCheck,
  info: Info,
  warn: TriangleAlert,
  crit: CircleAlert,
  off: CircleMinus,
} as const;
export function StatusPill({
  level,
  children,
  pulse = false,
}: {
  level: Level;
  children?: ReactNode;
  pulse?: boolean;
}) {
  const Icon = LEVEL_ICON[level];
  return (
    <span className={`pill lv-${level}${pulse ? " pulse" : ""}`}>
      <Icon size={13} aria-hidden />
      {children ?? LEVEL_TEXT[level]}
    </span>
  );
}
export function Dot({ level, pulse = false }: { level: Level; pulse?: boolean }) {
  return <i className={`dot lv-${level}${pulse ? " pulse" : ""}`} aria-hidden />;
}

/* ---------- Thước đo có vùng ngưỡng ---------- */
export function Meter({
  label,
  value,
  unit,
  digits = 1,
  min,
  max,
  low,
  high,
  warnAt,
  note,
}: {
  label: string;
  value: number | null | undefined;
  unit: string;
  digits?: number;
  min: number;
  max: number;
  /** Ngưỡng dưới (điện áp). */
  low?: number;
  /** Ngưỡng trên. */
  high?: number;
  /** Mức bắt đầu cảnh báo vàng (vd 85 % ngưỡng dòng). */
  warnAt?: number;
  note?: string;
}) {
  const pct = (x: number) => Math.min(100, Math.max(0, ((x - min) / (max - min)) * 100));
  const has = value != null && Number.isFinite(value);
  const level: Level = !has
    ? "off"
    : (high != null && value > high) || (low != null && value < low)
      ? "crit"
      : warnAt != null && value > warnAt
        ? "warn"
        : "ok";
  return (
    <div className={`meter lv-${level}`}>
      <div className="meter-head">
        <span className="label">{label}</span>
        <span className="meter-value">
          <b>
            {has
              ? value.toLocaleString("vi-VN", {
                  maximumFractionDigits: digits,
                  minimumFractionDigits: digits,
                })
              : "—"}
          </b>
          <small>{unit}</small>
        </span>
      </div>
      <div className="meter-track" aria-hidden>
        {low != null && <span className="meter-zone low" style={{ width: pct(low) + "%" }} />}
        {high != null && (
          <span className="meter-zone high" style={{ left: pct(high) + "%", right: 0 }} />
        )}
        {warnAt != null && high != null && (
          <span className="meter-zone near" style={{ left: pct(warnAt) + "%", width: pct(high) - pct(warnAt) + "%" }} />
        )}
        {has && <span className="meter-fill" style={{ width: pct(value) + "%" }} />}
        {has && <span className="meter-needle" style={{ left: pct(value) + "%" }} />}
      </div>
      <div className="meter-scale">
        <span>{min}</span>
        {note && <span className="meter-note">{note}</span>}
        <span>{max}</span>
      </div>
    </div>
  );
}

/* ---------- Hộp thoại ---------- */
export function Modal({
  title,
  eyebrow,
  onClose,
  busy = false,
  children,
}: {
  title: string;
  eyebrow?: string;
  onClose: () => void;
  busy?: boolean;
  children: ReactNode;
}) {
  const id = useId();
  const ref = useRef<HTMLElement>(null);
  const closeRef = useRef(onClose);
  const busyRef = useRef(busy);
  useEffect(() => {
    closeRef.current = onClose;
    busyRef.current = busy;
  });
  useEffect(() => {
    const handle = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busyRef.current) closeRef.current();
    };
    document.addEventListener("keydown", handle);
    const previous = document.activeElement as HTMLElement | null;
    ref.current?.querySelector<HTMLElement>("textarea, input, button[data-autofocus]")?.focus();
    return () => {
      document.removeEventListener("keydown", handle);
      previous?.focus?.();
    };
  }, []);
  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <section ref={ref} role="dialog" aria-modal="true" aria-labelledby={id} className="modal">
        <button type="button" className="icon-btn modal-close" disabled={busy} onClick={onClose} aria-label="Đóng">
          <X size={18} />
        </button>
        {eyebrow && <div className="eyebrow">{eyebrow}</div>}
        <h2 id={id}>{title}</h2>
        {children}
      </section>
    </div>
  );
}

export function SearchBox({
  value,
  onChange,
  placeholder = "Tìm…",
  id,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  id: string;
}) {
  return (
    <label className="search" htmlFor={id}>
      <Search size={15} aria-hidden />
      <input
        id={id}
        type="search"
        placeholder={placeholder}
        aria-label={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: { value: T; label: string; count?: number }[];
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map((o) => (
        <button
          type="button"
          key={o.value}
          aria-pressed={value === o.value}
          className={value === o.value ? "on" : ""}
          onClick={() => onChange(o.value)}
        >
          {o.label}
          {o.count != null && <span className="seg-count">{o.count}</span>}
        </button>
      ))}
    </div>
  );
}
