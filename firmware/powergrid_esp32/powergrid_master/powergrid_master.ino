// PowerGrid MASTER: nhận telemetry từ các SLAVE/METER qua ESP-NOW (trực tiếp hoặc qua LOCAL), đẩy lên backend qua HTTP(S),
// và gửi lệnh điều khiển relay xuống slave (qua Serial).
// Thư viện: ArduinoJson 7, ESP32 board package (>= 2.0.5).
// Sửa các giá trị trong master_config.h trước khi nạp. WiFi/server đổi được lúc chạy: xem net_setup.h.
#include <Arduino.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <ArduinoJson.h>
#include <esp_now.h>
#include <esp_wifi.h>
#include <time.h>
#include "master_config.h"
#include "protocol.h"
#include "net_setup.h"   // WiFi đã lưu + trang cài đặt + tự tìm server (đổi WiFi không cần nạp lại)
#if LORA_ENABLED
  #include "LoRa_E32.h"   // Library Manager: "EByte LoRa E32" (xreef / Renzo Mischianti)
#endif

static_assert(sizeof(ESPNOW_PMK) == 17, "ESPNOW_PMK phải đúng 16 ký tự");
static_assert(sizeof(ESPNOW_LMK) == 17, "ESPNOW_LMK phải đúng 16 ký tự");
#if LORA_ENABLED
  #ifndef LORA_KEY
    #error "Khai báo LORA_KEY trong master_config.h (giống node LoRa)"
  #endif
  static_assert(sizeof(LORA_KEY) >= 17, "LORA_KEY nên dài ít nhất 16 ký tự");
#endif

// Giá trị mặc định cho cấu hình cũ chưa khai báo tên/loại/relay của 2 slot LoRa tủ 2.
#ifndef SLAVE3_NAME
  #define SLAVE3_NAME "MCB 02-01"
#endif
#ifndef SLAVE3_TYPE
  #define SLAVE3_TYPE "power"
#endif
#ifndef SLAVE3_HAS_RELAY
  #define SLAVE3_HAS_RELAY 0
#endif
#ifndef SLAVE4_NAME
  #define SLAVE4_NAME "MCB 02-02"
#endif
#ifndef SLAVE4_TYPE
  #define SLAVE4_TYPE "power"
#endif
#ifndef SLAVE4_HAS_RELAY
  #define SLAVE4_HAS_RELAY 0
#endif
#ifndef SLAVE5_NAME
  #define SLAVE5_NAME "MCB 02-03"
#endif
#ifndef SLAVE5_CABINET
  #define SLAVE5_CABINET "cabinet-2"
#endif
#ifndef SLAVE5_TYPE
  #define SLAVE5_TYPE "power"
#endif
#ifndef SLAVE5_RATED_W
  #define SLAVE5_RATED_W 5000
#endif
#ifndef SLAVE5_MAX_I
  #define SLAVE5_MAX_I 20
#endif
#ifndef SLAVE5_HAS_RELAY
  #define SLAVE5_HAS_RELAY 0
#endif
#ifndef SLAVE1_MAX_I
  #define SLAVE1_MAX_I 20
#endif
#ifndef SLAVE1_RATED_W
  #define SLAVE1_RATED_W 5000
#endif
// Số bit trạng thái gửi lên server: 4 kênh lệnh relay + 4 bit trạng thái (cửa gió, phản hồi contactor, MCCB).
constexpr int STATUS_BITS = 8;
#ifndef SLAVE2_ENABLED
  #define SLAVE2_ENABLED 1
#endif
#ifndef LORA_CMD_MIN_INTERVAL_MS
  #define LORA_CMD_MIN_INTERVAL_MS 3000
#endif

// ---------------------------------------------------------------------------
// BẢNG SLAVE: mỗi slave = 1 thiết bị trên backend
// ---------------------------------------------------------------------------
enum SlaveTransport : uint8_t {
  TRANSPORT_ESPNOW = 0,  // trực tiếp hoặc qua LOCAL, dùng trường mac[]/bridge
  TRANSPORT_LORA   = 1,  // qua module E32 gắn trên MASTER, dùng trường loraId
};

struct SlaveConfig {
  uint8_t mac[6];
  const char *deviceId;
  const char *deviceKey;
  const char *name;
  const char *cabinetId;
  const char *type;
  float ratedPowerW, minVoltage, maxVoltage, maxCurrent, maxTemperature;
  bool hasRelays;      // true = slave có relay; false = meter chỉ đo
  int8_t bridge;       // -1 = nối thẳng master; >= 0 = chỉ số LOCAL trong bảng LOCALS[] (chỉ dùng khi transport = TRANSPORT_ESPNOW)
  bool enabled;        // false = slot dự phòng, chưa thêm vào mạng
  uint8_t transport;   // TRANSPORT_ESPNOW hoặc TRANSPORT_LORA
  uint8_t loraId;      // ID node LoRa 1..250 (chỉ dùng khi transport = TRANSPORT_LORA)
};

