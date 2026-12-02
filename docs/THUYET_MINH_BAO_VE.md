# Thuyết minh thiết kế và chuẩn bị bảo vệ

**Đề tài:** Thiết kế hệ thống giám sát tủ điện tòa nhà (bệnh viện, khách sạn) qua ESP-NOW và LoRa
**Tên tiếng Anh:** Building cabinet monitoring system (hospital / hotel) via ESP-NOW and LoRa
**Sinh viên thực hiện (Students):** Nguyễn Đức Thắng – MSSV 22142046; Đinh Công Nghĩa – MSSV 22142031
**Giảng viên hướng dẫn (Instructor):** PGS.TS. Trần Quang Thọ (Assoc. Prof. Tran Quang Tho, Ph.D.)
**Bảng tính kèm theo:** thư mục `Tinh_toan/` (Excel tiếng Anh: thống kê tải đang giám sát từng tủ, tính toán dòng, CB, dây, nguồn DC, điện năng, LoRa).
**Kịch bản thuyết trình:** [KICH_BAN_THUYET_TRINH_BAN_VE.md](KICH_BAN_THUYET_TRINH_BAN_VE.md) (đọc bản vẽ ≈ 11 phút) · **Câu hỏi nhiệt và giám sát:** [CAU_HOI_NHIET_VA_GIAM_SAT.md](CAU_HOI_NHIET_VA_GIAM_SAT.md)
**Bản vẽ kèm theo:** `Ban_ve/He_thong` (SYS-01 sơ đồ hệ thống tòa nhà, SYS-02 tiêu chuẩn – vật liệu – tiêu chí), `Ban_ve/Tu_tong` (tủ tổng MSB: MSB-DK, MSB-KN, MSB-LA), `Ban_ve/Tu_1` (2 file), `Ban_ve/Tu_2` (6 file) – danh mục tờ trong `Ban_ve/README.md`. Tài liệu thiết bị: `Tai_lieu_thiet_bi/`.

Tài liệu này giải thích *vì sao* hệ thống được thiết kế như vậy, các con số lấy từ đâu, và chuẩn bị trả lời câu hỏi của hội đồng. Mọi thông số dưới đây khớp với code và bản vẽ hiện tại; chỗ nào chưa kiểm chứng trên phần cứng được ghi rõ.

---

## 1. Tổng quan

### 1.1 Bài toán: tòa nhà nhiều tầng
Bệnh viện, khách sạn cần điện liên tục (phòng mổ, thang máy, máy lạnh, chiếu sáng thoát hiểm). Mỗi tầng có **một tủ điện tầng**, tất cả lấy điện từ **tủ tổng MSB** ở tầng trệt / tầng hầm qua trục điện đứng. Kỹ thuật viên ngồi ở **phòng kỹ thuật** muốn biết ngay: tầng nào đang dùng bao nhiêu, tủ nào mất điện, cầu dao tổng có nhảy không – mà không phải đi từng tầng.

| Vị trí | Thiết bị giám sát | Truyền về | Thiết bị web |
| --- | --- | --- | --- |
| Tủ tầng 1 (gần phòng kỹ thuật) | 1 PZEM + CT trên MCB/RCBO tổng tủ, relay 4 kênh | ESP-NOW 2,4 GHz | `esp32-node-01` |
| Tủ tầng 2 (xa, nhiều tường bê tông) | **1 PZEM0 + CT0 sau Q0 = cả tủ**, opto A5 phản hồi K1/K2, relay KA1/KA2 | LoRa 434 MHz (ID 1) | `cabinet-2-mcb-01` |
| **Tủ tổng MSB** (cuối trục, tầng trệt / hầm) | RCCB 4P 40A 30 mA làm cầu dao tổng (cắt là cả tòa nhà mất điện), PZEM 100A đo tổng, tiếp điểm iOF / iSD, SPD | LoRa 434 MHz (ID 3) | `main-cabinet` |
| Phòng kỹ thuật | Master ESP32 + E32, router, server (laptop/PC) | WiFi → HTTP | – |

Nguyên tắc **một đồng hồ cho mỗi tủ**: tủ tầng đo tổng tủ của nó, tủ tổng đo tổng tòa nhà. Tổng tòa nhà **không** cộng thêm các tủ tầng (tủ tầng là đồng hồ con); hiệu "MSB − Σ tầng" là tải khác + tổn hao trên cáp. Theo góp ý của thầy, tủ 2 bỏ 2 PZEM theo nhánh, chỉ giữ 1 PZEM tổng; để vẫn biết từng contactor có chạy hay không, thêm module opto A5 đọc điện áp cuộn K1/K2 (rẻ hơn 1 PZEM và không cần CT).

### 1.2 Ba lớp của hệ thống
Hệ thống có 3 lớp:

| Lớp | Thành phần | Nhiệm vụ |
| --- | --- | --- |
| Thiết bị (tại tủ) | ESP32 + PZEM-004T + CT, module relay, contactor | Đo U, I, P, kWh, f, cosφ; đóng/cắt tải |
| Truyền thông | ESP-NOW 2,4 GHz (tủ 1), LoRa 434 MHz E32 (tủ 2), WiFi (máy chủ → server) | Đưa số đo về máy chủ, đưa lệnh xuống tủ |
| Ứng dụng | ESP32 Master → Node.js/Express → Cloud Firestore → Web React | Lưu trữ, tính điện năng, cảnh báo, điều khiển từ xa |

```text
Tầng 1: PZEM + relay 4 kênh ── ESP32 slave ──ESP-NOW (mã hoá)────┐
Tầng 2: PZEM0 (cả tủ) + A5 ── ESP32 node ──LoRa E32 (HMAC)───────┤   PHÒNG KỸ THUẬT
        K1/K2 + MAN|AUTO                                         ├─ ESP32 MASTER ──WiFi/HTTP── Backend ── Firestore
Tủ tổng MSB: PZEM 100A + iOF/iSD/SPD ─node ──LoRa E32 (HMAC)─────┘     (+ E32)                    │
        RCCB 40A = cả tòa nhà (chỉ giám sát, không cắt từ xa)                             Web (đăng nhập Firebase)
```

**Vì sao dùng hai công nghệ không dây?**
- Tủ 1 ở gần máy chủ: ESP-NOW nhanh (vài ms), không cần router, có mã hóa sẵn và không tốn thêm module.
- Tủ tầng 2 và tủ tổng ở xa, cách sàn bê tông, tường và vỏ tủ kim loại: sóng 2,4 GHz suy hao lớn. LoRa 433 MHz có bước sóng dài hơn và độ nhạy thu cao, nên đi xa hơn và xuyên vật cản tốt hơn. Đổi lại tốc độ thấp (2,4 kbps), nhưng số đo chỉ vài chục byte mỗi 5 giây nên đủ dùng.

