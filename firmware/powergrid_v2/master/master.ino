// =====================================================================================================
//  MASTER – phòng kỹ thuật (bản vẽ Ban_ve/He_thong/HTH_PHONG_DIEU_KHIEN_MASTER): ESP32 + E32-433T20D.
//
//  - Nhận ESP-NOW (tủ tổng MSB node 1, tủ đèn–quạt node 2) và LoRa E32 (tủ RTU node 3; tủ tổng nếu chọn LoRa).
//    Một node dùng đường nào thì master trả lời qua đường đó (không phải cấu hình ở master).
//  - Xác thực HMAC + chống phát lại (pg_protocol.h), ACK từng mẫu, khử trùng lặp theo (phiên, sampleSeq).
//  - Đẩy lên backend (backend ghi Firestore cho web): POST /api/devices/register, /api/telemetry,
//    /api/devices/:id/relays; hỏi lệnh web GET /api/devices/:id/relay-commands mỗi 1 s và chuyển xuống đúng
//    slave (gửi lại tới khi có CMD_ACK). KHÔNG đổi cấu trúc API/Firestore -> web hiện có dùng được ngay.
//  - Hai task: loop() (core 1) chỉ lo vô tuyến -> ACK không bao giờ bị trễ vì HTTP;
//    netTask (core 0) lo WiFi, trang cài đặt, HTTP. Hàng đợi PG_UPLOAD_QUEUE_LEN mẫu (đầy bỏ mẫu cũ nhất).
//  - Watchdog 30 s cho cả hai task.
//
//  ĐI DÂY: E32 TXD -> GPIO16 (RX2), GPIO17 (TX2) -> E32 RXD, M0 = M1 = GND, VCC 3,3 V riêng + 470 µF.
//          Nút BOOT (GPIO0) giữ 3 s: bật WiFi cài đặt "PowerGrid-Setup-XXXX".
//  Thư viện: PowerGridCommon (thư mục libraries/), ArduinoJson 7. Board "ESP32 Dev Module".
//  Serial 115200: help | list | stat | relay <node 1-3> <kênh 1-4> <on|off> | wifi ... | server ...
// =====================================================================================================
#include <PowerGridCommon.h>
#include <ArduinoJson.h>
#include <time.h>
#include "pg_net.h"

using namespace pg;

// ------------------------------------------------------------------------------------ bảng node
struct NodeDef {
  uint8_t id;
  const char *devId, *name, *cabinet, *type;
  float ratedW, maxI;
  uint8_t numCh;              // số kênh điều khiển (0 = chỉ giám sát)
  const char *linkKey, *devKey;
  uint8_t mac[6];             // lọc MAC ESP-NOW (toàn 0 = không lọc)
  const char *label;
};
const NodeDef NODES[] = {
  {PG_NODE_TU_TONG, PG_DEVID_TU_TONG, PG_NAME_TU_TONG, PG_CABINET_TU_TONG, "power", PG_RATED_W_TU_TONG,
   PG_MAX_I_TU_TONG, 0, PG_LINK_KEY_TU_TONG, PG_DEVKEY_TU_TONG, PG_MAC_TU_TONG, "Tu tong MSB"},
  {PG_NODE_DEN_QUAT, PG_DEVID_DEN_QUAT, PG_NAME_DEN_QUAT, PG_CABINET_DEN_QUAT, "power", PG_RATED_W_DEN_QUAT,
   PG_MAX_I_DEN_QUAT, 4, PG_LINK_KEY_DEN_QUAT, PG_DEVKEY_DEN_QUAT, PG_MAC_DEN_QUAT, "Tu den-quat"},
  {PG_NODE_RTU, PG_DEVID_RTU, PG_NAME_RTU, PG_CABINET_RTU, "cooling", PG_RATED_W_RTU, PG_MAX_I_RTU, 2,
   PG_LINK_KEY_RTU, PG_DEVKEY_RTU, {0, 0, 0, 0, 0, 0}, "Tu RTU"},
};
constexpr int NUM_NODES = sizeof(NODES) / sizeof(NODES[0]);
constexpr int MAX_CH = 4;

static_assert(sizeof(PG_LINK_KEY_TU_TONG) >= 17 && sizeof(PG_LINK_KEY_DEN_QUAT) >= 17 && sizeof(PG_LINK_KEY_RTU) >= 17,
              "Khoa PG_LINK_KEY_* phai dai >= 16 ky tu");