const SlaveConfig SLAVES[] = {
  // Slave có relay, nối thẳng master (ESP-NOW)
  { SLAVE1_MAC, SLAVE1_ID, SLAVE1_KEY, "Tủ tầng 1 – MCB tổng & 4 tải", "cabinet-1", "power", SLAVE1_RATED_W, 200, 240, SLAVE1_MAX_I, 80, true, -1, true, TRANSPORT_ESPNOW, 0 },
  // Meter chỉ đo, đi qua LOCAL số 0 (ESP-NOW)
  { SLAVE2_MAC, SLAVE2_ID, SLAVE2_KEY, "Tu dien 2", "cabinet-2", "power", 5000, 200, 240, 20, 80, false, 0, SLAVE2_ENABLED, TRANSPORT_ESPNOW, 0 },
  // Tủ tầng 2 và tủ tổng ở xa nên dùng LORA (E32) thay vì ESP-NOW.
  // SLAVE3 = tủ tầng 2 (1 PZEM tổng, 2 kênh lệnh AUTO); SLAVE5 = tủ tổng MSB (PZEM tổng, trạng thái MCCB).
  { SLAVE3_MAC, SLAVE3_ID, SLAVE3_KEY, SLAVE3_NAME, "cabinet-2", SLAVE3_TYPE, SLAVE3_RATED_W, 200, 240, SLAVE3_MAX_I, 80, SLAVE3_HAS_RELAY, -1, SLAVE3_ENABLED, TRANSPORT_LORA, SLAVE3_LORA_ID },
  { SLAVE4_MAC, SLAVE4_ID, SLAVE4_KEY, SLAVE4_NAME, "cabinet-2", SLAVE4_TYPE, SLAVE4_RATED_W, 200, 240, SLAVE4_MAX_I, 80, SLAVE4_HAS_RELAY, -1, SLAVE4_ENABLED, TRANSPORT_LORA, SLAVE4_LORA_ID },
  { SLAVE5_MAC, SLAVE5_ID, SLAVE5_KEY, SLAVE5_NAME, SLAVE5_CABINET, SLAVE5_TYPE, SLAVE5_RATED_W, 200, 240, SLAVE5_MAX_I, 80, SLAVE5_HAS_RELAY, -1, SLAVE5_ENABLED, TRANSPORT_LORA, SLAVE5_LORA_ID },
  { SLAVE6_MAC, SLAVE6_ID, SLAVE6_KEY, "MCB 02-04", "cabinet-2", "power", 5000, 200, 240, 20, 80, false, -1, SLAVE6_ENABLED, TRANSPORT_LORA, SLAVE6_LORA_ID },
};
constexpr size_t NUM_SLAVES = sizeof(SLAVES) / sizeof(SLAVES[0]);

struct RxPacket { uint8_t mac[6]; uint8_t len; uint8_t data[128]; };

#if LORA_ENABLED
LoRa_E32 e32(&Serial2, UART_BPS_RATE_9600);

// Nếu có nối chân AUX, chờ module rảnh trước khi phát (giảm đụng độ khi nhiều
// node LoRa cùng gửi lên MASTER). Không nối AUX -> bỏ qua, gửi luôn như cũ.
void loraWaitIdle() {
#if LORA_AUX_PIN >= 0
  unsigned long start = millis();
  while (digitalRead(LORA_AUX_PIN) == LOW && millis() - start < 200) { /* đợi AUX lên HIGH */ }
#endif
}

int findLoraSlave(uint8_t nodeId) {
  for (size_t i = 0; i < NUM_SLAVES; i++)
    if (SLAVES[i].enabled && SLAVES[i].transport == TRANSPORT_LORA && SLAVES[i].loraId == nodeId) return (int)i;
  return -1;
}

bool sendToLoraSlave(size_t idx, const void *payload, size_t len) {
  if (len > LORA_MAX_PAYLOAD) return false;
  LoraFrame f{};
  f.nodeId = SLAVES[idx].loraId;
  f.len = (uint8_t)len;
  memcpy(f.payload, payload, len);
  if (!loraSign(LORA_KEY, f)) return false;
  loraWaitIdle();
  ResponseStatus rs = e32.sendMessage(&f, sizeof(f));
  return rs.code == E32_SUCCESS;
}
// pollLora() nằm ở phần dưới file (sau dispatchPacket()), vì nó cần kiểu RxPacket
// và hàm dispatchPacket() vốn được khai báo muộn hơn trong sketch này.
#endif

