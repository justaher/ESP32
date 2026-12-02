// pg_net.h – mạng của MASTER (chạy trong task mạng riêng, không chặn việc nhận ESP-NOW/LoRa).
//
//  1) WiFi "mang theo được": nhớ tối đa NET_MAX_SAVED mạng trong NVS + mạng mặc định PG_WIFI_SSID.
//     Lần nối lại ưu tiên mạng/BSSID/kênh vừa dùng (không quét -> không làm gián đoạn ESP-NOW), cứ 3 lần thì quét
//     và vào mạng đã lưu có sóng mạnh nhất.
//  2) Không vào được mạng nào sau 45 s (hoặc giữ nút BOOT 3 s): phát WiFi "PowerGrid-Setup-XXXX" (mật khẩu
//     PG_SETUP_AP_PASS) – trang cài đặt http://192.168.4.1 để chọn WiFi / đặt server.
//  3) Tự tìm server: backend phát beacon UDP 4210 / trả lời "PGDISCOVER". Đặt tay được qua trang cài đặt / Serial.
//  4) HTTP giữ kết nối (keep-alive) tới backend; lấy giờ từ header "Date" của server khi chưa có NTP (mạng LAN
//     không ra Internet vẫn gắn được thời gian cho mẫu đo).
// Lệnh Serial: wifi | wifi add <ssid> <mật khẩu> | wifi del <ssid> | wifi clear | wifi portal | server [url|auto]
#pragma once
#include <Arduino.h>
#include <WiFi.h>
#include <WiFiUdp.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <WebServer.h>
#include <DNSServer.h>
#include <ESPmDNS.h>
#include <Preferences.h>
#include <sys/time.h>

#ifndef NET_MAX_SAVED
  #define NET_MAX_SAVED 6
#endif
#ifndef NET_PORTAL_AFTER_MS
  #define NET_PORTAL_AFTER_MS 45000UL
#endif
#ifndef NET_BUTTON_PIN
  #define NET_BUTTON_PIN 0            // nút BOOT trên board (bản vẽ master: GPIO0 song song nút BOOT)
#endif
#ifndef DISCOVERY_PORT
  #define DISCOVERY_PORT 4210
#endif
#define MDNS_NAME "powergrid-master"
// Chuỗi PEM root CA nếu server là https:// (để trống khi dùng http trong LAN)
static const char PG_ROOT_CA[] = "";

