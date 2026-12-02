// =====================================================================================================
//  SLAVE TỦ TỔNG MSB (tủ 1) – node 1, deviceId "main-cabinet" (web: tủ "cabinet-main")
//  Bản vẽ: Ban_ve/Tu_tong – TUT_SO_DO_DONG_LUC (MSB-DK-01), TUT_SO_DO_KET_NOI_NODE (MSB-KN-01).
//
//  CHỈ GIÁM SÁT – không có lệnh đóng/cắt từ xa (không cho cắt điện cả tòa nhà qua web).
//   - PZEM0 (PZEM-004T v3 100A + CT): áp lấy TRƯỚC Q0 qua cầu chì F1 (biết lưới còn điện khi Q0 cắt),
//     CT kẹp SAU Q0 -> dòng / công suất / điện năng của toàn tòa nhà.
//   - Trạng thái gửi lên web (relays[0..2]):
//       bit0 = Q0 ĐÓNG    (tiếp điểm phụ iOF, đóng khi Q0 đóng)            GPIO32
//       bit1 = Q0 NHẢY    (tiếp điểm báo sự cố iSD, đóng khi Q0 tác động)  GPIO33
//       bit2 = SPD HỎNG   (tiếp điểm báo từ xa NC của SPD, hở khi hỏng)    GPIO27
//     Đổi trạng thái được báo NGAY (không đợi chu kỳ 5 s).
//   - Nguồn node lấy TRƯỚC Q0 (F2 -> HLK-5M05) nên Q0 nhảy node vẫn báo về được.
//
//  ĐƯỜNG TRUYỀN: ESP-NOW (PG_TU_TONG_LINK trong pg_config.h). Có thể đổi sang LoRa E32 (GPIO16/17 như MSB-KN-01).
//
//  ĐI DÂY (MSB-KN-01):
//    PZEM0: TX -> GPIO25 (RX1), RX <- GPIO26 (TX1), "5V" <- 3V3, GND chung. Một PZEM: địa chỉ chung 0xF8.
//    iOF, iSD, SPD: tiếp điểm KHÔ đấu giữa GPIO và GND (INPUT_PULLUP), dây tín hiệu đi máng riêng.
//    (LoRa) E32: M0 = M1 = GND, TXD -> GPIO16, RXD <- GPIO17, VCC 3,3 V riêng (AMS1117) + tụ 470 µF.
//    LED trên board (GPIO2): sáng liên tục = đã nối master, nháy nhanh = đang dò master.
//
//  Thư viện: PowerGridCommon (thư mục libraries/), PZEM004Tv30 (mandulaj). Board: "ESP32 Dev Module".
//  Serial 115200: gõ "stat" xem thống kê, "mac" xem MAC.
// =====================================================================================================
#include <PowerGridCommon.h>
#include <pg_pzem.h>

#define PZEM_RX_PIN 25
#define PZEM_TX_PIN 26
#define Q0_OF_PIN   32   // LOW = iOF đóng = Q0 ĐÓNG
#define Q0_SD_PIN   33   // LOW = iSD đóng = Q0 NHẢY do sự cố
#define SPD_OK_PIN  27   // LOW = NC của SPD còn đóng = SPD tốt (đứt dây cũng báo HỎNG)
#define LORA_RX_PIN 16
#define LORA_TX_PIN 17
#define LED_PIN     2
constexpr uint32_t DEBOUNCE_MS = 80;

PZEM004Tv30 pzem(Serial1, PZEM_RX_PIN, PZEM_TX_PIN);
pg::PzemReader meter(pzem);
pg::Uplink uplink;
#if PG_TU_TONG_LINK == PG_LINK_LORA
pg::LoraSlaveTransport radio;
#else
pg::EspNowSlaveTransport radio;
#endif

uint8_t rawMask = 0, stableMask = 0;
uint32_t rawSince = 0, nextSampleAt = 0;

uint8_t readInputs() {
  uint8_t m = 0;
  if (digitalRead(Q0_OF_PIN) == LOW) m |= 0x01;
  if (digitalRead(Q0_SD_PIN) == LOW) m |= 0x02;
  if (digitalRead(SPD_OK_PIN) != LOW) m |= 0x04;
  return m;
}

