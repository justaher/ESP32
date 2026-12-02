// =====================================================================================================
//  SLAVE TỦ RTU (tủ 3) – node 3, deviceId "cabinet-2-mcb-01" (web: tủ "cabinet-2"), LoRa E32-433T20D
//  Bản vẽ: Ban_ve/Tu_2 – T2-DK-01..04, T2-KN-01/02 (chân node trên mạch A0 PCB_Node_Tu2), T2-CH-02 (cửa gió).
//
//  GIÁM SÁT: MỘT PZEM0 + CT0 trên L SAU RCBO Q0 (cầu dao tổng của tủ) = điện năng cả tủ RTU.
//  ĐIỀU KHIỂN (chỉ có tác dụng khi SA ở AUTO – MAN, dừng khẩn là mạch cứng, độc lập ESP32):
//    kênh 0: GPIO18 -> A2 IN1 -> KA1 (MY4N-D2 24 VDC) -> K1 NXC-16: U3 HDR-60-12 (bơm M1, M2) + quạt tản M3, M4
//    kênh 1: GPIO19 -> A2 IN2 -> KA2 -> K2 NXC-12: quạt hút M5 – CHỈ đóng khi cửa gió Y1 đã MỞ (SQ1)
//  PHẢN HỒI THẬT: opto A5 (PC817, 220 VAC) mắc song song cuộn K1/K2 -> OUT1 GPIO34, OUT2 GPIO35 (LOW = cuộn có điện).
//  Trạng thái web (relays[0..5]): 0 KA1 · 1 KA2 · 2 cửa gió MỞ · 3 cửa gió LỖI · 4 K1 ĐANG HÚT · 5 K2 ĐANG HÚT
//
//  CỬA GIÓ Y1 (T2-CH-02): NEMA17 + curoa 60T:20T, A4988 (JP1: MS1+MS2 = 1/8 bước), VMOT 24 V.
//    GPIO21 STEP, GPIO22 DIR, GPIO23 /EN ; SQ1 (mở) GPIO32, SQ2 (đóng) GPIO33 – INPUT_PULLUP, chạm = LOW.
//    Web bật quạt: mở cửa tới SQ1 rồi đóng KA2. Web tắt quạt: nhả KA2, 5 s sau đóng cửa tới SQ2.
//    MAN tại tủ: opto thấy K2 hút mà KA2 không có lệnh -> mở cửa ngay.
//    Quá 1,5 hành trình chưa chạm công tắc, hoặc 2 công tắc cùng chạm -> LỖI: tắt driver, không cho quạt AUTO;
//    lệnh bật quạt tiếp theo từ web sẽ thử lại.
//  FAIL-SAFE: mất liên lạc master PG_LINK_FAILSAFE_MS (120 s) -> nhả KA1, KA2, đóng cửa gió
//             (trừ khi M5 đang chạy MAN). Khởi động: KA1/KA2 nhả, cửa gió tự về ĐÓNG.
//
//  ĐI DÂY (T2-KN-01/02, mạch A0):
//    E32 (A3): M0 = M1 = GND, AUX không nối, TXD -> GPIO16 (RX2), RXD <- GPIO17 (TX2), VCC 3,3 V (U4 AMS1117).
//    PZEM0 (J4): TX -> GPIO25 (RX1), RX <- GPIO26 (TX1), "5V" <- 3V3. Một PZEM: địa chỉ chung 0xF8.
//    Relay A2 (J5): IN1 <- GPIO18, IN2 <- GPIO19, jumper H (kích mức CAO), COM <- +24 V, NO -> cuộn KA1/KA2.
//    Opto A5 (J6): OUT1 -> GPIO34, OUT2 -> GPIO35 (chân chỉ vào, kéo lên trên module; C9/C10 100 nF lọc).
//  E32 phải được cài trước bằng tools/e32_config: addr 0x0009, CHAN 0x18 (434 MHz), 9600 8N1, 2,4 kbps, FEC bật.
//  Thư viện: PowerGridCommon, PZEM004Tv30 (mandulaj). Board "ESP32 Dev Module". Serial 115200: stat | mac.
// =====================================================================================================
#include <PowerGridCommon.h>
#include <pg_pzem.h>

#define LORA_RX_PIN 16
#define LORA_TX_PIN 17
#define PZEM_RX_PIN 25
#define PZEM_TX_PIN 26
#define RELAY_ON  HIGH            // module relay jumper H
#define RELAY_OFF LOW
#define KA1_PIN 18
#define KA2_PIN 19
#define K1_RUN_PIN 34             // opto: LOW = cuộn K1 có điện 220 V
#define K2_RUN_PIN 35
#define RUN_ACTIVE LOW
#define LED_PIN 2                 // LED trên board ESP32: sáng = đã nối master, nháy nhanh = đang tìm master

