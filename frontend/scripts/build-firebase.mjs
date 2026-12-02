// Build web tĩnh cho Firebase Hosting: kiểm tra biến môi trường rồi chạy `vinext build` với STATIC_EXPORT=1.
// Kết quả ở dist/client (firebase.json -> hosting.public). Dùng: npm run build:firebase
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";

// Thứ tự ưu tiên giống Next/vinext khi build production; biến đã có trong môi trường được giữ nguyên.
for (const file of [".env.production.local", ".env.local", ".env.production", ".env"]) {
  if (!existsSync(file)) continue;
  for (const [k, v] of Object.entries(parseEnv(readFileSync(file, "utf8"))))
    if (process.env[k] === undefined) process.env[k] = v;
}

const env = process.env;
const firebaseKeys = [
  "NEXT_PUBLIC_FIREBASE_API_KEY",
  "NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN",
  "NEXT_PUBLIC_FIREBASE_PROJECT_ID",
  "NEXT_PUBLIC_FIREBASE_APP_ID",
];
const missing = firebaseKeys.filter((k) => !env[k]);
const errors = [];
if (missing.length)
  console.warn(
    `[build:firebase] Thiếu ${missing.join(", ")}: web chỉ có trang giới thiệu và chế độ xem thử (không đăng nhập được).`,
  );
else {
  const api = (env.NEXT_PUBLIC_API_URL || "").trim();
  // Trang Firebase Hosting chạy HTTPS: trình duyệt chặn gọi API http:// (mixed content).
  if (!api) errors.push("Chưa đặt NEXT_PUBLIC_API_URL (địa chỉ HTTPS của backend, hoặc \"/\" nếu Hosting rewrite /api về Cloud Run).");
  else if (api !== "/" && !api.startsWith("https://"))
    errors.push('NEXT_PUBLIC_API_URL đang là http://…: trên Firebase Hosting phải là https://… hoặc "/".');
}
if (!env.NEXT_PUBLIC_SITE_URL?.startsWith("https://"))
  console.warn("[build:firebase] Nên đặt NEXT_PUBLIC_SITE_URL=https://<project>.web.app để ảnh chia sẻ (og.png) có đường dẫn đúng.");
if (errors.length) {
  for (const e of errors) console.error("[build:firebase] " + e);
  process.exit(1);
}

const result = spawnSync("npx", ["vinext", "build"], {
  stdio: "inherit",
  shell: process.platform === "win32",
  env: { ...env, STATIC_EXPORT: "1" },
});
process.exit(result.status ?? 1);
