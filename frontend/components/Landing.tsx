"use client";

import { useEffect, useRef, useState } from "react";
import {
  Activity,
  ArrowRight,
  BellRing,
  Bolt,
  ChartNoAxesCombined,
  CirclePlay,
  Clock,
  Cpu,
  Factory,
  Footprints,
  Gauge,
  GraduationCap,
  Hospital,
  Hotel,
  Lock,
  LogIn,
  Menu,
  MonitorSmartphone,
  Plug,
  RadioTower,
  ShieldCheck,
  ToggleRight,
  TriangleAlert,
  Wifi,
  X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

/* Trang giới thiệu (trước khi đăng nhập). Ít chữ, nhiều hình: mỗi ý một dòng.
   Số liệu lấy từ thiết kế của dự án (bản vẽ Ban_ve, bảng tính Tinh_toan). */

const NAV = [
  { id: "giai-phap", label: "Giải pháp" },
  { id: "hoat-dong", label: "Cách hoạt động" },
  { id: "tinh-nang", label: "Tính năng" },
  { id: "ung-dung", label: "Ứng dụng" },
  { id: "doi-ngu", label: "Đội ngũ" },
];

const PAINS: { icon: LucideIcon; title: string; text: string }[] = [
  { icon: Footprints, title: "Phải đi tận nơi", text: "Muốn biết tủ có điện không – phải mở tủ." },
  { icon: TriangleAlert, title: "Sự cố biết muộn", text: "Nhảy cầu dao, quá tải – chỉ biết khi đã ngừng." },
  { icon: Gauge, title: "Không biết tầng nào tốn điện", text: "Chỉ có một công tơ tổng." },
];

const STEPS: { icon: LucideIcon; tag: string; title: string; text: string }[] = [
  { icon: Gauge, tag: "01", title: "Đo", text: "PZEM-004T trong từng tủ" },
  { icon: RadioTower, tag: "02", title: "Truyền", text: "ESP-NOW · LoRa 434 MHz" },
  { icon: Cpu, tag: "03", title: "Gom", text: "Master ở phòng điều khiển" },
  { icon: MonitorSmartphone, tag: "04", title: "Vận hành", text: "Web · cảnh báo · bật tắt" },
];

const FEATURES: { icon: LucideIcon; title: string; text: string; accent?: boolean }[] = [
  { icon: Activity, title: "Thời gian thực", text: "U · I · P · kWh mỗi 5 s", accent: true },
  { icon: BellRing, title: "Cảnh báo tức thì", text: "Quá dòng, nhảy cầu dao, SPD" },
  { icon: ChartNoAxesCombined, title: "Thống kê điện năng", text: "Theo tầng · tuần · tháng · năm" },
  { icon: ToggleRight, title: "Bật tắt từ xa", text: "Chỉ khi tủ ở chế độ AUTO" },
  { icon: Lock, title: "Bảo mật", text: "HMAC-SHA256 · khóa từng thiết bị" },
  { icon: Wifi, title: "Lắp vào tủ có sẵn", text: "Không kéo cáp mạng" },
];

const USES: { icon: LucideIcon; title: string; points: string[] }[] = [
  { icon: Hospital, title: "Bệnh viện", points: ["Báo sự cố tức thì", "Không ngắt tải"] },
  { icon: Hotel, title: "Khách sạn", points: ["Điện năng theo tầng", "Điều khiển từ xa"] },
  { icon: Factory, title: "Văn phòng · nhà xưởng", points: ["Chi phí thấp", "Dễ mở rộng"] },
];

/* Mô phỏng nhẹ số liệu trực tiếp cho phần hero (không phải dữ liệu thật). */
const wob = (t: number, base: number, amp: number, k: number) =>
  Math.round((base + Math.sin(t * 0.9 + k) * amp + Math.cos(t * 0.37 + k) * amp * 0.4) * 10) / 10;
function useLiveDemo() {
  const [t, setT] = useState(0);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const id = setInterval(() => setT((v) => v + 1), 1600);
    return () => clearInterval(id);
  }, []);
  const f1 = wob(t, 142, 6, 1),
    f2 = wob(t, 514, 14, 2);
  const hist = Array.from({ length: 18 }, (_, i) => wob(t - 17 + i, 142, 6, 1) + wob(t - 17 + i, 514, 14, 2) + 57);
  return { f1, f2, total: Math.round((f1 + f2 + 57) * 10) / 10, hist };
}

