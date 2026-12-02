import { initializeApp, applicationDefault } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { createApp } from "./app.js";
import { firestoreStore } from "./store.js";
import { startDiscovery } from "./discovery.js";

for (const key of [
  "FIREBASE_PROJECT_ID",
  "DEVICE_KEYS_JSON",
  "FRONTEND_ORIGIN",
])
  if (!process.env[key])
    throw new Error(`Thiếu ${key}. Xem backend/.env.example`);
const accessMode = process.env.ACCESS_MODE || "registered";
if (!["registered", "allowlist"].includes(accessMode))
  throw new Error("ACCESS_MODE phải là registered hoặc allowlist");
const allowedEmails = (process.env.ALLOWED_EMAILS || "")
  .split(",")
  .map((s) => s.trim().toLowerCase())
  .filter(Boolean);
if (accessMode === "allowlist" && !allowedEmails.length)
  throw new Error("ALLOWED_EMAILS không được trống khi ACCESS_MODE=allowlist");
const deviceKeys = {
  ...JSON.parse(process.env.DEVICE_KEYS_JSON),
  ...JSON.parse(process.env.EXTRA_DEVICE_KEYS_JSON || "{}"),
};
for (const [id, key] of Object.entries(deviceKeys))
  if (
    !/^[a-z0-9-]{1,50}$/.test(id) ||
    typeof key !== "string" ||
    key.length < 32 ||
    key.startsWith("replace-")
  )
    throw new Error(`Khóa thiết bị ${id} chưa hợp lệ`);
initializeApp({
  credential: applicationDefault(),
  projectId: process.env.FIREBASE_PROJECT_ID,
});
// FIRESTORE_LIVE=off: bỏ listener, mọi API truy vấn thẳng Firestore (tốn lượt đọc hơn nhiều).
const store = firestoreStore(getFirestore(), { live: process.env.FIRESTORE_LIVE !== "off" });
const app = createApp({
  store,
  verifyToken: (token) => getAuth().verifyIdToken(token, true),
  allowedEmails,
  accessMode,
  deviceKeys,
  frontendOrigin: process.env.FRONTEND_ORIGIN,
  allowLanOrigins: process.env.ALLOW_LAN_ORIGINS !== "false",
});
const server = app.listen(
  Number(process.env.PORT || 4000),
  process.env.HOST || "127.0.0.1",
  () =>
    console.log(
      `PowerGrid API: http://${process.env.HOST || "127.0.0.1"}:${process.env.PORT || 4000}`,
    ),
);
// Cho ESP32 Master tự tìm IP của máy chạy server (đổi WiFi không phải nạp lại code).
const stopDiscovery =
  process.env.DISCOVERY === "off"
    ? () => {}
    : startDiscovery({ apiPort: Number(process.env.PORT || 4000) });
// Quét 15 s/lần: tủ quá 60 s không gửi số đo -> sự cố "mất kết nối" kèm nghi vấn; hết giờ chờ của tự kiểm tra.
let sweeping = false;
const sweepTimer = setInterval(async () => {
  if (sweeping) return;
  sweeping = true;
  try {
    await store.sweep();
  } catch (error) {
    console.error("Quét trạng thái thiết bị lỗi:", error.message);
  } finally {
    sweeping = false;
  }
}, 15000);
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, () => {
    clearInterval(sweepTimer);
    stopDiscovery();
    store.close();
    server.close(() => process.exit(0));
  });
