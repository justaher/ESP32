# Câu hỏi về NHIỆT và GIÁM SÁT – có trả lời

> Tập câu hỏi lọc riêng theo hai chủ đề hội đồng dễ xoáy vào: **nhiệt** (sò Peltier, tản nhiệt, nước lạnh, nhiệt trong tủ) và **giám sát** (đo, truyền, cảnh báo). Mỗi phần gồm hai loại: câu hỏi về **dự án** và câu hỏi về **kiến thức môn học** liên quan.
> Ký hiệu: ✔ = đúng với thiết kế hiện tại · ⚠ = điểm yếu, nên tự nói ra trước · ≈ = số ước tính, cần đo lại trên thiết bị thật.
> Số liệu lấy từ `Tinh_toan/`, `master_config.h`, datasheet trong `Tai_lieu_thiet_bi/` và bản vẽ T2-CH, T2-DK. Câu hỏi chung về điện, truyền thông và phần mềm xem thêm [THUYET_MINH_BAO_VE.md](THUYET_MINH_BAO_VE.md), mục 7.

**Câu quan trọng nhất cần nói thật:** hệ thống hiện **chưa có cảm biến nhiệt độ**. Nhiệt được giám sát **gián tiếp** qua dòng và công suất của bơm và quạt. Backend đã sẵn trường `temperature` và ngưỡng `maxTemperature` (mặc định 70 °C) nên chỉ cần gắn cảm biến vào node (xem câu N12).

---

## Phần A – Nhiệt: câu hỏi về dự án

**N1. Sò Peltier hoạt động thế nào?**
Sò là nhiều cặp bán dẫn loại N và P mắc nối tiếp về điện, song song về nhiệt, kẹp giữa hai tấm gốm. Cho dòng một chiều đi qua thì hạt tải điện mang nhiệt từ mặt này sang mặt kia (hiệu ứng Peltier): một mặt lạnh, một mặt nóng. Đảo cực nguồn thì đảo hai mặt. Hiện tượng ngược lại, khi hai mặt có chênh lệch nhiệt độ thì sinh ra điện áp, là hiệu ứng Seebeck.

**N2. Thông số sò thế nào? Sò trên bản vẽ là loại nào?**
Theo datasheet TEC1-12706 (Hebei) với mặt nóng 25 °C / 50 °C: Qmax 50 / 57 W, ΔTmax 66 / 75 °C, Imax 6,4 A, Vmax 14,4 / 16,4 V, điện trở 1,98 / 2,30 Ω.
⚠ Bản vẽ đang ghi TEC1-12715 (Imax khoảng 15 A). Cần đọc mã in trên sò thật trước khi bảo vệ. Nếu là 12706 thì sửa T2-CH-02/03/04, T2-DK-01 và bảng tính. Sò lấy điện từ nguồn tổ ong U5 12V 30A (đầu vào cấp từ K1 qua F7 6A), nên mã sò ảnh hưởng tới tải U5 (đang tính 2 × 11,5 A = 23 A, 77 %) và ngưỡng tủ 2 – phải đọc mã thật rồi chỉnh bảng tính.

**N3. Vì sao mặt nóng phải tản tốt? Nhiệt mặt nóng là bao nhiêu?**
Nhiệt mặt nóng: Qh = Qc + P_điện. Sò hiệu suất thấp (COP thường chỉ 0,3–0,7), nên mặt nóng phải thải nhiều hơn cả công suất điện cấp vào.
≈ Ví dụ một sò 12706 ở 12 V ăn khoảng 50–60 W điện và hút được khoảng 20–30 W ở mặt lạnh, thì mặt nóng phải thải khoảng 80–90 W.
Nếu tản kém, mặt nóng nóng lên, ΔT tăng thì Qc giảm. Nhiệt Joule I²R bên trong sò cũng chảy về mặt lạnh. Kết quả: sò hết làm lạnh, rồi quá nhiệt và hỏng mối hàn. Vì vậy dự án gắn tản nhôm kèm quạt M3, M4 (220 V, 38 W) trên mặt nóng.

