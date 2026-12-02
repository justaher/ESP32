// PowerGrid NODE (LoRa) – TỦ TẦNG 2 (RTU làm lạnh gió tươi): 1 ESP32, MỘT PZEM-004T đo TỔNG TỦ,
// lệnh AUTO cho 2 contactor qua module relay 2 kênh, phản hồi "contactor đã hút" qua module opto 220VAC,
// và điều khiển cửa gió Y1 (motor bước) của ống gió RTU. Truyền với MASTER bằng LoRa EBYTE E32-433T20D.
// Bản vẽ (Ban_ve/Tu_2): T2-CH-01/02 (ống RTU, cửa gió, vòng nước), T2-DK-01..03, T2-KN-01 (chân node).
//
// THIẾT BỊ WEB: 1 thiết bị "cabinet-2-mcb-01" (LoRa ID 1, MASTER slot SLAVE3).
//   Số đo  : PZEM tổng (CT sau RCCB Q0, trước thanh cái) = điện năng của cả tủ tầng 2.
//   Kênh 0 : KA1 (GPIO18) -> K1 cụm làm lạnh: U3 HDR-60-12 -> bơm M1, M2 ; quạt tản M3, M4 (sò TEC có nguồn riêng)
//   Kênh 1 : KA2 (GPIO19) -> K2 quạt hút M5 – chỉ đóng khi cửa gió Y1 đã MỞ (SQ1)
//   relayMask: bit0 KA1 · bit1 KA2 · bit2 cửa MỞ · bit3 cửa LỖI · bit4 K1 ĐANG HÚT · bit5 K2 ĐANG HÚT
//   Bit 4/5 là trạng thái THẬT của contactor (kể cả khi chạy MAN tại tủ), lấy từ module opto A5 đấu song
//   song cuộn K1/K2 -> web biết tải chạy thật hay chỉ có lệnh, không cần PZEM riêng từng nhánh.
//
// CỬA GIÓ Y1 (T2-CH-02): NEMA17 + curoa 60T:20T, driver A4988 (VMOT 24V từ U2, VDD 3,3V).
//   GPIO21 STEP, GPIO22 DIR, GPIO23 /EN ; SQ1 (mở) -> GPIO32, SQ2 (đóng) -> GPIO33, INPUT_PULLUP, đóng = LOW.
//   - Web bật quạt: mở cửa tới SQ1 -> đóng KA2. Web tắt quạt: nhả KA2, 5 s sau đóng cửa tới SQ2.
//   - MAN tại tủ (S4): opto thấy K2 hút mà KA2 không có lệnh -> mở cửa ngay.
//   - Mất liên lạc MASTER 120 s: nhả KA1, KA2 và đóng cửa (trừ khi M5 đang chạy MAN).
//   - Không chạm công tắc sau 1,5 lần hành trình, hoặc 2 công tắc cùng đóng -> LỖI: tắt driver, không cho
//     quạt chạy AUTO; lệnh bật quạt tiếp theo từ web sẽ thử lại.
//
// Thư viện: "LoRa_E32" (xreef / Renzo Mischianti), "PZEM004Tv30" (mandulaj)
//
// ĐI DÂY (khớp bản vẽ T2-KN-01):
//   E32 M0, M1 -> GND ; AUX để trống ; E32 RXD -> GPIO17 ; E32 TXD -> GPIO16 ; VCC 3,3V (AMS1117 riêng)
//   PZEM tổng: TX -> GPIO25 (RX1) ; RX -> GPIO26 (TX1) ; 5V -> 3,3V ; GND chung (1 PZEM: dùng địa chỉ chung 0xF8)
//   Module relay 2 kênh 5V (jumper H): IN1 <- GPIO18 ; IN2 <- GPIO19 ; COM <- +24V ; NO1/NO2 -> cuộn KA1/KA2
//   Module opto 220VAC 2 kênh A5 (PC817): AC1 // cuộn K1 (A1-A2), AC2 // cuộn K2 ; OUT1 -> GPIO34, OUT2 -> GPIO35
//     (GPIO34/35 chỉ là ngõ vào, không có pull-up trong: module có sẵn điện trở kéo lên VCC 3,3V)
//
// Cài E32 bằng RF Setting giống MASTER: Address=9, Channel=0x18 (434 MHz), UART 9600 8N1,
// AirRate 2.4Kbps, FEC Enable, Fixed mode Disable.

