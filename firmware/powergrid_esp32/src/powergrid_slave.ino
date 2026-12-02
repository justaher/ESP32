// PowerGrid SLAVE node: PZEM-004T v3 + 4 relay/công tắc, gửi dữ liệu về MASTER qua ESP-NOW.
// Thư viện: PZEM004Tv30 (mandulaj), ESP32 board package (>= 2.0.5).
// Sao chép secrets.example.h thành secrets.h và điền giá trị trước khi nạp.
#include <Arduino.h>
#include <WiFi.h>
#include <esp_now.h>
#include <esp_wifi.h>
#include <esp_system.h>
#include <PZEM004Tv30.h>
#include "../secrets.h"
#include "../powergrid_slave/protocol.h"

static_assert(sizeof(ESPNOW_PMK) == 17, "ESPNOW_PMK phai dung 16 ky tu");
static_assert(sizeof(ESPNOW_LMK) == 17, "ESPNOW_LMK phai dung 16 ky tu");

#define RELAY_ON HIGH
#define RELAY_OFF LOW

struct RelayChannel {
  uint8_t buttonPin;
  uint8_t relayPin;
  uint8_t relayState;
  int lastButtonState;
  int buttonState;
  unsigned long lastDebounceTime;
};

RelayChannel channels[] = {
  {13, 18, RELAY_OFF, HIGH, HIGH, 0},
  {14, 19, RELAY_OFF, HIGH, HIGH, 0},
  {26, 22, RELAY_OFF, HIGH, HIGH, 0},
  {27, 23, RELAY_OFF, HIGH, HIGH, 0}
};

constexpr int NUM_CHANNELS = sizeof(channels) / sizeof(channels[0]);
static_assert(NUM_CHANNELS == NUM_RELAYS, "So kenh phai khop NUM_RELAYS trong protocol.h");
const unsigned long DEBOUNCE_DELAY = 50;

volatile bool relayDirty = false;
int8_t remoteCmd[NUM_CHANNELS] = {-1, -1, -1, -1};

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
    if ((millis() - channels[i].lastDebounceTime) > DEBOUNCE_DELAY && reading != channels[i].buttonState) {
      channels[i].buttonState = reading;
      setRelay(i, (reading == LOW) ? RELAY_ON : RELAY_OFF);
      Serial.printf("Cong tac [GPIO %u] -> Relay [GPIO %u]: %s\n", channels[i].buttonPin, channels[i].relayPin,
                    channels[i].relayState == RELAY_ON ? "BAT (HIGH)" : "TAT (LOW)");
    }
    channels[i].lastButtonState = reading;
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
        channels[i].relayPin == PZEM_RX_PIN || channels[i].relayPin == PZEM_TX_PIN)
      Serial.printf("CANH BAO: kenh %d trung chan voi PZEM UART.\n", i + 1);
  }
}

PZEM004Tv30 pzem(Serial2, PZEM_RX_PIN, PZEM_TX_PIN);
const uint8_t masterMac[6] = MASTER_MAC;
constexpr unsigned long SAMPLE_INTERVAL_MS = 10000;
constexpr unsigned long RETRY_MS = 3000;
constexpr unsigned long HUNT_INTERVAL_MS = 3000;
constexpr unsigned long STALE_MS = 9UL * 60 * 1000;
uint32_t bootId;
uint32_t sequence = 0;
uint8_t currentChannel = 1;
bool linked = false;
uint8_t failCount = 0;
portMUX_TYPE callbackMux = portMUX_INITIALIZER_UNLOCKED;
bool sendDone = false, sendOk = false;
bool ackFlag = false;
uint32_t ackSeq = 0;
MsgTelemetry pending;
bool hasPending = false;
unsigned long pendingCreated = 0, lastTx = 0, lastHunt = 0, lastSample = 0, lastRelayTx = 0;

void onSent(ESPNOW_SENT_ARGS) {
  portENTER_CRITICAL(&callbackMux);
  sendOk = (status == ESP_NOW_SEND_SUCCESS);
  sendDone = true;
  portEXIT_CRITICAL(&callbackMux);
}

void onRecv(ESPNOW_RECV_ARGS) {
  if (memcmp(ESPNOW_SRC(src), masterMac, 6) != 0 || len < (int)sizeof(MsgHeader)) return;
  MsgHeader h;
  memcpy(&h, data, sizeof(h));
  if (h.version != PROTO_VERSION) return;
  if (h.type == MSG_TELEMETRY_ACK && len >= (int)sizeof(MsgAck)) {
    MsgAck a;
    memcpy(&a, data, sizeof(a));
    if (a.bootId == bootId) {
      portENTER_CRITICAL(&callbackMux);
      ackSeq = a.h.seq;
      ackFlag = true;
      portEXIT_CRITICAL(&callbackMux);
    }
  } else if (h.type == MSG_RELAY_CMD && len >= (int)sizeof(MsgRelayCmd)) {
    MsgRelayCmd c;
    memcpy(&c, data, sizeof(c));
    if (c.channel < NUM_CHANNELS && c.state <= 1) {
      portENTER_CRITICAL(&callbackMux);
      remoteCmd[c.channel] = c.state;
      portEXIT_CRITICAL(&callbackMux);
    }
  }
}

