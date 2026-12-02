// PowerGrid SLAVE node: PZEM-004T v3 + 4 relay/công tắc, gửi dữ liệu về MASTER qua ESP-NOW.
// Thư viện: PZEM004Tv30 (mandulaj), ESP32 board package (>= 2.0.5).
// Sao chép secrets.example.h thành secrets.h và điền giá trị trước khi nạp.
#include <Arduino.h>
#include <WiFi.h>
#include <esp_now.h>
#include <esp_wifi.h>
#include <esp_system.h>
#include <PZEM004Tv30.h>
#include "secrets.h"
#include "protocol.h"

static_assert(sizeof(ESPNOW_PMK) == 17, "ESPNOW_PMK phải đúng 16 ký tự");
static_assert(sizeof(ESPNOW_LMK) == 17, "ESPNOW_LMK phải đúng 16 ký tự");

#if __has_include(<esp_mac.h>)
  #include <esp_mac.h>
#endif 

// ---------------------------------------------------------------------------
// RELAY / BUTTON SECTION (giữ nguyên hành vi cũ: relay bám theo vị trí công tắc)
// ---------------------------------------------------------------------------
#define RELAY_ON  HIGH
#define RELAY_OFF LOW

struct RelayChannel {
  uint8_t buttonPin;
  uint8_t relayPin;
  uint8_t relayState;
  int lastButtonState;
  int buttonState;
  unsigned long lastDebounceTime;
};

// Relay: 18, 19, 22, 23 | Công tắc: 13, 14, 26, 27
RelayChannel channels[] = {
  {13, 18, RELAY_OFF, HIGH, HIGH, 0},
  {14, 19, RELAY_OFF, HIGH, HIGH, 0},
  {26, 22, RELAY_OFF, HIGH, HIGH, 0},
  {27, 23, RELAY_OFF, HIGH, HIGH, 0}
};

constexpr int NUM_CHANNELS = sizeof(channels) / sizeof(channels[0]);
static_assert(NUM_CHANNELS == NUM_RELAYS, "Số kênh phải khớp NUM_RELAYS trong protocol.h");
const unsigned long DEBOUNCE_DELAY = 50;

volatile bool relayDirty = false;                    // trạng thái relay đổi -> cần báo master
volatile int8_t remoteCmd[NUM_CHANNELS] = {-1, -1, -1, -1}; // lệnh từ master (-1 = không có)

void setRelay(int i, uint8_t state) {
  channels[i].relayState = state;
  digitalWrite(channels[i].relayPin, state);
  relayDirty = true;
}

uint8_t relayMask() {
  uint8_t m = 0;
  for (int i = 0; i < NUM_CHANNELS; i++) if (channels[i].relayState == RELAY_ON) m |= (1 << i);
  return m;
}

void handlePhysicalButtons() {
  for (int i = 0; i < NUM_CHANNELS; i++) {
    int reading = digitalRead(channels[i].buttonPin);
    if (reading != channels[i].lastButtonState) channels[i].lastDebounceTime = millis();

    if ((millis() - channels[i].lastDebounceTime) > DEBOUNCE_DELAY) {
      if (reading != channels[i].buttonState) {
        channels[i].buttonState = reading;
        // Công tắc vật lý luôn được ưu tiên: đổi vị trí công tắc sẽ ghi đè lệnh từ xa.
        setRelay(i, (reading == LOW) ? RELAY_ON : RELAY_OFF);
        Serial.printf("Công tắc [GPIO %u] -> Relay [GPIO %u]: %s\n",
                      channels[i].buttonPin, channels[i].relayPin,
                      channels[i].relayState == RELAY_ON ? "BẬT (HIGH)" : "TẮT (LOW)");
      }
    }
    channels[i].lastButtonState = reading;
  }
}

void applyRemoteCommands() {
  for (int i = 0; i < NUM_CHANNELS; i++) {
    int8_t c = remoteCmd[i];
    if (c < 0) continue;
    remoteCmd[i] = -1;
    setRelay(i, c ? RELAY_ON : RELAY_OFF);
    Serial.printf("Lệnh từ MASTER -> Relay %d: %s\n", i + 1, c ? "BẬT" : "TẮT");
  }
}