// Các node LOCAL (cầu nối) được phép chuyển tiếp gói lên master
const uint8_t LOCALS[][6] = { LOCAL1_MAC };
constexpr size_t NUM_LOCALS = sizeof(LOCALS) / sizeof(LOCALS[0]);
unsigned long localSeen[NUM_LOCALS];

struct SlaveState {
  bool registered = false;
  bool haveLast = false;
  uint32_t lastBootId = 0, lastSeq = 0;
  uint8_t relayMask = 0;
  bool relayKnown = false;
  bool relayPending = false;
  unsigned long lastSeen = 0;
  unsigned long lastCmdMs = 0;   // lần gửi lệnh relay gần nhất (giới hạn tần suất cho LoRa)
  bool cmdSent = false;
};
SlaveState slaveState[NUM_SLAVES];

// ---------------------------------------------------------------------------
// NHẬN ESP-NOW (callback chỉ đẩy gói vào queue; xử lý trong loop)
// ---------------------------------------------------------------------------
QueueHandle_t rxQueue;

void onRecv(const void *src, const uint8_t *data, int len) {
  if (len <= 0 || len > (int)sizeof(RxPacket::data)) return;
  RxPacket p;
  memcpy(p.mac, ESPNOW_SRC_MAC(src), 6);
  p.len = len;
  memcpy(p.data, data, len);
  xQueueSend(rxQueue, &p, 0);
}

void onSent(const void *, esp_now_send_status_t) { /* ACK/lệnh: không cần xử lý thêm */ }

int findSlave(const uint8_t *mac) {
  for (size_t i = 0; i < NUM_SLAVES; i++)
    if (SLAVES[i].enabled && SLAVES[i].transport == TRANSPORT_ESPNOW && memcmp(SLAVES[i].mac, mac, 6) == 0) return i;
  return -1;
}

int findLocal(const uint8_t *mac) {
  for (size_t i = 0; i < NUM_LOCALS; i++) if (memcmp(LOCALS[i], mac, 6) == 0) return i;
  return -1;
}

// Gửi tới slave: trực tiếp, hoặc bọc MsgBridge gửi qua LOCAL tương ứng.
bool sendToSlave(size_t idx, const void *payload, size_t len) {
  if (idx >= NUM_SLAVES || !SLAVES[idx].enabled) return false;
#if LORA_ENABLED
  if (SLAVES[idx].transport == TRANSPORT_LORA) return sendToLoraSlave(idx, payload, len);
#endif
  int8_t br = SLAVES[idx].bridge;
  if (br < 0) return esp_now_send(SLAVES[idx].mac, (const uint8_t *)payload, len) == ESP_OK;
  if (br >= (int)NUM_LOCALS || len > BRIDGE_MAX_PAYLOAD) return false;
  MsgBridge b;
  initHeader(b.h, MSG_BRIDGE_DOWN, 0);
  memcpy(b.mac, SLAVES[idx].mac, 6);
  b.len = len;
  memcpy(b.payload, payload, len);
  return esp_now_send(LOCALS[br], (const uint8_t *)&b, BRIDGE_HEADER_SIZE + len) == ESP_OK;
}

// ---------------------------------------------------------------------------
// HÀNG ĐỢI UPLOAD
// ---------------------------------------------------------------------------
struct Pending { uint8_t slave; String payload; };
constexpr size_t QMAX = 16;
Pending uploadQ[QMAX];
size_t qHead = 0, qCount = 0;
unsigned long nextUploadAt = 0;
constexpr unsigned long UPLOAD_RETRY_MS = 5000;

void enqueue(uint8_t slave, const String &payload) {
  if (qCount == QMAX) { // đầy: bỏ mẫu cũ nhất
    uploadQ[qHead].payload = "";
    qHead = (qHead + 1) % QMAX;
    qCount--;
    Serial.println("Hàng đợi đầy, bỏ mẫu cũ nhất.");
  }
  uploadQ[(qHead + qCount) % QMAX] = { slave, payload };
  qCount++;
}

