// Thesis defence deck – building cabinet monitoring (ESP-NOW & LoRa)
const pptxgen = require("pptxgenjs");
const { applyTheme } = require("./apply_theme.js");
const path = require("path");

const ROOT = "D:/School/DATN/Giam_sat_tu_dien";
const BV = ROOT + "/Ban_ve";
const OUT = process.argv[2] || ROOT + "/ESP32-main/ESP32/docs/THUYET_TRINH_DATN.pptx";
const P = {
  sys1: BV + "/He_thong/anh_xem_truoc/HTH_SO_DO_HE_THONG_01.png",
  sys2: BV + "/He_thong/anh_xem_truoc/HTH_SO_DO_HE_THONG_02.png",
  msbdk: BV + "/Tu_tong/anh_xem_truoc/TUT_SO_DO_DONG_LUC_01.png",
  msbkn: BV + "/Tu_tong/anh_xem_truoc/TUT_SO_DO_KET_NOI_NODE_01.png",
  msbla2: BV + "/Tu_tong/anh_xem_truoc/TUT_BO_TRI_TU_02.png",
  ch1: BV + "/Tu_2/anh_xem_truoc/TU2_BUONG_LAM_LANH_01.png",
  ch3: BV + "/Tu_2/anh_xem_truoc/TU2_BUONG_LAM_LANH_03.png",
  dk1: BV + "/Tu_2/anh_xem_truoc/TU2_SO_DO_DONG_LUC_DIEU_KHIEN_01.png",
  dk2: BV + "/Tu_2/anh_xem_truoc/TU2_SO_DO_DONG_LUC_DIEU_KHIEN_02.png",
  la1: BV + "/Tu_2/anh_xem_truoc/TU2_BO_TRI_TU_01.png",
  t1dk: BV + "/Tu_1/anh_xem_truoc/TU1_SO_DO_DONG_LUC_DIEU_KHIEN_01.png",
  b3d: path.join(__dirname, "3d_building.png"),
  i3d: path.join(__dirname, "3d_inside.png"),
};
const A3 = 2150 / 1519, SHOT = 528 / 348;

const THEME = {
  name: "DATN Building Monitor",
  headFontFace: "Cambria",
  bodyFontFace: "Calibri",
  colors: { dk1: "1A2228", lt1: "FFFFFF", dk2: "0E2F44", lt2: "EEF3F5",
    accent1: "F2A33A", accent2: "1E8C93", accent3: "C8452C", accent4: "6B7C88", accent5: "3E7CB1", accent6: "8FB339",
    hlink: "1E8C93", folHlink: "6B7C88" },
};
const H = THEME.colors;

const pres = new pptxgen();
pres.layout = "LAYOUT_16x9";
pres.title = "He thong giam sat tu dien toa nha qua ESP-NOW va LoRa";
pres.author = "Nguyen Duc Thang, Dinh Cong Nghia";
pres.theme = { headFontFace: THEME.headFontFace, bodyFontFace: THEME.bodyFontFace };
const C = pres.SchemeColor;

// ---------------------------------------------------------------- layouts
pres.defineSlideMaster({
  title: "DARK_TITLE", background: { color: C.text2 },
  objects: [
    { placeholder: { options: { name: "title", type: "title", x: 0.6, y: 1.25, w: 8.8, h: 1.6, fontSize: 34, bold: true, color: C.background1, valign: "bottom", align: "left", fontFace: THEME.headFontFace }, text: "" } },
    { placeholder: { options: { name: "body", type: "body", x: 0.6, y: 3.05, w: 8.8, h: 1.9, fontSize: 15, color: C.background2, valign: "top" }, text: "" } },
  ],
});
pres.defineSlideMaster({
  title: "SECTION", background: { color: C.text2 },
  objects: [
    { placeholder: { options: { name: "title", type: "title", x: 2.0, y: 1.9, w: 7.4, h: 1.0, fontSize: 36, bold: true, color: C.background1, valign: "middle", align: "left", fontFace: THEME.headFontFace }, text: "" } },
    { placeholder: { options: { name: "body", type: "body", x: 2.0, y: 2.95, w: 7.4, h: 1.0, fontSize: 16, color: C.background2, valign: "top" }, text: "" } },
  ],
});
pres.defineSlideMaster({
  title: "CONTENT", background: { color: C.background1 },
  objects: [
    { placeholder: { options: { name: "title", type: "title", x: 0.5, y: 0.25, w: 9.0, h: 0.7, fontSize: 28, bold: true, color: C.text2, valign: "middle", align: "left", fontFace: THEME.headFontFace }, text: "" } },
    { text: { text: "Giám sát tủ điện tòa nhà qua ESP-NOW & LoRa · N.Đ. Thắng – Đ.C. Nghĩa", options: { x: 0.5, y: 5.28, w: 7.5, h: 0.25, fontSize: 9, color: C.accent4, margin: 0 } } },
  ],
  slideNumber: { x: 9.0, y: 5.25, w: 0.5, h: 0.3, fontSize: 10, color: C.accent4, align: "right" },
});