function useReveal() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    const items = root.querySelectorAll<HTMLElement>("[data-reveal]");
    if (!("IntersectionObserver" in window)) {
      items.forEach((el) => el.classList.add("shown"));
      return;
    }
    const io = new IntersectionObserver(
      (entries) =>
        entries.forEach((e) => {
          if (e.isIntersecting) {
            e.target.classList.add("shown");
            io.unobserve(e.target);
          }
        }),
      { threshold: 0.12 },
    );
    items.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);
  return ref;
}

/* ---------- isometric building (pure SVG, no image files) ---------- */
const S = 30, CX = 252, CY = 250;                         // scale, origin on screen
const BW = 6, BD = 4, FH = 2.3, NF = 3, BH = FH * NF;    // footprint, floor height, floors
const iso = (x: number, y: number, z: number) => [CX + (x - y) * 0.866 * S, CY + (x + y) * 0.5 * S - z * S];
const P = (...pts: [number, number, number][]) => pts.map((p) => iso(...p).map((n) => n.toFixed(1)).join(",")).join(" ");
const lit = (i: number, k: number) => ((i * 7 + k * 5) % 5) !== 1;              // which windows are lit
const ANT = { x: 482, y: 120 };                         // master antenna (control room) top

function BuildingVisual({ vals }: { vals: number[] }) {
  const floors = Array.from({ length: NF }, (_, k) => k);
  return (
    <svg className="lp-building" viewBox="0 0 520 470" role="img"
      aria-label="Tòa nhà 3 tầng: mỗi tủ điện gửi số liệu không dây về master ở phòng điều khiển">
      <defs>
        <linearGradient id="lpL" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#2b4f9c" />
          <stop offset="1" stopColor="#16295c" />
        </linearGradient>
        <linearGradient id="lpR" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#1a336f" />
          <stop offset="1" stopColor="#0d1b40" />
        </linearGradient>
        <linearGradient id="lpTop" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#5f80d6" />
          <stop offset="1" stopColor="#3b5cb4" />
        </linearGradient>
        <radialGradient id="lpGround" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#46d6ff" stopOpacity="0.28" />
          <stop offset="1" stopColor="#46d6ff" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="lpNode" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#ffd27a" />
          <stop offset="1" stopColor="#ff8a3d" />
        </radialGradient>
      </defs>

      {/* ground glow */}
      <polygon points={P([-2, -2, 0], [BW + 2, -2, 0], [BW + 2, BD + 2, 0], [-2, BD + 2, 0])} fill="url(#lpGround)" />
      <polygon points={P([-0.6, -0.6, 0], [BW + 0.6, -0.6, 0], [BW + 0.6, BD + 0.6, 0], [-0.6, BD + 0.6, 0])} className="lp-plinth" />

      {/* floors, bottom to top */}
      {floors.map((k) => {
        const z0 = k * FH, z1 = z0 + FH;
        return (
          <g key={k}>
            <polygon points={P([0, BD, z0], [BW, BD, z0], [BW, BD, z1], [0, BD, z1])} fill="url(#lpL)" />
            <polygon points={P([BW, BD, z0], [BW, 0, z0], [BW, 0, z1], [BW, BD, z1])} fill="url(#lpR)" />
            {Array.from({ length: 6 }, (_, i) => (
              <polygon key={"l" + i} className={lit(i, k) ? "lp-w on" : "lp-w"} style={{ animationDelay: `${(i * 1.3 + k * 2.1) % 6}s` }}
                points={P([0.22 + i, BD, z0 + 0.45], [0.82 + i, BD, z0 + 0.45], [0.82 + i, BD, z1 - 0.4], [0.22 + i, BD, z1 - 0.4])} />
            ))}
            {Array.from({ length: 4 }, (_, j) => (
              <polygon key={"r" + j} className={lit(j + 3, k + 1) ? "lp-w on dim" : "lp-w"} style={{ animationDelay: `${(j * 1.7 + k) % 6}s` }}
                points={P([BW, BD - 0.22 - j, z0 + 0.45], [BW, BD - 0.82 - j, z0 + 0.45], [BW, BD - 0.82 - j, z1 - 0.4], [BW, BD - 0.22 - j, z1 - 0.4])} />
            ))}
            <polyline points={P([0, BD, z0], [BW, BD, z0], [BW, 0, z0])} className="lp-slab" />
          </g>
        );
      })}
      {/* roof + rooftop unit (RTU) */}
      <polygon points={P([0, 0, BH], [BW, 0, BH], [BW, BD, BH], [0, BD, BH])} fill="url(#lpTop)" className="lp-roof" />
      <polygon points={P([3.4, 0.8, BH + 0.8], [5.2, 0.8, BH + 0.8], [5.2, 2.2, BH + 0.8], [3.4, 2.2, BH + 0.8])} fill="#9fb6f0" />
      <polygon points={P([3.4, 2.2, BH], [5.2, 2.2, BH], [5.2, 2.2, BH + 0.8], [3.4, 2.2, BH + 0.8])} fill="#6f8bd6" />
      <polygon points={P([5.2, 2.2, BH], [5.2, 0.8, BH], [5.2, 0.8, BH + 0.8], [5.2, 2.2, BH + 0.8])} fill="#4f6cbd" />
      <polyline points={P([0, BD, BH], [BW, BD, BH], [BW, 0, BH])} className="lp-edge" />
      <line x1={iso(BW, BD, 0)[0]} y1={iso(BW, BD, 0)[1]} x2={iso(BW, BD, BH)[0]} y2={iso(BW, BD, BH)[1]} className="lp-edge" />

      {/* radio links: each cabinet -> master antenna */}
      {floors.map((k) => {
        const [x, y] = iso(BW, BD - 0.5, k * FH + FH / 2);
        return (
          <path key={"ln" + k} d={`M${x + 4} ${y} Q ${(x + ANT.x) / 2 + 10} ${Math.min(y, ANT.y) - 34} ${ANT.x} ${ANT.y + 4}`}
            className={k === 1 ? "lp-link espnow" : "lp-link lora"} style={{ animationDelay: `${k * 0.3}s` }} />
        );
      })}
      {/* cabinets: pulsing node on the façade + floor tag */}
      {floors.map((k) => {
        const [x, y] = iso(BW, BD - 0.5, k * FH + FH / 2);
        const [lx, ly] = iso(0, BD, k * FH + FH / 2);
        const tag = ["MSB", "TẦNG 1", "TẦNG 2"][k];
        return (
          <g key={"n" + k}>
            <circle cx={x} cy={y} r="7" className="lp-ring" style={{ animationDelay: `${k * 0.6}s` }} />
            <circle cx={x} cy={y} r="7" className="lp-ring" style={{ animationDelay: `${k * 0.6 + 1.2}s` }} />
            <circle cx={x} cy={y} r="5.5" fill="url(#lpNode)" />
            <g transform={`translate(${lx - 16} ${ly})`} className="lp-tag">
              <rect x="-126" y="-15" width="126" height="30" rx="15" />
              <circle cx="-112" cy="0" r="4" className={k === 1 ? "c" : "a"} />
              <text x="-102" y="0.5" className="t">{tag}</text>
              <text x="-11" y="5" className="v">{Math.round(vals[k])} W</text>
            </g>
          </g>
        );
      })}
      {/* master antenna (control room) */}
      <g className="lp-ant">
        <circle cx={ANT.x} cy={ANT.y} r="10" className="lp-ring big" />
        <circle cx={ANT.x} cy={ANT.y} r="10" className="lp-ring big" style={{ animationDelay: "1.3s" }} />
        <line x1={ANT.x} y1={ANT.y} x2={ANT.x} y2={ANT.y + 74} />
        <path d={`M${ANT.x - 14} ${ANT.y + 78} L${ANT.x} ${ANT.y + 40} L${ANT.x + 14} ${ANT.y + 78}`} />
        <circle cx={ANT.x} cy={ANT.y} r="4.5" className="tip" />
      </g>
    </svg>
  );
}

