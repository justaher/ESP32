// pg_uplink.h – phía SLAVE: giữ liên lạc với master qua ESP-NOW hoặc LoRa (cùng một máy trạng thái).
//
//  - Chưa liên kết: phát HELLO. ESP-NOW thử kênh đang dùng -> kênh đã nhớ (NVS) -> PG_WIFI_CHANNEL -> 1..13,
//    mỗi kênh chờ HELLO_ACK 50 ms; hết vòng nghỉ 2 s. LoRa: HELLO mỗi 4–6 s.
//  - Đã liên kết: ưu tiên báo TRẠNG THÁI vừa đổi (STATUS), sau đó gửi các mẫu đo đang chờ (cũ trước).
//    Mỗi gói chờ ACK; không có ACK thì phát lại (seq mới, mẫu giữ nguyên sampleSeq -> master khử trùng lặp).
//    Hết số lần phát -> tính 1 lần lỗi; lỗi liên tiếp -> bắt tay / dò kênh lại.
//  - Mẫu đo giữ trong bộ đệm vòng PG_SLAVE_BUFFER mẫu khi mất liên lạc; đầy thì bỏ mẫu cũ nhất.
//  - Lệnh CMD từ master gọi hàm của sketch, trả CMD_ACK kèm kết quả và trạng thái thật.
//  - Mọi gói đều kiểm HMAC + phiên + seq (pg_protocol.h): gói giả / phát lại bị bỏ.
#pragma once
#include <Arduino.h>
#include <Preferences.h>
#include "pg_config.h"
#include "pg_protocol.h"
#include "pg_util.h"
#include "pg_espnow.h"
#include "pg_lora.h"

namespace pg {

struct Sample {
  uint32_t seq;        // gán bởi Uplink::push()
  uint32_t takenMs;    // millis() lúc đo
  uint16_t v10;
  uint32_t mA, dW, wh;
  uint16_t f10;
  uint8_t pf100;
  uint16_t status;
};

// ------------------------------------------------------------------ đường truyền
class Transport {
 public:
  virtual ~Transport() {}
  virtual uint8_t linkType() const = 0;
  virtual bool sendToMaster(const uint8_t *b, size_t n) = 0;
  virtual bool sendHello(const uint8_t *b, size_t n) = 0;
  virtual bool recv(uint8_t *b, size_t &n) = 0;
  virtual void huntReset() = 0;
  virtual bool huntNext() = 0;          // chuẩn bị lần HELLO kế tiếp; false = hết một vòng dò
  virtual void adoptMaster() {}         // gói vừa nhận đúng là của master: nhớ MAC/kênh
  virtual bool txFailedFast() { return false; }
  virtual uint8_t channel() { return 0; }
  virtual void printStats() {}
};

class EspNowSlaveTransport : public Transport {
 public:
  bool begin() {
    Preferences p;
    p.begin("pgnow", true);
    saved_ = p.getUChar("ch", 0);
    p.end();
    uint8_t ch = (saved_ >= 1 && saved_ <= 13) ? saved_ : PG_WIFI_CHANNEL;
    return link_.begin(true, ch);
  }
  uint8_t linkType() const override { return PG_LINK_ESPNOW; }
  bool sendToMaster(const uint8_t *b, size_t n) override { return haveMaster_ && link_.send(master_, b, n); }
  bool sendHello(const uint8_t *b, size_t n) override { return link_.broadcast(b, n); }
  bool recv(uint8_t *b, size_t &n) override {
    EspNowRx r;
    if (!link_.receive(r)) return false;
    memcpy(b, r.data, r.len);
    n = r.len;
    memcpy(lastSrc_, r.mac, 6);
    lastRssi_ = r.rssi;
    return true;
  }
  void huntReset() override {
    count_ = idx_ = 0;
    add(EspNowLink::channel());
    add(saved_);
    add(PG_WIFI_CHANNEL);
    for (uint8_t c = 1; c <= 13; c++) add(c);
  }
  bool huntNext() override {
    if (idx_ >= count_) return false;
    uint8_t c = order_[idx_++];
    if (c != EspNowLink::channel()) link_.setChannel(c);
    return true;
  }
  void adoptMaster() override {
    memcpy(master_, lastSrc_, 6);
    haveMaster_ = true;
    link_.ensurePeer(master_);
    masterRssi_ = lastRssi_;
    uint8_t ch = EspNowLink::channel();
    if (ch != saved_) {           // ghi NVS chỉ khi đổi kênh (tránh mòn flash)
      Preferences p;
      p.begin("pgnow", false);
      p.putUChar("ch", ch);
      p.end();
      saved_ = ch;
    }
  }
  bool txFailedFast() override { return link_.txDone() && link_.lastTxFailed(); }
  uint8_t channel() override { return EspNowLink::channel(); }
  void printStats() override {
    Serial.printf("  ESP-NOW kenh %u | ACK MAC ok %lu, loi %lu | RSSI master %d dBm (0 = core cu khong bao)\n",
                  channel(), (unsigned long)link_.txOk(), (unsigned long)link_.txFail(), masterRssi_);
  }