// ---------------------------------------------------------------- helpers
let objN = 0;
const nm = (s) => `${s}-${++objN}`;
function T(slide, text, o) { slide.addText(text, Object.assign({ isTextBox: true, objectName: nm("text"), fontSize: 14, color: C.text1, valign: "top", margin: 0 }, o)); }
function img(slide, file, x, y, w, ratio, alt) { slide.addImage({ path: file, x, y, w, h: w / ratio, altText: alt, objectName: nm("img") }); }
function frame(slide, x, y, w, h) { slide.addShape(pres.shapes.RECTANGLE, { x, y, w, h, fill: { color: C.background1 }, line: { color: H.lt2, width: 1 }, objectName: nm("frame"), shadow: { type: "outer", color: "000000", opacity: 0.12, blur: 4, offset: 1.5, angle: 90 } }); }
function drawing(slide, file, x, y, w, alt, tag) {
  frame(slide, x - 0.04, y - 0.04, w + 0.08, w / A3 + 0.08);
  img(slide, file, x, y, w, A3, alt);
  if (tag) T(slide, tag, { x, y: y + w / A3 + 0.08, w, h: 0.25, fontSize: 11, color: C.accent4, italic: true });
}
function dot(slide, x, y, n, d = 0.42, fill = C.accent1) {
  slide.addShape(pres.shapes.OVAL, { x, y, w: d, h: d, fill: { color: fill }, line: { color: fill }, objectName: nm("dot") });
  T(slide, String(n), { x, y, w: d, h: d, fontSize: d > 0.5 ? 20 : 15, bold: true, color: C.background1, align: "center", valign: "middle" });
}
function card(slide, x, y, w, h, n, title, body, bodySize = 14) {
  slide.addShape(pres.shapes.ROUNDED_RECTANGLE, { x, y, w, h, rectRadius: 0.08, fill: { color: C.background2 }, line: { color: C.background2 }, objectName: nm("card") });
  dot(slide, x + 0.2, y + 0.2, n);
  T(slide, title, { x: x + 0.75, y: y + 0.2, w: w - 0.95, h: 0.42, fontSize: 16, bold: true, color: C.text2, valign: "middle" });
  T(slide, body, { x: x + 0.2, y: y + 0.75, w: w - 0.4, h: h - 0.9, fontSize: bodySize });
}
function bullets(slide, items, o) {
  slide.addText(items.map((t, i) => {
    const run = typeof t === "string" ? { text: t } : t;
    return { text: run.text, options: Object.assign({ bullet: { indent: 14 }, breakLine: i < items.length - 1, paraSpaceAfter: 6 }, run.options || {}) };
  }), Object.assign({ isTextBox: true, objectName: nm("list"), fontSize: 14, color: C.text1, valign: "top", margin: 0 }, o));
}
function stat(slide, x, y, w, big, small, color = C.accent2) {
  T(slide, big, { x, y, w, h: 0.62, fontSize: 30, bold: true, color, fontFace: THEME.headFontFace });
  T(slide, small, { x, y: y + 0.62, w, h: 0.55, fontSize: 13, color: C.text1 });
}
function flow(slide, x, y, w, h, steps, gap = 0.28, size = 13) {
  const bw = (w - gap * (steps.length - 1)) / steps.length;
  steps.forEach((s, i) => {
    const bx = x + i * (bw + gap);
    slide.addShape(pres.shapes.ROUNDED_RECTANGLE, { x: bx, y, w: bw, h, rectRadius: 0.06, fill: { color: i === steps.length - 1 ? C.accent2 : C.text2 }, line: { color: i === steps.length - 1 ? C.accent2 : C.text2 }, objectName: nm("step") });
    T(slide, s, { x: bx + 0.06, y, w: bw - 0.12, h, fontSize: size, bold: true, color: C.background1, align: "center", valign: "middle" });
    if (i < steps.length - 1) slide.addShape(pres.shapes.RIGHT_ARROW, { x: bx + bw + 0.04, y: y + h / 2 - 0.1, w: gap - 0.08, h: 0.2, fill: { color: C.accent1 }, line: { color: C.accent1 }, objectName: nm("arrow") });
  });
}
let SEC = "Mở đầu";
const content = (title, notes) => { const s = pres.addSlide({ masterName: "CONTENT", sectionTitle: SEC }); s.addText(title, { placeholder: "title" }); if (notes) s.addNotes(notes); return s; };
function section(n, title, sub, notes) {
  SEC = title; pres.addSection({ title });
  const s = pres.addSlide({ masterName: "SECTION", sectionTitle: SEC });
  dot(s, 0.75, 2.05, n, 0.85);
  s.addText(title, { placeholder: "title" }); s.addText(sub, { placeholder: "body" });
  if (notes) s.addNotes(notes);
  return s;
}

// ================================================================ 1. Title
pres.addSection({ title: "Mở đầu" });
{
  const s = pres.addSlide({ masterName: "DARK_TITLE", sectionTitle: SEC });
  T(s, "ĐỒ ÁN TỐT NGHIỆP", { x: 0.6, y: 0.6, w: 8.8, h: 0.4, fontSize: 14, bold: true, color: C.accent1, charSpacing: 3 });
  s.addText("Hệ thống giám sát tủ điện tòa nhà (bệnh viện, khách sạn) qua ESP-NOW và LoRa", { placeholder: "title" });
  s.addText([
    { text: "SVTH: Nguyễn Đức Thắng (22142046) · Đinh Công Nghĩa (22142031)", options: { breakLine: true } },
    { text: "GVHD: PGS.TS. Trần Quang Thọ", options: { breakLine: true } },
    { text: " ", options: { breakLine: true } },
    { text: "Mỗi tầng một tủ · tủ tổng MSB ở cuối trục · dữ liệu về phòng kỹ thuật", options: { color: C.accent1, italic: true } },
  ], { placeholder: "body" });
  s.addNotes("Kính thưa thầy cô, chúng em là Nguyễn Đức Thắng và Đinh Công Nghĩa, xin trình bày đề tài Hệ thống giám sát tủ điện tòa nhà qua ESP-NOW và LoRa. Phần trình bày khoảng 17 phút: vấn đề, hệ thống toàn tòa nhà, từng tủ, an toàn, tính toán – tiêu chuẩn, lắp đặt và demo mô hình 3D.");
}

// ================================================================ 2. Problem
{
  const s = content("Vấn đề của một tòa nhà nhiều tầng",
    "Một bệnh viện hay khách sạn có nhiều tầng; mỗi tầng một tủ điện, tất cả lấy điện từ tủ tổng ở tầng trệt hoặc tầng hầm. Ở bệnh viện, mất điện một tầng có thể là mất điện phòng mổ hay thang máy. Hiện nay muốn biết tủ nào có điện, tầng nào đang dùng bao nhiêu, aptomat tổng có nhảy không thì kỹ thuật viên phải đi tới từng tủ. Quá tải thường chỉ phát hiện khi aptomat đã cắt. BMS/SCADA giải quyết được nhưng đắt, phải đi cáp mạng qua các tầng và tủ cũ không có chỗ lắp.");
  card(s, 0.5, 1.2, 2.85, 2.3, 1, "Đi tới từng tủ", "Muốn biết tủ có điện, tải bao nhiêu, ai vừa bật tắt – phải đi lên từng tầng.");
  card(s, 3.575, 1.2, 2.85, 2.3, 2, "Phát hiện muộn", "Quá tải, cầu dao tổng nhảy chỉ được biết khi đã mất điện – nguy hiểm với phòng mổ, thang máy.");
  card(s, 6.65, 1.2, 2.85, 2.3, 3, "BMS / SCADA đắt", "PLC + HMI + cáp mạng qua các sàn; tủ cũ không còn chỗ lắp.");
  T(s, "Mục tiêu: ngồi ở phòng kỹ thuật mà biết từng tủ của cả tòa nhà đang làm gì – chi phí thấp, lắp thêm vào tủ có sẵn.", { x: 0.5, y: 3.85, w: 9.0, h: 0.9, fontSize: 18, bold: true, color: C.accent2, italic: true });
}

