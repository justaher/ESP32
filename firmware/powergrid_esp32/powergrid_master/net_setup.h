// net_setup.h – WiFi "mang theo được" cho ESP32 MASTER: đổi nơi làm việc KHÔNG phải sửa code, nạp lại.
//
//  1) Nhớ tối đa NET_MAX_SAVED mạng WiFi trong NVS (bộ nhớ không mất khi tắt điện). Khi khởi động hoặc
//     mất mạng, master quét sóng và vào mạng ĐÃ LƯU có tín hiệu mạnh nhất. Mạng ghi trong master_config.h
//     (WIFI_SSID) luôn được thử như một mạng đã lưu.
//  2) Không vào được mạng nào sau NET_PORTAL_AFTER_MS (hoặc giữ nút BOOT 3 s): master phát WiFi
//     "PowerGrid-Setup-XXXX" (mật khẩu SETUP_AP_PASS). Dùng điện thoại/laptop vào mạng đó -> trang cài đặt
//     tự mở (hoặc gõ http://192.168.4.1) -> chọn WiFi, nhập mật khẩu -> Lưu. Master vẫn tiếp tục thử mạng
//     đã lưu ở nền; nối được thì tự tắt WiFi cài đặt.
//  3) Tự tìm server: backend phát beacon UDP cổng 4210 và trả lời gói "PGDISCOVER". Master lấy IP người gửi
//     làm địa chỉ server -> không cần ghi IP laptop. Có thể đặt cố định qua trang cài đặt hoặc lệnh Serial.
//  4) Khi đã vào mạng: trang cài đặt vẫn mở tại http://<IP master>/ hoặc http://powergrid-master.local/
//     (đổi cài đặt phải nhập mã SETUP_AP_PASS).
//
// Lệnh Serial: wifi | wifi add <ssid> <mật khẩu> | wifi del <ssid> | wifi clear | wifi portal |
//              server | server <http://ip:4000> | server auto
#pragma once
#include <Arduino.h>
#include <WiFi.h>
#include <WiFiUdp.h>
#include <WebServer.h>
#include <DNSServer.h>
#include <ESPmDNS.h>
#include <Preferences.h>

#ifndef SETUP_AP_PASS
  #define SETUP_AP_PASS "powergrid"     // >= 8 ký tự; cũng là mã xác nhận khi đổi cài đặt từ mạng LAN
#endif
#ifndef NET_MAX_SAVED
  #define NET_MAX_SAVED 6
#endif
#ifndef NET_PORTAL_AFTER_MS
  #define NET_PORTAL_AFTER_MS 45000UL   // không vào được mạng nào trong 45 s -> bật WiFi cài đặt
#endif
#ifndef NET_BUTTON_PIN
  #define NET_BUTTON_PIN 0              // nút BOOT trên board, giữ 3 s để bật WiFi cài đặt
#endif
#ifndef DISCOVERY_PORT
  #define DISCOVERY_PORT 4210
#endif
#ifndef MDNS_NAME
  #define MDNS_NAME "powergrid-master"
#endif

namespace net {

struct Saved { String ssid, pass; };
Saved saved[NET_MAX_SAVED];
int savedCount = 0;
Preferences prefs;
WebServer web(80);
DNSServer dns;
WiFiUDP udp;

String manualServer;     // đặt tay (ưu tiên nhất), dạng http://192.168.1.5:4000
String foundServer;      // tự tìm qua UDP
String defaultServer;    // từ API_URL trong master_config.h
bool portalOn = false;
bool serverConfirmed = false;   // đã có HTTP thành công tới server hiện tại
int httpFailStreak = 0;
unsigned long downSince = 0, lastAttempt = 0, lastDiscover = 0, connectedAt = 0, btnSince = 0;
String trying;           // SSID đang thử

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

int findSaved(const String &ssid) {
  for (int i = 0; i < savedCount; i++) if (saved[i].ssid == ssid) return i;
  return -1;
}

// Mạng mới/sửa được đưa lên đầu danh sách; đầy thì bỏ mạng cũ nhất (cuối danh sách).
void addNetwork(const String &ssid, const String &pass) {
  if (!ssid.length()) return;
  int k = findSaved(ssid);
  if (k < 0) k = savedCount < NET_MAX_SAVED ? savedCount++ : NET_MAX_SAVED - 1;
  for (int i = k; i > 0; i--) saved[i] = saved[i - 1];
  saved[0] = { ssid, pass };
  store();
}

void delNetwork(const String &ssid) {
  int k = findSaved(ssid);
  if (k < 0) return;
  for (int i = k; i < savedCount - 1; i++) saved[i] = saved[i + 1];
  savedCount--;
  store();
}

// ---------------- địa chỉ server ----------------
String serverBase() {
  if (manualServer.length()) return manualServer;
  if (foundServer.length()) return foundServer;
  return defaultServer;
}
String telemetryUrl() { return serverBase() + "/api/telemetry"; }

// Gọi sau mỗi request HTTP: lỗi kết nối liên tiếp -> dò lại server (laptop có thể đã đổi IP).
void reportHttp(int status) {
  if (status > 0) { httpFailStreak = 0; serverConfirmed = true; return; }
  if (++httpFailStreak >= 3) { serverConfirmed = false; lastDiscover = 0; }
}

void sendDiscover() {
  if (WiFi.status() != WL_CONNECTED) return;
  udp.beginPacket(IPAddress(255, 255, 255, 255), DISCOVERY_PORT);
  udp.print("PGDISCOVER");
  udp.endPacket();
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
        Serial.printf("Tìm thấy server: %s%s\n", base.c_str(), manualServer.length() ? " (đang dùng server đặt tay)" : "");
      }
      if (!manualServer.length()) { httpFailStreak = 0; }
    }
  }
  if (WiFi.status() == WL_CONNECTED && !serverConfirmed && !manualServer.length() &&
      millis() - lastDiscover > 5000) {
    lastDiscover = millis();
    sendDiscover();
  }
}

