// pg_espnow.h – lớp ESP-NOW dùng chung cho master và slave.
//  - Callback chỉ chép gói vào hàng đợi FreeRTOS; xử lý trong loop() (không làm việc nặng trong task WiFi).
//  - Gửi unicast (có ACK tầng MAC + tự phát lại của phần cứng); kết quả ACK MAC báo qua lastTxFailed().
//  - Biên dịch được với ESP32 Arduino core 2.x (IDF 4.4) và 3.x (IDF 5.x, chữ ký callback khác).
#pragma once
#include <Arduino.h>
#include <WiFi.h>
#include <esp_now.h>
#include <esp_wifi.h>
#include <esp_idf_version.h>
#include "pg_protocol.h"

namespace pg {

// Biến dùng chung với callback (C++11: không dùng "static inline" thành viên lớp). Header chỉ được include
// từ đúng một file .ino nên biến static ở phạm vi namespace là đủ.
namespace espnow_detail {
static QueueHandle_t q = nullptr;
static volatile bool txPending = false, lastTxFailed = false;
static volatile uint32_t txOk = 0, txFail = 0, txErr = 0, rxDrop = 0;
}

struct EspNowRx {
  uint8_t mac[6];
  int8_t rssi;      // 0 nếu core cũ không cung cấp
  uint8_t len;
  uint8_t data[MAX_FRAME];
};

class EspNowLink {
 public:
  // Slave: tự bật WiFi STA (không nối router), đặt kênh. Master: gọi sau khi đã WiFi.mode(WIFI_STA).
  bool begin(bool slaveMode, uint8_t channel) {
    if (slaveMode) {
      WiFi.persistent(false);
      WiFi.mode(WIFI_STA);
      WiFi.disconnect(false, false);
    }
    esp_wifi_set_ps(WIFI_PS_NONE);                     // tắt tiết kiệm điện: không bỏ lỡ gói
    esp_wifi_set_max_tx_power(PG_WIFI_TX_POWER_QDBM);
    if (channel >= 1 && channel <= 13) setChannel(channel);
    if (!espnow_detail::q) espnow_detail::q = xQueueCreate(24, sizeof(EspNowRx));
    if (esp_now_init() != ESP_OK) return false;
    esp_now_register_recv_cb((esp_now_recv_cb_t)onRecv);
    esp_now_register_send_cb((esp_now_send_cb_t)onSent);
    static const uint8_t bc[6] = {0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF};
    ensurePeer(bc);
    return true;
  }

  // Thêm peer (không mã hoá ở tầng MAC – xác thực bằng HMAC ở pg_protocol.h). channel 0 = theo kênh hiện tại.
  bool ensurePeer(const uint8_t mac[6]) {
    if (esp_now_is_peer_exist(mac)) return true;
    esp_now_peer_info_t p = {};
    memcpy(p.peer_addr, mac, 6);
    p.channel = 0;
    p.ifidx = WIFI_IF_STA;
    p.encrypt = false;
    return esp_now_add_peer(&p) == ESP_OK;
  }

  bool send(const uint8_t mac[6], const uint8_t *buf, size_t len) {
    if (!ensurePeer(mac)) return false;
    espnow_detail::txPending = true;
    espnow_detail::lastTxFailed = false;
    esp_err_t e = esp_now_send(mac, buf, len);
    if (e != ESP_OK) { espnow_detail::txPending = false; espnow_detail::lastTxFailed = true; espnow_detail::txErr++; return false; }
    return true;
  }
  bool broadcast(const uint8_t *buf, size_t len) {
    static const uint8_t bc[6] = {0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF};
    return send(bc, buf, len);
  }
  bool receive(EspNowRx &out) { return espnow_detail::q && xQueueReceive(espnow_detail::q, &out, 0) == pdTRUE; }

  void setChannel(uint8_t ch) {
    esp_wifi_set_promiscuous(true);                    // cách chắc chắn nhất để đổi kênh khi STA chưa nối
    esp_wifi_set_channel(ch, WIFI_SECOND_CHAN_NONE);
    esp_wifi_set_promiscuous(false);
  }
  static uint8_t channel() {
    uint8_t ch = 0; wifi_second_chan_t sc;
    esp_wifi_get_channel(&ch, &sc);
    return ch;
  }

  // Kết quả ACK tầng MAC của lần gửi unicast gần nhất (broadcast luôn "thành công").
  bool txDone() const { return !espnow_detail::txPending; }
  bool lastTxFailed() const { return espnow_detail::lastTxFailed; }
  uint32_t txOk() const { return espnow_detail::txOk; }
  uint32_t txFail() const { return espnow_detail::txFail + espnow_detail::txErr; }
  uint32_t rxDropped() const { return espnow_detail::rxDrop; }

 private:
  static void onRecv(const void *info, const uint8_t *data, int len) {
    if (len <= 0 || len > (int)MAX_FRAME || !espnow_detail::q) return;
    EspNowRx r;
#if ESP_IDF_VERSION_MAJOR >= 5
    const esp_now_recv_info_t *ri = (const esp_now_recv_info_t *)info;
    memcpy(r.mac, ri->src_addr, 6);
    r.rssi = ri->rx_ctrl ? (int8_t)ri->rx_ctrl->rssi : 0;
#else
    memcpy(r.mac, (const uint8_t *)info, 6);
    r.rssi = 0;
#endif
    r.len = (uint8_t)len;
    memcpy(r.data, data, len);
    if (xQueueSend(espnow_detail::q, &r, 0) != pdTRUE) espnow_detail::rxDrop++;
  }
  static void onSent(const void *, esp_now_send_status_t st) {
    if (st == ESP_NOW_SEND_SUCCESS) espnow_detail::txOk++; else { espnow_detail::txFail++; espnow_detail::lastTxFailed = true; }
    espnow_detail::txPending = false;
  }
};

}  // namespace pg