#include <Arduino.h>
#include "LoRa_E32.h"
#include <PZEM004Tv30.h>
#include "protocol.h"   // Phải giữ đồng bộ với protocol.h của MASTER

#define LORA_ID         1        // khớp SLAVE3_LORA_ID trong master_config.h
#define LORA_RF_ADDRESS 9
#define LORA_RF_CHANNEL 24       // 0x18 = 434 MHz, phải giống MASTER
#define LORA_RX_PIN 16
#define LORA_TX_PIN 17
#define LORA_UART_BAUD 9600
#define LORA_AUX_PIN -1
// Khoá xác thực gói LoRa (HMAC) – PHẢI giống hệt LORA_KEY trong master_config.h của MASTER.
#define LORA_KEY "CHANGE_ME_LORA_KEY_32_CHARACTERS"

#define PZEM_RX_PIN 25
#define PZEM_TX_PIN 26
#define PZEM_ADDR   0xF8         // 1 PZEM trên bus: địa chỉ chung, không cần đặt địa chỉ

#define RELAY_ON  HIGH           // module relay để jumper H (kích mức cao)
#define RELAY_OFF LOW
#define KA1_PIN 18
#define KA2_PIN 19
#define K1_RUN_PIN 34            // opto: LOW = cuộn K1 có điện 220V
#define K2_RUN_PIN 35
#define RUN_ACTIVE LOW

constexpr unsigned long SEND_INTERVAL_MS   = 5000;
constexpr unsigned long SEND_JITTER_MS     = 400;
constexpr unsigned long ACK_TIMEOUT_MS     = 1200;
constexpr uint8_t       MAX_RETRY          = 4;
// Mất liên lạc với MASTER quá lâu -> tắt relay AUTO (trạng thái an toàn, xem T2-DK-02).
constexpr unsigned long LINK_FAILSAFE_MS   = 120000;

enum Channel : uint8_t { CH_COOL = 0, CH_FAN = 1, NUM_CH = 2 };
const uint8_t RELAY_PIN[NUM_CH] = {KA1_PIN, KA2_PIN};
const char *CH_NAME[NUM_CH] = {"LAM LANH (KA1-K1)", "QUAT HUT M5 (KA2-K2)"};

// ---- cửa gió Y1 ----
#define DAMPER_STEP_PIN      21
#define DAMPER_DIR_PIN       22
#define DAMPER_EN_PIN        23            // A4988 /ENABLE: LOW = driver chạy
#define DAMPER_SQ_OPEN_PIN   32            // SQ1 – cửa mở hết
#define DAMPER_SQ_CLOSED_PIN 33            // SQ2 – cửa đóng hết
#define DAMPER_DIR_OPEN      HIGH          // đổi thành LOW nếu motor quay ngược khi lắp
constexpr uint32_t DAMPER_STEPS_90    = 1200;                    // 150 bước đủ x 1/8 vi bước (MS1..MS3)
constexpr uint32_t DAMPER_MAX_STEPS   = DAMPER_STEPS_90 * 3 / 2; // quá số này mà chưa chạm công tắc -> lỗi
constexpr uint32_t DAMPER_HALF_US     = 900;                     // ≈ 555 vi bước/s -> 90° trong ≈ 2,2 s
constexpr unsigned long FAN_RUNDOWN_MS = 5000;                   // giữ cửa mở thêm khi quạt vừa dừng

enum DamperState : uint8_t { DAMPER_UNKNOWN, DAMPER_CLOSED, DAMPER_OPENING, DAMPER_OPEN, DAMPER_CLOSING, DAMPER_FAULT };
const char *DAMPER_TEXT[] = {"CHUA RO", "DONG", "DANG MO", "MO", "DANG DONG", "LOI"};
volatile DamperState damperState = DAMPER_UNKNOWN;
volatile bool damperWantOpen = false;      // loop() đặt, damperTask() thực hiện
bool fanWanted = false;                    // lệnh AUTO của web cho quạt M5
unsigned long airUntil = 0;

HardwareSerial pzemSerial(1);
PZEM004Tv30 pzem(pzemSerial, PZEM_RX_PIN, PZEM_TX_PIN, PZEM_ADDR);
LoRa_E32 e32(&Serial2, UART_BPS_RATE_9600);