**N4. Tản nhiệt cần nhiệt trở bao nhiêu?**
Công thức: R_th ≤ (T_h,max − T_môi trường) / Qh.
≈ Muốn mặt nóng ≤ 50 °C khi phòng 30 °C và Qh ≈ 90 W thì R_th ≤ 20 / 90 ≈ 0,22 K/W. Tản thụ động không đạt được mức này nên phải có quạt cưỡng bức. Đó là lý do quạt tản M3, M4 đóng cùng K1 với bơm.

**N5. Nếu quạt tản hỏng mà sò vẫn chạy thì sao?**
Đã xử lý bằng phần cứng (T2-DK-01, T2-CH-06):
- Đầu vào 220 V của nguồn sò U5 lấy **sau K1** (qua F7 6A, X1:11/12, cáp W19): K1 nhả thì sò mất điện cùng lúc với bơm và quạt tản.
- Mỗi sò đấu thẳng vào một cặp +V / –V của U5 (dây sò 2 × 2,5 mm², ngắn); mỗi tản nóng có quạt riêng M3, M4. Khi chạy thử trên bàn (T2-CH-08) tản không quá nhiệt.
- Không có công tắc nhiệt và cầu chì riêng cho sò (thiết bị thực tế không có); bảo vệ quá dòng phía 220 V là F7 6A, phía 12 V là mạch bảo vệ quá dòng / ngắn mạch có sẵn của U5.
Phần mềm hỗ trợ thêm: K1 hút (A5 báo) mà công suất cả tủ (PZEM0) thấp hơn bình thường khoảng 0,2 A / 40 W → quạt tản có thể đã chết. Có thể đặt ngưỡng công suất thấp để cảnh báo. Đây là ngưỡng đề xuất, chưa cài.

**N6. Hai vòng nước hoạt động ra sao?** (T2-CH-02)
Có một bể nước lạnh chung.
- Bơm M1 tuần hoàn nước bể qua khối nước gắn mặt lạnh của sò, để làm lạnh bể.
- Bơm M2 đưa nước lạnh từ bể qua dàn lạnh (COOLING COIL) trong ống gió. Gió đi qua dàn thì nhả nhiệt cho nước, nước ấm lại về bể.

Đây là mô hình thu nhỏ của hệ chiller – AHU: sò đóng vai máy làm lạnh nước, dàn lạnh và quạt M5 đóng vai AHU.

**N7. Bơm 12 W thì lưu lượng và nhiệt mang đi bao nhiêu?**
Công thức: Q = ṁ·c·ΔT (nước c ≈ 4,18 kJ/kg·K).
≈ Ví dụ lưu lượng 2 L/phút (≈ 0,033 kg/s) với nước tăng 2 °C qua dàn thì mang được ≈ 0,033 × 4180 × 2 ≈ 280 W, dư nhiều so với vài chục W lạnh mà sò tạo ra.
Vì vậy giới hạn của hệ là **công suất lạnh của sò**, không phải bơm. Lưu lượng thật chưa đo; con số 2 L/phút chỉ là giả định để minh họa.

**N8. Hệ làm lạnh được bao nhiêu? Có làm mát được phòng không?**
Thành thật: không, mô hình làm lạnh được vài chục W, chỉ để minh họa nguyên lý. Một điều hòa phòng nhỏ có công suất lạnh khoảng 2,6 kW (9 000 BTU/h). Mục tiêu đề tài là **giám sát và điều khiển tủ điện** cho hệ thống này. Thay sò bằng chiller thật thì phần tủ và giám sát giữ nguyên, chỉ đổi contactor theo công suất.

**N9. Gió ẩm qua dàn lạnh có đọng sương không?**
Có, nếu bề mặt dàn lạnh thấp hơn nhiệt độ điểm sương của không khí. Ví dụ 30 °C, độ ẩm 70 % thì điểm sương khoảng 24 °C. Nước ngưng cần khay hứng và ống xả. Đây là phần cơ khí của RTU gốc, ngoài phạm vi tủ điện. Nước ngưng là lý do nữa để có RCCB 30 mA và đặt tủ cách xa dàn lạnh.

