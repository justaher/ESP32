# Kịch bản thuyết trình (≈ 17 phút) – kèm file PowerPoint

> Mục đích: trình bày đề tài cho hội đồng như **giới thiệu một sản phẩm cho chủ đầu tư tòa nhà** (bệnh viện, khách sạn). Thứ tự trình bày:
> 1. Vấn đề của tòa nhà.
> 2. Sản phẩm.
> 3. Hệ thống toàn tòa nhà.
> 4. Từng tủ: tủ tổng, tủ tầng 2, tủ tầng 1.
> 5. An toàn.
> 6. Tính toán và tiêu chuẩn.
> 7. Lắp đặt.
> 8. Demo.
> 9. Chốt.
>
> **Slide:** `docs/THUYET_TRINH_DATN.pptx`. Mỗi mục dưới đây ghi số slide, và lời nói của từng slide nằm trong phần *Notes* của slide đó.
>
> **Mỗi phần có bốn mục:**
> - **Nói:** lời nói.
> - **Chỉ vào:** vị trí trên bản vẽ.
> - **Câu thuyết phục.**
> - **Nếu thầy ngắt lời.**
>
> **Tài liệu liên quan:**
> - Câu hỏi sâu về nhiệt và giám sát: [CAU_HOI_NHIET_VA_GIAM_SAT.md](CAU_HOI_NHIET_VA_GIAM_SAT.md).
> - Bộ Q&A kỹ thuật đầy đủ: [THUYET_MINH_BAO_VE.md](THUYET_MINH_BAO_VE.md).

## Chuẩn bị trước giờ bảo vệ

- [ ] Mở `THUYET_TRINH_DATN.pptx`.
- [ ] Mở sẵn file PDF/DWG theo thứ tự, mỗi tờ trên một tab:
  - `HTH_SO_DO_HE_THONG` (SYS-01, SYS-02)
  - `HTH_PHONG_DIEU_KHIEN_MASTER` (CR-01, CR-02)
  - `TUT_SO_DO_DONG_LUC` (MSB-DK-01)
  - `TUT_SO_DO_KET_NOI_NODE` (MSB-KN-01)
  - `TU1_SO_DO_DONG_LUC_DIEU_KHIEN` (T1-DK-01…03), `TU1_SO_DO_KET_NOI` (T1-KN-01)
  - `TU2_SO_DO_DONG_LUC_DIEU_KHIEN` (T2-DK-01, DK-02, DK-03)
  - `TU2_BUONG_LAM_LANH` (T2-CH-01, CH-03)
  - `TU2_BO_TRI_TU` (T2-LA-01, LA-04)
  - `TUT_BO_TRI_TU` (MSB-LA-01 mặt trước bảng mô hình, MSB-LA-02 vật tư bảng mô hình)
- [ ] Mở mô hình 3D https://claude.ai/artifact/TdbZiZchyca11rrCHL6FUF, có nút **Building & MSB**. Trang này đang ở chế độ riêng tư, nên chia sẻ trước nếu chiếu trên máy khác.
- [ ] Nếu có demo thật:
  - mở web giám sát và Serial Monitor của master;
  - kiểm tra laptop và master đang cùng một WiFi;
  - mở tường lửa cho UDP 4210 và TCP 4000.
- [ ] Bấm giờ một lần đọc thử. Mục tiêu 16–17 phút, chừa 2–3 phút dự phòng.
- [ ] Thuộc sáu con số:

  | Con số | Ý nghĩa |
  |---|---|
  | **657 W / 4,32 A** | tải mô hình toàn tòa nhà |
  | **514 W / 3,54 A → ngưỡng 4,5 A / 650 W** | tủ tầng 2 (đã tính 2 sò) |
  | **MCCB QF0 3P 40 A + RCCB Q0 4P 40 A 30 mA** | cầu dao tổng Q0 của tầng 1 + tầng 2 trên bảng mô hình |
  | **44 % / 58 % / 77 %** | tải nguồn U3 / U2 / U5 (sò) |
  | **120 s / 60 s** | fail-safe tầng 2 / web báo tủ mất kết nối (cũng là báo Q0 nhảy trên mô hình) |
  | **5 s** | chu kỳ đo và gửi của mọi node (ESP-NOW và LoRa) |

- [ ] **Nói thật** về kiểm thử. Chỉ nói "đã kiểm chứng" với những gì đã làm trên phần cứng (mục 9 trong thuyết minh). Phần còn lại nói "đã thiết kế, sẽ đo khi nghiệm thu".

---

## 0. Mở đầu và vấn đề của tòa nhà (1,5 phút) – slide 1–3

**Nói:**
"Kính thưa thầy cô, chúng em là Nguyễn Đức Thắng và Đinh Công Nghĩa, xin trình bày đề tài *Hệ thống giám sát tủ điện tòa nhà qua ESP-NOW và LoRa*.

