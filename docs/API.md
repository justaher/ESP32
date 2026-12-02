# PowerGrid API

Base URL khi chạy local: `http://localhost:4000`. JSON UTF-8. Giờ thiết bị gửi bằng UTC; thống kê theo UTC+7.

## Đăng nhập

Frontend đăng ký bằng `createUserWithEmailAndPassword`, đăng nhập email/mật khẩu qua Firebase Authentication và gửi ID token vào `Authorization: Bearer <token>`. Đăng ký thành công tự đăng nhập. Backend dùng Firebase Admin `verifyIdToken(token, true)`; không lưu mật khẩu trong Firestore.

`ACCESS_MODE=registered` cho phép tài khoản email đã đăng nhập trong Firebase project truy cập cùng hệ thống hai tủ và xử lý sự cố. Không tách dữ liệu theo tài khoản. `ACCESS_MODE=allowlist` chỉ cho phép email trong `ALLOWED_EMAILS`; tài khoản mới ngoài danh sách nhận 403. Nếu không khai báo ACCESS_MODE, backend giữ chế độ allowlist. Người chưa đăng nhập hoặc token không hợp lệ luôn nhận 401.

## API người vận hành

| Method | URL | Kết quả |
|---|---|---|
| GET | `/health` | Trạng thái tiến trình; không kiểm tra kết nối Firestore |
| GET | `/api/bootstrap` | Hai tủ, danh sách thiết bị, lần đo gần nhất, điện năng hôm nay/tháng này, sự cố |
| GET | `/api/energy?period=week&anchor=2026-09-14` | Các ngày trong tuần (thứ hai–chủ nhật) |
| GET | `/api/energy?period=month&anchor=2026-09-14` | Các ngày trong tháng |
| GET | `/api/energy?period=year&anchor=2026-09-14` | 12 tháng trong năm |
| GET | `/api/energy?...&deviceId=light-a` | Điện năng một thiết bị |
| PATCH | `/api/incidents/{id}/resolve` | Body `{"note":"Đã kiểm tra và khắc phục nguồn cấp."}` |
| POST | `/api/devices/{id}/self-test` | Body `{"mode":"check"}` hoặc `{"mode":"learn"}`. 202 kèm `test`; 409 khi đang kiểm tra hoặc tủ mất kết nối; 400 khi tủ không có ngõ ra điều khiển |
| POST | `/api/devices/{id}/self-test/cancel` | Dừng tự kiểm tra, gửi lệnh trả các kênh về trạng thái trước khi kiểm tra |
| POST | `/api/repairs` | Phiếu sửa chữa (xem dưới). 201 kèm `repair`; 400 sai dữ liệu; 409 tủ chưa có thiết bị đo |
| POST | `/api/repairs/{id}/cancel` | Huỷ phiếu đang chờ xác nhận. 404 không có phiếu, 409 phiếu đã đóng |
| PATCH | `/api/components/{cabinetId}__{tag}` | Body `{"model":"…","serial":"…","installedAt":"2026-11-25"}`; trường `null` để xoá |

`null` là không có mẫu đo hợp lệ, khác với `0` là đã đo và không tiêu thụ. Sự cố còn `active: true` trả 409 khi hoàn tất xử lý. Sự cố đã khôi phục vẫn ở trạng thái `open` tới khi người vận hành nhập ghi chú. Lịch sử trả về 200 bản ghi gần nhất toàn hệ thống cùng **tất cả sự cố chưa xử lý**; các bản ghi cũ hơn vẫn được giữ trong Firestore.

## ESP32 gửi dữ liệu

### Khai báo thiết bị trước lần gửi đầu

`POST /api/devices/register`, header `X-Device-Key` là khóa riêng đã khai báo trong `DEVICE_KEYS_JSON` của backend. Không cần Firebase ID token cho API phần cứng này.

```json
{
  "id": "fan-04",
  "cabinetId": "cabinet-1",
  "name": "Quạt thông gió số 4",
  "type": "fan",
  "ratedPowerW": 1500,
  "thresholds": {
    "minVoltage": 200,
    "maxVoltage": 250,
    "maxCurrent": 10,
    "maxTemperature": 70
  }
}
```