static_assert(sizeof(PG_SETUP_AP_PASS) >= 9, "PG_SETUP_AP_PASS phai >= 8 ky tu");

int nodeIndex(uint8_t id) {
  for (int i = 0; i < NUM_NODES; i++) if (NODES[i].id == id) return i;
  return -1;
}

// ------------------------------------------------------------------------------------ trạng thái vô tuyến
// Chỉ loop() (task vô tuyến) đọc/ghi.
struct CmdSlot {
  bool active = false, state = false;
  uint16_t cmdId = 0;
  uint8_t attempts = 0;
  uint32_t nextTx = 0, created = 0, hash = 0;
};
struct NodeRt {
  bool known = false;
  uint8_t link = 0;
  uint8_t mac[6] = {0};
  uint32_t session = 0, lastRxSeq = 0;
  bool haveSample = false;
  uint32_t lastSampleSeq = 0;
  uint32_t lastSeen = 0, lastRehello = 0;
  int8_t rssi = 0;
  uint16_t status = 0;
  uint8_t fwMaj = 0, fwMin = 0, resetReason = 0;
  uint32_t samples = 0, dup = 0, badTag = 0, stale = 0, macReject = 0, cmdOk = 0, cmdFail = 0;
  CmdSlot cmd[MAX_CH];
};
NodeRt rt[NUM_NODES];
uint32_t masterSession = 0, masterTxSeq = 0;
uint16_t cmdCounter = 0;

// Chia sẻ giữa loop() và netTask – luôn truy cập trong vùng găng mux.
portMUX_TYPE mux = portMUX_INITIALIZER_UNLOCKED;
struct Shared {
  bool known = false, statusKnown = false, statusDirty = false;
  uint16_t status = 0;
  uint32_t lastSeen = 0;
  bool cmdFailed[MAX_CH] = {false, false, false, false};
} shared[NUM_NODES];

struct UploadItem {
  uint32_t uid;
  uint8_t node;               // chỉ số trong NODES[]
  uint32_t session, sampleSeq, rxMs;
  PTelemetry t;
};
UploadItem upq[PG_UPLOAD_QUEUE_LEN];
uint8_t upHead = 0, upCount = 0;
uint32_t upUid = 0, upDropped = 0, upSent = 0, upRejected = 0;

struct CmdReq { uint8_t node, ch, state; uint32_t hash; };
QueueHandle_t cmdQueue;       // netTask -> loop()
struct NetLine { char s[120]; };
QueueHandle_t netLineQueue;   // loop() (Serial) -> netTask

EspNowLink espnow;
LoraLink lora;

bool timeValid() { return time(nullptr) > 1700000000; }

// ------------------------------------------------------------------------------------ gửi khung
bool sendToNode(int idx, uint8_t type, uint32_t dstSession, const void *p, size_t pl) {
  NodeRt &n = rt[idx];
  uint8_t b[MAX_FRAME];
  size_t len = encode(b, NODES[idx].linkKey, type, NODES[idx].id, masterSession, dstSession, ++masterTxSeq, p, pl);
  if (n.link == PG_LINK_LORA) return lora.send(b, len);
  if (n.link == PG_LINK_ESPNOW) return espnow.send(n.mac, b, len);
  return false;
}

void markStatus(int idx, uint16_t st) {
  rt[idx].status = st;
  portENTER_CRITICAL(&mux);
  if (!shared[idx].statusKnown || shared[idx].status != st) shared[idx].statusDirty = true;
  shared[idx].status = st;
  shared[idx].statusKnown = true;
  portEXIT_CRITICAL(&mux);
}

void pushUpload(int idx, const PTelemetry &t) {
  portENTER_CRITICAL(&mux);
  if (upCount == PG_UPLOAD_QUEUE_LEN) { upHead = (upHead + 1) % PG_UPLOAD_QUEUE_LEN; upCount--; upDropped++; }
  UploadItem &u = upq[(upHead + upCount) % PG_UPLOAD_QUEUE_LEN];
  u.uid = ++upUid;
  u.node = idx;
  u.session = rt[idx].session;
  u.sampleSeq = t.sampleSeq;
  u.rxMs = millis();
  u.t = t;
  upCount++;
  portEXIT_CRITICAL(&mux);
}