uint32_t bootId;
uint32_t seq = 0;
bool relayOn[NUM_CH] = {false, false};
uint8_t reportedMask = 0xFF;
unsigned long lastSend = 0;
unsigned long currentInterval = SEND_INTERVAL_MS;
unsigned long lastMasterContact = 0;
bool failsafeActive = false;

// ACK đang chờ (do waitForAck đặt, handleFrame xoá khi nhận đúng)
bool waiting = false;
uint32_t waitingSeq = 0;
bool ackReceived = false;

// ---------------------------------------------------------------------------
void loraWaitIdle() {
#if LORA_AUX_PIN >= 0
  unsigned long start = millis();
  while (digitalRead(LORA_AUX_PIN) == LOW && millis() - start < 200) { }
#endif
}

bool sendLoraFrame(const void *msg, size_t len) {
  if (len > LORA_MAX_PAYLOAD) return false;
  LoraFrame f{};
  f.nodeId = LORA_ID;
  f.len = (uint8_t)len;
  memcpy(f.payload, msg, len);
  if (!loraSign(LORA_KEY, f)) return false;
  loraWaitIdle();
  ResponseStatus rs = e32.sendMessage(&f, sizeof(f));
  return rs.code == E32_SUCCESS;
}

bool receiveLoraFrame(LoraFrame &frame) {
  if (e32.available() < 1) return false;
  ResponseStructContainer rsc = e32.receiveMessage(sizeof(LoraFrame));
  if (rsc.status.code != E32_SUCCESS) { rsc.close(); return false; }
  memcpy(&frame, rsc.data, sizeof(frame));
  rsc.close();
  if (frame.len > sizeof(frame.payload)) return true;      // gói hỏng: handleFrame() sẽ bỏ qua
  if (!loraVerify(LORA_KEY, frame)) {                       // không phải MASTER thật -> bỏ
    Serial.printf("Bo goi LoRa sai ma xac thuc (nodeId %u)\n", frame.nodeId);
    frame.len = 0;
  }
  return true;
}

// Opto trên nguồn xoay chiều có thể ra xung 50 Hz (nếu module không có tụ lọc): coi là "đang hút" khi đã
// thấy mức tích cực trong 300 ms gần nhất. Chống nhiễu: một gai ngắn (contactor / relay đóng cắt cạnh dây J6)
// KHÔNG được tính – mức tích cực phải kéo dài hoặc lặp lại liên tục ít nhất RUN_CONFIRM_MS (> 1 chu kỳ 50 Hz).
// Hàm được gọi liên tục từ loop()/waitForAck().
unsigned long runFirst[2] = {0, 0}, runLast[2] = {0, 0};   // [0] = K1, [1] = K2
const unsigned long RUN_HOLD_MS = 300;
const unsigned long RUN_CONFIRM_MS = 30;
bool runSense(uint8_t pin, uint8_t i) {
  const unsigned long now = millis();
  if (digitalRead(pin) == RUN_ACTIVE) {
    if (!runLast[i] || now - runLast[i] >= RUN_HOLD_MS) runFirst[i] = now;   // bắt đầu một chuỗi mới
    runLast[i] = now | 1;
  }
  return runLast[i] && now - runLast[i] < RUN_HOLD_MS && runLast[i] - runFirst[i] >= RUN_CONFIRM_MS;
}
bool k1Running() { return runSense(K1_RUN_PIN, 0); }
bool k2Running() { return runSense(K2_RUN_PIN, 1); }

uint8_t relayMask() {
  uint8_t m = 0;
  if (relayOn[CH_COOL]) m |= 0x01;
  if (relayOn[CH_FAN])  m |= 0x02;
  if (damperState == DAMPER_OPEN)  m |= 0x04;
  if (damperState == DAMPER_FAULT) m |= 0x08;
  if (k1Running()) m |= 0x10;
  if (k2Running()) m |= 0x20;
  return m;
}

void sendRelayState() {
  MsgRelayState r;
  initHeader(r.h, MSG_RELAY_STATE, 0);
  r.relayMask = relayMask();
  reportedMask = r.relayMask;
  sendLoraFrame(&r, sizeof(r));
}

void setRelay(uint8_t ch, bool on, bool report) {
  relayOn[ch] = on;
  digitalWrite(RELAY_PIN[ch], on ? RELAY_ON : RELAY_OFF);
  Serial.printf("[%s] Relay AUTO -> %s\n", CH_NAME[ch], on ? "BAT" : "TAT");
  if (report) sendRelayState();
}