// ================================================================ 3. Product
{
  const s = content("Sản phẩm trong một câu",
    "Sản phẩm là bộ giám sát tủ điện không dây. Mỗi tủ có một đồng hồ PZEM-004T có CT kẹp dây đo tổng tủ (U, I, P, kWh, f, cosφ) và một node ESP32 gửi số đo về phòng kỹ thuật, mỗi 5 giây. Tủ gần dùng ESP-NOW 2,4 GHz, tủ xa cách nhiều sàn bê tông dùng LoRa 434 MHz. Mô hình gồm 3 phần đại diện 3 trường hợp: tủ tổng MSB đo tổng tầng 1 + tầng 2 (node 1, ESP-NOW), tủ tầng 1 có điều khiển đèn, quạt (node 2, ESP-NOW), tủ tầng 2 xa có điều khiển contactor (node 3, LoRa). Tủ tổng, tủ tầng 1 và master nằm chung trên một bảng mô hình; tủ tầng 2 là tủ RTU riêng.");
  T(s, "Mỗi tủ: 1 đồng hồ PZEM + 1 node ESP32 → không dây về master ở phòng kỹ thuật → server → web", { x: 0.5, y: 1.15, w: 9.0, h: 0.75, fontSize: 18, color: C.text2, bold: true });
  stat(s, 0.5, 2.15, 2.1, "3 tủ", "tủ tổng MSB · tầng 1 · tầng 2");
  stat(s, 2.75, 2.15, 2.1, "2 sóng", "ESP-NOW 2,4 GHz · LoRa 434 MHz");
  stat(s, 5.0, 2.15, 2.1, "5 s", "chu kỳ đo và gửi của mọi node");
  stat(s, 7.25, 2.15, 2.25, "0 m", "cáp mạng phải kéo lên các tầng", C.accent1);
  flow(s, 0.5, 3.75, 9.0, 0.85, ["PZEM + CT", "Node ESP32", "ESP-NOW / LoRa", "Master", "Server + Firestore", "Web"], 0.22, 12);
}

// ================================================================ 4. Section: system
section(1, "Hệ thống toàn tòa nhà", "Trục điện, đường dữ liệu và nguyên tắc một đồng hồ cho mỗi tủ");

// ================================================================ 5. SYS-01
{
  const s = content("Sơ đồ hệ thống – tờ SYS-01",
    "Chỉ vào SYS-01, đi theo trục điện: nguồn vào tủ tổng MSB, qua MCCB QF0 40 A rồi cầu dao tổng Q0 – RCCB 4P 40 A 30 mA; sau Q0 một nhánh qua Q1 MCB C10 lên tầng 1, một nhánh ra cầu đấu X0:4/5 lên tầng 2, tầng 2 có RCBO C16 30 mA riêng. Sau đó đi theo đường dữ liệu: node 1 tủ tổng và node 2 tầng 1 gửi ESP-NOW, node 3 tầng 2 gửi LoRa, tất cả về master ở phòng kỹ thuật → router → server → Firebase → web. Trên mô hình, tủ tổng, tủ tầng 1 và master nằm chung một bảng (MSB-LA-01). Không đi một sợi cáp mạng nào lên các tầng; thêm một tầng chỉ cần thêm một node. Nếu thầy hỏi vì sao 2 công nghệ: ESP-NOW nhanh, không cần router cho tủ gần; 2,4 GHz suy hao lớn qua sàn bê tông và vỏ thép nên tủ xa dùng LoRa 433 MHz; dữ liệu vài chục byte mỗi 5 s nên tốc độ thấp của LoRa vẫn đủ. Cả hai đường đều ký HMAC-SHA256 bằng khóa riêng từng node.");
  drawing(s, P.sys1, 0.5, 1.12, 5.4, "Building riser and communication diagram SYS-01", "SYS-01 – Building riser & communication diagram");
  bullets(s, [
    { text: "Trục điện: Q0 → Q1 C10 tầng 1; X0:4/5 → RCBO C16 tầng 2", options: { bold: true } },
    "Tủ tổng (node 1), tầng 1 (node 2) → ESP-NOW",
    "Tầng 2 xa, cách sàn bê tông (node 3) → LoRa 434 MHz",
    { text: "Phòng kỹ thuật: master + router + server", options: { bold: true } },
    "Server → Firestore → web, đăng nhập Firebase",
  ], { x: 6.2, y: 1.2, w: 3.3, h: 3.9 });
}

// ================================================================ 6. One meter per cabinet
{
  const s = content("Một đồng hồ cho mỗi tủ",
    "Sau góp ý của thầy, chúng em thống nhất nguyên tắc một đồng hồ cho mỗi tủ: tủ tầng đo tổng tủ tầng, tủ tổng đo tổng tòa nhà. Tổng tòa nhà không cộng lại các tầng vì đồng hồ tầng là đồng hồ con; hiệu MSB trừ tổng các tầng là tải chưa giám sát cộng tổn hao cáp – tăng bất thường là dấu hiệu rò điện hoặc tải lạ. Tủ tầng 2 trước có 2 PZEM theo nhánh, nay chỉ còn PZEM0 sau Q0; để biết nhánh nào chạy, thêm opto A5 đọc điện áp cuộn K1, K2 – rẻ hơn một PZEM và không cần CT.");
  // before
  s.addShape(pres.shapes.ROUNDED_RECTANGLE, { x: 0.5, y: 1.2, w: 4.25, h: 2.55, rectRadius: 0.08, fill: { color: C.background2 }, line: { color: C.background2 }, objectName: nm("card") });
  T(s, "TRƯỚC – tủ tầng 2", { x: 0.75, y: 1.35, w: 3.8, h: 0.4, fontSize: 16, bold: true, color: C.accent4 });
  bullets(s, ["PZEM1 + CT1 nhánh làm lạnh", "PZEM2 + CT2 nhánh quạt hút", "2 thiết bị trên web, đặt địa chỉ Modbus", "Không đo phần điều khiển của tủ"], { x: 0.75, y: 1.85, w: 3.8, h: 1.8 });
  s.addShape(pres.shapes.ROUNDED_RECTANGLE, { x: 5.25, y: 1.2, w: 4.25, h: 2.55, rectRadius: 0.08, fill: { color: C.text2 }, line: { color: C.text2 }, objectName: nm("card") });
  T(s, "SAU – theo góp ý của thầy", { x: 5.5, y: 1.35, w: 3.8, h: 0.4, fontSize: 16, bold: true, color: C.accent1 });
  bullets(s, ["1 PZEM0 + CT0 ngay sau Q0 = cả tủ", "Opto A5: K1, K2 có hút thật (GPIO34/35)", "1 thiết bị web cabinet-2-mcb-01", "Địa chỉ chung 0xF8, không cần đặt"], { x: 5.5, y: 1.85, w: 3.8, h: 1.8, color: C.background1 });
  T(s, "Tủ tổng MSB = tổng tòa nhà · tủ tầng = đồng hồ con · MSB − Σ tầng = tải khác + tổn hao cáp", { x: 0.5, y: 4.05, w: 9.0, h: 0.8, fontSize: 16, bold: true, color: C.accent2 });
}

// ================================================================ 7. Section MSB
section(2, "Tủ tổng MSB", "Cầu dao tổng Q0 (RCCB 4P 40A 30mA) – đóng là tầng 1 và tầng 2 có điện, cắt là cả hai tầng mất điện");