// ------------------------------------------------------------------------------------ xử lý khung đến
void onFrame(uint8_t link, const uint8_t *mac, int8_t rssi, const uint8_t *b, size_t len) {
  Header h;
  if (!peekHeader(b, len, h)) return;
  int idx = nodeIndex(h.node);
  if (idx < 0) return;
  const NodeDef &d = NODES[idx];
  NodeRt &n = rt[idx];
  const uint8_t *p;
  size_t pl;
  if (!verify(d.linkKey, b, len, h, p, pl)) { n.badTag++; return; }
  if (link == PG_LINK_ESPNOW && !macIsZero(d.mac) && memcmp(mac, d.mac, 6) != 0) { n.macReject++; return; }
  const uint32_t now = millis();

  if (h.type == T_HELLO) {
    PHello hp;
    if (!readPayload(p, pl, hp)) return;
    const bool newSession = !n.known || h.srcSession != n.session;
    if (!newSession && h.seq <= n.lastRxSeq) { n.stale++; return; }
    if (newSession) {
      n.session = h.srcSession;
      n.haveSample = false;
      Serial.printf("[%s] KET NOI qua %s (fw %u.%u, reset: %s, kenh %u)\n", d.label,
                    link == PG_LINK_LORA ? "LoRa" : "ESP-NOW", hp.fwMajor, hp.fwMinor,
                    resetReasonText(hp.resetReason), hp.channel);
    }
    n.known = true;
    n.lastRxSeq = h.seq;
    n.link = link;
    n.lastSeen = now;
    n.rssi = rssi;
    n.fwMaj = hp.fwMajor; n.fwMin = hp.fwMinor; n.resetReason = hp.resetReason;
    if (link == PG_LINK_ESPNOW) { memcpy(n.mac, mac, 6); espnow.ensurePeer(mac); }
    for (int c = 0; c < MAX_CH; c++) n.cmd[c].nextTx = now + 300;   // lệnh đang chờ: gửi lại cho phiên mới
    markStatus(idx, hp.status);
    portENTER_CRITICAL(&mux);
    shared[idx].known = true;
    shared[idx].lastSeen = now;
    portEXIT_CRITICAL(&mux);
    PHelloAck a;
    a.channel = EspNowLink::channel();
    a.unixTime = timeValid() ? (uint32_t)time(nullptr) : 0;
    sendToNode(idx, T_HELLO_ACK, n.session, &a, sizeof(a));
    return;
  }

  if (!n.known || h.srcSession != n.session || h.dstSession != masterSession) {
    // Gói đúng chữ ký nhưng không thuộc phiên hiện tại (master vừa khởi động lại / slave đổi phiên):
    // yêu cầu bắt tay lại (giới hạn 2 lần/giây cho mỗi node).
    n.stale++;
    if (now - n.lastRehello > 500) {
      n.lastRehello = now;
      const uint8_t oldLink = n.link;
      uint8_t oldMac[6];
      memcpy(oldMac, n.mac, 6);
      n.link = link;
      if (link == PG_LINK_ESPNOW) { memcpy(n.mac, mac, 6); espnow.ensurePeer(mac); }
      sendToNode(idx, T_REHELLO, h.srcSession, nullptr, 0);
      if (n.known) { n.link = oldLink; memcpy(n.mac, oldMac, 6); }   // giữ đường của phiên đang hợp lệ
    }
    return;
  }
  if (h.seq <= n.lastRxSeq) { n.stale++; return; }   // phát lại (replay) / gói trùng
  n.lastRxSeq = h.seq;
  n.lastSeen = now;
  n.link = link;
  n.rssi = rssi;
  if (link == PG_LINK_ESPNOW) memcpy(n.mac, mac, 6);
  portENTER_CRITICAL(&mux);
  shared[idx].lastSeen = now;
  portEXIT_CRITICAL(&mux);

  switch (h.type) {
    case T_TELEMETRY: {
      PTelemetry t;
      if (!readPayload(p, pl, t)) return;
      if (!n.haveSample || t.sampleSeq > n.lastSampleSeq) {
        pushUpload(idx, t);
        n.haveSample = true;
        n.lastSampleSeq = t.sampleSeq;
        n.samples++;
      } else {
        n.dup++;                                    // ACK trước bị mất -> slave gửi lại, chỉ ACK lại
      }
      markStatus(idx, t.status);
      PTelemetryAck a{t.sampleSeq};
      sendToNode(idx, T_TELEMETRY_ACK, n.session, &a, sizeof(a));
      break;
    }
    case T_STATUS: {
      PStatus s;
      if (!readPayload(p, pl, s)) return;
      if (s.status != n.status)
        Serial.printf("[%s] trang thai 0x%04X -> 0x%04X\n", d.label, (unsigned)n.status, (unsigned)s.status);
      markStatus(idx, s.status);
      PStatusAck a{s.statusSeq};
      sendToNode(idx, T_STATUS_ACK, n.session, &a, sizeof(a));
      break;
    }
    case T_CMD_ACK: {
      PCmdAck a;
      if (!readPayload(p, pl, a)) return;
      markStatus(idx, a.status);
      for (int c = 0; c < MAX_CH; c++) {
        CmdSlot &s = n.cmd[c];
        if (!s.active || s.cmdId != a.cmdId) continue;
        s.active = false;
        n.cmdOk++;
        static const char *R[] = {"DA THUC HIEN", "DA NHAN, CHO DIEU KIEN", "BI TU CHOI", "SAI KENH"};
        Serial.printf("[%s] lenh kenh %d -> %s: %s (trang thai 0x%02X)\n", d.label, c + 1, s.state ? "BAT" : "TAT",
                      a.result < 4 ? R[a.result] : "?", (unsigned)(a.status & 0xFF));
        if (a.result >= CMD_REJECTED) {
          portENTER_CRITICAL(&mux);
          shared[idx].cmdFailed[c] = true;
          portEXIT_CRITICAL(&mux);
        }
      }
      break;
    }
    default: break;
  }
}