function PhoneCard({ total, hist }: { total: number; hist: number[] }) {
  const lo = Math.min(...hist) - 6, hi = Math.max(...hist) + 6;
  const pts = hist.map((v, i) => `${(i / (hist.length - 1)) * 120},${36 - ((v - lo) / (hi - lo)) * 32}`).join(" ");
  return (
    <div className="lp-phone" aria-hidden>
      <span className="lp-phone-notch" />
      <div className="lp-phone-head"><span className="lp-dot" /> Trực tiếp</div>
      <div className="lp-phone-big">{Math.round(total)}<small>W</small></div>
      <svg viewBox="0 0 120 40" className="lp-spark">
        <polyline points={`0,40 ${pts} 120,40`} className="area" />
        <polyline points={pts} className="line" />
      </svg>
      <div className="lp-phone-ok"><ShieldCheck size={13} /> Q0 đóng</div>
    </div>
  );
}

export function Landing({ onDemo, onLogin }: { onDemo: () => void; onLogin: () => void }) {
  const live = useLiveDemo();
  const rootRef = useReveal();
  const [menu, setMenu] = useState(false);
  const go = (id: string) => {
    setMenu(false);
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <div className="lp" ref={rootRef}>
      <header className="lp-nav">
        <div className="lp-nav-in">
          <a className="lp-logos" href="#top" onClick={(e) => { e.preventDefault(); window.scrollTo({ top: 0, behavior: "smooth" }); }}>
            <span className="lp-logo-badge">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/hcmute-logo.png" alt="Logo Trường ĐH Sư phạm Kỹ thuật TP.HCM (HCMUTE)" />
            </span>
            <span className="lp-wordmark">
              <b><Bolt size={16} /> PowerGrid</b>
              <small>HCMUTE · Khoa Đào tạo Quốc tế</small>
            </span>
          </a>
          <nav className={menu ? "lp-links open" : "lp-links"} aria-label="Mục trang giới thiệu">
            {NAV.map((n) => (
              <button key={n.id} onClick={() => go(n.id)}>{n.label}</button>
            ))}
            <button className="lp-btn ghost sm" onClick={onLogin}>
              <LogIn size={16} /> Đăng nhập
            </button>
            <button className="lp-btn primary sm" onClick={onDemo}>
              Xem demo <ArrowRight size={16} />
            </button>
          </nav>
          <button className="lp-burger" aria-label={menu ? "Đóng menu" : "Mở menu"} aria-expanded={menu} onClick={() => setMenu(!menu)}>
            {menu ? <X /> : <Menu />}
          </button>
        </div>
      </header>

      {/* HERO */}
      <section className="lp-hero" id="top">
        <div className="lp-grid-bg" aria-hidden />
        <div className="lp-hero-in">
          <div className="lp-hero-copy">
            <span className="lp-chip"><GraduationCap size={15} /> Đồ án tốt nghiệp · HCMUTE</span>
            <h1>
              Cả tòa nhà
              <br />
              <span className="lp-grad">trong một màn hình.</span>
            </h1>
            <p className="lp-lead">Giám sát tủ điện không dây. Báo sự cố tức thì.</p>
            <div className="lp-cta">
              <button className="lp-btn primary lg" onClick={onDemo}>
                <CirclePlay size={20} /> Xem demo
              </button>
              <button className="lp-btn outline lg" onClick={onLogin}>
                Đăng nhập <ArrowRight size={18} />
              </button>
            </div>
          </div>
          <div className="lp-hero-art">
            <BuildingVisual vals={[live.total, live.f1, live.f2]} />
            <PhoneCard total={live.total} hist={live.hist} />
          </div>
        </div>
      </section>

      {/* STATS */}
      <section className="lp-stats" aria-label="Thông số nổi bật">
        {[
          { v: "5 s", l: "cập nhật mỗi tủ" },
          { v: "< 1 s", l: "báo sự cố tủ tổng" },
          { v: "0 m", l: "cáp mạng phải kéo" },
          { v: "3 tủ", l: "trên một màn hình" },
        ].map((s) => (
          <div key={s.v} data-reveal>
            <b>{s.v}</b>
            <span>{s.l}</span>
          </div>
        ))}
      </section>

      {/* PROBLEM -> SOLUTION */}
      <section className="lp-section" id="giai-phap">
        <div className="lp-head" data-reveal>
          <span className="lp-eyebrow">VẤN ĐỀ</span>
          <h2>Vận hành tủ điện vẫn dựa vào đôi chân</h2>
        </div>
        <div className="lp-pains">
          {PAINS.map(({ icon: Icon, title, text }) => (
            <article key={title} className="lp-card pain" data-reveal>
              <span className="lp-ico warn"><Icon size={22} /></span>
              <h3>{title}</h3>
              <p>{text}</p>
            </article>
          ))}
        </div>
        <div className="lp-solution" data-reveal>
          <div>
            <span className="lp-eyebrow light">GIẢI PHÁP</span>
            <h3>Gắn một node nhỏ vào mỗi tủ – xem cả tòa nhà ở bất cứ đâu.</h3>
          </div>
          <button className="lp-btn light lg" onClick={onDemo}>
            Xem demo <ArrowRight size={18} />
          </button>
        </div>
      </section>

      {/* HOW IT WORKS */}
      <section className="lp-section alt" id="hoat-dong">
        <div className="lp-head" data-reveal>
          <span className="lp-eyebrow">CÁCH HOẠT ĐỘNG</span>
          <h2>Từ cầu dao tới màn hình</h2>
        </div>
        <ol className="lp-steps">
          {STEPS.map(({ icon: Icon, tag, title, text }, i) => (
            <li key={tag} className="lp-step" data-reveal style={{ transitionDelay: `${i * 90}ms` }}>
              <span className="lp-ico"><Icon size={24} /></span>
              <small>{tag}</small>
              <h3>{title}</h3>
              <p>{text}</p>
            </li>
          ))}
        </ol>
      </section>

      {/* FEATURES */}
      <section className="lp-section" id="tinh-nang">
        <div className="lp-head" data-reveal>
          <span className="lp-eyebrow">TÍNH NĂNG</span>
          <h2>Đủ dùng, không thừa</h2>
        </div>
        <div className="lp-features">
          {FEATURES.map(({ icon: Icon, title, text, accent }) => (
            <article key={title} className={accent ? "lp-card feat accent" : "lp-card feat"} data-reveal>
              <span className="lp-ico"><Icon size={22} /></span>
              <h3>{title}</h3>
              <p>{text}</p>
            </article>
          ))}
        </div>
        <div className="lp-safety" data-reveal>
          <ShieldCheck size={34} />
          <div>
            <h3>An toàn trước hết</h3>
            <p>Dừng khẩn và chế độ MAN đi dây cứng tại tủ. Cầu dao tổng chỉ <b>xem</b>, không cắt từ xa.</p>
          </div>
        </div>
      </section>

      {/* USE CASES */}
      <section className="lp-section alt" id="ung-dung">
        <div className="lp-head" data-reveal>
          <span className="lp-eyebrow">ỨNG DỤNG</span>
          <h2>Cho công trình nhiều tầng, nhiều tủ</h2>
        </div>
        <div className="lp-uses">
          {USES.map(({ icon: Icon, title, points }) => (
            <article key={title} className="lp-card use" data-reveal>
              <span className="lp-ico big"><Icon size={28} /></span>
              <h3>{title}</h3>
              <ul>
                {points.map((p) => (
                  <li key={p}><Plug size={14} /> {p}</li>
                ))}
              </ul>
            </article>
          ))}
        </div>
      </section>

      {/* TEAM */}
      <section className="lp-section" id="doi-ngu">
        <div className="lp-team" data-reveal>
          <div className="lp-team-logos">
            <span className="lp-logo-badge lg">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/hcmute-logo.png" alt="Logo HCMUTE" />
            </span>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className="lp-fie" src="/fie-logo.png" alt="Logo Khoa Đào tạo Quốc tế – HCMUTE" />
          </div>
          <div className="lp-team-copy">
            <span className="lp-eyebrow">ĐỒ ÁN TỐT NGHIỆP</span>
            <h2>Giám sát tủ điện tòa nhà qua ESP-NOW & LoRa</h2>
            <p className="lp-school">HCMUTE · Khoa Đào tạo Quốc tế</p>
            <div className="lp-people">
              <div><small>Sinh viên</small><b>Nguyễn Đức Thắng</b><span>22142046</span></div>
              <div><small>Sinh viên</small><b>Đinh Công Nghĩa</b><span>22142031</span></div>
              <div><small>Giảng viên hướng dẫn</small><b>PGS.TS. Trần Quang Thọ</b><span>HCMUTE</span></div>
            </div>
          </div>
        </div>
      </section>

      {/* FINAL CTA */}
      <section className="lp-final">
        <div data-reveal>
          <h2>Xem tòa nhà “sống” trên màn hình.</h2>
          <div className="lp-cta center">
            <button className="lp-btn primary lg" onClick={onDemo}>
              <CirclePlay size={20} /> Xem demo
            </button>
            <button className="lp-btn outline lg" onClick={onLogin}>
              <LogIn size={18} /> Đăng nhập
            </button>
          </div>
        </div>
      </section>

      <footer className="lp-foot">
        <span><Bolt size={14} /> PowerGrid</span>
        <span><Clock size={14} /> Đồ án tốt nghiệp {new Date().getFullYear()} · HCMUTE – FIE</span>
      </footer>
    </div>
  );
}
