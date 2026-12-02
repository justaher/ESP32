# PowerGrid — Giám sát tủ điện ESP32

Web tiếng Việt, giao diện sáng/tối (theo hệ thống hoặc chọn tay), dùng tốt trên điện thoại. Tách **frontend React/TypeScript**, **backend Node.js/Express**, **Firebase Authentication + Cloud Firestore**, firmware ESP32.

**Người nhận code từ Git:** xem [Hướng dẫn bàn giao và kết nối ESP32](docs/BAN_GIAO.md) để chạy từ đầu trên máy khác.

## Chạy giao diện ngay

Yêu cầu Node.js 22.13+ và npm. Mở terminal tại thư mục `ESP32`:

```powershell
npm run setup
npm run dev:fe
```

Mở địa chỉ Local trong terminal (mặc định `http://localhost:3000`). Bấm **Xem thử bảng điều khiển** để dùng dữ liệu mẫu mà không cần Firebase hoặc phần cứng. Bản xem thử chạy bộ mô phỏng `lib/demo.ts` theo đúng hành vi firmware (trễ LoRa ~3–4 s, ESP-NOW ~1,5 s, mở cửa gió trước khi chạy quạt K2, failsafe 120 s) và có các tình huống dựng sẵn: Q0 nhảy, quá dòng tủ 2, K1 không hút, mất LoRa tủ 2. Không ghi database, không giả đăng nhập Firebase. Thoát bằng biểu tượng cạnh tài khoản; trên điện thoại dùng biểu tượng trên thanh đầu trang.

Muốn xem trên điện thoại cùng mạng Wi-Fi: chạy `npm --prefix frontend run dev -- --host 0.0.0.0` rồi mở `http://<IP-LAN-máy-tính>:3000`.

## Chức năng

- Đăng ký, đăng nhập/đăng xuất email và mật khẩu Firebase; đặt lại mật khẩu. Đăng ký thành công tự đăng nhập.
- **Tổng quan:** một dòng kết luận sức khỏe hệ thống (bình thường / cần chú ý / có sự cố) kèm từng điểm kiểm tra: API, node mất kết nối, mất lưới, U/I ngoài ngưỡng, Q0 nhảy, SPD hỏng, cửa gió lỗi, K1/K2 lệch lệnh. Công suất toàn tòa nhà, kWh hôm nay/tháng, cảnh báo chưa xử lý.
- **Sơ đồ hệ thống:** mặt cắt tòa nhà (MSB → tủ tầng 1 / tủ tầng 2 → cụm RTU trên mái) và đường truyền LoRa/ESP-NOW → MASTER → máy chủ → trình duyệt, đổi màu theo trạng thái thật; bấm vào tủ để mở chi tiết.
- **Trang từng tủ (MSB, tầng 1, tầng 2 · RTU):** U/I/P trên thang đo có vùng ngưỡng, kWh, PF, Hz; cây mạch theo bản vẽ; trạng thái Q0/SPD/điện lưới (MSB); điều khiển 4 relay (tủ 1); điều khiển K1/K2 ở AUTO, so lệnh với tín hiệu opto A5 và cửa gió Y1 (tủ 2).
- **Lệnh điều khiển:** hộp xác nhận vẽ đường đi lệnh Web → API → MASTER → LoRa/ESP-NOW → node → relay, nhắc điều kiện AUTO/MAN; báo khi tủ xác nhận hoặc quá 35 s.
- **Kết nối:** chip đồng bộ (thời điểm, độ trễ máy chủ), tuổi số đo từng tủ, đếm ngược failsafe 120 s khi node mất LoRa.
- **Biểu đồ:** xu hướng công suất trong phiên; điện năng tuần/tháng/năm theo tủ (gồm phần tải chung & tổn hao = MSB − tủ 1 − tủ 2), chi phí theo đơn giá, xuất CSV.
- **Cảnh báo & nhật ký:** vòng đời sự cố Phát sinh → Bình thường lại → Xử lý (ghi chú, người xử lý), lọc theo tủ/trạng thái, tìm kiếm; nhật ký vận hành ghi lại mọi lần đóng/cắt, lệnh, mất/có kết nối giữa các lần đồng bộ (lưu trên trình duyệt).
- Thiết bị thật lấy từ Firestore; ESP32 khai báo thiết bị trước khi gửi số liệu, thiết bị mới xuất hiện khi web đồng bộ.
- Tự phát hiện vượt ngưỡng điện áp/dòng điện/nhiệt độ. Giữ cảnh báo tới khi người vận hành xác nhận sau khi hết lỗi.
- Mẫu ESP32 gửi HTTP/HTTPS, NTP, khóa riêng thiết bị và chống cộng điện năng trùng khi retry.