// ---------------------------------------------------------------------------
// HTTP
// ---------------------------------------------------------------------------
int postJson(const String &url, const String &payload, const char *deviceKey) {
  WiFiClient plainClient;
  WiFiClientSecure secureClient;
  HTTPClient http;
  bool started;
  if (url.startsWith("https://")) {
    if (strlen(ROOT_CA) == 0) { Serial.println("Configure ROOT_CA for HTTPS."); return -1; }
    secureClient.setCACert(ROOT_CA);
    started = http.begin(secureClient, url);
  } else {
    started = http.begin(plainClient, url); // chỉ dùng cho LAN tin cậy khi phát triển
  }
  if (!started) { Serial.println("Could not start HTTP request."); return -1; }
  http.setConnectTimeout(3000);
  http.setTimeout(3000);
  http.addHeader("Content-Type", "application/json");
  http.addHeader("X-Device-Key", deviceKey);
  int status = http.POST(payload);
  http.end();
  net::reportHttp(status);
  return status;
}

int getJson(const String &url, String &response, const char *deviceKey) {
  WiFiClient plainClient;
  WiFiClientSecure secureClient;
  HTTPClient http;
  bool started;
  if (url.startsWith("https://")) {
    if (strlen(ROOT_CA) == 0) return -1;
    secureClient.setCACert(ROOT_CA);
    started = http.begin(secureClient, url);
  } else {
    started = http.begin(plainClient, url);
  }
  if (!started) return -1;
  http.setConnectTimeout(3000);
  http.setTimeout(3000);
  http.addHeader("X-Device-Key", deviceKey);
  int status = http.GET();
  if (status > 0) response = http.getString();
  http.end();
  net::reportHttp(status);
  return status;
}

bool registerDevice(size_t idx) {
  const SlaveConfig &s = SLAVES[idx];
  String url = net::serverBase() + "/api/devices/register";

  JsonDocument doc;
  doc["id"] = s.deviceId;
  doc["name"] = s.name;
  doc["cabinetId"] = s.cabinetId;
  doc["type"] = s.type;
  doc["ratedPowerW"] = s.ratedPowerW;
  doc["thresholds"]["minVoltage"] = s.minVoltage;
  doc["thresholds"]["maxVoltage"] = s.maxVoltage;
  doc["thresholds"]["maxCurrent"] = s.maxCurrent;
  doc["thresholds"]["maxTemperature"] = s.maxTemperature;
  String payload;
  serializeJson(doc, payload);
  int status = postJson(url, payload, s.deviceKey);
  Serial.printf("[%s] Registration HTTP status: %d\n", s.deviceId, status);
  if (status == 409) {
    Serial.println("Device da ton tai; tiep tuc dung cau hinh dang luu tren backend.");
    return true;
  }
  return status == 200 || status == 201;
}

bool sendRelayCmd(size_t idx, uint8_t channel0, bool on);
void serviceRadio();   // xử lý gói ESP-NOW/LoRa đang chờ (khai báo trước, định nghĩa ở dưới)
unsigned long lastCommandPoll = 0;

void pollRelayCommands() {
  if (WiFi.status() != WL_CONNECTED || millis() - lastCommandPoll < 1000) return;
  lastCommandPoll = millis();
  String apiUrl = net::serverBase();
  for (size_t i = 0; i < NUM_SLAVES; i++) {
    if (!SLAVES[i].enabled) continue;
    if (!SLAVES[i].hasRelays) continue;
    String response;
    String url = apiUrl + "/api/devices/" + SLAVES[i].deviceId + "/relay-commands";
    int status = getJson(url, response, SLAVES[i].deviceKey);
    // Mỗi request HTTP chặn vòng lặp vài chục–vài trăm ms: xử lý ngay gói radio đến trong lúc đó
    // để ACK gửi về node kịp thời (node chỉ chờ ACK ~1,2 s rồi gửi lại).
    serviceRadio();
    if (status != 200) continue;
    JsonDocument doc;
    if (deserializeJson(doc, response)) continue;
    JsonArray commands = doc["commands"].as<JsonArray>();
    for (JsonObject command : commands) {
      int channel = command["channel"] | -1;
      bool state = command["state"] | false;
      if (channel < 0 || channel >= NUM_RELAYS) continue;
      bool current = (slaveState[i].relayMask >> channel) & 1;
      if (slaveState[i].relayKnown && current == state) continue;
      if (sendRelayCmd(i, channel, state))
        Serial.printf("[%s] Relay command %d -> %s\n", SLAVES[i].deviceId,
                      channel + 1, state ? "ON" : "OFF");
    }
  }
}