 private:
  void add(uint8_t c) {
    if (c < 1 || c > 13) return;
    for (uint8_t i = 0; i < count_; i++) if (order_[i] == c) return;
    order_[count_++] = c;
  }
  EspNowLink link_;
  uint8_t master_[6] = {0}, lastSrc_[6] = {0};
  bool haveMaster_ = false;
  int8_t lastRssi_ = 0, masterRssi_ = 0;
  uint8_t saved_ = 0, order_[16] = {0}, count_ = 0, idx_ = 0;
};

class LoraSlaveTransport : public Transport {
 public:
  void begin(HardwareSerial &s, int rx, int tx, int aux = -1) { lora_.begin(s, rx, tx, aux, PG_LORA_UART_BAUD); }
  uint8_t linkType() const override { return PG_LINK_LORA; }
  bool sendToMaster(const uint8_t *b, size_t n) override { return lora_.send(b, n); }
  bool sendHello(const uint8_t *b, size_t n) override { return lora_.send(b, n); }
  bool recv(uint8_t *b, size_t &n) override { return lora_.receive(b, n); }
  void huntReset() override { sent_ = false; }
  bool huntNext() override { if (sent_) return false; sent_ = true; return true; }
  void printStats() override {
    Serial.printf("  LoRa: phat %lu, thu %lu khung | byte rac %lu, khung cut %lu\n", (unsigned long)lora_.txFrames(),
                  (unsigned long)lora_.rxFrames(), (unsigned long)lora_.junkBytes(), (unsigned long)lora_.cutFrames());
  }

 private:
  LoraLink lora_;
  bool sent_ = false;
};

// ------------------------------------------------------------------ thời gian theo đường truyền
struct UplinkTiming {
  uint16_t ackTimeoutMs, ackJitterMs;
  uint8_t maxAttempts;     // số lần phát một gói trước khi tính là 1 lần lỗi
  uint8_t failsToUnlink;   // lỗi liên tiếp -> bắt tay lại
  uint16_t helloWaitMs;    // chờ HELLO_ACK
  uint32_t helloPauseMs;   // nghỉ sau một vòng dò không thấy master
  uint16_t gapMs;          // giãn cách 2 gói liên tiếp
  uint16_t statusGapMs;    // tối thiểu giữa 2 lần báo trạng thái
};
// ESP-NOW: ACK MAC phần cứng đã tự phát lại; ACK ứng dụng thường về trong < 20 ms.
static const UplinkTiming TIMING_ESPNOW = {250, 60, 6, 2, 50, 2000, 15, 150};
// LoRa 2,4 kbps: khung 59 B mất ≈ 0,25 s trên không + E32 chờ/ghép gói -> khứ hồi ≈ 0,7–1 s.
static const UplinkTiming TIMING_LORA = {1700, 700, 4, 2, 2000, 4000, 400, 800};

// ------------------------------------------------------------------ máy trạng thái liên lạc
class Uplink {
 public:
  typedef uint8_t (*CmdFn)(uint8_t channel, bool on);
  typedef uint16_t (*StatusFn)();

  void begin(Transport *t, uint8_t node, const char *key, uint8_t numChannels, CmdFn cmd, StatusFn st,
             const UplinkTiming &tm) {
    t_ = t; node_ = node; key_ = key; numCh_ = numChannels; cmdFn_ = cmd; statusFn_ = st; tm_ = tm;
    session_ = newSession();
    t_->huntReset();
    nextHelloAt_ = millis() + random(50, t_->linkType() == PG_LINK_LORA ? 1500 : 300);  // lệch pha khi cả tòa có điện lại
    reportedStatus_ = 0xFFFF ^ statusFn_();   // khác -> báo trạng thái ngay sau khi liên kết
  }

  void push(const Sample &in) {
    if (count_ == PG_SLAVE_BUFFER) {          // đầy: bỏ mẫu cũ nhất
      if (out_ == O_SAMPLE) out_ = O_NONE;
      head_ = (head_ + 1) % PG_SLAVE_BUFFER;
      count_--;
      dropped_++;
    }
    Sample s = in;
    s.seq = ++sampleSeq_;
    buf_[(head_ + count_) % PG_SLAVE_BUFFER] = s;
    count_++;
  }

