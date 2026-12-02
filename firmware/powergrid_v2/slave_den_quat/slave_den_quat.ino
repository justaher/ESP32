// =====================================================================================================
//  SLAVE TỦ ĐÈN – QUẠT (tủ 2) – node 2, deviceId "esp32-node-01" (web: tủ "cabinet-1"), ESP-NOW
//  Bản vẽ: Ban_ve/Tu_1 – T1-DK-01/02 (động lực, bảng I/O), T1-KN-01 (chân ESP32).
//
//   - PZEM1 + CT1 (CT kẹp L SAU Q1 RCBO 2P C16 30 mA) -> đo toàn tủ (đèn + quạt + điều khiển).
//   - Module relay A2 4 kênh 5 V, jumper H (kích mức CAO):
//       kênh 0: GPIO18 -> IN1 -> K1 -> đèn E1      kênh 2: GPIO22 -> IN3 -> K3 -> quạt M1
//       kênh 1: GPIO19 -> IN2 -> K2 -> đèn E2      kênh 3: GPIO23 -> IN4 -> K4 -> quạt M2
//   - Công tắc 2 vị trí SW1..SW4 trên cửa (qua X3): GPIO13, 14, 26, 27, INPUT_PULLUP, đóng = LOW = BẬT.
//   - Điều khiển: relay theo VỊ TRÍ công tắc lúc khởi động; gạt công tắc -> relay theo công tắc ngay;
//     lệnh web đặt relay; lần gạt công tắc kế tiếp lại ghi đè lệnh web (người tại tủ luôn được ưu tiên).
//   - Mất liên lạc master: giữ nguyên trạng thái (PG_DEN_QUAT_OFF_ON_LOSS = 0, chiếu sáng không tự tắt).
//   - Trạng thái web: relays[0..3] = K1..K4 đang đóng.
//
//  ĐI DÂY (T1-KN-01): PZEM1 TX -> GPIO16 (RX2), RX <- GPIO17 (TX2), "5V" <- 3V3, GND chung (địa chỉ 0xF8).
//  LED trên board (GPIO2): sáng = đã nối master, nháy nhanh = đang dò master.
//  Thư viện: PowerGridCommon, PZEM004Tv30 (mandulaj). Board "ESP32 Dev Module". Serial 115200: stat | mac.
// =====================================================================================================
#include <PowerGridCommon.h>
#include <pg_pzem.h>

#define PZEM_RX_PIN 16
#define PZEM_TX_PIN 17
#define LED_PIN     2
#define RELAY_ON    HIGH   // jumper H
#define RELAY_OFF   LOW
constexpr uint8_t NUM_CH = 4;
const uint8_t RELAY_PIN[NUM_CH]  = {18, 19, 22, 23};
const uint8_t SWITCH_PIN[NUM_CH] = {13, 14, 26, 27};
const char *CH_NAME[NUM_CH] = {"Den E1", "Den E2", "Quat M1", "Quat M2"};
constexpr uint32_t DEBOUNCE_MS = 50;

PZEM004Tv30 pzem(Serial2, PZEM_RX_PIN, PZEM_TX_PIN);
pg::PzemReader meter(pzem);
pg::EspNowSlaveTransport radio;
pg::Uplink uplink;

bool relayOn[NUM_CH];
int swStable[NUM_CH], swRaw[NUM_CH];
uint32_t swSince[NUM_CH];
uint32_t nextSampleAt = 0;
bool lossOff = false;

void setRelay(uint8_t ch, bool on, const char *why, bool force = false) {
  if (relayOn[ch] == on && !force) return;
  relayOn[ch] = on;
  digitalWrite(RELAY_PIN[ch], on ? RELAY_ON : RELAY_OFF);
  Serial.printf("[%s] -> %s (%s)\n", CH_NAME[ch], on ? "BAT" : "TAT", why);
}

void pollSwitches() {
  const uint32_t now = millis();
  for (uint8_t i = 0; i < NUM_CH; i++) {
    int r = digitalRead(SWITCH_PIN[i]);
    if (r != swRaw[i]) { swRaw[i] = r; swSince[i] = now; }
    if (swRaw[i] != swStable[i] && now - swSince[i] >= DEBOUNCE_MS) {
      swStable[i] = swRaw[i];
      setRelay(i, swStable[i] == LOW, "cong tac tai tu");
    }
  }
}

uint16_t statusNow() {
  uint16_t m = 0;
  for (uint8_t i = 0; i < NUM_CH; i++) if (relayOn[i]) m |= 1 << i;
  if (meter.faulty()) m |= pg::ST_PZEM_FAULT;
  return m;
}

