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
  MSG_RELAY_STATE       // slave -> master: trạng thái relay vừa thay đổi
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

inline void initHeader(MsgHeader &h, MsgType type, uint32_t seq) {
  h.version = PROTO_VERSION;
  h.type = type;
  h.seq = seq;
}

// Chữ ký callback ESP-NOW khác nhau giữa các phiên bản ESP32 Arduino core.
// Một số phiên bản cũ không có thư viện esp_arduino_version.h, nên cần kiểm tra
// định nghĩa trước khi dùng các macro versioning của ESP32.
#if defined(ESP_ARDUINO_VERSION) && ESP_ARDUINO_VERSION >= ESP_ARDUINO_VERSION_VAL(3, 3, 0)
  #define ESPNOW_SENT_ARGS const wifi_tx_info_t *txInfo, esp_now_send_status_t status
#elif defined(ESP_ARDUINO_VERSION) && ESP_ARDUINO_VERSION >= ESP_ARDUINO_VERSION_VAL(3, 0, 0)
  #define ESPNOW_SENT_ARGS const uint8_t *txInfo, esp_now_send_status_t status
#else
  #define ESPNOW_SENT_ARGS const uint8_t *txInfo, esp_now_send_status_t status
#endif

#if defined(ESP_ARDUINO_VERSION) && ESP_ARDUINO_VERSION >= ESP_ARDUINO_VERSION_VAL(3, 0, 0)
  #define ESPNOW_RECV_ARGS const esp_now_recv_info_t *src, const uint8_t *data, int len
  #define ESPNOW_SRC(x) ((x)->src_addr)
#else
  #define ESPNOW_RECV_ARGS const uint8_t *src, const uint8_t *data, int len
  #define ESPNOW_SRC(x) (x)
#endif