  void loop() {
    const uint32_t now = millis();
    uint8_t b[MAX_FRAME];
    size_t n = 0;
    for (int k = 0; k < 8 && t_->recv(b, n); k++) handleFrame(b, n, now);

    if (out_ != O_NONE) {
      if (phase_ == P_SENT) {
        const bool fast = out_ != O_HELLO && t_->txFailedFast();
        if (fast || due(now, deadline_)) {
          if (out_ == O_HELLO) { out_ = O_NONE; nextHelloAt_ = now; }          // sang kênh kế tiếp
          else if (++attempts_ >= tm_.maxAttempts) giveUp(now);
          else {
            phase_ = P_BACKOFF;
            deadline_ = now + (fast ? random(5, 30) : random(0, tm_.ackJitterMs + 1));
            retries_++;
          }
        }
      } else if (due(now, deadline_)) {
        transmit(now);
      }
      return;
    }

    if (!linked_) {
      if (!due(now, nextHelloAt_)) return;
      if (!t_->huntNext()) {
        t_->huntReset();
        nextHelloAt_ = now + tm_.helloPauseMs + random(0, tm_.helloPauseMs / 2);
        sweeps_++;
        return;
      }
      sendHello(now);
      return;
    }

    if (!due(now, nextTxAt_)) return;
    const uint16_t st = statusFn_();
    if (st != reportedStatus_ && due(now, nextStatusAt_)) {
      pendingStatus_ = st;
      statusSeq_++;
      out_ = O_STATUS;
      attempts_ = 0;
      transmit(now);
      nextStatusAt_ = now + tm_.statusGapMs;
      return;
    }
    if (count_) {
      out_ = O_SAMPLE;
      attempts_ = 0;
      transmit(now);
    }
  }

  bool linked() const { return linked_; }
  // Thời gian từ gói hợp lệ cuối cùng của master (tính từ lúc khởi động nếu chưa từng có).
  uint32_t msSinceContact() const { return millis() - contact_; }
  uint8_t pending() const { return count_; }
  uint8_t channel() { return t_->channel(); }

  void printStats() {
    Serial.printf("Lien ket: %s | ACK mau %lu, phat lai %lu, lan loi %lu, bo mau %lu, dang cho %u | "
                  "lenh %lu | goi sai HMAC %lu, sai phien/phat lai %lu | vong do %lu, mat lien ket %lu | "
                  "lien lac cuoi %lus truoc\n",
                  linked_ ? "CO" : "KHONG", (unsigned long)acked_, (unsigned long)retries_, (unsigned long)giveUps_,
                  (unsigned long)dropped_, count_, (unsigned long)cmds_, (unsigned long)badTag_,
                  (unsigned long)stale_, (unsigned long)sweeps_, (unsigned long)unlinks_,
                  (unsigned long)(msSinceContact() / 1000));
    t_->printStats();
  }

 private:
  enum Out : uint8_t { O_NONE, O_HELLO, O_SAMPLE, O_STATUS };
  enum Phase : uint8_t { P_SENT, P_BACKOFF };

  bool sendFrame(uint8_t type, const void *p, size_t pl, bool hello) {
    uint8_t b[MAX_FRAME];
    size_t n = encode(b, key_, type, node_, session_, masterSession_, ++txSeq_, p, pl);
    return hello ? t_->sendHello(b, n) : t_->sendToMaster(b, n);
  }

  void sendHello(uint32_t now) {
    PHello h;
    h.fwMajor = PG_FW_MAJOR; h.fwMinor = PG_FW_MINOR;
    h.resetReason = (uint8_t)esp_reset_reason();
    h.channel = t_->channel();
    h.link = t_->linkType();
    h.numChannels = numCh_;
    h.status = statusFn_();
    sendFrame(T_HELLO, &h, sizeof(h), true);
    out_ = O_HELLO;
    phase_ = P_SENT;
    deadline_ = now + tm_.helloWaitMs;
  }

  void transmit(uint32_t now) {
    if (out_ == O_STATUS) {
      PStatus p{pendingStatus_, statusSeq_};
      sendFrame(T_STATUS, &p, sizeof(p), false);
    } else if (out_ == O_SAMPLE && count_) {
      const Sample &s = buf_[head_];
      PTelemetry p;
      p.sampleSeq = s.seq;
      uint32_t age = (now - s.takenMs) / 100;
      p.ageDs = age > 65535 ? 65535 : (uint16_t)age;
      p.v10 = s.v10; p.mA = s.mA; p.dW = s.dW; p.wh = s.wh; p.f10 = s.f10; p.pf100 = s.pf100; p.status = s.status;
      sendFrame(T_TELEMETRY, &p, sizeof(p), false);
    } else {
      out_ = O_NONE;
      return;
    }
    phase_ = P_SENT;
    deadline_ = now + tm_.ackTimeoutMs + random(0, tm_.ackJitterMs + 1);
  }