**Đổi nơi làm việc không phải nạp lại code (WiFi "mang theo được"):** master nhớ tối đa 6 mạng WiFi trong NVS và tự vào mạng đã lưu có sóng mạnh nhất. Không vào được mạng nào sau 45 s (hoặc giữ nút BOOT 3 s) thì master phát WiFi cài đặt; trang cài đặt tại http://192.168.4.1 cho chọn WiFi và nhập mật khẩu. Server tự phát beacon UDP cổng 4210, master nghe beacon để biết IP laptop, nên không phải ghi IP vào code. Các node tầng và tủ tổng không dùng WiFi (ESP-NOW tự dò kênh, LoRa không phụ thuộc router), nên cũng không phải nạp lại.

---

## 2. Tủ 1 – ESP-NOW (bản vẽ `Ban_ve/Tu_1`: T1-DK-01, T1-DK-02, T1-KN-01)

- **Đo:** Q1 là **RCBO 2P C16 30 mA** (MCB + chống dòng rò trong một khối, theo TCVN 7447-4-41) và là đối tượng được giám sát. CT1 kẹp dây pha sau Q1, PZEM1 đo U, I, P, kWh, f, cosφ. ESP32 đọc PZEM qua UART2 (GPIO16/17, Modbus-RTU 9600 baud) mỗi 10 giây.
- **Điều khiển:**
  - Module relay 4 kênh 5 V (jumper H, kích mức cao) nhận lệnh từ GPIO18/19/22/23 và đóng/cắt đèn 1, đèn 2, quạt 1, quạt 2. Đèn báo H1…H4 trên cửa mắc song song với từng tải.
  - Bốn công tắc SW1–SW4 trên cửa tủ nối vào GPIO13/14/26/27 (INPUT_PULLUP). Khi gạt công tắc, relay đổi theo ngay, nên vẫn điều khiển tay được khi mất mạng.
  - Lệnh từ web cũng điều khiển được relay. Thao tác mới nhất (web hoặc công tắc) có hiệu lực.
- **Nguồn:**
  - HLK-5M05 (220 VAC → 5 VDC) nuôi ESP32 và module relay.
  - Nhánh tải tách riêng: Q2 C6 cho đèn, Q3 C10 cho quạt, Q4 C2 cho nguồn điều khiển.
- **Truyền:**
  - ESP-NOW dùng khóa PMK/LMK. Mỗi mẫu có `bootId` + `seq`; master xác nhận (ACK) từng mẫu, slave gửi lại sau mỗi 3 giây đến khi có ACK.
  - Master nối router WiFi nên làm việc trên kênh của router. Slave tự dò kênh 1–13 bằng gói HELLO.

---

## 3. Tủ 2 – Contactor + LoRa (bản vẽ `Ban_ve/Tu_2`)

Thiết kế theo **thiết bị thật đã có** (ảnh trong `Ban_ve/00_Ban_ve_goc/photo`). Tải thật: **2 bơm nước 12VDC** (bơm làm mát, bơm dàn lạnh – cấp qua nguồn DIN Mean Well HDR-60-12, 12VDC 4,5A) và **2 quạt hút gió ngoài 220VAC 38 W, 0,22 A**.

### 3.1 Mạch động lực (T2-DK-01)
Q0 RCBO 2P C16 30 mA (aptomat tổng tủ) → **CT0 (PZEM0, đo cả tủ)** → thanh cái →
- **Đo tổng tủ:** CT0 kẹp dây L0 ngay sau Q0, trước thanh lược; PZEM0 lấy áp qua cầu chì **F6 1A** từ Q0:2 và N từ thanh N. Một đồng hồ cho cả tủ (thầy góp ý), địa chỉ Modbus chung 0xF8 nên không phải đặt địa chỉ.
- **Nhánh làm lạnh:** Q2 C60N 2P C10 → K1 (CHINT NXC-16) → nguồn U3 HDR-60-12 (12VDC 4,5A) → cầu chì F4, F5 2A → bơm M1, M2; và sau K1 → cầu chì **F7 6A** → X1:11/12 → cáp W19 → nguồn tổ ong **U5 12V 30A** (có sẵn tại cụm lạnh) → mỗi sò TEC1, TEC2 đấu thẳng vào một cặp +V / –V của U5. Sò chỉ có điện khi K1 chạy (có nước và quạt tản) – khóa liên động bằng phần cứng.
- **Nhánh quạt:** Q1 iK60N 2P C10 → K2 (CHINT NXC-12) → quạt hút M5 1 pha 220V (≈ 60 W, chưa đọc nhãn). Hai quạt tản M3, M4 (220V 38W, trên tản sò) lấy điện sau K1 cùng U3.
- **Nhánh điều khiển:** Q3 C60N 2P C10 → cầu chì RT18-32: F1 2A (mạch điều khiển 220VAC), F2 2A (nguồn 24VDC U2), F3 1A (nguồn node U1).

Giải thích lựa chọn:
- **RCBO 2P C16 30 mA** làm aptomat tổng tủ: vừa cắt quá dòng / ngắn mạch, vừa chống điện giật (bơm làm việc với nước, quạt vỏ kim loại). RCCB 4P cũ của tủ được chuyển ra tủ tổng làm cầu dao tổng tòa nhà. Chọn C16 vì cáp cấp từ tủ tổng là 1,5 mm² (Iz ≈ 16–18 A). PE của cáp vào đi thẳng thanh PE, không qua X0 (X0:3 bỏ trống).
- **Không dùng rơ le nhiệt:** quạt là loại *impedance protected* (ghi trên nhãn – tự giới hạn dòng khi kẹt rotor) với dòng chỉ 0,22 A; bơm 12VDC nằm sau bộ nguồn có bảo vệ quá dòng/ngắn mạch riêng, nên rơ le nhiệt phía 220VAC không bảo vệ được bơm. Tủ có sẵn không có rơ le nhiệt; MCB nhánh bảo vệ ngắn mạch dây dẫn, quá tải được phát hiện bằng **dòng PZEM** và cảnh báo trên web. *Hướng nâng cấp:* có thể thêm rơ le nhiệt dải nhỏ (ví dụ 0,16–0,25 A) cho nhánh quạt nếu muốn bảo vệ quá tải bằng phần cứng.
- **K1 đóng phía 220VAC của nguồn 12V** (không đóng phía DC): contactor xoay chiều cắt dòng DC kém, còn đóng phía AC thì PZEM0 đo được toàn bộ năng lượng của nhóm bơm (kể cả tổn hao nguồn). K1 dùng NXC-16 vì nguồn xung có dòng nạp tụ lúc đóng lớn.
- **CT0 đặt sau Q0, trước thanh cái.** PZEM0 đo mọi thứ tủ tiêu thụ (2 nhóm tải + mạch điều khiển + node). Tắt một nhánh thì công suất tủ giảm đúng bằng công suất nhánh đó, nên vẫn thấy được nhánh nào đang chạy.
- **Opto A5 (2 kênh 220VAC, PC817)** mắc song song cuộn K1, K2 → GPIO34/35: báo contactor đang **hút thật** (bit 4, 5 của relayMask), kể cả khi chạy MAN tại tủ. Đây là phần thay cho PZEM theo nhánh: biết từng tải chạy/dừng mà không cần thêm đồng hồ.