Một bệnh viện hay khách sạn có nhiều tầng. Mỗi tầng có một tủ điện, tất cả lấy điện từ tủ tổng đặt ở tầng trệt hoặc tầng hầm. Ở bệnh viện, mất điện một tầng có thể là mất điện phòng mổ hay thang máy. Hiện nay muốn biết tủ nào đang có điện, tầng nào đang dùng bao nhiêu, aptomat tổng có nhảy không, kỹ thuật viên phải đi tới từng tủ. Sự cố quá tải thường chỉ được phát hiện khi aptomat đã cắt.

Hệ thống BMS, SCADA giải quyết được việc này, nhưng đắt, phải đi cáp mạng qua các tầng, và tủ cũ thường không có chỗ lắp. Đề tài của chúng em làm việc đó với chi phí thấp, lắp thêm vào tủ có sẵn và không đi thêm cáp mạng."

**Câu thuyết phục:** "Ngồi ở phòng kỹ thuật mà biết từng tủ của cả tòa nhà đang làm gì."

---

## 1. Sản phẩm trong một câu và sơ đồ hệ thống (2 phút) – slide 4–5, tờ **SYS-01**

**Nói:**
"Sản phẩm là một bộ giám sát tủ điện không dây. Mỗi tủ có:
- **một** đồng hồ PZEM-004T có CT kẹp dây, đo tổng của tủ: U, I, P, kWh, tần số, cosφ;
- một node ESP32 đọc đồng hồ mỗi 5 giây và gửi số đo về phòng kỹ thuật.

Tủ ở gần dùng ESP-NOW 2,4 GHz. Tủ ở xa, cách nhiều sàn bê tông, dùng LoRa 434 MHz.

Ở phòng kỹ thuật, master ESP32 nhận cả hai loại sóng, đẩy dữ liệu qua WiFi lên server Node.js, lưu vào Firestore và hiển thị trên web.

Mô hình của chúng em có ba tủ, đại diện cho ba trường hợp:
- tủ tổng MSB, đo tổng tầng 1 + tầng 2 và giám sát cầu dao tổng Q0, node 1, dùng ESP-NOW;
- tủ tầng 1 ở gần, điều khiển đèn và quạt, node 2, dùng ESP-NOW;
- tủ tầng 2 ở xa, có điều khiển contactor, node 3, dùng LoRa.

Tủ tổng, tủ tầng 1 và master được lắp chung trên một bảng mô hình. Tủ tầng 2 là tủ RTU riêng."

**Chỉ vào:** SYS-01, đi theo trục điện: nguồn vào → MCCB QF0 40 A → RCCB Q0 4P 40 A 30 mA ở MSB → Q1 MCB C10 → tầng 1; X0:4/5 → RCBO C16 30 mA của tầng 2. Sau đó đi theo đường dữ liệu từ các tủ về phòng kỹ thuật: master → router → server → Firebase → web.

**Câu thuyết phục:** "Không đi một sợi cáp mạng nào lên các tầng. Thêm một tầng chỉ cần thêm một node."

**Nếu thầy ngắt lời – vì sao hai công nghệ?** "ESP-NOW nhanh và không cần router, nên dùng cho tủ gần. Sóng 2,4 GHz suy hao lớn qua sàn bê tông và vỏ thép. LoRa 433 MHz đi xa và xuyên vật cản tốt hơn. Số đo chỉ vài chục byte mỗi 5 giây, nên tốc độ thấp của LoRa vẫn đủ. Cả hai đường dùng chung một khung tin, ký HMAC-SHA256 bằng khóa riêng của từng node."

---

## 2. Nguyên tắc một đồng hồ cho mỗi tủ (1 phút) – slide 6

**Nói:**
"Sau góp ý của thầy, chúng em thống nhất nguyên tắc **một đồng hồ cho mỗi tủ**:
- tủ tầng đo tổng của tủ tầng;
- tủ tổng đo tổng tòa nhà.

Tổng tòa nhà không cộng lại các tầng, vì đồng hồ tầng là đồng hồ con. Hiệu số giữa tủ tổng và tổng các tầng chính là tải chưa được giám sát cộng tổn hao trên cáp. Nếu hiệu số đó tăng bất thường thì có rò điện hoặc tải lạ.

Tủ tầng 2 trước đây có hai PZEM, mỗi nhánh một cái. Nay chỉ còn một PZEM0 sau aptomat tổng Q0. Để vẫn biết nhánh nào đang chạy, chúng em thêm một module opto hai kênh 220 V, gọi là A5, đọc điện áp cuộn K1 và K2. Module này rẻ hơn một PZEM và không cần CT."

**Câu thuyết phục:** "Ít thiết bị hơn mà vẫn biết được tủ có điện không, tốn bao nhiêu điện, và contactor nào đang chạy."

---

## 3. Tủ tổng MSB (2,5 phút) – slide 7–9, tờ **MSB-DK-01**, **MSB-KN-01**

