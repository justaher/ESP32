// Giao thức ESP-NOW dùng chung cho MASTER và SLAVE (2 file protocol.h phải giống hệt nhau).
#pragma once
#include <Arduino.h>
#include <esp_now.h>
#if __has_include(<esp_arduino_version.h>)
  #include <esp_arduino_version.h>
#endif

constexpr uint8_t PROTO_VERSION = 1;
constexpr uint8_t NUM_RELAYS = 4;

enum MsgType : uint8_t {
  MSG_HELLO = 1,        // slave -> master: báo "tôi ở đây" (dùng để dò kênh WiFi)
  MSG_TELEMETRY,        // slave -> master: 1 mẫu đo PZEM
  MSG_TELEMETRY_ACK,    // master -> slave: đã nhận mẫu (seq + bootId)
  MSG_RELAY_CMD,        // master -> slave: điều khiển relay từ xa
  MSG_RELAY_STATE,      // slave -> master: trạng thái relay vừa thay đổi
  MSG_BRIDGE_UP,        // local -> master: gói của node hạ nguồn được bọc lại (kèm MAC gốc)
  MSG_BRIDGE_DOWN       // master -> local: gói gửi xuống node hạ nguồn (kèm MAC đích)
};

struct __attribute__((packed)) MsgHeader {
  uint8_t version;
  uint8_t type;
  uint32_t seq;
};

struct __attribute__((packed)) MsgHello {
  MsgHeader h;
  uint32_t bootId;
  uint8_t relayMask;
};

struct __attribute__((packed)) MsgTelemetry {
  MsgHeader h;          // h.seq = số thứ tự mẫu
  uint32_t bootId;
  float voltage, current, powerW, energyKwh, frequency, powerFactor;
  uint8_t relayMask;    // bit i = 1 -> relay i+1 đang BẬT
};

struct __attribute__((packed)) MsgAck {
  MsgHeader h;          // h.seq = seq của mẫu được ack
  uint32_t bootId;
};

struct __attribute__((packed)) MsgRelayCmd {
  MsgHeader h;
  uint8_t channel;      // 0..3
  uint8_t state;        // 1 = BẬT, 0 = TẮT
};

struct __attribute__((packed)) MsgRelayState {
  MsgHeader h;
  uint8_t relayMask;
};

// Gói "cầu nối": LOCAL bọc nguyên gói của node hạ nguồn để MASTER biết node gốc là ai (và ngược lại).
constexpr size_t BRIDGE_MAX_PAYLOAD = 80;
struct __attribute__((packed)) MsgBridge {
  MsgHeader h;                        // type = MSG_BRIDGE_UP / MSG_BRIDGE_DOWN
  uint8_t mac[6];                     // UP: MAC node gốc | DOWN: MAC node đích
  uint8_t len;                        // độ dài payload
  uint8_t payload[BRIDGE_MAX_PAYLOAD];
};
constexpr size_t BRIDGE_HEADER_SIZE = offsetof(MsgBridge, payload);
static_assert(sizeof(MsgTelemetry) <= BRIDGE_MAX_PAYLOAD, "MsgTelemetry quá lớn để bọc trong MsgBridge");

