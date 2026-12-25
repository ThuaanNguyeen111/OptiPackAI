# OptiPackAI Mobile (React Native — đang thay app Flutter ở `mobile/`)

Expo SDK 58 + expo-router + NativeWind 4 (Tailwind 3). App Flutter ở `mobile/` vẫn là bản chạy thật cho tới khi bản này làm đủ màn của mọi vai trò.

## Chạy thử

Cần Node ≥ 20. Lần đầu chạy `npm install`.

```bash
cd mobile-rn
npm install
npx expo start         # hiện mã QR; bấm w = web, a = emulator Android, r = tải lại
```

- **Điện thoại thật**: cài Expo Go (bản hỗ trợ SDK 58), dùng chung Wi-Fi với máy tính, quét mã QR (Android quét trong Expo Go, iPhone quét bằng Camera). Không kết nối được thì Windows Firewall đang chặn cổng 8081: cho phép Node.js qua, hoặc chạy `npx expo start --tunnel`.
- **Trình duyệt**: `npx expo start --web`.
- **Emulator / dev build** (khi thêm thư viện native mà Expo Go không có): `npm run android`, cần Android Studio + SDK.
- **Màn hình trắng hoặc bản cũ**: `npx expo start --clear`.
- **Web đổi màu** (`fe/src/styles/tokens.css`): chạy `npm run tokens`, rồi tải lại app.

### Nối BE

Chép `.env.example` thành `.env.local` rồi sửa, sau đó chạy lại `npx expo start --clear`:

- `EXPO_PUBLIC_API_BASE_URL`: để trống thì emulator Android dùng `http://10.0.2.2:3000`, web dùng `http://localhost:3000`. Điện thoại thật phải dùng IP LAN của máy chạy BE, và điện thoại phải cùng Wi-Fi (chế độ `--tunnel` chỉ mở Metro, không mở BE).
- `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`: client **Web** của BE (`GOOGLE_CLIENT_ID`).
- **Thử trên web**: BE chỉ cho CORS từ `localhost:5173` và `3001`, nên chạy `npx expo start --web --port 3001` (hoặc thêm `http://localhost:8081` vào `CORS_ORIGIN` của BE).
- **Đăng nhập Google** cần OAuth client **Android** (package + SHA-1 của keystore ký app) nằm **cùng dự án Google Cloud** với client Web của BE. Không chạy trên web và Expo Go, phải dùng dev build (`npm run android`).
- **Push FCM (Android)** dùng project Firebase `optipackai-f1cb6`, `google-services.json` của package `vn.optipack.optipack_mobile.rn` và kênh `optipack_alerts`. BE cần `FCM_SERVICE_ACCOUNT_FILE` trỏ tới service account cùng project Firebase. File service account để trong `mobile/keys/` (gitignore), chỉ BE đọc. Khi triển khai, cập nhật Secret `optipackai-fcm` bằng service account của project này. Sau khi cập nhật cấu hình, chạy `npx expo prebuild --platform android` rồi `npm run android`. Đăng nhập, cấp quyền thông báo và thử giao việc cho tài khoản đang đăng nhập. iOS, web và Expo Go tiếp tục dùng thông báo trong app.

Package Android tạm là `vn.optipack.optipack_mobile.rn` để cài song song với app Flutter.
Lúc thay hẳn: đổi về `vn.optipack.optipack_mobile`, ký bằng keystore trong `mobile/keys`, chép `google-services.json` (nếu khác keystore thì đăng nhập Google hỏng và không cài đè được).

## Kiểm tra

```bash
npm run typecheck && npm run lint && npm test
```

## Style lấy từ web