Backend lưu vào `devices/{id}` trong Firestore. Chế độ thật chỉ đọc danh sách này, không tự tạo sáu thiết bị mẫu. Có thể khai báo 1, 4, 8 hoặc nhiều thiết bị mỗi tủ; giao diện tự sắp xếp theo số lượng. Hai tủ có mã `cabinet-1` và `cabinet-2`. `type` hỗ trợ `light`, `fan`, `pump`, `motor`, `other`.

Phản hồi: 201 khi mới tạo, 200 nếu gửi lại cấu hình giống hệt, 409 nếu ID đã có cấu hình khác, 401 nếu khóa sai, 400 nếu cấu hình không hợp lệ. Khởi động lại không tạo thiết bị trùng. Không cho thiết bị tự chuyển tủ/đổi ngưỡng bằng khai báo khác; nếu cần thay cấu hình, người vận hành có quyền Firebase cập nhật document và cấu hình firmware cùng nhau. Không di chuyển thiết bị đã có dữ liệu lịch sử sang tủ khác; dùng ID mới để giữ nguyên ý nghĩa thống kê cũ.

Danh sách gồm cả thiết bị đã khai báo nhưng chưa gửi mẫu và thiết bị mất kết nối; trạng thái được hiển thị riêng. Sơ đồ là phân nhóm **tủ → thiết bị**, không phải bản vẽ dây điện, MCCB, relay hoặc mạng Modbus tự dò. ESP32/gateway phải khai báo đúng danh tính và tủ thực tế. Với gateway nhiều cảm biến, gọi đăng ký một lần cho từng deviceId, sau đó gửi số liệu cho từng ID.

### Gửi số liệu

`POST /api/telemetry`, header `Content-Type: application/json`, `X-Device-Key: <key riêng của thiết bị>`.

```json
{
  "sampleId": "boot_a12b_001",
  "deviceId": "light-a",
  "timestamp": "2026-09-14T03:20:00Z",
  "voltage": 230.4,
  "current": 2.1,
  "powerW": 465.5,
  "energyKwh": 125.376,
  "frequency": 50.02,
  "powerFactor": 0.96,
  "temperature": 35.2
}
```

- `timestamp` phải cách giờ server không quá 10 phút; đồng bộ NTP trên ESP32.
- `sampleId` là duy nhất theo lần khởi động + số thứ tự. Khi thử lại cùng một mẫu, giữ nguyên sampleId và timestamp. Firestore transaction bỏ qua mẫu trùng.
- Nếu chưa đăng ký deviceId, API trả 409 `DEVICE_NOT_REGISTERED`. Firmware cũ chỉ POST số liệu phải được cập nhật hoặc khai báo thiết bị trước bằng API đăng ký.
- `energyKwh` là **bộ đếm tích lũy**, không phải công suất, không phải điện năng riêng một lần gửi. Không đặt lại sau mỗi lần POST.
- `frequency`, `powerFactor`, `temperature` có thể bỏ qua nếu không có cảm biến.
- `202`: đã tiếp nhận / mẫu trùng đã bỏ qua; `400`: sai cấu trúc/giờ; `401`: sai khóa; `409`: dữ liệu cũ hoặc bước tăng điện năng không hợp lý; `429`: giới hạn request; `500`: lỗi backend.
- Mẫu đo gợi ý 10 giây/lần/thiết bị. Giới hạn 300 request/phút/IP. Thiết bị bị coi là mất kết nối khi lần đo cũ hơn 60 giây; tác vụ nền 15 s/lần (`store.sweep`) lưu sự cố mất kết nối kèm thiết bị nghi (ví dụ Q0 tủ tổng đã cắt) và kết thúc tự kiểm tra bị treo. Khi kết nối lại sau >15 phút sẽ lưu sự cố gián đoạn.

## Khoanh vùng thiết bị hỏng, tự kiểm tra và sửa chữa

Mỗi tủ chỉ có một PZEM + CT đo tổng sau cầu dao tổng, nên không đo riêng từng tải. Backend dùng chung bộ máy `frontend/lib/diagnosis.ts` (backend nạp qua `src/diagnosis.js`, cần Node ≥ 22.18 để chạy trực tiếp file `.ts`):