**Nói:**
"Tủ tổng là điểm cuối của trục điện, ở tầng trệt hoặc tầng hầm. Trên mô hình, tủ tổng là phần trên của một bảng lắp chung với tủ tầng 1 và master; bản vẽ vẽ đúng như đã lắp.
- Nguồn vào 1 pha 220 V từ ổ cắm phòng thí nghiệm, vào cầu đấu X0:1–3 (L, N, PE).
- Q0 là RCCB Schneider iID 4 cực 40 A 30 mA, chỉ dùng cực L và N. Đây là cầu dao tổng của tầng 1 và tầng 2: đóng thì cả hai tầng có điện, cắt thì cả hai tầng mất điện.
- RCCB không cắt quá dòng, nên ổ cắm hoặc dây nguồn phía trước phải được bảo vệ bằng aptomat không quá 40 A.
- Nguồn 5 V U0 lấy **trước** Q0, cấp cho mọi mạch điện tử trên bảng: hai ESP32, module relay, master và E32.
- Sau Q0 là CT0 và PZEM0, đo tổng tầng 1 + tầng 2. Từ đó một nhánh qua Q1 MCB C10 vào tủ tầng 1, một nhánh ra X0:4/5 (PE ở X0:6) lên tủ tầng 2. Tủ tầng 2 có RCBO C16 30 mA riêng.

Có ba điểm chúng em thiết kế có chủ ý:
1. Nguồn 5 V U0 lấy **trước** Q0. Khi Q0 nhảy, hai ESP32 trên bảng và master vẫn chạy, không khởi động lại, đường dữ liệu về phòng kỹ thuật không mất.
2. PZEM0 lấy điện áp và CT0 đều **sau** Q0, nên dòng đo được đúng là tổng của tầng 1 + tầng 2. Khi Q0 nhảy, PZEM0 mất áp và không trả lời, node 1 bỏ chu kỳ đo, web báo tủ tổng mất kết nối sau 60 giây. Trên mô hình, đó chính là cảnh báo Q0 nhảy.
3. Tủ tổng **chỉ giám sát, không cho cắt từ xa**. Tòa nhà có phòng mổ và thang máy, nên cắt điện cả tòa nhà phải là thao tác tại chỗ, có người chịu trách nhiệm."

**Chỉ vào:**
- MSB-DK-01: X0:1–3 → U0 (trước Q0) → Q0 → CT0/PZEM0 → Q1 (tầng 1) và X0:4/5 (tầng 2).
- MSB-KN-01: node 1 (ESP32 phía trên), ESP-NOW; PZEM0 trên UART1 (GPIO25/26); GPIO32 và GPIO27 nối cầu J1, J2 xuống GND, GPIO33 để hở; GPIO16/17 để trống cho tuỳ chọn LoRa.

**Câu thuyết phục:** "Cầu dao tổng vừa nhảy là phòng kỹ thuật biết trong vòng một phút, mà không phải đi tới tủ."

**Nếu thầy ngắt lời – sao không báo ngay mà chờ 60 giây?** "Mô hình không có tiếp điểm phụ. Firmware đã đọc sẵn ba đầu vào INPUT_PULLUP: GPIO32 Q0 đóng, GPIO33 Q0 nhảy, GPIO27 SPD hỏng. Để hở thì web sẽ báo sai 'Q0 cắt' và 'SPD hỏng', nên chúng em nối J1, J2 xuống GND. Tủ tổng tòa nhà thật thì kẹp tiếp điểm iOF, iSD của Acti9 vào Q0, bỏ J1, đấu iOF vào GPIO32, iSD vào GPIO33 – không phải sửa code. Khi đó Q0 nhảy báo dưới 1 giây, và nếu lấy áp PZEM trước Q0 thì web còn biết lưới vẫn có điện."

**Nếu thầy ngắt lời – sao trên bản vẽ không có SPD, aptomat lộ ra, cáp?** "Bản vẽ vẽ đúng bảng mô hình đã lắp. Tủ tổng tòa nhà thật là 3 pha, thêm aptomat cho từng lộ tầng, SPD Type 2 có aptomat bảo vệ riêng, chọn cáp theo Ib ≤ In ≤ Iz và sụt áp ≤ 3 %. Phần đó nằm trong bảng tính và phiên bản thiết kế tòa nhà trước đây (v4)."

**Nếu thầy ngắt lời – vì sao dùng RCCB 40 A làm cầu dao tổng?** "Đó là RCCB có sẵn. Tải dự kiến cả mô hình khoảng 4,3 A, rất nhỏ so với 40 A. RCCB không có bảo vệ quá dòng, nên ngay trước nó trong tủ tổng có MCCB QF0 3P 40 A (L qua cực 1) để bảo vệ chính RCCB và dây ra hai tủ; quá dòng từng tủ do Q1 C10 (tầng 1) và RCBO C16 (tầng 2) đảm nhận."