// ================================================================ 8. MSB power circuit
{
  const s = content("Tủ tổng – mạch động lực MSB-DK-01",
    "Đây là phần tủ tổng trên bảng mô hình, vẽ đúng như đã lắp. Nguồn vào 1 pha 220 V từ ổ cắm phòng thí nghiệm, qua cầu đấu X0:1–3 (L, N, PE). Q0 là RCCB Schneider iID 4 cực 40 A 30 mA (dùng cực L và N), là cầu dao tổng của tầng 1 và tầng 2: cắt là cả hai tầng mất điện. RCCB không cắt quá dòng, nên ngay trước Q0 có MCCB QF0 3 cực 40 A (L qua cực 1) bảo vệ ngắn mạch cho Q0 và dây ra hai tủ. Nguồn 5 V U0 lấy TRƯỚC QF0 và Q0 và cấp cho mọi mạch điện tử trên bảng. Sau Q0 là CT0 và PZEM0 đo tổng tầng 1 + tầng 2. Từ đó một nhánh đi Q1 MCB C10 của tủ tầng 1, một nhánh ra X0:4/5 (PE ở X0:6, vào thẳng thanh PE tủ 2) lên tủ tầng 2 – tủ tầng 2 có RCBO C16 30 mA riêng. Nếu thầy hỏi SPD, aptomat lộ ra: mô hình không có; tủ tổng tòa nhà thật là 3 pha, thêm aptomat cho từng lộ tầng và SPD Type 2 có aptomat bảo vệ riêng – đó là phiên bản thiết kế tòa nhà trước đây.");
  drawing(s, P.msbdk, 0.5, 1.12, 5.4, "Main cabinet power circuit MSB-DK-01", "MSB-DK-01 – Power circuit, model board (MSB part)");
  stat(s, 6.2, 1.15, 3.3, "RCCB 4P 40A", "Q0 30 mA – tầng 1 + tầng 2 ON / OFF", C.accent1);
  stat(s, 6.2, 2.25, 3.3, "QF0 40 A", "MCCB trước Q0 – RCCB không cắt quá dòng");
  bullets(s, ["U0 5 V trước Q0 → mọi ESP32, relay, E32", "PZEM0 + CT0 sau Q0 = tổng T1 + T2", "Q1 C10 → tầng 1 · X0:4/5 → tầng 2 (RCBO C16)"], { x: 6.2, y: 3.4, w: 3.3, h: 1.6, fontSize: 14 });
}

// ================================================================ 9. MSB design choices
{
  const s = content("Ba quyết định thiết kế ở tủ tổng",
    "Ba điểm có chủ ý. Một: nguồn 5 V U0 lấy trước Q0 – Q0 nhảy thì hai ESP32 trên bảng và master vẫn chạy, không khởi động lại, đường dữ liệu về phòng kỹ thuật không mất. Hai: PZEM0 lấy áp và CT0 đều sau Q0 – dòng đo đúng là tổng tầng 1 + tầng 2. Khi Q0 nhảy, PZEM0 mất áp, không trả lời, node 1 bỏ chu kỳ đo và web báo tủ tổng mất kết nối sau 60 s – đó chính là cảnh báo Q0 nhảy trên mô hình. Ba: tủ tổng chỉ giám sát, không cho cắt từ xa – cắt điện cả tòa nhà có phòng mổ, thang máy phải là thao tác tại chỗ có người chịu trách nhiệm. Nếu thầy hỏi sao không báo ngay: tòa nhà thật thêm tiếp điểm phụ iOF, iSD kẹp vào Q0 và tiếp điểm báo hỏng của SPD; firmware đã đọc sẵn GPIO32/33/27, khi đó Q0 nhảy báo dưới 1 giây và vẫn thấy lưới còn điện. Nếu thầy hỏi RCD 30 mA có chọn lọc không: không hoàn toàn – tầng 2 RCBO C16 30 mA, tủ tổng cũng 30 mA, nên một chỗ rò lớn ở tầng 2 có thể làm nhảy cả Q0; tầng 1 trên mô hình chỉ có MCB nên dựa vào Q0. Mô hình chấp nhận để có một cầu dao tổng chống giật cho cả bảng; công trình thật dùng RCD 100–300 mA loại S có trễ ở tủ tổng.");
  card(s, 0.5, 1.2, 2.85, 2.4, 1, "Nguồn 5 V trước Q0", "U0 lấy trước Q0 cấp mọi ESP32 → Q0 nhảy thì node, master vẫn chạy.");
  card(s, 3.575, 1.2, 2.85, 2.4, 2, "PZEM0 sau Q0", "Đo đúng tổng T1 + T2. Q0 nhảy → PZEM0 mất áp → web báo tủ tổng offline sau 60 s.");
  card(s, 6.65, 1.2, 2.85, 2.4, 3, "Không cắt từ xa", "Phòng mổ, thang máy: cắt cả tòa nhà là thao tác tại chỗ. Web chỉ giám sát, cảnh báo.");
  T(s, "Tòa nhà thật thêm iOF / iSD trên Q0 và SPD Type 2 → báo trip dưới 1 s; firmware đã đọc sẵn GPIO32/33/27", { x: 0.5, y: 3.95, w: 9.0, h: 0.7, fontSize: 16, bold: true, italic: true, color: C.accent2 });
}

// ================================================================ 10. MSB node
{
  const s = content("Node tủ tổng – MSB-KN-01",
    "Node tủ tổng là ESP32 phía trên của bảng, node 1, gửi về master bằng ESP-NOW mỗi 5 s, có ACK. Nguồn 5 V từ U0. PZEM0 trên UART1 (GPIO25/26); GPIO16/17 để trống, chỉ dùng khi chọn đường LoRa. Mỗi khung có mã HMAC-SHA256 8 byte bằng khoá riêng của node 1 và số thứ tự để chống phát lại. Firmware đọc ba đầu vào INPUT_PULLUP: GPIO32 báo Q0 đóng, GPIO33 báo Q0 nhảy, GPIO27 báo SPD hỏng. Mô hình không có iOF, iSD, SPD, nên để web không báo sai 'Q0 cắt' và 'SPD hỏng', GPIO32 và GPIO27 được nối cầu J1, J2 xuống GND, còn GPIO33 để hở nghĩa là không nhảy. Q0 nhảy trên mô hình thì PZEM0 mất áp, không còn số liệu, web báo tủ tổng mất kết nối sau 60 s. Muốn báo tức thì: kẹp iOF + iSD vào Q0, bỏ J1, đấu iOF vào GPIO32, iSD vào GPIO33 – không phải sửa code.");
  drawing(s, P.msbkn, 0.5, 1.12, 5.4, "Main cabinet node connection MSB-KN-01", "MSB-KN-01 – ESP32 node 1 pin connection");
  s.addTable([
    [{ text: "Chân", options: { bold: true, color: C.background1, fill: { color: C.text2 } } }, { text: "Chức năng", options: { bold: true, color: C.background1, fill: { color: C.text2 } } }, { text: "Trên mô hình", options: { bold: true, color: C.background1, fill: { color: C.text2 } } }],
    ["GPIO25/26", "PZEM0 UART1", "tổng T1 + T2"], ["GPIO32", "Q0 đóng", "J1 nối GND"], ["GPIO33", "Q0 nhảy", "để hở"],
    ["GPIO27", "SPD hỏng", "J2 nối GND"], ["GPIO16/17", "E32 (LoRa)", "để trống"],
  ], { x: 6.2, y: 1.2, w: 3.3, colW: [1.05, 1.05, 1.2], fontSize: 12, color: C.text1, border: { type: "solid", color: H.lt2, pt: 1 }, fill: { color: C.background1 }, objectName: nm("table") });
  T(s, "Q0 nhảy → PZEM0 mất áp → web báo tủ tổng mất kết nối sau 60 s.", { x: 6.2, y: 3.9, w: 3.3, h: 1.0, fontSize: 14, color: C.accent2, bold: true });
}

