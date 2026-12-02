# Kiểm tra trước khi cấp điện và chạy thử

Áp dụng cho tủ tổng MSB, tủ tầng 1, tủ tầng 2 và master. Ngày rà soát: 18/11/2026.

> Tài liệu này được viết sau khi đối chiếu **bản vẽ ↔ firmware ↔ bảng vật tư**. Việc rà soát làm trên giấy và trên code, chưa đo trên tủ thật. Vì vậy các bước đo ở mục 4–6 là **bắt buộc**, không được bỏ qua.

---

## 1. Những gì đã đối chiếu và khớp

| Hạng mục | Kết quả |
|---|---|
| Chân GPIO tủ 1 (`powergrid_slave`) ↔ T1-KN-01 / T1-DK-02 | Khớp. Công tắc SW1–4 → GPIO13/14/26/27; relay → GPIO18/19/22/23; PZEM ở RX2/TX2 = GPIO16/17 |
| Chân GPIO tủ 2 (`powergrid_lora_node`) ↔ T2-KN-01 | Khớp. E32 ở GPIO16/17; PZEM ở GPIO25/26; KA1/KA2 ở GPIO18/19; A5 ở GPIO34/35; A4988 STEP/DIR/EN ở GPIO21/22/23; SQ1/SQ2 ở GPIO32/33 |
| Chân GPIO tủ tổng (`powergrid_main_node`) ↔ MSB-KN-01 | Khớp. E32 ở GPIO16/17; PZEM ở GPIO25/26; iOF/iSD/SPD ở GPIO32/33/27 (INPUT_PULLUP) |
| Không dùng chân strapping nguy hiểm (GPIO0, 2, 12, 15) | Đạt. GPIO34/35 chỉ là chân vào và được dùng đúng cho opto |
| Mức kích relay | Firmware `RELAY_ON = HIGH` ↔ bản vẽ ghi module relay đặt **jumper H**. Khớp. Relay ở trạng thái TẮT khi khởi động |
| LoRa | ID 1 (tủ 2) và ID 3 (MSB) khớp `master_config.h`; địa chỉ 9, kênh 0x18 (434 MHz), 9600 baud giống nhau ở cả 3 board; khóa HMAC giống nhau (đã so bằng script, không in khóa ra) |
| Mạch điều khiển tủ 2 (T2-DK-02) | Có E-stop S0 NC ở đầu nguồn; MAN tự giữ qua K 13-14; AUTO chỉ qua KA 9-5, không tự giữ, nên KA nhả thì K nhả; khi mất LoRa 120 s firmware tự nhả KA |
| Cửa gió Y1 | Khi khởi động firmware tắt driver (EN = HIGH) rồi tự về vị trí ĐÓNG (SQ2). Quá 1 800 vi bước mà chưa chạm công tắc thì báo LỖI và dừng |
| Bảo vệ | Tủ 1 RCBO C16 30 mA, tủ 2 RCBO C16 30 mA; tủ tổng: cầu dao tổng Q0 = RCCB 4P 40 A 30 mA (có sẵn) + iOF/iSD + SPD Type 2; quá dòng: MCCB QF0 3P 40 A trước Q0 > RCBO tầng (T2 C16) > MCB nhánh. Tủ 2: nguồn sò U5 lấy sau K1 qua F7 6A, sò đấu thẳng vào U5 |

## 2. Lỗi / thiếu sót đã tìm thấy và **đã sửa trên bản vẽ**