// ---------------- kết nối WiFi ----------------
// Mạng ứng viên: các mạng đã lưu + mạng mặc định trong master_config.h (nếu chưa có trong danh sách).
bool candidatePass(const String &ssid, String &pass, const char *defSsid, const char *defPass) {
  int k = findSaved(ssid);
  if (k >= 0) { pass = saved[k].pass; return true; }
  if (defSsid && ssid == defSsid) { pass = defPass; return true; }
  return false;
}

const char *gDefSsid = nullptr, *gDefPass = nullptr;

void tryConnect() {
  lastAttempt = millis();
  int n = WiFi.scanNetworks(false, false);
  int best = -1, bestRssi = -1000;
  String pass;
  for (int i = 0; i < n; i++) {
    String tmp;
    if (candidatePass(WiFi.SSID(i), tmp, gDefSsid, gDefPass) && WiFi.RSSI(i) > bestRssi) {
      best = i; bestRssi = WiFi.RSSI(i); pass = tmp;
    }
  }
  if (best < 0) {
    Serial.printf("WiFi: quét thấy %d mạng, không có mạng nào đã lưu.%s\n", n,
                  portalOn ? "" : " Sẽ bật WiFi cài đặt nếu tiếp tục không vào được.");
    WiFi.scanDelete();
    return;
  }
  trying = WiFi.SSID(best);
  WiFi.scanDelete();
  Serial.printf("WiFi: thử '%s' (%d dBm)\n", trying.c_str(), bestRssi);
  WiFi.disconnect(false, false);
  delay(100);
  WiFi.begin(trying.c_str(), pass.c_str());
}

// ---------------- trang cài đặt ----------------
String esc(const String &s) {
  String o; o.reserve(s.length());
  for (char c : s) {
    if (c == '<') o += "&lt;"; else if (c == '>') o += "&gt;"; else if (c == '&') o += "&amp;";
    else if (c == '"') o += "&quot;"; else o += c;
  }
  return o;
}

bool fromAp() { return web.client().localIP() == WiFi.softAPIP(); }