- **Màu**: chỉ có một nguồn là `fe/src/styles/tokens.css`. `npm run tokens` sinh ra `src/theme/tokens.json`. Test `__tests__/tokens-test.ts` báo lỗi khi web đổi màu mà chưa sinh lại. Không sửa màu tay trong mobile.
- **Tên lớp giống web**: `bg-primary`, `text-ink-muted`, `border-line`, `bg-danger-soft`, `border-success/40`… (lấy từ `@theme inline`), cộng thêm `stage-*`, `status-*`.
- **Sáng/tối**: `ThemeProvider` đặt bộ biến `--ui-*` ở gốc cây giống `html.light` / `html.dark`. Không dùng biến thể `dark:`.
- **Phông**: Inter. Dùng `font-medium`, `font-semibold`… như web; trên mobile các lớp này đổi file phông, vì Android không tự chọn đúng file theo độ đậm.
- **Bo góc** `xs 4 / sm 6 / md 8 / lg 12 / xl 16`, icon `lucide-react-native`.
- **Kích thước riêng mobile**: nút và ô nhập cao 48–52px (web chỉ 32–40px) để bấm được bằng một tay.
- **Component** ở `src/components/ui/`, cùng tên với `fe/src/components/ui/`. Màn hình chỉ dùng các component này. Màu cho icon / vòng xoay lấy qua `useTheme().hex['ui-…']`.

## Tiến độ chuyển đổi

| # | Phần | Trạng thái |
|---|---|---|
| 0 | Khung Expo + NativeWind + màu từ web + màn đăng nhập (chỉ giao diện) | xong |
| 1 | ApiClient (refresh xoay vòng), đăng nhập thật + MFA + Google, khoá 72 giờ, quên / đổi mật khẩu, tab theo vai trò | xong, kể cả con cú ở màn đăng nhập (`packages/shared` để lại tới khi dùng chung kiểu dữ liệu ở giai đoạn 2) |
| 2 | Kho: lấy hàng, quét, hàng đợi offline (giữ 8 quy tắc trong `mobile/README.md`) | có Lấy hàng, tra tồn theo ô/SKU, Hàng hoàn về kho (nhận, kiểm); nhập kho, kiểm kê, chuyển ô còn mở |
| 3 | Đóng gói | màn native từ 17/12: hàng đợi 4 tab, chấp nhận/từ chối kế hoạch, quyết định thiếu hàng, từng kiện in phiếu → in tem → cân → ảnh → niêm phong, hoàn tất. Hình 3D + hướng dẫn: trang `/embed/packing/...` của web nhúng trong màn (`EmbedView`). Đổi thùng, chuyển món, xếp tay, xem lại kiện lệch cân: bản web |
| 4 | Giao hàng | màn native từ 17/12: 8 tab, quét nhãn, tạo vận đơn & in nhãn, giao thành công/thất bại có ảnh, giao lại, chọn và đổi ca lấy hàng, Lịch bàn giao có quét kiện. Giao chung chuyến, sửa địa chỉ, huỷ ở hãng: nút mở bản web |
| 5 | Chủ shop / Admin, thông báo + FCM | native từ 17/12: Tổng quan (biểu đồ svg), Đơn hàng (tìm, hủy phía người bán), Nhóm đơn (5 chặng, giao người lấy, lịch sử), Trả hàng. Thiết lập, Báo cáo, Lịch sử, Sự cố vẫn mở web (bảng tự thành thẻ trên màn hẹp). Thông báo chạm → màn app nếu có. FCM Android đã tích hợp |
| 6 | Thay app, xoá `mobile/` | chưa |

Mỗi phần port luôn test Dart tương ứng trong `mobile/test/` sang jest.

### Cách lai (10/12/2026, user chốt)

Từ 17/12 mọi tab việc là màn native (xem bảng trên). Các trang trong Menu chưa có màn riêng (Thiết lập, Báo cáo, Lịch sử…) mở **đúng trang web** (`src/components/WebPage.tsx`) nên nghiệp vụ và giao diện luôn khớp web, sửa một chỗ:

- App đưa phiên qua fragment `#embed=1&t=<access>&r=<role>&a=<API>` (không gửi lên máy chủ). Web (`fe/src/lib/embed-session.ts`) không tự xoay refresh token: hết hạn thì hỏi app (`optipack:token-request`), app làm mới bằng `ApiClient.accessTokenFor` rồi trả token.
- PDF (phiếu đơn hàng, nhãn, phiếu bàn giao, phiếu kho): web gửi `optipack:document` + đường dẫn API, app tải bằng token rồi mở bảng chia sẻ. Đăng xuất trên web = app đăng xuất.
- Địa chỉ web: `EXPO_PUBLIC_WEB_BASE_URL` (mặc định https://optipack.io.vn). Web phải có bản deploy chứa `embed=1` thì tab web mới tự đăng nhập.
- Logic dùng chung với web (kiểu dữ liệu, đọc response, nhãn trạng thái) nằm ở `../packages/ops-core` (Metro `watchFolders`, tsconfig `paths`, jest `moduleNameMapper`). Build ở bản chép ngắn đường dẫn (vd `C:\b\m`) thì chép cả `packages/ops-core` sang `C:\b\packages\ops-core`.
- Cài lên điện thoại (Android, cắm USB, bật Gỡ lỗi USB): `npx expo prebuild --platform android` rồi `cd android && ./gradlew assembleRelease`, cài `android/app/build/outputs/apk/release/app-release.apk` bằng `adb install -r`. Bản release ký bằng debug keystore: đăng nhập Google chỉ chạy khi SHA-1 của keystore đó đã khai trong OAuth client Android.

### Thử luồng Lấy hàng

- Dùng tài khoản nhân viên kho hoặc Admin có quyền Lấy hàng. Với nhóm chưa phân công, nhân viên có thể nhận việc và Admin có thể phân công tự động. Khi nhóm ở trạng thái **Đang lấy**, màn hình mở thẳng camera: quét mã ô kệ hoặc SKU là ghi luôn số món còn cần rồi nhảy sang ô kế tiếp. Muốn lấy ít hơn thì bấm **−** trước khi quét; mã mờ thì bấm **Nhập mã**. Chỉ mã nằm giữa khung ngắm mới được nhận, để không ghi nhầm nhãn ô bên cạnh.
- Mở nhóm khi có mạng trước khi đi lấy. App giữ chi tiết nhóm mở gần nhất và lưu lượt quét chờ gửi theo tài khoản. Khi có mạng lại, app tự gửi trong vòng 15 giây nếu đang mở nhóm, hoặc chạm dòng **Mất mạng** để gửi ngay. Hoàn tất lấy hàng và báo thiếu cần kết nối máy chủ.
- Cập nhật BE trước khi thử quét. App dùng `pickRound` và `expected_pick_round` để phát hiện lượt lấy đã đổi, cùng `client_event_id` để gửi lại lượt quét an toàn.

### Tra tồn kho

- Nhân viên kho mở tab **Kho**. Admin mở **Thêm → Kho (quét mã)**. App dùng kho đang hoạt động.
- **Theo ô** lọc trạng thái chứa hàng của cả ô, kể cả ô chưa gán SKU. **Theo SKU** lọc từng dòng tồn tại ô. Chạm một dòng có mã, dùng camera, hoặc nhập mã ô để mở chi tiết.

## Cấu trúc

```
src/
  app/                 route (expo-router). login, forgot-password; (app)/ chỉ vào được khi đã đăng nhập
    (app)/(tabs)/      thanh tab dưới, đổi theo vai trò + trang Admin bật (features/home/tabs.ts)
  features/auth/       auth-store (zustand), auth-repository (/auth/*), login-logic, role-permissions, google-sign-in
  lib/api/             ApiClient (fetch, tự refresh, chỉ 1 lần refresh cùng lúc) + ApiError
  lib/storage/         token trong SecureStore (Keystore/Keychain)
  components/ui/       bộ component theo web
  theme/               màu sinh từ web + ThemeProvider
```

Quy tắc ApiClient (giống app Flutter, đừng phá): refresh token xoay vòng nên nhiều request 401 cùng lúc chờ chung **một** lần refresh. Mất mạng hoặc BE 5xx lúc refresh thì **không** đăng xuất. BE từ chối refresh thì xoá phiên và về màn đăng nhập.