// ---------------------------------------------------------------------------
// CỬA GIÓ Y1 – chạy trong task riêng để vẫn bước đều khi loop() đang chờ ACK LoRa (tới vài giây).
// Công tắc hành trình qua cáp W17 dài ≈ 4 m: ngoài RC 10 kΩ / 100 nF trên mạch (≈ 1 ms), chỉ coi là "chạm"
// khi đọc LOW 3 lần liên tiếp cách nhau 0,2 ms – gai nhiễu ngắn từ động cơ bước / contactor bị bỏ qua.
bool sqPressed(uint8_t pin) {
  for (int i = 0; i < 3; i++) {
    if (digitalRead(pin) != LOW) return false;
    if (i < 2) delayMicroseconds(200);
  }
  return true;
}
bool sqOpen()   { return sqPressed(DAMPER_SQ_OPEN_PIN); }
bool sqClosed() { return sqPressed(DAMPER_SQ_CLOSED_PIN); }

void damperTask(void *) {
  bool moving = false, dirOpen = false;
  uint32_t steps = 0;
  uint8_t bothClosed = 0;
  for (;;) {
    if (damperState == DAMPER_FAULT) {
      digitalWrite(DAMPER_EN_PIN, HIGH); moving = false;
      vTaskDelay(pdMS_TO_TICKS(50));
      continue;
    }
    if (sqOpen() && sqClosed()) {                          // hai công tắc cùng đóng: sai dây / kẹt
      if (++bothClosed >= 3) {                             // phải lặp lại 3 lần (≈ 30 ms), không phải 1 gai nhiễu
        digitalWrite(DAMPER_EN_PIN, HIGH); moving = false;
        damperState = DAMPER_FAULT;
      }
      vTaskDelay(pdMS_TO_TICKS(10));
      continue;
    }
    bothClosed = 0;
    const bool want = damperWantOpen;
    if (want ? sqOpen() : sqClosed()) {                    // đã tới đích: nhả driver (cơ cấu curoa tự giữ)
      digitalWrite(DAMPER_EN_PIN, HIGH);
      moving = false;
      damperState = want ? DAMPER_OPEN : DAMPER_CLOSED;
      vTaskDelay(pdMS_TO_TICKS(20));                       // nếu bị gió đẩy lệch khỏi công tắc sẽ tự chạy lại
      continue;
    }
    if (!moving || dirOpen != want) {                      // bắt đầu / đổi chiều hành trình
      moving = true; dirOpen = want; steps = 0;
      digitalWrite(DAMPER_DIR_PIN, want ? DAMPER_DIR_OPEN : !DAMPER_DIR_OPEN);
      digitalWrite(DAMPER_EN_PIN, LOW);
      damperState = want ? DAMPER_OPENING : DAMPER_CLOSING;
      delayMicroseconds(10);
    }
    for (int k = 0; k < 16 && !(want ? sqOpen() : sqClosed()); k++) {   // 16 vi bước rồi nhường CPU
      digitalWrite(DAMPER_STEP_PIN, HIGH); delayMicroseconds(DAMPER_HALF_US);
      digitalWrite(DAMPER_STEP_PIN, LOW);  delayMicroseconds(DAMPER_HALF_US);
      steps++;
    }
    if (steps > DAMPER_MAX_STEPS) damperState = DAMPER_FAULT;  // chạy quá hành trình mà không chạm công tắc
    vTaskDelay(1);
  }
}

// Gọi thường xuyên từ loop() và trong lúc chờ ACK: quyết định cửa mở/đóng, KA2 của quạt M5,
// và báo web ngay khi trạng thái thật (cửa gió, K1/K2 hút) thay đổi.
void updateDamperAndFan() {
  const bool autoFan = fanWanted && !failsafeActive;
  if (relayOn[CH_FAN] && (!autoFan || damperState != DAMPER_OPEN)) setRelay(CH_FAN, false, true);  // không chạy khi cửa đóng
  const bool manRun = !relayOn[CH_FAN] && k2Running();                 // K2 hút mà không có lệnh AUTO = chạy MAN
  if (autoFan || manRun || relayOn[CH_FAN]) airUntil = millis() + FAN_RUNDOWN_MS;
  damperWantOpen = autoFan || manRun || (long)(airUntil - millis()) > 0;
  if (autoFan && !relayOn[CH_FAN] && damperState == DAMPER_OPEN) setRelay(CH_FAN, true, true);
  DamperState d = damperState;
  bool settled = d == DAMPER_OPEN || d == DAMPER_CLOSED || d == DAMPER_FAULT || d == DAMPER_UNKNOWN;
  if (settled && relayMask() != reportedMask) {
    Serial.printf("Trang thai: cua gio %s, K1 %s, K2 %s\n", DAMPER_TEXT[d], k1Running() ? "HUT" : "NHA",
                  k2Running() ? "HUT" : "NHA");
    sendRelayState();
  }
}

