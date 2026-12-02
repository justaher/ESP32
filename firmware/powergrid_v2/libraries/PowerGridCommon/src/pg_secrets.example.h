// pg_secrets.example.h – MẪU file bí mật. Sao chép thành pg_secrets.h (cùng thư mục) rồi điền giá trị thật.
// pg_secrets.h đã có trong .gitignore: KHÔNG commit, KHÔNG gửi qua chat, KHÔNG chụp màn hình.
// Tạo khoá ngẫu nhiên:  python -c "import secrets;print(secrets.token_hex(16))"
#pragma once

// ---- WiFi mặc định của MASTER (master còn nhớ thêm tối đa 6 mạng qua trang cài đặt 192.168.4.1) ----
#define PG_WIFI_SSID      "ten-wifi"
#define PG_WIFI_PASSWORD  "mat-khau-wifi"
#define PG_SETUP_AP_PASS  "it-nhat-8-ky-tu"   // mật khẩu WiFi cài đặt "PowerGrid-Setup-XXXX" + mã đổi cài đặt từ LAN

// ---- Khoá HMAC của đường vô tuyến (ESP-NOW và LoRa), MỖI NODE MỘT KHOÁ, >= 16 ký tự ----
// Master giữ cả ba; slave nào chỉ dùng khoá của chính nó -> lộ flash một tủ không giả được tủ khác.
#define PG_LINK_KEY_TU_TONG  "doi-khoa-tu-tong-32-ky-tu-hex...."
#define PG_LINK_KEY_DEN_QUAT "doi-khoa-den-quat-32-ky-tu-hex..."
#define PG_LINK_KEY_RTU      "doi-khoa-rtu-32-ky-tu-hex........"

// ---- Khoá thiết bị của backend (X-Device-Key) – PHẢI trùng DEVICE_KEYS_JSON trong backend/.env ----
#define PG_DEVKEY_TU_TONG  "khoa-backend-main-cabinet"
#define PG_DEVKEY_DEN_QUAT "khoa-backend-esp32-node-01"
#define PG_DEVKEY_RTU      "khoa-backend-cabinet-2-mcb-01"

// ---- (Tuỳ chọn) chỉ nhận ESP-NOW từ đúng MAC này. Toàn 0 = không lọc MAC (vẫn bắt buộc HMAC). ----
// MAC in ra Serial khi slave khởi động ("MAC: ...").
#define PG_MAC_TU_TONG  {0x00, 0x00, 0x00, 0x00, 0x00, 0x00}
#define PG_MAC_DEN_QUAT {0x00, 0x00, 0x00, 0x00, 0x00, 0x00}