// ------------------------------------------------------------------------------------ lệnh xuống slave
void acceptCmdRequests() {
  CmdReq r;
  while (xQueueReceive(cmdQueue, &r, 0) == pdTRUE) {
    if (r.node >= NUM_NODES || r.ch >= NODES[r.node].numCh) continue;
    CmdSlot &s = rt[r.node].cmd[r.ch];
    if (s.active && s.state == (r.state != 0) && s.hash == r.hash) continue;
    s.active = true;
    s.state = r.state != 0;
    s.hash = r.hash;
    s.cmdId = ++cmdCounter;
    s.attempts = 0;
    s.created = s.nextTx = millis();
  }
}

void serviceCommands() {
  const uint32_t now = millis();
  for (int i = 0; i < NUM_NODES; i++) {
    NodeRt &n = rt[i];
    for (int c = 0; c < NODES[i].numCh; c++) {
      CmdSlot &s = n.cmd[c];
      if (!s.active || !due(now, s.nextTx)) continue;
      const bool isLora = n.link == PG_LINK_LORA;
      const uint8_t maxAttempts = isLora ? 4 : 10;
      if (s.attempts >= maxAttempts || now - s.created > 30000 || (!n.known && now - s.created > 5000)) {
        s.active = false;
        n.cmdFail++;
        Serial.printf("[%s] KHONG gui duoc lenh kenh %d (%s) -> web se gui lai neu lenh con han\n", NODES[i].label,
                      c + 1, n.known ? "khong co CMD_ACK" : "node chua ket noi");
        portENTER_CRITICAL(&mux);
        shared[i].cmdFailed[c] = true;
        portEXIT_CRITICAL(&mux);
        continue;
      }
      if (!n.known) { s.nextTx = now + 500; continue; }
      PCmd p{s.cmdId, (uint8_t)c, (uint8_t)(s.state ? 1 : 0)};
      sendToNode(i, T_CMD, n.session, &p, sizeof(p));
      s.attempts++;
      s.nextTx = now + (isLora ? 1800 + random(0, 700) : 150 + random(0, 60));
      if (isLora) return;   // LoRa bán song công: mỗi vòng chỉ phát 1 lệnh
    }
  }
}

// ------------------------------------------------------------------------------------ task mạng
bool registered[NUM_NODES];
uint32_t regRetryAt[NUM_NODES];
struct Forwarded { uint32_t hash; uint32_t at; } fwd[NUM_NODES][MAX_CH];
uint32_t settleAt[NUM_NODES];
uint32_t httpBackoffUntil = 0, lastPoll = 0;

void netBackoff(int st) {
  httpBackoffUntil = millis() + (st == 429 ? 10000 : 3000);
}