## Cấu trúc

```text
ESP32/
├── frontend/                 # React, TypeScript, Vinext/Vite; cổng 3000
│   ├── app/                  # page.tsx (điều hướng), layout, CSS (globals, powergrid, landing)
│   ├── components/           # Dashboard, CabinetView, SystemDiagram, Charts, Energy, Events, Login, ui
│   ├── lib/                  # types (DataSource), model (giải mã trạng thái, sức khỏe), firebase (API thật), demo (mô phỏng)
│   └── .env.example
├── backend/                  # Node.js + Express; cổng 4000
│   ├── src/catalog.js        # Hai tủ, thiết bị, công suất và ngưỡng
│   ├── src/app.js            # API, xác thực, phân quyền
│   ├── src/store.js          # Firestore transactions
│   ├── src/domain.js         # Tính điện năng, lịch UTC+7, kiểm tra dữ liệu
│   ├── scripts/simulate.js   # Gửi thử vào Firebase project test
│   ├── test/
│   └── .env.example
├── firmware/powergrid_esp32/ # Mẫu ESP32 + PZEM-004T v3 (Arduino IDE)
├── firebase/firestore.rules
└── docs/API.md               # API, schema, công thức và giới hạn
```

`hehe.js` giữ nguyên. Frontend có scaffold Sites nhưng API Node.js là tiến trình riêng; hosting frontend không tự triển khai backend.

## Kết nối Firebase

Mặc định dùng **Cloud Firestore**, chưa phải Realtime Database. Nếu project đang dùng Realtime Database cần đổi adapter backend. Repo không chứa credential thật.