**Nếu thầy ngắt lời – RCD 30 mA ở tủ tổng có chọn lọc với tầng không?** "Không hoàn toàn. Tầng 2 dùng RCBO C16 30 mA, tủ tổng cũng 30 mA, nên một chỗ rò lớn ở tầng 2 có thể làm nhảy cả Q0. Tầng 1 trên mô hình chỉ có MCB, nên chống rò dựa vào Q0. Với mô hình chúng em chấp nhận, để có một cầu dao tổng chống giật cho cả bảng. Công trình thật sẽ dùng RCD 100–300 mA loại S có trễ ở tủ tổng."

---

## 4. Tủ tầng 2 và tải thật RTU (1,5 phút) – slide 10, tờ **T2-CH-01**

**Nói:**
"Tủ tầng 2 điều khiển một mô hình máy xử lý không khí RTU có sẵn của phòng thí nghiệm, tượng trưng cho hệ điều hòa một tầng của tòa nhà.

Đường đi của gió: gió tươi vào qua cửa gió Y1, qua lọc thô, lọc túi, qua dàn lạnh, rồi quạt hút M5 thổi vào phòng.

Nước lạnh được làm bằng hai sò Peltier:
- bơm M1 đưa nước qua khối lạnh của sò để làm lạnh bể;
- bơm M2 đưa nước lạnh từ bể qua dàn lạnh;
- mặt nóng của sò tản nhiệt bằng hai quạt M3, M4."

**Chỉ vào:** CH-01, theo mũi tên gió: Y1 → lọc → COOLING COIL → M5.

**Câu thuyết phục:** "Sản phẩm đóng cắt bơm, quạt và cửa gió của một hệ điều hòa thật, không phải đèn LED trên breadboard."

**Nếu thầy ngắt lời – sò lấy điện từ đâu?** "Sò dùng nguồn tổ ong 12 V 30 A có sẵn ở cụm lạnh. Đầu vào 220 V của nguồn này lấy sau K1 qua cầu chì F7 6 A, mỗi sò đấu thẳng vào một cặp +V / –V của nguồn. Vì vậy sò chỉ chạy khi bơm và quạt tản đang chạy; K1 nhả thì tất cả cùng dừng."

---

## 5. Tủ tầng 2 – mạch động lực (2 phút) – slide 11, tờ **T2-DK-01**, **T2-CH-03**

**Nói:**
"Mạch động lực đọc theo chiều điện đi, từ trên xuống.

Đầu vào là RCBO Q0 C16 30 mA: vừa là aptomat tổng của tủ, vừa chống điện giật, vì bơm làm việc với nước và quạt có vỏ kim loại. Ngay sau Q0 là CT0 của PZEM0, đo toàn bộ tủ. PZEM0 lấy áp qua cầu chì F6 1 A.

Sau thanh cái có ba nhánh:
- Nhánh làm lạnh: Q2 C10 → K1 → nguồn Mean Well HDR-60-12 → cầu chì F4, F5 → bơm M1, M2. Hai quạt tản M3, M4 cũng lấy điện sau K1. Sau K1 còn có cầu chì F7 6 A → X1:11/12 → nguồn tổ ong U5, sò đấu thẳng vào U5.
- Nhánh quạt hút: Q1 C10 → K2 → M5.
- Nhánh điều khiển: Q3 → F1, F2, F3 cấp cho mạch 220 V, nguồn 24 V U2 và nguồn node U1.

Về con số:
- nhánh làm lạnh khoảng 429 W, 3 A (đã tính 2 sò qua U5), quạt hút 60 W, phần điều khiển khoảng 25 W, cả tủ khoảng 514 W, 3,54 A;
- ngưỡng cảnh báo đặt bằng 1,25 lần, tức 4,5 A và 650 W, vẫn dưới aptomat Q2 10 A, nên web báo trước khi aptomat cắt;
- nguồn U3 tải 44 %, U2 tải 58 %, U5 tải 77 %, đều dưới 80 %."

**Chỉ vào:** DK-01: Q0 → CT0/PZEM0, F6 → ba nhánh. CH-03: sơ đồ một sợi cùng nội dung.

**Câu thuyết phục:** "Một đồng hồ cho cả tủ là đủ để quản lý điện năng và quá tải, và cũng là cách các tòa nhà thực tế đang làm."

**Nếu thầy ngắt lời – một PZEM thì sao biết nhánh nào hỏng?** "Có hai thông tin. Opto A5 cho biết contactor nào đang hút. Công suất tổng thì nhảy đúng bằng công suất nhánh khi K đóng hoặc mở. Ví dụ K1 hút mà công suất tủ không tăng khoảng 105 W, nghĩa là Q2 đã nhảy hoặc tải hỏng."

**Nếu thầy ngắt lời – vì sao K1 đóng phía 220 V?** "Contactor xoay chiều cắt dòng một chiều kém. Đóng phía AC thì PZEM0 đo được cả tổn hao của nguồn."