void pollInputs() {
  uint8_t m = readInputs();
  if (m != rawMask) { rawMask = m; rawSince = millis(); }
  if (rawMask != stableMask && millis() - rawSince >= DEBOUNCE_MS) {
    stableMask = rawMask;
    Serial.printf("Q0 %s%s | SPD %s\n", stableMask & 1 ? "DONG" : "CAT", stableMask & 2 ? " (NHAY SU CO)" : "",
                  stableMask & 4 ? "HONG" : "OK");
  }
}

uint16_t statusNow() { return stableMask | (meter.faulty() ? pg::ST_PZEM_FAULT : 0); }

void takeSample() {
  pg::Sample s;
  if (!meter.read(s)) {
    Serial.println("PZEM0 khong tra loi (mat ap do / dut day TTL) - bo qua chu ky nay.");
    return;
  }
  s.status = statusNow();
  uplink.push(s);
  pg::printSample("PZEM0", s);
}

void handleSerial() {
  if (!Serial.available()) return;
  String l = Serial.readStringUntil('\n');
  l.trim();
  if (l == "stat") {
    uplink.printStats();
    Serial.printf("PZEM doc ok %lu, loi %lu | Q0 %s, SPD %s\n", (unsigned long)meter.okCount(),
                  (unsigned long)meter.failCount(), stableMask & 2 ? "NHAY" : (stableMask & 1 ? "DONG" : "CAT"),
                  stableMask & 4 ? "HONG" : "OK");
  } else if (l == "mac") {
    pg::printOwnMac();
  } else if (l.length()) {
    Serial.println("Lenh: stat | mac");
  }
}

void setup() {
  Serial.begin(115200);
  Serial.setTimeout(50);   // đọc lệnh Serial không chặn loop() lâu
  delay(100);
  pinMode(Q0_OF_PIN, INPUT_PULLUP);
  pinMode(Q0_SD_PIN, INPUT_PULLUP);
  pinMode(SPD_OK_PIN, INPUT_PULLUP);
  pinMode(LED_PIN, OUTPUT);
  delay(5);
  stableMask = rawMask = readInputs();
  Serial1.begin(9600, SERIAL_8N1, PZEM_RX_PIN, PZEM_TX_PIN);

  Serial.printf("\n=== SLAVE TU TONG MSB (node %u, %s) fw %u.%u | reset: %s ===\n", PG_NODE_TU_TONG,
                PG_TU_TONG_LINK == PG_LINK_LORA ? "LoRa E32" : "ESP-NOW", PG_FW_MAJOR, PG_FW_MINOR,
                pg::resetReasonText(esp_reset_reason()));
#if PG_TU_TONG_LINK == PG_LINK_LORA
  WiFi.mode(WIFI_OFF);
  radio.begin(Serial2, LORA_RX_PIN, LORA_TX_PIN);
#else
  if (!radio.begin()) { Serial.println("ESP-NOW khoi tao loi -> khoi dong lai"); delay(1000); ESP.restart(); }
  pg::printOwnMac();   // điền vào PG_MAC_TU_TONG (pg_secrets.h) nếu muốn master lọc theo MAC
#endif
  uplink.begin(&radio, PG_NODE_TU_TONG, PG_LINK_KEY_TU_TONG, 0, nullptr, statusNow,
               PG_TU_TONG_LINK == PG_LINK_LORA ? pg::TIMING_LORA : pg::TIMING_ESPNOW);
  pg::wdtBegin(PG_WDT_SLAVE_S);
  nextSampleAt = millis() + 1500;
}

void loop() {
  pg::wdtFeed();
  pollInputs();
  uplink.loop();
  if (pg::due(millis(), nextSampleAt)) {
    nextSampleAt = millis() + PG_SAMPLE_PERIOD_MS + random(0, PG_SAMPLE_JITTER_MS);
    takeSample();
  }
  digitalWrite(LED_PIN, uplink.linked() ? HIGH : ((millis() / 150) & 1));
  handleSerial();
  delay(2);
}