namespace net {

struct Saved { String ssid, pass; };
Saved saved[NET_MAX_SAVED];
int savedCount = 0;
Preferences prefs;
WebServer web(80);
DNSServer dns;
WiFiUDP udp;
WiFiClient plain;
WiFiClientSecure secure;
HTTPClient http;

String manualServer, foundServer, defaultServer;
bool portalOn = false, serverConfirmed = false, timeFromHttp = false;
int httpFailStreak = 0;
uint32_t downSince = 0, lastAttempt = 0, lastDiscover = 0, connectedAt = 0, btnSince = 0;
uint8_t attemptNo = 0;
String trying;
// mạng vừa nối thành công (nối lại nhanh không cần quét)
String lastSsid;
uint8_t lastBssid[6] = {0}, lastChannel = 0;

const char *gDefSsid = nullptr, *gDefPass = nullptr;

// ---------------- lưu trữ ----------------
void load() {
  prefs.begin("pgnet", true);
  savedCount = min((int)prefs.getUChar("n", 0), NET_MAX_SAVED);
  for (int i = 0; i < savedCount; i++) {
    saved[i].ssid = prefs.getString(("s" + String(i)).c_str(), "");
    saved[i].pass = prefs.getString(("p" + String(i)).c_str(), "");
  }
  manualServer = prefs.getString("srv", "");
  foundServer = prefs.getString("auto", "");
  lastSsid = prefs.getString("ls", "");
  lastChannel = prefs.getUChar("lc", 0);
  prefs.getBytes("lb", lastBssid, 6);
  prefs.end();
}

void store() {
  prefs.begin("pgnet", false);
  prefs.putUChar("n", savedCount);
  for (int i = 0; i < savedCount; i++) {
    prefs.putString(("s" + String(i)).c_str(), saved[i].ssid);
    prefs.putString(("p" + String(i)).c_str(), saved[i].pass);
  }
  prefs.putString("srv", manualServer);
  prefs.putString("auto", foundServer);
  prefs.end();
}

void storeLast() {
  prefs.begin("pgnet", false);
  prefs.putString("ls", lastSsid);
  prefs.putUChar("lc", lastChannel);
  prefs.putBytes("lb", lastBssid, 6);
  prefs.end();
}

int findSaved(const String &ssid) {
  for (int i = 0; i < savedCount; i++) if (saved[i].ssid == ssid) return i;
  return -1;
}

void addNetwork(const String &ssid, const String &pass) {
  if (!ssid.length()) return;
  int k = findSaved(ssid);
  if (k < 0) k = savedCount < NET_MAX_SAVED ? savedCount++ : NET_MAX_SAVED - 1;
  for (int i = k; i > 0; i--) saved[i] = saved[i - 1];
  saved[0] = {ssid, pass};
  store();
}

void delNetwork(const String &ssid) {
  int k = findSaved(ssid);
  if (k < 0) return;
  for (int i = k; i < savedCount - 1; i++) saved[i] = saved[i + 1];
  savedCount--;
  store();
}

bool candidatePass(const String &ssid, String &pass) {
  int k = findSaved(ssid);
  if (k >= 0) { pass = saved[k].pass; return true; }
  if (gDefSsid && ssid == gDefSsid) { pass = gDefPass; return true; }
  return false;
}

// ---------------- địa chỉ server ----------------
String serverBase() {
  if (manualServer.length()) return manualServer;
  if (foundServer.length()) return foundServer;
  return defaultServer;
}

void reportHttp(int status) {
  if (status > 0) { httpFailStreak = 0; serverConfirmed = true; return; }
  if (++httpFailStreak >= 3) { serverConfirmed = false; lastDiscover = 0; }
}

void pollDiscovery() {
  int n = udp.parsePacket();
  if (n > 0) {
    char buf[160];
    int len = udp.read(buf, sizeof(buf) - 1);
    buf[len > 0 ? len : 0] = 0;
    String msg(buf);
    if (msg.indexOf("\"svc\":\"powergrid\"") >= 0) {
      int p = msg.indexOf("\"port\":");
      long port = p >= 0 ? msg.substring(p + 7).toInt() : 4000;
      String base = "http://" + udp.remoteIP().toString() + ":" + String(port > 0 ? port : 4000);
      if (base != foundServer) {
        foundServer = base;
        store();
        Serial.printf("[net] Tim thay server: %s%s\n", base.c_str(), manualServer.length() ? " (dang dung server dat tay)" : "");
      }
      if (!manualServer.length()) httpFailStreak = 0;
    }
  }
  if (WiFi.status() == WL_CONNECTED && !serverConfirmed && !manualServer.length() && millis() - lastDiscover > 5000) {
    lastDiscover = millis();
    udp.beginPacket(IPAddress(255, 255, 255, 255), DISCOVERY_PORT);
    udp.print("PGDISCOVER");
    udp.endPacket();
  }
}

// ---------------- giờ từ header Date của server (dự phòng khi chưa có NTP) ----------------
int64_t daysFromCivil(int y, unsigned m, unsigned d) {   // H. Hinnant
  y -= m <= 2;
  const int era = (y >= 0 ? y : y - 399) / 400;
  const unsigned yoe = (unsigned)(y - era * 400);
  const unsigned doy = (153 * (m + (m > 2 ? -3 : 9)) + 2) / 5 + d - 1;
  const unsigned doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
  return (int64_t)era * 146097 + (int64_t)doe - 719468;
}

void timeFromDateHeader(const String &date) {
  if (time(nullptr) > 1700000000 || !date.length()) return;   // đã có giờ (NTP) -> không đụng
  char mon[4] = {0};
  int d, y, hh, mm, ss;
  if (sscanf(date.c_str(), "%*3s, %d %3s %d %d:%d:%d", &d, mon, &y, &hh, &mm, &ss) != 6) return;
  static const char *M = "JanFebMarAprMayJunJulAugSepOctNovDec";
  const char *p = strstr(M, mon);
  if (!p) return;
  unsigned m = (unsigned)((p - M) / 3) + 1;
  int64_t t = daysFromCivil(y, m, d) * 86400 + hh * 3600 + mm * 60 + ss;
  struct timeval tv = {(time_t)t, 0};
  settimeofday(&tv, nullptr);
  timeFromHttp = true;
  Serial.printf("[net] Chua co NTP -> lay gio tu server: %s\n", date.c_str());
}

// ---------------- HTTP (giữ kết nối) ----------------
// method: "GET" / "POST". Trả mã HTTP (> 0) hoặc lỗi (<= 0). resp nhận thân trả lời nếu khác nullptr.
int request(const char *method, const String &path, const String &body, const char *deviceKey, String *resp) {
  if (WiFi.status() != WL_CONNECTED) return -100;
  String url = serverBase() + path;
  bool ok;
  if (url.startsWith("https://")) {
    if (!strlen(PG_ROOT_CA)) { Serial.println("[net] Server https can PG_ROOT_CA"); return -101; }
    secure.setCACert(PG_ROOT_CA);
    ok = http.begin(secure, url);
  } else {
    ok = http.begin(plain, url);
  }
  if (!ok) return -102;
  http.setReuse(true);
  http.setConnectTimeout(3000);
  http.setTimeout(4000);
  static const char *hdrs[] = {"Date"};
  http.collectHeaders(hdrs, 1);
  http.addHeader("X-Device-Key", deviceKey);
  int st;
  if (!strcmp(method, "POST")) {
    http.addHeader("Content-Type", "application/json");
    st = http.POST(body);
  } else {
    st = http.GET();
  }
  if (st > 0) {
    if (resp) *resp = http.getString();
    timeFromDateHeader(http.header("Date"));
  }
  http.end();
  reportHttp(st);
  return st;
}

// ---------------- kết nối WiFi ----------------
void tryConnect() {
  lastAttempt = millis();
  attemptNo++;
  String pass;
  // Nối nhanh vào mạng vừa dùng (đúng BSSID + kênh, không quét) – 2 trên 3 lần thử
  if (lastSsid.length() && lastChannel && attemptNo % 3 != 0 && candidatePass(lastSsid, pass)) {
    trying = lastSsid;
    Serial.printf("[net] WiFi: noi lai '%s' (kenh %u, khong quet)\n", trying.c_str(), lastChannel);
    WiFi.disconnect(false, false);
    delay(50);
    WiFi.begin(trying.c_str(), pass.c_str(), lastChannel, lastBssid, true);
    return;
  }
  int n = WiFi.scanNetworks(false, false);
  int best = -1, bestRssi = -1000;
  for (int i = 0; i < n; i++) {
    String tmp;
    if (candidatePass(WiFi.SSID(i), tmp) && WiFi.RSSI(i) > bestRssi) { best = i; bestRssi = WiFi.RSSI(i); pass = tmp; }
  }
  if (best < 0) {
    Serial.printf("[net] WiFi: quet thay %d mang, khong co mang nao da luu.\n", n);
    WiFi.scanDelete();
    return;
  }
  trying = WiFi.SSID(best);
  uint8_t ch = WiFi.channel(best);
  uint8_t bssid[6];
  memcpy(bssid, WiFi.BSSID(best), 6);
  WiFi.scanDelete();
  Serial.printf("[net] WiFi: thu '%s' (%d dBm, kenh %u)\n", trying.c_str(), bestRssi, ch);
  WiFi.disconnect(false, false);
  delay(50);
  WiFi.begin(trying.c_str(), pass.c_str(), ch, bssid, true);
}

// ---------------- trang cài đặt ----------------
String esc(const String &s) {
  String o;
  o.reserve(s.length());
  for (char c : s) {
    if (c == '<') o += "&lt;"; else if (c == '>') o += "&gt;"; else if (c == '&') o += "&amp;";
    else if (c == '"') o += "&quot;"; else o += c;
  }
  return o;
}
bool fromAp() { return web.client().localIP() == WiFi.softAPIP(); }
bool authorized() { return fromAp() || web.arg("pin") == PG_SETUP_AP_PASS; }

typedef String (*StatusHtmlFn)();
StatusHtmlFn gStatusHtml = nullptr;   // master.ino cung cấp bảng trạng thái các tủ

void pageRoot() {
  int n = WiFi.scanComplete();
  if (n == WIFI_SCAN_FAILED) { WiFi.scanNetworks(true); n = -1; }
  String h = F("<!doctype html><html><head><meta charset=utf-8><meta name=viewport content='width=device-width,initial-scale=1'>"
               "<title>PowerGrid Master</title><style>body{font-family:system-ui,Arial;max-width:560px;margin:16px auto;padding:0 14px;color:#1d2433}"
               "h1{font-size:20px}fieldset{border:1px solid #c9d1de;border-radius:8px;margin:12px 0}input,select,button{font-size:16px;width:100%;"
               "box-sizing:border-box;padding:8px;margin:4px 0 10px}button{background:#1f5fbf;color:#fff;border:0;border-radius:6px}"
               "small{color:#5b6475}.ok{color:#11793b}.bad{color:#b3261e}li{margin:4px 0}table{border-collapse:collapse;width:100%}"
               "td,th{border-bottom:1px solid #e3e7ee;padding:4px;text-align:left;font-size:14px}</style></head><body>"
               "<h1>PowerGrid Master – cài đặt</h1>");
  if (WiFi.status() == WL_CONNECTED)
    h += "<p class=ok>Đang nối: <b>" + esc(WiFi.SSID()) + "</b>, IP " + WiFi.localIP().toString() + ", kênh " +
         String(WiFi.channel()) + ", " + String(WiFi.RSSI()) + " dBm</p>";
  else
    h += F("<p class=bad>Chưa nối WiFi.</p>");
  h += "<p>Server: <b>" + esc(serverBase()) + "</b> " +
       String(serverConfirmed ? "<span class=ok>(đã gửi được)</span>" : "<span class=bad>(chưa gửi được)</span>") + "</p>";
  if (gStatusHtml) h += gStatusHtml();
  h += F("<form method=post action=/save><fieldset><legend>Thêm / sửa mạng WiFi</legend><label>Tên mạng (SSID)</label>"
         "<select name=pick onchange=\"s.value=this.value\"><option value=''>– chọn mạng quét được –</option>");
  for (int i = 0; i < n; i++) h += "<option>" + esc(WiFi.SSID(i)) + "</option>";
  h += F("</select><input id=s name=ssid placeholder='hoặc gõ tên mạng'><label>Mật khẩu WiFi</label><input name=pass type=password>"
         "<label>Server (để trống = tự tìm)</label><input name=server placeholder='http://192.168.1.5:4000'>");
  if (!fromAp()) h += F("<label>Mã cài đặt</label><input name=pin type=password>");
  h += F("<button>Lưu và kết nối</button></fieldset></form><fieldset><legend>Mạng đã lưu</legend><ul>");
  for (int i = 0; i < savedCount; i++)
    h += "<li>" + esc(saved[i].ssid) + " <a href='/del?ssid=" + esc(saved[i].ssid) + "'>xoá</a></li>";
  if (!savedCount) h += F("<li><small>(chưa có – chỉ dùng mạng mặc định trong pg_secrets.h)</small></li>");
  h += F("</ul></fieldset><p><a href=/>Tải lại</a></p></body></html>");
  web.send(200, "text/html; charset=utf-8", h);
  if (n >= 0) { WiFi.scanDelete(); WiFi.scanNetworks(true); }
}

void pageSave() {
  if (!authorized()) { web.send(403, "text/plain; charset=utf-8", "Sai mã cài đặt"); return; }
  String ssid = web.arg("ssid"); ssid.trim();
  String server = web.arg("server"); server.trim();
  while (server.endsWith("/")) server.remove(server.length() - 1);
  if (server.endsWith("/api/telemetry")) server.remove(server.length() - 14);
  if (server.length() && !server.startsWith("http")) server = "http://" + server;
  manualServer = server;
  if (ssid.length()) addNetwork(ssid, web.arg("pass")); else store();
  web.send(200, "text/html; charset=utf-8",
           "<meta charset=utf-8><meta name=viewport content='width=device-width'><p>Đã lưu. Master đang nối <b>" +
               esc(ssid.length() ? ssid : WiFi.SSID()) + "</b>…</p><p>Khoảng 20 s sau mở lại <a href=/>trang này</a>.</p>");
  serverConfirmed = false;
  lastDiscover = 0;
  if (ssid.length()) { delay(300); lastSsid = ""; lastAttempt = 0; attemptNo = 2; WiFi.disconnect(false, false); }
}

void pageDel() {
  if (!authorized()) { web.send(403, "text/plain; charset=utf-8", "Sai mã cài đặt"); return; }
  delNetwork(web.arg("ssid"));
  web.sendHeader("Location", "/");
  web.send(302);
}

void startPortal() {
  if (portalOn) return;
  char name[32];
  uint8_t mac[6];
  WiFi.macAddress(mac);
  snprintf(name, sizeof(name), "PowerGrid-Setup-%02X%02X", mac[4], mac[5]);
  WiFi.mode(WIFI_AP_STA);
  // Kênh AP = kênh ESP-NOW (khi STA chưa nối) để slave vẫn liên lạc được trong lúc cài đặt
  WiFi.softAP(name, PG_SETUP_AP_PASS, WiFi.status() == WL_CONNECTED ? WiFi.channel() : PG_WIFI_CHANNEL);
  dns.start(53, "*", WiFi.softAPIP());
  portalOn = true;
  Serial.printf("[net] == WiFi cai dat: '%s' (mat khau = PG_SETUP_AP_PASS) -> mo http://%s ==\n", name,
                WiFi.softAPIP().toString().c_str());
}

void stopPortal() {
  if (!portalOn) return;
  dns.stop();
  WiFi.softAPdisconnect(true);
  WiFi.mode(WIFI_STA);
  portalOn = false;
  Serial.println("[net] Da tat WiFi cai dat.");
}

// ---------------- vòng đời ----------------
void begin(const char *defSsid, const char *defPass, const char *defServer) {
  gDefSsid = (defSsid && strlen(defSsid) && strcmp(defSsid, "ten-wifi") != 0) ? defSsid : nullptr;
  gDefPass = defPass;
  defaultServer = defServer;
  load();
  pinMode(NET_BUTTON_PIN, INPUT_PULLUP);
  WiFi.setHostname(MDNS_NAME);
  web.on("/", HTTP_GET, pageRoot);
  web.on("/save", HTTP_POST, pageSave);
  web.on("/del", HTTP_GET, pageDel);
  web.onNotFound([] {
    web.sendHeader("Location", "http://" + (fromAp() ? WiFi.softAPIP() : WiFi.localIP()).toString() + "/");
    web.send(302);
  });
  web.begin();
  udp.begin(DISCOVERY_PORT);
  downSince = millis();
  Serial.printf("[net] Mang da luu: %d (+ mac dinh '%s'). Server: %s\n", savedCount, gDefSsid ? gDefSsid : "-",
                serverBase().c_str());
  tryConnect();
}

void loop() {
  web.handleClient();
  if (portalOn) dns.processNextRequest();
  pollDiscovery();

  if (digitalRead(NET_BUTTON_PIN) == LOW) {
    if (!btnSince) btnSince = millis();
    else if (millis() - btnSince > 3000 && !portalOn) startPortal();
  } else btnSince = 0;

  if (WiFi.status() == WL_CONNECTED) {
    if (downSince) {
      downSince = 0;
      connectedAt = millis();
      attemptNo = 0;
      if (trying.length() && findSaved(trying) < 0 && (!gDefSsid || trying != gDefSsid)) addNetwork(trying, WiFi.psk());
      if (WiFi.SSID() != lastSsid || WiFi.channel() != lastChannel || memcmp(WiFi.BSSID(), lastBssid, 6)) {
        lastSsid = WiFi.SSID();
        lastChannel = WiFi.channel();
        memcpy(lastBssid, WiFi.BSSID(), 6);
        storeLast();
      }
      MDNS.end();
      if (MDNS.begin(MDNS_NAME)) MDNS.addService("http", "tcp", 80);
      serverConfirmed = false;
      lastDiscover = 0;
      Serial.printf("[net] WiFi da noi '%s', IP %s, kenh %u, %d dBm. Trang cai dat: http://%s/\n", WiFi.SSID().c_str(),
                    WiFi.localIP().toString().c_str(), WiFi.channel(), WiFi.RSSI(), WiFi.localIP().toString().c_str());
      if (WiFi.channel() != PG_WIFI_CHANNEL)
        Serial.printf("[net] CANH BAO: router dang o kenh %u, khac PG_WIFI_CHANNEL = %u. Slave van tu do kenh, nhung "
                      "nen dat router CO DINH kenh %u (hoac sua PG_WIFI_CHANNEL) de ESP-NOW on dinh.\n",
                      WiFi.channel(), PG_WIFI_CHANNEL, PG_WIFI_CHANNEL);
    }
    if (portalOn && millis() - connectedAt > 60000 && WiFi.softAPgetStationNum() == 0) stopPortal();
    return;
  }
  if (!downSince) { downSince = millis(); Serial.println("[net] Mat WiFi."); }
  if (!portalOn && millis() - downSince > NET_PORTAL_AFTER_MS) startPortal();
  uint32_t gap = portalOn ? (WiFi.softAPgetStationNum() ? 60000UL : 30000UL) : 15000UL;
  if (millis() - lastAttempt > gap) tryConnect();
}

bool handleCommand(const String &line) {
  if (line == "wifi") {
    Serial.printf("WiFi: %s | SSID '%s' | IP %s | kenh %u | RSSI %d | AP cai dat: %s\n",
                  WiFi.status() == WL_CONNECTED ? "OK" : "chua noi", WiFi.SSID().c_str(),
                  WiFi.localIP().toString().c_str(), WiFi.channel(), WiFi.RSSI(), portalOn ? "BAT" : "tat");
    for (int i = 0; i < savedCount; i++) Serial.printf("  %d. %s\n", i + 1, saved[i].ssid.c_str());
    Serial.printf("  mac dinh: %s\nServer: %s (%s)\n", gDefSsid ? gDefSsid : "-", serverBase().c_str(),
                  serverConfirmed ? "da gui duoc" : "chua gui duoc");
    return true;
  }
  if (line.startsWith("wifi add ")) {
    String rest = line.substring(9);
    rest.trim();
    int sp = rest.lastIndexOf(' ');
    String ssid = sp > 0 ? rest.substring(0, sp) : rest, pass = sp > 0 ? rest.substring(sp + 1) : "";
    addNetwork(ssid, pass);
    Serial.printf("Da luu '%s'. Dang noi lai...\n", ssid.c_str());
    lastSsid = "";
    attemptNo = 2;
    lastAttempt = 0;
    WiFi.disconnect(false, false);
    downSince = millis();
    return true;
  }
  if (line.startsWith("wifi del ")) { delNetwork(line.substring(9)); Serial.println("Da xoa."); return true; }
  if (line == "wifi clear") { savedCount = 0; store(); Serial.println("Da xoa moi mang da luu."); return true; }
  if (line == "wifi portal") { startPortal(); return true; }
  if (line == "server") { Serial.printf("Server: %s\n", serverBase().c_str()); return true; }
  if (line.startsWith("server ")) {
    String v = line.substring(7);
    v.trim();
    if (v == "auto") manualServer = "";
    else {
      if (v.endsWith("/api/telemetry")) v.remove(v.length() - 14);
      if (!v.startsWith("http")) v = "http://" + v;
      manualServer = v;
    }
    store();
    serverConfirmed = false;
    lastDiscover = 0;
    Serial.printf("Server: %s\n", serverBase().c_str());
    return true;
  }
  return false;
}

}  // namespace net