// Mọi gói hợp lệ (đã qua xác thực) từ MASTER đều chứng tỏ còn liên lạc.
void noteMasterContact() {
  lastMasterContact = millis();
  if (failsafeActive) { failsafeActive = false; Serial.println("Da co lai lien lac MASTER."); }
}

// Xử lý 1 gói từ MASTER (ACK hoặc lệnh relay). Gói của node khác / gói lạ bị bỏ qua.
void handleFrame(const LoraFrame &f) {
  if (f.nodeId != LORA_ID || f.len < sizeof(MsgHeader)) return;
  MsgHeader h;
  memcpy(&h, f.payload, sizeof(h));
  if (h.version != PROTO_VERSION) return;
  noteMasterContact();

  switch (h.type) {
    case MSG_TELEMETRY_ACK:
      if (f.len >= sizeof(MsgAck)) {
        MsgAck a; memcpy(&a, f.payload, sizeof(a));
        if (a.bootId != bootId) return;                    // ACK cho phiên khởi động trước
        if (waiting && a.h.seq == waitingSeq) ackReceived = true;
      }
      break;
    case MSG_RELAY_CMD:
      if (f.len >= sizeof(MsgRelayCmd)) {
        MsgRelayCmd c; memcpy(&c, f.payload, sizeof(c));
        if (c.channel == CH_FAN) {                         // quạt: ghi nhận yêu cầu, cửa gió mở xong mới đóng KA2
          fanWanted = c.state != 0;
          if (fanWanted && damperState == DAMPER_FAULT) damperState = DAMPER_UNKNOWN;   // thử lại sau lỗi
          Serial.printf("[%s] Lenh AUTO -> %s (cua gio: %s)\n", CH_NAME[CH_FAN], fanWanted ? "BAT" : "TAT",
                        DAMPER_TEXT[damperState]);
          updateDamperAndFan();
          sendRelayState();                                // báo trạng thái thật; MASTER gửi lại tới khi khớp
        } else if (c.channel == CH_COOL) {
          setRelay(CH_COOL, c.state != 0, true);           // lệnh lặp lại vẫn báo trạng thái (idempotent)
        } else {
          Serial.printf("Bo qua lenh kenh %u (node chi co kenh 1, 2)\n", c.channel + 1);
          sendRelayState();                                // báo lại trạng thái thật để web không treo
        }
      }
      break;
    default: break;
  }
}

void pollIncoming() {
  LoraFrame f{};
  while (receiveLoraFrame(f)) handleFrame(f);
}

bool waitForAck(uint32_t s, unsigned long timeoutMs) {
  waiting = true;
  waitingSeq = s;
  ackReceived = false;
  unsigned long start = millis();
  while (millis() - start < timeoutMs && !ackReceived) {
    pollIncoming();                                        // lệnh relay đến lúc đang chờ ACK vẫn được xử lý
    updateDamperAndFan();                                  // quạt M5 bật ngay khi cửa gió vừa mở xong
    delay(5);
  }
  waiting = false;
  return ackReceived;
}

void sendHello() {
  MsgHello hello{};
  initHeader(hello.h, MSG_HELLO, 0);
  hello.bootId = bootId;
  hello.relayMask = relayMask();
  sendLoraFrame(&hello, sizeof(hello));
}

