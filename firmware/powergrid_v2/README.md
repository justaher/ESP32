# Firmware v2 – 4 ESP32 của hệ thống giám sát tủ điện

Bốn sketch độc lập dùng chung một thư viện cấu hình/giao thức (`libraries/PowerGridCommon`).
Phải nạp **cả 4 con** bằng bản này, vì giao thức vô tuyến v2 không nói chuyện được với firmware cũ `../powergrid_esp32`.

| Con | Thư mục | Tủ (cách đánh số của đồ án) | Bản vẽ | Đường truyền | Node | deviceId trên web |
|---|---|---|---|---|---|---|
| Master | `master/` | phòng kỹ thuật | `Ban_ve/He_thong` (HTH_PHONG_DIEU_KHIEN_MASTER) | WiFi + ESP-NOW + LoRa E32 | – | – |
| Slave tủ tổng | `slave_tu_tong/` | **Tủ 1**: tủ tổng MSB, Q0 tổng | `Ban_ve/Tu_tong` (MSB-DK-01, MSB-KN-01) | ESP-NOW (có thể đổi sang LoRa) | 1 | `main-cabinet` (`cabinet-main`) |
| Slave tủ đèn–quạt | `slave_den_quat/` | **Tủ 2**: Q1, 2 đèn + 2 quạt | `Ban_ve/Tu_1` (T1-DK-01/02, T1-KN-01) | ESP-NOW | 2 | `esp32-node-01` (`cabinet-1`) |
| Slave tủ RTU | `slave_rtu/` | **Tủ 3**: Q0, K1/K2, cửa gió Y1 | `Ban_ve/Tu_2` (T2-DK, T2-KN-01/02, T2-CH-02) | LoRa E32-433T20D | 3 | `cabinet-2-mcb-01` (`cabinet-2`) |
| Công cụ | `tools/e32_config/` | cài thông số module E32 (một lần cho mỗi module) | – | – | – | – |

```
slave tủ tổng  ──ESP-NOW 2,4 GHz──┐
slave đèn–quạt ──ESP-NOW 2,4 GHz──┤ MASTER ──WiFi/HTTP──> backend (Node) ──> Firestore ──> web
slave tủ RTU   ──LoRa 434 MHz─────┘   (lệnh web <── hỏi mỗi 1 s, chuyển xuống đúng slave)
```

---

## 1. Cấu hình (sửa trước khi nạp)

| File | Nội dung | Dùng cho |
|---|---|---|
| `libraries/PowerGridCommon/src/pg_config.h` | **Cấu hình chung, không bí mật**: kênh WiFi cố định, thông số E32, số node, deviceId, chu kỳ đo, hàng đợi, fail-safe, ngưỡng, server mặc định | cả 4 con |
| `libraries/PowerGridCommon/src/pg_secrets.h` | **Bí mật**: WiFi, mật khẩu trang cài đặt, khoá HMAC từng node, khoá thiết bị backend, lọc MAC (tuỳ chọn) | cả 4 con (mỗi slave chỉ dùng khoá của nó) |

- `pg_secrets.h` **đã được tạo sẵn** từ cấu hình master cũ: WiFi, 3 khoá thiết bị đã kiểm tra khớp `backend/.env`, và 3 khoá HMAC mới sinh ngẫu nhiên.
  File nằm trong `.gitignore`. Đừng commit, đừng gửi đi đâu. Máy khác chưa có file này thì chép `pg_secrets.example.h` thành `pg_secrets.h` rồi điền giá trị.
- Sửa `pg_config.h` hay `pg_secrets.h` thì **nạp lại mọi con dùng giá trị đó**. Ví dụ đổi khoá RTU thì nạp lại master và slave RTU.
- **Kênh WiFi:** vào trang quản trị router, đặt **cố định kênh 2,4 GHz** (độ rộng 20 MHz), rồi ghi số kênh đó vào `PG_WIFI_CHANNEL` (mặc định 6).
  Nếu không đặt được, slave vẫn tự dò kênh 1–13. Tuy vậy, mỗi lần router tự đổi kênh thì ESP-NOW gián đoạn vài giây.

## 2. Công cụ biên dịch