**N10. Vì sao cửa gió phải mở trước khi quạt hút chạy?**
Quạt chạy khi cửa đóng thì hút vào khoảng kín: lưu lượng gió gần bằng 0, quạt làm việc ở điểm áp cao, và dàn lạnh không trao đổi nhiệt được. Node chỉ đóng KA2 sau khi công tắc hành trình SQ1 báo cửa đã mở. Khi tắt, node nhả KA2 trước, 5 s sau mới đóng cửa. Cửa không tới công tắc sau 1,5 lần hành trình thì node báo LỖI và không cho quạt chạy ở AUTO.
Cơ cấu: motor bước NEMA17 + curoa 60T:20T (tỉ số 3:1). Cửa quay 90° ứng với 150 bước, mô-men ≈ 1,2 N·m.

**N11. Nhiệt trong tủ điện thì sao? Có cần quạt tủ không?**
Nhiệt sinh ra trong tủ gồm: tổn hao hai nguồn DIN (hiệu suất khoảng 85–88 %, tải nhẹ), cuộn hút K1, K2, cuộn MY4N, PZEM0, opto A5, ESP32 và E32.
≈ Tổng khoảng 15 W.
Vỏ 550 × 650 mm, nếu sâu khoảng 200 mm thì diện tích tản hiệu dụng khoảng 1 m². Với hệ số tản tự nhiên k ≈ 5,5 W/m²·K: ΔT ≈ P / (k·A) ≈ 15 / 5,5 ≈ 3 K.
Kết luận: không cần quạt tủ. Phương pháp này là phương pháp ước tính độ tăng nhiệt trong IEC 60890 / TCVN 7994-1 (IEC 61439). Hai nguồn chạy ở 44 % và 63 % tải nên còn xa vùng phải giảm tải theo nhiệt độ.

**N12. Muốn đo nhiệt độ thật thì làm thế nào?**
Chưa làm. Phương án đã chuẩn bị:
- Gắn DS18B20 (1-Wire, chống nước) vào bể nước và tản nóng, hoặc dùng NTC 10 k qua ADC.
- Mỗi cảm biến chỉ tốn 1 GPIO của node; các DS18B20 dùng chung một dây.
- Phía server đã có sẵn: backend nhận trường `temperature` (khoảng −50…200 °C) và cảnh báo khi vượt `maxTemperature` (mặc định 70 °C, sửa được trên web).
- Khi đó có thể làm điều khiển ON/OFF có trễ (câu N16): ví dụ bể dưới 10 °C thì tắt sò, trên 14 °C thì bật lại.

---

## Phần B – Nhiệt: kiến thức môn học có thể bị hỏi

**N13. Ba phương thức truyền nhiệt? Trong dự án ở đâu?**
- **Dẫn nhiệt** (định luật Fourier, q = −k·dT/dx): từ mối bán dẫn qua gốm, keo tản nhiệt, vào đế nhôm.
- **Đối lưu** (định luật Newton, Q = h·A·ΔT): cưỡng bức ở quạt tản và ở dàn lạnh – gió; tự nhiên ở vỏ tủ.
- **Bức xạ** (Stefan–Boltzmann): nhỏ ở nhiệt độ này, thường bỏ qua.

**N14. Vì sao phải bôi keo tản nhiệt?**
Hai bề mặt kim loại chỉ tiếp xúc ở các đỉnh nhám; khe hở chứa không khí dẫn nhiệt rất kém. Keo lấp khe hở và giảm nhiệt trở tiếp xúc. Với sò, chỉ vài độ chênh ở lớp tiếp xúc đã làm giảm rõ công suất lạnh.

**N15. COP là gì? Vì sao Peltier kém hơn máy nén?**
COP = Q_lạnh / P_điện. Máy nén hơi thường đạt COP 3–4, còn Peltier chỉ khoảng 0,3–0,7. Bù lại, Peltier không có chi tiết chuyển động, không dùng môi chất lạnh, nhỏ gọn và điều chỉnh được bằng dòng điện, nên hợp cho mô hình thí nghiệm. Sò đạt COP tốt nhất ở dòng thấp hơn Imax; chạy ở Imax cho Qc lớn nhất nhưng COP kém.

