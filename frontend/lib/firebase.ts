import { getApp, getApps, initializeApp } from "firebase/app";
import { getAuth } from "firebase/auth";
import type { DataSource, EnergyRow, Repair, Snapshot } from "./types";
const config = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
};
export const firebaseConfigured = !!(
  config.apiKey &&
  config.authDomain &&
  config.projectId &&
  config.appId
);
export function auth() {
  return getAuth(getApps().length ? getApp() : initializeApp(config));
}
// Web mở trên chính laptop -> localhost:4000. Mở từ máy khác trong LAN (http://192.168.x.y:3000)
// -> tự đổi sang IP đó, nên đổi WiFi không phải sửa .env.
// NEXT_PUBLIC_API_URL="/" -> gọi cùng tên miền (Firebase Hosting rewrite /api/** về backend).
export const apiOrigin = (() => {
  const raw = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";
  if (raw.trim() === "/") return "";
  const configured = raw.replace(/\/$/, "");
  if (typeof window === "undefined") return configured;
  try {
    const url = new URL(configured);
    const local = ["localhost", "127.0.0.1"];
    if (local.includes(url.hostname) && !local.includes(window.location.hostname))
      url.hostname = window.location.hostname;
    return url.origin;
  } catch {
    return configured;
  }
})();
export async function api<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const user = auth().currentUser;
  if (!user) throw new Error("Vui lòng đăng nhập để tiếp tục.");
  const request = (token: string) =>
    fetch(apiOrigin + path, {
      ...options,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
        ...options.headers,
      },
      signal: options.signal
        ? AbortSignal.any([options.signal, AbortSignal.timeout(15000)])
        : AbortSignal.timeout(15000),
    });
  let response = await request(await user.getIdToken());
  if (response.status === 401)
    response = await request(await user.getIdToken(true));
  const data = await response.json();
  if (!response.ok)
    throw new Error(
      typeof data === "object" &&
      data !== null &&
      "error" in data &&
      typeof data.error === "string"
        ? data.error
        : "Không thể tải dữ liệu.",
    );
  return data as T;
}

/** Nguồn dữ liệu thật cho bảng điều khiển (các API người vận hành trong docs/API.md). */
export const liveSource: DataSource = {
  kind: "live",
  pollMs: 10000,
  bootstrap: (signal) => api<Snapshot>("/api/bootstrap", { signal }),
  async energy({ period, anchor, deviceId }, signal) {
    const params = new URLSearchParams({ period, anchor });
    if (deviceId) params.set("deviceId", deviceId);
    return (await api<{ rows: EnergyRow[] }>("/api/energy?" + params, { signal })).rows;
  },
  async setRelay(deviceId, channel, state) {
    await api(`/api/devices/${encodeURIComponent(deviceId)}/relays/${channel}`, {
      method: "PATCH",
      body: JSON.stringify({ state }),
    });
  },
  async resolve(id, note) {
    await api("/api/incidents/" + encodeURIComponent(id) + "/resolve", {
      method: "PATCH",
      body: JSON.stringify({ note }),
    });
  },
  async startSelfTest(deviceId, mode = "check") {
    await api(`/api/devices/${encodeURIComponent(deviceId)}/self-test`, { method: "POST", body: JSON.stringify({ mode }) });
  },
  async cancelSelfTest(deviceId) {
    await api(`/api/devices/${encodeURIComponent(deviceId)}/self-test/cancel`, { method: "POST", body: "{}" });
  },
  async createRepair(input) {
    return (await api<{ repair: Repair }>("/api/repairs", { method: "POST", body: JSON.stringify(input) })).repair;
  },
  async cancelRepair(id) {
    await api(`/api/repairs/${encodeURIComponent(id)}/cancel`, { method: "POST", body: "{}" });
  },
  async updateComponent(id, patch) {
    await api(`/api/components/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(patch) });
  },
};
