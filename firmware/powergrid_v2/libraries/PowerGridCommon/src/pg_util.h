// pg_util.h – watchdog (tương thích ESP32 Arduino core 2.x và 3.x), lý do reset, tiện ích in.
#pragma once
#include <Arduino.h>
#include <esp_task_wdt.h>
#include <esp_system.h>
#include <esp_idf_version.h>
#if __has_include(<esp_mac.h>)
  #include <esp_mac.h>
#endif

namespace pg {

// Bật task watchdog với thời gian timeout (giây) và đăng ký task đang gọi. Treo quá thời gian -> panic, reset.
inline void wdtBegin(uint32_t timeoutS) {
#if ESP_IDF_VERSION_MAJOR >= 5
  esp_task_wdt_config_t cfg = {};
  cfg.timeout_ms = timeoutS * 1000;
  cfg.idle_core_mask = 0;
  cfg.trigger_panic = true;
  if (esp_task_wdt_reconfigure(&cfg) != ESP_OK) esp_task_wdt_init(&cfg);
#else
  esp_task_wdt_init(timeoutS, true);   // IDF 4.4: đã khởi tạo thì chỉ cập nhật timeout/panic
#endif
  esp_task_wdt_add(NULL);
}
inline void wdtAddThisTask() { esp_task_wdt_add(NULL); }
inline void wdtFeed() { esp_task_wdt_reset(); }

inline const char *resetReasonText(uint8_t r) {
  switch ((esp_reset_reason_t)r) {
    case ESP_RST_POWERON:   return "bat nguon";
    case ESP_RST_EXT:       return "chan EN";
    case ESP_RST_SW:        return "phan mem (restart)";
    case ESP_RST_PANIC:     return "loi chuong trinh (panic)";
    case ESP_RST_INT_WDT:   return "watchdog ngat";
    case ESP_RST_TASK_WDT:  return "watchdog task (treo)";
    case ESP_RST_WDT:       return "watchdog khac";
    case ESP_RST_DEEPSLEEP: return "thuc day tu deep sleep";
    case ESP_RST_BROWNOUT:  return "SUT AP (brownout) - kiem tra nguon";
    case ESP_RST_SDIO:      return "SDIO";
    default:                return "khong ro";
  }
}

inline void printMac(const char *label, const uint8_t m[6]) {
  Serial.printf("%s%02X:%02X:%02X:%02X:%02X:%02X\n", label, m[0], m[1], m[2], m[3], m[4], m[5]);
}

// MAC WiFi STA đọc thẳng từ eFuse (không cần bật WiFi) – đây là MAC dùng cho ESP-NOW.
inline void printOwnMac() {
  uint8_t m[6];
  esp_read_mac(m, ESP_MAC_WIFI_STA);
  printMac("MAC (ESP-NOW): ", m);
}

inline bool macIsZero(const uint8_t m[6]) {
  for (int i = 0; i < 6; i++) if (m[i]) return false;
  return true;
}

// So sánh khoảng thời gian millis() an toàn khi tràn số (49 ngày)
inline bool due(uint32_t now, uint32_t at) { return (int32_t)(now - at) >= 0; }

}  // namespace pg
