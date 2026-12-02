// Copy this file to secrets.h and replace the example values before flashing.
#pragma once

#define PZEM_RX_PIN 16
#define PZEM_TX_PIN 17

// Replace with the MASTER MAC address printed in its serial monitor.
#define MASTER_MAC {0x00, 0x00, 0x00, 0x00, 0x00, 0x00}

// Each key must be exactly 16 characters and match the MASTER configuration.
#define ESPNOW_PMK "CHANGE_ME_PMK_16"
#define ESPNOW_LMK "CHANGE_ME_LMK_16"