### 3.2 Mạch điều khiển 220VAC (T2-DK-02)
- **SA:** công tắc xoay 2 vị trí "MAN | AUTO" có sẵn trên cửa (nhãn cũ SECTION), dùng chung cho 2 tải: 13-14 đóng ở MAN, 23-24 đóng ở AUTO.
  - **MAN:** nhấn START (S2 bơm / S4 quạt) thì cuộn K có điện, tiếp điểm phụ K 13-14 tự giữ; nhấn STOP (S1 / S3) để dừng. Mạch khởi động từ cổ điển.
  - **AUTO:** tiếp điểm 9-5 của relay trung gian KA1/KA2 thay cho nút nhấn: KA đóng thì K chạy, KA mở thì K dừng.
- **Liên động phần cứng:** E-STOP S0 (NC) nằm nối tiếp đầu mạch, cắt mọi cuộn hút ở cả hai chế độ; công tắc SA bảo đảm không bao giờ cùng lúc AUTO và MAN.
- **Đèn:** H0 nguồn (trắng), H1 bơm chạy, H2 quạt chạy (xanh) – mắc song song cuộn K.

### 3.3 Relay trung gian 24VDC (T2-DK-03)
- Module relay 5V của ESP32 (A2) **không đóng thẳng cuộn contactor 220VAC** mà cấp +24VDC cho cuộn relay **Omron MY4N 24VDC** KA1/KA2 (thiết bị có sẵn, đế 14 chân PYF14A). Tiếp điểm 9-5 của KA đưa vào mạch điều khiển 220VAC.
- Lợi ích: tách hẳn mạch điện tử 5V khỏi mạch 220VAC bằng hai cấp relay; tiếp điểm MY4N phù hợp đóng cuộn hút contactor; tận dụng thiết bị sẵn có. Chỉ lắp KA1, KA2 (KA3, KA4 không có chức năng nên không lắp); phản hồi contactor đã có qua opto A5.

**Ý quan trọng khi bảo vệ:** ESP32 chỉ có quyền *cho phép chạy* ở chế độ AUTO. Bảo vệ (RCCB, MCB, cầu chì, dừng khẩn) và chế độ MAN là mạch cứng, độc lập với vi điều khiển. Nếu ESP32 treo hoặc mất nguồn, relay nhả và tải dừng; mất LoRa quá 120 s node tự nhả relay.

### 3.4 Vì sao bỏ PLC và biến tần?
- **Tải đơn giản:** bơm 12VDC và quạt nhỏ chạy tốc độ cố định, chỉ cần chạy/dừng. Không cần điều chỉnh tốc độ nên không cần biến tần; logic chỉ là chạy/dừng có tự giữ nên không cần PLC.
- **Thay thế tương đương:** contactor + relay trung gian thay biến tần và ngõ ra PLC; ESP32 thay PLC ở phần giám sát và lệnh từ xa; PZEM thay module analog FX2N-8AD; web thay HMI.
- **Chi phí và bảo trì:** rẻ hơn nhiều, linh kiện phổ biến, sửa chữa dễ.
- **Đánh đổi (nên tự nói ra trước):** không còn khởi động mềm, không chỉnh được lưu lượng bơm hoặc gió. Nếu cần tiết kiệm năng lượng theo tải, có thể lắp lại biến tần ở vị trí contactor.

### 3.5 Node ESP32 tủ 2 (T2-KN-01)
- **Một PZEM0 trên UART1** (GPIO25/26), địa chỉ chung 0xF8 (chỉ 1 thiết bị trên bus nên không phải đặt địa chỉ).
- **Opto A5:** OUT1 → GPIO34 (K1 hút), OUT2 → GPIO35 (K2 hút). GPIO34/35 chỉ là ngõ vào, không có điện trở kéo lên trong, module có sẵn điện trở kéo lên 3,3 V.
- **LoRa E32-433T20D** nối UART2 (GPIO16/17). M0 = M1 = GND để chạy chế độ truyền trong suốt. E32 có nguồn 3,3 V riêng qua AMS1117, vì khi phát module kéo khoảng 120 mA.
- **Relay 2 kênh:** GPIO18 → IN1 → KA1 (bơm), GPIO19 → IN2 → KA2 (quạt).
- **Trên web:** cả tủ là **một thiết bị** `cabinet-2-mcb-01` ("Tủ tầng 2 – tổng"): số đo PZEM0, trạng thái KA1/KA2 (lệnh), K1/K2 (phản hồi thật từ A5), cửa gió MỞ/ĐÓNG/LỖI.

- **Cửa gió Y1 trong firmware node:** một task FreeRTOS riêng phát xung STEP cho A4988 (GPIO21/22/23) nên vẫn bước đều khi vòng chính đang chờ ACK LoRa; khi khởi động cửa tự về ĐÓNG (SQ2). Web bật quạt → node mở cửa tới SQ1 rồi mới đóng KA2; tắt quạt → nhả KA2, 5 s sau đóng cửa. Ở MAN, opto A5 thấy cuộn K2 có điện (S4 được nhấn) mà KA2 không có lệnh thì node mở cửa ngay. Không chạm công tắc sau 1,5 lần hành trình hoặc 2 công tắc cùng đóng → báo LỖI, không cho quạt chạy AUTO. Trạng thái cửa gửi về web trong relayMask (bit1 = mở, bit2 = lỗi), web hiện "Cửa gió: MỞ / ĐÓNG / LỖI".
- **Ngưỡng cảnh báo (master_config.h, = 1,25 × tải dự kiến trong bảng tính):** tủ tầng 2 **4,5 A / 650 W** (dự kiến 514 W / 3,54 A, đã tính 2 sò qua U5), tủ tầng 1 0,95 A / 180 W, tủ tổng 5,4 A / 830 W. Đều nhỏ hơn nhiều so với aptomat nên web báo trước khi aptomat cắt. Thiết bị đã đăng ký trên Firestore giữ cấu hình cũ: chạy `scripts/rename-device.js` để đổi tên/loại và sửa ngưỡng trên web; thiết bị `cabinet-2-mcb-02` cũ không còn dùng.