#define DAMPER_STEP_PIN      21
#define DAMPER_DIR_PIN       22
#define DAMPER_EN_PIN        23   // A4988 /ENABLE: LOW = driver chạy
#define DAMPER_SQ_OPEN_PIN   32   // SQ1 – cửa mở hết
#define DAMPER_SQ_CLOSED_PIN 33   // SQ2 – cửa đóng hết
#define DAMPER_DIR_OPEN      HIGH // đổi thành LOW nếu motor quay ngược khi lắp (hoặc đảo 1A/1B tại X3)
constexpr uint32_t DAMPER_STEPS_90  = 1200;                     // 150 bước đủ × 1/8 vi bước
constexpr uint32_t DAMPER_MAX_STEPS = DAMPER_STEPS_90 * 3 / 2;  // quá số này mà chưa chạm công tắc -> lỗi
constexpr uint32_t DAMPER_HALF_US   = 900;                      // ≈ 555 vi bước/s -> 90° trong ≈ 2,2 s
constexpr uint32_t FAN_RUNDOWN_MS   = 5000;                     // giữ cửa mở thêm khi quạt vừa dừng

enum Channel : uint8_t { CH_COOL = 0, CH_FAN = 1, NUM_CH = 2 };
const uint8_t RELAY_PIN[NUM_CH] = {KA1_PIN, KA2_PIN};
const char *CH_NAME[NUM_CH] = {"LAM LANH (KA1-K1)", "QUAT HUT M5 (KA2-K2)"};

enum DamperState : uint8_t { DAMPER_UNKNOWN, DAMPER_CLOSED, DAMPER_OPENING, DAMPER_OPEN, DAMPER_CLOSING, DAMPER_FAULT };
const char *DAMPER_TEXT[] = {"CHUA RO", "DONG", "DANG MO", "MO", "DANG DONG", "LOI"};
volatile DamperState damperState = DAMPER_UNKNOWN;
volatile bool damperWantOpen = false;      // loop() đặt, damperTask() thực hiện

PZEM004Tv30 pzem(Serial1, PZEM_RX_PIN, PZEM_TX_PIN);
pg::PzemReader meter(pzem);
pg::LoraSlaveTransport radio;
pg::Uplink uplink;

bool relayOn[NUM_CH] = {false, false};
bool fanWanted = false;                    // lệnh AUTO của web cho quạt M5
bool failsafeActive = false;
uint32_t airUntil = 0, nextSampleAt = 0;

// ---------------------------------------------------------------------------------- phản hồi opto A5
// Opto trên xoay chiều có thể ra xung 50 Hz: coi là "đang hút" khi thấy mức tích cực trong 300 ms gần nhất,
// và chuỗi tích cực phải kéo dài >= 30 ms (> 1 chu kỳ 50 Hz) – gai nhiễu khi đóng cắt cạnh J6 bị bỏ qua.
uint32_t runFirst[2] = {0, 0}, runLast[2] = {0, 0};
const uint32_t RUN_HOLD_MS = 300, RUN_CONFIRM_MS = 30;
bool runSense(uint8_t pin, uint8_t i) {
  const uint32_t now = millis();
  if (digitalRead(pin) == RUN_ACTIVE) {
    if (!runLast[i] || now - runLast[i] >= RUN_HOLD_MS) runFirst[i] = now;
    runLast[i] = now | 1;
  }
  return runLast[i] && now - runLast[i] < RUN_HOLD_MS && runLast[i] - runFirst[i] >= RUN_CONFIRM_MS;
}
bool k1Running() { return runSense(K1_RUN_PIN, 0); }
bool k2Running() { return runSense(K2_RUN_PIN, 1); }

uint16_t statusNow() {
  uint16_t m = 0;
  if (relayOn[CH_COOL]) m |= 0x01;
  if (relayOn[CH_FAN])  m |= 0x02;
  if (damperState == DAMPER_OPEN)  m |= 0x04;
  if (damperState == DAMPER_FAULT) m |= 0x08;
  if (k1Running()) m |= 0x10;
  if (k2Running()) m |= 0x20;
  if (meter.faulty()) m |= pg::ST_PZEM_FAULT;
  return m;
}