// ================================================================ 11. Section floor 2
section(3, "Tủ tầng 2 – LoRa", "Tải thật RTU, một PZEM0 cho cả tủ, điều khiển MAN / AUTO an toàn");

// ================================================================ 12. RTU
{
  const s = content("Tải thật: máy xử lý không khí RTU",
    "Tủ tầng 2 điều khiển một mô hình RTU có sẵn của phòng thí nghiệm, tượng trưng cho hệ điều hòa một tầng. Gió tươi vào qua cửa gió Y1, qua lọc thô, lọc túi, dàn lạnh, rồi quạt hút M5 thổi vào phòng. Nước lạnh làm bằng 2 sò Peltier: M1 đưa nước qua khối lạnh của sò để làm lạnh bể, M2 đưa nước lạnh qua dàn lạnh, mặt nóng tản nhiệt bằng quạt M3, M4. Sò dùng nguồn tổ ong U5 12 V 30 A có sẵn, đầu vào 220 V lấy sau K1 qua cầu chì F7 6 A, sò đấu thẳng vào U5 – sò chỉ chạy khi bơm và quạt tản chạy. Sản phẩm đóng cắt bơm, quạt và cửa gió của một hệ điều hòa thật, không phải đèn LED trên breadboard.");
  drawing(s, P.ch1, 0.5, 1.12, 5.4, "RTU fresh air duct T2-CH-01", "T2-CH-01 – RTU fresh air duct");
  bullets(s, [
    { text: "Đường gió", options: { bold: true } },
    "Y1 → lọc thô → lọc túi → dàn lạnh → M5",
    { text: "Nước lạnh (sò Peltier)", options: { bold: true } },
    "M1: bể → khối lạnh TEC → bể",
    "M2: bể → dàn lạnh → bể",
    "M3, M4: quạt tản mặt nóng (sau K1)",
    "TEC1, TEC2: nguồn U5 sau K1 → F7, đấu thẳng vào U5",
  ], { x: 6.2, y: 1.2, w: 3.3, h: 3.9 });
}

// ================================================================ 13. Power circuit + chart
{
  const s = content("Tủ tầng 2 – mạch động lực T2-DK-01",
    "Đọc theo chiều điện đi. Đầu vào RCBO Q0 C16 30 mA: aptomat tổng của tủ và chống điện giật (bơm làm việc với nước, quạt vỏ kim loại). Ngay sau Q0 là CT0 của PZEM0 đo cả tủ, áp qua F6 1A. Ba nhánh: Q2 C10 → K1 → nguồn HDR-60-12 → F4, F5 → bơm M1, M2 (quạt tản M3, M4 và F7 → nguồn sò U5 sau K1); Q1 C10 → K2 → M5; Q3 → F1, F2, F3 cho điều khiển, nguồn 24 V U2 và nguồn node U1. Số liệu: làm lạnh ≈ 429 W / 3 A (đã tính 2 sò qua U5), quạt hút 60 W (giả định), điều khiển ≈ 25 W, cả tủ ≈ 514 W / 3,54 A. Ngưỡng 1,25 lần = 4,5 A / 650 W, vẫn dưới aptomat Q2 10 A. Nguồn U3 tải 44 %, U2 58 %, U5 77 %. Nếu thầy hỏi một PZEM sao biết nhánh nào hỏng: A5 cho biết contactor nào hút; công suất tổng nhảy đúng bằng nhánh khi K đóng/mở – K1 hút mà công suất không tăng ≈ 430 W là Q2 nhảy hoặc tải hỏng.");
  drawing(s, P.dk1, 0.5, 1.12, 5.0, "Floor 2 power circuit T2-DK-01", "T2-DK-01 – Power circuit (CT0 / PZEM0 after Q0)");
  s.addChart(pres.charts.BAR, [{ name: "Công suất (W)", labels: ["Làm lạnh + sò (K1)", "Quạt hút M5 (K2)", "Điều khiển + node"], values: [429, 60, 25] }], {
    x: 5.75, y: 1.1, w: 3.75, h: 2.45, barDir: "bar", chartColors: [H.accent2], showValue: true, dataLabelPosition: "outEnd", dataLabelFontSize: 11, dataLabelColor: H.dk1, dataLabelFontFace: "+mn-lt",
    showTitle: true, title: "Tải dự kiến tủ tầng 2 (W)", titleFontSize: 12, titleColor: H.dk2, titleFontFace: "+mn-lt",
    catAxisLabelColor: H.dk1, catAxisLabelFontSize: 11, catAxisLabelFontFace: "+mn-lt", valAxisHidden: true, valGridLine: { style: "none" }, catGridLine: { style: "none" }, showLegend: false, objectName: nm("chart") });
  stat(s, 5.85, 3.7, 1.75, "514 W", "≈ 3,54 A cả tủ (PZEM0)");
  stat(s, 7.55, 3.7, 1.95, "4,5 A", "ngưỡng 1,25 × tải · 650 W", C.accent3);
}

// ================================================================ 14. Control circuit
{
  const s = content("Điều khiển MAN / AUTO – T2-DK-02",
    "Đây là phần quan trọng nhất: điều khiển từ xa nhưng an toàn tại chỗ. Mạch 220 V là mạch khởi động từ kinh điển: SA chọn MAN hoặc AUTO; MAN nhấn START thì K có điện, tiếp điểm 13-14 tự giữ; STOP thì dừng. AUTO chỉ thay nút START bằng tiếp điểm KA. Dừng khẩn S0 nối tiếp đầu mạch, dây cứng, cắt mọi cuộn ở cả hai chế độ. Opto A5 song song cuộn K1, K2 báo contactor hút thật, kể cả khi chạy MAN. Nếu đang MAN mà bấm AUTO trên web: relay đóng nhưng tiếp điểm AUTO của SA hở nên K không hút; web thấy A5 báo K1 không hút nên biết lệnh không có tác dụng.");
  drawing(s, P.dk2, 0.5, 1.12, 5.0, "Floor 2 control circuit T2-DK-02", "T2-DK-02 – 220 VAC control circuit");
  card(s, 5.75, 1.15, 3.75, 1.2, 1, "MAN – mạch cứng", "START → K tự giữ 13-14, không qua phần mềm.", 13);
  card(s, 5.75, 2.5, 3.75, 1.2, 2, "AUTO – chỉ cho phép", "Tiếp điểm KA 9-5 thay nút START.", 13);
  card(s, 5.75, 3.85, 3.75, 1.2, 3, "E-STOP + phản hồi A5", "S0 cắt mọi cuộn · A5 báo K hút thật.", 13);
}