1. **Chữ ký tải.** Mỗi lần một kênh (relay tủ 1, contactor K1/K2 tủ 2) đổi trạng thái đúng một mình, bậc nhảy P (W) và Q (var, `Q = √((U·I)² − P²)`) ở mẫu kế tiếp được học thành chữ ký của khối tải đó (trung bình trượt). Chưa học thì dùng công suất định mức trong danh mục.
2. **Bậc nhảy bất thường.** Bật kênh mà bậc nhảy < max(3 W; 30 %) chữ ký → `unit_dead_<tag>`; < 70 % → `unit_weak_<tag>`; > 160 % + 5 W → `unit_over_<tag>`.
3. **Thiếu tải không có lệnh tắt.** 3 mẫu liên tiếp công suất thấp hơn tổng chữ ký các kênh đang đóng → `load_drop`. Phần thiếu (P, Q) được so với từng tải và từng nhóm tải phía sau MCB/contactor/bộ nguồn; khớp càng sát, điểm nghi càng cao.
4. **Bit trạng thái.** Q0 nhảy, SPD báo lỗi, cửa gió không mở, contactor không hút được chuyển thành danh sách thiết bị nghi.

Mọi sự cố có `suspects: [{cabinetId, tag, name, score, reason, test}]` (điểm 0–1, `test` là cách kiểm tra tại tủ), `reading` (thông số lúc phát sinh) và `recoveredReading` (lúc bình thường lại). Hai tải giống hệt nhau (hai bóng 20 W, hai sò TEC) có cùng chữ ký nên phép đo tổng chỉ thu hẹp được về cặp đó; khi đó dùng tự kiểm tra.

**Tự kiểm tra** (`POST /api/devices/{id}/self-test`): backend xếp lệnh vào `relayCommands` (nguồn `self-test`) để tắt mọi kênh, đo nền, rồi bật riêng từng kênh, chờ node xác nhận + 4 s ổn định, đo bậc nhảy và tắt lại. Xong thì trả các kênh về trạng thái trước khi kiểm tra. Lệnh bật/tắt tay bị từ chối 409 trong lúc kiểm tra. Mỗi pha chờ tối đa 45 s; contactor không phản hồi 25 s được ghi `no_feedback`. `mode: "learn"` lấy số đo lần này làm chữ ký chuẩn (dùng sau khi lắp đặt hoặc thay nhiều tải). Tủ tổng không có ngõ ra nên không tự kiểm tra được.

**Phiếu sửa chữa** (`POST /api/repairs`):

```json
{
  "cabinetId": "cabinet-1",
  "actions": [{ "tag": "E2", "action": "replace", "model": "LED 20 W E27", "serial": "…", "note": "…" }],
  "note": "Bóng E2 cháy dây tóc, thay bóng LED 20 W, đo lại 220 V tại đui.",
  "selfTest": true
}
```

- `action`: `repair` (sửa/chỉnh/đóng lại) hoặc `replace` (thay mới). `actions` có thể rỗng (xử lý không thay thiết bị), tối đa 20, ký hiệu phải thuộc tủ và không trùng.
- Ngay khi lưu: `repairCount` (+1) và `replaceCount` (+1 nếu thay) của từng thiết bị trong `components` tăng; thay mới thì cập nhật model, số seri, ngày lắp và cho học lại chữ ký khối tải đó. Thay PZEM thì bỏ qua sự cố "bộ đếm bị đặt lại" kế tiếp.
- Phiếu ở trạng thái `verifying`, gắn mọi sự cố đang mở của tủ (phiếu ở tủ tổng gắn cả tòa nhà). Mỗi tủ liên quan phải gửi **3 mẫu liên tiếp không còn sự cố**; tủ mất kết nối thì chờ.
- Đạt: phiếu `done`, lưu `before`/`after` theo từng thiết bị đo, các sự cố đã gắn được tự đóng (`status: resolved`, `autoResolved: true`, `repairId`, ghi chú lấy từ phiếu). Phiếu mới cho cùng tủ thay thế phiếu cũ (`superseded`).

`/api/bootstrap` trả thêm `components`, `repairs` (30 phiếu gần nhất), `diagnoses` (theo deviceId: danh sách nghi, chữ ký từng kênh, công suất kỳ vọng/đo, cân bằng tủ tổng = hai tủ tầng + phần còn lại), `selfTests` và `verifying` (số mẫu bình thường liên tiếp).

## Tính điện năng và dữ liệu thiếu

