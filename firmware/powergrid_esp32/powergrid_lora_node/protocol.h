// Giao thức dùng chung giữa MASTER và node LoRa.
#pragma once
#include <Arduino.h>
#include <esp_now.h>
#if __has_include(<esp_arduino_version.h>)
  #include <esp_arduino_version.h>
#endif

constexpr uint8_t PROTO_VERSION = 1;
constexpr uint8_t NUM_RELAYS = 4;

enum MsgType : uint8_t {
  MSG_HELLO = 1,
  MSG_TELEMETRY,
  MSG_TELEMETRY_ACK,
  MSG_RELAY_CMD,
  MSG_RELAY_STATE,
  MSG_BRIDGE_UP,
  MSG_BRIDGE_DOWN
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
  MsgHeader h;
  uint32_t bootId;
  float voltage, current, powerW, energyKwh, frequency, powerFactor;
  uint8_t relayMask;
};

struct __attribute__((packed)) MsgAck {
  MsgHeader h;
  uint32_t bootId;
};

struct __attribute__((packed)) MsgRelayCmd {
  MsgHeader h;
  uint8_t channel;
  uint8_t state;
};

struct __attribute__((packed)) MsgRelayState {
  MsgHeader h;
  uint8_t relayMask;
};

constexpr size_t BRIDGE_MAX_PAYLOAD = 80;
struct __attribute__((packed)) MsgBridge {
  MsgHeader h;
  uint8_t mac[6];
  uint8_t len;
  uint8_t payload[BRIDGE_MAX_PAYLOAD];
};
constexpr size_t BRIDGE_HEADER_SIZE = offsetof(MsgBridge, payload);
static_assert(sizeof(MsgTelemetry) <= BRIDGE_MAX_PAYLOAD, "MsgTelemetry too long");

constexpr size_t LORA_MAX_PAYLOAD = 40;
struct __attribute__((packed)) LoraFrame {
  uint8_t nodeId;
  uint8_t len;
  uint8_t payload[LORA_MAX_PAYLOAD];
};
static_assert(sizeof(MsgHello) <= LORA_MAX_PAYLOAD, "MsgHello too large");
static_assert(sizeof(MsgTelemetry) <= LORA_MAX_PAYLOAD, "MsgTelemetry too large");
static_assert(sizeof(MsgAck) <= LORA_MAX_PAYLOAD, "MsgAck too large");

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

#if defined(ESP_ARDUINO_VERSION_MAJOR) && ESP_ARDUINO_VERSION_MAJOR >= 3
  #define ESPNOW_SRC_MAC(x) (((const esp_now_recv_info_t *)(x))->src_addr)
#else
  #define ESPNOW_SRC_MAC(x) ((const uint8_t *)(x))
#endif