// ================================================================ 15. Isolation chain + fail-safe
{
  const s = content("Chuỗi cách ly và fail-safe – T2-DK-03",
    "Tờ DK-03 là chuỗi cách ly: chân ESP32 3,3 V → module relay 5 V → cuộn relay Omron MY4N 24 VDC → tiếp điểm KA → cuộn contactor 220 V. Mạch điện tử không bao giờ chạm trực tiếp 220 V. ESP32 chỉ có quyền cho phép chạy ở AUTO. Node mất liên lạc master quá 120 s thì tự nhả KA và đóng cửa gió; khởi động lại thì relay luôn tắt. Mất mạng, treo vi điều khiển hay bị gửi lệnh sai thì người vận hành vẫn làm chủ tủ.");
  flow(s, 0.5, 1.3, 9.0, 0.95, ["ESP32 GPIO 3,3 V", "Relay 5 V (A2)", "Cuộn MY4N 24 VDC", "Tiếp điểm KA 9-5", "Cuộn K 220 VAC"], 0.26, 13);
  T(s, "Hai cấp relay: mạch điện tử không bao giờ chạm trực tiếp 220 V", { x: 0.5, y: 2.4, w: 9.0, h: 0.4, fontSize: 14, italic: true, color: C.accent4 });
  stat(s, 0.5, 3.1, 2.8, "120 s", "mất master → nhả KA1, KA2, đóng cửa gió", C.accent3);
  stat(s, 3.6, 3.1, 2.8, "OFF", "node khởi động lại → relay luôn tắt");
  stat(s, 6.7, 3.1, 2.8, "MAN", "luôn ưu tiên: công tắc tại chỗ thắng web");
}

// ================================================================ 16. Floor 1
{
  const s = content("Tủ tầng 1 – ESP-NOW",
    "Tủ tầng 1 là phần dưới của bảng mô hình, đơn giản hơn. L, N lấy sau RCCB Q0 của tủ tổng, nên đã có chống dòng rò 30 mA cho cả bảng; Q1 là MCB 1P C10 Schneider Easy9 bảo vệ quá dòng cho tủ. CT1 đặt trên L1 sau Q1, PZEM1 đo tổng tủ tầng 1. ESP32 phía dưới là node 2: GPIO18, 19, 22, 23 điều khiển module relay 4 kênh 5 V; tiếp điểm K1–K4 đóng 4 đèn báo H1–H4 220 V Φ22, tượng trưng cho đèn 1, đèn 2, quạt 1, quạt 2. Bốn nút nhấn giữ SW1–SW4 vào GPIO13, 14, 26, 27: lần đổi gần nhất thắng – nhấn nút hay lệnh web; mất liên lạc master thì nút vẫn điều khiển được. Nguồn 5 V của node và relay lấy từ U0 của tủ tổng. Gửi ESP-NOW mỗi 5 s, có ACK, giữ tối đa 8 mẫu khi chưa được xác nhận. Ngưỡng 0,95 A / 180 W. Nếu thầy hỏi tủ thật: giữ nguyên tiếp điểm relay, thêm một MCB cho mỗi tải.");
  drawing(s, P.t1dk, 0.5, 1.12, 5.4, "Floor 1 power and control T1-DK-01", "T1-DK-01 – Floor 1 power & lamp circuit");
  bullets(s, [
    { text: "Sau Q0 (RCCB 30 mA) → Q1 MCB 1P C10", options: { bold: true } },
    "PZEM1 + CT1 đo tổng tủ tầng 1",
    "Relay 4 kênh → đèn báo H1–H4 = đèn 1, 2, quạt 1, 2",
    "4 nút nhấn giữ SW1–SW4: chạy khi mất mạng",
    "Node 2 ESP-NOW, gửi 5 s, có ACK",
    "Ngưỡng 0,95 A / 180 W",
  ], { x: 6.2, y: 1.2, w: 3.3, h: 3.9 });
}

// ================================================================ 17. Section software
section(4, "Phòng kỹ thuật và phần mềm", "Master, server, độ tin cậy, bảo mật, WiFi mang theo được");

// ================================================================ 18. Reliability
{
  const s = content("Độ tin cậy và bảo mật",
    "Master ở phòng kỹ thuật gắn thời gian, xếp hàng tối đa 16 mẫu khi mất mạng, mỗi giây hỏi server có lệnh mới không. Mỗi node đọc PZEM 5 s/lần; mỗi mẫu có ACK và gửi lại, node giữ tối đa 8 mẫu chờ xác nhận; mẫu có số thứ tự nên server bỏ mẫu trùng, không cộng điện năng 2 lần; lệnh giữ trên server 30 s tới khi tủ xác nhận. Bảo mật: mọi khung ESP-NOW và LoRa ký HMAC-SHA256 8 byte bằng khóa riêng từng node; phiên và số thứ tự tăng dần nên gói ghi lại rồi phát lại bị master bỏ; khóa chỉ nằm ở pg_secrets.h và cấu hình server, không có trên bản vẽ hay trong git; người dùng đăng nhập Firebase. Hạn chế nói trước: trong LAN đang dùng HTTP.");
  const hdr = (t) => ({ text: t, options: { bold: true, color: C.background1, fill: { color: C.text2 } } });
  s.addTable([
    [hdr("Cơ chế"), hdr("Giá trị"), hdr("Mục đích")],
    ["ACK từng mẫu (ESP-NOW, LoRa)", "gửi lại · node giữ 8 mẫu", "mất gói vẫn gửi lại"],
    ["Khử trùng theo số thứ tự", "master + backend", "không cộng điện năng 2 lần"],
    ["Hàng đợi master", "16 mẫu", "mất WiFi vẫn giữ số liệu"],
    ["Lệnh giữ trên server", "30 s", "gói lệnh mất vẫn gửi lại"],
    ["Fail-safe node tầng 2", "120 s", "không chạy khi không ai giám sát"],
    ["HMAC-SHA256 8 B + phiên + seq", "khóa riêng từng node", "không giả, không phát lại được"],
  ], { x: 0.5, y: 1.15, w: 9.0, colW: [3.2, 2.5, 3.3], fontSize: 13, color: C.text1, border: { type: "solid", color: H.lt2, pt: 1 }, rowH: 0.42, objectName: nm("table") });
  T(s, "Hạn chế nói trước: trong LAN dùng HTTP (firmware đã hỗ trợ HTTPS khi đưa ra Internet).", { x: 0.5, y: 4.4, w: 9.0, h: 0.6, fontSize: 14, italic: true, color: C.accent3 });
}