### 3.6 Các bản vẽ tủ 2 khác
- T2-CH (theo RTU.dwg gốc): ống gió RTU – gió tươi → cửa gió Y1 (NEMA17 + curoa, A4988 do node điều khiển, SQ1/SQ2) → lọc thô → lọc túi → dàn lạnh → quạt hút M5 (1 pha 220V, K2) → phòng; 2 sò Peltier TEC1-12715 gắn trên ống, mặt lạnh gắn khối nước, mặt nóng gắn tản nhôm có quạt 220V 38W (M3, M4). 1 bể nước lạnh chung: bơm M1 đưa nước qua khối lạnh của sò (làm lạnh bể), bơm M2 đưa nước lạnh qua dàn lạnh. K1 đóng U3 cấp 2 bơm và cấp luôn 2 quạt tản M3, M4. Sò TEC có nguồn 12V riêng tại cụm làm lạnh, không nối vào tủ 2. Nguồn trong tủ là nguồn DIN nhỏ: U2 HDR-30-24 (≈ 63 %), U3 HDR-60-12 (≈ 44 %).
- Toa_nha_PVI (B-01…B-05): mặt bằng mô hình tòa nhà, điều khiển tòa nhà (PLC, biến tần EAF/PAF, báo cháy) và mạch giám sát ACB – giữ nguyên nội dung bản gốc.
- T2-LA: bố trí vỏ tủ và tấm lắp (vẽ lại từ bản PLC CONTROL PANEL); **T2-LA-02/03 bố trí đi dây trong máng có màu và bảng danh sách dây**; bảng vật tư (T2-LA-04).
- Toàn bộ bản vẽ V3 có màu: dây theo IEC 60445 / IEC 60204-1 (L nâu, N xanh nhạt, PE xanh lá–vàng, điều khiển AC đỏ, DC xanh đậm), thiết bị tô theo chức năng; mỗi tờ có chú giải màu.
- Mô hình 3D tủ 2 hoạt động + mô hình tòa nhà (tủ tổng, 2 tầng, phòng kỹ thuật): `Mo_hinh_3D/` – dùng để trình chiếu nguyên lý khi bảo vệ.
- T2-CH: sơ đồ một sợi, sơ đồ đi dây buồng làm lạnh, kiến trúc hệ thống (vẽ lại từ RTU).
- T2-WR: sơ đồ đấu nối – mỗi đầu cốt ghi số dây và nơi nối tới (vẽ lại từ SƠ ĐỒ).
- T2-FP: mặt cửa tủ, tọa độ khoan lỗ, nhãn (vẽ lại từ mặt tủ điện).

### 3.7 Tủ tổng MSB (bản vẽ `Ban_ve/Tu_tong`: MSB-DK-01, MSB-KN-01, MSB-LA-01/02; bảng tính sheet `MSB_Main`)
- **Động lực:** cáp vào Cu/PVC 2×16 + PE16 (Iz 59 A) → **RCCB Q0 Schneider iID 4P 40A 30 mA** (dùng cực L1 + N; giống cầu dao tổng ở nhà: đóng = cả tòa nhà có điện, cắt = cả tòa nhà mất điện) → CT0 → thanh cái → lộ ra: QF1 C20 tầng 1 (2×4 + PE4), QF2 C25 tầng 2 (2×6 + PE6), QF3 C20 dự phòng, QF4 C20 bảo vệ SPD (dây 10 mm²). RCCB không cắt quá dòng, nên ngay trước Q0 có **MCCB QF0 3P 40 A** (L qua cực 1, N không qua QF0) bảo vệ ngắn mạch cho Q0 và các lộ ra. SPD FA1 iPRD40r Type 2 1P+N có tiếp điểm báo hỏng.
- **Kiểm tra chọn thiết bị (sheet MSB_Main):** Ib ≤ In ≤ Iz cho từng lộ; sụt áp MSB → tủ tầng ≤ 3 %; aptomat phía trước (C32) ≤ In Q0 (40 A) và > In lộ lớn nhất (C25), chọn lọc đầy đủ cần bảng phối hợp của hãng; Inc của iID 10 kA (có aptomat phía trước) ≥ Ik giả định 6 kA. Chống rò: Q0 30 mA và RCBO 30 mA ở tầng không chọn lọc với nhau – chấp nhận cho mô hình (công trình thật dùng 100–300 mA loại S ở tủ tổng) (cần lấy Ik thật từ điện lực / máy biến áp khi thi công).
- **Giám sát:** PZEM-004T 100A lấy áp **trước** Q0 (cầu chì F1) nên khi Q0 cắt vẫn biết lưới còn điện; CT **sau** Q0 nên đo đúng tổng tòa nhà. Tiếp điểm phụ iOF (GPIO32) = Q0 đóng, iSD (GPIO33) = Q0 nhảy do rò, tiếp điểm SPD (GPIO27, NC). Node lấy nguồn **trước** Q0 qua F2 → khi Q0 nhảy node vẫn gửi ngay về phòng kỹ thuật.
- **Không cho cắt tòa nhà từ web:** node MSB không có relay, server không nhận lệnh cho `main-cabinet`. Đóng/cắt điện cả tòa nhà là thao tác tại chỗ có người chịu trách nhiệm (bệnh viện có phòng mổ, thang máy). Web chỉ hiển thị và cảnh báo.
- **Tải toàn tòa nhà (mô hình):** tầng 1 ≈ 140 W + tầng 2 ≈ 514 W + node MSB 3 W ≈ **657 W / 4,32 A** → ngưỡng `main-cabinet` 5,4 A / 830 W.

---

## 4. Máy chủ và server (kiến trúc: T2-CH-05, SYS-01)

- **ESP32 Master:**
  - Nhận ESP-NOW và LoRa, gắn thời gian NTP (UTC), xếp hàng đợi tối đa 16 mẫu và đẩy lên backend bằng HTTP với khóa riêng của từng thiết bị.
  - Mất mạng thì giữ mẫu và thử lại sau 5 giây; hàng đợi đầy thì bỏ mẫu cũ nhất.
- **Nguồn master:** adapter 5 V 2 A + AMS1117 riêng cho E32, tụ 470 µF chống sụt áp khi phát.
- **Backend (Node.js/Express):**
  - Kiểm tra dữ liệu bằng schema (zod).
  - Xác thực thiết bị: so sánh khóa bằng SHA-256 + `timingSafeEqual` để chống dò khóa theo thời gian.
  - Người dùng đăng nhập bằng Firebase Authentication. Giới hạn 300 request/phút cho mỗi IP.
- **Firestore:** ghi bằng transaction. Mẫu trùng (cùng `sampleId`) bị bỏ, nên gửi lại nhiều lần không làm cộng điện năng hai lần.

