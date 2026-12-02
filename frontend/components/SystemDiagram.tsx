"use client";
// Sơ đồ trục tòa nhà (theo bản vẽ SYS-01): đường động lực từ tủ tổng MSB lên các tủ tầng (màu dây pha L),
// đường truyền dữ liệu không dây từ node trong từng tủ về MASTER ở phòng kỹ thuật, rồi về máy chủ và web.
// Mỗi tủ bấm được để mở trang chi tiết. Màu/chuyển động của đường truyền phản ánh trạng thái thật.
import type { KeyboardEvent } from "react";
import type { Level } from "../lib/model";
import { fmt } from "../lib/model";

export type DiagramNode = {
  level: Level;
  powerW: number | null;
  status: string;
  online: boolean;
};
export type DiagramProps = {
  nodes: Record<string, DiagramNode | undefined>;
  /** Q0 tủ tổng đang đóng (có điện lên trục). null = chưa biết. */
  mainClosed: boolean | null;
  rtu: { k1: boolean; k2: boolean; damper: "open" | "closed" | "fault"; known: boolean };
  master: { level: Level; text: string };
  server: { level: Level; text: string };
  onOpen: (cabinetId: string) => void;
};

const linkClass = (n?: DiagramNode) =>
  !n || n.level === "off" ? "dg-link idle" : n.online ? "dg-link live" : "dg-link down";

function CabinetBox({
  id,
  x,
  y,
  title,
  tag,
  node,
  onOpen,
}: {
  id: string;
  x: number;
  y: number;
  title: string;
  tag: string;
  node?: DiagramNode;
  onOpen: (id: string) => void;
}) {
  const level = node?.level ?? "off";
  const key = (e: KeyboardEvent) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      onOpen(id);
    }
  };
  return (
    <g
      className={`dg-cab lv-${level}`}
      transform={`translate(${x} ${y})`}
      role="button"
      tabIndex={0}
      aria-label={`${title}: ${node?.status ?? "chưa có dữ liệu"}. Mở chi tiết.`}
      onClick={() => onOpen(id)}
      onKeyDown={key}
    >
      <rect className="dg-cab-bg" width={226} height={78} rx={12} />
      <rect className="dg-cab-stripe" width={5} height={54} x={0} y={12} rx={2.5} />
      <text className="dg-tag" x={16} y={21}>
        {tag}
      </text>
      <text className="dg-title" x={16} y={40}>
        {title}
      </text>
      <text className="dg-power" x={16} y={66}>
        {node?.powerW == null ? "—" : fmt(node.powerW, 0)}
        <tspan className="dg-unit"> W</tspan>
      </text>
      <circle className="dg-led" cx={208} cy={18} r={5} />
      <text className="dg-status" x={210} y={66} textAnchor="end">
        {node?.status ?? "Chưa có dữ liệu"}
      </text>
    </g>
  );
}

