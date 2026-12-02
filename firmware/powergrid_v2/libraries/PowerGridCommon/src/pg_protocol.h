// pg_protocol.h – khung tin dùng chung cho ESP-NOW và LoRa E32 (giống hệt nhau trên hai đường).
//
//  | Header 16 B | payload 0..32 B | tag HMAC-SHA256 8 B |
//  Header: magic, version, type, node (1 tủ tổng, 2 đèn–quạt, 3 RTU),
//          srcSession (số ngẫu nhiên mỗi lần khởi động của BÊN GỬI), dstSession (phiên của bên nhận),
//          seq (bộ đếm tăng dần của bên gửi, mỗi lần phát – kể cả phát lại – là một seq mới).
//
//  Chống giả mạo: tag = 8 byte đầu HMAC-SHA256(khoá riêng của node, header + payload).
//  Chống phát lại (replay): bên nhận chỉ chấp nhận gói có dstSession = phiên của mình, srcSession = phiên của
//  bên kia đã biết qua bắt tay HELLO / HELLO_ACK, và seq lớn hơn seq trước đó. Gói ghi lại từ phiên trước
//  (kể cả trước khi master/slave khởi động lại) đều bị bỏ.
//  Bắt tay: slave gửi HELLO (dstSession = phiên master đã biết hoặc 0) -> master trả HELLO_ACK có
//  dstSession = phiên slave. Master nhận gói đúng chữ ký nhưng sai phiên -> trả REHELLO để slave bắt tay lại.
#pragma once
#include <Arduino.h>
#include <mbedtls/md.h>