void uploadStep() {
  if (WiFi.status() != WL_CONNECTED) return;

  for (size_t i = 0; i < NUM_SLAVES; i++) {
    if (!SLAVES[i].enabled) continue;
    SlaveState &st = slaveState[i];
    if (!st.relayPending || !st.relayKnown) continue;
    if (!st.registered && !registerDevice(i)) continue;
    String url = net::serverBase() + "/api/devices/";
    url += SLAVES[i].deviceId;
    url += "/relays";
    JsonDocument doc;
    JsonArray relays = doc["relays"].to<JsonArray>();
    for (int bit = 0; bit < STATUS_BITS; bit++)
      relays.add((st.relayMask >> bit) & 1);
    String payload;
    serializeJson(doc, payload);
    int status = postJson(url, payload, SLAVES[i].deviceKey);
    Serial.printf("[%s] Relay state HTTP status: %d\n", SLAVES[i].deviceId, status);
    if (status >= 200 && status < 300) st.relayPending = false;
    else if (status == 401 || status == 409) st.registered = false;
    return;
  }

  if (!qCount) return;
  if ((long)(millis() - nextUploadAt) < 0) return;

  Pending &p = uploadQ[qHead];
  size_t s = p.slave;
  if (!slaveState[s].registered) {
    if (registerDevice(s)) slaveState[s].registered = true;
    else { nextUploadAt = millis() + UPLOAD_RETRY_MS; return; }
  }

  int status = postJson(net::telemetryUrl(), p.payload, SLAVES[s].deviceKey);
  Serial.printf("[%s] Telemetry HTTP status: %d (còn %u mẫu)\n", SLAVES[s].deviceId, status, (unsigned)qCount);
  if (status == 401) Serial.println("Check deviceKey on master and server.");
  if (status == 409) slaveState[s].registered = false;

  // Giống bản cũ: 2xx / 400 / 409 -> bỏ mẫu; lỗi mạng hoặc 5xx -> giữ lại và thử lại.
  if ((status >= 200 && status < 300) || status == 400 || status == 409) {
    p.payload = "";
    qHead = (qHead + 1) % QMAX;
    qCount--;
  } else {
    nextUploadAt = millis() + UPLOAD_RETRY_MS;
  }
}

// ---------------------------------------------------------------------------
// XỬ LÝ GÓI TỪ SLAVE
// ---------------------------------------------------------------------------
void sendAck(size_t idx, const MsgTelemetry &m) {
  MsgAck a;
  initHeader(a.h, MSG_TELEMETRY_ACK, m.h.seq);
  a.bootId = m.bootId;
  sendToSlave(idx, &a, sizeof(a));
}

void handleTelemetry(size_t idx, const MsgTelemetry &m) {
  time_t now = time(nullptr);
  if (now < 1700000000) { Serial.println("Waiting for NTP clock (không ACK, slave sẽ gửi lại)."); return; }

  SlaveState &st = slaveState[idx];
  bool duplicate = st.haveLast && st.lastBootId == m.bootId && st.lastSeq == m.h.seq;
  if (!duplicate) {
    struct tm utc;
    gmtime_r(&now, &utc);
    char timestamp[25];
    strftime(timestamp, sizeof(timestamp), "%Y-%m-%dT%H:%M:%SZ", &utc);

    JsonDocument doc;
    doc["voltage"] = m.voltage;
    doc["current"] = m.current;
    doc["powerW"] = m.powerW;
    doc["energyKwh"] = m.energyKwh;
    doc["frequency"] = m.frequency;
    doc["powerFactor"] = m.powerFactor;
    doc["timestamp"] = timestamp; // thời điểm master nhận mẫu
    doc["deviceId"] = SLAVES[idx].deviceId;
    doc["sampleId"] = String((unsigned long)m.bootId, HEX) + "_" + String((unsigned long)m.h.seq);
    if (SLAVES[idx].hasRelays) {
      JsonArray relays = doc["relays"].to<JsonArray>();
      for (int i = 0; i < STATUS_BITS; i++) relays.add((m.relayMask >> i) & 1);
    }

    String payload;
    serializeJson(doc, payload);
    enqueue(idx, payload);
    st.haveLast = true;
    st.lastBootId = m.bootId;
    st.lastSeq = m.h.seq;
    // Chỉ báo trạng thái relay lên server khi có thay đổi (giảm số request HTTP; mẫu số đo
    // đã kèm mảng relays). Đổi trạng thái thật luôn đi qua MSG_RELAY_STATE/HELLO.
    if (!st.relayKnown || st.relayMask != m.relayMask) st.relayPending = true;
    st.relayMask = m.relayMask;
    st.relayKnown = true;
  }
  sendAck(idx, m); // ACK cả khi trùng (ACK trước đó có thể bị mất)
}