### Cách A – PlatformIO (khuyên dùng, đã biên dịch thử)
VS Code + extension PlatformIO IDE. Mở **từng thư mục sketch** (`master/`, `slave_tu_tong/`, …), vì mỗi thư mục là một project và đã có `platformio.ini`.
Thư viện PZEM004Tv30 và ArduinoJson 7 được tải tự động. Dòng lệnh:
```powershell
cd master
pio run -t upload
pio device monitor
```
Đã biên dịch thành công với `espressif32@6.11.0` (Arduino core 2.0.17):

| Sketch | Flash | RAM |
|---|---|---|
| master | 1,06 MB / 1,25 MB | 16 % |
| slave_tu_tong | 746 KB | 13,5 % |
| slave_den_quat | 774 KB | 13,5 % |
| slave_rtu | 764 KB | 13,5 % |
| e32_config | 272 KB | 6,6 % |

Biến thể tủ tổng chạy LoRa cũng biên dịch được. Không có cảnh báo nào từ code mới.

### Cách B – Arduino IDE 2
1. *File → Preferences → Sketchbook location* = thư mục `powergrid_v2` này. IDE sẽ tự thấy thư viện trong `libraries/`.
2. *Boards Manager*: **esp32 by Espressif, bản 2.0.17** (bản đã kiểm tra). Code có nhánh tương thích core 3.x nhưng chưa biên dịch thử trên core 3.x.
3. *Library Manager*: cài **PZEM004Tv30** (Jakub Mandula) và **ArduinoJson 7.x** (Benoit Blanchon, chỉ master cần).
   **Không cần** thư viện LoRa_E32: firmware tự đóng khung UART.
4. Board **ESP32 Dev Module**, Partition Scheme *Default 4MB*, Upload Speed 921600 (lỗi nạp thì hạ xuống 115200).

## 3. Thứ tự làm

0. **Cài từng module E32** bằng `tools/e32_config`, một lần cho mỗi module: module của master, module tủ RTU, và module tủ tổng nếu tủ tổng dùng LoRa.
   - Trên mạch, M0 = M1 = GND nên firmware không đổi được thông số E32. Rút E32 khỏi đế, cắm tạm vào một ESP32 trên breadboard theo sơ đồ ở đầu `e32_config.ino`, **gắn anten**, rồi nạp sketch này.
   - Serial phải báo `Ghi thong so: THANH CONG`, và đọc lại được `ADDH:ADDL = 0x0009 | CHAN = 0x18 (434 MHz)`, `UART 9600, 8N1`, `air 2,4k`, `trong suot`, `FEC BAT`.
1. **Master**: nạp, mở Serial 115200. Dòng `[net] WiFi da noi …, kenh X` phải xuất hiện, rồi tới `Tim thay server: http://…:4000`.
   - Nếu báo `CANH BAO: router dang o kenh …` thì sửa router hoặc sửa `PG_WIFI_CHANNEL`.
   - Nếu không vào được WiFi nào sau 45 s (hoặc khi giữ nút BOOT 3 s), master phát WiFi `PowerGrid-Setup-XXXX` (mật khẩu = `PG_SETUP_AP_PASS`). Vào đó rồi mở http://192.168.4.1.
2. **Slave tủ đèn–quạt**, rồi **slave tủ tổng** (cả hai ESP-NOW): nạp xong, LED GPIO2 nháy nhanh trong lúc dò master và sáng liên tục khi đã kết nối.
   - Serial slave báo `[uplink] Da ket noi MASTER (kenh X)`.
   - Serial master báo `[Tu den-quat] KET NOI qua ESP-NOW …`.
3. **Slave tủ RTU** (LoRa): chờ 4–6 s sẽ thấy `[Tu RTU] KET NOI qua LoRa …` trên master. Cửa gió tự chạy về ĐÓNG (SQ2) khi khởi động.
4. **Backend**: khởi động lại backend để nhận bản `registry.js` mới, trong đó `cabinet-main` đã được chấp nhận. Master tự khai báo 3 thiết bị (`Khai bao thiet bi …: HTTP 201/200/409`).
   - Mã 409 nghĩa là thiết bị đã có trên Firestore với cấu hình cũ. Master giữ nguyên cấu hình đó và vẫn gửi số liệu.

## 4. Kiểm tra

**Master** (Serial 115200, gõ `help`):
- `list`: liệt kê từng tủ, gồm các cột:
  - đường truyền (ESP-NOW/LoRa) và "thấy … s trước"
  - phiên bản firmware và RSSI (RSSI chỉ có với core 3.x)
  - trạng thái, số mẫu, số mẫu trùng
  - số gói sai HMAC, sai phiên, sai MAC
  - số lệnh thành công / thất bại