// Khai báo thiết bị lên backend (1 lần mỗi lần khởi động). 409 = đã có cấu hình khác -> dùng cấu hình đang lưu.
// Trả: 1 = xong, 0 = lỗi mạng (thử lại), -1 = bị từ chối (400/401) -> không thử lại ngay.
int ensureRegistered(int i) {
  if (registered[i]) return 1;
  if (!due(millis(), regRetryAt[i])) return -1;
  const NodeDef &d = NODES[i];
  JsonDocument doc;
  doc["id"] = d.devId;
  doc["name"] = d.name;
  doc["cabinetId"] = d.cabinet;
  doc["type"] = d.type;
  doc["ratedPowerW"] = d.ratedW;
  JsonObject th = doc["thresholds"].to<JsonObject>();
  th["minVoltage"] = PG_MIN_V;
  th["maxVoltage"] = PG_MAX_V;
  th["maxCurrent"] = d.maxI;
  th["maxTemperature"] = 80;
  String body, resp;
  serializeJson(doc, body);
  int st = net::request("POST", "/api/devices/register", body, d.devKey, &resp);
  if (st == 200 || st == 201 || st == 409) {
    registered[i] = true;
    Serial.printf("[%s] Khai bao thiet bi '%s': HTTP %d%s\n", d.label, d.devId, st,
                  st == 409 ? " (da co cau hinh khac tren Firestore -> giu cau hinh do)" : "");
    return 1;
  }
  if (st <= 0 || st >= 500 || st == 429) { netBackoff(st); return 0; }
  Serial.printf("[%s] Khai bao '%s' bi tu choi HTTP %d: %s\n", d.label, d.devId, st, resp.c_str());
  if (st == 401) Serial.println("   -> PG_DEVKEY_* khong khop DEVICE_KEYS_JSON cua backend.");
  if (st == 400 && resp.indexOf("cabinetId") >= 0)
    Serial.println("   -> backend chua chap nhan cabinetId nay (registry.js) - xem README muc Backend.");
  regRetryAt[i] = millis() + 60000;
  return -1;
}

String relaysJson(uint16_t st) {
  String s = "[";
  for (int b = 0; b < 8; b++) { if (b) s += ','; s += (st >> b) & 1 ? "true" : "false"; }
  return s + "]";
}

bool postStatusIfDirty() {
  for (int i = 0; i < NUM_NODES; i++) {
    bool dirty;
    uint16_t st;
    portENTER_CRITICAL(&mux);
    dirty = shared[i].statusDirty && shared[i].statusKnown;
    st = shared[i].status;
    portEXIT_CRITICAL(&mux);
    if (!dirty) continue;
    if (ensureRegistered(i) != 1) continue;
    String body = "{\"relays\":" + relaysJson(st) + "}";
    String resp;
    int code = net::request("POST", String("/api/devices/") + NODES[i].devId + "/relays", body, NODES[i].devKey, &resp);
    if (code >= 200 && code < 300) {
      portENTER_CRITICAL(&mux);
      if (shared[i].status == st) shared[i].statusDirty = false;
      portEXIT_CRITICAL(&mux);
    } else if (code == 409) {
      registered[i] = false;
    } else if (code == 400 || code == 401) {
      Serial.printf("[%s] POST relays HTTP %d: %s\n", NODES[i].label, code, resp.c_str());
      portENTER_CRITICAL(&mux);
      shared[i].statusDirty = false;
      portEXIT_CRITICAL(&mux);
    } else {
      netBackoff(code);
    }
    return true;   // tối đa 1 request mỗi lượt
  }
  return false;
}