### 4.1 Tính điện năng
PZEM có bộ đếm kWh tích lũy. Điện năng của một khoảng đo là ΔE = E(n) − E(n−1), có xử lý ba trường hợp đặc biệt:
- **Khoảng đo vắt qua nửa đêm (giờ Việt Nam UTC+7):** ΔE được chia cho hai ngày theo tỷ lệ thời gian.
- **Khoảng trống trên 15 phút:** không cộng (không biết công suất trong khoảng mất dữ liệu), lấy mốc mới và ghi sự cố "gián đoạn".
- **ΔE < 0 (PZEM bị reset bộ đếm):** lấy mốc mới và ghi sự cố.

Ngoài ra có một bước lọc giá trị vô lý: nếu ΔE lớn hơn năng lượng mà tải có thể tiêu thụ ở 5 × Pđm trong khoảng thời gian đó, mẫu bị từ chối (`ENERGY_JUMP`).

### 4.2 Cảnh báo
- **Các loại cảnh báo:** điện áp ngoài ngưỡng (min/max), dòng vượt `maxCurrent`, công suất vượt định mức, nhiệt độ vượt ngưỡng (nếu có cảm biến); tủ tổng thêm Q0 cắt / nhảy và SPD hỏng.
- **Vòng đời một sự cố:** mở → tự ghi "đã hồi phục" khi thông số về bình thường → người vận hành nhập ghi chú xử lý mới được đóng.
- **Thiết bị offline:** khi quá 60 giây không có mẫu mới.

---

## 5. Luồng lệnh điều khiển và độ tin cậy

**Lệnh AUTO từ web đến tủ 2** đi qua 8 bước:
1. Người dùng bấm nút, web gửi `PATCH /api/devices/{id}/relays/0`.
2. Backend lưu lệnh vào `relayCommands`.
3. Master hỏi lệnh mỗi giây (`GET /relay-commands`).
4. Master gửi `MSG_RELAY_CMD` qua LoRa. Hai lần gửi tới cùng một thiết bị cách nhau tối thiểu 3 giây.
5. Node kiểm tra mã HMAC rồi bật hoặc tắt GPIO18/19.
6. Node gửi ngay `MSG_RELAY_STATE` về master.
7. Master `POST /relays` lên backend. Backend xóa lệnh nếu trạng thái đã khớp.
8. Web làm mới mỗi 2 giây khi đang chờ, thấy trạng thái khớp thì hiển thị BẬT/TẮT.

| Cơ chế | Giá trị | Mục đích |
| --- | --- | --- |
| ACK cho từng mẫu đo (LoRa) | chờ 1,2 s, gửi tối đa 4 lần | Mẫu bị mất do nhiễu hoặc đụng độ vẫn được gửi lại |
| Khử trùng mẫu (`bootId` + `seq`) | ở master và backend | Gửi lại không làm sai điện năng |
| Lệnh giữ đến khi thiết bị xác nhận | tối đa 30 s | Gói LoRa mất vẫn được gửi lại; lệnh cũ không ghi đè thao tác tay |
| Web báo lỗi khi không có xác nhận | 35 s | Người dùng biết lệnh không thực hiện được (công tắc không ở AUTO, mất LoRa…) |
| Failsafe node tủ 2 | mất liên lạc master 120 s thì tắt relay AUTO | Không để tải chạy mà không ai giám sát được |
| Khởi động lại node | relay luôn TẮT | Mất điện xong có điện lại, tải không tự chạy bất ngờ |
| Master xử lý radio xen giữa các request HTTP | – | ACK kịp thời, node không phải gửi lại vô ích |
| Gói đo thiếu số liệu (NaN) | bỏ cả mẫu | Không gửi kWh = 0 giả, tránh server hiểu nhầm là reset |

**Lưu lượng LoRa (ước tính):**
- Một gói 42 byte ở 2,4 kbps mất khoảng 0,2–0,3 s trên không trung.
- Mỗi chu kỳ 5 s có 2 node LoRa (tầng 2 và tủ tổng), mỗi node 1 gói đo + 1 ACK (≈ 0,17 s mỗi gói), kênh bận khoảng 13 % (sheet `Comm_Load`).
- Mỗi node gửi kèm thời gian ngẫu nhiên (jitter), nên ít đụng độ. Số liệu này cần đo lại trên thiết bị thật.

---

## 6. Bảo mật

- **ESP-NOW:** mã hóa CCMP bằng khóa PMK/LMK 16 ký tự, chỉ nhận gói từ MAC đã khai báo.
- **LoRa:** E32 không mã hóa, ai phát đúng kênh cũng gửi được gói.
  - Mỗi gói có thêm 4 byte HMAC-SHA256, dùng khóa bí mật `LORA_KEY` chung giữa master và node. Gói sai mã bị bỏ, nên không thể giả lệnh bật/tắt hay giả số đo nếu không có khóa.
  - **Hạn chế:** chưa chống phát lại (replay). Kẻ ghi lại một gói lệnh hợp lệ có thể phát lại nó. Hậu quả bị giới hạn: lệnh chỉ có tác dụng ở chế độ AUTO, và mọi bảo vệ phần cứng vẫn hoạt động. Hướng khắc phục là thêm bộ đếm tăng dần vào phần được ký.
- **Thiết bị → server:** mỗi thiết bị có khóa 256 bit riêng.
- **Người dùng → server:** cần token Firebase hợp lệ; có thể giới hạn danh sách email (`ACCESS_MODE=allowlist`).
- **Hạn chế:** trong mạng LAN đang dùng HTTP. Khi đưa lên Internet phải dùng HTTPS (firmware đã hỗ trợ `ROOT_CA`).

---

## 7. Câu hỏi hội đồng có thể hỏi

**Thiết kế điện**

1. *Vì sao dùng contactor thay biến tần?* Xem mục 3.4. Bơm 12VDC và quạt nhỏ chạy tốc độ cố định, chỉ cần chạy/dừng. Contactor rẻ, bền, đúng chuẩn đóng cắt. Đánh đổi là không có khởi động mềm và không chỉnh được tốc độ.
2. *Nếu ESP32 bị treo khi đang ở AUTO thì sao?*
   - ESP32 treo mà chân GPIO giữ mức cao: tải tiếp tục chạy, nhưng vẫn có MCB, cầu chì, RCBO / RCCB và dừng khẩn; người vận hành chuyển SA về MAN là KA mất tác dụng.
   - ESP32 mất nguồn hoặc khởi động lại: relay nhả, tải dừng.
   - Firmware còn chạy nhưng mất LoRa quá 120 s: tự tắt relay.
   - Có thể bổ sung watchdog phần cứng.