**N16. Điều khiển nhiệt độ ON/OFF và PID khác nhau thế nào?**
- **ON/OFF có vùng trễ (hysteresis):** bật khi T > T_đặt + Δ, tắt khi T < T_đặt − Δ. Vùng trễ tránh contactor đóng cắt liên tục làm mòn tiếp điểm. Cách này hợp với contactor, tức đúng kiểu đóng cắt trong dự án.
- **PID:** cần cơ cấu điều chỉnh liên tục, ví dụ PWM qua MOSFET cho sò, hoặc biến tần cho bơm. Contactor không làm được việc này.

Hiện tại dự án là điều khiển tay hoặc từ xa, chưa có vòng kín theo nhiệt độ (nêu ở mục hướng phát triển).

**N17. Nhiệt ảnh hưởng tới thiết bị điện thế nào?**
- Dây dẫn: khả năng tải dòng Iz giảm khi nhiệt độ môi trường cao hoặc nhiều dây trong máng (hệ số hiệu chỉnh trong TCVN 7447-5-52).
- MCB: đặc tính nhiệt (lưỡng kim) cắt sớm hơn khi tủ nóng.
- Nguồn xung: phải giảm tải theo đường cong nhiệt độ.
- Cách điện: lão hóa nhanh theo nhiệt (quy tắc gần đúng: tăng 10 °C thì tuổi thọ giảm một nửa).

Trong dự án, dòng nhánh nhỏ (0,64 A và 0,33 A) so với dây và MCB C10, nên dư rất nhiều.

**N18. Nhiệt Joule trên dây và trên tiếp điểm?**
P = I²·R. Tiếp điểm contactor hay đầu cốt bắt lỏng có điện trở tiếp xúc lớn, sinh điểm nóng và có thể gây cháy. Đó là lý do bước 1 trong kiểm tra TCVN 7447-6 là siết lại đầu cốt. Ở nhà máy, người ta còn chụp ảnh nhiệt tủ điện. Đây là một hướng mở rộng của giám sát: cảm biến nhiệt tại thanh cái.

---

## Phần C – Giám sát: câu hỏi về dự án

**G1. Hệ giám sát những đại lượng nào?**
U, I, P, kWh, f và cosφ cho từng nhánh: tủ 1 có 1 nhánh, tủ 2 có 2 nhánh. Ngoài ra còn trạng thái relay hoặc lệnh AUTO, trạng thái cửa gió (MỞ / ĐÓNG / LỖI), và tình trạng online/offline của từng thiết bị.
Chu kỳ: tủ 2 gửi mỗi 5 s qua LoRa, tủ 1 mỗi 10 s qua ESP-NOW.

**G2. Vì sao không đo nhiệt độ hay lưu lượng nước, chỉ đo điện?**
Đề tài là **giám sát tủ điện**, và đại lượng điện đã phản ánh tình trạng tải:
- bơm chạy khô hoặc nghẹt thì dòng thay đổi;
- quạt kẹt hoặc đứt thì dòng thay đổi;
- contactor không hút thì dòng bằng 0.

Đo trực tiếp nhiệt độ là bước mở rộng tiếp theo (câu N12).

**G3. Ngưỡng cảnh báo đặt bao nhiêu? Vì sao?**
Mỗi tủ một đồng hồ, nên mỗi tủ một ngưỡng = 1,25 × tải dự kiến (bảng tính):
| Thiết bị web | Dòng/công suất dự kiến | Ngưỡng (`master_config.h`) |
|---|---|---|
| Tủ tầng 2 `cabinet-2-mcb-01` (làm lạnh ≈ 429 W gồm 2 sò qua U5 + quạt hút M5 ≈ 60 W giả định + điều khiển) | ≈ 3,54 A / 514 W | 4,5 A / 650 W |
| Tủ tầng 1 `esp32-node-01` | ≈ 0,75 A / 140 W | 0,95 A / 180 W |
| Tủ tổng `main-cabinet` (cả tòa nhà) | ≈ 4,32 A / 657 W | 5,4 A / 830 W |