1. Firebase Console → Authentication → Sign-in method → bật **Email/Password**.
2. Người dùng có thể bấm **Đăng ký ngay** trên web để tạo tài khoản; không cần tạo thủ công trong Console. Không có mật khẩu mặc định.
3. Project settings → Your apps → tạo/chọn Web app và lấy `firebaseConfig`.
4. Sao chép `frontend/.env.example` thành `frontend/.env.local`. Điền `NEXT_PUBLIC_FIREBASE_*` tương ứng `apiKey`, `authDomain`, `projectId`, `appId`. Giữ `NEXT_PUBLIC_API_URL=http://localhost:4000` khi chạy local.
5. Tạo Cloud Firestore nếu chưa có. Áp dụng rules trong `firebase/firestore.rules`; nếu project có ứng dụng khác, ghép rules theo collection thay vì ghi đè toàn bộ.
6. Project settings → Service accounts → tạo credential backend. Lưu JSON **ngoài repo**, ví dụ `C:/secure/powergrid-service-account.json`; không đưa private key vào chat/frontend.
7. Sao chép `backend/.env.example` thành `backend/.env`. Điền `FIREBASE_PROJECT_ID`, đường dẫn `GOOGLE_APPLICATION_CREDENTIALS`. Giữ `ACCESS_MODE=registered` để người đăng ký có thể sử dụng hệ thống; `ALLOWED_EMAILS` không bắt buộc ở chế độ này.
8. Tạo khóa thiết bị bằng lệnh dưới, đặt vào `DEVICE_KEYS_JSON`, ví dụ `{"light-a":"<khóa vừa tạo>"}`. Không dùng khóa mẫu.
9. Authentication → Settings → Authorized domains: thêm `localhost` nếu chưa có và hostname frontend thật khi deploy.
10. Chạy backend trong terminal thứ hai, khởi động lại frontend sau khi thay `.env.local`.

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
npm run dev:be
```

Trên web, chọn **Đăng ký ngay**, nhập email/mật khẩu/nhập lại mật khẩu. Tài khoản mới tự đăng nhập và có quyền xem dữ liệu, xử lý sự cố của **cùng hệ thống hai tủ điện**. Chưa tách dữ liệu riêng theo người dùng. Nếu muốn giới hạn người truy cập, đổi `ACCESS_MODE=allowlist` và điền `ALLOWED_EMAILS`; khi đó đăng ký vẫn tạo tài khoản nhưng API chỉ cho email trong danh sách truy cập. Lần đầu chưa có mẫu đo hiển thị `—`, không lấy dữ liệu demo thay thế.

## Kết nối ESP32

Chưa có thông tin cảm biến thật nên firmware là **mẫu ESP32 + PZEM-004T v3 một pha**, không khẳng định phù hợp mọi Arduino hoặc công tơ ba pha.

1. Arduino IDE: cài ESP32 board package, **PZEM004Tv30** (mandulaj), **ArduinoJson 7**.
2. Mở `firmware/powergrid_esp32/powergrid_esp32.ino`.
3. Sao chép `secrets.example.h` thành `secrets.h`, điền Wi-Fi, API_URL, DEVICE_ID/DEVICE_KEY. `secrets.h` được Git bỏ qua.
4. Chỉnh chân UART theo board (mẫu RX16/TX17). Với cảm biến khác, thay `readMeasurements()`, giữ đơn vị V, A, W, kWh tích lũy.
5. Cho ESP32 truy cập máy trong LAN: backend `HOST=0.0.0.0`, firmware `http://<IP-LAN-máy-tính>:4000/api/telemetry`. Cho phép cổng 4000 trên mạng riêng nếu firewall chặn. `localhost` trên ESP32 không phải máy tính.
6. HTTPS cần CA phù hợp trong `ROOT_CA`. Khi đưa lên Internet dùng HTTPS cho cả frontend/backend và đặt `FRONTEND_ORIGIN` đúng frontend.
7. Sketch gửi một deviceId. Dùng nhiều ESP32 hoặc mở rộng gateway đọc nhiều cảm biến và gửi từng deviceId. Muốn số liệu từng thiết bị phải đo riêng từng nhánh; công tơ tổng không tự tách tiêu thụ từng thiết bị.
8. Điền tên, `CABINET_ID`, `DEVICE_TYPE`, `RATED_POWER_W` và ngưỡng trong `secrets.h` theo thiết bị thật. Nếu đã có secrets.h từ bản cũ, bổ sung các trường mới theo `secrets.example.h`. Firmware gọi `/api/devices/register` khi khởi động rồi mới gửi số liệu. Danh mục thật lưu ở Firestore `devices`; phần exampleDevices trong catalog chỉ phục vụ test/mô phỏng.

Không reset bộ đếm kWh sau mỗi lần gửi. Mẫu đầu lập mốc; từ mẫu thứ hai bắt đầu tính điện năng. Thiết bị được coi là mất kết nối sau 60 giây không có dữ liệu mới. Tủ 1 điều khiển trực tiếp 4 relay (đèn, quạt); tủ 2 chỉ gửi lệnh AUTO cho contactor, còn bảo vệ (RCCB, MCB, cầu chì, dừng khẩn) và chế độ MAN nằm trong mạch điện cứng của tủ; lệnh AUTO đi qua relay trung gian 24VDC. Xem [docs/BAN_GIAO.md](docs/BAN_GIAO.md) mục 6b.

## Triển khai bản thật

Bản thật gồm hai tiến trình độc lập: **backend** (Express, cổng 4000, giữ khóa Firebase Admin và khóa thiết bị) và **frontend** (web tĩnh + SSR của vinext, cổng 3000). MASTER ESP32 gửi số liệu và lấy lệnh từ backend; trình duyệt chỉ nói chuyện với backend qua `NEXT_PUBLIC_API_URL`.

1. Cấu hình `backend/.env` và `frontend/.env.local` như mục *Kết nối Firebase* (không đưa file `.env` lên Git).
2. Chạy backend trên máy luôn bật trong mạng của tủ (máy tính phòng kỹ thuật, mini PC…): `HOST=0.0.0.0`, rồi `npm --prefix backend start` (hoặc chạy bằng `pm2`/dịch vụ Windows để tự khởi động lại).
3. Build và chạy frontend:

```powershell
npm run build
npm --prefix frontend run start
```

