// pg_pzem.h – đọc PZEM-004T v3 (thư viện PZEM004Tv30 của mandulaj) thành pg::Sample.
//  - Đọc điện áp trước: PZEM không trả lời (mất nguồn đo / đứt dây TTL) thì dừng ngay, không chờ 6 lần timeout.
//  - Thiếu bất kỳ đại lượng nào -> bỏ cả mẫu, KHÔNG gửi số 0 giả (kWh = 0 làm server tưởng bộ đếm bị đặt lại).
//  - Giá trị ngoài dải đo của PZEM -> bỏ mẫu (nhiễu đường TTL).
#pragma once
#include <Arduino.h>
#include <PZEM004Tv30.h>
#include "pg_uplink.h"

namespace pg {

class PzemReader {
 public:
  explicit PzemReader(PZEM004Tv30 &p) : p_(p) {}

  // true = đọc được, out đã điền (trừ seq/status). Gọi tối đa 1 lần / vài giây.
  bool read(Sample &out) {
    float v = p_.voltage();
    if (isnan(v)) return fail();
    float i = p_.current(), w = p_.power(), e = p_.energy(), f = p_.frequency(), pf = p_.pf();
    if (isnan(i) || isnan(w) || isnan(e) || isnan(f) || isnan(pf)) return fail();
    if (v < 0 || v > 300 || i < 0 || i > 110 || w < 0 || w > 26000 || e < 0 || e > 10000 || f < 0 || f > 70 ||
        pf < 0 || pf > 1.001f)
      return fail();
    out.takenMs = millis();
    out.v10 = (uint16_t)lroundf(v * 10);
    out.mA = (uint32_t)lroundf(i * 1000);
    out.dW = (uint32_t)lroundf(w * 10);
    out.wh = (uint32_t)llround((double)e * 1000.0);
    out.f10 = (uint16_t)lroundf(f * 10);
    out.pf100 = (uint8_t)lroundf(pf * 100);
    fails_ = 0;
    ok_++;
    last_ = out;
    return true;
  }

  // PZEM không trả lời >= 3 chu kỳ liên tiếp (bit nội bộ ST_PZEM_FAULT để master ghi log)
  bool faulty() const { return fails_ >= 3; }
  uint32_t okCount() const { return ok_; }
  uint32_t failCount() const { return totalFails_; }
  const Sample &last() const { return last_; }

 private:
  bool fail() {
    fails_++;
    totalFails_++;
    return false;
  }
  PZEM004Tv30 &p_;
  uint8_t fails_ = 0;
  uint32_t ok_ = 0, totalFails_ = 0;
  Sample last_ = {};
};

inline void printSample(const char *tag, const Sample &s) {
  Serial.printf("[%s] %.1f V  %.3f A  %.1f W  %.3f kWh  %.1f Hz  PF %.2f\n", tag, s.v10 / 10.0, s.mA / 1000.0,
                s.dW / 10.0, s.wh / 1000.0, s.f10 / 10.0, s.pf100 / 100.0);
}

}  // namespace pg