  void giveUp(uint32_t now) {
    out_ = O_NONE;
    giveUps_++;
    nextTxAt_ = now + tm_.ackTimeoutMs;
    if (++fails_ >= tm_.failsToUnlink) unlink(now, "khong co ACK");
  }

  void unlink(uint32_t now, const char *why) {
    if (linked_) Serial.printf("[uplink] Mat lien ket master (%s) -> bat tay / do kenh lai\n", why);
    linked_ = false;
    out_ = O_NONE;
    fails_ = 0;
    unlinks_++;
    t_->huntReset();
    nextHelloAt_ = now;
  }

  void handleFrame(const uint8_t *b, size_t n, uint32_t now) {
    Header h;
    const uint8_t *p;
    size_t pl;
    if (!peekHeader(b, n, h) || h.node != node_) return;   // gói của node khác (LoRa dùng chung kênh)
    if (!verify(key_, b, n, h, p, pl)) { badTag_++; return; }
    if (h.dstSession != session_) { stale_++; return; }   // gói dành cho phiên cũ của mình

    if (h.type == T_HELLO_ACK) {
      if (linked_ && h.srcSession == masterSession_ && h.seq <= lastRxSeq_) { stale_++; return; }
      PHelloAck a;
      if (!readPayload(p, pl, a)) return;
      const bool wasLinked = linked_;
      masterSession_ = h.srcSession;
      lastRxSeq_ = h.seq;
      t_->adoptMaster();
      linked_ = true;
      fails_ = 0;
      contact_ = now;
      if (out_ == O_HELLO) out_ = O_NONE;
      nextTxAt_ = now;
      if (!wasLinked) Serial.printf("[uplink] Da ket noi MASTER (kenh %u)\n", t_->channel());
      return;
    }
    if (h.type == T_REHELLO) {                // master không nhận ra phiên (vd. master vừa khởi động lại)
      if (linked_) unlink(now, "master yeu cau bat tay lai");
      return;
    }
    if (!linked_ || h.srcSession != masterSession_ || h.seq <= lastRxSeq_) { stale_++; return; }
    lastRxSeq_ = h.seq;
    contact_ = now;

    switch (h.type) {
      case T_TELEMETRY_ACK: {
        PTelemetryAck a;
        if (readPayload(p, pl, a) && out_ == O_SAMPLE && count_ && buf_[head_].seq == a.sampleSeq) {
          head_ = (head_ + 1) % PG_SLAVE_BUFFER;
          count_--;
          out_ = O_NONE;
          fails_ = 0;
          acked_++;
          nextTxAt_ = now + tm_.gapMs;
        }
        break;
      }
      case T_STATUS_ACK: {
        PStatusAck a;
        if (readPayload(p, pl, a) && out_ == O_STATUS && a.statusSeq == statusSeq_) {
          reportedStatus_ = pendingStatus_;
          out_ = O_NONE;
          fails_ = 0;
          nextTxAt_ = now + tm_.gapMs;
        }
        break;
      }
      case T_CMD: {
        PCmd c;
        if (!readPayload(p, pl, c)) break;
        uint8_t r;
        if (!numCh_ || !cmdFn_) r = CMD_REJECTED;
        else if (c.channel >= numCh_) r = CMD_BAD_CHANNEL;
        else r = cmdFn_(c.channel, c.state != 0);
        cmds_++;
        PCmdAck a{c.cmdId, r, statusFn_()};
        sendFrame(T_CMD_ACK, &a, sizeof(a), false);
        break;
      }
      default: break;
    }
  }

  Transport *t_ = nullptr;
  uint8_t node_ = 0, numCh_ = 0;
  const char *key_ = "";
  CmdFn cmdFn_ = nullptr;
  StatusFn statusFn_ = nullptr;
  UplinkTiming tm_ = TIMING_ESPNOW;

  uint32_t session_ = 0, masterSession_ = 0, txSeq_ = 0, lastRxSeq_ = 0;
  bool linked_ = false;
  Out out_ = O_NONE;
  Phase phase_ = P_SENT;
  uint8_t attempts_ = 0, fails_ = 0;
  uint32_t deadline_ = 0, nextHelloAt_ = 0, nextTxAt_ = 0, nextStatusAt_ = 0, contact_ = 0;

  Sample buf_[PG_SLAVE_BUFFER];
  uint8_t head_ = 0, count_ = 0;
  uint32_t sampleSeq_ = 0;

  uint16_t reportedStatus_ = 0, pendingStatus_ = 0, statusSeq_ = 0;

  uint32_t acked_ = 0, retries_ = 0, giveUps_ = 0, dropped_ = 0, cmds_ = 0, badTag_ = 0, stale_ = 0, sweeps_ = 0,
           unlinks_ = 0;
};

}  // namespace pg
