// PowerGrid NODE (LoRa) – TỦ TỔNG MSB (tầng hầm): đo TỔNG điện năng của cả tòa nhà và giám sát MCCB tổng.
// Bản vẽ: Ban_ve/Tu_tong (MSB-DK-01 mạch động lực, MSB-KN-01 chân node, MSB-LA-01 bố trí), SYS-01 sơ đồ trục.
//
// THIẾT BỊ WEB: "main-cabinet" (LoRa ID 3, MASTER slot SLAVE5, tủ "cabinet-main").
//   Số đo : PZEM-004T 100A. Áp đo TRƯỚC MCCB Q0 (qua cầu chì F1) -> còn thấy điện lưới khi MCCB cắt;
//           CT đặt SAU MCCB -> dòng / công suất / điện năng của TOÀN BỘ tòa nhà.
//   Trạng thái (relayMask, không có lệnh điều khiển – KHÔNG cho cắt điện tòa nhà từ xa):
//     bit0 = MCCB ĐÓNG      (tiếp điểm phụ OF: đóng khi MCCB đóng)          -> GPIO32
//     bit1 = MCCB NHẢY      (tiếp điểm báo sự cố SD: đóng khi MCCB tác động) -> GPIO33
//     bit2 = SPD HỎNG       (tiếp điểm báo từ xa của SPD: NC, hở khi hỏng)   -> GPIO27
//   Web hiển thị: lưới CÓ/MẤT (theo U), MCCB ĐÓNG / CẮT TAY / NHẢY, SPD OK / HỎNG.
//
// NGUỒN NODE lấy TRƯỚC MCCB (cầu chì F2 -> HLK-5M05 U1) để khi MCCB nhảy node vẫn báo được về phòng kỹ thuật.
// Mất điện lưới hoàn toàn thì node tắt theo -> web báo "mất kết nối tủ tổng" sau 60 s (cũng là cảnh báo).
//
// ĐI DÂY (khớp MSB-KN-01): tiếp điểm OF, SD, SPD là tiếp điểm KHÔ -> đấu giữa GPIO và GND, INPUT_PULLUP,
// dây tín hiệu đi riêng máng với dây động lực. E32 và PZEM đấu như node tủ tầng 2.
//   E32: M0, M1 -> GND ; RXD -> GPIO17 ; TXD -> GPIO16 ; VCC 3,3V (AMS1117 riêng)
//   PZEM: TX -> GPIO25 ; RX -> GPIO26 ; 5V -> 3,3V (1 PZEM: địa chỉ chung 0xF8)

#include <Arduino.h>
#include "LoRa_E32.h"
#include <PZEM004Tv30.h>
#include "protocol.h"   // Phải giữ đồng bộ với protocol.h của MASTER

#define LORA_ID         3        // khớp SLAVE5_LORA_ID trong master_config.h
#define LORA_RF_ADDRESS 9
#define LORA_RF_CHANNEL 24       // 0x18 = 434 MHz
#define LORA_RX_PIN 16
#define LORA_TX_PIN 17
#define LORA_UART_BAUD 9600
#define LORA_KEY "CHANGE_ME_LORA_KEY_32_CHARACTERS"   // giống MASTER

#define PZEM_RX_PIN 25
#define PZEM_TX_PIN 26
#define PZEM_ADDR   0xF8

#define MCCB_OF_PIN  32          // LOW = tiếp điểm OF đóng = MCCB đang ĐÓNG
#define MCCB_SD_PIN  33          // LOW = tiếp điểm SD đóng = MCCB đã NHẢY do quá tải / ngắn mạch
#define SPD_OK_PIN   27          // LOW = tiếp điểm NC của SPD còn đóng = SPD tốt (đứt dây cũng báo HỎNG)

constexpr unsigned long SEND_INTERVAL_MS = 5000;
constexpr unsigned long SEND_JITTER_MS   = 400;
constexpr unsigned long ACK_TIMEOUT_MS   = 1200;
constexpr uint8_t       MAX_RETRY        = 4;
constexpr unsigned long DEBOUNCE_MS      = 80;

HardwareSerial pzemSerial(1);
PZEM004Tv30 pzem(pzemSerial, PZEM_RX_PIN, PZEM_TX_PIN, PZEM_ADDR);
LoRa_E32 e32(&Serial2, UART_BPS_RATE_9600);

uint32_t bootId, seq = 0;
unsigned long lastSend = 0, currentInterval = SEND_INTERVAL_MS;
bool waiting = false, ackReceived = false;
uint32_t waitingSeq = 0;
uint8_t stableMask = 0, rawMask = 0, reportedMask = 0xFF;
unsigned long rawSince = 0;

bool sendLoraFrame(const void *msg, size_t len) {
  if (len > LORA_MAX_PAYLOAD) return false;
  LoraFrame f{};
  f.nodeId = LORA_ID;
  f.len = (uint8_t)len;
  memcpy(f.payload, msg, len);
  if (!loraSign(LORA_KEY, f)) return false;
  return e32.sendMessage(&f, sizeof(f)).code == E32_SUCCESS;
}

bool receiveLoraFrame(LoraFrame &frame) {
  if (e32.available() < 1) return false;
  ResponseStructContainer rsc = e32.receiveMessage(sizeof(LoraFrame));
  if (rsc.status.code != E32_SUCCESS) { rsc.close(); return false; }
  memcpy(&frame, rsc.data, sizeof(frame));
  rsc.close();
  if (frame.len > sizeof(frame.payload) || !loraVerify(LORA_KEY, frame)) frame.len = 0;
  return true;
}