| # | Tờ | Vấn đề | Đã sửa |
|---|---|---|---|
| 1 | T2-KN-01 | A4988 **thiếu nối RESET ↔ SLEEP**. Trên module Pololu/clone chân RESET để hở thì driver **không chạy** | Thêm ghi chú bắt buộc nối RESET–SLEEP |
| 2 | T2-KN-01 | Thiếu nối **MS1, MS2, MS3**, trong khi firmware tính theo vi bước 1/8 (1 200 bước = 90°). Để hở thì chạy full-step, cửa quay gấp 8 lần → đập vào cữ | Ghi rõ MS1 = MS2 = VDD, MS3 = GND |
| 3 | T2-KN-01 | Thiếu **tụ 100 µF / 50 V ở VMOT**. Không có tụ, xung áp khi cắm nguồn 24 V có thể làm cháy A4988 | Thêm C2 100 µF / 50 V sát driver; thêm vào bảng vật tư |
| 4 | T2-KN-01, MSB-KN-01 | Thiếu tụ cho E32 (chỉ thuyết minh master có nhắc). Khi E32 phát, dòng tăng vọt làm sụt 3,3 V → ESP32/E32 reset | Thêm C1 470 µF / 16 V ở VCC–GND của E32 |
| 5 | T1-DK-01 | Dây lấy áp PZEM1 **không có cầu chì** (tủ 2 và MSB đều có) | Thêm F1 1A; thêm vào bảng vật tư |
| 6 | Bảng vật tư | Thiếu diode dập cuộn KA1/KA2 nếu relay là MY4N **không có diode** | Thêm 1N4007 (catot về chân 14 +24V, anot chân 13). Nếu nhãn ghi **MY4N-D2** thì đã có diode, không cần lắp |

DWG đã xuất lại, file Excel vật tư đã cập nhật.

## 3. Rủi ro cần biết trước khi chạy (không phải lỗi bản vẽ)

| Mức | Tủ | Rủi ro | Cách xử lý |
|---|---|---|---|
| **NGUY HIỂM** | MSB | **Cắt Q0 thì tủ tổng vẫn còn điện.** X0, F1, F2, U1 và PZEM lấy điện **trước** Q0 (để node vẫn báo được khi Q0 nhảy) | Dán nhãn cảnh báo "ĐẦU CỰC VẪN CÓ ĐIỆN KHI Q0 CẮT". Muốn làm việc trong MSB thì phải cắt nguồn phía trên (aptomat ổ cắm / tủ cấp) |
| **NGUY HIỂM** | Tủ 2 | Sò TEC1-12715 ăn khoảng 12–15 A mỗi sò ở 12 V. **Chạy sò không có nước và quạt thì sò cháy trong vài giây** | Nguồn sò U5 đã lấy **sau K1** (F7 6A, X1:11/12) nên sò chỉ có điện khi bơm + quạt tản chạy. Trước khi cấp điện: dây đỏ sò vào +V, đen vào –V của U5, siết chặt cos, dây sò ≥ 2,5 mm²; quạt tản M3, M4 quay đúng chiều thổi qua tản. Lần chạy đầu **mồi nước cho bơm trước** (bơm chạy khô thì sò vẫn có điện). Kiểm tra mã thật in trên sò (12706 hay 12715) |
| **QUAN TRỌNG** | Tủ 1, tủ 2 | Jumper module relay đặt sai (L thay vì H) thì **tất cả relay đóng ngay khi cấp điện** | Kiểm tra jumper **H** trên A2 của cả 2 tủ trước khi cắm |
| **QUAN TRỌNG** | Tủ 1 | Khi cấp điện, relay **đi theo vị trí công tắc** SW1–SW4 | Gạt cả 4 công tắc về OFF trước khi đóng aptomat |
| **QUAN TRỌNG** | Tủ 2 | Ở AUTO, nút STOP S1/S3 **không có tác dụng** (chỉ dừng được bằng web hoặc E-stop S0) | Người chạy thử đứng cạnh S0. Chỉ chuyển SA MAN ↔ AUTO khi K1/K2 đang **dừng** (lúc chuyển, K có thể tự giữ lại) |
| **QUAN TRỌNG** | Tủ 2 | Lần đầu cấp điện, cửa gió **tự chạy về ĐÓNG**. Sai chiều quay hoặc sai công tắc hành trình thì motor ép vào cữ | Lần đầu **tháo đai** (hoặc tháo trục). Bấm tay SQ2 để xem motor dừng. Sai chiều thì đổi `DAMPER_DIR_OPEN` hoặc đảo 1 cặp cuộn (1A/1B) khi **đã tắt 24 V** |
| **QUAN TRỌNG** | Tủ 2, MSB, master | E32 phát khi chưa gắn anten có thể hỏng tầng công suất | Luôn gắn anten trước khi cấp điện |
| QUAN TRỌNG | Tủ 2 | Đảo cực cuộn KA (MY4N-D2: đúng là 14 +, 13 −) khi relay có diode → chập nguồn 24 V qua diode | Đo đúng cực trước khi cắm relay vào đế |
| QUAN TRỌNG | MSB | Cầu dao tổng Q0 là RCCB **4 cực** nhưng chỉ dùng 1 pha. Trên một số RCCB 4P, mạch nút TEST nằm giữa 2 cực pha nên nút T có thể không tác động | Sau khi cấp điện bấm T. Nếu không nhảy thì đấu L vào đúng cực theo sơ đồ in trên mặt RCCB |
| **NGUY HIỂM** | MSB | RCCB Q0 **không cắt quá dòng / ngắn mạch** | **MCCB QF0 3P 40 A bắt buộc lắp trước Q0** trong tủ tổng (L qua cực 1). Không đóng điện khi chưa có QF0 |
| LƯU Ý | Cả 3 tủ | CT của PZEM chỉ luồn **dây L**. Luồn cả L và N thì dòng đo ≈ 0 | Kiểm tra khi lắp |
| LƯU Ý | MSB | Tiếp điểm iOF/iSD/SPD là tiếp điểm khô, đi chung máng với cáp 16 mm² dễ bị nhiễu | Đi dây tín hiệu xoắn đôi, tách khỏi cáp lực (đã ghi trên MSB-KN-01) |
| LƯU Ý | Cả 3 | Ngưỡng cảnh báo trên Firestore vẫn là giá trị cũ; `master_config.h` đã đổi | Nạp lại master. Đặt lại trên web: tủ 1 0,95 A / 180 W; tủ 2 4,5 A / 650 W; MSB 5,4 A / 830 W |

