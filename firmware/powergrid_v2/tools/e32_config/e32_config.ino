// =====================================================================================================
//  CÔNG CỤ CÀI THÔNG SỐ E32-433T20D (chạy MỘT LẦN cho mỗi module: module của master, tủ RTU, tủ tổng nếu dùng LoRa)
//
//  Vì sao cần: trên mạch node và master, E32 có M0 = M1 = GND (chế độ truyền trong suốt) nên firmware không vào
//  được chế độ cài đặt. Rút module E32 khỏi đế (A3), cắm tạm vào một ESP32 bất kỳ theo sơ đồ dưới rồi nạp sketch này.
//
//  ĐẤU TẠM (breadboard):
//    E32 M0  -> GPIO4      E32 M1  -> GPIO5      (hoặc nối tay cả hai lên 3V3, đặt E32_M0_PIN/E32_M1_PIN = -1)
//    E32 TXD -> GPIO16     E32 RXD <- GPIO17     E32 AUX -> GPIO18 (tuỳ chọn, -1 nếu không nối)
//    E32 VCC -> 3V3 (tốt nhất nguồn riêng 3,3 V ≥ 200 mA), GND chung.  GẮN ANTEN trước khi cấp điện.
//
//  Thông số ghi (lấy từ pg_config.h): ADDH:ADDL = 0x0009, CHAN = 0x18 (434 MHz), UART 9600 8N1,
//  tốc độ vô tuyến 2,4 kbps, truyền trong suốt, IO push-pull, wake-up 250 ms, FEC bật, công suất PG_LORA_POWER_CODE.
//  Serial 115200: tự đọc -> ghi (lưu vào EEPROM của E32) -> đọc lại kiểm tra. Gõ "doc" để chỉ đọc, "ghi" để ghi lại.
// =====================================================================================================
#include <Arduino.h>
#include <pg_config.h>   // chỉ lấy hằng số cấu hình, không cần pg_secrets.h

#define E32_M0_PIN  4
#define E32_M1_PIN  5
#define E32_AUX_PIN 18
#define E32_RX_PIN  16   // ESP32 RX <- E32 TXD
#define E32_TX_PIN  17   // ESP32 TX -> E32 RXD

HardwareSerial &E32 = Serial2;

void waitAux() {
#if E32_AUX_PIN >= 0
  uint32_t t = millis();
  while (digitalRead(E32_AUX_PIN) == LOW && millis() - t < 1000) delay(2);
#endif
  delay(60);
}

void setMode(bool program) {
#if E32_M0_PIN >= 0
  digitalWrite(E32_M0_PIN, program ? HIGH : LOW);
  digitalWrite(E32_M1_PIN, program ? HIGH : LOW);
#endif
  delay(50);
  waitAux();
}

int readBytes(uint8_t *b, int n, uint32_t timeoutMs) {
  int got = 0;
  uint32_t t = millis();
  while (got < n && millis() - t < timeoutMs) {
    if (E32.available()) b[got++] = E32.read();
    else delay(1);
  }
  return got;
}

void flushRx() { while (E32.available()) E32.read(); }

bool readParams(uint8_t p[6]) {
  flushRx();
  const uint8_t cmd[3] = {0xC1, 0xC1, 0xC1};
  E32.write(cmd, 3);
  return readBytes(p, 6, 1000) == 6 && (p[0] == 0xC0 || p[0] == 0xC2);
}

void printParams(const uint8_t p[6]) {
  static const uint32_t BAUD[] = {1200, 2400, 4800, 9600, 19200, 38400, 57600, 115200};
  static const char *AIR[] = {"0,3k", "1,2k", "2,4k", "4,8k", "9,6k", "19,2k", "19,2k", "19,2k"};
  static const char *PWR[] = {"20 dBm", "17 dBm", "14 dBm", "10 dBm"};
  const uint8_t sped = p[3], opt = p[5];
  Serial.printf("  ADDH:ADDL = 0x%02X%02X | CHAN = 0x%02X (%u MHz)\n", p[1], p[2], p[4], 410 + p[4]);
  Serial.printf("  UART %lu bps, parity %s | air %s bps\n", (unsigned long)BAUD[(sped >> 3) & 7],
                ((sped >> 6) & 3) == 0 ? "8N1" : "KHAC 8N1", AIR[sped & 7]);
  Serial.printf("  %s | IO %s | wake %u ms | FEC %s | cong suat %s\n", opt & 0x80 ? "FIXED (dinh dia chi)" : "trong suot",
                opt & 0x40 ? "push-pull" : "open-drain", 250 * (((opt >> 3) & 7) + 1), opt & 0x04 ? "BAT" : "tat",
                PWR[opt & 3]);
}

void doRead() {
  setMode(true);
  uint8_t p[6];
  if (readParams(p)) {
    Serial.println("Thong so hien tai:");
    printParams(p);
  } else {
    Serial.println("KHONG doc duoc E32: kiem tra day TXD/RXD (bat cheo), M0/M1 = 1, nguon 3,3 V.");
  }
  flushRx();
  const uint8_t ver[3] = {0xC3, 0xC3, 0xC3};
  E32.write(ver, 3);
  uint8_t v[4];
  if (readBytes(v, 4, 500) == 4 && v[0] == 0xC3)
    Serial.printf("  Phien ban module: model 0x%02X, ver 0x%02X, tinh nang 0x%02X (0x32 = 433 MHz)\n", v[1], v[2], v[3]);
  setMode(false);
}

void doWrite() {
  const uint8_t sped = (0 << 6) | (3 << 3) | 2;                 // 8N1 | 9600 | 2,4 kbps  = 0x1A
  const uint8_t opt = (0 << 7) | (1 << 6) | (0 << 3) | (1 << 2) | (PG_LORA_POWER_CODE & 3);   // = 0x44 + công suất
  const uint8_t want[6] = {0xC0, (uint8_t)(PG_LORA_ADDRESS >> 8), (uint8_t)(PG_LORA_ADDRESS & 0xFF), sped,
                           (uint8_t)PG_LORA_CHANNEL, opt};
  setMode(true);
  flushRx();
  E32.write(want, 6);                                          // 0xC0 = ghi và LƯU khi mất điện
  uint8_t echo[6];
  int n = readBytes(echo, 6, 1200);
  waitAux();
  uint8_t p[6];
  bool ok = readParams(p) && memcmp(p + 1, want + 1, 5) == 0;
  Serial.printf("Ghi thong so (phan hoi %d byte): %s\n", n, ok ? "THANH CONG" : "THAT BAI");
  if (ok) printParams(p);
  setMode(false);
}

void setup() {
  Serial.begin(115200);
  delay(300);
#if E32_M0_PIN >= 0
  pinMode(E32_M0_PIN, OUTPUT);
  pinMode(E32_M1_PIN, OUTPUT);
#endif
#if E32_AUX_PIN >= 0
  pinMode(E32_AUX_PIN, INPUT_PULLUP);
#endif
  E32.begin(9600, SERIAL_8N1, E32_RX_PIN, E32_TX_PIN);         // chế độ cài đặt luôn 9600 8N1
  Serial.println("\n=== CAI THONG SO E32-433T20D ===");
  doRead();
  doWrite();
  Serial.println("Xong. Go 'doc' de doc lai, 'ghi' de ghi lai. Rut module, cam lai vao mach node/master.");
}

void loop() {
  if (!Serial.available()) return;
  String l = Serial.readStringUntil('\n');
  l.trim();
  if (l == "doc") doRead();
  else if (l == "ghi") doWrite();
}