// ---------------------------------------------------------------------------
// LORA (module EBYTE E32-433T20D, UART trong suốt): dùng cho các MCB tủ 02 ở xa,
// nơi ESP-NOW không đủ tầm. E32 không có địa chỉ MAC nên mọi gói LoRa được bọc
// trong LoraFrame với 1 byte nodeId để MASTER biết gói đến từ MCB nào.
// Kích thước LoraFrame CỐ ĐỊNH (luôn gửi/nhận đủ sizeof(LoraFrame)) vì thư viện
// LoRa_E32 đọc theo số byte cố định, không có ký tự kết thúc gói.
// File này phải giống hệt nhau giữa MASTER và node LoRa (powergrid_lora_node.ino).
// ---------------------------------------------------------------------------
constexpr size_t LORA_MAX_PAYLOAD = 40;
struct __attribute__((packed)) LoraFrame {
  uint8_t nodeId;                  // ID của node LoRa (1..250), khớp NODE_LORA_ID / SLAVEx_LORA_ID
  uint8_t len;                     // số byte thực dùng trong payload (phần còn lại bỏ qua)
  uint8_t payload[LORA_MAX_PAYLOAD];
};
static_assert(sizeof(MsgHello) <= LORA_MAX_PAYLOAD, "MsgHello quá lớn để gửi qua LoRa");
static_assert(sizeof(MsgTelemetry) <= LORA_MAX_PAYLOAD, "MsgTelemetry quá lớn để gửi qua LoRa");
static_assert(sizeof(MsgAck) <= LORA_MAX_PAYLOAD, "MsgAck quá lớn để gửi qua LoRa");

// ---------------------------------------------------------------------------
// XÁC THỰC GÓI LORA: E32 truyền không mã hoá, ai phát đúng kênh cũng gửi được gói.
// Mỗi LoraFrame mang thêm 4 byte HMAC-SHA256 (khoá bí mật LORA_KEY dùng chung giữa
// MASTER và node) tính trên nodeId + len + payload[0..len). Gói sai mã bị bỏ.
// Mã đặt ngay sau phần payload thực dùng nên kích thước LoraFrame không đổi.
// ---------------------------------------------------------------------------
#include <mbedtls/md.h>
constexpr size_t LORA_TAG_LEN = 4;
static_assert(sizeof(MsgTelemetry) + LORA_TAG_LEN <= LORA_MAX_PAYLOAD, "Không đủ chỗ cho mã xác thực LoRa");

inline void loraTag(const char *key, const LoraFrame &f, uint8_t out[LORA_TAG_LEN]) {
  uint8_t full[32];
  mbedtls_md_hmac(mbedtls_md_info_from_type(MBEDTLS_MD_SHA256), (const uint8_t *)key, strlen(key),
                  (const uint8_t *)&f, 2 + f.len, full);
  memcpy(out, full, LORA_TAG_LEN);
}

// Ghi mã xác thực vào frame trước khi gửi.
inline bool loraSign(const char *key, LoraFrame &f) {
  if (f.len + LORA_TAG_LEN > LORA_MAX_PAYLOAD) return false;
  loraTag(key, f, f.payload + f.len);
  return true;
}

// Kiểm tra mã xác thực của frame vừa nhận (so sánh thời gian hằng).
inline bool loraVerify(const char *key, const LoraFrame &f) {
  if (f.len + LORA_TAG_LEN > LORA_MAX_PAYLOAD) return false;
  uint8_t t[LORA_TAG_LEN];
  loraTag(key, f, t);
  uint8_t diff = 0;
  for (size_t i = 0; i < LORA_TAG_LEN; i++) diff |= t[i] ^ f.payload[f.len + i];
  return diff == 0;
}

inline void initHeader(MsgHeader &h, MsgType type, uint32_t seq) {
  h.version = PROTO_VERSION;
  h.type = type;
  h.seq = seq;
}

// Callback ESP-NOW: chữ ký tham số đầu tiên khác nhau giữa các bản ESP32 core, nhưng luôn là con trỏ.
// Nên .ino khai báo callback với `const void *` rồi ép kiểu khi đăng ký -> biên dịch được trên mọi bản core.
// Macro dưới đây lấy MAC người gửi từ tham số đầu tiên của callback nhận.
#if defined(ESP_ARDUINO_VERSION_MAJOR) && ESP_ARDUINO_VERSION_MAJOR >= 3
  #define ESPNOW_SRC_MAC(x) (((const esp_now_recv_info_t *)(x))->src_addr)
#else
  #define ESPNOW_SRC_MAC(x) ((const uint8_t *)(x))
#endif