## 4. Chuẩn bị trên bàn (chưa lắp vào tủ, cấp nguồn bằng USB)

1. **Nạp firmware** cho từng board. Mở Serial Monitor 115200 và ghi lại **MAC** của master và slave tủ 1 vào `master_config.h` / `secrets.h` (ESP-NOW cần đúng MAC).
2. **Cấu hình E32** (3 module) bằng USB-TTL + phần mềm RF Setting của EBYTE, với M0 = M1 = HIGH: địa chỉ 9, kênh 0x18, UART 9600 8N1, air 2.4 kbps, FEC on, transparent mode. Sau đó đưa M0 = M1 về GND.
3. **Thử LoRa trên bàn:** master + node tủ 2 + node MSB cùng bật. Web phải thấy 3 thiết bị online.
4. **A4988:** nối RESET–SLEEP, MS1/MS2 lên VDD, MS3 xuống GND, gắn tụ 100 µF. Cấp 24 V (**chưa nối motor**) và chỉnh Vref:
   - Mạch Pololu (Rs = 0,068 Ω): Vref = I × 8 × Rs → I = 1,0 A ⇒ Vref ≈ 0,54 V.
   - Mạch clone (Rs = 0,1 Ω): ⇒ Vref ≈ 0,8 V.
   - Đọc giá trị Rs in trên điện trở cạnh chip.

   Tắt 24 V rồi mới nối motor.
5. **Module relay:** kiểm tra jumper **H**. Cấp 5 V, cho GPIO = HIGH, phải nghe relay đóng và LED sáng.
6. **Opto A5:** cấp 3,3 V, ngõ ra OUT phải ở mức HIGH khi đầu vào không có 220 V (có điện trở kéo lên trên module).