// Xử lý 1 gói đã xác định slave (idx), dù đến trực tiếp hay qua LOCAL.
void dispatchPacket(int idx, const RxPacket &p) {
  if (p.len < sizeof(MsgHeader)) return;
  MsgHeader h;
  memcpy(&h, p.data, sizeof(h));
  if (h.version != PROTO_VERSION) return;
  slaveState[idx].lastSeen = millis();


  switch (h.type) {
    case MSG_HELLO:
      if (p.len >= sizeof(MsgHello)) {
        MsgHello hello; memcpy(&hello, p.data, sizeof(hello));
        slaveState[idx].relayMask = hello.relayMask;
        slaveState[idx].relayKnown = true;
        slaveState[idx].relayPending = true;
        Serial.printf("[%s] HELLO, relay mask=0x%02X\n", SLAVES[idx].deviceId, hello.relayMask);
      }
      break;
    case MSG_TELEMETRY:
      if (p.len >= sizeof(MsgTelemetry)) {
        MsgTelemetry m; memcpy(&m, p.data, sizeof(m));
        handleTelemetry(idx, m);
      }
      break;
    case MSG_RELAY_STATE:
      if (p.len >= sizeof(MsgRelayState)) {
        MsgRelayState r; memcpy(&r, p.data, sizeof(r));
        slaveState[idx].relayMask = r.relayMask;
        slaveState[idx].relayKnown = true;
        slaveState[idx].relayPending = true;
        Serial.printf("[%s] Relay đổi: 0x%02X\n", SLAVES[idx].deviceId, r.relayMask);
      }
      break;
    default: break;
  }
}

#if LORA_ENABLED
// Đọc gói LoRa đang chờ (nếu có) và đẩy vào cùng luồng xử lý dispatchPacket() dùng chung với ESP-NOW.
void pollLora() {
  if (e32.available() < 1) return;
  ResponseStructContainer rsc = e32.receiveMessage(sizeof(LoraFrame));
  if (rsc.status.code != E32_SUCCESS) { rsc.close(); return; }
  LoraFrame f = *(LoraFrame *)rsc.data;
  rsc.close();

  if (f.len > sizeof(f.payload)) return; // gói hỏng, bỏ qua
  if (!loraVerify(LORA_KEY, f)) { Serial.printf("Bỏ gói LoRa sai mã xác thực (nodeId %u)\n", f.nodeId); return; }
  int idx = findLoraSlave(f.nodeId);
  if (idx < 0) { Serial.printf("Gói LoRa từ nodeId lạ/chưa bật: %u\n", f.nodeId); return; }

  RxPacket p{};
  memset(p.mac, 0, sizeof(p.mac)); // LoRa không có MAC; dispatchPacket() không cần dùng tới
  p.len = f.len;
  memcpy(p.data, f.payload, f.len);
  dispatchPacket(idx, p);
}
#endif

void processRx();
void serviceRadio() {
  processRx();
#if LORA_ENABLED
  pollLora();
#endif
}

void processRx() {
  RxPacket p;
  while (xQueueReceive(rxQueue, &p, 0) == pdTRUE) {
    int lidx = findLocal(p.mac);
    if (lidx >= 0) {
      // ---- Gói từ LOCAL ----
      if (p.len < sizeof(MsgHeader)) continue;
      MsgHeader h;
      memcpy(&h, p.data, sizeof(h));
      if (h.version != PROTO_VERSION) continue;
      if (h.type == MSG_HELLO) { // heartbeat của chính LOCAL
        if (!localSeen[lidx] || millis() - localSeen[lidx] > 20000) Serial.printf("LOCAL #%d online\n", lidx);
        localSeen[lidx] = millis();
        continue;
      }
      if (h.type != MSG_BRIDGE_UP || p.len < BRIDGE_HEADER_SIZE) continue;
      MsgBridge b;
      memcpy(&b, p.data, p.len < sizeof(b) ? p.len : sizeof(b));
      if (b.len > BRIDGE_MAX_PAYLOAD || BRIDGE_HEADER_SIZE + b.len > p.len) continue;
      int idx = findSlave(b.mac);
      if (idx < 0 || SLAVES[idx].bridge != lidx) { Serial.println("Bỏ qua gói bridge từ MAC không khai báo cho LOCAL này."); continue; }
      localSeen[lidx] = millis();
      RxPacket inner;
      memcpy(inner.mac, b.mac, 6);
      inner.len = b.len;
      memcpy(inner.data, b.payload, b.len);
      dispatchPacket(idx, inner);
    } else {
      // ---- Gói trực tiếp từ slave ----
      int idx = findSlave(p.mac);
      if (idx < 0 || SLAVES[idx].bridge != -1) { Serial.println("Bỏ qua gói từ MAC lạ / sai đường."); continue; }
      dispatchPacket(idx, p);
    }
  }
}