4. Truy cập từ xa: đưa cả hai qua HTTPS (reverse proxy như Caddy/Nginx, hoặc Cloudflare Tunnel) với hai tên miền/đường dẫn riêng; đặt `NEXT_PUBLIC_API_URL` = địa chỉ HTTPS của backend **trước khi build**, `FRONTEND_ORIGIN` của backend = địa chỉ frontend, và thêm hostname frontend vào Firebase Authentication → Authorized domains.
5. Frontend cũng có thể lên Cloudflare Workers (`vite.config.ts` đã có plugin Cloudflare): `npx @vinext/cloudflare deploy` trong `frontend`. Backend vẫn phải chạy riêng như bước 2.
6. **Firebase Hosting** (web tĩnh, `firebase.json` + `.firebaserc` ở thư mục này):
   - Cài và đăng nhập CLI một lần: `npm i -g firebase-tools`, `firebase login`.
   - Đặt trong `frontend/.env.production.local`: các biến `NEXT_PUBLIC_FIREBASE_*`, `NEXT_PUBLIC_SITE_URL=https://<project-id>.web.app` và `NEXT_PUBLIC_API_URL` = địa chỉ **HTTPS** của backend (trang HTTPS không gọi được API `http://`). Script `npm --prefix frontend run build:firebase` kiểm tra các biến này rồi xuất web tĩnh ra `frontend/dist/client`.
   - Backend thêm `https://<project-id>.web.app,https://<project-id>.firebaseapp.com` vào `FRONTEND_ORIGIN`; Firebase Authentication → Authorized domains đã có sẵn hai tên miền này.
   - `firebase deploy --only hosting,firestore` (tự chạy build:firebase trước khi tải lên; `firestore` triển khai `firebase/firestore.rules` chặn mọi truy cập trực tiếp và bật TTL 30 ngày cho `telemetry.expiresAt`).
   - Xem thử bản tĩnh trước khi deploy: `firebase serve --only hosting` hoặc `python -m http.server 5050 --directory frontend/dist/client`.
7. Sau khi deploy: đăng nhập, kiểm tra chip đồng bộ xanh, cả ba tủ "Trực tuyến", thử bật/tắt một relay tủ 1 và xem nhật ký ghi nhận lệnh.

## Kiểm tra

```powershell
npm test
cd frontend
npx tsc --noEmit
npm run build
```

Test bao gồm quyền API, dữ liệu không hợp lệ, lịch UTC+7, kWh qua nửa đêm, reset/mất dữ liệu và cảnh báo. Chưa kiểm tra Firebase thật hoặc nạp board vì thiếu cấu hình/phần cứng. Cần thử với thiết bị thực trước khi dùng vận hành.

Số liệu cập nhật mỗi 10 giây (bản xem thử 5 giây), biểu đồ điện năng mỗi phút. Chỉ cộng khoảng đo hợp lệ; khoảng gián đoạn >15 phút bị bỏ qua và tạo sự cố khi kết nối lại. Phân bổ điện năng qua nửa đêm theo tỷ lệ thời gian. Xem `docs/API.md` để biết giới hạn và schema. Màn hình lịch sử gồm tối đa 200 sự cố gần nhất toàn hệ thống và mọi sự cố chưa xử lý; bản ghi cũ hơn vẫn lưu database.

Để mô phỏng đường truyền: dùng Firebase project **test riêng**, cấu hình backend rồi đặt `ALLOW_SIMULATED_WRITES=true`, chạy `npm run simulate` trong `backend`. Lệnh ghi dữ liệu thử vào database đã cấu hình, không dùng trên project dữ liệu thật. Demo trên web không cần lệnh này.

## Tham chiếu

- [Firebase: email/mật khẩu](https://firebase.google.com/docs/auth/web/password-auth)
- [Firebase Admin: ID token](https://firebase.google.com/docs/auth/admin/verify-id-tokens)
- [Firestore transactions](https://firebase.google.com/docs/firestore/manage-data/transactions)
- [PZEM-004T v3](https://github.com/mandulaj/PZEM-004T-v30)
- [ESP32 TLS client](https://github.com/espressif/arduino-esp32/blob/master/libraries/NetworkClientSecure/README.md)
