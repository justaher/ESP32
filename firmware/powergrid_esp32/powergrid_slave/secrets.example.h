// Sao chép thành secrets.h và điền giá trị thật. KHÔNG commit secrets.h.
#pragma once

#define PZEM_RX_PIN 16   // chân ESP32 nối tới TX của PZEM
#define PZEM_TX_PIN 17   // chân ESP32 nối tới RX của PZEM

// MAC của ESP32 MASTER (master in ra Serial khi khởi động)
#define MASTER_MAC {0x30, 0x76, 0xF5, 0xE6, 0xBF, 0x10}

// Khoá ESP-NOW: PHẢI đúng 16 ký tự và GIỐNG HỆT bên master
#define ESPNOW_PMK "CHANGE_ME_PMK_16"
#define ESPNOW_LMK "CHANGE_ME_LMK_16"