// ---------------------------------------------------------------------------
// LỆNH ĐIỀU KHIỂN QUA SERIAL
//   list                      -> liệt kê slave và trạng thái relay
//   relay <slave> <kênh 1-4> <on|off>
// (Muốn điều khiển từ backend: gọi sendRelayCmd() từ code polling của bạn.)
// ---------------------------------------------------------------------------
bool sendRelayCmd(size_t idx, uint8_t channel0, bool on) {
  if (idx >= NUM_SLAVES || !SLAVES[idx].enabled || channel0 >= NUM_RELAYS || !SLAVES[idx].hasRelays) return false;
  if (SLAVES[idx].transport == TRANSPORT_LORA) {
    // Backend giữ lệnh tới khi thiết bị báo trạng thái, pollRelayCommands() hỏi mỗi giây:
    // giãn cách để không làm nghẽn kênh LoRa; lệnh bị mất sẽ tự gửi lại sau khoảng này.
    SlaveState &st = slaveState[idx];
    if (st.cmdSent && millis() - st.lastCmdMs < LORA_CMD_MIN_INTERVAL_MS) return false;
    st.cmdSent = true;
    st.lastCmdMs = millis();
  }
  MsgRelayCmd c;
  initHeader(c.h, MSG_RELAY_CMD, millis());
  c.channel = channel0;
  c.state = on ? 1 : 0;
  return sendToSlave(idx, &c, sizeof(c));
}