---

## 6. Tủ tầng 2 – điều khiển an toàn MAN / AUTO (2 phút) – slide 12–13, tờ **T2-DK-02**, **T2-DK-03**

**Nói:**
"Đây là phần chúng em coi trọng nhất: **điều khiển từ xa nhưng an toàn tại chỗ**.

Mạch điều khiển 220 V là mạch khởi động từ kinh điển:
- Công tắc xoay SA chọn MAN hoặc AUTO.
- Ở MAN, nhấn START thì cuộn K có điện và tiếp điểm K 13-14 tự giữ. Nhấn STOP thì dừng.
- Ở AUTO, chúng em chỉ thay nút START bằng tiếp điểm của relay trung gian KA.
- Nút dừng khẩn S0 nối tiếp ngay đầu mạch, đi dây cứng, cắt mọi cuộn hút ở cả hai chế độ.
- Opto A5 mắc song song với cuộn K1, K2 để báo contactor đã hút thật, kể cả khi chạy MAN.

Tờ DK-03 là chuỗi cách ly: chân ESP32 3,3 V → module relay 5 V → cuộn relay Omron MY4N 24 V DC → tiếp điểm KA → cuộn contactor 220 V. Mạch điện tử không bao giờ chạm trực tiếp vào 220 V.

ESP32 chỉ có quyền *cho phép chạy* ở chế độ AUTO.
- Node mất liên lạc với master quá 120 giây thì tự nhả KA và đóng cửa gió.
- Node khởi động lại thì relay luôn tắt."

**Chỉ vào:**
- DK-02: S0 → SA → nhánh MAN (S1/S2, K 13-14) và nhánh AUTO (KA 9-5) → cuộn K1, K2 → H1, H2, A5.
- DK-03: A2 → KA1, KA2.

**Câu thuyết phục:** "Mất mạng, treo vi điều khiển hay bị gửi lệnh sai thì người vận hành vẫn làm chủ tủ."

**Nếu thầy ngắt lời – đang MAN mà bấm AUTO trên web?** "Relay vẫn đóng, nhưng tiếp điểm AUTO của SA đang hở nên contactor không hút. Web thấy K1 không hút theo phản hồi của A5, nên biết lệnh không có tác dụng."

---

## 7. Tủ tầng 1 – ESP-NOW (0,5 phút) – slide 14, tờ **T1-DK-01**, **T1-KN-01**

**Nói:**
"Tủ tầng 1 là phần dưới của bảng mô hình, đơn giản hơn:
- L, N lấy sau RCCB Q0 của tủ tổng, nên đã có chống dòng rò 30 mA; Q1 là MCB 1P C10 bảo vệ quá dòng cho tủ;
- CT1 trên dây L sau Q1, PZEM1 đo tổng tủ;
- ESP32 phía dưới là node 2, điều khiển module relay 4 kênh 5 V; tiếp điểm relay đóng 4 đèn báo H1–H4 220 V, tượng trưng cho đèn 1, đèn 2, quạt 1, quạt 2;
- bốn nút nhấn giữ SW1–SW4 vẫn điều khiển được khi mất mạng; lần đổi gần nhất thắng, dù là nhấn nút hay lệnh web.

Nguồn 5 V của node và relay lấy từ U0 của tủ tổng. Tủ gửi qua ESP-NOW mỗi 5 giây, có ACK. Ngưỡng cảnh báo là 0,95 A và 180 W."

**Nếu thầy ngắt lời – tủ thật thì khác gì?** "Giữ nguyên tiếp điểm relay, thay đèn báo bằng tải thật và thêm một MCB cho mỗi tải."

---

## 8. Phòng kỹ thuật, phần mềm và độ tin cậy (1,5 phút) – slide 15–16

**Nói:**
"Master đặt ở phòng kỹ thuật. Nó gắn thời gian, xếp hàng tối đa 16 mẫu khi mất mạng, và mỗi giây hỏi server xem có lệnh mới không.

Về độ tin cậy:
- mỗi node đọc PZEM 5 giây một lần; mỗi mẫu có ACK và được gửi lại, node giữ tối đa 8 mẫu chờ xác nhận;
- mẫu có số thứ tự nên server bỏ mẫu trùng, không cộng điện năng hai lần;
- lệnh được giữ trên server 30 giây cho tới khi tủ xác nhận.

Về bảo mật:
- mọi khung ESP-NOW và LoRa đều ký HMAC-SHA256 8 byte bằng khóa riêng của từng node;
- mỗi khung có phiên và số thứ tự tăng dần, nên gói bị ghi lại rồi phát lại sẽ bị master bỏ;
- khóa chỉ nằm trong pg_secrets.h và cấu hình server, không có trên bản vẽ hay trong git;
- người dùng phải đăng nhập Firebase.

