// Đổi tên / loại của thiết bị đã đăng ký trong Firestore.
// Lý do cần: backend giữ nguyên cấu hình của lần đăng ký ĐẦU TIÊN; MASTER đăng ký lại với tên mới
// sẽ nhận 409 (xung đột) và vẫn dùng cấu hình cũ. Chạy script này 1 lần để đồng bộ tên với MASTER.
//
// Cách dùng (trong thư mục backend):
//   node --env-file=.env scripts/rename-device.js <deviceId> "<tên mới>" <loại>
// Ví dụ:
//   node --env-file=.env scripts/rename-device.js cabinet-2-mcb-01 "Cụm làm lạnh (bơm + quạt tản)" cooling
//   node --env-file=.env scripts/rename-device.js cabinet-2-mcb-02 "Quạt hút M5 + cửa gió" fan
// Loại hợp lệ: light, fan, pump, cooling, motor, power, other. Ngưỡng và công suất định mức giữ nguyên.
import { initializeApp, applicationDefault } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { deviceDefinition } from "../src/registry.js";

const [id, name, type] = process.argv.slice(2);
if (!id || !name || !type) {
  console.error('Cách dùng: node --env-file=.env scripts/rename-device.js <deviceId> "<tên>" <loại>');
  process.exit(1);
}
initializeApp({
  credential: applicationDefault(),
  projectId: process.env.FIREBASE_PROJECT_ID,
});
const ref = getFirestore().collection("devices").doc(id);
const doc = await ref.get();
if (!doc.exists) {
  console.error(`Chưa có thiết bị ${id} trong Firestore (MASTER sẽ tự đăng ký khi nhận mẫu đầu tiên).`);
  process.exit(1);
}
const next = deviceDefinition.parse({ ...doc.data(), id, name, type });
await ref.set(next);
console.log(`Đã cập nhật ${id}: "${doc.data().name}" (${doc.data().type}) -> "${name}" (${type})`);
process.exit(0);