`delta kWh = energyKwh mới - energyKwh trước`. Bản đầu tiên chỉ làm mốc. Transaction cập nhật đồng thời mẫu đo, mốc cuối, điện năng ngày và sự cố.

Nếu qua nửa đêm, điện năng chia tỷ lệ theo thời gian ở hai ngày. Đây là **ước lượng phân bổ**, không phải dữ liệu đo riêng từng phía nửa đêm. Khoảng cách >15 phút hoặc bộ đếm giảm: không cộng khoảng đó, thiết lập mốc mới và tạo sự cố chất lượng dữ liệu. Mẫu không tăng thời gian hoặc điện năng tăng quá công suất định mức × 5 × thời gian (+0,01 kWh dung sai) bị từ chối. Thiết lập đúng `ratedPowerW` trong khai báo thiết bị trước khi dùng.

Tổng hiển thị là tổng **đã ghi nhận**, có thể thiếu khi một/một số thiết bị mất dữ liệu. `coverageSeconds` ở energyDaily/API là số giây có dữ liệu hợp lệ cộng theo thiết bị; không phải phần trăm thời gian toàn hệ thống.

## Collections Firestore

| Collection | Nội dung |
|---|---|
| `devices/{deviceId}` | Danh mục thiết bị thật: tên, tủ, loại, công suất định mức, ngưỡng |
| `readings/{deviceId}` | Lần đo cuối |
| `telemetry/{deviceId}_{sampleId}` | Mẫu đo và khóa chống trùng |
| `energyDaily/{deviceId}_{YYYY-MM-DD}` | kWh/ngày và giây dữ liệu hợp lệ |
| `deviceStates/{deviceId}` | Ánh xạ lỗi đang xảy ra để không tạo trùng cảnh báo; chữ ký tải `units`, nền `base`, tự kiểm tra `test`, xác nhận sửa chữa `verify` |
| `components/{cabinetId}__{tag}` | Thiết bị trong tủ theo bản vẽ: model, số seri, ngày lắp, số lần sửa/thay, lần gần nhất |
| `repairs/{autoId}` | Phiếu sửa chữa: việc đã làm, người ghi, sự cố gắn kèm, thông số trước/sau, trạng thái xác nhận |
| `selfTests/{deviceId}_{testId}` | Kết quả các lần tự kiểm tra đã kết thúc |
| `incidents/{autoId}` | Lịch sử phát sinh, khôi phục, xử lý, người xử lý và ghi chú |

Tạo TTL trên `telemetry.expiresAt` nếu muốn tự xóa mẫu thô sau 30 ngày; TTL không tự bật bằng code. Dữ liệu tổng hợp và sự cố không có TTL. Truy vấn hiện dùng chỉ mục đơn trường mặc định. Không thêm chỉ mục tổng hợp nếu Firebase không yêu cầu.

### Chi phí đọc/ghi

Backend (`FIRESTORE_LIVE=on`, mặc định) giữ listener `onSnapshot` cho `devices`, `readings`, `relayStates`, `deviceStates`, `relayCommands`, `components`, 30 `repairs` mới nhất, sự cố `open` + 200 sự cố mới nhất và `energyDaily` của tháng (`src/live.js`). Listener chỉ tính lượt đọc cho tài liệu thay đổi nên `/api/bootstrap`, `GET /api/devices/:id/relay-commands` (MASTER hỏi 1 s/lần) và vòng quét 15 s không tốn lượt đọc; listener lỗi thì tự quay về truy vấn trực tiếp. Đo trên dữ liệu 3 tủ, 300 sự cố, 25 ngày: bootstrap 323 → 0 lượt đọc. `/api/energy` giữ kết quả các ngày đã qua 10 phút. `ingest` không đọc lại `devices`, chỉ ghi lại `lastSeenAt` của sự cố đang diễn ra tối đa 1 lần/phút (`deviceStates.activeSeen`), bỏ ghi `deviceStates` khi không đổi; `POST /relays` chỉ đọc lệnh đang chờ và bỏ qua lần gửi lặp cùng trạng thái trong 60 s.

Client không truy cập trực tiếp Firestore. Rule trong `firebase/firestore.rules` chặn client, Admin SDK dùng IAM của service account. Nếu Firebase project hiện có ứng dụng khác, ghép rule cho collections của PowerGrid thay vì ghi đè rule của ứng dụng đó.