bool uploadOne() {
  if (!timeValid()) return false;
  UploadItem u;
  bool have;
  portENTER_CRITICAL(&mux);
  have = upCount > 0;
  if (have) u = upq[upHead];
  portEXIT_CRITICAL(&mux);
  if (!have) return false;

  auto pop = [&]() {
    portENTER_CRITICAL(&mux);
    if (upCount && upq[upHead].uid == u.uid) { upHead = (upHead + 1) % PG_UPLOAD_QUEUE_LEN; upCount--; }
    portEXIT_CRITICAL(&mux);
  };
  const NodeDef &d = NODES[u.node];
  int reg = ensureRegistered(u.node);
  if (reg == 0) return true;
  if (reg < 0) { pop(); upRejected++; return true; }   // thiết bị bị backend từ chối: bỏ mẫu, không chặn hàng đợi

  // Giờ đo = bây giờ - thời gian nằm ở master - tuổi mẫu tại slave
  time_t ts = time(nullptr) - (time_t)((millis() - u.rxMs) / 1000) - (time_t)(u.t.ageDs / 10);
  struct tm utc;
  gmtime_r(&ts, &utc);
  char tsz[25];
  strftime(tsz, sizeof(tsz), "%Y-%m-%dT%H:%M:%SZ", &utc);
  char sid[32];
  snprintf(sid, sizeof(sid), "%08lx_%lu", (unsigned long)u.session, (unsigned long)u.sampleSeq);

  JsonDocument doc;
  doc["sampleId"] = sid;
  doc["deviceId"] = d.devId;
  doc["timestamp"] = tsz;
  doc["voltage"] = u.t.v10 / 10.0;
  doc["current"] = u.t.mA / 1000.0;
  doc["powerW"] = u.t.dW / 10.0;
  doc["energyKwh"] = u.t.wh / 1000.0;
  doc["frequency"] = u.t.f10 / 10.0;
  doc["powerFactor"] = u.t.pf100 > 100 ? 1.0 : u.t.pf100 / 100.0;
  JsonArray r = doc["relays"].to<JsonArray>();
  for (int b = 0; b < 8; b++) r.add((bool)((u.t.status >> b) & 1));
  String body, resp;
  serializeJson(doc, body);
  int st = net::request("POST", "/api/telemetry", body, d.devKey, &resp);
  if (st >= 200 && st < 300) { pop(); upSent++; return true; }
  if (st == 409 && resp.indexOf("DEVICE_NOT_REGISTERED") >= 0) { registered[u.node] = false; return true; }
  if (st == 400 || st == 401 || st == 403 || st == 409) {
    Serial.printf("[%s] Server tu choi mau %s: HTTP %d %s\n", d.label, sid, st, resp.c_str());
    pop();
    upRejected++;
    return true;
  }
  netBackoff(st);
  return true;
}

uint32_t fnv1a(const char *s) {
  uint32_t h = 2166136261u;
  while (*s) { h ^= (uint8_t)*s++; h *= 16777619u; }
  return h ? h : 1;
}

void pollCommands() {
  if (millis() - lastPoll < PG_CMD_POLL_MS) return;
  lastPoll = millis();
  for (int i = 0; i < NUM_NODES; i++) {
    if (!NODES[i].numCh) continue;
    Shared sh;
    portENTER_CRITICAL(&mux);
    sh = shared[i];
    for (int c = 0; c < MAX_CH; c++) shared[i].cmdFailed[c] = false;
    portEXIT_CRITICAL(&mux);
    for (int c = 0; c < MAX_CH; c++) if (sh.cmdFailed[c]) fwd[i][c].hash = 0;   // giao thất bại -> cho gửi lại
    if (!sh.known || millis() - sh.lastSeen > 120000) continue;   // node đang mất liên lạc: không hỏi
    if (ensureRegistered(i) != 1) continue;
    String resp;
    int st = net::request("GET", String("/api/devices/") + NODES[i].devId + "/relay-commands", "", NODES[i].devKey, &resp);
    if (st != 200) { if (st <= 0 || st >= 500 || st == 429) netBackoff(st); continue; }
    JsonDocument doc;
    if (deserializeJson(doc, resp)) continue;
    for (JsonObject cmd : doc["commands"].as<JsonArray>()) {
      int ch = cmd["channel"] | -1;
      bool state = cmd["state"] | false;
      const char *at = cmd["updatedAt"] | "";
      if (ch < 0 || ch >= NODES[i].numCh) continue;
      if (sh.statusKnown && (((sh.status >> ch) & 1) != 0) == state) {
        // Đã đúng trạng thái nhưng backend còn giữ lệnh: báo lại trạng thái để backend xoá lệnh (5 s/lần)
        if (due(millis(), settleAt[i])) {
          settleAt[i] = millis() + 5000;
          portENTER_CRITICAL(&mux);
          shared[i].statusDirty = true;
          portEXIT_CRITICAL(&mux);
        }
        continue;
      }
      char key[48];
      snprintf(key, sizeof(key), "%s|%d", at, state ? 1 : 0);
      uint32_t h = fnv1a(key);
      if (fwd[i][ch].hash == h) continue;                  // đã chuyển xuống, đang chờ slave thực hiện
      fwd[i][ch] = {h, millis()};
      CmdReq r{(uint8_t)i, (uint8_t)ch, (uint8_t)(state ? 1 : 0), h};
      xQueueSend(cmdQueue, &r, 0);
      Serial.printf("[%s] Lenh web: kenh %d -> %s\n", NODES[i].label, ch + 1, state ? "BAT" : "TAT");
    }
  }
}