uint8_t readInputs() {
  uint8_t m = 0;
  if (digitalRead(MCCB_OF_PIN) == LOW) m |= 0x01;
  if (digitalRead(MCCB_SD_PIN) == LOW) m |= 0x02;
  if (digitalRead(SPD_OK_PIN) != LOW)  m |= 0x04;
  return m;
}

void sendState() {
  MsgRelayState r;
  initHeader(r.h, MSG_RELAY_STATE, 0);
  r.relayMask = stableMask;
  reportedMask = stableMask;
  sendLoraFrame(&r, sizeof(r));
}

// Lọc dội tiếp điểm, báo web NGAY khi MCCB đổi trạng thái (không đợi chu kỳ 5 s).
void pollInputs() {
  uint8_t m = readInputs();
  if (m != rawMask) { rawMask = m; rawSince = millis(); }
  if (rawMask != stableMask && millis() - rawSince >= DEBOUNCE_MS) {
    stableMask = rawMask;
    Serial.printf("MCCB %s%s | SPD %s\n", stableMask & 1 ? "DONG" : "CAT", stableMask & 2 ? " (NHAY SU CO)" : "",
                  stableMask & 4 ? "HONG" : "OK");
  }
  if (stableMask != reportedMask && !waiting) sendState();
}

void handleFrame(const LoraFrame &f) {
  if (f.nodeId != LORA_ID || f.len < sizeof(MsgHeader)) return;
  MsgHeader h;
  memcpy(&h, f.payload, sizeof(h));
  if (h.version != PROTO_VERSION) return;
  if (h.type == MSG_TELEMETRY_ACK && f.len >= sizeof(MsgAck)) {
    MsgAck a; memcpy(&a, f.payload, sizeof(a));
    if (a.bootId == bootId && waiting && a.h.seq == waitingSeq) ackReceived = true;
  } else if (h.type == MSG_RELAY_CMD) {
    Serial.println("Tu tong khong nhan lenh dieu khien tu xa (chu y an toan) -> bao lai trang thai.");
    sendState();
  }
}

void pollIncoming() {
  LoraFrame f{};
  while (receiveLoraFrame(f)) handleFrame(f);
}

void sendTelemetry() {
  float v = pzem.voltage(), c = pzem.current(), p = pzem.power(), e = pzem.energy(), fr = pzem.frequency(),
        pf = pzem.pf();
  if (isnan(v) || isnan(c) || isnan(p) || isnan(e) || isnan(fr) || isnan(pf)) {
    Serial.println("Khong doc duoc PZEM tong, bo qua chu ky nay.");
    return;
  }
  MsgTelemetry m;
  initHeader(m.h, MSG_TELEMETRY, seq);
  m.bootId = bootId;
  m.voltage = v; m.current = c; m.powerW = p; m.energyKwh = e; m.frequency = fr; m.powerFactor = pf;
  m.relayMask = stableMask;
  bool acked = false;
  for (uint8_t attempt = 0; attempt < MAX_RETRY && !acked; attempt++) {
    sendLoraFrame(&m, sizeof(m));
    waiting = true; waitingSeq = seq; ackReceived = false;
    unsigned long start = millis();
    while (millis() - start < ACK_TIMEOUT_MS && !ackReceived) { pollIncoming(); delay(5); }
    waiting = false;
    acked = ackReceived;
    if (!acked) delay(random(100, 400));
  }
  if (acked) reportedMask = m.relayMask;
  Serial.printf("Mau #%lu: %.1fV %.2fA %.0fW %.3fkWh MCCB=%s -> %s\n", (unsigned long)seq, v, c, p, e,
                stableMask & 2 ? "NHAY" : (stableMask & 1 ? "DONG" : "CAT"), acked ? "da ACK" : "KHONG ACK");
  seq++;
}

void setup() {
  Serial.begin(115200);
  pinMode(MCCB_OF_PIN, INPUT_PULLUP);
  pinMode(MCCB_SD_PIN, INPUT_PULLUP);
  pinMode(SPD_OK_PIN, INPUT_PULLUP);
  stableMask = rawMask = readInputs();
  pzemSerial.begin(9600, SERIAL_8N1, PZEM_RX_PIN, PZEM_TX_PIN);
  Serial2.begin(LORA_UART_BAUD, SERIAL_8N1, LORA_RX_PIN, LORA_TX_PIN);
  e32.begin();
  randomSeed((uint32_t)esp_random());
  bootId = (uint32_t)esp_random();
  Serial.printf("Node LoRa TU TONG MSB: ID %u, channel %u, bootId=0x%08lX\n", LORA_ID, LORA_RF_CHANNEL,
                (unsigned long)bootId);
  delay(random(200, 1500));                // lệch pha với node tủ tầng 2 khi cả tòa nhà có điện lại cùng lúc
  MsgHello hello{};
  initHeader(hello.h, MSG_HELLO, 0);
  hello.bootId = bootId;
  hello.relayMask = stableMask;
  sendLoraFrame(&hello, sizeof(hello));
  lastSend = millis() - SEND_INTERVAL_MS + 1500;
}

void loop() {
  pollIncoming();
  pollInputs();
  if (millis() - lastSend < currentInterval) return;
  lastSend = millis();
  currentInterval = SEND_INTERVAL_MS + random(0, SEND_JITTER_MS);
  sendTelemetry();
}