3. *Làm sao biết bơm có chạy thật hay không?* Web hiển thị 3 thứ: lệnh KA (relay), **K1/K2 hút thật** (opto A5 đọc điện áp cuộn) và công suất cả tủ (PZEM0). Lệnh BẬT mà K1 không hút → SA không ở AUTO, dừng khẩn, hoặc relay hỏng. K1 hút mà công suất tủ không tăng ≈ 105 W → MCB Q2 đã nhảy hoặc tải hỏng.
4. *Sao không có rơ le nhiệt?* Xem mục 3.1: quạt loại impedance protected 0,22 A tự giới hạn dòng khi kẹt; bơm 12VDC nằm sau nguồn có bảo vệ riêng nên rơ le nhiệt phía AC không bảo vệ được bơm. Quá tải được phát hiện bằng dòng PZEM. Nếu cần bảo vệ cứng cho quạt, thêm rơ le nhiệt dải 0,16–0,25 A.
5. *Chọn MCB, contactor thế nào?* Dùng thiết bị có sẵn, kiểm tra lại: MCB nhánh C10 lớn hơn dòng làm việc (quạt 2 × 0,22 A; nhóm bơm vài ampe phía AC), đặc tính C chịu dòng nạp tụ của nguồn xung; contactor NXC-12/16 dư nhiều so với tải. Nên trình bày bảng dòng tải thực đo bằng PZEM. Vì sao có relay trung gian 24VDC? Xem mục 3.3.
6. *RCD (RCBO / RCCB) 30 mA để làm gì?* Bảo vệ người khi rò điện ra vỏ thiết bị (MCB không phát hiện được dòng rò nhỏ).
7. *Chế độ MAN có phụ thuộc mạng không?* Không. MAN là mạch khởi động từ cổ điển, chạy kể cả khi tắt hết phần điện tử.

**Đo lường**

8. *PZEM đo chính xác đến đâu?* PZEM-004T v3 đo 80–260 V, tới 100 A với CT; sai số khoảng 0,5% theo nhà sản xuất. Dòng rất nhỏ thì sai số tương đối lớn hơn. Nên đối chiếu với đồng hồ vạn năng hoặc ampe kìm khi nghiệm thu.
9. *Sao tủ 2 chỉ còn 1 PZEM?* Theo góp ý của thầy: giám sát tủ điện tòa nhà cần biết **tổng tủ** (điện năng, quá tải, mất điện). Đo từng nhánh tốn thêm PZEM + CT và chỗ lắp. Thông tin "nhánh nào chạy" lấy bằng opto A5 rẻ hơn, còn công suất nhánh suy ra từ bước nhảy công suất tổng khi K đóng/mở. Nếu sau này cần đo từng nhánh, vẫn gắn thêm PZEM chung bus (Modbus cho đến 247 địa chỉ).
9b. *Tổng tòa nhà có bằng tổng các tầng không?* Gần bằng. Đồng hồ MSB đo sau cầu dao tổng Q0 = mọi tải của tòa nhà + tổn hao cáp. Hiệu MSB − Σ tầng lớn bất thường → có tải không được giám sát hoặc rò điện / câu trộm điện. Server không cộng 2 lần vì tủ tầng là đồng hồ con.
9c. *Sao không cho tắt cầu dao tổng Q0 từ web?* Tòa nhà bệnh viện/khách sạn có phòng mổ, thang máy, chiếu sáng thoát hiểm. Cắt cả tòa nhà phải là thao tác tại chỗ có người chịu trách nhiệm, theo quy trình. Hệ thống chỉ giám sát (iOF, iSD, SPD) và báo ngay khi Q0 nhảy.
10. *Tính điện năng ngày thế nào? Mất mạng thì sao?* Xem mục 4.1. Khoảng mất dữ liệu trên 15 phút không được cộng, để không bịa số liệu.
11. *Vì sao không reset bộ đếm kWh của PZEM sau mỗi lần gửi?* Vì gói có thể bị mất. Gửi giá trị tích lũy rồi lấy hiệu thì mất một gói không mất điện năng; gói sau vẫn bù lại.

**Truyền thông**

12. *Vì sao tủ 1 dùng ESP-NOW, tủ 2 dùng LoRa?* Xem mục 1.
13. *Tầm xa LoRa bao nhiêu?* E32-433T20D phát 20 dBm. Nhà sản xuất công bố khoảng 3 km ở môi trường thoáng; trong nhà xưởng ngắn hơn nhiều. Cần đo RSSI và tỷ lệ mất gói thực tế tại vị trí lắp (xem mục 9).
    - *Hỏi thêm: tần số cụ thể là bao nhiêu?* Kênh 0x18, tức f = 410 + 24 = 434 MHz, nằm trong dải 433,05–434,79 MHz dành cho thiết bị cự ly ngắn. Ban đầu cấu hình kênh 6 (416 MHz, ngoài dải) nên đã đổi lại.
14. *Nhiều node LoRa cùng gửi có đụng độ không?* Có thể. Đã giảm bằng: mỗi gói có ACK và gửi lại, thời gian chờ ngẫu nhiên, giãn cách các tải, và chân AUX (tùy chọn) để nghe trước khi phát. Muốn mở rộng nhiều node thì nên chuyển sang hỏi vòng (master hỏi lần lượt từng node).
15. *ESP-NOW và WiFi trên master có xung đột kênh không?* ESP-NOW phải dùng cùng kênh với router. Slave tự dò kênh 1–13 cho tới khi master trả lời.
16. *LoRa có bảo mật không?* Xem mục 6.
17. *Mất kết nối Internet thì sao?* Tại tủ vẫn chạy bình thường (MAN và công tắc tủ 1). Master giữ tối đa 16 mẫu chờ gửi. Lệnh từ web không tới được tủ, và sau 120 s tủ 2 tắt relay AUTO.

**Phần mềm**

18. *Vì sao cần backend riêng mà không để ESP32 ghi thẳng Firestore?*
    - Không đặt khóa quản trị Firebase trong thiết bị.
    - Kiểm tra và tính toán dữ liệu (điện năng, cảnh báo) ở một chỗ.
    - Khóa riêng từng thiết bị, thu hồi được.
19. *Gửi lại mẫu có làm cộng điện năng hai lần không?* Không. Mỗi mẫu có `sampleId` = `bootId_seq`; backend dùng transaction và bỏ mẫu trùng.
20. *Bấm nút trên web nhưng gói lệnh bị mất?* Lệnh được giữ trên server; master gửi lại sau mỗi 3 giây cho tới khi node báo đã thực hiện, tối đa 30 giây. Hết hạn thì web báo lỗi.
21. *Đang ở MAN mà bấm AUTO trên web?* Relay vẫn đóng, nhưng tiếp điểm 23-24 của công tắc xoay đang hở nên cuộn K không có điện. Web hiển thị "Lệnh AUTO: BẬT" nhưng dòng điện cho biết tải không chạy theo lệnh này. Công tắc tại chỗ luôn ưu tiên; đây là chủ ý an toàn.
22. *Hệ thống mở rộng thêm tủ được không?* Được. Master còn slot `SLAVE5`/`SLAVE6` cho LoRa. Thiết bị tự đăng ký lên server; web không cần sửa code khi thêm thiết bị.