bool rawSend(const void *p, size_t n, unsigned long waitMs) {
  portENTER_CRITICAL(&callbackMux);
  sendDone = false; sendOk = false;
  portEXIT_CRITICAL(&callbackMux);
  if (esp_now_send(masterMac, (const uint8_t *)p, n) != ESP_OK) return false;
  unsigned long t = millis();
  bool done;
  do {
    portENTER_CRITICAL(&callbackMux);
    done = sendDone;
    portEXIT_CRITICAL(&callbackMux);
    if (!done && millis() - t < waitMs) { handlePhysicalButtons(); delay(1); }
  } while (!done && millis() - t < waitMs);
  portENTER_CRITICAL(&callbackMux);
  bool ok = sendDone && sendOk;
  portEXIT_CRITICAL(&callbackMux);
  return ok;
}

bool sendToMaster(const void *p, size_t n) {
  bool ok = rawSend(p, n, 150);
  if (ok) { failCount = 0; linked = true; }
  else if (++failCount >= 3) linked = false;
  return ok;
}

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
      Serial.printf("Da ket noi MASTER tren kenh %u\n", ch);
      return true;
    }
  }
  linked = false;
  Serial.println("Chua thay MASTER, se thu lai...");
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
  pending.energyKwh = e;
  pending.frequency = f; pending.powerFactor = pf;
  pending.relayMask = relayMask();
  hasPending = true;
  pendingCreated = millis();
  lastTx = millis() - RETRY_MS;
  return true;
}

void sendRelayStateIfNeeded() {
  if (!relayDirty || !linked || millis() - lastRelayTx < 1000) return;
  lastRelayTx = millis();
  relayDirty = false;
  MsgRelayState m;
  initHeader(m.h, MSG_RELAY_STATE, 0);
  m.relayMask = relayMask();
  if (!sendToMaster(&m, sizeof(m))) relayDirty = true;
}

void setup() {
  Serial.begin(115200);
  setupRelays();
  bootId = esp_random();
  WiFi.mode(WIFI_STA);
  WiFi.disconnect();
  esp_wifi_set_channel(currentChannel, WIFI_SECOND_CHAN_NONE);
  Serial.printf("SLAVE MAC: %s\n", WiFi.macAddress().c_str());
  if (esp_now_init() != ESP_OK) {
    Serial.println("ESP-NOW init loi, khoi dong lai...");
    delay(1000);
    ESP.restart();
  }
  esp_now_set_pmk((const uint8_t *)ESPNOW_PMK);
  esp_now_register_send_cb(onSent);
  esp_now_register_recv_cb(onRecv);
  esp_now_peer_info_t peer = {};
  memcpy(peer.peer_addr, masterMac, 6);
  peer.channel = 0;
  peer.ifidx = WIFI_IF_STA;
  peer.encrypt = true;
  memcpy(peer.lmk, ESPNOW_LMK, 16);
  if (esp_now_add_peer(&peer) != ESP_OK) Serial.println("Khong them duoc peer MASTER.");
  huntChannel();
  lastHunt = millis();
  Serial.println("--- DA KHOI TAO XONG SLAVE 4 RELAY ---");
}

void loop() {
  handlePhysicalButtons();
  int8_t commands[NUM_CHANNELS];
  portENTER_CRITICAL(&callbackMux);
  memcpy(commands, remoteCmd, sizeof(commands));
  for (int i = 0; i < NUM_CHANNELS; i++) remoteCmd[i] = -1;
  bool haveAck = ackFlag;
  uint32_t receivedAckSeq = ackSeq;
  ackFlag = false;
  portEXIT_CRITICAL(&callbackMux);
  for (int i = 0; i < NUM_CHANNELS; i++) {
    if (commands[i] < 0) continue;
    setRelay(i, commands[i] ? RELAY_ON : RELAY_OFF);
    Serial.printf("Lenh tu MASTER -> Relay %d: %s\n", i + 1, commands[i] ? "BAT" : "TAT");
  }
  if (haveAck) {
    if (hasPending && receivedAckSeq == pending.h.seq) hasPending = false;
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
      bool ok = sendToMaster(&pending, sizeof(pending));
      Serial.printf("Telemetry seq=%lu -> %s\n", (unsigned long)pending.h.seq, ok ? "da toi MASTER" : "loi gui");
    }
  }
}