## 5. Kiểm tra khi CHƯA cấp điện (tủ đã đấu xong)

Mọi aptomat ở vị trí OFF, đã rút phích / cắt nguồn phía trên.

- [ ] Đối chiếu từng dây với bảng đấu nối X0…X3 (T1-DK-02, T2 terminals, MSB-KN-01). Số ống lồng phải đúng số dây.
- [ ] Siết lại toàn bộ ốc cầu đấu, aptomat, contactor, nhất là cáp 16 mm² ở Q0 và X0.
- [ ] Đồng hồ thang Ω, đo tại X0 của từng tủ:
  - L–N: không được chập (khi tải tắt thì phải là vài kΩ đến MΩ).
  - L–PE và N–PE: hở mạch.
- [ ] Thông mạch PE: từ thanh PE tủ tổng tới thanh PE tủ 1 và tủ 2, tới vỏ quạt M1–M5 và vỏ tủ: < 1 Ω.
- [ ] Đo cách điện (megomet 500 V) **chỉ khi đã tháo** HLK-5M05, HDR-30/60, PZEM, opto A5, SPD FA1 và module relay. Không tháo thì linh kiện điện tử sẽ hỏng. Đạt khi ≥ 1 MΩ.
- [ ] Mạch DC: đo +24 V ↔ 0 V và +5 V ↔ GND không chập. Kiểm tra cực tính cuộn KA (MY4N-D2: 14 +, 13 −).
- [ ] Cầu chì đúng giá trị: F1–F3 tủ 2 là 2/2/1 A; F4, F5 là 2 A; F6 1 A; F1, F2 MSB 1 A; F1 tủ 1 1 A.
- [ ] CT chỉ luồn dây L. Anten đã gắn. Jumper relay ở H.
- [ ] Tủ 1: SW1–SW4 ở OFF. Tủ 2: SA ở MAN, S0 đang nhấn (khóa). Nguồn 12 V của sò: **TẮT**. Đai cửa gió: **tháo**.

## 6. Trình tự cấp điện từng bước

Cần 2 người. Một người đứng cạnh Q0 hoặc E-stop, sẵn sàng cắt. Đóng từng bước, đo xong bước này mới sang bước sau.