Nguyên tắc: ngưỡng thấp hơn nhiều so với aptomat (C10, C16, MCCB QF0 40 A ở tủ tổng), để web báo quá dòng **trước khi** aptomat cắt; sẽ chỉnh lại sau khi đo thực tế. Thiết bị đã đăng ký trên Firestore phải sửa ngưỡng trên web (hoặc `scripts/rename-device.js`).

**G4. Có những loại cảnh báo nào? Xử lý sự cố ra sao?**
- Điện áp ngoài ngưỡng min/max.
- Dòng vượt `maxCurrent`.
- Nhiệt độ vượt ngưỡng (khi có cảm biến).
- Mất kết nối quá 60 s.
- Gián đoạn dữ liệu quá 15 phút.
- PZEM bị reset bộ đếm.
- Bước nhảy điện năng vô lý (`ENERGY_JUMP`).

Mỗi sự cố có vòng đời: mở → tự ghi "đã hồi phục" khi thông số về bình thường → người vận hành ghi chú xử lý mới đóng được.

**G5. Làm sao biết tải chạy thật hay chỉ là có lệnh?**
Web hiển thị cả hai: lệnh (trạng thái relay) và dòng điện đo thật. Có lệnh BẬT mà dòng ≈ 0 thì nghĩa là một trong các trường hợp sau:
- SA đang ở MAN;
- đã nhấn dừng khẩn;
- MCB nhánh đã nhảy;
- contactor hoặc relay hỏng.

Hướng phát triển: đưa tiếp điểm phụ contactor về node qua opto (KA3, KA4 không lắp).

**G6. Điện năng tính như thế nào? Mất gói có mất điện năng không?**
PZEM có bộ đếm kWh tích lũy. Server lấy hiệu ΔE = E(n) − E(n−1), nên mất một gói thì gói sau vẫn bù lại. Các trường hợp đặc biệt:
- vắt qua nửa đêm: chia ΔE cho hai ngày theo tỷ lệ thời gian;
- khoảng trống > 15 phút: không cộng, ghi sự cố;
- ΔE < 0: lấy mốc mới.

Mẫu trùng (cùng `sampleId`) bị bỏ, nên gửi lại không bị cộng hai lần.

**G7. cosφ nhánh làm lạnh có thể thấp, vì sao?**
U3 là nguồn xung công suất nhỏ, không có mạch PFC. Nó lấy dòng dạng xung nhọn ở đỉnh điện áp, nên hệ số công suất thấp do méo dạng dòng, không phải do lệch pha. PZEM tính PF = P / (U·I) nên ghi nhận PF thấp. Đây là hiện tượng đúng, không phải lỗi đo. Quạt M3, M4 là tải cảm, cũng làm PF dưới 1.
≈ Giá trị cụ thể cần đo thực tế.

**G8. PZEM đặt ở đâu? Vì sao?**
Mỗi tủ **một PZEM đo tổng tủ** (góp ý của thầy). Tủ tầng 2: CT0 trên dây L ngay sau RCBO Q0, trước thanh cái; áp lấy qua F6 1A (T2-DK-01, T2-CH-03). Tủ tổng: áp lấy **trước** Q0 (RCCB), CT **sau** Q0 (MSB-DK-01). Đặt như vậy thì:
- đo được toàn bộ năng lượng của tủ, kể cả tổn hao nguồn U3 và mạch điều khiển;
- tắt một nhánh thì công suất tủ giảm đúng bằng nhánh đó;
- muốn biết contactor nào chạy: opto A5 đọc điện áp cuộn K1/K2 (GPIO34/35);
- K1 hút mà công suất không tăng ≈ 105 W → MCB Q2 nhảy hoặc tải hỏng;
- tủ tổng: Q0 cắt vẫn thấy điện áp lưới, nên phân biệt "Q0 cắt" với "mất điện lưới".