String statusHtml() {
  String h = F("<fieldset><legend>Các tủ</legend><table><tr><th>Tủ</th><th>Đường</th><th>Thấy cách đây</th><th>Trạng thái</th></tr>");
  for (int i = 0; i < NUM_NODES; i++) {
    Shared sh;
    portENTER_CRITICAL(&mux);
    sh = shared[i];
    portEXIT_CRITICAL(&mux);
    h += "<tr><td>" + String(NODES[i].name) + "</td><td>" +
         (rt[i].link == PG_LINK_LORA ? "LoRa" : rt[i].link == PG_LINK_ESPNOW ? "ESP-NOW" : "–") + "</td><td>" +
         (sh.known ? String((millis() - sh.lastSeen) / 1000) + " s" : String("chưa kết nối")) + "</td><td>0x" +
         String(sh.status, HEX) + "</td></tr>";
  }
  return h + F("</table></fieldset>");
}

void netTask(void *) {
  wdtAddThisTask();
  net::gStatusHtml = statusHtml;
  net::begin(PG_WIFI_SSID, PG_WIFI_PASSWORD, PG_DEFAULT_SERVER);
  configTime(0, 0, "pool.ntp.org", "time.google.com", "time.cloudflare.com");
  for (;;) {
    wdtFeed();
    net::loop();
    NetLine l;
    while (xQueueReceive(netLineQueue, &l, 0) == pdTRUE) {
      if (!net::handleCommand(String(l.s))) Serial.println("Lenh khong hop le. Go: help");
    }
    if (WiFi.status() == WL_CONNECTED && due(millis(), httpBackoffUntil)) {
      wdtFeed();
      if (!postStatusIfDirty()) {
        wdtFeed();
        uploadOne();
      }
      wdtFeed();
      pollCommands();
    }
    vTaskDelay(pdMS_TO_TICKS(10));
  }
}

// ------------------------------------------------------------------------------------ Serial, nhật ký
void printList() {
  const uint32_t now = millis();
  for (int i = 0; i < NUM_NODES; i++) {
    const NodeRt &n = rt[i];
    Serial.printf("node %u %-12s %-16s | %s | ", NODES[i].id, NODES[i].label, NODES[i].devId,
                  n.link == PG_LINK_LORA ? "LoRa   " : n.link == PG_LINK_ESPNOW ? "ESP-NOW" : "-      ");
    if (!n.known) Serial.print("CHUA KET NOI");
    else Serial.printf("thay %lus truoc, fw %u.%u, RSSI %d", (unsigned long)((now - n.lastSeen) / 1000), n.fwMaj,
                       n.fwMin, n.rssi);
    Serial.printf(" | trang thai 0x%04X%s | mau %lu trung %lu | sai HMAC %lu, sai phien %lu, sai MAC %lu | lenh ok %lu loi %lu\n",
                  (unsigned)n.status, (n.status & ST_PZEM_FAULT) ? " (PZEM LOI)" : "", (unsigned long)n.samples,
                  (unsigned long)n.dup, (unsigned long)n.badTag, (unsigned long)n.stale, (unsigned long)n.macReject,
                  (unsigned long)n.cmdOk, (unsigned long)n.cmdFail);
  }
}

void printStat() {
  uint8_t cnt;
  portENTER_CRITICAL(&mux);
  cnt = upCount;
  portEXIT_CRITICAL(&mux);
  Serial.printf("Hang doi %u/%u | da gui %lu, server tu choi %lu, bo do day %lu | gio %s%s | WiFi %s kenh %u | ESP-NOW "
                "ACK ok %lu loi %lu, tran hang doi %lu | LoRa thu %lu phat %lu rac %lu cut %lu | heap %u\n",
                cnt, PG_UPLOAD_QUEUE_LEN, (unsigned long)upSent, (unsigned long)upRejected, (unsigned long)upDropped,
                timeValid() ? "OK" : "CHUA CO", net::timeFromHttp ? " (tu server)" : "",
                WiFi.status() == WL_CONNECTED ? "OK" : "MAT", EspNowLink::channel(), (unsigned long)espnow.txOk(),
                (unsigned long)espnow.txFail(), (unsigned long)espnow.rxDropped(), (unsigned long)lora.rxFrames(),
                (unsigned long)lora.txFrames(), (unsigned long)lora.junkBytes(), (unsigned long)lora.cutFrames(),
                (unsigned)ESP.getFreeHeap());
}