void setRelay(uint8_t ch, bool on) {
  if (relayOn[ch] == on) return;
  relayOn[ch] = on;
  digitalWrite(RELAY_PIN[ch], on ? RELAY_ON : RELAY_OFF);
  Serial.printf("[%s] relay AUTO -> %s\n", CH_NAME[ch], on ? "BAT" : "TAT");
}

// ---------------------------------------------------------------------------------- cửa gió Y1
// Chạy trong task riêng (core 0) để bước đều cả khi loop() đang đọc PZEM. Công tắc qua cáp W17 ≈ 4 m: ngoài
// RC trên mạch, chỉ coi là "chạm" khi đọc LOW 3 lần liên tiếp cách 0,2 ms.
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
    if (sqOpen() && sqClosed()) {                           // hai công tắc cùng chạm: sai dây / kẹt
      if (++bothClosed >= 3) { digitalWrite(DAMPER_EN_PIN, HIGH); moving = false; damperState = DAMPER_FAULT; }
      vTaskDelay(pdMS_TO_TICKS(10));
      continue;
    }
    bothClosed = 0;
    const bool want = damperWantOpen;
    if (want ? sqOpen() : sqClosed()) {                     // tới đích: nhả driver (curoa tự giữ)
      digitalWrite(DAMPER_EN_PIN, HIGH);
      moving = false;
      damperState = want ? DAMPER_OPEN : DAMPER_CLOSED;
      vTaskDelay(pdMS_TO_TICKS(20));                        // bị gió đẩy lệch khỏi công tắc sẽ tự chạy lại
      continue;
    }
    if (!moving || dirOpen != want) {                       // bắt đầu / đổi chiều hành trình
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
    if (steps > DAMPER_MAX_STEPS) { digitalWrite(DAMPER_EN_PIN, HIGH); moving = false; damperState = DAMPER_FAULT; }
    vTaskDelay(1);
  }
}

// Gọi liên tục: quyết định cửa mở/đóng và KA2 của quạt M5.
void updateDamperAndFan() {
  const bool autoFan = fanWanted && !failsafeActive;
  if (relayOn[CH_FAN] && (!autoFan || damperState != DAMPER_OPEN)) setRelay(CH_FAN, false);   // không chạy khi cửa chưa mở
  const bool manRun = !relayOn[CH_FAN] && k2Running();     // K2 hút mà không có lệnh AUTO = đang chạy MAN
  if (autoFan || manRun || relayOn[CH_FAN]) airUntil = millis() + FAN_RUNDOWN_MS;
  damperWantOpen = autoFan || manRun || (int32_t)(airUntil - millis()) > 0;
  if (autoFan && !relayOn[CH_FAN] && damperState == DAMPER_OPEN) setRelay(CH_FAN, true);
}

// ---------------------------------------------------------------------------------- lệnh web / fail-safe
uint8_t onCommand(uint8_t ch, bool on) {
  if (failsafeActive) { failsafeActive = false; Serial.println("Co lai lien lac master."); }
  if (ch == CH_COOL) {
    setRelay(CH_COOL, on);
    return pg::CMD_DONE;
  }
  // CH_FAN: ghi nhận yêu cầu; KA2 chỉ đóng khi cửa gió đã MỞ
  fanWanted = on;
  if (on && damperState == DAMPER_FAULT) damperState = DAMPER_UNKNOWN;   // thử lại sau lỗi
  Serial.printf("[%s] lenh AUTO -> %s (cua gio: %s)\n", CH_NAME[CH_FAN], on ? "BAT" : "TAT", DAMPER_TEXT[damperState]);
  updateDamperAndFan();
  return relayOn[CH_FAN] == on ? pg::CMD_DONE : pg::CMD_PENDING;
}

void checkFailsafe() {
  if (uplink.msSinceContact() < PG_LINK_FAILSAFE_MS) {
    if (failsafeActive) { failsafeActive = false; Serial.println("Co lai lien lac master."); }
    return;
  }
  if (failsafeActive) return;
  failsafeActive = true;
  const bool anyOn = fanWanted || relayOn[CH_COOL] || relayOn[CH_FAN];
  fanWanted = false;                                        // cửa gió sẽ đóng (trừ khi M5 đang chạy MAN)
  if (anyOn) Serial.println("Mat lien lac master qua 120 s -> nha KA1/KA2, dong cua gio (an toan).");
  setRelay(CH_COOL, false);
  setRelay(CH_FAN, false);
}