| Bước | Thao tác | Kiểm tra / kết quả mong đợi |
|---|---|---|
| 1 | Kiểm tra đã lắp QF0 MCCB 40 A trước Q0. Cấp nguồn vào X0 tủ tổng (QF0, Q0 OFF) | Đo X0 L–N ≈ 220 V. Node MSB bật (qua F2). Web: MSB online, **Q0 = OFF**, PZEM U ≈ 220 V, I ≈ 0 |
| 2 | Đóng Q0 (RCCB), bấm **T**: phải nhảy, web báo Q0 nhảy (iSD). Đóng lại | Web: Q0 = ON. Đo busbar ≈ 220 V |
| 3 | Kiểm tra SPD | Rút hộp chống sét (cartridge) của FA1 → web báo SPD lỗi; cắm lại → hết lỗi |
| 4 | Đóng QF1 → tủ 1. Đóng Q1 RCBO, bấm nút **T**: phải nhảy. Đóng lại | |
| 5 | Tủ 1: đóng Q4 (điều khiển) | U1 ra 5 V; node online trên web; mọi relay TẮT |
| 6 | Tủ 1: đóng Q2, Q3. Gạt lần lượt SW1…SW4 | Đúng tải sáng / quay, đèn H1–H4 sáng theo. Bật / tắt từ web cũng đúng kênh. PZEM1 tăng theo tải |
| 7 | Đóng QF2 → tủ 2. Đóng Q0 RCBO, bấm **T**: phải nhảy. Đóng lại | |
| 8 | Tủ 2: đóng Q3 (điều khiển, **Q1 và Q2 vẫn OFF**) | U2 = 24 V, U1 = 5 V, 3,3 V có. H0 sáng. KA1/KA2 **không** hút. Cửa gió (đã tháo đai) tự chạy về ĐÓNG rồi dừng ở SQ2 |
| 9 | Nhả S0. MAN: bấm S2 → K1 hút và tự giữ; S1 → nhả. Tương tự S4/S3 cho K2. Bấm S0 khi K đang hút → K nhả | Thử khô, không có tải. Web thấy trạng thái chạy K1/K2 (A5). Khi K2 chạy, cửa gió phải mở |
| 10 | SA → AUTO. Bật làm lạnh / quạt trên web | KA → K hút. Tắt trên web → K nhả. Rút điện master > 120 s → node tự nhả KA |
| 11 | Lắp đai cửa gió, thử mở / đóng 2–3 lần | Dừng đúng ở SQ1/SQ2, không kêu, không ép cữ |
| 12 | Lần đầu: **tháo tạm cầu chì F7** (sò chưa có điện). Đóng Q2, chạy K1 | Bơm M1, M2 chạy, có nước tuần hoàn; quạt M3, M4 quay. Dừng K1 |
| 13 | Lắp F7, chạy lại K1 (bơm + quạt + U5 cùng có điện) | U5 ra 12 V; đo dòng mỗi sò (ampe kìm DC) ≈ 11–13 A; mặt nóng không vượt khoảng 60 °C. Thử: dừng K1 → sò tắt cùng bơm. PZEM0 tủ 2 tăng ≈ 300 W |
| 14 | Đóng Q1, chạy K2 (quạt M5) | Cửa gió mở trước rồi quạt chạy |
| 15 | Chạy cả tòa nhà | Web: tổng tủ 1 + tủ 2 ≤ MSB. Model ≈ 660 W / 4,3 A. Không có cảnh báo sai |

## 7. Dừng ngay khi

- Có mùi khét, khói, tiếng rè ở contactor / nguồn, hoặc linh kiện nóng bất thường (ESP32, AMS1117, A4988, HLK).
- RCD nhảy. Không cố đóng lại: tìm chỗ rò trước.
- Motor cửa gió ép cữ (kêu tạch tạch), bơm chạy khô, hoặc sò chạy mà quạt / nước không chạy, hoặc tản nóng quá tay (> 50 °C).
- Web báo sai trạng thái so với thực tế (ví dụ K1 không chạy mà web báo chạy).

## 8. Bảng ghi kết quả đo

| Điểm đo | Giá trị mong đợi | Đo được | Đạt? |
|---|---|---|---|
| MSB X0 L–N | 220 V ± 10 % | | |
| Thông mạch PE MSB → tủ 1 / tủ 2 | < 1 Ω | | |
| Cách điện L-N / PE (đã tháo điện tử) | ≥ 1 MΩ | | |
| U1 các tủ | 5,0 V ± 0,25 | | |
| 3,3 V cấp E32 / PZEM / A5 | 3,3 V ± 0,15 | | |
| U2 tủ 2 | 24 V ± 1 | | |
| U3 tủ 2 | 12 V ± 0,5 | | |
| Vref A4988 | 0,54 V (Rs 0,068) / 0,8 V (Rs 0,1) | | |
| RCBO tủ 1 nút T | nhảy | | |
| RCCB tủ tổng nút T | nhảy | | |
| RCBO tủ 2 nút T | nhảy | | |
| U5 (nguồn sò) khi K1 chạy | 12 V ± 0,5 | | |
| Dòng mỗi sò | ≈ 11,5 A (giả định) | | |
| P tủ 1 (đủ tải) | ≈ 144 W, < 180 W | | |
| P tủ 2 (đủ tải, có sò) | ≈ 514 W, < 650 W | | |
| P MSB | ≈ 657 W, < 830 W | | |
