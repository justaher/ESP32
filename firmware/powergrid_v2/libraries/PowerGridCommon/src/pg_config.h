// =====================================================================================================
//  pg_config.h – CẤU HÌNH CHUNG cho cả 4 ESP32 (KHÔNG chứa bí mật).
//  Bí mật (mật khẩu WiFi, khoá HMAC, khoá thiết bị backend, MAC) nằm ở pg_secrets.h (không commit).
//
//  Đánh số tủ theo đồ án:
//    Tủ 1 = TỦ TỔNG MSB  (Ban_ve/Tu_tong)  – node 1, ESP-NOW (tuỳ chọn LoRa), chỉ giám sát Q0
//    Tủ 2 = TỦ ĐÈN–QUẠT  (Ban_ve/Tu_1)     – node 2, ESP-NOW, 2 đèn + 2 quạt qua relay A2
//    Tủ 3 = TỦ RTU       (Ban_ve/Tu_2)     – node 3, LoRa E32, Q0 + KA1/KA2 -> K1/K2, cửa gió Y1
//  Sửa file này -> nạp lại TẤT CẢ các con có dùng giá trị đó (mục nào dùng cho con nào ghi ở từng dòng).
// =====================================================================================================
#pragma once

#define PG_FW_MAJOR 2
#define PG_FW_MINOR 0

// -----------------------------------------------------------------------------------------------------
// 1. WIFI / ESP-NOW (master + slave tủ tổng + slave tủ đèn–quạt)
// -----------------------------------------------------------------------------------------------------
// ESP-NOW chạy trên ĐÚNG kênh WiFi mà master đang nối router. Để tín hiệu ổn định:
//   - Vào trang quản trị router, ĐẶT CỐ ĐỊNH kênh 2,4 GHz (không để Auto) = PG_WIFI_CHANNEL, độ rộng 20 MHz.
//   - Slave thử kênh này (và kênh đã nhớ trong NVS) TRƯỚC, không thấy master mới quét 1..13.
//   - Master in cảnh báo nếu router đang ở kênh khác PG_WIFI_CHANNEL (slave vẫn tự dò được).
#define PG_WIFI_CHANNEL 6

// Công suất phát WiFi/ESP-NOW (đơn vị 0,25 dBm; 78 = 19,5 dBm = mức cao nhất của ESP32).
#define PG_WIFI_TX_POWER_QDBM 78

// -----------------------------------------------------------------------------------------------------
// 2. LORA E32-433T20D (master + slave tủ RTU; + tủ tổng nếu chọn PG_TU_TONG_LINK = PG_LINK_LORA)
// -----------------------------------------------------------------------------------------------------
// Trên mọi mạch, E32 M0 = M1 = GND (chế độ thường, truyền trong suốt), AUX không nối -> firmware KHÔNG cài được
// thông số E32. Cài MỘT LẦN cho từng module bằng sketch tools/e32_config (hoặc phần mềm RF Setting của EBYTE):
//   ADDH:ADDL = 0x0009, CHAN = 0x18 (410 + 24 = 434 MHz, trong dải SRD 433,05–434,79 MHz),
//   UART 9600 8N1, tốc độ vô tuyến 2,4 kbps, FEC bật, truyền trong suốt (fixed mode tắt), IO push-pull.
#define PG_LORA_ADDRESS   0x0009
#define PG_LORA_CHANNEL   0x18
#define PG_LORA_UART_BAUD 9600
// Công suất phát E32-433T20D: 0 = 20 dBm, 1 = 17 dBm, 2 = 14 dBm, 3 = 10 dBm (chỉ dùng trong tools/e32_config).
// Mức tối đa cho ổn định; nếu phải tuân thủ giới hạn công suất SRD thì giảm (xem thuyết minh câu 29).
#define PG_LORA_POWER_CODE 0

// Chân E32 trên MASTER (bản vẽ HTH_PHONG_DIEU_KHIEN_MASTER): TXD -> GPIO16 (RX2), GPIO17 (TX2) -> RXD.
#define PG_MASTER_LORA_RX_PIN 16
#define PG_MASTER_LORA_TX_PIN 17
#define PG_MASTER_LORA_AUX_PIN -1   // bản vẽ ghi "option: LORA_AUX_PIN = 4"; -1 = không nối