void sendTelemetry() {
  float v  = pzem.voltage();
  float c  = pzem.current();
  float p  = pzem.power();
  float e  = pzem.energy();
  float fr = pzem.frequency();
  float pf = pzem.pf();
  // Thiếu bất kỳ đại lượng nào -> bỏ cả mẫu, không gửi số 0 giả: kWh = 0 sẽ làm server
  // hiểu nhầm là bộ đếm bị đặt lại và mất 15 phút số liệu điện năng.
  if (isnan(v) || isnan(c) || isnan(p) || isnan(e) || isnan(fr) || isnan(pf)) {
    Serial.println("Khong doc duoc PZEM tong, bo qua chu ky nay.");
    return;
  }

  MsgTelemetry m;
  initHeader(m.h, MSG_TELEMETRY, seq);
  m.bootId      = bootId;
  m.voltage     = v;
  m.current     = c;
  m.powerW      = p;
  m.energyKwh   = e;
  m.frequency   = fr;
  m.powerFactor = pf;
  m.relayMask   = relayMask();

  bool acked = false;
  for (uint8_t attempt = 0; attempt < MAX_RETRY && !acked; attempt++) {
    sendLoraFrame(&m, sizeof(m));
    acked = waitForAck(seq, ACK_TIMEOUT_MS);
    if (!acked) delay(random(100, 400));
  }
  if (acked) reportedMask = m.relayMask;
  Serial.printf("Mau #%lu: %.1fV %.2fA %.0fW KA=%d%d K=%d%d cua=%s -> %s\n", (unsigned long)seq, v, c, p,
                relayOn[0], relayOn[1], k1Running(), k2Running(), DAMPER_TEXT[damperState],
                acked ? "da ACK" : "KHONG ACK");
  seq++;
}

void checkFailsafe() {
  if (failsafeActive || millis() - lastMasterContact < LINK_FAILSAFE_MS) return;
  bool anyOn = fanWanted || relayOn[CH_COOL] || relayOn[CH_FAN];
  failsafeActive = true;
  fanWanted = false;                                       // cửa gió sẽ đóng (trừ khi M5 đang chạy MAN)
  if (!anyOn) return;
  Serial.println("Mat lien lac MASTER qua lau -> tat relay AUTO, dong cua gio (an toan).");
  for (uint8_t ch = 0; ch < NUM_CH; ch++) if (relayOn[ch]) setRelay(ch, false, true);
}

void setup() {
  Serial.begin(115200);
  delay(200);
  for (uint8_t ch = 0; ch < NUM_CH; ch++) {         // relay TẮT ngay khi khởi động
    pinMode(RELAY_PIN[ch], OUTPUT);
    digitalWrite(RELAY_PIN[ch], RELAY_OFF);
  }
  pinMode(K1_RUN_PIN, INPUT);                        // module opto có điện trở kéo lên
  pinMode(K2_RUN_PIN, INPUT);
  // cửa gió: driver tắt khi khởi động, sau đó tự về vị trí ĐÓNG (SQ2) để biết chắc vị trí
  pinMode(DAMPER_EN_PIN, OUTPUT);   digitalWrite(DAMPER_EN_PIN, HIGH);
  pinMode(DAMPER_STEP_PIN, OUTPUT); digitalWrite(DAMPER_STEP_PIN, LOW);
  pinMode(DAMPER_DIR_PIN, OUTPUT);
  pinMode(DAMPER_SQ_OPEN_PIN, INPUT_PULLUP);
  pinMode(DAMPER_SQ_CLOSED_PIN, INPUT_PULLUP);
  damperWantOpen = false;
  xTaskCreatePinnedToCore(damperTask, "damper", 3072, nullptr, 2, nullptr, 0);
  pzemSerial.begin(9600, SERIAL_8N1, PZEM_RX_PIN, PZEM_TX_PIN);

  Serial2.begin(LORA_UART_BAUD, SERIAL_8N1, LORA_RX_PIN, LORA_TX_PIN);
  e32.begin();
#if LORA_AUX_PIN >= 0
  pinMode(LORA_AUX_PIN, INPUT);
#endif

  randomSeed((uint32_t)esp_random());
  bootId = (uint32_t)esp_random();
  lastMasterContact = millis();
  Serial.printf("Node LoRa TU TANG 2: ID %u, PZEM tong, E32 address=%u channel=%u, bootId=0x%08lX\n",
                LORA_ID, LORA_RF_ADDRESS, LORA_RF_CHANNEL, (unsigned long)bootId);
  sendHello();
  lastSend = millis() - SEND_INTERVAL_MS + 1000;
}

void loop() {
  pollIncoming();
  checkFailsafe();
  updateDamperAndFan();
  if (millis() - lastSend < currentInterval) return;
  lastSend = millis();
  currentInterval = SEND_INTERVAL_MS + random(0, SEND_JITTER_MS);
  sendTelemetry();
}