**G9. Muốn đo thêm từng nhánh thì sao? Nhiều PZEM chung UART có tranh chấp không?**
Không tranh chấp. Modbus-RTU là kiểu master – slave: ESP32 hỏi lần lượt từng địa chỉ (0x01, 0x02, …), mỗi lúc chỉ một PZEM trả lời. Hiện mỗi tủ chỉ có 1 PZEM nên dùng địa chỉ chung 0xF8, không phải đặt địa chỉ; nếu thêm PZEM nhánh thì đặt địa chỉ riêng một lần.

**G10. Số đo có chính xác không? Đã kiểm chứng chưa?**
Nhà sản xuất công bố PZEM-004T v3 sai số khoảng 0,5 %. Ở dòng rất nhỏ, sai số tương đối lớn hơn: tủ tầng 2 chỉ khoảng 1,2 A, tủ tổng mô hình chỉ khoảng 2 A trên dải 100 A.
⚠ Chưa đối chiếu với ampe kìm trên thiết bị thật (mục 9 trong thuyết minh, bước 12). Khi nghiệm thu, so với ampe kìm và đồng hồ vạn năng; mong đợi sai lệch vài %.
PZEM **không phải công tơ tính tiền** (TCVN 7589-21); nó dùng để giám sát và theo dõi xu hướng.

**G11. Mất mạng thì giám sát ra sao?**
- Master giữ tối đa 16 mẫu, thử lại mỗi 5 s; hàng đợi đầy thì bỏ mẫu cũ nhất.
- Web báo thiết bị offline sau 60 s.
- Node tủ 2 mất master quá 120 s thì nhả relay AUTO và đóng cửa gió (fail-safe).
- Tại tủ, MAN và dừng khẩn vẫn hoạt động bình thường.

**G12. Một gói LoRa chiếm kênh bao lâu? Kênh có bị nghẽn không?**
≈ Gói 42 byte ở 2,4 kbps mất khoảng 0,2–0,3 s. Mỗi chu kỳ 5 s có 2 gói đo và 2 ACK, tức kênh bận khoảng 20 %. Muốn thêm nhiều node thì chuyển sang hỏi vòng (master hỏi lần lượt từng node). Số liệu cần đo lại.

---

## Phần D – Giám sát: kiến thức môn học có thể bị hỏi

**G13. Giá trị hiệu dụng (RMS) và công suất được tính thế nào?** *(Đo lường điện)*
PZEM lấy mẫu u(t) và i(t) nhiều lần trong mỗi chu kỳ, rồi tính:
- U_rms = √(trung bình u²), I_rms = √(trung bình i²);
- công suất tác dụng P = trung bình (u·i);
- công suất biểu kiến S = U_rms·I_rms;
- PF = P / S.

Cách tính này đúng cả khi dòng méo dạng (xem G7). Điện năng E = ∫P dt, tức cộng dồn P theo thời gian.

**G14. Biến dòng CT hoạt động thế nào? Vì sao không được hở mạch thứ cấp?** *(Đo lường, Máy điện)*
CT là máy biến áp có sơ cấp 1 vòng (chính dây pha luồn qua lõi) và thứ cấp nhiều vòng, nên I₂ = I₁ / n. CT kiểu dòng ra, nếu hở mạch thứ cấp khi đang có dòng thì sinh điện áp rất cao, nguy hiểm và làm bão hòa lõi. CT của PZEM luôn nối với điện trở tải trong module. Ưu điểm của CT kẹp: cách ly và không phải cắt dây.

**G15. Định lý lấy mẫu Nyquist liên quan gì?** *(Xử lý tín hiệu, Đo lường)*
Tần số lấy mẫu phải lớn hơn 2 lần tần số cao nhất cần đo. Lưới 50 Hz có hài, nên PZEM lấy mẫu ở tần số cao bên trong chip đo. Ngược lại, chu kỳ gửi 5–10 s của dự án là **chu kỳ báo cáo**, không phải chu kỳ lấy mẫu. Vì vậy hệ không thấy được quá độ ngắn như dòng khởi động; đó là việc của bảo vệ (MCB), không phải của giám sát.