void setupRelays() {
  for (int i = 0; i < NUM_CHANNELS; i++) {
    pinMode(channels[i].buttonPin, INPUT_PULLUP);
    pinMode(channels[i].relayPin, OUTPUT);
    delayMicroseconds(50);
    int reading = digitalRead(channels[i].buttonPin);
    channels[i].lastButtonState = reading;
    channels[i].buttonState = reading;
    setRelay(i, (reading == LOW) ? RELAY_ON : RELAY_OFF);

    if (channels[i].buttonPin == PZEM_RX_PIN || channels[i].buttonPin == PZEM_TX_PIN ||
        channels[i].relayPin == PZEM_RX_PIN || channels[i].relayPin == PZEM_TX_PIN) {
      Serial.printf("CẢNH BÁO: kênh %d trùng chân với PZEM UART.\n", i + 1);
    }
  }
}

// ---------------------------------------------------------------------------
// ESP-NOW / TELEMETRY SECTION
// ---------------------------------------------------------------------------
PZEM004Tv30 pzem(Serial2, PZEM_RX_PIN, PZEM_TX_PIN);
const uint8_t masterMac[6] = MASTER_MAC;

constexpr unsigned long SAMPLE_INTERVAL_MS = 10000;
constexpr unsigned long RETRY_MS = 3000;            // gửi lại mẫu nếu chưa có ACK
constexpr unsigned long HUNT_INTERVAL_MS = 3000;    // thử dò kênh lại khi mất liên lạc
constexpr unsigned long STALE_MS = 9UL * 60 * 1000; // bỏ mẫu quá cũ

uint32_t bootId;
uint32_t sequence = 0;
uint8_t currentChannel = 1;
bool linked = false;
uint8_t failCount = 0;

volatile bool sendDone = false, sendOk = false;
volatile bool ackFlag = false;
volatile uint32_t ackSeq = 0;

MsgTelemetry pending;
bool hasPending = false;
unsigned long pendingCreated = 0, lastTx = 0, lastHunt = 0, lastSample = 0, lastRelayTx = 0;

void onSent(ESPNOW_SENT_ARGS) {
  sendOk = (status == ESP_NOW_SEND_SUCCESS); // SUCCESS = master đã ACK ở tầng MAC
  sendDone = true;
}

void onRecv(ESPNOW_RECV_ARGS) {
  if (memcmp(ESPNOW_SRC(src), masterMac, 6) != 0 || len < (int)sizeof(MsgHeader)) return;
  MsgHeader h;
  memcpy(&h, data, sizeof(h));
  if (h.version != PROTO_VERSION) return;

  if (h.type == MSG_TELEMETRY_ACK && len >= (int)sizeof(MsgAck)) {
    MsgAck a;
    memcpy(&a, data, sizeof(a));
    if (a.bootId == bootId) { ackSeq = a.h.seq; ackFlag = true; }
  } else if (h.type == MSG_RELAY_CMD && len >= (int)sizeof(MsgRelayCmd)) {
    MsgRelayCmd c;
    memcpy(&c, data, sizeof(c));
    if (c.channel < NUM_CHANNELS && c.state <= 1) remoteCmd[c.channel] = c.state; // áp dụng trong loop()
  }
}

// Gửi 1 gói và chờ callback (vẫn quét công tắc trong lúc chờ).
bool rawSend(const void *p, size_t n, unsigned long waitMs) {
  sendDone = false; sendOk = false;
  if (esp_now_send(masterMac, (const uint8_t *)p, n) != ESP_OK) return false;
  unsigned long t = millis();
  while (!sendDone && millis() - t < waitMs) { handlePhysicalButtons(); delay(1); }
  return sendDone && sendOk;
}

bool sendToMaster(const void *p, size_t n) {
  bool ok = rawSend(p, n, 150);
  if (ok) { failCount = 0; linked = true; }
  else if (++failCount >= 3) linked = false; // 3 lần liên tiếp thất bại -> dò kênh lại
  return ok;
}

// Master đang kết nối WiFi router nên nằm ở kênh của router. Slave thử lần lượt kênh 1..13:
// gửi HELLO, kênh nào master ACK thì khoá kênh đó.
bool huntChannel() {
  MsgHello hello;
  initHeader(hello.h, MSG_HELLO, 0);
  hello.bootId = bootId;
  hello.relayMask = relayMask();
  for (uint8_t k = 0; k < 13; k++) {
    uint8_t ch = ((currentChannel - 1 + k) % 13) + 1;
    esp_wifi_set_channel(ch, WIFI_SECOND_CHAN_NONE);
    if (rawSend(&hello, sizeof(hello), 120)) {
      currentChannel = ch; linked = true; failCount = 0;
      Serial.printf("Đã kết nối MASTER trên kênh %u\n", ch);
      return true;
    }
  }
  linked = false;
  Serial.println("Chưa thấy MASTER, sẽ thử lại...");
  return false;
}