void pageRoot() {
  int n = WiFi.scanComplete();
  if (n == WIFI_SCAN_FAILED) { WiFi.scanNetworks(true); n = -1; }
  String h = F("<!doctype html><html><head><meta charset=utf-8><meta name=viewport content='width=device-width,initial-scale=1'>"
               "<title>PowerGrid Master</title><style>body{font-family:system-ui,Arial;max-width:520px;margin:16px auto;padding:0 14px;color:#1d2433}"
               "h1{font-size:20px}fieldset{border:1px solid #c9d1de;border-radius:8px;margin:12px 0}input,select,button{font-size:16px;width:100%;"
               "box-sizing:border-box;padding:8px;margin:4px 0 10px}button{background:#1f5fbf;color:#fff;border:0;border-radius:6px}"
               "small{color:#5b6475}.ok{color:#11793b}.bad{color:#b3261e}li{margin:4px 0}</style></head><body><h1>PowerGrid Master – cài đặt mạng</h1>");
  if (WiFi.status() == WL_CONNECTED)
    h += "<p class=ok>Đang nối: <b>" + esc(WiFi.SSID()) + "</b>, IP " + WiFi.localIP().toString() + ", " + String(WiFi.RSSI()) + " dBm</p>";
  else
    h += "<p class=bad>Chưa nối WiFi.</p>";
  h += "<p>Server: <b>" + esc(serverBase()) + "</b> " +
       String(serverConfirmed ? "<span class=ok>(đã gửi được)</span>" : "<span class=bad>(chưa gửi được)</span>") +
       "<br><small>" + (manualServer.length() ? "đặt tay" : (foundServer.length() ? "tự tìm qua UDP" : "mặc định trong code")) + "</small></p>";
  h += F("<form method=post action=/save><fieldset><legend>Thêm / sửa mạng WiFi</legend><label>Tên mạng (SSID)</label><select name=pick onchange=\"s.value=this.value\"><option value=''>– chọn mạng quét được –</option>");
  for (int i = 0; i < n; i++)
    h += "<option>" + esc(WiFi.SSID(i)) + "</option>";
  h += F("</select><input id=s name=ssid placeholder='hoặc gõ tên mạng'><label>Mật khẩu WiFi</label><input name=pass type=password>"
         "<label>Server (để trống = tự tìm)</label><input name=server placeholder='http://192.168.1.5:4000'>");
  if (!fromAp()) h += F("<label>Mã cài đặt (mật khẩu WiFi cài đặt)</label><input name=pin type=password>");
  h += F("<button>Lưu và kết nối</button></fieldset></form><fieldset><legend>Mạng đã lưu</legend><ul>");
  for (int i = 0; i < savedCount; i++)
    h += "<li>" + esc(saved[i].ssid) + " <a href='/del?ssid=" + esc(saved[i].ssid) + "'>xoá</a></li>";
  if (!savedCount) h += F("<li><small>(chưa có – chỉ dùng mạng mặc định trong code)</small></li>");
  h += F("</ul><small>Xoá mạng từ LAN cần thêm &amp;pin=... vào địa chỉ.</small></fieldset><p><a href=/>Quét lại</a></p></body></html>");
  web.send(200, "text/html; charset=utf-8", h);
  if (n >= 0) { WiFi.scanDelete(); WiFi.scanNetworks(true); }   // chuẩn bị danh sách cho lần mở sau
}

bool authorized() { return fromAp() || web.arg("pin") == SETUP_AP_PASS; }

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
           esc(ssid.length() ? ssid : WiFi.SSID()) + "</b>…</p><p>Sau khoảng 20 s mở lại <a href=/>trang này</a> để xem kết quả.</p>");
  serverConfirmed = false; lastDiscover = 0;
  if (ssid.length()) { delay(300); lastAttempt = 0; WiFi.disconnect(false, false); }
}

void pageDel() {
  if (!authorized()) { web.send(403, "text/plain; charset=utf-8", "Sai mã cài đặt"); return; }
  delNetwork(web.arg("ssid"));
  web.sendHeader("Location", "/"); web.send(302);
}

void startPortal() {
  if (portalOn) return;
  char name[32];
  uint8_t mac[6]; WiFi.macAddress(mac);
  snprintf(name, sizeof(name), "PowerGrid-Setup-%02X%02X", mac[4], mac[5]);
  WiFi.mode(WIFI_AP_STA);
  WiFi.softAP(name, SETUP_AP_PASS);
  dns.start(53, "*", WiFi.softAPIP());   // mọi tên miền -> trang cài đặt (captive portal)
  portalOn = true;
  Serial.printf("== WiFi cài đặt: '%s' mật khẩu '%s' -> mở http://%s ==\n", name, SETUP_AP_PASS,
                WiFi.softAPIP().toString().c_str());
}

void stopPortal() {
  if (!portalOn) return;
  dns.stop();
  WiFi.softAPdisconnect(true);
  WiFi.mode(WIFI_STA);
  portalOn = false;
  Serial.println("Đã tắt WiFi cài đặt.");
}

// ---------------- vòng đời ----------------
void begin(const char *defSsid, const char *defPass, const char *apiUrl) {
  gDefSsid = (defSsid && strlen(defSsid) && strcmp(defSsid, "your-wifi") != 0) ? defSsid : nullptr;
  gDefPass = defPass;
  defaultServer = apiUrl;
  if (defaultServer.endsWith("/api/telemetry")) defaultServer.remove(defaultServer.length() - 14);
  load();
  pinMode(NET_BUTTON_PIN, INPUT_PULLUP);
  WiFi.mode(WIFI_STA);
  WiFi.setHostname(MDNS_NAME);
  web.on("/", HTTP_GET, pageRoot);
  web.on("/save", HTTP_POST, pageSave);
  web.on("/del", HTTP_GET, pageDel);
  web.onNotFound([] {   // captive portal: điện thoại hỏi trang lạ -> chuyển về trang cài đặt
    web.sendHeader("Location", "http://" + (fromAp() ? WiFi.softAPIP() : WiFi.localIP()).toString() + "/");
    web.send(302);
  });
  web.begin();
  udp.begin(DISCOVERY_PORT);
  downSince = millis();
  Serial.printf("Mạng đã lưu: %d (+ mặc định '%s'). Server: %s\n", savedCount, gDefSsid ? gDefSsid : "-",
                serverBase().c_str());
  tryConnect();
}