// ---------------------------------------------------------------------------------- đo, Serial
void takeSample() {
  pg::Sample s;
  if (!meter.read(s)) {
    Serial.println("PZEM0 khong tra loi (Q0 cat / dut day TTL) - bo qua chu ky nay.");
    return;
  }
  s.status = statusNow();
  uplink.push(s);
  pg::printSample("PZEM0", s);
  Serial.printf("        KA=%d%d K=%d%d cua=%s%s\n", relayOn[0], relayOn[1], k1Running(), k2Running(),
                DAMPER_TEXT[damperState], failsafeActive ? " | FAIL-SAFE" : "");
}

void handleSerial() {
  if (!Serial.available()) return;
  String l = Serial.readStringUntil('\n');
  l.trim();
  int ch; char st[8];
  if (l == "stat") {
    uplink.printStats();
    Serial.printf("PZEM doc ok %lu, loi %lu | KA1 %d KA2 %d | K1 %s K2 %s | cua gio %s | quat muon %d | fail-safe %d\n",
                  (unsigned long)meter.okCount(), (unsigned long)meter.failCount(), relayOn[0], relayOn[1],
                  k1Running() ? "HUT" : "nha", k2Running() ? "HUT" : "nha", DAMPER_TEXT[damperState], fanWanted,
                  failsafeActive);
  } else if (l == "mac") {
    pg::printOwnMac();
  } else if (sscanf(l.c_str(), "relay %d %7s", &ch, st) == 2 && ch >= 1 && ch <= NUM_CH) {
    Serial.printf("Thu tai cho: kenh %d -> %s, ket qua %u\n", ch, st, onCommand(ch - 1, strcmp(st, "on") == 0));
  } else if (l.length()) {
    Serial.println("Lenh: stat | mac | relay <1-2> <on|off>  (1 = KA1 lam lanh, 2 = KA2 quat M5 qua cua gio)");
  }
}

void setup() {
  Serial.begin(115200);
  Serial.setTimeout(50);   // đọc lệnh Serial không chặn loop() lâu
  delay(100);
  for (uint8_t ch = 0; ch < NUM_CH; ch++) {                // relay NHẢ ngay khi khởi động
    digitalWrite(RELAY_PIN[ch], RELAY_OFF);
    pinMode(RELAY_PIN[ch], OUTPUT);
  }
  pinMode(LED_PIN, OUTPUT);
  pinMode(K1_RUN_PIN, INPUT);                               // GPIO34/35: chỉ vào, module opto có kéo lên
  pinMode(K2_RUN_PIN, INPUT);
  digitalWrite(DAMPER_EN_PIN, HIGH);                        // driver tắt, sau đó cửa tự về ĐÓNG (SQ2)
  pinMode(DAMPER_EN_PIN, OUTPUT);
  pinMode(DAMPER_STEP_PIN, OUTPUT); digitalWrite(DAMPER_STEP_PIN, LOW);
  pinMode(DAMPER_DIR_PIN, OUTPUT);
  pinMode(DAMPER_SQ_OPEN_PIN, INPUT_PULLUP);
  pinMode(DAMPER_SQ_CLOSED_PIN, INPUT_PULLUP);
  damperWantOpen = false;
  xTaskCreatePinnedToCore(damperTask, "damper", 3072, nullptr, 2, nullptr, 0);

  Serial1.begin(9600, SERIAL_8N1, PZEM_RX_PIN, PZEM_TX_PIN);
  WiFi.mode(WIFI_OFF);                                      // tủ RTU chỉ dùng LoRa
  radio.begin(Serial2, LORA_RX_PIN, LORA_TX_PIN);
  Serial.printf("\n=== SLAVE TU RTU (node %u, LoRa E32 CHAN 0x%02X) fw %u.%u | reset: %s ===\n", PG_NODE_RTU,
                PG_LORA_CHANNEL, PG_FW_MAJOR, PG_FW_MINOR, pg::resetReasonText(esp_reset_reason()));
  uplink.begin(&radio, PG_NODE_RTU, PG_LINK_KEY_RTU, NUM_CH, onCommand, statusNow, pg::TIMING_LORA);
  pg::wdtBegin(PG_WDT_SLAVE_S);
  nextSampleAt = millis() + 2000;
}

void loop() {
  pg::wdtFeed();
  uplink.loop();
  checkFailsafe();
  updateDamperAndFan();
  if (pg::due(millis(), nextSampleAt)) {
    nextSampleAt = millis() + PG_SAMPLE_PERIOD_MS + random(0, PG_SAMPLE_JITTER_MS);
    takeSample();
  }
  digitalWrite(LED_PIN, uplink.linked() ? HIGH : ((millis() / 150) & 1));
  handleSerial();
  delay(2);
}