Một cải tiến mới: mang master tới nơi khác không phải sửa code hay nạp lại. Master nhớ 6 mạng WiFi. Không vào được mạng nào thì nó tự phát WiFi cài đặt để chọn mạng mới. Server phát tín hiệu UDP để master tự tìm địa chỉ server."

**Câu thuyết phục:** "Đổi địa điểm lắp đặt mất một phút cài WiFi, không cần lập trình viên."

---

## 9. Tính toán và tiêu chuẩn (1,5 phút) – slide 17–18, tờ **SYS-02**, bảng tính

**Nói:**
"Mọi lựa chọn đều có bảng tính đi kèm. File Excel có các sheet:
- tải từng tủ;
- tủ tổng;
- nguồn DC;
- truyền thông;
- tổng hợp.

Ngưỡng cảnh báo của từng tủ trên SYS-01 bằng 1,25 lần tải dự kiến. Nguồn DC không tải quá 80 %; riêng nguồn 5 V U0 của bảng mô hình cấp 3 ESP32, relay 4 kênh và E32, đỉnh khoảng 1,5 A nên chọn loại từ 2 A trở lên (MSB-LA-02).

Phần cáp và aptomat lộ ra của tòa nhà thật được kiểm tra Ib ≤ In ≤ Iz và sụt áp từ tủ tổng tới tủ tầng không quá 3 %. Phần này nằm trong bảng tính, không vẽ trên bảng mô hình, vì mô hình đi dây 1,5 mm² ngắn sau Q0.

Tờ SYS-02 liệt kê các tiêu chuẩn áp dụng:
- TCVN 7447 (tức IEC 60364) cho lắp đặt hạ áp;
- QCVN 12:2014/BXD, TCVN 9206 và 9207:2012 cho điện công trình công cộng;
- IEC 60364-7-710 cho khu y tế, và TCVN 4470:2012 cho bệnh viện;
- IEC 61439 cho tủ; IEC 60898 / 61008 / 61009 cho MCB Q1, RCCB Q0 tủ tổng, RCBO tầng 2;
- IEC 61643-11 cho SPD và TCVN 9385 cho chống sét: chỉ áp dụng cho tủ tổng tòa nhà thật, bảng mô hình không có SPD;
- TCVN 7285, 7284, 3821 cho trình bày bản vẽ.

Bảng tính cũng chỉ ra một điểm cần lưu ý: lấy mẫu 5 giây cho mỗi tủ thì vượt hạn mức miễn phí của Firestore. Khi triển khai thật phải dùng gói trả phí hoặc tăng chu kỳ lưu."

**Câu thuyết phục:** "Mỗi con số trên bản vẽ đều truy được về một dòng trong bảng tính hoặc một tiêu chuẩn."

---

## 10. Lắp đặt được thật (1 phút) – slide 19, tờ **T2-LA-01**, **T2-LA-04**, **MSB-LA-02**

**Nói:**
"Tủ tầng 2 bố trí trên tấm lắp 500×560, các hàng xếp theo chiều điện đi. Node và các module nằm trên tấm riêng, anten đưa ra ngoài vỏ.

Các tờ LA-02/03 có bảng danh sách dây với số đầu cốt. Bảng vật tư ghi mã hàng thật, và thư mục tài liệu thiết bị có datasheet cho từng mã.

Bảng mô hình gồm tủ tổng, tủ tầng 1 và master được vẽ đúng như đã lắp, theo ảnh chụp ngày 27/11/2026. MSB-LA-01 là mặt trước hai tấm lắp. MSB-LA-02 là bảng vật tư chia theo phần =MSB, =T1, =CR và bảng ngân sách dòng của nguồn 5 V U0. Master và bốn đèn báo H1–H4 được ghi rõ là chưa lắp."

**Câu thuyết phục:** "Thợ điện cầm bộ bản vẽ này là thi công được, không phải đoán."

---

## 11. Demo mô hình 3D (1,5 phút) – slide 20, mô hình 3D

**Làm:**
1. Bấm **Building & MSB**: thấy tòa nhà, tủ tổng, hai tầng và phòng kỹ thuật.
2. Bấm **Trip MSB Q0**:
   - đèn các tầng tắt;
   - thẻ `main-cabinet` báo "Q0 tripped" ngay, điện áp lưới vẫn hiển thị;
   - các tủ tầng chuyển offline.
3. Bật lại Q0, chuyển sang **Inside cabinet**, bấm **Overload cooling branch**:
   - PZEM0 và tủ tổng báo quá dòng;
   - Q2 nhảy;
   - công suất tủ giảm khoảng 105 W trong khi A5 vẫn báo K1 hút.
4. SA = MAN rồi bấm E-STOP: mọi contactor nhả.

**Nói khi làm:** "Đây là logic đúng theo bản vẽ DK-02/03. Số liệu lấy từ bảng tính. Mô hình 3D thể hiện tòa nhà thật, Q0 có tiếp điểm iOF, iSD nên báo trip ngay. Trên bảng mô hình chưa lắp iOF, iSD và PZEM0 lấy áp sau Q0, nên Q0 nhảy thì web báo tủ tổng mất kết nối sau 60 giây."