// ================================================================ 19. Portable WiFi
{
  const s = content("Đổi nơi làm việc không phải nạp lại code",
    "Cải tiến mới: mang master tới nơi khác không phải sửa code hay nạp lại. Master nhớ tối đa 6 mạng WiFi và tự vào mạng có sóng mạnh nhất. Không vào được mạng nào sau 45 s (hoặc giữ nút BOOT 3 s) thì master phát WiFi cài đặt, mở http://192.168.4.1 để chọn mạng và nhập mật khẩu. Server phát beacon UDP cổng 4210 nên master tự tìm IP laptop. Các node tầng và tủ tổng không dùng WiFi nên không phải nạp lại. Lưu ý: mở tường lửa UDP 4210 và TCP 4000 trên laptop.");
  flow(s, 0.5, 1.35, 9.0, 1.0, ["Thử 6 mạng đã lưu", "45 s không vào được", "WiFi cài đặt 192.168.4.1", "Server beacon UDP 4210", "Master tự tìm server"], 0.26, 13);
  card(s, 0.5, 2.8, 4.35, 1.85, 1, "Một phút cài WiFi", "Chọn mạng trên điện thoại, không cần lập trình viên, không sửa IP trong code.");
  card(s, 5.15, 2.8, 4.35, 1.85, 2, "Node không đổi gì", "ESP-NOW tự dò kênh 1–13; LoRa không phụ thuộc router. Mở tường lửa UDP 4210, TCP 4000.");
}

// ================================================================ 20. Section calc
section(5, "Tính toán, tiêu chuẩn, lắp đặt", "Mỗi con số truy được về bảng tính hoặc tiêu chuẩn");

// ================================================================ 21. Calculation
{
  const s = content("Bảng tính – tải toàn tòa nhà",
    "Mọi lựa chọn có bảng tính đi kèm: tải từng tủ, tủ tổng, nguồn DC, truyền thông, tổng hợp. Tải dự kiến: tầng 1 ≈ 140 W, tầng 2 ≈ 514 W (đã tính 2 sò), node tủ tổng 3 W, tổng ≈ 657 W / 4,32 A → ngưỡng tủ tổng 5,4 A / 830 W; ngưỡng các tủ ghi trên SYS-01 bằng 1,25 lần tải dự kiến. Nguồn DC tải ≤ 80 %; riêng U0 5 V của bảng mô hình: 3 ESP32, relay 4 kênh, E32 đỉnh ≈ 1,5 A nên chọn ≥ 2 A (MSB-LA-02). Phần cáp và aptomat lộ (Ib ≤ In ≤ Iz, sụt áp ≤ 3 %) là bảng tính cho tòa nhà thật, không vẽ trên bảng mô hình vì mô hình đi dây 1,5 mm² ngắn sau Q0. Bảng tính cũng chỉ ra: lấy mẫu 5 s mỗi tủ thì vượt hạn mức miễn phí Firestore – triển khai thật phải dùng gói trả phí hoặc tăng chu kỳ lưu.");
  s.addChart(pres.charts.BAR, [{ name: "W", labels: ["Tầng 1", "Tầng 2", "Node MSB", "Toàn tòa nhà"], values: [140, 514, 3, 657] }], {
    x: 0.5, y: 1.1, w: 5.0, h: 3.9, barDir: "col", chartColors: [H.accent2], showValue: true, dataLabelPosition: "outEnd", dataLabelFontSize: 12, dataLabelColor: H.dk1, dataLabelFontFace: "+mn-lt",
    showTitle: true, title: "Công suất dự kiến (W) – sheet MSB_Main", titleFontSize: 12, titleColor: H.dk2, titleFontFace: "+mn-lt",
    catAxisLabelColor: H.dk1, catAxisLabelFontSize: 12, catAxisLabelFontFace: "+mn-lt", valAxisHidden: true, valGridLine: { style: "none" }, catGridLine: { style: "none" }, showLegend: false, objectName: nm("chart") });
  bullets(s, [
    { text: "Ngưỡng = 1,25 × tải dự kiến (SYS-01)", options: { bold: true } },
    "Nguồn DC: U3 44 %, U2 58 %, U5 77 % (≤ 80 %)",
    "U0 5 V bảng mô hình: đỉnh ≈ 1,5 A → chọn ≥ 2 A",
    "Q0 RCCB 40 A: QF0 MCCB 40 A ngay trước Q0",
    "Cáp, sụt áp ≤ 3 %: phần tòa nhà thật",
    { text: "Cảnh báo: 5 s/tủ vượt hạn mức Firestore miễn phí", options: { color: C.accent3 } },
  ], { x: 5.8, y: 1.2, w: 3.7, h: 3.9 });
}

// ================================================================ 22. Standards
{
  const s = content("Tiêu chuẩn áp dụng – tờ SYS-02",
    "Tờ SYS-02 liệt kê tiêu chuẩn: TCVN 7447 (IEC 60364) lắp đặt hạ áp; QCVN 12:2014/BXD, TCVN 9206 và 9207:2012 cho điện công trình công cộng; IEC 60364-7-710 khu y tế và TCVN 4470:2012 bệnh viện; IEC 61439 tủ, IEC 60898 / 61008 / 61009 cho MCB Q1, RCCB Q0 tủ tổng, RCBO tầng 2, IEC 60947-4-1 contactor; IEC 61643-11 SPD và TCVN 9385 chống sét chỉ áp dụng cho tủ tổng tòa nhà thật – bảng mô hình không có SPD; TCVN 7285, 7284, 3821 trình bày bản vẽ. Vô tuyến: QCVN 73:2013 cho 433 MHz, QCVN 54:2020 cho 2,4 GHz, Thông tư 08/2021/TT-BTTTT.");
  drawing(s, P.sys2, 0.5, 1.12, 4.6, "Applied standards and materials SYS-02", "SYS-02 – Standards & materials");
  const grp = [
    ["Lắp đặt hạ áp", "TCVN 7447 (IEC 60364): 4-41, 5-52, 5-54, 6"],
    ["Công trình công cộng", "QCVN 12:2014/BXD · TCVN 9206, 9207:2012"],
    ["Bệnh viện", "IEC 60364-7-710 · TCVN 4470:2012"],
    ["Tủ và khí cụ", "IEC 61439, 60898, 61008, 61009, 60947-4-1"],
    ["Bản vẽ, vô tuyến", "TCVN 7285, 7284, 3821 · QCVN 73:2013 · QCVN 54:2020"],
  ];
  grp.forEach(([h, b], i) => {
    T(s, h, { x: 5.4, y: 1.15 + i * 0.78, w: 4.1, h: 0.3, fontSize: 14, bold: true, color: C.accent2 });
    T(s, b, { x: 5.4, y: 1.45 + i * 0.78, w: 4.1, h: 0.42, fontSize: 13 });
  });
}

