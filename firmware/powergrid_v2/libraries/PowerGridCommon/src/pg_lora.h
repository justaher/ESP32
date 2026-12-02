// pg_lora.h – LoRa EBYTE E32-433T20D ở chế độ truyền trong suốt (M0 = M1 = GND), giao tiếp UART 9600 8N1.
//
// E32 trong suốt chỉ là "ống byte": không báo đầu/cuối gói. Bản cũ đọc đúng sizeof(LoraFrame) byte nên chỉ cần
// mất 1 byte là lệch khung mãi. Ở đây mỗi khung có 2 byte đồng bộ + 1 byte độ dài:
//     0xC5 0x3A | len | khung pg_protocol (len byte, có HMAC)
// Bộ tách khung tự đồng bộ lại sau byte rác / gói cụt (UART im lặng > 50 ms giữa khung). Khung luôn <= 58 byte
// (kích thước gói con của E32) nên được phát trong MỘT gói vô tuyến. Không cần thư viện LoRa_E32.
#pragma once
#include <Arduino.h>
#include "pg_protocol.h"

namespace pg {

class LoraLink {
 public:
  static const uint8_t SYNC1 = 0xC5, SYNC2 = 0x3A;
  static const size_t WIRE_MAX = MAX_FRAME + 3;   // 59 B: vẫn trong bộ đệm phát 512 B của E32

  void begin(HardwareSerial &s, int rxPin, int txPin, int auxPin = -1, uint32_t baud = 9600) {
    ser_ = &s;
    aux_ = auxPin;
    s.setRxBufferSize(512);
    s.begin(baud, SERIAL_8N1, rxPin, txPin);
    if (aux_ >= 0) pinMode(aux_, INPUT);
    st_ = S_SYNC1;
  }

  // Ghi một khung ra E32 (một lần write để các byte đi liền nhau -> một gói vô tuyến).
  bool send(const uint8_t *frame, size_t len) {
    if (!ser_ || len == 0 || len > MAX_FRAME) return false;
    waitAux(300);
    uint8_t w[WIRE_MAX];
    w[0] = SYNC1; w[1] = SYNC2; w[2] = (uint8_t)len;
    memcpy(w + 3, frame, len);
    size_t n = ser_->write(w, len + 3);
    txFrames_++;
    lastTxMs_ = millis();
    return n == len + 3;
  }

  // Lấy một khung hoàn chỉnh (chưa xác thực) nếu có. out phải >= MAX_FRAME byte.
  bool receive(uint8_t *out, size_t &len) {
    if (!ser_) return false;
    uint32_t now = millis();
    // Gói cụt: đang giữa khung mà UART im lặng > 50 ms -> đồng bộ lại. Chỉ xét khi bộ đệm UART trống,
    // để loop() bị chặn lâu (đọc PZEM) không làm hỏng khung đang nằm sẵn trong bộ đệm.
    if (st_ != S_SYNC1 && !ser_->available() && now - lastByteMs_ > 50) { st_ = S_SYNC1; cut_++; }
    while (ser_->available()) {
      uint8_t b = (uint8_t)ser_->read();
      lastByteMs_ = now;
      switch (st_) {
        case S_SYNC1: if (b == SYNC1) st_ = S_SYNC2; else junk_++; break;
        case S_SYNC2: st_ = (b == SYNC2) ? S_LEN : (b == SYNC1 ? S_SYNC2 : S_SYNC1); break;
        case S_LEN:
          if (b >= sizeof(Header) + TAG_LEN && b <= MAX_FRAME) { want_ = b; got_ = 0; st_ = S_BODY; }
          else { st_ = S_SYNC1; junk_++; }
          break;
        case S_BODY:
          buf_[got_++] = b;
          if (got_ == want_) {
            st_ = S_SYNC1;
            memcpy(out, buf_, want_);
            len = want_;
            rxFrames_++;
            return true;
          }
          break;
      }
    }
    return false;
  }

  // Nếu có nối AUX: chờ module rảnh (AUX = HIGH) trước khi ghi, tối đa ms.
  void waitAux(uint32_t ms) {
    if (aux_ < 0) return;
    uint32_t t = millis();
    while (digitalRead(aux_) == LOW && millis() - t < ms) delay(1);
  }

  uint32_t rxFrames() const { return rxFrames_; }
  uint32_t txFrames() const { return txFrames_; }
  uint32_t junkBytes() const { return junk_; }
  uint32_t cutFrames() const { return cut_; }
  uint32_t msSinceTx() const { return millis() - lastTxMs_; }

 private:
  enum { S_SYNC1, S_SYNC2, S_LEN, S_BODY } st_ = S_SYNC1;
  HardwareSerial *ser_ = nullptr;
  int aux_ = -1;
  uint8_t buf_[MAX_FRAME];
  size_t want_ = 0, got_ = 0;
  uint32_t lastByteMs_ = 0, lastTxMs_ = 0;
  uint32_t rxFrames_ = 0, txFrames_ = 0, junk_ = 0, cut_ = 0;
};

}  // namespace pg