void handleSerial() {
  if (!Serial.available()) return;
  String line = Serial.readStringUntil('\n');
  line.trim();
  if (net::handleCommand(line)) return;
  if (line == "list") {
    for (size_t i = 0; i < NUM_SLAVES; i++) {
      if (!SLAVES[i].enabled) continue;
      if (!slaveState[i].lastSeen) {
        Serial.printf("#%u %s [%s] | relay=0x%02X | chua nhan goi\n", (unsigned)i, SLAVES[i].deviceId,
                      SLAVES[i].transport == TRANSPORT_LORA ? "LoRa" : "ESP-NOW", slaveState[i].relayMask);
      } else {
        Serial.printf("#%u %s [%s] | relay=0x%02X | thấy cách đây %lus\n", (unsigned)i, SLAVES[i].deviceId,
                      SLAVES[i].transport == TRANSPORT_LORA ? "LoRa" : "ESP-NOW", slaveState[i].relayMask,
                      (millis() - slaveState[i].lastSeen) / 1000);
      }
    }
    return;
  }
  int s, ch; char st[8];
  if (sscanf(line.c_str(), "relay %d %d %7s", &s, &ch, st) == 3 && s >= 0 && ch >= 1 && ch <= NUM_RELAYS) {
    bool on = strcmp(st, "on") == 0;
    Serial.printf("Gửi lệnh slave %d relay %d -> %s: %s\n", s, ch, on ? "BẬT" : "TẮT",
                  sendRelayCmd(s, ch - 1, on) ? "OK" : "lỗi");
  } else if (line.length()) {
    Serial.println("Lệnh: list | relay <slave> <1-4> <on|off> | wifi | wifi add <ssid> <pass> | wifi del <ssid> | wifi portal | server [url|auto]");
  }
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
// WIFI: chẩn đoán + duy trì kết nối
// ---------------------------------------------------------------------------
const char *wifiReasonText(uint8_t r) {
  switch (r) {
    case 201: return "KHÔNG TÌM THẤY SSID (sai tên, quá xa, hoặc mạng chỉ có 5GHz)";
    case 202: return "XÁC THỰC THẤT BẠI (sai mật khẩu hoặc sai kiểu bảo mật)";
    case 15:
    case 204: return "bắt tay 4 bước thất bại (thường là SAI MẬT KHẨU)";
    case 203: return "gắn kết (association) thất bại";
    case 205: return "kết nối thất bại";
    case 2:   return "phiên xác thực hết hạn";
    case 8:   return "router chủ động ngắt";
    default:  return "khác";
  }
}

void onWifiEvent(WiFiEvent_t event, WiFiEventInfo_t info) {
  if (event == ARDUINO_EVENT_WIFI_STA_DISCONNECTED) {
    uint8_t r = info.wifi_sta_disconnected.reason;
    Serial.printf("WiFi ngắt/không nối được, mã lý do=%u: %s\n", r, wifiReasonText(r));
  } else if (event == ARDUINO_EVENT_WIFI_STA_GOT_IP) {
    Serial.printf("WiFi đã nối, IP=%s, kênh %d\n", WiFi.localIP().toString().c_str(), WiFi.channel());
  }
}

// Duy trì WiFi: quét và vào mạng đã lưu mạnh nhất, bật WiFi cài đặt khi cần (net_setup.h).
void maintainWifi() { net::loop(); }

void setup() {
  Serial.begin(115200);
  rxQueue = xQueueCreate(16, sizeof(RxPacket));

  WiFi.persistent(false);   // danh sách mạng do net_setup.h tự lưu trong NVS
  WiFi.onEvent(onWifiEvent);
  WiFi.mode(WIFI_STA);
  WiFi.setSleep(false); // tránh bỏ lỡ gói ESP-NOW
  WiFi.setAutoReconnect(false);   // net_setup.h tự chọn lại mạng đã lưu có sóng mạnh nhất
  Serial.printf("MASTER MAC: %s  (điền vào MASTER_MAC của slave)\n", WiFi.macAddress().c_str());
  net::begin(WIFI_SSID, WIFI_PASSWORD, API_URL);
  configTime(0, 0, "pool.ntp.org", "time.google.com");

  if (esp_now_init() != ESP_OK) {
    Serial.println("ESP-NOW init lỗi, khởi động lại...");
    delay(1000);
    ESP.restart();
  }
  esp_now_set_pmk((const uint8_t *)ESPNOW_PMK);
  esp_now_register_recv_cb((esp_now_recv_cb_t)onRecv);
  esp_now_register_send_cb((esp_now_send_cb_t)onSent);

#if LORA_ENABLED
  // Module E32: M0/M1 nối cứng xuống GND (chế độ Normal/trong suốt), không cần điều
  // khiển bằng GPIO. GPIO16/17 là UART2 mặc định của ESP32 nên khớp cả khi thư viện
  // tự gọi lại Serial2.begin() bên trong e32.begin().
  Serial2.begin(LORA_UART_BAUD, SERIAL_8N1, LORA_RX_PIN, LORA_TX_PIN);
  e32.begin();
#if LORA_AUX_PIN >= 0
  pinMode(LORA_AUX_PIN, INPUT);
#endif
  Serial.printf("LoRa E32 gateway sẵn sàng: RF address=%u channel=%u (transparent)\n",
                LORA_RF_ADDRESS, LORA_RF_CHANNEL);
#endif

  auto addPeer = [](const uint8_t *mac) {
    esp_now_peer_info_t peer = {};
    memcpy(peer.peer_addr, mac, 6);
    peer.channel = 0; // theo kênh WiFi hiện tại của master
    peer.ifidx = WIFI_IF_STA;
    peer.encrypt = true;
    memcpy(peer.lmk, ESPNOW_LMK, 16);
    return esp_now_add_peer(&peer) == ESP_OK;
  };
  int peerCount = 0;
  for (size_t i = 0; i < NUM_LOCALS; i++) {
    bool used = false;   // chỉ thêm LOCAL khi có slave đang bật đi qua nó
    for (size_t k = 0; k < NUM_SLAVES; k++)
      used |= SLAVES[k].enabled && SLAVES[k].transport == TRANSPORT_ESPNOW && SLAVES[k].bridge == (int8_t)i;
    if (!used) continue;
    if (!addPeer(LOCALS[i])) Serial.printf("Không thêm được peer LOCAL #%u\n", (unsigned)i);
    peerCount++;
  }
  for (size_t i = 0; i < NUM_SLAVES; i++) {
    if (!SLAVES[i].enabled) continue;
    if (SLAVES[i].transport == TRANSPORT_LORA) continue; // đi qua E32, không phải peer ESP-NOW
    if (SLAVES[i].bridge >= 0) continue; // đi qua LOCAL: không cần peer trực tiếp
    if (!addPeer(SLAVES[i].mac)) Serial.printf("Không thêm được peer slave %u\n", (unsigned)i);
    peerCount++;
  }
  if (peerCount > 6) Serial.println("CẢNH BÁO: ESP-NOW chỉ hỗ trợ tối đa 6 peer mã hoá.");
  Serial.println("PowerGrid MASTER ready.");
}

unsigned long lastWifiCheck = 0;

void loop() {
  processRx();
#if LORA_ENABLED
  pollLora();
#endif
  handleSerial();
  maintainWifi();
  pollRelayCommands();

  if (millis() - lastWifiCheck >= 10000) {
    lastWifiCheck = millis();
    if (WiFi.status() != WL_CONNECTED) {
      Serial.printf("WiFi chua ket noi, status=%d (đang chờ, xem mã lý do ở trên)\n", WiFi.status());
    } else {
      Serial.printf("WiFi OK: %s | kênh %d | RSSI: %d dBm | hàng đợi: %u\n",
                    WiFi.localIP().toString().c_str(), WiFi.channel(), WiFi.RSSI(), (unsigned)qCount);
    }
  }

  uploadStep(); // tối đa 1 request HTTP mỗi vòng lặp
}