**G16. Khung Modbus-RTU gồm những gì?** *(Mạng truyền thông công nghiệp)*
Khung gồm: địa chỉ (1 byte) | mã hàm (1 byte; PZEM dùng 0x04 để đọc thanh ghi input) | dữ liệu | CRC-16 (2 byte). Các khung cách nhau ít nhất 3,5 ký tự im lặng. Tốc độ 9600 baud, 8N1. Sai CRC thì bỏ khung. Đây là mô hình master – slave nên không có đụng độ.

**G17. LoRa vì sao đi xa? Suy hao đường truyền tính thế nào?** *(Truyền thông vô tuyến)*
- **Điều chế:** LoRa dùng điều chế trải phổ chirp (CSS). Nhờ đó máy thu giải được tín hiệu thấp hơn nền nhiễu, nên độ nhạy thu rất cao.
- **Suy hao không gian tự do:** FSPL(dB) = 20·log d(km) + 20·log f(MHz) + 32,44. Ở 100 m: tần số 434 MHz suy hao ≈ 65 dB, tần số 2,4 GHz suy hao ≈ 80 dB.
- **So sánh:** cùng khoảng cách, 434 MHz chịu suy hao ít hơn khoảng 15 dB. Bước sóng dài hơn (≈ 69 cm so với 12,5 cm) cũng giúp nhiễu xạ qua vật cản tốt hơn.
- **Quỹ đường truyền:** công suất phát 20 dBm trừ độ nhạy thu. Phần dư gọi là dự trữ (link margin) và phải đo bằng RSSI tại hiện trường.

**G18. ESP-NOW khác WiFi thường thế nào?** *(Mạng máy tính, IoT)*
- ESP-NOW gửi thẳng bằng khung quản lý 802.11 (action frame) từ MAC tới MAC.
- Không cần kết nối vào router, không có DHCP hay TCP/IP, nên trễ chỉ vài ms.
- Dữ liệu tối đa 250 byte mỗi gói, có mã hóa CCMP bằng khóa PMK/LMK.
- Hạn chế: phải cùng kênh với router của master, nên slave tự dò kênh 1–13.

**G19. Giao thức đảm bảo tin cậy dùng những kỹ thuật nào?** *(Mạng truyền thông)*
- **ACK và gửi lại** (kiểu stop-and-wait): chờ 1,2 s, gửi tối đa 4 lần.
- **Số thứ tự `seq` + `bootId`:** khử trùng mẫu.
- **Jitter ngẫu nhiên:** giảm đụng độ (tư tưởng giống ALOHA / CSMA).
- **Lệnh có hạn 30 s:** web báo lỗi sau 35 s nếu không có xác nhận.
- **HMAC:** toàn vẹn và xác thực gói. CRC chỉ phát hiện lỗi ngẫu nhiên, còn HMAC chống được sửa gói có chủ đích.

**G20. Hệ thống này so với SCADA thế nào?** *(Hệ thống điều khiển giám sát)*
SCADA có các lớp: thiết bị trường (cảm biến, cơ cấu chấp hành) → RTU/PLC → truyền thông → máy chủ và cơ sở dữ liệu lịch sử → HMI. Dự án có đủ các lớp đó ở quy mô nhỏ:
- PZEM, contactor ↔ thiết bị trường;
- node ESP32 ↔ RTU;
- LoRa / ESP-NOW ↔ truyền thông;
- Firestore ↔ historian;
- web React ↔ HMI.

Khác biệt: chưa có chuẩn công nghiệp (OPC UA, IEC 60870-5-104), chưa có dự phòng kép (redundancy), và trễ lệnh tính bằng giây chứ không phải mili-giây.

**G21. Watchdog và fail-safe là gì?** *(Vi xử lý, An toàn máy)*
- **Watchdog:** bộ đếm phần cứng, khởi động lại vi điều khiển nếu chương trình không "cho ăn" đúng hạn, tức là bị treo.
- **Fail-safe:** khi có lỗi thì hệ về trạng thái an toàn.