// Lệnh từ web (qua master). Trả kết quả cho master.
uint8_t onCommand(uint8_t ch, bool on) {
  lossOff = false;
  setRelay(ch, on, "lenh web");
  return pg::CMD_DONE;
}

void checkLinkLoss() {
#if PG_DEN_QUAT_OFF_ON_LOSS
  if (!lossOff && uplink.msSinceContact() > PG_LINK_FAILSAFE_MS) {
    lossOff = true;
    Serial.println("Mat lien lac master qua lau -> tat het (PG_DEN_QUAT_OFF_ON_LOSS = 1)");
    for (uint8_t i = 0; i < NUM_CH; i++) setRelay(i, false, "mat lien lac");
  }
#endif
}

void takeSample() {
  pg::Sample s;
  if (!meter.read(s)) {
    Serial.println("PZEM1 khong tra loi (Q1 cat / dut day TTL) - bo qua chu ky nay.");
    return;
  }
  s.status = statusNow();
  uplink.push(s);
  pg::printSample("PZEM1", s);
}

void handleSerial() {
  if (!Serial.available()) return;
  String l = Serial.readStringUntil('\n');
  l.trim();
  int ch; char st[8];
  if (l == "stat") {
    uplink.printStats();
    Serial.printf("PZEM doc ok %lu, loi %lu | relay:", (unsigned long)meter.okCount(), (unsigned long)meter.failCount());
    for (uint8_t i = 0; i < NUM_CH; i++) Serial.printf(" %s=%s", CH_NAME[i], relayOn[i] ? "BAT" : "tat");
    Serial.println();
  } else if (l == "mac") {
    pg::printOwnMac();
  } else if (sscanf(l.c_str(), "relay %d %7s", &ch, st) == 2 && ch >= 1 && ch <= NUM_CH) {
    setRelay(ch - 1, strcmp(st, "on") == 0, "Serial");   // thử tại chỗ, không cần master
  } else if (l.length()) {
    Serial.println("Lenh: stat | mac | relay <1-4> <on|off>");
  }
}

void setup() {
  Serial.begin(115200);
  Serial.setTimeout(50);   // đọc lệnh Serial không chặn loop() lâu
  delay(100);
  // Relay trước tiên: điều khiển bằng công tắc chạy ngay cả khi chưa có master.
  for (uint8_t i = 0; i < NUM_CH; i++) {
    digitalWrite(RELAY_PIN[i], RELAY_OFF);
    pinMode(RELAY_PIN[i], OUTPUT);
    pinMode(SWITCH_PIN[i], INPUT_PULLUP);
  }
  pinMode(LED_PIN, OUTPUT);
  delay(5);
  for (uint8_t i = 0; i < NUM_CH; i++) {
    swRaw[i] = swStable[i] = digitalRead(SWITCH_PIN[i]);
    swSince[i] = millis();
    setRelay(i, swStable[i] == LOW, "vi tri cong tac khi khoi dong", true);
  }
  Serial2.begin(9600, SERIAL_8N1, PZEM_RX_PIN, PZEM_TX_PIN);

  Serial.printf("\n=== SLAVE TU DEN-QUAT (node %u, ESP-NOW) fw %u.%u | reset: %s ===\n", PG_NODE_DEN_QUAT,
                PG_FW_MAJOR, PG_FW_MINOR, pg::resetReasonText(esp_reset_reason()));
  if (!radio.begin()) { Serial.println("ESP-NOW khoi tao loi -> khoi dong lai"); delay(1000); ESP.restart(); }
  pg::printOwnMac();   // điền vào PG_MAC_DEN_QUAT (pg_secrets.h) nếu muốn master lọc theo MAC
  uplink.begin(&radio, PG_NODE_DEN_QUAT, PG_LINK_KEY_DEN_QUAT, NUM_CH, onCommand, statusNow, pg::TIMING_ESPNOW);
  pg::wdtBegin(PG_WDT_SLAVE_S);
  nextSampleAt = millis() + 1500;
}

void loop() {
  pg::wdtFeed();
  pollSwitches();
  uplink.loop();
  checkLinkLoss();
  if (pg::due(millis(), nextSampleAt)) {
    nextSampleAt = millis() + PG_SAMPLE_PERIOD_MS + random(0, PG_SAMPLE_JITTER_MS);
    takeSample();
  }
  digitalWrite(LED_PIN, uplink.linked() ? HIGH : ((millis() / 150) & 1));
  handleSerial();
  delay(2);
}