---

## 12. Chốt và hạn chế trung thực (1 phút) – slide 21–22

**Nói:**
"Chúng em tự nhận các điểm sẽ hoàn thiện:
1. Đo thực tế công suất sò và hệ số công suất của nguồn tổ ong U5 (hiện đang giả định 138 W/sò, PF 0,6) để chỉnh ngưỡng.
2. Đưa vị trí công tắc SA (MAN/AUTO) về ESP32 bằng một kênh opto nữa.
3. Đo RSSI LoRa qua các sàn bê tông, đối chiếu PZEM với ampe kìm, lấy Ik thật tại tủ tổng.
4. Kẹp tiếp điểm iOF, iSD vào Q0 để báo trip dưới 1 giây thay cho cảnh báo mất kết nối 60 giây; chạy HTTPS khi đưa server ra Internet.
5. Tòa nhà nhiều tầng hơn thì master hỏi vòng từng node để tránh đụng độ.

Sản phẩm của chúng em giám sát được cả tòa nhà, điều khiển được tải ở tủ tầng, và an toàn ngay cả khi mất mạng. Chúng em xin cảm ơn thầy cô và rất mong nhận câu hỏi."

---

## Phụ lục A – 13 câu dễ bị hỏi nhất (trả lời 1–2 câu)

| # | Câu hỏi | Trả lời ngắn |
|---|---|---|
| 1 | Sao tủ 2 chỉ một PZEM? | Giám sát tủ điện tòa nhà cần biết tổng tủ. Biết nhánh nào chạy thì dùng opto A5 rẻ hơn. Công suất từng nhánh suy ra từ bước nhảy công suất tổng. Cần đo nhánh thì gắn thêm PZEM chung bus. |
| 2 | Tổng tòa nhà có bằng tổng các tầng? | Gần bằng. MSB = các tầng + tải khác + tổn hao cáp. Hiệu số tăng bất thường là dấu hiệu rò điện hoặc tải lạ. |
| 3 | Sao không cắt cầu dao tổng Q0 từ web? | Bệnh viện có phòng mổ, thang máy. Cắt cả tòa nhà phải làm tại chỗ, theo quy trình. Tủ tổng chỉ giám sát: PZEM0 và trạng thái Q0. |
| 4 | Q0 nhảy thì web biết thế nào? | Nguồn 5 V U0 lấy trước Q0 nên node và master vẫn chạy. PZEM0 sau Q0 mất áp, không trả lời, web báo tủ tổng mất kết nối sau 60 s – đó là cảnh báo Q0 nhảy trên mô hình. Tòa nhà thật thêm iOF/iSD (GPIO32/33 đã có trong firmware) để báo dưới 1 s. |
| 5 | Sò TEC là gì? | Bơm nhiệt điện theo hiệu ứng Peltier. Cấp dòng DC thì nhiệt chuyển từ mặt lạnh sang mặt nóng. Mặt nóng phải tản nhiệt tốt, không thì sò hỏng. |
| 6 | Vì sao LoRa mà không phải WiFi? | Tủ xa, cách nhiều sàn bê tông. LoRa 434 MHz đi xa, xuyên tốt, dữ liệu nhỏ. Không phụ thuộc router từng tầng. |
| 7 | Vì sao bỏ PLC và biến tần? | Tải chỉ chạy/dừng ở tốc độ cố định. Contactor và relay là đủ, rẻ, dễ sửa. Đổi lại không có khởi động mềm. |
| 8 | Vì sao có relay trung gian 24 V? | Hai cấp cách ly giữa mạch điện tử và mạch 220 V. Tiếp điểm MY4N hợp đóng cuộn contactor. |
| 9 | Mất mạng thì sao? | Tại tủ vẫn chạy MAN. Master giữ 16 mẫu chờ gửi. Sau 120 s, node tầng 2 nhả relay AUTO. |
| 10 | Đổi WiFi có phải nạp lại code? | Không. Master nhớ 6 mạng, tự phát WiFi cài đặt khi không vào được mạng nào, và tự tìm server qua UDP 4210. Các node không dùng WiFi. |
| 11 | Chọn nguồn tủ thế nào? | Theo tổng dòng tải DC, giữ tải ≤ 80 %. U3 12 V 4,5 A tải ≈ 2 A (44 %), U2 24 V 1,5 A ≈ 58 % (KA1, KA2 + driver cửa gió). |
| 12 | Lệnh có bị giả mạo được không? | Mọi khung ESP-NOW và LoRa có HMAC-SHA256 8 byte bằng khóa riêng từng node, kèm phiên và số thứ tự nên không phát lại được; người dùng phải đăng nhập. Hạn chế: trong LAN dùng HTTP. |
| 13 | Sao bản vẽ tủ tổng không có SPD, iOF/iSD, aptomat lộ? | Bản vẽ vẽ đúng bảng mô hình đã lắp. Tủ tổng tòa nhà thật thêm SPD Type 2, iOF/iSD trên Q0, aptomat từng lộ và chọn cáp – nằm trong bảng tính và phiên bản thiết kế tòa nhà trước (v4). |

