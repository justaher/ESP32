// Tự giới thiệu server trong mạng LAN để ESP32 Master tìm được IP laptop mà không phải ghi cứng.
// - Master gửi gói UDP broadcast "PGDISCOVER" tới cổng DISCOVERY_PORT -> server trả lời unicast.
// - Server cũng tự phát beacon mỗi 3 s tới địa chỉ broadcast của MỌI card mạng IPv4 đang có
//   (WiFi, Ethernet, hotspot...), nên đổi sang WiFi khác vẫn tìm được ngay.
// Gói trả lời/beacon (JSON): {"svc":"powergrid","port":4000,"path":"/api/telemetry"}
import dgram from "node:dgram";
import os from "node:os";

export const DISCOVERY_PORT = 4210;

function broadcastAddresses() {
  const out = new Set();
  for (const list of Object.values(os.networkInterfaces()))
    for (const a of list || []) {
      if (a.family !== "IPv4" || a.internal || !a.netmask) continue;
      const ip = a.address.split(".").map(Number);
      const mask = a.netmask.split(".").map(Number);
      out.add(ip.map((b, i) => (b & mask[i]) | (~mask[i] & 255)).join("."));
    }
  return [...out];
}

export function startDiscovery({ apiPort, udpPort = DISCOVERY_PORT, intervalMs = 3000, log = console.log } = {}) {
  const sock = dgram.createSocket({ type: "udp4", reuseAddr: true });
  const message = Buffer.from(
    JSON.stringify({ svc: "powergrid", port: Number(apiPort), path: "/api/telemetry" }),
  );
  sock.on("error", (err) => log(`Discovery UDP lỗi: ${err.message} (bỏ qua, master vẫn dùng IP đã lưu)`));
  sock.on("message", (msg, rinfo) => {
    if (msg.toString().trim() !== "PGDISCOVER") return;
    sock.send(message, rinfo.port, rinfo.address);
    log(`Discovery: trả lời ${rinfo.address}`);
  });
  let timer;
  sock.bind(udpPort, () => {
    sock.setBroadcast(true);
    const beacon = () => {
      for (const addr of broadcastAddresses()) sock.send(message, udpPort, addr, () => {});
    };
    beacon();
    timer = setInterval(beacon, intervalMs);
    timer.unref();
    log(`Discovery: lắng nghe UDP ${udpPort}, beacon tới ${broadcastAddresses().join(", ") || "(chưa có mạng)"}`);
  });
  return () => {
    clearInterval(timer);
    try { sock.close(); } catch {}
  };
}