// -----------------------------------------------------------------------------------------------------
// 3. ĐỊNH DANH NODE (số node trong gói tin vô tuyến) và THIẾT BỊ TRÊN WEB (deviceId trong backend)
// -----------------------------------------------------------------------------------------------------
#define PG_NODE_TU_TONG  1
#define PG_NODE_DEN_QUAT 2
#define PG_NODE_RTU      3

// deviceId phải có trong DEVICE_KEYS_JSON / EXTRA_DEVICE_KEYS_JSON của backend (giữ nguyên ID cũ
// để web và lịch sử điện năng không đổi).
#define PG_DEVID_TU_TONG  "main-cabinet"
#define PG_DEVID_DEN_QUAT "esp32-node-01"
#define PG_DEVID_RTU      "cabinet-2-mcb-01"

// Đường truyền của slave tủ tổng: theo yêu cầu dùng ESP-NOW. Bản vẽ MSB-KN-01 có sẵn E32 trên GPIO16/17:
// nếu ESP-NOW từ tầng hầm yếu, đổi thành PG_LINK_LORA và nạp lại RIÊNG slave tủ tổng (master tự nhận cả hai).
#define PG_LINK_ESPNOW 1
#define PG_LINK_LORA   2
#ifndef PG_TU_TONG_LINK
  #define PG_TU_TONG_LINK PG_LINK_ESPNOW
#endif

// -----------------------------------------------------------------------------------------------------
// 4. CHU KỲ ĐO / GỬI, HÀNG ĐỢI, FAIL-SAFE
// -----------------------------------------------------------------------------------------------------
#define PG_SAMPLE_PERIOD_MS      5000UL   // mỗi slave đọc PZEM 5 s/lần (+ lệch ngẫu nhiên tránh đụng độ)
#define PG_SAMPLE_JITTER_MS      400UL
#define PG_SLAVE_BUFFER          8        // mẫu chờ ACK giữ tại slave khi mất liên lạc master (≈ 40 s)
#define PG_UPLOAD_QUEUE_LEN      16       // hàng đợi mẫu chờ đẩy lên server tại master (đầy -> bỏ mẫu cũ nhất)
#define PG_LINK_FAILSAFE_MS      120000UL // tủ RTU: mất liên lạc master 120 s -> nhả KA1/KA2, đóng cửa gió
#define PG_DEN_QUAT_OFF_ON_LOSS  0        // tủ đèn–quạt: 0 = mất liên lạc vẫn GIỮ trạng thái đèn/quạt (an toàn
                                          // cho chiếu sáng); 1 = tắt hết sau PG_LINK_FAILSAFE_MS
#define PG_CMD_POLL_MS           1000UL   // master hỏi lệnh điều khiển của web mỗi 1 s
#define PG_WDT_SLAVE_S           10       // watchdog phần mềm (task WDT) của slave
#define PG_WDT_MASTER_S          30       // watchdog của master (request HTTP chặn tối đa vài giây)

// -----------------------------------------------------------------------------------------------------
// 5. THÔNG TIN THIẾT BỊ KHAI BÁO LÊN BACKEND (chỉ master dùng; thiết bị đã có trên Firestore giữ cấu hình cũ)
// -----------------------------------------------------------------------------------------------------
#define PG_NAME_TU_TONG  "Tủ tổng MSB – cầu dao tổng Q0"
#define PG_NAME_DEN_QUAT "Tủ đèn – quạt: Q1 tổng, 2 đèn + 2 quạt"
#define PG_NAME_RTU      "Tủ RTU – Q0 tổng, K1 làm lạnh, K2 quạt hút M5"
#define PG_CABINET_TU_TONG  "cabinet-main"
#define PG_CABINET_DEN_QUAT "cabinet-1"
#define PG_CABINET_RTU      "cabinet-2"
// Ngưỡng theo bảng tính Tinh_toan (1,25 × dòng/công suất dự kiến)
#define PG_RATED_W_TU_TONG  830
#define PG_MAX_I_TU_TONG    5.4
#define PG_RATED_W_DEN_QUAT 180
#define PG_MAX_I_DEN_QUAT   0.95
#define PG_RATED_W_RTU      650
#define PG_MAX_I_RTU        4.5
#define PG_MIN_V 200
#define PG_MAX_V 240

// Server mặc định khi master chưa tự tìm được (backend phát beacon UDP 4210). Dạng http://ip:port
#define PG_DEFAULT_SERVER "http://192.168.0.164:4000"