- `stat`: các thông số chung:
  - hàng đợi lên server, số mẫu đã gửi, số mẫu bị từ chối, số mẫu bỏ vì đầy
  - giờ đã có chưa (NTP, hoặc lấy từ header Date của server khi mạng LAN không ra Internet)
  - số ACK ESP-NOW, bộ đếm LoRa
  - heap còn trống
- `relay 2 1 on`: bật đèn E1 của tủ đèn–quạt **không qua web**, để thử đường xuống. `relay 3 2 on` bật quạt M5 của tủ RTU (cửa gió mở xong K2 mới đóng).
- Trang trạng thái và cài đặt: `http://<IP master>/` hoặc `http://powergrid-master.local/`.
- Cứ 60 s master tự in `stat` + `list` một lần.

**Slave** (Serial 115200): `stat` (thống kê liên kết, PZEM, relay), `mac`.
Slave đèn–quạt và RTU có thêm `relay <kênh> <on|off>` để thử ngay tại tủ.

| Thử | Kết quả đúng |
|---|---|
| Tắt master 30 s rồi bật lại | Slave báo mất liên kết, tự dò lại. Mẫu đo trong thời gian đó nằm trong bộ đệm 8 mẫu của slave, sau đó được gửi bù với **giờ đo đúng** |
| Rút điện router | Master vẫn ACK các slave. Mẫu xếp hàng tối đa 16 rồi bỏ mẫu cũ nhất. Có lại WiFi thì đẩy tiếp |
| Tủ RTU AUTO đang chạy, tắt master > 120 s | Node nhả KA1/KA2, K1/K2 nhả, cửa gió đóng (trừ khi M5 đang chạy MAN) |
| Gạt công tắc SW1 tủ đèn–quạt | Relay K1 theo công tắc. Web cập nhật trong khoảng 1 s (gói STATUS gửi ngay) |
| Gạt Q0 tủ tổng | `Q0 CAT` / `NHAY SU CO` lên web ngay (không đợi chu kỳ 5 s) |
| Ngắt E32 master | `list` báo tủ RTU "thấy … s trước" tăng dần. Web báo mất kết nối sau 60 s |

## 5. Chân nối (theo bản vẽ)

**Slave tủ tổng – MSB-KN-01**

| Chân ESP32 | Nối tới |
|---|---|
| GPIO25 (RX1) / GPIO26 (TX1) | PZEM0 TX / RX ("5V" của PZEM ← 3V3, địa chỉ 0xF8) |
| GPIO32 | iOF (tiếp điểm khô tới GND): LOW = Q0 đóng |
| GPIO33 | iSD: LOW = Q0 nhảy do sự cố |
| GPIO27 | SPD NC: LOW = SPD tốt |
| GPIO16 / GPIO17 | E32 TXD / RXD (chỉ khi `PG_TU_TONG_LINK = PG_LINK_LORA`) |

**Slave tủ đèn–quạt – T1-KN-01**

| Chân ESP32 | Nối tới |
|---|---|
| GPIO16 (RX2) / GPIO17 (TX2) | PZEM1 TX / RX |
| GPIO18 / 19 / 22 / 23 | relay A2 IN1–IN4, kích mức cao (jumper H). Kênh 1–4 = đèn E1, đèn E2, quạt M1, quạt M2 |
| GPIO13 / 14 / 26 / 27 | công tắc SW1–SW4 trên cửa (INPUT_PULLUP, đóng = BẬT) |

**Slave tủ RTU – T2-KN-01/02, mạch A0**

| Chân ESP32 | Nối tới |
|---|---|
| GPIO16 / GPIO17 | E32 TXD / RXD (M0 = M1 = GND, AUX bỏ trống) |
| GPIO25 / GPIO26 | PZEM0 (J4) |
| GPIO18 / GPIO19 | relay A2 IN1 / IN2 (J5) → KA1 / KA2 → K1 / K2 |
| GPIO34 / GPIO35 | opto A5 OUT1 / OUT2 (J6): K1 / K2 đang hút |
| GPIO21 / 22 / 23 | A4988 STEP / DIR / /EN (J3) |
| GPIO32 / GPIO33 | SQ1 (mở) / SQ2 (đóng) (J7) |