void loop() {
  web.handleClient();
  if (portalOn) dns.processNextRequest();
  pollDiscovery();

  // Nút BOOT giữ 3 s -> bật WiFi cài đặt
  if (digitalRead(NET_BUTTON_PIN) == LOW) {
    if (!btnSince) btnSince = millis();
    else if (millis() - btnSince > 3000 && !portalOn) startPortal();
  } else btnSince = 0;

  if (WiFi.status() == WL_CONNECTED) {
    if (downSince) {
      downSince = 0; connectedAt = millis();
      if (trying.length() && findSaved(trying) < 0 && (!gDefSsid || trying != gDefSsid)) addNetwork(trying, WiFi.psk());
      MDNS.end();
      if (MDNS.begin(MDNS_NAME)) MDNS.addService("http", "tcp", 80);
      serverConfirmed = false; lastDiscover = 0;
      Serial.printf("Trang cài đặt: http://%s/ hoặc http://%s.local/\n", WiFi.localIP().toString().c_str(), MDNS_NAME);
    }
    if (portalOn && millis() - connectedAt > 60000 && WiFi.softAPgetStationNum() == 0) stopPortal();
    return;
  }
  if (!downSince) downSince = millis();
  if (!portalOn && millis() - downSince > NET_PORTAL_AFTER_MS) startPortal();
  // Đang cài đặt (có người nối AP) thì quét thưa hơn để không làm gián đoạn trang web.
  unsigned long gap = portalOn ? (WiFi.softAPgetStationNum() ? 60000UL : 30000UL) : 20000UL;
  if (millis() - lastAttempt > gap) tryConnect();
}

// Trả về true nếu dòng lệnh Serial thuộc về module này.
bool handleCommand(const String &line) {
  if (line == "wifi") {
    Serial.printf("WiFi: %s | SSID '%s' | IP %s | AP cài đặt: %s\n",
                  WiFi.status() == WL_CONNECTED ? "OK" : "chưa nối", WiFi.SSID().c_str(),
                  WiFi.localIP().toString().c_str(), portalOn ? "BẬT" : "tắt");
    for (int i = 0; i < savedCount; i++) Serial.printf("  %d. %s\n", i + 1, saved[i].ssid.c_str());
    Serial.printf("  mặc định: %s\nServer: %s (%s)\n", gDefSsid ? gDefSsid : "-", serverBase().c_str(),
                  serverConfirmed ? "đã gửi được" : "chưa gửi được");
    return true;
  }
  if (line.startsWith("wifi add ")) {
    String rest = line.substring(9); rest.trim();
    int sp = rest.lastIndexOf(' ');
    String ssid = sp > 0 ? rest.substring(0, sp) : rest, pass = sp > 0 ? rest.substring(sp + 1) : "";
    addNetwork(ssid, pass);
    Serial.printf("Đã lưu '%s'. Đang nối lại...\n", ssid.c_str());
    lastAttempt = 0; WiFi.disconnect(false, false); downSince = millis();
    return true;
  }
  if (line.startsWith("wifi del ")) { delNetwork(line.substring(9)); Serial.println("Đã xoá."); return true; }
  if (line == "wifi clear") { savedCount = 0; store(); Serial.println("Đã xoá mọi mạng đã lưu."); return true; }
  if (line == "wifi portal") { startPortal(); return true; }
  if (line == "server") { Serial.printf("Server: %s\n", serverBase().c_str()); return true; }
  if (line.startsWith("server ")) {
    String v = line.substring(7); v.trim();
    if (v == "auto") manualServer = "";
    else {
      if (v.endsWith("/api/telemetry")) v.remove(v.length() - 14);
      if (!v.startsWith("http")) v = "http://" + v;
      manualServer = v;
    }
    store(); serverConfirmed = false; lastDiscover = 0;
    Serial.printf("Server: %s\n", serverBase().c_str());
    return true;
  }
  return false;
}

}  // namespace net