**Tiêu chuẩn** (chi tiết và nguồn: `Tieu_chuan/README.md`, bảng đối chiếu: `Tieu_chuan/BANG_DOI_CHIEU.md`, trên bản vẽ: tờ T1-DK-03, T2-DK-05)

23. *Thiết kế dựa theo tiêu chuẩn nào?* Bốn nhóm:
    - **an toàn và lắp đặt hạ áp:** bộ TCVN 7447 (IEC 60364), gồm các phần 4-41 chống điện giật, 5-52 đi dây, 5-54 nối đất, 6 kiểm tra;
    - **tủ và khí cụ:** TCVN 7994-1 (tủ hạ áp), TCVN 6434-1 (MCB), TCVN 6950-1 (RCCB), TCVN 6951-1 (RCBO), TCVN 6592-4-1 (contactor), TCVN 4255 (IP); thêm IEC 60204-1, ISO 13850 cho mạch điều khiển và dừng khẩn;
    - **bản vẽ:** TCVN 7285, TCVN 7284, TCVN 3821, TCVN 8-20; ký hiệu IEC 60617, IEC 61082, IEC 60750 / 81346-2;
    - **vô tuyến:** Thông tư 08/2021/TT-BTTTT, QCVN 73:2013 (433 MHz), QCVN 54:2020 (2,4 GHz).
24. *Bản vẽ trình bày theo tiêu chuẩn nào?* TCVN 7285 (ISO 5457): khổ A3, lề trái 20 mm để đóng tập, các lề khác 10 mm, khung nét 0,7 mm, 4 dấu định tâm. Chữ theo TCVN 7284 (ISO 3098), chỉ dùng cỡ 1,8 / 2,5 / 3,5 / 5 mm. Khung tên theo TCVN 3821 (ISO 7200): rộng 180 mm ở góc phải dưới, có loại tài liệu, người lập, người duyệt, lần sửa, ngày ban hành.
25. *Ký hiệu Q, K, H, S… theo quy ước nào?* Theo chữ cái của IEC 60750, quen dùng trong giáo trình ở Việt Nam. Tờ ghi chú chung có bảng đối chiếu sang IEC 81346-2, ví dụ đèn báo H tương ứng P, contactor K tương ứng Q.
26. *Màu dây theo đâu?* IEC 60445: dây pha nâu, trung tính xanh lam nhạt, PE xanh lục-vàng. Mạch điều khiển theo khuyến nghị IEC 60204-1: điều khiển xoay chiều màu đỏ, một chiều màu xanh dương đậm. *Thành thật:* tủ hiện có đang dùng dây đỏ/xanh; khi thi công cần thay hoặc đánh dấu bằng ống co màu.
27. *Vì sao dùng RCCB 30 mA?* TCVN 7447-4-41 yêu cầu bảo vệ bổ sung bằng RCD có dòng tác động ≤ 30 mA, vì RCD cắt được dòng rò nhỏ qua người mà MCB không phát hiện. Tủ 1 có **RCBO 2P C16 30 mA**, tủ 2 có **RCBO 2P C16 30 mA**; tủ tổng dùng RCCB 4P 40A 30 mA có sẵn làm cầu dao tổng. Nhược điểm đã biết: RCD 30 mA ở đầu nguồn không chọn lọc với RCD 30 mA ở tầng, một chỗ rò có thể làm mất điện cả tòa nhà – chấp nhận cho mô hình; công trình thật dùng RCD 100–300 mA loại S ở tủ tổng.
28. *PZEM có phải công tơ hợp chuẩn không?* Không. Công tơ dùng tính tiền phải theo TCVN 7589-21 (IEC 62053-21) và được kiểm định. PZEM chỉ dùng để giám sát, theo dõi xu hướng và cảnh báo. Số liệu của nó có thể phục vụ hệ thống quản lý năng lượng theo TCVN ISO 50001, nhưng không thay được công tơ.
29. *LoRa 433 MHz có được phép dùng không?* Thiết bị vô tuyến cự ly ngắn được miễn giấy phép theo Thông tư 08/2021/TT-BTTTT nếu đúng dải tần và công suất. Kênh đã đổi sang 434 MHz (trong dải 433,05–434,79 MHz). Mức công suất cho phép phải đối chiếu phụ lục thông tư; E32 phát tối đa 100 mW nên có thể phải giảm công suất phát.
30. *Kiểm tra gì trước khi đóng điện?* Theo TCVN 7447-6 (IEC 60364-6), làm 6 bước (in trên tờ ghi chú chung):
    1. quan sát;
    2. kiểm tra liên tục dây PE;
    3. đo điện trở cách điện ở 500 VDC, yêu cầu ≥ 1 MΩ;
    4. thử RCBO / RCCB (nút T và máy thử RCD);
    5. thử chức năng (dừng khẩn, MAN, AUTO);
    6. đối chiếu số đo PZEM với ampe kìm.