Trong dự án: relay mất điện thì nhả, mất master 120 s thì nhả, khởi động lại thì relay tắt, dừng khẩn là tiếp điểm thường đóng (đứt dây cũng dừng). Đúng tinh thần IEC 60204-1 và ISO 13850.
⚠ Watchdog phần cứng riêng chưa dùng; đã nêu ở hướng phát triển.

**G22. Vì sao nút dừng khẩn là tiếp điểm thường đóng (NC) nối tiếp?** *(Điều khiển logic, An toàn điện)*
Dùng NC thì đứt dây hoặc tuột đầu cốt cũng tương đương nhấn dừng, tức hỏng về phía an toàn. Nếu dùng NO để "nhấn thì cắt", đứt dây sẽ làm mất chức năng dừng mà không ai biết. Nối tiếp ở đầu mạch thì cắt mọi cuộn hút bất kể MAN hay AUTO, không qua phần mềm (dừng loại 0 theo IEC 60204-1).

**G23. Mạch tự giữ hoạt động thế nào? Vì sao mất điện có lại tải không tự chạy?** *(Khí cụ điện, Điều khiển logic)*
- Nhấn START thì cuộn K có điện và tiếp điểm phụ K 13-14 (song song với START) đóng lại, giữ cuộn K khi thả nút.
- Mất điện thì cuộn nhả, tiếp điểm tự giữ mở. Có điện lại, tải không chạy cho tới khi nhấn START lần nữa.

Đây là chức năng **bảo vệ điện áp thấp / chống tự khởi động lại**. Ở AUTO, node cũng khởi động với relay TẮT để giữ đúng nguyên tắc này.

**G24. Vì sao chọn MCB đặc tính C cho nhánh có nguồn xung?** *(Cung cấp điện, Khí cụ điện)*
- **Đặc tính C:** cắt từ (tức thời) ở 5–10 × In, tức 50–100 A với C10.
- **Lý do:** nguồn xung có dòng nạp tụ lúc đóng điện lớn trong vài ms. Đặc tính B (3–5 × In) dễ cắt nhầm. Cũng vì dòng nạp này mà K1 chọn NXC-16, dư hơn NXC-12.
- **Điều kiện chọn:** Ib ≤ In ≤ Iz. Bảng tính đã kiểm tra cho mọi mạch.

**G25. RCCB / RCBO phát hiện rò điện theo nguyên lý nào?** *(An toàn điện)*
Dây pha và dây trung tính cùng luồn qua một lõi từ. Bình thường dòng đi bằng dòng về, tổng từ thông bằng 0. Khi có rò xuống đất (qua người hoặc vỏ máy), tổng khác 0, cuộn thứ cấp có dòng và rơ le cắt ở ngưỡng 30 mA, dưới ngưỡng gây rung tim. MCB không thấy được dòng rò nhỏ như vậy. Có thể thử bằng nút TEST. RCBO (tủ 1, tủ 2) có thêm phần cắt quá dòng như MCB; RCCB (cầu dao tổng MSB) thì không, nên phía trước MSB phải có aptomat ≤ 40 A.

---

## Thứ tự ưu tiên ôn

1. **Phải thuộc:** N1, N3, N5, N11, G3, G5, G8, G11, G13, G17, G22, G23.
2. **Nên thuộc:** N4, N6, N12, N16, G6, G7, G9, G10, G24, G25.
3. **Đọc qua:** các câu còn lại.

**Ba điều phải tự nói trước khi bị hỏi:**
1. Chưa có cảm biến nhiệt độ; nhiệt được giám sát gián tiếp qua dòng và công suất.
2. Công suất sò (138 W/cái) và hiệu suất / PF của nguồn tổ ong U5 đang là giả định – sẽ đo bằng PZEM0.
3. Số đo chưa đối chiếu với ampe kìm; mã sò 12706 / 12715 cần xác nhận.