bool prepareSample() {
  float v = pzem.voltage(), i = pzem.current(), p = pzem.power();
  float e = pzem.energy(), f = pzem.frequency(), pf = pzem.pf();
  if (isnan(v) || isnan(i) || isnan(p) || isnan(e) || isnan(f) || isnan(pf)) {
    Serial.println("Sensor unavailable; no fabricated values sent.");
    return false;
  }
  memset(&pending, 0, sizeof(pending));
  initHeader(pending.h, MSG_TELEMETRY, sequence++);
  pending.bootId = bootId;
  pending.voltage = v; pending.current = i; pending.powerW = p;
  pending.energyKwh = e; // kWh tích luỹ, không reset sau khi gửi
  pending.frequency = f; pending.powerFactor = pf;
  pending.relayMask = relayMask();
  hasPending = true;
  pendingCreated = millis();
  lastTx = millis() - RETRY_MS; // gửi ngay
  return true;
}

void sendRelayStateIfNeeded() {
  if (!relayDirty || !linked || millis() - lastRelayTx < 1000) return;
  lastRelayTx = millis();
  relayDirty = false;
  MsgRelayState m;
  initHeader(m.h, MSG_RELAY_STATE, 0);
  m.relayMask = relayMask();
  if (!sendToMaster(&m, sizeof(m))) relayDirty = true; // thử lại lần sau
}

// ---------------------------------------------------------------------------
void setup() {
  Serial.begin(115200);
  setupRelays(); // Relay trước tiên: điều khiển tay hoạt động kể cả khi mất liên lạc với master.

  bootId = esp_random();
  WiFi.mode(WIFI_STA);
  WiFi.disconnect();
  esp_wifi_set_channel(currentChannel, WIFI_SECOND_CHAN_NONE);
  uint8_t mac[6];
  esp_read_mac(mac, ESP_MAC_WIFI_STA);   // đọc thẳng từ chip, không phụ thuộc WiFi đã bật hay chưa
  Serial.printf("SLAVE MAC: %02X:%02X:%02X:%02X:%02X:%02X\n", mac[0], mac[1], mac[2], mac[3], mac[4], mac[5]);
  Serial.printf("Dạng C++: {0x%02X, 0x%02X, 0x%02X, 0x%02X, 0x%02X, 0x%02X}\n", mac[0], mac[1], mac[2], mac[3], mac[4], mac[5]);

  if (esp_now_init() != ESP_OK) {
    Serial.println("ESP-NOW init lỗi, khởi động lại...");
    delay(1000);
    ESP.restart();
  }
  esp_now_set_pmk((const uint8_t *)ESPNOW_PMK);
  esp_now_register_send_cb(onSent);
  esp_now_register_recv_cb(onRecv);

  esp_now_peer_info_t peer = {};
  memcpy(peer.peer_addr, masterMac, 6);
  peer.channel = 0; // 0 = dùng kênh hiện tại
  peer.ifidx = WIFI_IF_STA;
  peer.encrypt = true;
  memcpy(peer.lmk, ESPNOW_LMK, 16);
  if (esp_now_add_peer(&peer) != ESP_OK) Serial.println("Không thêm được peer MASTER.");

  huntChannel();
  lastHunt = millis();
  Serial.println("--- ĐÃ KHỞI TẠO XONG SLAVE 4 RELAY ---");
}

void loop() {
  handlePhysicalButtons(); // luôn quét nút ở mọi vòng lặp
  applyRemoteCommands();

  if (ackFlag) {
    ackFlag = false;
    if (hasPending && ackSeq == pending.h.seq) hasPending = false;
  }

  if (!linked && millis() - lastHunt >= HUNT_INTERVAL_MS) {
    lastHunt = millis();
    huntChannel();
  }

  sendRelayStateIfNeeded();

  if (!hasPending && millis() - lastSample >= SAMPLE_INTERVAL_MS) {
    lastSample = millis();
    prepareSample();
  }

  if (hasPending) {
    if (millis() - pendingCreated > STALE_MS) { hasPending = false; return; }
    if (linked && millis() - lastTx >= RETRY_MS) {
      lastTx = millis();
      // Gửi lại cùng seq nếu chưa có ACK -> master tự khử trùng lặp.
      bool ok = sendToMaster(&pending, sizeof(pending));
      Serial.printf("Telemetry seq=%lu -> %s\n", (unsigned long)pending.h.seq, ok ? "đã tới MASTER" : "lỗi gửi");
    }
  }
}
