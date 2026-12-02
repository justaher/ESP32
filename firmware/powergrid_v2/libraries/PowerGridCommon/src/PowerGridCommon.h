// PowerGridCommon – thư viện dùng chung cho 4 ESP32 của đồ án "Giám sát tủ điện".
// Sketch slave:  #include <PowerGridCommon.h>  rồi  #include <pg_pzem.h>
// Sketch master: #include <PowerGridCommon.h>
#pragma once
#if !__has_include("pg_secrets.h")
  #error "Chua co pg_secrets.h: sao chep libraries/PowerGridCommon/src/pg_secrets.example.h thanh pg_secrets.h va dien gia tri (xem README)"
#endif
#include "pg_config.h"
#include "pg_secrets.h"
#include "pg_protocol.h"
#include "pg_util.h"
#include "pg_espnow.h"
#include "pg_lora.h"
#include "pg_uplink.h"