**Master – HTH_PHONG_DIEU_KHIEN_MASTER**

| Chân ESP32 | Nối tới |
|---|---|
| GPIO16 / GPIO17 | E32 TXD / RXD (M0 = M1 = GND) |
| GPIO0 | nút BOOT: giữ 3 s để bật trang cài đặt |
| AUX | tuỳ chọn: nối GPIO4 và đặt `PG_MASTER_LORA_AUX_PIN 4` |

## 6. Cơ chế giữ tín hiệu ổn định

**ESP-NOW**
- Master tắt chế độ ngủ của WiFi; cả master và slave phát ở công suất tối đa (19,5 dBm).
- Slave thử kênh theo thứ tự: kênh đang dùng → kênh đã lưu trong NVS → `PG_WIFI_CHANNEL` → kênh 1..13. Mỗi kênh chờ 50 ms.
- Gói gửi unicast nên có ACK tầng MAC và phần cứng tự phát lại. Nếu không có ACK MAC, slave phát lại ngay, không đợi hết timeout.

**LoRa E32**
- Mỗi khung có 2 byte đồng bộ và 1 byte độ dài, tổng ≤ 58 B nên vừa một gói vô tuyến. Bộ tách khung tự đồng bộ lại sau byte rác hoặc gói cụt. Bản cũ chỉ cần mất 1 byte là lệch khung mãi.
- Chờ ACK khoảng 1,7 s cộng thời gian ngẫu nhiên. Master chỉ phát khi trả lời, và mỗi vòng phát tối đa 1 lệnh.

**ACK và phát lại (cả hai đường)**
- Mẫu đo, trạng thái và lệnh đều có ACK.
- Lần phát lại mang seq mới nhưng giữ nguyên `sampleSeq`, nên master khử trùng lặp.
- Lỗi liên tiếp thì slave bắt tay hoặc dò kênh lại.
- Master khởi động lại thì trả `REHELLO`, và slave bắt tay lại trong vòng 1 s.

**Chống mất gói**
- Slave giữ 8 mẫu chờ ACK, kèm "tuổi mẫu" nên giờ đo vẫn đúng khi gửi bù.
- Master giữ 16 mẫu chờ đẩy lên server; khi đầy thì bỏ mẫu cũ nhất.
- Backend khử trùng lặp theo `sampleId = <phiên>_<số mẫu>`.

**Bảo mật**
- Mỗi node có khoá riêng; mọi gói mang HMAC-SHA256 cắt 8 byte.
- Phiên ngẫu nhiên mỗi lần khởi động và seq tăng dần nên gói ghi lại rồi phát lại (replay) bị bỏ, kể cả gói từ trước khi khởi động lại.
- Có thể lọc thêm theo MAC (`PG_MAC_*`).

**Fail-safe**
- Tủ RTU: mất master 120 s thì nhả KA1/KA2 và đóng cửa gió. Khi khởi động, relay nhả.
- Tủ đèn–quạt: mặc định **giữ nguyên** đèn/quạt khi mất liên lạc, để chiếu sáng không tự tắt (đổi bằng `PG_DEN_QUAT_OFF_ON_LOSS`). Công tắc tại tủ luôn có quyền cao nhất.
- Tủ tổng chỉ giám sát, không có lệnh cắt từ xa.

**Watchdog**
- Task watchdog: slave 10 s, master 30 s cho cả hai task. Treo thì ESP32 tự reset.
- Lý do reset (sụt áp, watchdog…) được gửi trong HELLO và in ra Serial của master.

**Master hai task**
- `loop()` chỉ lo vô tuyến, nên ACK không bao giờ bị chậm vì một request HTTP đang chờ.
- `netTask` lo WiFi, trang cài đặt và HTTP (keep-alive).

## 7. Dữ liệu lên server / Firebase – API không đổi

Master dùng đúng các API cũ của backend:
- `POST /api/devices/register`
- `POST /api/telemetry` (gửi `relays` 8 phần tử)
- `POST /api/devices/:id/relays`
- `GET /api/devices/:id/relay-commands`

**Không đổi** cấu trúc Firestore hay JSON, nên web hiện có và web đang làm lại dùng được nguyên. Ý nghĩa `relays[i]` (bit trạng thái) giữ như cũ:

| Thiết bị | relays[0] | [1] | [2] | [3] | [4] | [5] | Kênh lệnh web |
|---|---|---|---|---|---|---|---|
| `main-cabinet` | Q0 đóng | Q0 nhảy | SPD hỏng | – | – | – | không có (chỉ giám sát) |
| `esp32-node-01` | đèn E1 | đèn E2 | quạt M1 | quạt M2 | – | – | 0–3 |
| `cabinet-2-mcb-01` | KA1 (lệnh làm lạnh) | KA2 (lệnh quạt M5) | cửa gió MỞ | cửa gió LỖI | K1 đang hút | K2 đang hút | 0 = K1, 1 = K2 |

Thay đổi duy nhất ở backend: `backend/src/registry.js` nhận thêm `cabinetId: "cabinet-main"`. Trước đây tủ tổng bị trả 400 khi khai báo nên không bao giờ lên web. Có test kèm theo, `npm test` qua 17/17.

## 8. Khác với firmware cũ (cần cập nhật thuyết minh khi bảo vệ)

| Mục | Cũ (`powergrid_esp32`) | v2 |
|---|---|---|
| Tủ tổng | LoRa ID 3 | **ESP-NOW** node 1 (tuỳ chọn LoRa) |
| Số node | LoRa ID 1 = tủ tầng 2, ID 3 = tủ tổng | node 1 = tủ tổng, 2 = đèn–quạt, 3 = RTU (theo cách đánh số tủ 1/2/3) |
| Bảo mật ESP-NOW | mã hoá CCMP (PMK/LMK) + khai MAC hai phía | HMAC-SHA256 khoá riêng từng node + chống phát lại; **không phải khai MAC** (tự học, có thể lọc thêm) |
| Bảo mật LoRa | HMAC 4 byte, khoá chung, **chưa chống phát lại** | HMAC 8 byte, khoá riêng từng node, **có chống phát lại** (khắc phục hạn chế ghi ở thuyết minh câu 31) |
| Khung LoRa | cố định 42 B, đọc theo số byte | đồng bộ + độ dài, tự bắt lại khung |
| Chu kỳ tủ đèn–quạt | 10 s | 5 s (như hai tủ còn lại) |
| Đệm khi mất liên lạc | 1 mẫu tại slave | 8 mẫu tại slave + 16 mẫu tại master |
| Master | HTTP chặn vòng lặp vô tuyến | 2 task, HTTP keep-alive, lấy giờ từ server khi không có NTP |
| Watchdog | không có | task WDT ở cả 4 con |
| Thư viện | LoRa_E32 + PZEM004Tv30 + ArduinoJson | PZEM004Tv30 + ArduinoJson (không cần LoRa_E32) |

## 9. Xử lý sự cố nhanh

| Hiện tượng | Kiểm tra |
|---|---|
| Slave ESP-NOW nháy LED mãi | Master đã bật chưa. Khoá `PG_LINK_KEY_*` ở hai bên có giống nhau không (nạp lại cả hai sau khi sửa). `list` trên master có tăng "sai HMAC" không. Router có đổi kênh không |
| Master `sai HMAC` tăng | Slave được nạp với `pg_secrets.h` khác master |
| RTU không kết nối | Dùng `e32_config` đọc lại cả 2 module: CHAN 0x18, 9600, 2,4k, **trong suốt**. Kiểm tra anten, nguồn 3,3 V riêng cho E32, TXD/RXD bắt chéo. `stat` của master: bộ đếm "LoRa thu" có tăng không |
| `Khai bao … bi tu choi HTTP 400 … cabinetId` | Backend chưa khởi động lại sau khi sửa `registry.js` |
| `HTTP 401` | `PG_DEVKEY_*` không khớp `DEVICE_KEYS_JSON` / `EXTRA_DEVICE_KEYS_JSON` của backend |
| Hàng đợi đầy, `gio CHUA CO` | Master chưa có giờ: chưa ra Internet (NTP) và chưa gọi được server lần nào |
| `PZEM LOI` trong `list` | Dây TTL của PZEM, nguồn đo 220 V của PZEM (PZEM chỉ trả lời khi có áp ở đầu đo) |
| Reset do `SUT AP (brownout)` | Nguồn 5 V yếu, nhất là lúc E32 phát (đỉnh ≈ 120 mA): thêm tụ 470 µF, dùng nguồn 3,3 V riêng cho E32 |