31. *An toàn thông tin theo chuẩn nào?* Đối chiếu với các nhóm biện pháp của TCVN ISO/IEC 27001: kiểm soát truy cập (Firebase, khóa thiết bị), mật mã (ESP-NOW mã hóa, LoRa HMAC), lệnh có thời hạn 30 s. Hạn chế: HTTP trong LAN và chưa chống phát lại gói LoRa; đã nêu hướng khắc phục.
32. *Vì sao dây trên bản vẽ có màu khác nhau?* Theo IEC 60445 (L nâu, N xanh nhạt, PE xanh lá–vàng) và IEC 60204-1 mục 13.2.4 (điều khiển AC đỏ, DC xanh đậm). Các màu còn lại (12V cam, 5V hồng, tín hiệu tím) là quy ước của đồ án, ghi trong chú giải từng tờ; thi công thật vẫn đánh số đầu cốt theo bảng danh sách dây T2-LA-02/03.
34. *Vì sao cửa gió dùng motor bước + curoa mà không dùng motor van gió 220V?* Thiết bị sẵn có; motor bước cho biết chính xác vị trí (150 bước = 90°) và ESP32 điều khiển trực tiếp qua A4988; tỉ số curoa 3:1 tăng mô-men lên ≈ 1,2 N·m. Hai công tắc hành trình SQ1/SQ2 xác nhận mở/đóng, nên node chỉ cho quạt hút M5 chạy khi cửa đã mở.
35. *Sò TEC có an toàn không? Sò lấy điện từ đâu?* Sò dùng nguồn tổ ong U5 12V 30A có sẵn tại cụm lạnh. Đầu vào 220V của U5 lấy **sau K1** qua cầu chì F7 6A (X1:11/12, cáp W19), nên sò chỉ có điện khi K1 chạy – tức là bơm M1/M2 và quạt tản M3/M4 cũng đang chạy. Mỗi sò đấu thẳng vào một cặp +V / –V của U5, dây 2,5 mm² ngắn; mỗi tản nóng có quạt riêng. Không dùng công tắc nhiệt / cầu chì riêng (thiết bị thực tế không có): quá dòng phía 220 V do F7 6A, phía 12 V do mạch bảo vệ có sẵn của U5; chạy thử trên bàn tản không quá nhiệt. U5 tải ≈ 23 A / 30 A (77 %). Nhờ vậy PZEM0 cũng đo luôn năng lượng của sò. Các nguồn DIN U3 (bơm) và U2 (24 V) vẫn nhỏ vì tải nhỏ (44 % và 63 %).
33. *Mô hình 3D mô phỏng đúng tới đâu?* Logic đóng cắt đúng sơ đồ T2-DK-02/03 (dừng khẩn, MAN tự giữ, AUTO qua KA1/KA2, fail-safe 120 s), một PZEM0 cho cả tủ, phản hồi A5, mô hình tòa nhà với cầu dao tổng Q0 (RCCB) cắt cả tòa nhà; số đo lấy từ bảng tính (công suất bơm còn là giả thiết). Không mô phỏng quá độ điện hay đặc tính cắt chính xác của MCB.
36. *Tòa nhà bệnh viện áp dụng thêm tiêu chuẩn nào?* QCVN 12:2014/BXD (hệ thống điện nhà ở và công trình công cộng), TCVN 9206:2012 (đặt thiết bị điện trong công trình công cộng), TCVN 9207:2012 (đặt đường dẫn điện), IEC 60364-7-710 (khu y tế), TCVN 4470:2012 (bệnh viện đa khoa), TCVN 9385:2012 (chống sét), IEC 61643-11 (SPD), IEC 61439 (tủ hạ áp), TCVN 6950-1 / 6951-1 (IEC 61008 / 61009 – RCCB, RCBO). Bảng đầy đủ trên tờ SYS-02.

---

## 8. Hạn chế và hướng phát triển

- Đã có phản hồi contactor hút thật (opto A5); **vị trí công tắc SA (MAN/AUTO) chưa đưa về** ESP32 – có thể dùng thêm 1 kênh opto đấu sau SA 23-24.
- Mô hình mới có 2 tầng; tòa nhà thật nhiều tầng hơn → nhiều node LoRa, nên chuyển sang master hỏi vòng từng node, hoặc thêm master/gateway thứ hai.
- LoRa chưa chống phát lại; nên thêm bộ đếm vào phần được ký HMAC.
- Máy chủ là điểm lỗi duy nhất. Có thể thêm bộ nhớ đệm trên thẻ nhớ và watchdog.
- Đang chạy HTTP trong LAN. Triển khai thật cần HTTPS và lưu khóa an toàn hơn (NVS mã hóa).
- Chưa có lịch hẹn giờ hoặc điều khiển tự động theo điều kiện (ví dụ bật quạt theo nhiệt độ). Có thể làm tiếp ở backend.
- **Tần số LoRa:** công thức của E32 là f = 410 MHz + CHAN × 1 MHz. Bản đầu dùng Channel 6 tức **416 MHz**, nằm ngoài dải thiết bị vô tuyến cự ly ngắn 433,05–434,79 MHz. Đã đổi sang **CHAN = 0x18 (434 MHz)** trên firmware và bản vẽ; mọi module E32 phải được cài lại kênh bằng phần mềm RF Setting.
  - Cần tra lại công suất phát cho phép theo quy định hiện hành của Bộ TT&TT (Thông tư 46/2016/TT-BTTTT đã sửa đổi, QCVN 73:2013/BTTTT) và giảm công suất phát nếu vượt mức.

---

## 9. Danh mục kiểm thử trên phần cứng (cần làm trước khi bảo vệ)

Phần mềm đã biên dịch và qua test tự động (backend 15/15). Các mục dưới đây **chưa được kiểm tra trên thiết bị thật**:

| # | Kiểm tra | Kết quả mong đợi |
| --- | --- | --- |
| 0 | Mang master tới mạng WiFi mới: giữ BOOT 3 s, vào trang cài đặt, chọn WiFi | Master vào mạng, tự tìm server qua UDP 4210, không nạp lại code |
| 1 | Cấp nguồn node tầng 2 (1 PZEM0) và node MSB | Serial node in số đo tổng tủ / tổng tòa nhà |
| 2 | Bật master, xem `list` trên Serial | Tầng 1 (ESP-NOW), tầng 2 và tủ tổng (LoRa) đều "thấy cách đây … s" |
| 3 | Web: số đo cả 3 thiết bị cập nhật | Tầng 1 sau 10 s, tầng 2 và tủ tổng sau 5 s; MSB ≈ tầng 1 + tầng 2 |
| 4 | Tủ 2 ở AUTO, bấm "Lệnh AUTO" bơm | Contactor K1 hút trong vài giây, web BẬT, dòng tăng |
| 5 | Tủ 2 ở MAN, bấm START/STOP | Tự giữ, dừng đúng, không phụ thuộc web |
| 6 | Nhấn E-STOP ở AUTO và MAN | Cả hai contactor nhả ngay |
| 7 | Tắt MCB nhánh Q1 khi quạt đang chạy | Quạt dừng, công suất tủ tầng 2 giảm ≈ 60 W; K2 vẫn báo hút (cuộn còn điện) → dấu hiệu Q1 cắt |
| 7b | Cắt Q0 tủ tổng bằng tay, rồi bấm nút T (thử rò) | Web `main-cabinet` báo "Q0 cắt" / "Q0 nhảy" ngay (không chờ 5 s), U lưới vẫn hiển thị; tủ tầng offline sau 60 s |
| 8 | Tắt master khi tủ 2 đang ở AUTO-BẬT | Sau 120 s node tắt relay, contactor nhả |
| 9 | Rút nguồn node rồi cấp lại | Relay khởi động ở TẮT |
| 10 | Ngắt WiFi 1–2 phút rồi nối lại | Mẫu trong hàng đợi được gửi bù, không trùng |
| 11 | Đo RSSI/tỷ lệ mất gói LoRa ở vị trí lắp thật | Ghi số liệu vào thuyết minh |
| 12 | So số đo PZEM với ampe kìm, đồng hồ | Sai lệch nằm trong vài % |

**Chuẩn bị demo:**
- Mở sẵn web và Serial Monitor của master.
- Thực hiện các bước 4 → 5 → 6 → 8 trước hội đồng; đây là các bước chứng minh rõ nhất ý "điều khiển từ xa nhưng an toàn tại chỗ".