// ================================================================ 23. Installation
{
  const s = content("Lắp đặt được thật",
    "Tủ tầng 2 bố trí trên tấm lắp 500×560, hàng theo chiều điện đi; node và module trên tấm riêng, anten ra ngoài vỏ. LA-02/03 có bảng danh sách dây với số đầu cốt; bảng vật tư ghi mã hàng thật, thư mục tài liệu thiết bị có datasheet từng mã. Bảng mô hình (tủ tổng + tủ tầng 1 + master) vẽ đúng như đã lắp theo ảnh chụp ngày 27/11/2026: MSB-LA-01 là mặt trước hai tấm lắp, MSB-LA-02 là bảng vật tư chia theo phần =MSB, =T1, =CR và bảng ngân sách dòng của nguồn 5 V U0 (đỉnh ≈ 1,5 A, chọn ≥ 2 A). Master và đèn báo H1–H4 ghi rõ là chưa lắp. Thợ điện cầm bộ bản vẽ này là thi công được, không phải đoán.");
  drawing(s, P.la1, 0.5, 1.12, 4.35, "Floor 2 cabinet layout T2-LA-01", "T2-LA-01 – Floor 2 panel layout");
  drawing(s, P.msbla2, 5.15, 1.12, 4.35, "Model board bill of materials MSB-LA-02", "MSB-LA-02 – Model board BOM & 5 V budget");
  T(s, "Danh sách dây có số đầu cốt (T2-LA-02/03) · vật tư có mã hàng và datasheet (Tai_lieu_thiet_bi)", { x: 0.5, y: 4.55, w: 9.0, h: 0.5, fontSize: 14, bold: true, color: C.accent2 });
}

// ================================================================ 24. Demo 3D
{
  const s = content("Demo mô hình 3D",
    "Demo: 1) bấm Building & MSB – thấy tòa nhà, tủ tổng, 2 tầng, phòng kỹ thuật. 2) Trip MSB Q0 – đèn các tầng tắt, thẻ main-cabinet báo Q0 tripped ngay, điện áp lưới vẫn hiển thị, các tủ tầng offline. 3) Bật lại, Inside cabinet, Overload cooling branch – PZEM0 và tủ tổng báo quá dòng, Q2 nhảy, công suất tủ giảm ≈ 430 W trong khi A5 vẫn báo K1 hút. 4) SA = MAN rồi E-STOP – mọi contactor nhả. Logic đúng theo DK-02/03; số liệu từ bảng tính. Lưu ý khi nói: mô hình 3D thể hiện tòa nhà thật, Q0 có tiếp điểm iOF, iSD nên báo trip ngay và vẫn thấy điện áp lưới. Trên bảng mô hình chưa lắp iOF, iSD và PZEM0 lấy áp sau Q0, nên Q0 nhảy thì web báo tủ tổng mất kết nối sau 60 s.");
  const w = 4.35;
  frame(s, 0.46, 1.08, w + 0.08, w / SHOT + 0.08); img(s, P.b3d, 0.5, 1.12, w, SHOT, "3D model building and main cabinet view");
  frame(s, 5.11, 1.08, w + 0.08, w / SHOT + 0.08); img(s, P.i3d, 5.15, 1.12, w, SHOT, "3D model inside floor 2 cabinet");
  T(s, "Trip Q0 → cả tòa nhà tắt (bảng mô hình: offline 60 s)", { x: 0.5, y: 4.08, w, h: 0.3, fontSize: 12, color: C.accent4, italic: true });
  T(s, "Quá tải nhánh làm lạnh → PZEM0 báo, Q2 nhảy, A5 vẫn thấy K1", { x: 5.15, y: 4.08, w, h: 0.3, fontSize: 12, color: C.accent4, italic: true });
  T(s, "3 thẻ web: cabinet-2-mcb-01 ≈ 515 W · esp32-node-01 ≈ 144 W · main-cabinet ≈ 660 W", { x: 0.5, y: 4.55, w: 9.0, h: 0.45, fontSize: 14, bold: true, color: C.accent2 });
}

// ================================================================ 25. Limits
{
  const s = content("Kiểm thử và hướng hoàn thiện",
    "Nói thật: chỉ nói đã kiểm chứng với những gì đã làm trên phần cứng; phần còn lại đã thiết kế, sẽ đo khi nghiệm thu. Trên bảng mô hình, master ESP32 và 4 đèn báo H1–H4 còn chờ lắp. Hướng hoàn thiện: kẹp tiếp điểm iOF, iSD vào Q0 để báo trip tức thì thay cho cảnh báo mất kết nối 60 s – firmware đã đọc sẵn GPIO32/33; đưa vị trí SA về ESP32 bằng một kênh opto nữa; đo RSSI LoRa qua các sàn, đối chiếu PZEM với ampe kìm, lấy Ik thật tại tủ tổng; HTTPS khi đưa ra Internet; tòa nhà nhiều tầng hơn thì master hỏi vòng từng node.");
  const items = [
    ["iOF / iSD trên Q0", "báo trip dưới 1 s thay cho offline 60 s (GPIO32/33 sẵn)"],
    ["Vị trí SA về ESP32", "thêm một kênh opto sau tiếp điểm AUTO"],
    ["Đo tại hiện trường", "RSSI LoRa qua sàn, PZEM so ampe kìm, Ik thật"],
    ["Bảo mật", "HTTPS khi đưa server ra Internet"],
    ["Nhiều tầng hơn", "master hỏi vòng từng node, thêm gateway"],
  ];
  items.forEach(([h, b], i) => {
    const y = 1.25 + i * 0.78;
    dot(s, 0.5, y, i + 1);
    T(s, h, { x: 1.1, y: y - 0.02, w: 3.0, h: 0.45, fontSize: 16, bold: true, color: C.text2, valign: "middle" });
    T(s, b, { x: 4.1, y: y - 0.02, w: 5.4, h: 0.45, fontSize: 14, valign: "middle" });
  });
}

// ================================================================ 26. Closing
pres.addSection({ title: "Kết luận" }); SEC = "Kết luận";
{
  const s = pres.addSlide({ masterName: "DARK_TITLE", sectionTitle: SEC });
  s.addText("Giám sát được cả tòa nhà, điều khiển được tải, an toàn khi mất mạng", { placeholder: "title" });
  s.addText([
    { text: "1 đồng hồ mỗi tủ · cầu dao tổng Q0 giám sát tại phòng kỹ thuật · MAN và E-STOP luôn bằng dây cứng", options: { breakLine: true } },
    { text: " ", options: { breakLine: true } },
    { text: "Chúng em xin cảm ơn thầy cô và rất mong nhận câu hỏi.", options: { color: C.accent1, bold: true } },
  ], { placeholder: "body" });
  s.addNotes("Sản phẩm của chúng em giám sát được cả tòa nhà, điều khiển được tải ở tủ tầng, và an toàn ngay cả khi mất mạng. Chúng em xin cảm ơn thầy cô và rất mong nhận câu hỏi. (Câu hỏi thường gặp: xem Phụ lục A trong KICH_BAN_THUYET_TRINH_BAN_VE.md.)");
}

(async () => {
  await pres.writeFile({ fileName: OUT });
  await applyTheme(OUT, THEME);
  console.log("written", OUT);
})();