void handleSerial() {
  static String line;
  while (Serial.available()) {
    char c = Serial.read();
    if (c == '\r') continue;
    if (c != '\n') { if (line.length() < 118) line += c; continue; }
    line.trim();
    int node, ch; char st[8];
    if (line == "help") {
      Serial.println("list | stat | relay <node 1-3> <kenh 1-4> <on|off> | wifi | wifi add <ssid> <pass> | "
                     "wifi del <ssid> | wifi clear | wifi portal | server [http://ip:4000 | auto]");
    } else if (line == "list") {
      printList();
    } else if (line == "stat") {
      printStat();
    } else if (sscanf(line.c_str(), "relay %d %d %7s", &node, &ch, st) == 3) {
      int i = nodeIndex(node);
      if (i < 0 || ch < 1 || ch > NODES[i].numCh) Serial.println("Node/kenh khong hop le (tu tong khong dieu khien).");
      else {
        CmdReq r{(uint8_t)i, (uint8_t)(ch - 1), (uint8_t)(strcmp(st, "on") == 0), esp_random()};
        xQueueSend(cmdQueue, &r, 0);
        Serial.printf("Gui lenh %s kenh %d -> %s\n", NODES[i].label, ch, r.state ? "BAT" : "TAT");
      }
    } else if (line.length()) {
      NetLine l;
      strncpy(l.s, line.c_str(), sizeof(l.s) - 1);
      l.s[sizeof(l.s) - 1] = 0;
      xQueueSend(netLineQueue, &l, 0);
    }
    line = "";
  }
}

// ------------------------------------------------------------------------------------ setup / loop
void setup() {
  Serial.begin(115200);
  delay(200);
  Serial.printf("\n=== POWERGRID MASTER fw %u.%u | reset: %s ===\n", PG_FW_MAJOR, PG_FW_MINOR,
                resetReasonText(esp_reset_reason()));
  masterSession = newSession();
  cmdQueue = xQueueCreate(16, sizeof(CmdReq));
  netLineQueue = xQueueCreate(4, sizeof(NetLine));

  WiFi.persistent(false);
  WiFi.mode(WIFI_STA);
  WiFi.setSleep(false);              // không ngủ modem: không bỏ lỡ gói ESP-NOW
  WiFi.setAutoReconnect(false);      // pg_net.h tự chọn mạng
  if (!espnow.begin(false, PG_WIFI_CHANNEL)) {
    Serial.println("ESP-NOW khoi tao loi -> khoi dong lai");
    delay(1000);
    ESP.restart();
  }
  lora.begin(Serial2, PG_MASTER_LORA_RX_PIN, PG_MASTER_LORA_TX_PIN, PG_MASTER_LORA_AUX_PIN, PG_LORA_UART_BAUD);
  printOwnMac();
  Serial.printf("ESP-NOW kenh khoi dau %u (sau khi noi router se theo kenh router) | LoRa E32 CHAN 0x%02X (%u MHz)\n",
                PG_WIFI_CHANNEL, PG_LORA_CHANNEL, 410 + PG_LORA_CHANNEL);

  wdtBegin(PG_WDT_MASTER_S);
  xTaskCreatePinnedToCore(netTask, "net", 16384, nullptr, 1, nullptr, 0);
  Serial.println("Master san sang. Go 'help'.");
}

uint32_t lastLog = 0;

void loop() {
  wdtFeed();
  EspNowRx r;
  for (int k = 0; k < 16 && espnow.receive(r); k++) onFrame(PG_LINK_ESPNOW, r.mac, r.rssi, r.data, r.len);
  uint8_t b[MAX_FRAME];
  size_t n;
  for (int k = 0; k < 4 && lora.receive(b, n); k++) onFrame(PG_LINK_LORA, nullptr, 0, b, n);
  acceptCmdRequests();
  serviceCommands();
  handleSerial();
  if (millis() - lastLog > 60000) {
    lastLog = millis();
    printStat();
    printList();
  }
  delay(1);
}