namespace pg {

constexpr uint8_t MAGIC     = 0xA7;
constexpr uint8_t PROTO_VER = 2;
constexpr size_t  TAG_LEN   = 8;
constexpr size_t  MAX_PAYLOAD = 32;

enum MsgType : uint8_t {
  T_HELLO = 1,      // slave -> master (broadcast khi dò kênh / LoRa)
  T_HELLO_ACK,      // master -> slave
  T_TELEMETRY,      // slave -> master: 1 mẫu PZEM
  T_TELEMETRY_ACK,  // master -> slave
  T_STATUS,         // slave -> master: trạng thái đổi (relay, contactor, cửa gió, Q0...) – báo NGAY
  T_STATUS_ACK,     // master -> slave
  T_CMD,            // master -> slave: lệnh đóng/cắt 1 kênh
  T_CMD_ACK,        // slave -> master: kết quả lệnh + trạng thái hiện tại
  T_REHELLO,        // master -> slave: phiên không khớp, hãy bắt tay lại
};

struct __attribute__((packed)) Header {
  uint8_t  magic, ver, type, node;
  uint32_t srcSession, dstSession, seq;
};
static_assert(sizeof(Header) == 16, "Header phải 16 byte");
constexpr size_t MAX_FRAME = sizeof(Header) + MAX_PAYLOAD + TAG_LEN;   // 56 B (< 58 B gói con của E32)

struct __attribute__((packed)) PHello {
  uint8_t  fwMajor, fwMinor;
  uint8_t  resetReason;   // esp_reset_reason() – master in ra để biết node vừa reset vì gì (sụt áp, WDT...)
  uint8_t  channel;       // kênh WiFi đang dùng (ESP-NOW) hoặc 0 (LoRa)
  uint8_t  link;          // PG_LINK_ESPNOW / PG_LINK_LORA
  uint8_t  numChannels;   // số kênh điều khiển được (0 = chỉ giám sát)
  uint16_t status;
};
struct __attribute__((packed)) PHelloAck {
  uint8_t  channel;       // kênh WiFi của master
  uint32_t unixTime;      // 0 nếu master chưa có giờ
};
struct __attribute__((packed)) PTelemetry {
  uint32_t sampleSeq;     // số thứ tự mẫu trong phiên của slave (khử trùng lặp, sampleId trên server)
  uint16_t ageDs;         // tuổi mẫu lúc phát (0,1 s): mẫu nằm chờ khi mất liên lạc vẫn đúng giờ đo
  uint16_t v10;           // điện áp ×10 (V)
  uint32_t mA;            // dòng (mA)
  uint32_t dW;            // công suất ×10 (W)
  uint32_t wh;            // điện năng tích luỹ (Wh) – bộ đếm của PZEM, không đặt lại
  uint16_t f10;           // tần số ×10 (Hz)
  uint8_t  pf100;         // hệ số công suất ×100
  uint16_t status;        // trạng thái lúc đo
};
struct __attribute__((packed)) PTelemetryAck { uint32_t sampleSeq; };
struct __attribute__((packed)) PStatus { uint16_t status; uint16_t statusSeq; };
struct __attribute__((packed)) PStatusAck { uint16_t statusSeq; };
struct __attribute__((packed)) PCmd { uint16_t cmdId; uint8_t channel; uint8_t state; };
struct __attribute__((packed)) PCmdAck { uint16_t cmdId; uint8_t result; uint16_t status; };

enum CmdResult : uint8_t {
  CMD_DONE = 0,        // đã thực hiện
  CMD_PENDING = 1,     // đã nhận, sẽ thực hiện khi đủ điều kiện (vd. quạt M5 chờ cửa gió mở)
  CMD_REJECTED = 2,    // không cho phép (tủ tổng, cửa gió lỗi...)
  CMD_BAD_CHANNEL = 3,
};

static_assert(sizeof(PHello) <= MAX_PAYLOAD && sizeof(PTelemetry) <= MAX_PAYLOAD &&
              sizeof(PCmdAck) <= MAX_PAYLOAD, "payload quá lớn");

// Bit trạng thái nội bộ (không gửi lên web, web chỉ nhận bit 0..7)
constexpr uint16_t ST_PZEM_FAULT = 0x8000;   // PZEM không trả lời nhiều chu kỳ liên tiếp

inline const char *typeName(uint8_t t) {
  static const char *n[] = {"?", "HELLO", "HELLO_ACK", "TELEMETRY", "TELE_ACK", "STATUS", "STATUS_ACK",
                            "CMD", "CMD_ACK", "REHELLO"};
  return t < sizeof(n) / sizeof(n[0]) ? n[t] : "?";
}

inline void hmac8(const char *key, const uint8_t *data, size_t len, uint8_t out[TAG_LEN]) {
  uint8_t full[32];
  mbedtls_md_hmac(mbedtls_md_info_from_type(MBEDTLS_MD_SHA256), (const uint8_t *)key, strlen(key), data, len,
                  full);
  memcpy(out, full, TAG_LEN);
}

// Ghép khung tin vào buf (>= MAX_FRAME byte). Trả về độ dài, 0 nếu payload quá lớn.
inline size_t encode(uint8_t *buf, const char *key, uint8_t type, uint8_t node, uint32_t src, uint32_t dst,
                     uint32_t seq, const void *payload, size_t plen) {
  if (plen > MAX_PAYLOAD) return 0;
  Header h{MAGIC, PROTO_VER, type, node, src, dst, seq};
  memcpy(buf, &h, sizeof(h));
  if (plen) memcpy(buf + sizeof(h), payload, plen);
  hmac8(key, buf, sizeof(h) + plen, buf + sizeof(h) + plen);
  return sizeof(h) + plen + TAG_LEN;
}

// Đọc header (chưa xác thực) để biết node -> chọn khoá.
inline bool peekHeader(const uint8_t *buf, size_t len, Header &h) {
  if (len < sizeof(Header) + TAG_LEN || len > MAX_FRAME) return false;
  memcpy(&h, buf, sizeof(h));
  return h.magic == MAGIC && h.ver == PROTO_VER;
}

// Kiểm tra chữ ký (so sánh thời gian hằng). plen = độ dài payload.
inline bool verify(const char *key, const uint8_t *buf, size_t len, Header &h, const uint8_t *&payload,
                   size_t &plen) {
  if (!peekHeader(buf, len, h)) return false;
  plen = len - sizeof(Header) - TAG_LEN;
  uint8_t t[TAG_LEN];
  hmac8(key, buf, len - TAG_LEN, t);
  uint8_t diff = 0;
  for (size_t i = 0; i < TAG_LEN; i++) diff |= t[i] ^ buf[len - TAG_LEN + i];
  payload = buf + sizeof(Header);
  return diff == 0;
}

// Đọc payload có kích thước tối thiểu sizeof(T) (gói ngắn hơn -> false).
template <typename T> inline bool readPayload(const uint8_t *p, size_t plen, T &out) {
  if (plen < sizeof(T)) return false;
  memcpy(&out, p, sizeof(T));
  return true;
}

// Phiên ngẫu nhiên khác 0
inline uint32_t newSession() {
  uint32_t s;
  do { s = esp_random(); } while (s == 0);
  return s;
}

}  // namespace pg