## Phụ lục B – Mỗi tờ bản vẽ một câu (ôn nhanh)

| Tờ | Một câu để nói |
|---|---|
| SYS-01 | Sơ đồ hệ thống tòa nhà: Q0 ở MSB → Q1 C10 tầng 1, X0:4/5 → RCBO C16 tầng 2; node 1, node 2 ESP-NOW, node 3 LoRa về master ở phòng kỹ thuật; mỗi node 5 s. |
| SYS-02 | Tiêu chuẩn áp dụng, vật liệu chính và tiêu chí thiết kế của cả tòa nhà (SPD, IEC 60364-7-710 chỉ cho tòa nhà thật). |
| CR-01 / CR-02 | Kiến trúc dữ liệu của mô hình (node → master → router → server → Firebase → web) và đấu master trên breadboard: ESP32 (chưa lắp) + E32 + AMS1117, 5 V từ U0. |
| MSB-DK-01 | Phần tủ tổng của bảng mô hình: X0:1–3 → U0 5 V (trước QF0) → MCCB QF0 3P 40 A → RCCB Q0 4P 40A 30 mA (cầu dao tổng T1 + T2) → CT0/PZEM0 → X0:7/8 tầng 1, X0:4/5 tầng 2 (PE tủ 2 vào thẳng thanh PE). |
| MSB-KN-01 | Node 1 (ESP32 phía trên, ESP-NOW): PZEM0 UART1; GPIO32/27 nối cầu J1/J2 xuống GND, GPIO33 để hở (mô hình không có iOF/iSD/SPD); Q0 nhảy → offline sau 60 s. |
| MSB-LA-01/02 | Mặt trước bảng mô hình (=MSB, =T1, =CR, theo ảnh 27/11/2026), bảng vật tư và ngân sách dòng nguồn 5 V U0. |
| T2-CH-01 | Ống gió RTU: gió tươi → cửa gió Y1 → lọc thô → lọc túi → dàn lạnh → quạt hút M5. |
| T2-CH-02 | Cơ cấu cửa gió Y1 (curoa, SQ1/SQ2), hai vòng nước của sò TEC, trình tự vận hành. |
| T2-CH-03 | Sơ đồ một sợi: Q0 → CT0/PZEM0 (cả tủ) → các nhánh aptomat → contactor → tải. |
| T2-CH-04 | Sơ đồ đi dây dạng hình ảnh: MCB, contactor, nguồn 12 V, bơm, sò TEC, quạt. |
| T2-CH-05 | Kiến trúc giám sát tòa nhà: các tầng, tủ tổng, phòng kỹ thuật, master → server → web. |
| T2-DK-01 | Mạch động lực tủ tầng 2: Q0 RCBO C16 30 mA, CT0/PZEM0, F6, Q1–Q3, K1, K2, U2, U3, F1–F5; F7 → U5 nguồn sò (sò đấu thẳng vào U5). |
| T2-DK-02 | Mạch điều khiển 220 V: E-stop S0, SA MAN/AUTO, tự giữ K 13-14, AUTO qua KA 9-5, opto A5. |
| T2-DK-03 | Relay trung gian: ESP32 → relay 5 V → cuộn MY4N 24 V → tiếp điểm vào mạch 220 V. |
| T2-DK-04 | Bảng cầu đấu X0/X1/X2/X3 và I/O của node. |
| T2-DK-05 | Tiêu chuẩn áp dụng và kiểm tra trước khi đóng điện. |
| T2-KN-01 | Node ESP32: PZEM0 trên UART1, E32 trên UART2, relay GPIO18/19, A5 vào GPIO34/35, A4988 cho cửa gió. |
| T2-LA-01…04 | Bố trí vỏ tủ 550×650, đi dây trong máng kèm bảng danh sách dây, bảng vật tư. |
| T2-WR | Sơ đồ đấu nối: mỗi đầu cốt ghi số dây và nơi nối tới. |
| T2-FP | Mặt cửa tủ: đèn, nút, công tắc SA, tọa độ khoan lỗ. |
| T1-DK / T1-KN | Tủ tầng 1 (phần dưới bảng mô hình): sau Q0 → Q1 MCB 1P C10, PZEM1, node 2 ESP-NOW, relay 4 kênh → đèn báo H1–H4 (đèn 1, 2, quạt 1, 2), nút nhấn giữ SW1–SW4. |
| B-01…B-05 | Tòa nhà PVI: mặt bằng, điều khiển tòa nhà, giám sát ACB (giữ nội dung bản gốc). |