export function SystemDiagram({ nodes, mainClosed, rtu, master, server, onOpen }: DiagramProps) {
  const t2 = nodes["cabinet-2"],
    t1 = nodes["cabinet-1"],
    msb = nodes["cabinet-main"];
  const riser = mainClosed === false ? "dg-riser dead" : "dg-riser";
  const rtuPower = rtu.known && (rtu.k1 || rtu.k2) && t2?.online ? "dg-feed on" : "dg-feed";
  const chip = (x: number, label: string, on: boolean | "fault") => (
    <g transform={`translate(${x} 14)`} className={`dg-chip ${on === "fault" ? "fault" : on ? "on" : ""}`}>
      <rect width={70} height={22} rx={11} />
      <circle cx={13} cy={11} r={4} />
      <text x={23} y={15}>
        {label}
      </text>
    </g>
  );
  return (
    <div className="diagram-scroll">
      <svg
        className="diagram"
        viewBox="0 0 880 470"
        role="group"
        aria-label="Sơ đồ hệ thống: tủ tổng, tủ tầng 1, tủ tầng 2, master và máy chủ"
      >
        <defs>
          <pattern id="dg-hatch" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <line x1="0" y1="0" x2="0" y2="8" className="dg-hatch-line" />
          </pattern>
          <marker id="dg-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M0,0 L8,4 L0,8 Z" className="dg-arrow" />
          </marker>
        </defs>

        {/* Vỏ tòa nhà */}
        <rect className="dg-basement" x={16} y={310} width={664} height={146} />
        <rect className="dg-basement-hatch" x={16} y={310} width={664} height={146} fill="url(#dg-hatch)" />
        <path className="dg-shell" d="M16,456 V70 H680 V456" />
        <line className="dg-floor" x1={16} y1={190} x2={680} y2={190} />
        <line className="dg-ground" x1={0} y1={310} x2={880} y2={310} />
        <text className="dg-floor-label" x={668} y={88} textAnchor="end">TẦNG 2</text>
        <text className="dg-floor-label" x={668} y={208} textAnchor="end">TẦNG 1</text>
        <text className="dg-floor-label" x={668} y={328} textAnchor="end">TẦNG HẦM</text>
        <text className="dg-floor-label" x={362} y={328}>PHÒNG KỸ THUẬT</text>
        <text className="dg-ground-label" x={872} y={304} textAnchor="end">mặt đất</text>

        {/* Trục động lực: MSB -> tủ 1 -> tủ 2 (dây pha L, màu nâu) */}
        <path className={riser} d="M64,374 H44 V251 H62" markerEnd="url(#dg-arrow)" />
        <path className={riser} d="M44,251 V131 H62" markerEnd="url(#dg-arrow)" />
        {/* Tủ 2 cấp cho cụm RTU trên mái qua K1/K2 */}
        <path className={rtuPower} d="M176,92 V66" markerEnd="url(#dg-arrow)" />

        {/* Cụm RTU trên mái */}
        <g className="dg-rtu" transform="translate(64 14)">
          <rect width={340} height={50} rx={10} />
          <text className="dg-tag" x={14} y={29}>
            CỤM RTU · MÁI
          </text>
        </g>
        <g transform="translate(64 14)">
          {chip(112, "K1 lạnh", rtu.known && rtu.k1)}
          {chip(188, "K2 quạt", rtu.known && rtu.k2)}
          {chip(264, rtu.damper === "fault" ? "Cửa lỗi" : rtu.damper === "open" ? "Cửa mở" : "Cửa đóng", rtu.damper === "fault" ? "fault" : rtu.known && rtu.damper === "open")}
        </g>

        {/* Đường truyền dữ liệu về MASTER */}
        <path className={linkClass(t2)} d="M290,131 C390,131 410,240 410,336" />
        <path className={linkClass(t1)} d="M290,251 C360,251 384,290 384,336" />
        <path className={linkClass(msb)} d="M290,374 H360" />
        <text className="dg-link-label" x={350} y={122}>LoRa 434 MHz</text>
        <text className="dg-link-label" x={300} y={242}>ESP-NOW 2,4 GHz</text>
        <text className="dg-link-label" x={296} y={366}>ESP-NOW</text>

        {/* Tủ điện */}
        <CabinetBox id="cabinet-2" x={64} y={92} title="Tủ tầng 2 · RTU" tag="LORA NODE 3 · K1/K2" node={t2} onOpen={onOpen} />
        <CabinetBox id="cabinet-1" x={64} y={212} title="Tủ tầng 1" tag="ESP-NOW · 4 RELAY" node={t1} onOpen={onOpen} />
        <CabinetBox id="cabinet-main" x={64} y={335} title="Tủ tổng MSB" tag="ESP-NOW · Q0 · SPD" node={msb} onOpen={onOpen} />

        {/* Master + máy chủ */}
        <g className={`dg-box lv-${master.level}`} transform="translate(360 336)">
          <rect width={140} height={78} rx={12} />
          <text className="dg-tag" x={14} y={21}>MASTER ESP32</text>
          <text className="dg-title" x={14} y={42}>Gom dữ liệu</text>
          <text className="dg-status" x={14} y={64}>{master.text}</text>
          <circle className="dg-led" cx={124} cy={18} r={5} />
        </g>
        <path className={`dg-link ${master.level === "ok" ? "live" : master.level === "off" ? "idle" : "down"}`} d="M500,375 H530" />
        <g className={`dg-box lv-${server.level}`} transform="translate(530 336)">
          <rect width={140} height={78} rx={12} />
          <text className="dg-tag" x={14} y={21}>MÁY CHỦ API</text>
          <text className="dg-title" x={14} y={42}>API · Firestore</text>
          <text className="dg-status" x={14} y={64}>{server.text}</text>
          <circle className="dg-led" cx={124} cy={18} r={5} />
        </g>

        {/* Web người xem */}
        <path className={`dg-link ${server.level === "ok" ? "live" : "down"}`} d="M600,336 C600,200 640,131 712,131" />
        <text className="dg-link-label" x={612} y={226}>HTTPS · Firebase Auth</text>
        <g className="dg-box lv-ok dg-viewer" transform="translate(712 92)">
          <rect width={156} height={78} rx={12} />
          <text className="dg-tag" x={14} y={21}>WEB GIÁM SÁT</text>
          <text className="dg-title" x={14} y={42}>Trình duyệt</text>
          <text className="dg-status" x={14} y={64}>Bạn đang xem</text>
        </g>
      </svg>
    </div>
  );
}
