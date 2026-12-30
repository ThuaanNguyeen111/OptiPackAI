# FE — Việc còn phải làm để khớp Backend

> **Phiên bản 4.0 — 28/10/2026.** Đối chiếu code FE trên `main` (28/10, sau khi Thuận báo đã làm hết): **28/30 dòng cũ đã nối thật** trên màn; **dòng 30 (khung 3D) và dòng 6 (tuỳ chọn) chưa làm** → đưa lại lên bảng việc bên dưới. Cùng ngày rà luồng đơn gộp từ đầu đến giao: thêm dòng 4–5 (màn lấy hàng đơn gộp, mục 3); tối 28/10 thêm dòng 6 (khoá "Đóng nhanh" nhóm ≥ 2 đơn, mục 3.3); khuya 28/10 BE có API Bảng điều khiển → dòng 7 (mục 4), dòng 3 chỉ còn phần Product Master; 29/10 giao hỏa tốc AURELLE 3 giờ → dòng 8 (mục 5). 31/10 quy tắc gộp đơn bổ sung (AI dịch câu chữ) → dòng 9 (mục 6). Phần đã xong → thu gọn vào [phụ lục ✅](#phụ-lục--đã-hoàn-thành) cuối file (bấm để mở lại chi tiết khi cần tra). Phần trên chỉ ghi **việc FE đang phải làm**. 31/10: tích hợp **Tiki** (dòng 11, mục 8). 10/11: **ảnh bằng chứng** (dòng 17, mục 14 — chặn nút Giao thành công của vận đơn shop tự giao). 10/11 tối: thông báo `picking_assigned` (dòng 18, mục 15). 09/11: văn phong prompt AI hướng dẫn đóng gói (dòng 20, mục 17).
> Lịch sử phiên bản: 3.5 (28/10, thêm 1h) · 3.4 (25/10, đối chiếu FE) · 3.3 (23/10, 1e–1g) · 3.2 (22/10 chiều, 1d) · 3.1 (22/10, 1b) · 3.0 (21/10). Lịch sử chi tiết ở `CLAUDE.md`.

**Quy ước chung (giữ nguyên):** mọi nút đổi trạng thái gửi `expected_version` = `version` đọc lần gần nhất; `409 *_CONFLICT` → tải lại rồi cho bấm lại. Lỗi luôn là `{ error_code, message, details }` — hiện `message`, rẽ nhánh theo `error_code`. `fe/src/lib/api.ts` đã tự gắn token, tự refresh khi 401, có `apiRequestBlob` để tải PDF.

---

## 0. Việc FE đang phải làm

> ℹ️ **19/12/2026 — Thuận sửa thẳng trên web (AOFP-630), không phải việc còn lại:** đơn Tiki giao như mọi đơn. `ShippingPage.tsx` bỏ `marketplacePickup` (khung "Tiki dropship — shipper Tiki tự tới lấy", nút in nhãn Tiki, chặn gộp chuyến, các câu lỗi `SHP_MARKETPLACE_PICKUP`) → đơn Tiki có ô chọn hãng, báo giá, tem hãng như AURELLE. `MarketplaceOrderDetailScreen.tsx` bỏ khối "Giao qua sàn (dropship)". File `MarketplaceFulfillmentBlock.tsx` còn nhưng không màn nào dùng. Việt pull về là có, không cần làm thêm.
>
> 🔄 **17/12/2026 (trưa) — sau PR #509 (Việt, AOFP-598 – 601):** dòng 28, 32, 34 – 43 đã xong trên web (đã dò đúng hàm / mã lỗi / field trong `fe/src`) → thu vào phụ lục. Sửa dòng 23: 20.3 – 20.5 **không còn chờ backend** — nghiệp vụ phiếu nhập đổi 09 – 11/12 nên BE làm theo cách khác (đã có trên web ở mục 33.6 và 40); chỉ 20.8 là thật sự chưa có ở BE. Bảng còn 4 dòng.
>
> 🔄 **17/12/2026 (chiều):** rà nốt từng mục con của dòng 23, 31, 33 → đóng cả 3, thu vào phụ lục. **20.8** (nhãn nguồn ảnh) và **30.4** (chặn sớm trần vỏ/tải thùng) chốt **không làm**: 20.8 BE chưa có trường; 30.4 luật "tải > vỏ" BE đã bỏ từ 09/12, các trần còn lại BE chặn và báo lỗi rõ. Bảng chỉ còn dòng 19 (việc cấu hình SHA-1 của Thuận, không phải code web).
>
> 🆕 **17/12/2026 (tối):** thêm dòng 44 / mục 43 — làm lại trang Nhóm đơn cho rõ vai trò (Thuận chốt làm cả 5 việc). Chỉ sửa trang Nhóm đơn, không đụng trang khác.
>
> 🔄 **16/12/2026 — rà lại bảng theo code `fe/src` trên nhánh hiện tại (sau PR #491):** dòng 29 và 30 đã xong hết → thu vào phụ lục; các dòng khác ghi rõ phần nào đã có, phần nào chưa (tìm đúng tên hàm / mã lỗi / field trong `fe/src`, chưa bấm thử trên màn). Thêm dòng 43 (nút trong email mở đúng trang sau khi đăng nhập).
>
> 06/12/2026: các dòng và mục đã xong được thu vào [phụ lục ✅](#phụ-lục--đã-hoàn-thành) cuối file. Phần còn lại của dòng 10, 22, 25 (chuyển món giữa kiện, ngừng riêng 1 sàn, `orders[].explanation`) đã gom vào mục 29.

| # | Việc | Mục | Ước lượng | Trạng thái |
|---|---|---|---|---|
| 19 | 🆕 11/11 **Đăng nhập Google trên app mobile** (nhóm mobile làm, web không đổi): nối nút "Tiếp tục với Google" bằng `google_sign_in` → `POST /auth/google/mobile { id_token }`; đăng xuất gửi thêm `push_token` | 16 | Vừa | 🟡 Rà 16/12: app đã nối (`auth_repository.dart` gọi `POST /auth/google/mobile`, `google_sign_in` trong `pubspec.yaml`). Chỉ còn Thuận thêm SHA-1 từng máy vào Google Cloud |
| 44 | 🆕 17/12 **Trang Nhóm đơn rõ vai trò "điều phối kho"** (chỉ sửa trang Nhóm đơn): thẻ tóm tắt việc kẹt, gom 13 tab thành 5 chặng, danh sách đơn + món trong khung chi tiết, người lấy / người đóng + nút giao việc (Admin), nút "Bước tiếp theo", dọn cột Kênh + 6 hàm API cũ | 43 | ~1 – 1,5 ngày | ✅ 17/12 43.1 – 43.6 xong trên web (thẻ tóm tắt, đơn + món trong nhóm, cột Người làm + hộp giao người, 5 chặng, nút Bước tiếp theo, dọn 6 hàm API). Chưa bấm thử trên dữ liệu thật phần giao người thật và các thẻ khi có nhóm hỏa tốc trễ |
| 45 | 🆕 20/12 **Thay thế SKU nội bộ bị siết** (BE AOFP-649, `API_LIST.md` mục 46): chỉ đổi danh mục / số mẫu khi SKU chưa nối sàn; mọi nút ở khung chi tiết SKU có kiểm và ghi lý do khi bị khoá | — | — | ✅ 20/12 web đã làm (AOFP-650): form Thay thế mới (danh mục + số mẫu, màu/size chỉ đọc, gọi `replace-check`, hộp xác nhận), khoá Tắt / Xoá hẳn khi còn nối sàn, nút Bật lại, Lưu kiểm tên 2–150 và không đổi thì khoá, Bỏ nối có hộp xác nhận, Nối khoá khi SKU tắt, form Tạo SKU liệt kê còn thiếu gì. Chưa bấm thử trên dữ liệu thật |
| 46 | 🆕 25/12 **Tiền của đơn** (BE `API_LIST.md` mục 55): khung tiền ở Tổng quan, tiền lỗ và sửa phí ship ở Trả hàng, tab "Kiện mất, hỏng", 3 lựa chọn thùng khi kiểm hàng, khách trả ship ở Vận chuyển, tiền ở chi tiết đơn | 46 | Lớn | Còn Vận chuyển và Chi tiết đơn |
| 47 | 🆕 25/12 **Tổng quan thành bảng kinh doanh** (issue #650, BE `API_LIST.md` mục 56): 4 ô đầu trang, tỷ lệ giữa các bước, chi phí mỗi đơn, 10 sản phẩm bán chạy, đưa Việc theo bước xuống cuối | 47 | Vừa | ✅ 26/12 (AOFP-822, 829) |
| 48 | 🆕 25/12 **Nối Trả hàng và Lịch sử vào web** (BE `API_LIST.md` mục 55, 57): tab và ô tìm do BE, ngăn chi tiết có chi phí và dòng thời gian, lựa chọn thùng hoàn về lúc kiểm hàng, Lịch sử có mã nhóm và nội dung phiếu | 48 | Lớn | ✅ 26/12 (AOFP-819, 820, 822) |
| 49 | 🆕 26/12 **Tổng quan thêm khối vận hành, trang Báo cáo mới, nút "Tất cả"** (BE `API_LIST.md` mục 58) | 49 | Lớn | BE xong, chờ nối vào web |
| 52 | 26/12 **Ô giá nhập khi nhập kho** (BE `API_LIST.md` mục 59): web đã gửi giá. App không làm phần nhập kho nữa | 52 | Vừa | ✅ Web 26/12, phải lên main cùng BE |
| 50 | 26/12 **Tiền lời ở Tổng quan, chi tiết đơn; nút Sửa giá lô** (BE `API_LIST.md` mục 59, 60) | 50 | Vừa | 🔴 BE xong, web chưa làm |
| 51 | 26/12 **Tổng quan: ô dự kiến, ô lỗ, chi phí mỗi đơn, 4 ô đầu trang** (BE `API_LIST.md` mục 61), web và app | 51 | Vừa | 🔴 BE xong, giao diện chưa làm |

**Quy ước chung** ở đầu file vẫn áp dụng. Chưa bấm thử trên dữ liệu thật — ô nghiệm thu ở phụ lục vẫn là việc của người test.

---

## 46. 🆕 25/12/2026 — Tiền của đơn (dòng 46)

API ở `API_LIST.md` mục 55. Chi phí trả về là số âm; số `null` nghĩa là "Chưa tính", không hiện 0 đ.

- [x] **Tổng quan:** khung tiền `GET /dashboard/money`, bấm từng dòng gọi `/dashboard/money/entries?line=`. Biểu đồ đơn theo ngày và tỷ lệ trả hàng lấy từ `/dashboard/orders-by-day`. "7 ngày" gửi `from` = 0 giờ của 6 ngày trước (giờ VN), trước đây ra 8 ngày. ✅ 25/12 `DashboardPage.tsx`, `components/dashboard/`.
- [x] **Tổng quan, khung riêng Lazada và Tiki:** `/dashboard/orders-by-day` → `total.byPlatform[]` (`platform` = `lazada`, `tiki`): `ordersDelivered` và `revenueNetVnd`. Chỉ cộng tiền đơn đã giao, không có ship, bao bì, trả hàng, lời lỗ. Khung tiền AURELLE, Chợ Phiên ghi rõ "Chỉ tính đơn AURELLE và Chợ Phiên".
- [x] **Tổng quan, tab Đơn hàng, bảng theo sàn:** cột Đơn hủy lấy `byPlatform[].ordersCanceled` của `/dashboard/orders-by-day`, có ở cả `total` và từng `days[]`. Không cần nút "Xem" nữa. Sàn không có đơn trong ngày thì không có dòng, hiện 0.
- [x] **Trả hàng (Admin, Chủ cửa hàng):** cột Tổng lỗ (`cost.totalVnd`), bảng chi phí, nút sửa phí ship `PUT /returns/:id/return-shipping-fee`, xếp theo `sort`, dòng tổng `totals`.
- [x] **Trả hàng, tab "Kiện mất, hỏng":** `GET /shipments/lost-parcels`, nhập tiền `PUT /shipments/:id/parcels/:parcelNo/compensation`.
- [x] **Kho, kiểm hàng trả (`WarehouseReturnsPanel.tsx`):** gửi `box_state`; chọn "Thùng của shop, dùng lại được" thì bắt buộc kèm `packaging`. Không chọn sẵn kết quả kiểm.
- [ ] **Vận chuyển:** hiện `customerShippingVnd` cạnh giá hãng báo. Không hiện tiền bồi thường ở trang này.
- [ ] **Chi tiết đơn:** `GET /dashboard/money/order-groups/:groupId`, chỉ Admin và Chủ cửa hàng.
- [x] **Lịch sử:** 2 loại dòng mới tự có, câu mô tả đã kèm số cũ → số mới.

---

## 47. 🆕 25/12/2026 — Tổng quan thành bảng kinh doanh (dòng 47, issue #650)

API ở `API_LIST.md` mục 56. Dùng `salesTiles`, `orderSteps`, `operatingCosts` của `@optipack/ops-core/dashboard-money`, không tính lại trong component. App (`mobile-rn/src/features/overview/`) đã làm xong, web phải cùng tên, cùng số, cùng thứ tự.

- [x] 4 ô đầu trang, tính cả 4 sàn, ghi riêng phần AURELLE và Chợ Phiên, phần Lazada và Tiki; so với kỳ trước.
- [x] Cần xử lý ngay thành dải mảnh, chỉ hiện khi có việc. Việc theo bước xuống cuối trang, thu gọn được.
- [x] Đơn nhận trong kỳ đã đi tới đâu (`progress`). Giữ 4 số việc làm trong kỳ, ghi rõ là cách đếm khác.
- [x] Rê chuột vào ngày: đơn nhận, đã giao, hai số doanh thu, đơn hủy.
- [x] Chi phí vận hành mỗi đơn, có kỳ trước. 10 sản phẩm bán chạy.
- [x] Tab Đơn hàng, bảng theo sàn: tỷ lệ hủy, số món đã bán.
- [x] Bấm việc ở Tổng quan mở đúng danh sách đã lọc ở Vận chuyển, Trả hàng, Đóng gói, Đơn hàng. "Chờ xác nhận hủy" mở `/app/orders?need_cancel_confirm=true`, gọi `GET /orders?need_cancel_confirm=true`.
- [x] Hai chỗ chữ: thùng carton tách "Kỳ trước …" và "Kỳ này giảm …"; báo cáo đóng gói tải lỗi thì ghi "Chưa tải được số kiện".
- [x] Ba dòng loại phiếu trả đếm đúng kỳ (`returns.byType`), bỏ ghi chú "đếm mọi phiếu từ trước đến nay".

---

## 48. 🆕 25/12/2026 — Nối Trả hàng và Lịch sử vào web (dòng 48)

API ở `API_LIST.md` mục 55 và 57. Kiểu và hàm đọc phiếu trả có sẵn trong `packages/ops-core/src/returns.ts` (`mapReturnRequest`, `mapReturnListExtras`).

- [x] Trả hàng: tab, số trên tab, tìm, lọc, xếp, phân trang đều lấy từ `GET /returns`, bỏ cách tải 100 phiếu rồi lọc trên máy.
- [x] Ngăn chi tiết: chi phí, sửa phí, dòng thời gian, tên người, mã ô. `totalVnd: null` ghi "Chưa tính", không ghi 0 ₫.
- [x] Tab Kiện mất, hỏng và nhập tiền bồi thường (Store Owner, Admin).
- [x] Vai trò không xem tiền: không hiện cột, ô, tab nào về tiền lỗ.
- [x] Trang Kho, kiểm hàng trả: gửi `box_state` (chỉ thêm lựa chọn trong khối Thùng / vật tư hoàn, không làm lại trang Kho).
- [x] Tổng quan: Hỏa tốc sắp hạn mở Nhóm đơn với `?express=1&due_soon=1`, gửi `is_due_soon=true&hide_demo=true`.
- [x] Lịch sử: một ô tìm `q`, mã nhóm, nội dung phiếu trả, số tiền cũ và mới.
- [x] Lịch sử: lọc ngày theo giờ Việt Nam (đang tính theo UTC, lệch 7 tiếng).

---

## 49. 🆕 26/12/2026 — Khối vận hành ở Tổng quan và trang Báo cáo (dòng 49)

API ở `API_LIST.md` mục 58. Nháp giao diện: `_to_delete/xem-thu-bao-cao/`.

- [ ] Bộ chọn ngày: nút "Tất cả" lấy `firstOrderDay` từ `GET /dashboard/bounds`; `null` thì chỉ hôm nay. Ẩn phần so sánh khi chọn "Tất cả".
- [ ] Tổng quan: Tổng chi phí xử lý đơn (`summary.costs.shippingCostVnd + packagingCostVnd`), vật liệu, tỷ lệ hoàn tất, thời gian hoàn thành, năng suất kho lấy từ `GET /dashboard/operations`. Mọi thời gian là phút, web tự đổi ra giờ.
- [ ] Trang Báo cáo: 5 mục, quyền `analytics`.
- [ ] Số `null` ghi "Chưa có"; riêng túi zip `costVnd: null` ghi "Chưa tính". Dòng nhân viên `id: ''` ghi "Không rõ người".
- [ ] Nút xuất: `apiRequestBlob('/dashboard/report/export?…')`, tên file đọc ở header `Content-Disposition`. CSV có thể trả về `.csv` hoặc `.zip`. Hiện `message` khi 409 `DASH_REPORT_EMPTY`.
- [ ] 🆕 27/12 (AOFP-849): Báo cáo dùng `operations.shipping.byCarrier[]`, `shipping.trend[]` (vận đơn, phí, giao xong theo hãng và theo ngày) và `operations.trend[].parcels`, `units` (kiện, món theo ngày đóng xong).
- [ ] 🆕 27/12 (AOFP-848): trang Lấy hàng hiện `name`, `variation` của từng món; thêm hai trường vào `WarehousePickingListItem`. `null` thì chỉ hiện SKU.

---

## 16. 🆕 11/11/2026 — Đăng nhập Google trên app mobile (dòng 19)

**Ai làm gì:** Thuận làm phần Google Cloud (mục 9d bước A trong `MOBILE_UPDATE_CHECKLIST.md`) và gửi cho nhóm **client id Web** (`GOOGLE_CLIENT_ID` của BE — không phải secret). Nhóm mobile làm phần app (mục 9d bước B). **Web (`fe/`) không phải sửa gì** — luồng Google web cũ giữ nguyên.

**Mỗi bạn chạy `flutter run` trên máy mình:** chạy `cd mobile/android` → `.\gradlew signingReport`, gửi Thuận dòng `SHA1:` mục `Variant: debug` để thêm vào Google Cloud. Chưa thêm SHA-1 của máy mình thì chọn tài khoản xong sẽ báo `canceled`.

**Việc trong app (`mobile/`):**
1. `pubspec.yaml`: thêm `google_sign_in: ^7.2.0` → `flutter pub get`.
2. Khởi tạo 1 lần (VD trong `main.dart` hoặc lúc mở màn đăng nhập): `await GoogleSignIn.instance.initialize(serverClientId: const String.fromEnvironment('GOOGLE_SERVER_CLIENT_ID'));` — chạy app với `--dart-define=GOOGLE_SERVER_CLIENT_ID=<client id Web>`.
3. `mobile/lib/features/auth/login_screen.dart` (khoảng dòng 331–337): bỏ chữ "(chờ BE)", mở khoá nút. Bấm nút → `final user = await GoogleSignIn.instance.authenticate();` → `final idToken = user.authentication.idToken;` → gọi `POST /auth/google/mobile` body `{ "id_token": idToken }`.
4. Response **giống hệt `POST /auth/login`** (`access_token`, `refresh_token`, `must_change_password`, `role`) → đi tiếp đúng đường của đăng nhập mật khẩu trong `AuthController` (lưu token, bắt đổi mật khẩu nếu `must_change_password`, bật push).
5. Bắt lỗi:
   - `GoogleSignInException` mã `canceled` → không báo gì (người dùng tự đóng), trừ khi vừa chọn tài khoản xong → thường do thiếu SHA-1 máy mình.
   - `401 AUTH_GOOGLE_ACCOUNT_NOT_REGISTERED` → "Email này chưa có tài khoản OptiPack, liên hệ Admin".
   - `401 AUTH_GOOGLE_ID_TOKEN_INVALID` / `AUTH_GOOGLE_AUTH_FAILED` → "Đăng nhập Google thất bại, thử lại".
   - `401 AUTH_ACCOUNT_INACTIVE`, `403 AUTH_PASSWORD_DEADLINE_LOCKED` → cùng câu như đăng nhập mật khẩu.
6. Đăng xuất: gọi `GoogleSignIn.instance.signOut()` (để lần sau được chọn lại tài khoản) và gửi `push_token` (FCM token hiện tại) trong body `POST /auth/logout` cùng `refresh_token` → BE gỡ máy khỏi push. Đã gửi `push_token` thì không cần gọi thêm `DELETE /notifications/devices/:token`.

**Thử (người test):**
| # | Làm | Kết quả đúng |
|---|---|---|
| 1 | Đăng nhập Google bằng email trùng 1 user đang hoạt động | Vào đúng màn theo role, có push |
| 2 | Email Google chưa có trong hệ thống | Báo chưa có tài khoản, vẫn ở màn đăng nhập |
| 3 | Admin vô hiệu hoá user đó, đăng nhập Google lại | Báo tài khoản bị vô hiệu hoá |
| 4 | Đăng nhập, đăng xuất, Admin giao việc cho user đó | Điện thoại **không** nhận push nữa |
| 5 | Đăng xuất xong bấm Google lại | Hiện danh sách chọn tài khoản (không tự vào tài khoản cũ) |

## 43. 🆕 17/12/2026 — Trang Nhóm đơn: làm rõ vai trò "điều phối kho" (dòng 44)

**Phạm vi:** chỉ sửa trang **Nhóm đơn** (`fe/src/pages/OrderGroupsPage.tsx` và component con của nó) cùng file `fe/src/api/order-groups.api.ts`. **Không sửa** trang Đơn hàng, Lấy hàng, Đóng gói, Vận chuyển — các nút mới chỉ **chuyển** sang những trang đó. Tab "Đơn gộp / Đơn lẻ" ở trang Đơn hàng **giữ nguyên**.

**Vì sao:** trang Nhóm đơn hiện giống một bản sao trang Đơn hàng (danh sách + 13 tab trạng thái), người dùng không thấy nó để làm gì. Vai trò cần có: trang Đơn hàng trả lời *"khách đặt gì"*; trang Nhóm đơn trả lời *"kho đang xử lý tới đâu, chỗ nào kẹt, ai đang làm, bước tiếp theo là gì"*.

| # | Việc FE | API (BE đã có, trừ chỗ ghi rõ) |
|---|---|---|
| 43.1 | **Hàng thẻ tóm tắt ở đầu trang** (trên tab). Mỗi thẻ là 1 con số + nhãn; bấm thẻ thì lọc bảng bên dưới; số = 0 thì thẻ xám. Thẻ đề xuất: **Cần quyết định lấy thiếu** → tab "Chờ quyết định"; **Thiếu hàng** → `?shortage=1`; **Hỏa tốc sắp trễ / đã trễ** → `?express=1` (+ lọc quá hạn, xem dưới); **Sự cố lấy hàng chưa xử lý** → bấm mở `/app/admin/incidents` (Admin) hoặc lọc các nhóm trong `openDamagedGroupIds`. Ví dụ: sáng vào thấy "Thiếu hàng 3" màu đỏ, bấm vào ra đúng 3 nhóm | `GET /dashboard/summary` → `summary.actionQueue`: `partialNeedsReview`, `stockShortageGroups`, `expressDueSoon`, `expressOverdue` (Store Owner, Admin). `GET /order-groups/incident-count` → `count`, `openMissing`, `openDamaged`, `openDamagedGroupIds`. Lọc quá hạn: `GET /order-groups?is_overdue=true` (hàm list trong `order-groups.api.ts` đã nhận `is_overdue`, chỉ cần thêm `overdue=1` vào địa chỉ trang). Không có số đếm "chưa giao người làm" → không làm thẻ này |
| 43.2 | **Gom 13 tab thành 5 chặng** (thanh chính), mỗi chặng có nút con để xem trạng thái chi tiết: **Chờ lấy hàng** = Đơn mới · **Đang lấy** = Đang lấy hàng + Chờ quyết định + Đã lấy xong · **Đóng gói** = Chờ chấp nhận + Đang đóng gói + Đã đóng gói · **Đã giao vận** = Đã giao vận + Đã giao · **Trả / Hủy** = Chờ duyệt trả + Hoàn hàng + Đã hủy. Giữ tab "Tất cả". Mỗi chặng hiện số nhóm. Địa chỉ trang giữ dạng `?status=` cũ để link cũ (thông báo, email) vẫn mở đúng: `?status=picking` → chặng "Đang lấy", nút con "Đang lấy hàng" được chọn | Không cần API mới: chặng gồm nhiều trạng thái → gọi list theo từng trạng thái hoặc lấy "Tất cả" rồi lọc ở web (trang đang tải tối đa 100 – 200 dòng) |
| 43.3 | **Khung chi tiết: làm đầy khối "Đơn trong nhóm" có sẵn.** Hiện `GroupOpsPanel` đã liệt kê từng đơn ("Đơn 1, Đơn 2", trạng thái, tên · SĐT · tỉnh, dòng `SKU×số lượng`). Thêm: mã đơn sàn (`platformOrderId`) thay cho "Đơn 1/2", icon sàn, tên món + phân loại (`name`, `variation`) cạnh SKU; đơn đã hủy hiện mờ; mỗi đơn có link **"Mở đơn"** → `/app/orders/:id` (Admin: `/app/admin/orders/:id`). Giữ nguyên phần "Tách một đơn khỏi nhóm" bên dưới. Ví dụ: khách hỏi đơn #123, mở nhóm thấy #123 đi chung #124 của cùng người, bấm "Mở đơn" xem chi tiết | Không cần API mới: `GET /order-groups/:id` đã trả `orders[]` (`id`, `platform`, `platformOrderId`, `status`, `recipient`, `items[]` gồm `sku`, `name`, `variation`, `quantity`), web đã map vào `detail.orders` |
| 43.4 | **Người đang phụ trách.** Bảng: thêm cột "Người làm" (thay cột "Kênh", xem 43.6). Khung chi tiết: dòng "Người lấy hàng" và "Người đóng gói". Admin có nút **"Giao / đổi người lấy"** mở danh sách nhân viên kho kèm số việc đang làm (không chọn ai = hệ thống tự chọn người ít việc nhất). Store Owner chỉ xem, không có nút (BE không cho Store Owner giao). Lỗi trả về → hiện `message` | Người đóng gói: `assignedPackerName` (đã có). Người lấy hàng: **`assignedStaffName`** (BE thêm 17/12, AOFP-605 — có ở cả danh sách `GET /order-groups` và chi tiết `GET /order-groups/:id`; `null` = chưa giao). Hệ thống đã tự giao người lấy ít việc nhất ngay lúc tạo nhóm, nên hầu hết nhóm đều có tên. Giao việc: `POST /order-groups/:id/assign` body `{ staff_id? }` (Admin, Warehouse Staff). Danh sách: `GET /order-groups/staff/search?q=` (Admin, Warehouse Staff, Packaging Staff) |
| 43.5 | **Nút "Bước tiếp theo"** trong khung chi tiết, đổi theo trạng thái: Đơn mới / Đang lấy hàng / Đã lấy xong → **"Mở phiếu lấy hàng"** `/app/warehouse?groupId=<id>` · Chờ quyết định, Chờ chấp nhận, Đang đóng gói → **"Mở trạm đóng gói"** `/app/packing` (trang này chưa nhận `groupId` nên chỉ mở danh sách — không sửa trang Đóng gói) · Đã đóng gói / Đã giao vận / Đã giao → **"Xem vận chuyển"** `/app/shipping?groupId=<id>` · Chờ duyệt trả / Hoàn hàng → **"Mở trả hàng"** `/app/returns`. **Ẩn nút** nếu tài khoản không có quyền vào trang đích (dùng `canAccessPath` trong `lib/rbac.ts`) — ví dụ Store Owner mặc định không có trang Lấy hàng / Đóng gói / Vận chuyển | Không cần API. `WarehousePage` và `ShippingPage` đã đọc `?groupId=` |
| 43.6 | **Bớt:** (a) cột "Kênh" trên bảng → thu thành icon sàn nhỏ cạnh mã nhóm, nhường chỗ cột "Người làm"; (b) xoá 6 hàm không còn ai gọi trong `order-groups.api.ts`: `setOrderGroupPriority`, `listLinkedOrderGroups`, `linkOrderGroups`, `mergeOrderGroups`, `unlinkOrderGroup`, `releaseStockReservation` (đã dò 17/12: chỉ xuất hiện trong chính file này; nút đã gỡ từ AOFP-547) | — |

**Thứ tự gợi ý:** 43.1 + 43.3 + 43.4 trước (BE gần như có đủ), rồi 43.2 + 43.5, cuối cùng 43.6.

**Nghiệm thu:**

| # | Làm | Mong đợi |
|---|---|---|
| 1 | Store Owner mở Nhóm đơn khi có 2 nhóm thiếu hàng | Thẻ "Thiếu hàng 2" đỏ; bấm → bảng chỉ còn 2 nhóm đó |
| 2 | Mở link cũ `/app/order-groups?status=picking` | Chặng "Đang lấy" sáng, nút con "Đang lấy hàng" được chọn |
| 3 | Chọn nhóm có 2 đơn, 1 đơn đã hủy | Khung chi tiết hiện 2 đơn, đơn hủy mờ + nhãn; "Mở đơn" sang đúng trang chi tiết đơn |
| 4 | Admin bấm "Giao / đổi người lấy" → chọn 1 nhân viên | Cột "Người làm" đổi ngay; Store Owner không thấy nút này |
| 5 | Chọn nhóm "Đang lấy hàng" bằng tài khoản Admin | Nút "Mở phiếu lấy hàng" → Lấy hàng mở đúng nhóm. Store Owner (quyền mặc định) không thấy nút |
| 6 | Trang Đơn hàng | Không thay đổi gì |

---

## Phụ lục ✅ — đã hoàn thành

Mỗi khối dưới đây đã xong — bấm vào dòng ✅ để mở lại chi tiết request/response và cách làm cũ.

<details>
<summary>✅ Dòng 23, 31, 33 — mục 20, 30, 32 (17/12/2026 chiều: đã rà từng mục con, đóng; 20.8 và 30.4 không làm)</summary>

| # | Việc | Mục | Kết quả |
|---|---|---|---|
| 23 | Phiếu NCC: nhập mù + chống gian lận ảnh | 20 | ✅ Đóng 17/12 (20.8 không làm) |
| 33 | Sửa tình huống kho bình thường | 32 | ✅ Đóng 17/12 |
| 31 | Chặn nhập bậy | 30 | ✅ Đóng 17/12 (30.4 không làm: luật tải > vỏ BE đã bỏ, các trần còn lại BE chặn) |

## 20. 🆕 14/11/2026 — Phiếu NCC: chống gian lận ảnh, nhập mù, dự phòng khi AI lỗi (dòng 23, 24)

**Chốt 17/12 (chiều) — đóng dòng 23:** 20.1, 20.2, 20.6, 20.7 ✅ trên web. 20.3, 20.4, 20.5, 20.9 bỏ (lý do ghi ở từng dòng). 20.8 **không làm** (BE không có trường `source`, nhãn chỉ để xem).


**Vì sao:** mục 18 đã chạy nhưng còn kẽ hở: (1) web **điền sẵn số trên phiếu** vào ô số lượng (`onQuantityFromSlip` trong `ReceiptEvidencePanel.tsx`) → nhân viên bấm lưu là "khớp", không còn kiểm đếm; (2) chụp ảnh bất kỳ / dùng lại ảnh phiếu cũ vẫn qua; (3) AI hỏng thì chưa có đường đi rõ ràng. BE do **Thi** làm theo `STOCK_RECEIPT_OCR_HANDOFF.md` bản 1.1 mục 3 (R1–R9). **Chỉ nối khi BE xong từng việc** (mã R trong cột cuối); trước đó chỉ làm được 20.1.

| # | Màn | Việc FE | BE |
|---|---|---|---|
| 20.1 | Khối ảnh phiếu (`ReceiptEvidencePanel`, cả nhập kho và vật liệu) | **Nhập mù:** bỏ `onQuantityFromSlip`, ô số lượng để trống, **không** hiện số trên phiếu trước khi nhân viên nhập số. Sau khi nhập mới hiện bảng Theo phiếu – Đã nhập – Lệch. Vẫn điền sẵn được nhà cung cấp (không ảnh hưởng kiểm đếm) | Không cần (R3) — ✅ xong AOFP-311 |
| 20.2 | Khối ảnh phiếu | Lỗi `RECEIPT_OCR_NOT_A_SLIP` → báo đỏ "Ảnh không giống phiếu giao hàng, chụp lại", giữ nút chụp / chọn ảnh | R1 |
| 20.3 | ⛔ Bỏ 17/12 — thay bằng mục 40 (lệch phiếu thì Từ chối lô). Khối ảnh phiếu | Dòng không tự khớp (lỗi `WH_RECEIPT_LINE_UNMATCHED`) → ô chọn dòng trên phiếu + lựa chọn **"Không có trên phiếu"** (bắt lý do, tính là lệch). Thay phần tự khớp mã đang làm ở web bằng kết quả BE trả | R2 |
| 20.4 | ⛔ Bỏ 17/12 — thay bằng mục 33.6 (`ocr_attempt_id`, phiếu chưa xác minh AI). Khối ảnh phiếu | Quét lỗi ≥ 2 lần hoặc BE báo AI không khả dụng → hiện nút **"Nhập không đối chiếu"** + ô lý do (AI không khả dụng: BE tự điền, chỉ hiện). Câu giải thích: "Ảnh phiếu vẫn được lưu, chủ shop sẽ kiểm lại". Bỏ câu vàng cũ "Vẫn lưu được…" của mục 18.1 | R4 |
| 20.5 | ⛔ Bỏ 17/12 — thay bằng thông báo `receipt_ai_unverified` (mục 33.6). Chuông thông báo | Loại mới `stock_receipt_unchecked` ("Nhập hàng chưa đối chiếu phiếu") → mở `/app/inventory?view=receipts` (hoặc trang vật liệu), giống `stock_receipt_mismatch` | R4 |
| 20.6 | Tồn kho → tab **Phiếu nhập**; Vật liệu → Lịch sử | Bộ lọc thêm **Chưa đối chiếu** (`?ocr_status=not_checked`) và **Chưa kiểm** (`?reviewed=false`). Chi tiết phiếu: nút **"Đã kiểm"** (Store Owner, Admin) + ô ghi chú → `POST …/receipts/:receiptId/review`; đã kiểm thì hiện người kiểm, lúc kiểm | R5 |
| 20.7 | Khối ảnh phiếu | Lỗi `WH_RECEIPT_PHOTO_REUSED` (409) → "Ảnh này đã dùng cho phiếu <mã> — chụp phiếu thật"; phiếu có cờ `photo_suspect` → nhãn cam "Nghi trùng ảnh" ở danh sách + chi tiết | R6 |
| 20.8 | 🟡 Còn lại duy nhất, BE chưa có trường `source`. Mọi chỗ tải ảnh (`ProofPhotoPicker`, `CameraCapture`) | Gửi `source=camera` khi chụp bằng `CameraCapture`, `source=upload` khi chọn file; ảnh trong chi tiết hiện nhãn nhỏ "Chụp trực tiếp" / "Tải từ máy" (chỉ để xem) | R7 |
| 20.9 | Vận chuyển → Giao thành công (shop tự giao, `ShippingPage`) | Thêm ô **"Quét / nhập mã trên nhãn"** trước khi chụp ảnh (máy quét cầm tay gõ như bàn phím, không cần thư viện mới) → gửi `scanned_code`. Lỗi `SHIP_LABEL_SCAN_MISMATCH` → "Mã nhãn không phải kiện này". Có lựa chọn "Nhãn hỏng, không quét được" + lý do (`scan_skipped_reason`). Ảnh chụp bằng `CameraCapture` có sẵn | R9 |

**Nghiệm thu:** theo `STOCK_RECEIPT_OCR_HANDOFF.md` mục 6 (phiếu mẫu ở `docs/test-data/supplier-slips/` khi Thi xong R10).

## 32. 🆕 07/12/2026 (tối) — Sửa tình huống kho bình thường (dòng 33, BE AOFP-442 – 447)

**Chốt 17/12 (chiều) — đóng dòng 33:** 32.1 ✅ (`receipt-form.ts` gửi `ocr_line_index` theo dòng phiếu). 32.2 bỏ (đã gỡ Kiểm kê). 32.3 không phải việc code: quyền mặc định của Chủ cửa hàng (`DEFAULT_ROLE_FEATURES` ở BE) chưa có trang `inventory`; muốn cho xem kho thì Admin bật "Tình trạng kho" ở trang phân quyền. 32.4 ✅ (`bin_over_capacity`, `receipt_review_summary` có trong `notification-nav.ts`).


BE: `API_LIST.md` mục 39.

| # | Màn | Việc FE |
|---|---|---|
| 32.1 | Phiếu nhập → "Tự chia ô" / chia 1 mã ra nhiều ô | Gắn **mọi** dòng nhập của cùng mã vào **cùng** dòng phiếu (`ocr_line_index` giống nhau) thay vì để trống — BE so theo tổng. Hiện "Theo phiếu – Đã nhập (tổng các ô) – Lệch" theo nhóm; lệch thì chỉ hỏi **1** lý do cho cả nhóm. Kết quả `ocrChecks[].lineIndexes` cho biết dòng nào thuộc nhóm. Bỏ việc bắt "khớp một phần" cho các ô này |
| 32.2 | Kiểm kê (sửa 31.3) | Vượt sức chứa **không còn bị chặn**: chỉ có `WH_BIN_OVER_CAPACITY` → hỏi "Ô X chứa tối đa 10, sau kiểm kê là 12 — vẫn lưu?" (`details.after`) → gửi lại `force: true`. Bỏ nhánh `_LIMIT` / `_HARD` ở kiểm kê |
| 32.3 | Chủ cửa hàng → Phiếu nhập / Cần bổ sung / Tồn theo lô | BE đã mở `GET /warehouse/warehouses` (+ chi tiết) cho Store Owner — kiểm lại các màn đã chuẩn bị chạy được |
| 32.4 | Chuông thông báo | `receipt_review_summary` nay là "Tổng hợp kho hôm nay" (thêm số lần kiểm kê tăng); `bin_over_capacity` có thêm loại từ kiểm kê (`relatedEntityType: sku_bin_assignment` → mở tồn của ô) |

---

## 30. 🆕 07/12/2026 — Chặn nhập bậy (dòng 31, BE AOFP-420 – 428)

**Chốt 17/12 (chiều) — đóng dòng 31:** 30.1, 30.8 ✅; 30.2 ✅ (ô cân `max={100}` ở `CatalogPanels.tsx`); 30.5 ✅ (`PackingRulesCard` chặn tỷ lệ lệch 0,01 – 0,5, số kiện 1 – 20; "lệch ít nhất" 0 – 0,5 kg ở `lib/weight-tolerance.ts`); 30.6 ✅ (tên user `maxLength={100}` ở `UserFormModal`; mô tả khu `maxLength={500}` ở `AdminWarehousePage` cả lúc tạo và sửa; ô "ghi chú báo thiếu khi lấy hàng" web không còn — báo thiếu chuyển sang app, app `PickGroupScreen` đã `maxLength={500}`). 30.3, 30.7, 30.9 bỏ. 30.4 **không làm**: luật "tải phải lớn hơn vỏ" BE **đã bỏ từ 09/12** (mã `PKG_BOX_LOAD_NOT_ABOVE_TARE` chỉ còn giữ tên, không ném nữa — thùng nhỏ vỏ nặng hơn tải vẫn hợp lệ) nên web không cần chặn; các trần còn lại (vỏ ≤ 5 kg, tải ≤ 50 kg, vật tư chèn ≤ 1.000 g/đơn vị) BE vẫn chặn bằng validate DTO và trả `message`, web chỉ hiện lỗi. (Sửa 17/12 tối: bản trước ghi nhầm "BE vẫn chặn" cho cả luật tải > vỏ.)


BE: `API_LIST.md` mục 37. Nguồn: tài liệu "Rà soát unhappy case BE" mục 10.8 – 10.13.

| # | Màn | Việc FE |
|---|---|---|
| 30.1 | Product Master → "Xác nhận số đo" (`catalog.api.ts` ~608, `PUT /product-master/:id/packaging-profile`) | Bắt 422 `PM_UNUSUAL_MEASUREMENT`: hiện hộp xác nhận với `message` (VD "Áo thun thường ≤ 50 cm mỗi chiều và ≤ 1 kg. Bạn nhập 300 × 200 × 100 cm, 80 kg — đúng không?"), tô đỏ các ô trong `details.exceeded[]`. Bấm "Đúng, lưu" → gửi lại y body + `confirm_unusual_size: true`; bấm "Sửa lại" → quay về form |
| 30.2 | Master SKU (form tạo/sửa) | Ô cân nặng: tối đa **100** kg (trước 200) |
| 30.3 | ~~Nhóm đơn → "Hỏa tốc"~~ (bỏ 12/12 — AOFP-547 đã gỡ, xem 41.7) (`OrderGroupsPage.tsx` ~424) | Ô "Phải đóng gói trong (giờ)": `min=1 max=24`; BE trả 400 nếu > 24 |
| 30.4 | Vật tư đóng gói (`PackagingMaterialsPage.tsx`) | Thùng: vỏ ≤ **5 kg**, tải ≤ **50 kg**, tải phải **lớn hơn** vỏ (lỗi `PKG_BOX_LOAD_NOT_ABOVE_TARE` → hiện `message`); vật tư chèn: cân ≤ **1.000 g**/đơn vị; vị trí cất ≤ 100 ký tự; ghi chú nhập kho ≤ 500 ký tự. Giá đang ẩn trên web nên không cần ô; BE vẫn chặn giá thùng/túi > 1.000.000 đ, vật tư > 100.000 đ |
| 30.5 | Cài đặt đóng gói (`PackingRulesCard.tsx`) | Tỷ lệ lệch cân tối đa **0,5** (±50%), "lệch ít nhất" tối đa **500 g**, số kiện tối đa mỗi đơn **1–20** (để trống = không giới hạn). Ghi chú cho Admin: GET trả giá trị **đang áp dụng** (bản lưu cũ vượt trần hiển thị theo trần) |
| 30.6 | Ô chữ tự do | Thêm `maxLength`: tên user 100; mô tả khu (tạo) 500; ghi chú báo thiếu khi lấy hàng 500 |
| 30.7 | Hãng vận chuyển | Web không có nút tạo hãng nên không phải sửa. `POST /shipping/carriers` nay luôn 410 `SHIP_TABLE_CARRIER_RETIRED` |
| 30.8 | Cấu hình kho (dọn code) | `POST .../bin-locations/generate` nay luôn 410. Xoá hàm `generateBinLocations` (`warehouse.api.ts` ~444) và `handleGenerateBins` / `generateBins` (`useAdminWarehouse.ts` ~391, ~820) — hiện không màn nào gọi tới |
| 30.9 | Cấu hình kho → "Mức tối thiểu" (làm cùng 28.7) | Chỉ hiện ô nhập cho ô khu lấy hàng **có sức chứa**; `max = sức chứa − 1`. Hiện `message` khi BE trả `WH_MIN_NEEDS_CAPACITY` / `WH_MIN_NOT_BELOW_CAPACITY` / `WH_MIN_IN_RESERVE_ZONE`. Sửa sức chứa ô: bắt `WH_CAPACITY_NOT_ABOVE_MIN` (liệt kê `details.minLevels`). Đổi khu sang dự trữ: bắt `WH_ZONE_HAS_MIN_LEVELS` (liệt kê `details.binCodes`) |

</details>

<details>
<summary>✅ Dòng 28, 32, 34 – 43 — mục 28, 31, 33 – 42 (17/12/2026: đã xong trên web, PR #509)</summary>

| # | Việc | Mục | Ước lượng | Trạng thái |
|---|---|---|---|---|
| 43 | 🆕 16/12 **Bấm nút trong email → mở đúng trang, chưa đăng nhập thì đăng nhập xong vào thẳng trang đó** (BE AOFP-589: email thông báo có nút "Mở trang …" = `FRONTEND_URL` + đường dẫn giống chuông thông báo) | 42 | ~1 giờ | ✅ 17/12 `lib/after-login.ts` (sessionStorage, chỉ nhận `/app…`, hạn 30 phút); `ProtectedRoute` nhớ đường dẫn + query, `LoginPage` / `OAuthSuccessPage` / `GuestRoute` đi tới đó (qua MFA, Google, đổi mật khẩu bắt buộc) |
| 42 | 🆕 12/12 **Trang Nhóm đơn: hiện các chức năng mới của BE** (AOFP-352, 554, 563, 461) — nhóm chờ khách xác nhận giao thiếu, phần khách đồng ý thiếu, hủy cả nhóm gộp | 41 | ~2 giờ | ✅ 17/12 41.1–41.5 + 41.7 xong; 41.6 (Hủy cả nhóm gộp ở trang Nhóm đơn) **chủ ý không làm** — nhóm đã chốt gỡ các nút này khỏi trang (AOFP-547), hủy đơn vẫn ở trang Đơn hàng |
| 41 | 🆕 11/12 **Phiếu nhập phải khớp số trên phiếu + Từ chối lô + AI đọc sai; hỏa tốc chờ khách** (BE AOFP-553 – 555) | 40 | ~1 ngày | ✅ 17/12 web: số đếm phải khớp phiếu (khoá Lưu, báo rõ mục lệch), công tắc "AI đọc sai" (`ai_misread`), nút **Từ chối lô** (`POST receipts/reject`, hộp chọn lý do), cảnh báo `AI_MISREAD` / `LOT_CODE_REJECTED_BEFORE`, thông báo `receipt_rejected` / `receipt_ai_misread`, lỗi `WH_RECEIPT_OCR_MIXED_SLIPS`. Phần hỏa tốc chờ khách đã làm ở dòng 42 |
| 40 | 🆕 11/12 **Lấy hàng theo khay: SKU chia nhiều đơn** (lỗi FE, không đổi BE) — 🟡 AOFP-535 (trên main) đã sửa trường hợp lấy đủ cả dòng (khay nào cũng tự đủ); còn: lấy một phần nhiều cái chỉ cho chọn 1 khay, chip khay không bấm được, số đã xếp (khi chưa lấy đủ) mất khi tải lại trang | 39 | ~3 giờ | ✅ 17/12 39.1 chia số cho từng khay, 39.2 chip khay bấm được, 39.3 lưu bộ đếm khay theo nhóm, 39.4 nút "Chưa xếp khay: n cái · Xếp" ở thẻ SKU. Chưa bấm thử với dữ liệu thật |
| 39 | 🆕 11/12 **Phiếu nhập: ô tích "Giữ phần dư trong ô (+30%)" từng dòng** (BE AOFP-539) | 38 | ~1–2 giờ | ✅ 17/12 ô tích "Giữ phần dư trong ô" ở dòng phiếu có ô vượt sức chứa, gửi `keep_extra_in_bin` |
| 38 | 🆕 11/12 **AI đọc phiếu điền sẵn cả phiếu nhập** (BE AOFP-525): `POST /receipt-ocr` gửi thêm `warehouse_id`; điền sẵn NCC, ngày, số phiếu, **mã lô** (`lotCode`), từng dòng: **mã SKU** (`lines[].match`) + ô + **số lượng**; dòng `match: null` báo "không tìm thấy" để nhập tay. Bỏ nhập mù (thay 20.1) | 37 | ~3 giờ | ✅ 17/12 gửi `warehouse_id`, điền sẵn mã lô, **dùng `lines[].match` của BE** (ưu tiên đúng ô BE báo, rồi cùng mã; dòng khớp theo tên có ghi chú "kiểm tra lại"); FE chỉ còn dò cục bộ khi BE không khớp |
| 37 | 🆕 10–11/12 **Khu lưu trữ nằm ngoài kệ** (BE AOFP-522): trang "Khu lưu trữ" hiện bảng mỗi mã 1 dòng như trang Vật liệu đóng gói (không còn dãy / kệ); ẩn ô `LUU-TRU` khỏi các danh sách ô; bỏ lựa chọn "khu dự trữ" khi tạo / sửa khu; sức chứa ô lấy hàng tối đa 30; bỏ ô nhập mức tối thiểu; 1 thông báo mới `restock_needed` | 36 | ~3 giờ | ✅ 17/12 ô `LUU-TRU` hiện là "Khu lưu trữ" ở mọi danh sách; loại thông báo `restock_needed` đã có (mở trang Khu lưu trữ) |
| 36 | 🆕 10/12 **Gợi ý chia ô theo luật kho mới + mỗi mã 1 ô dự trữ** (BE AOFP-507, AOFP-509): ô lấy hàng trước rồi mới khu dự trữ, khu dự trữ tối đa 500/mã, mã chỉ được 1 ô dự trữ (lỗi mới `WH_RESERVE_SKU_HAS_BIN`) | 35 | ~15 phút | ✅ 17/12 phiếu nhập báo khi Khu lưu trữ chạm 500/mã (`reserveCapped`) |
| 35 | 🆕 09/12 **Đồng bộ catalog Tiki → nối SKU Tiki** (BE AOFP-492) | 34 | ~1 giờ | ✅ Web xong 10/12: nút "Đồng bộ catalog" báo theo từng sàn ("Lazada 12 SKU · Tiki 4 SKU"); shop lỗi ghi tên sàn + mã shop + lý do |
| 34 | 🆕 09/12 **Kho: bỏ Kiểm kê, khu dự trữ 500, tạo kho theo Tỉnh/Quận, xử lý phiếu chưa xác minh ảnh** (BE AOFP-478 – 481) | 33 | ~1,5 ngày | ✅ Web xong 10/12: tạo/sửa kho chọn Tỉnh → Quận + xem trước mã kho (mã bị lấy mất thì báo mã mới), bỏ Kiểm kê, chặn NCC < 2 / số phiếu < 3 ký tự, tab "Khu dự trữ", nút "Bổ sung" một lần kèm nhãn lý do, Duyệt / Yêu cầu chụp lại / Huỷ phiếu / Gửi ảnh phiếu mới, 4 thông báo phiếu mở đúng phiếu, dãy D1–D5 + 1–5 kệ mỗi bên, bỏ hộp "Khu dự trữ còn mã này" ở phiếu lô |
| 28 | 🆕 06/12 **Kho: lô lớn nhiều mã, số phiếu NCC, trần sức chứa, khu dự trữ, 1 kho hoạt động** (BE xong): màn **Phiếu nhập nhiều dòng** (5.000 quần + 2.000 áo trong 1 phiếu), ô **Số phiếu NCC**, nút **Tự chia ô**, hộp xác nhận vượt sức chứa ghi "tối đa X", chọn **loại khu**, **mức tối thiểu** ô, màn **Cần bổ sung**, hộp hỏi "Hàng mới hay bổ sung", kho mới tạo ở trạng thái tắt, 2 thông báo mới, ảnh phiếu (nút chọn ảnh, HEIC) | 28 | ~2 ngày | ✅ Rà 10/12: màn đã có phiếu nhiều dòng, số phiếu NCC, tự chia ô, loại khu, mức tối thiểu, Cần bổ sung, ảnh phiếu. Hộp "Hàng mới hay bổ sung" đã bỏ ở phiếu lô theo mục 33.5g |
| 32 | 🆕 07/12 **Chặn nhập bậy mức cao** (BE AOFP-430 – 436): lý do chọn từ danh sách, ngày nhập lùi ≤ 30 ngày, kiểm kê (trần, sức chứa, chiều lệch), ô bắt buộc có sức chứa, vật tư (trần + số phiếu), công tắc bắt buộc thử đọc AI + "Đã kiểm" | 31 | ~1 ngày | ✅ 17/12 rà lại: lọc "Ô chưa có sức chứa" đã có (`occupancyFilter = no_capacity`); các mục còn lại đã đối chiếu ở các dòng trước |

#### 42. 🆕 16/12/2026 — Nút trong email mở đúng trang, đăng nhập xong vào thẳng trang đó (dòng 43, BE AOFP-589)

**Vì sao:** từ AOFP-589 email thông báo (mức Khẩn, và email tổng hợp 08:00) có nút **"Mở trang …"**. Link = `FRONTEND_URL` + đúng đường dẫn mà chuông thông báo đang mở (BE port lại `lib/notification-nav.ts` ở `be/src/modules/mail/notification-email-link.ts`), VD `https://optipack.io.vn/app/inventory?view=receipts&receipt=<id>`. Thuận chốt: **chưa đăng nhập thì vào trang đăng nhập, đăng nhập xong vào thẳng trang đó**.

**Hiện tại (rà 16/12):** `components/auth/ProtectedRoute.tsx` dòng 23 đã chuyển về `/login` kèm `state={{ from: location.pathname }}` (thiếu phần `?view=…&receipt=…`), nhưng `pages/LoginPage.tsx` dòng ~150 và `pages/OAuthSuccessPage.tsx` dòng ~90 luôn `navigate(homePath(role))` → mất trang cần mở.

| # | Việc |
|---|---|
| 42.1 | `ProtectedRoute`: lưu cả đường dẫn lẫn query: `state={{ from: location.pathname + location.search }}`. |
| 42.2 | `LoginPage`: đăng nhập xong (cả sau bước MFA) → nếu `must_change_password` thì vẫn về `/change-password`; ngược lại nếu có `location.state.from` **bắt đầu bằng `/app`** (chỉ đường nội bộ, chống chuyển hướng ra ngoài) thì `navigate(from, { replace: true })`, không thì `homePath(role)`. |
| 42.3 | Đăng nhập Google: trang đi qua Google nên mất `state` → trước khi bấm "Tiếp tục với Google" lưu `from` vào `sessionStorage` (VD khoá `optipack-after-login`), `OAuthSuccessPage` đọc ra (cùng luật chỉ `/app…`) rồi xoá. |
| 42.4 | Đổi mật khẩu bắt buộc xong (`/change-password`) cũng đi tới `from` nếu còn (giữ trong `sessionStorage` như 42.3). |
| 42.5 | Vai trò không được vào trang đó: `ProtectedRoute` hiện tự đưa về `homePath` — giữ nguyên. |

**Kiểm tra:** đăng xuất, mở link email `…/app/inventory?view=receipts&receipt=<id>` → trang đăng nhập → đăng nhập → mở đúng tab Phiếu nhập với phiếu đó. Làm lại bằng Google và bằng tài khoản có MFA → cùng kết quả. Sửa tay `from` thành `https://evil.com` → vẫn về trang chủ theo vai trò.

#### 41. 🆕 12/12/2026 — Trang Nhóm đơn: hiện các chức năng mới của BE (dòng 42)

Đối chiếu `fe/src/pages/OrderGroupsPage.tsx` với BE tới AOFP-563. Các phần nhóm đã chốt bỏ (Đi cùng, Gộp nhóm, Nhả giữ chỗ, đặt Hỏa tốc tay) **không** làm lại. ✅ 12/12 FE đã map `customerConfirmation` + `shortAllowance` và hiện trên danh sách/chi tiết (đếm ngược chỉ hỏa tốc).

| # | Việc | Cách làm |
|---|---|---|
| 41.1 | ✅ 12/12 Tầng API | `customerConfirmation` đủ `{ orderIds, requestedAt, deadlineAt, express, shortItems[] }`; `shortAllowance`; map trong `order-groups.api.ts`. |
| 41.2 | ✅ 12/12 Danh sách: nhóm đang chờ khách | Có `customerConfirmation` → nhãn chờ khách; hỏa tốc thêm **"còn X phút"** (đỏ &lt; 5 phút); thường ghi hạn ngày giờ. Badge tóm tắt **"n chờ khách"**. |
| 41.3 | ✅ 12/12 Chi tiết nhóm: khung chờ khách | `Alert` + hạn + `shortItems` (SKU × số · mã đơn · người nhận). Copy quá hạn: hủy (hỏa tốc) / giao phần có sẵn (thường). Không nút trên trang này. |
| 41.4 | ✅ 12/12 Chi tiết nhóm: khách đã đồng ý thiếu | `shortAllowance` → Alert info "Khách đã đồng ý nhận thiếu…" + nhắc kho lấy nốt. |
| 41.5 | ✅ Đơn 1 món bị hủy ngay (hỏa tốc thiếu hàng) | Không cần field mới: nhãn "Một phần đã hủy" / "Đã hủy hết" có sẵn. |
| 41.6 | Hủy cả nhóm gộp (Store Owner, Admin) — tuỳ chọn | Web đã có ở trang Đơn hàng (`SellerCancelPanel`). Chưa gắn vào trang Nhóm đơn. |
| 41.7 | ✅ 12/12 Dọn | Mục 30.3 đã bỏ (AOFP-547). Tiêu đề → **"Thiếu hàng trong kho"**. |

**Kiểm tra:** nhóm hỏa tốc AURELLE 2 đơn, báo thiếu 1 món → trang Nhóm đơn hiện "Chờ khách xác nhận · còn 29 phút" + món đang hỏi; khách đồng ý → nhóm về Đang lấy hàng, chi tiết hiện "Khách đã đồng ý nhận thiếu".

#### 40. 🆕 11/12/2026 — Phiếu nhập phải khớp số trên phiếu, Từ chối lô, AI đọc sai; nhóm hỏa tốc chờ khách (dòng 41, BE AOFP-553 – 555)

**Thay đổi nghiệp vụ (Thuận chốt 11/12):** hàng chỉ nhập kho khi đếm đủ, đúng số in trên phiếu NCC. Lệch thì **không nhập**: hoặc từ chối cả lô, hoặc (khi chắc AI đọc nhầm) nhận theo số đếm tay. 🔄 Bỏ luật "khớp một phần + chọn lý do lệch" (mục 31 / 37).

**Màn Lập phiếu nhập (`fe/src/components/warehouse/NewReceiptForm.tsx`):**

| # | Việc |
|---|---|
| 40.1 | Dòng có số đếm ≠ số AI đọc, dòng trên phiếu chưa gắn dòng nhập, dòng nhập không có trên phiếu → đỏ tại dòng, **khoá nút Lưu**, chữ cạnh nút: "Số đếm phải khớp số trên phiếu. Lệch thì Từ chối lô hoặc chọn AI đọc sai." Bỏ ô lý do khớp một phần / lý do lệch. BE vẫn chặn: 409 `WH_RECEIPT_COUNT_MISMATCH` (`details.problems[]`) → tô đúng dòng theo `lineIndex`. |
| 40.2 | Nút **Từ chối lô** (Warehouse Staff + Admin), chỉ hiện khi có lệch: hộp chọn lý do (Giao thiếu / Giao dư / Sai mã hàng / Sai lô hàng / Hàng hỏng / Khác + ghi chú) → `POST .../receipts/reject` với ảnh, `ocr_scan_id`, NCC, số phiếu, mã lô, các dòng đếm thật. Xong báo "Đã từ chối lô, đã báo Admin và Chủ cửa hàng". |
| 40.3 | Nút phụ **AI đọc sai — nhận theo số đếm** (chỉ khi có lệch): hỏi lại "Hệ thống sẽ nhận đúng số bạn đếm và báo Admin kiểm tra ảnh phiếu", gửi `ai_misread: true` + `ai_misread_note` (tuỳ chọn). |
| 40.4 | Danh sách / chi tiết phiếu: nhãn **Từ chối nhận** (`status: rejected`) kèm lý do, bảng dòng đếm thật so với số trên phiếu; nhãn **AI đọc sai** (`aiMisread`); cảnh báo `LOT_CODE_REJECTED_BEFORE` "Mã lô này từng bị từ chối ở phiếu {rejectedLotReceiptCode}". Phiếu từ chối không có nút Duyệt / Chụp lại / Huỷ (BE trả 409 `WH_RECEIPT_REJECTED`). |
| 40.5 | Gửi nhiều ảnh mà BE trả 422 `WH_RECEIPT_OCR_MIXED_SLIPS` → hiện đúng câu của BE và chỉ ảnh nào lệch (`details.conflicts[].photoIndexes`); không cho lưu, bảo nhập từng phiếu riêng. |
| 40.6 | Thông báo `receipt_rejected`, `receipt_ai_misread` mở `/app/inventory?view=receipts&receipt=<id>`. |

**Nhóm hỏa tốc thiếu hàng (màn Lấy hàng, Nhóm đơn, Đóng gói):** ✅ 12/12 FE — nhóm có `customerConfirmation.express === true` → nhãn "Đang chờ khách — còn X phút" (đếm ngược tới `deadlineAt`), ẩn "Giao phần có sẵn" / "Lấy lại" trong lúc chờ (BE chặn); nhóm thường (`express !== true`) giữ UI cũ. Sau khi khách đồng ý, nhóm có thể quay lại `picking` để lấy nốt các món khác; nút "Hoàn tất lấy hàng" không còn đòi đủ món khách đã chấp nhận thiếu. BE AOFP-563 trả đủ field → FE bật "Hoàn tất lấy hàng" khi `picked_quantity >= quantity - short_allowed_quantity` (`lib/express-shortage.ts`). Phần hiển thị rộng hơn trên trang Nhóm đơn (cả chờ thường + shortAllowance) xem mục 41.

**Kiểm tra:** phiếu 30 cái, đếm 28 → khoá Lưu; bấm Từ chối lô → phiếu "Từ chối nhận", tồn không đổi; lập lại cùng số phiếu → 409 số phiếu đã dùng. Đếm 28, bấm AI đọc sai → nhập 28, Admin có thông báo.

#### 39. 🆕 11/12/2026 — Lấy hàng theo khay: SKU chia nhiều đơn (dòng 40, lỗi FE)

**Tình huống thật (Thuận báo 11/12):** nhóm gộp 3 đơn khác người nhận (820000009, 720000048, 720000049), SKU `SHORT-007-DEN-L` mỗi đơn 1 cái → 3 khay A/B/C. Quét xong 3 cái: thẻ SKU ghi "3/3 · còn cần 1 / 0", nút xác nhận lấy bị khoá; bảng "Khay của nhóm" ghi A 1/1, B 0/1, C 0/1; các chip A ×1, B ×1, C ×1 không bấm được → không có cách nào xếp cho B và C, hộp cảnh báo khay thiếu vẫn hiện khi hoàn tất.

**Nguyên nhân (`fe/src/pages/WarehousePage.tsx`):**
1. `applyPickedQtyToTrays` (~dòng 1323 trên `main` sau AOFP-534) với SKU ≥ 2 đơn mở hộp chọn **một** khay (`selectedTrayOrderId`), `confirmTrayPick` (~1342) cộng **cả số lượng vừa quét** vào khay đó → quét 3 cái thì cả 3 vào khay A; `trayPlaced`/`placedOnTray` chặn ở mức cần nên A hiện 1/1, B, C = 0.
2. `AllocationChips` (~481) chỉ là `<span>`; sau khi SKU đã lấy đủ, không còn đường nào ghi món vào khay khác.
3. `trayCounts` (~678) chỉ là state của trang; SKU chia nhiều đơn dùng bộ đếm phiên (`warehouse-tray-count.ts`, BE không biết món nào vào khay nào) → tải lại trang là về 0.

**🔄 11/12 (sau khi kéo main):** AOFP-535 của Thi đã sửa trường hợp **lấy đủ cả dòng** — `placedOnTray` và `applyPickedQtyToTrays` coi mọi khay là đủ, không hỏi khay → tình huống thật ở trên (3/3) đã hết. 39.4 và kịch bản 39.5 coi như xong. Còn 39.1–39.3 cho lúc **chưa lấy đủ** (VD SKU 3 đơn, quét 2 cái một lần).

**Việc FE:**

| # | Việc |
|---|---|
| 39.1 | Hộp chọn khay khi quét số lượng > 1: cho **chia số cho từng khay** (mỗi khay 1 ô số, tự điền theo phần khay còn thiếu, VD 3 → A1 B1 C1), tổng phải bằng số vừa quét; mỗi khay không vượt số đơn đó đặt. Quét 1 cái giữ nguyên kiểu chọn 1 khay, mặc định khay thiếu nhiều nhất (`suggestTray`). |
| 39.2 | Chip khay trên thẻ SKU bấm được: mở hộp "Xếp vào khay" cho SKU đó kể cả khi đã lấy đủ, chuyển số giữa các khay (tổng các khay ≤ số đã quét). Không gọi API, chỉ sửa bộ đếm khay. |
| 39.3 | Lưu `trayCounts` theo nhóm vào `sessionStorage` (khoá `optipack-trays:<groupId>:<pick_round>`), đọc lại khi mở nhóm; xoá khi đổi lượt lấy / hoàn tất. |
| 39.4 | Khi SKU chia nhiều đơn đã lấy đủ mà tổng khay < số đã quét: thẻ SKU hiện "Chưa xếp khay: n cái" + nút "Xếp vào khay" thay cho nút xác nhận lấy bị khoá. |
| 39.5 | Test: quét 3 cái SKU 3 đơn → chia A1 B1 C1, bảng khay 1/1 cả 3, không còn cảnh báo; tải lại trang vẫn giữ. |

**BE:** không đổi (pick_events không gắn đơn — có chủ đích, AOFP-183). **Mobile** (`mobile/lib/features/warehouse/pick_screen.dart`, `combined_pick_screen.dart`) có cùng kiểu chọn khay — kiểm lại cùng tình huống.

#### 38. 🆕 11/12/2026 — Phiếu nhập: giữ phần dư trong ô lấy hàng tới +30% (dòng 39, BE AOFP-539)

**Vì sao:** từ 09/12 BE tự đổ đầy ô lấy hàng đúng sức chứa rồi chuyển phần dư sang Khu lưu trữ, không trả `WH_BIN_OVER_CAPACITY` nữa → hộp "Ô vượt sức chứa, vẫn lưu?" trong `NewReceiptForm.tsx` (hàm `submit`, ~dòng 401) không bao giờ hiện, nhân viên không có cách chọn xếp vượt +30% cho hàng mềm.

**Cần làm (màn Lập phiếu nhập, `fe/src/components/warehouse/NewReceiptForm.tsx`):**
1. Mỗi dòng hàng, khi `ô đang có + số đếm > sức chứa` (đúng lúc đang hiện câu "Ô còn chỗ N. Phần dư vào khu lưu trữ khi lưu."), hiện **ô tích**: "Giữ phần dư trong ô (tối đa {floor(sức chứa × 1,3)})". Mặc định **không tích**.
2. Chỉ hiện ô tích cho **hàng mềm**: ẩn khi danh mục của mã không cho vượt (`allowOverCapacity === false` — giày, dép, túi). Không chắc thì cứ hiện, BE tự bỏ qua cờ với hàng cứng.
3. Tích → gửi `keep_extra_in_bin: true` trong dòng `lines[]` tương ứng. Đổi câu gợi ý thành: "Ô nhận tới {max} (đang {onHand}), {phần còn lại} vào khu lưu trữ khi lưu." Phần còn lại = `max(0, onHand + số đếm − floor(sức chứa × 1,3))`.
4. Không tích: giữ câu hiện tại (đổ đầy đúng sức chứa).
5. Thông báo sau khi lưu "N cái dư đã vào khu dự trữ" (`movedToReserve`) tự đúng vì đọc từ `receipt.lines`.
6. Có thể bỏ nhánh `WH_BIN_OVER_CAPACITY` + hộp hỏi trong `submit` (phiếu lô không còn trả lỗi này khi không gửi `force`).

**Kiểm tra:** ô 20 đang 15, nhập 500 → không tích: ô 20/20, Khu lưu trữ +495; tích: ô 26/20 (nhãn vượt sức chứa), Khu lưu trữ +474. Mã giày tích → vẫn 20/20.

**Mobile:** màn phiếu nhập trên app (nếu có) làm tương tự; chưa có thì bỏ qua.

#### 37. 🆕 11/12/2026 — AI đọc phiếu điền sẵn cả phiếu nhập (dòng 38, BE AOFP-525)

**Thay đổi so với trước:** 🔄 **bỏ nhập mù** (mục 20.1, AOFP-311): AI đọc xong thì điền sẵn luôn số lượng. Nhân viên vẫn xem lại và sửa tay trước khi lưu; luật bắt bấm "Đọc phiếu" trước khi lưu giữ nguyên.

**API:** `POST /receipt-ocr` body thêm `warehouse_id` (tuỳ chọn, gửi kho đang lập phiếu). Response thêm:
- `lotCode`: mã lô in trên phiếu (1 mã cho cả phiếu, đã đúng khuôn ô mã lô) hoặc `null` (để trống → hệ thống tự sinh như cũ).
- `lines[].match`: SKU khớp nhất của dòng, hoặc `null` = không tìm thấy.
  ```json
  { "kind": "master", "masterSku": "ATHUN-021-TRANG-M", "sellerSku": null, "platform": null, "shopId": null,
    "name": "Áo thun basic", "matchedBy": "name", "score": 0.83,
    "bins": [{ "assignmentId": "…", "binLocationId": "…", "binCode": "KA-D1-T01-T01-1", "quantityOnHand": 4 }] }
  ```
  - `matchedBy: "code"`: phiếu có in mã và mã trùng SKU (không phân biệt hoa thường, khoảng trắng, gạch). `"name"`: phiếu chỉ có tên (hoặc mã riêng của NCC), dò theo tên + màu + size; `score` 0,5–1.
  - Dò trên **mọi SKU**: SKU nội bộ (`kind: master`) và SKU sàn đang bán (`kind: seller`, có `masterSku` nếu đã nối).
  - `bins` = các ô ở kho `warehouse_id` đang chứa mã này (rỗng = chưa gán ô ở kho này → dùng tự chia ô / `assign_if_missing` như hiện nay).

**Việc web (`NewReceiptForm.tsx`, `ReceiptEvidencePanel.tsx`):**

| # | Việc |
|---|---|
| 38.1 | Gửi `warehouse_id` khi gọi `/receipt-ocr`. |
| 38.2 | Điền sẵn NCC, ngày, số phiếu NCC, **mã lô** (ô "Mã lô" trong "Thông tin thêm") khi ô đang trống. |
| 38.3 | Mỗi dòng có `match`: tạo dòng phiếu với mã đó + **số lượng = `quantity`** + `ocr_line_index`; có `bins` thì chọn sẵn ô đầu (hoặc chạy tự chia ô như khi nhập tay). Hiện nhãn "AI điền theo mã" / "AI điền theo tên" để nhân viên biết cần xem lại. |
| 38.4 | Dòng `match: null`: hiện "Không tìm thấy mã: <text>", nhân viên tự chọn mã + nhập số. |
| 38.5 | Bỏ chế độ nhập mù (ẩn số phiếu tới khi nhập) — mục 20.1. Bảng Theo phiếu – Đã nhập – Lệch vẫn giữ để thấy chỗ đã sửa. |

#### 36. 🆕 10–11/12/2026 — Khu lưu trữ nằm ngoài kệ (dòng 37, BE AOFP-522)

Thuận chốt 10/12: khu lưu trữ (trước gọi "khu dự trữ") **không còn là một khu có dãy / kệ / ô** trong kho. Nó là một nơi riêng, hiển thị dạng **bảng như trang Vật liệu đóng gói**: mỗi mã 1 dòng, không có ô. Mỗi mã giữ tối đa **500**. Mã ở Khu lưu trữ về 0 thì hệ thống báo **nhập lô mới**.

**BE làm thế nào (để web hiểu dữ liệu):** mỗi kho có sẵn 1 khu + 1 ô **hệ thống** mã `LUU-TRU` (tự tạo lần đầu cần dùng, `is_system: true`). Hàng ở Khu lưu trữ vẫn là dòng tồn của ô này, nên lô FIFO, sổ kho, giữ chỗ, chuyển ô, bổ sung chạy như cũ. Ô này không có sức chứa; giới hạn là 500 / mã.

| # | Màn | Việc |
|---|---|---|
| 36.1 | Trang **Khu lưu trữ** (`/app/inventory/reserve`, `WarehouseInventoryPage`) | Dùng `GET /warehouse/warehouses/:id/reserve-stock`. Hiện bảng giống tab Thùng ở `PackagingMaterialsPage`: Mã (masterSku, dưới là sellerSku), Tồn, Tối đa (500), Còn chỗ, Trạng thái (`out` Hết hàng đỏ, `low` Sắp hết vàng khi tồn < `lowThreshold` = 5, `full` Đầy, `ok`). **Bỏ cột Ô**. Có tìm theo mã + phân trang như trang Vật liệu. Dòng `inStorage: false` là hàng còn nằm ở khu dự trữ cũ (chưa chạy script chuyển) → hiện nhãn nhỏ "Còn ở ô {binCode}" |
| 36.2 | Mọi danh sách ô (Cấu hình kho, Theo ô, chọn ô đích khi chuyển ô / gán SKU) | BE đã ẩn khu + ô hệ thống khỏi `GET .../zones`, `.../bin-locations`. Riêng các danh sách **dòng tồn** (`sku-bin-assignments`, sổ kho, lô) vẫn có dòng `binCode = "LUU-TRU"` → hiện là **"Khu lưu trữ"**, không hiện như 1 ô kệ. Chọn ô đích khi chuyển ô: thêm 1 lựa chọn "Khu lưu trữ" (gửi `to_bin_location_id` = `binLocationId` của dòng LUU-TRU lấy từ `reserve-stock`; mã chưa có ở đó thì chuyển vào ô hệ thống — lấy id từ bất kỳ dòng `inStorage: true`; kho chưa có dòng nào thì tạm ẩn lựa chọn này) |
| 36.3 | ✅ 12/12 Tạo / sửa khu (`AdminWarehousePage`) | Bỏ lựa chọn loại khu "Dự trữ" (tạo khu mới luôn là khu lấy hàng). Gửi `zone_type: 'reserve'` → `400 WH_RESERVE_ZONE_RETIRED`. Khu dự trữ cũ đổi sang lấy hàng khi còn ô sức chứa > 30 → `409 WH_ZONE_BINS_OVER_PICK_CAP` (`details.bins` liệt kê ô) — hiện `message` |
| 36.4 | ✅ 12/12 Tạo kệ / sửa ô | Sức chứa ô khu lấy hàng **1–30** (`max`), quá thì `400 WH_BIN_CAPACITY_LIMIT` |
| 36.5 | ✅ 12/12 Mức tối thiểu | Bỏ ô nhập mức tối thiểu. Ngưỡng bổ sung cố định: ô lấy hàng còn **dưới 5** là vào "Cần bổ sung". `PATCH .../min-quantity` luôn `400 WH_MIN_QUANTITY_FIXED` |
| 36.6 | Phiếu nhập | Không đổi màn. Khác: phần dư của ô lấy hàng **luôn** vào Khu lưu trữ (trước chỉ khi kho có khu dự trữ), không còn lỗi `WH_RESERVE_NO_FREE_BIN`. Gợi ý chia ô trả 1 dòng `binCode: "LUU-TRU"` → hiện "Khu lưu trữ". Vượt 500 / mã vẫn `409 WH_RESERVE_LIMIT` |
| 36.7 | Thông báo | Loại mới `restock_needed` (Warehouse Staff, Admin, Store Owner): "N mã hết hàng ở Khu lưu trữ — cần nhập lô mới". Bấm mở `/app/inventory/reserve`. Khu / ô hệ thống không sửa, tắt, xoá, tạo kệ được: `409 WH_STORAGE_ZONE_LOCKED` |

Dữ liệu cũ: chạy 1 lần `npx ts-node -r tsconfig-paths/register -r dotenv/config scripts/migrate-reserve-to-storage.ts` (chạy thử) rồi thêm `--apply` để chuyển hàng ở khu dự trữ cũ sang Khu lưu trữ và tắt các khu cũ đã trống.

#### 35. 🆕 10/12/2026 — Gợi ý chia ô theo luật kho mới (dòng 36, BE AOFP-507)

BE: `API_LIST.md` dòng `putaway-suggestions` (mục kho). Lý do: Thuận gõ "Tổng số về" 600 ở Lập phiếu nhập, gợi ý cũ xếp khu dự trữ TRƯỚC và không tính giới hạn 500/mã, nên có thể gợi ý > 500 vào khu dự trữ rồi bấm Lưu bị 409 `WH_RESERVE_LIMIT`.

**BE đổi gì (web không phải sửa để chạy đúng):** `GET .../putaway-suggestions` giờ đổ đầy **ô lấy hàng trước**, phần dư mới sang **khu dự trữ**, và khu dự trữ chỉ nhận tới `500 − số mã đang có ở khu dự trữ`. Phần không chứa được vẫn nằm trong `shortfall` như cũ.

Response thêm 3 trường: `reserveLimit` (500), `reserveHeld` (mã đang có bao nhiêu ở khu dự trữ), `reserveCapped` (phần của `shortfall` bị chặn vì khu dự trữ chạm 500; 0 = thiếu chỗ không do giới hạn).

**Mỗi mã chỉ 1 ô dự trữ (BE AOFP-509, Thuận chốt 10/12):** mã đã có hàng ở 1 ô khu dự trữ thì không đưa được vào ô dự trữ thứ 2. Chặn ở gán SKU vào ô, phiếu nhập (kể cả 2 dòng của cùng phiếu vào 2 ô dự trữ), chuyển ô (chuyển HẾT từ ô dự trữ cũ sang ô mới thì được), sửa gán nhầm ô. Lỗi `409 WH_RESERVE_SKU_HAS_BIN`, `details: { sku, reserveBinCode, quantity }` — web hiện `message` (VD *Mã "QUAN-01-DEN-M" đã có 300 ở ô dự trữ "KD-1" — mỗi mã chỉ 1 ô dự trữ, hãy cất vào ô "KD-1".*). Gợi ý chia ô cũng chỉ trả đúng ô dự trữ của mã (hoặc 1 ô dự trữ trống nếu mã chưa có).

**Web nên làm (`fe/src/components/warehouse/NewReceiptForm.tsx` ~dòng 279, chỗ setSplitNote):** khi `reserveCapped > 0` thì câu báo thêm lý do. Ví dụ ô lấy hàng trống 9, khu dự trữ chưa có mã, gõ 600 → BE trả 2 dòng (9 ô lấy hàng + 500 khu dự trữ), `shortfall` 91, `reserveCapped` 91 → hiện **"Kho thiếu chỗ cho 91 cái — khu dự trữ mỗi mã giữ tối đa 500 (đang có 0)."** Khi `reserveCapped = 0` giữ câu cũ "Kho thiếu chỗ cho {shortfall} cái."

#### 34. 🆕 09/12/2026 — Đồng bộ catalog Tiki, nối SKU Tiki (dòng 35, BE AOFP-491)

**Vì sao:** trước đây BE chỉ kéo **đơn** Tiki, không kéo **danh sách sản phẩm** → SKU Tiki không có trong hồ sơ sản phẩm → màn nối SKU không có dòng Tiki (VD `DAM-004-DEN-L` có trong đơn `4890958818` mà không nối được). Tiki có API sản phẩm (`GET /integration/v2.1/products`), OptiPack chưa gọi. Nay đã gọi.

**BE làm gì:** nút "Đồng bộ catalog" (`POST /product-master/sync`, không gửi `shop_id`) và cron mỗi giờ kéo thêm shop Tiki đang kết nối (`365980`). Mỗi sản phẩm Tiki = 1 dòng hồ sơ: SKU sàn = **mã nhà bán** (`original_sku`, cùng mã trên đơn Tiki); sản phẩm Tiki không có mã nhà bán thì bỏ qua. Mã trùng SKU nội bộ → **tự nối** như Lazada. Đồng bộ tăng dần như Lazada (`full=true` lấy toàn bộ). 🔄 10/12: bản chạy thật là bản của Việt trong main (AOFP-492 "đẩy số bán được lên Tiki", cùng số AOFP với commit của Thuận) — 2 bên làm trùng, khi merge giữ bản của Việt. Tiki không trả kích thước → dòng Tiki vào "Chưa đo" trừ khi cùng SKU nội bộ đã đo ở sàn khác (tự chép số đo).

| # | Màn | Việc FE |
| --- | --- | --- |
| 34.1 | Cấu hình kho → Catalog (`CatalogPanels.tsx` `syncCatalog`, ~dòng 1498) | **Không bắt buộc sửa** — gọi không `shop_id` đã gồm Tiki. Nên: thông báo kết quả theo từng sàn (`results[].platform`, `products`, `synced`), VD "Lazada 12 SKU · Tiki 4 SKU"; dòng lỗi hiện `platform` + `error` |
| 34.2 | Đồng bộ 1 shop (nếu có nút riêng) | `POST /product-master/sync?platform=tiki&shop_id=365980&full=true` (trước chỉ nhận lazada / aurelle / chophien, tiki bị coi là lazada) |
| 34.3 | Nối SKU / SKU chưa nối / Chưa đo | Không đổi code: dòng Tiki tự hiện, tên sàn `platformName('tiki')` = "Tiki" đã có trong `lib/platforms.ts` |

**Thử (người test):** chạy BE có `TIKI_CLIENT_ID/SECRET`, bấm "Đồng bộ catalog" → màn nối SKU có dòng "Tiki · DAM-004-… · 365980"; mã trùng SKU nội bộ hiện "Đã nối". Nếu Tiki trả lỗi → `results[]` có `ok: false` + `error` (gửi Thuận câu lỗi để chỉnh BE).

#### 33. 🆕 09/12/2026 — Kho: bỏ Kiểm kê, khu dự trữ 500, tạo kho theo Tỉnh/Quận, xử lý phiếu chưa xác minh ảnh (dòng 34, BE AOFP-478 – 481)

BE: `API_LIST.md` mục 40. Luật do Thuận chốt 09/12/2026.

**33.1 ⚠ Bỏ Kiểm kê (AOFP-478) — làm ngay.** BE đã gỡ `POST .../sku-bin-assignments/:assignmentId/adjust` (gọi → 404). Lý do: ô KA-D2-T03-T03-2 lên 10000/20 vì kiểm kê không có trần.
- Xoá: `fe/src/api/warehouse.api.ts` (~dòng 625, hàm gọi `/adjust`), hook trong `hooks/useAdminWarehouse.ts`, nút + form Kiểm kê ở `pages/AdminWarehousePage.tsx` và `pages/WarehouseInventoryPage.tsx` (+ test), `lib/bin-placement.ts` phần kiểm kê.
- Thông báo `stock_count_increased` không còn sinh mới: giữ nhãn trong `types/notifications.ts` + `lib/notification-nav.ts` để đọc thông báo cũ, không thêm gì.
- Lịch sử sổ kho vẫn có dòng loại `adjust` và lô nguồn `count_found` cũ → giữ nhãn hiển thị.

**33.2 ⚠ Tạo / sửa kho theo Tỉnh → Quận (AOFP-480) — làm ngay.** `AdminWarehousePage.tsx` ~dòng 609 đang gửi `warehouse_code` + `address` → BE trả 400 (thiếu `province_code`, `district_code`).
| Bước | Việc FE |
| --- | --- |
| 1 | Dropdown **Tỉnh/TP**: `GET /warehouse/warehouse-locations/provinces` → `[{ code, name, fullName, abbr }]` (63 tỉnh kiểu cũ) |
| 2 | Chọn tỉnh → dropdown **Quận/Huyện**: `GET /warehouse/warehouse-locations/provinces/{code}/districts` → `[{ code, fullName }]` |
| 3 | Chọn tỉnh → hiện **Mã kho** chỉ đọc: `GET /warehouse/warehouse-locations/next-code?province_code=79` → `{ warehouseCode: "WH-HCM-001", abbr }`. Bỏ ô gõ mã kho |
| 4 | Ô **Địa chỉ** = số nhà, đường, phường (5–255 ký tự). BE tự ghép "…, Quận 7, Thành phố Hồ Chí Minh" |
| 5 | `POST /warehouse/warehouses { warehouse_name (2–120), province_code, district_code, address, warehouse_code? }` — gửi lại mã đã xem ở bước 3. 409 `WH_WAREHOUSE_CODE_IN_USE` (vừa có người tạo trùng) → gọi lại bước 3, báo "Mã đã đổi thành …" |
| 6 | Sửa kho (`PATCH`): đổi tỉnh/quận phải gửi **cả 2**; kho cũ (`provinceCode = null`) chỉ sửa tên / địa chỉ như trước, muốn gắn tỉnh/quận thì gửi cả `address` |
Lỗi mới: 400 `WH_INVALID_LOCATION`, 400 `WH_WAREHOUSE_CODE_PROVINCE_MISMATCH`. Response kho thêm `provinceCode`, `districtCode`, `streetAddress`.
Viết tắt tỉnh trùng chữ cái đầu: tỉnh mã GSO nhỏ giữ gốc, tỉnh sau thêm 1 chữ (HN/HNA, QN/QNA/QNG, DN/DNO/DNA, BD/BDU, BT/BTR, HG/HGI, LC/LCH, TN/TNI). FE không tự tính, chỉ hiện `abbr` của BE.

**33.3 ⚠ Phiếu nhập: NCC + số phiếu NCC bắt buộc (AOFP-481) — làm ngay.** `supplier` (2–120) và `supplier_document_no` (3–60) thiếu → 400. Ô "Số phiếu NCC" vẫn điền sẵn `documentNo` AI đọc, nhân viên sửa được; thêm dấu * và chặn bấm Lưu khi trống.

**33.4 Giới hạn bố cục + ô chữ (AOFP-480).** Tạo kệ: dãy chỉ **D1..D5**, số kệ mỗi bên **1..5** (dropdown thay ô gõ). Khu vẫn KA..KZ. Tên khu 2–60, tên kho 2–120; chuỗi toàn dấu cách bị chặn. Kệ cũ vượt giới hạn vẫn hiện bình thường.

**33.5 Khu dự trữ (AOFP-479).**
| # | Màn | Việc FE |
| --- | --- | --- |
| a | Tồn kho → tab mới **"Khu dự trữ"** (kiểu bảng Vật liệu đóng gói) | `GET /warehouse/warehouses/{wid}/reserve-stock` → cột Mã SKU (`masterSku ?? sellerSku`), Ô dự trữ (`binCode`), Tồn, Tối đa (`maxQuantity` = 500), Còn chỗ (`freeSpace`), Trạng thái: `out` Hết · `low` Sắp hết (< 5) · `full` Đầy · `ok` Còn hàng |
| b | Cần bổ sung | Mỗi dòng có nút **"Bổ sung"** → `POST /warehouse/warehouses/{wid}/replenishment/{assignmentId}/confirm` (không body). Trả `{ moved, quantityOnHand, transfers[] }` → báo "Đã chuyển {moved} từ {fromBinCode} lên {binCode}". 409 `WH_NOTHING_TO_REPLENISH` → hiện `message`. Bỏ cách bấm Chuyển từng nguồn |
| c | Phiếu nhập | Ô lấy hàng không đủ chỗ thì BE **tự chia**: đầy ô lấy hàng, phần dư vào ô dự trữ của mã đó. Sau khi lưu, `lines[]` có thể nhiều hơn số dòng gửi lên — hiện đúng theo response. Lỗi mới: 409 `WH_RESERVE_LIMIT` (dự trữ mã này vượt 500, `details.remaining`), 409 `WH_RESERVE_NEEDS_PICK_LEVELS` (đặt ngưỡng bổ sung cho ô lấy hàng trước), 409 `WH_RESERVE_NO_FREE_BIN` (tạo thêm kệ trong khu dự trữ) → hiện `message`, không cho force |
| d | Phiếu nhập | Nhân viên muốn xếp vượt ô lấy hàng (hàng mềm ≤ +30%) vẫn gửi `force: true` như cũ — khi đó BE không chia |
| e | Chuyển ô / gán ô vào ô dự trữ | Cũng bị trần 500 → 409 `WH_RESERVE_LIMIT` |
| g | Phiếu nhập lô (🔄 09/12, AOFP-486) | BE **không còn** trả 409 `WH_RESERVE_HAS_SAME_SKU` ở phiếu nhập lô (bỏ hộp "Hàng mới hay bổ sung từ dự trữ"). Nhánh xử lý trong `NewReceiptForm.tsx` (~dòng 328) không còn chạy — xoá được, gửi `confirm_new_stock` cũng không sao. **"Nhập thêm" 1 dòng vẫn hỏi như cũ** (mục 28.9) |
| f | Cần bổ sung (🔄 09/12) | Mỗi dòng thêm `reasons[]`: `below_min` (tồn ô ≤ ngưỡng) và/hoặc `short_for_orders` (tổng tồn kệ lấy hàng `pickOnHand` < số đơn đang giữ `reservedForOrders`). Hiện nhãn "Dưới ngưỡng" / "Kệ thiếu cho đơn: kệ {pickOnHand}, đơn giữ {reservedForOrders}". `minQuantity` có thể `null` (ô chưa đặt ngưỡng). Dòng "Kệ thiếu cho đơn" BE xếp lên đầu. Bảng khu dự trữ **không** có cột "đang giữ cho đơn" (Thuận chốt) |

**33.6 Phiếu "Chưa xác minh ảnh" (AOFP-481).**
- AI giờ phân loại ảnh: không phải phiếu (selfie, phong cảnh…) → `POST /receipt-ocr` trả 422 `WH_RECEIPT_OCR_NOT_A_SLIP` **không kèm** `ocrAttemptId` → không lưu được, bắt chụp lại. AI là phiếu nhưng đọc thiếu → vẫn trả kết quả (có thể 0 dòng) để nhập tay.
- AI lỗi / chưa cấu hình (502/503, có `ocrAttemptId`) → lưu như cũ, phiếu `aiUnverified`, BE báo Admin + Store Owner **ngay** (thông báo mới `receipt_ai_unverified` → mở chi tiết phiếu).
- Chi tiết phiếu (Admin, Store Owner): gọi `GET .../receipts/{id}/actions` → `{ canApprove, canRequestRetake, canCancel, unitsOut, lines[] }`, hiện nút theo cờ:
  - **Duyệt** → `POST .../receipts/{id}/approve`.
  - **Yêu cầu chụp lại ảnh** → `POST .../receipts/{id}/request-retake { note? }`.
  - **Huỷ phiếu** (chỉ khi `canCancel`) → hộp bắt nhập lý do (5–500) → `POST .../receipts/{id}/cancel { reason }`. `unitsOut > 0` → ẩn nút, ghi "Đã có {unitsOut} sản phẩm rời ô — không huỷ được".
- Nhân viên (Warehouse Staff): phiếu có `retakeRequestedAt` → nút **"Gửi ảnh phiếu mới"** → tải ảnh (`/proof-photos?purpose=receipt`) → `POST .../receipts/{id}/photos { document_photo_urls }`.
- Response phiếu thêm `status` (`active`/`cancelled`), `cancelledAt`, `cancelledBy`, `cancelReason`, `retakeRequestedAt`, `retakeNote`, `retakeSubmittedAt`, `previousPhotoUrls`; `warnings` thêm `RETAKE_REQUESTED`. Phiếu đã huỷ: nhãn "Đã huỷ" + lý do, ẩn mọi nút.
- 4 thông báo mới: `receipt_ai_unverified`, `receipt_retake_requested`, `receipt_photo_resubmitted`, `receipt_cancelled` → đều mở chi tiết phiếu (`relatedEntityType = stock_receipt`). Huỷ làm nhóm đơn thiếu hàng → `stock_shortage` như cũ.
- 🔄 09/12 (AOFP-483): phiếu nhập lô **luôn** phải đọc AI trước khi lưu, không còn theo công tắc "bắt buộc thử đọc AI". Không có `ocr_scan_id` lẫn `ocr_attempt_id` → 400 `WH_RECEIPT_OCR_REQUIRED`. Màn phiếu nhập: khoá nút Lưu tới khi đã bấm "Đọc phiếu" (thành công, hoặc lỗi 502/503 có `ocrAttemptId`). Công tắc ở Cài đặt AI không còn tác dụng với phiếu nhập — đổi nhãn hoặc ẩn.

**Thử (người test):**
| # | Làm | Kết quả đúng |
|---|---|---|
| 1 | Tạo kho chọn TP Hồ Chí Minh → Quận 7 | Mã hiện WH-HCM-001; lưu xong địa chỉ "…, Quận 7, Thành phố Hồ Chí Minh" |
| 2 | Ô lấy hàng sức chứa 100 đang có 90 (ngưỡng 20), nhập 50 | Ô lấy hàng 100, ô dự trữ của mã +40 |
| 3 | Dự trữ mã đang 480, nhập để phần dư 40 vào dự trữ | Báo vượt 500, không cộng gì |
| 4 | Ô lấy hàng xuống dưới ngưỡng, bấm "Bổ sung" | Ô lên đầy, dự trữ giảm đúng số |
| 5 | Chụp ảnh selfie bấm "Đọc phiếu" | Báo không phải phiếu, không lưu được |
| 6 | Phiếu chưa xác minh ảnh 500, chưa lấy cái nào → Huỷ (có lý do) | Tồn trừ 500, phiếu "Đã huỷ", nhân viên nhận thông báo lập lại |
| 7 | Phiếu 500 đã lấy 10 | Không có nút Huỷ, chỉ Duyệt / Yêu cầu chụp lại |

#### 28. 🆕 06/12/2026 — Kho: lô lớn nhiều mã, số phiếu NCC, trần sức chứa, khu dự trữ, 1 kho hoạt động (dòng 28)

BE: `API_LIST.md` mục 36. Bài toán: 1 lô NCC giao 5.000 quần + 2.000 áo, mỗi ô chỉ chứa vài trăm, 1 ô 1 mã. Web hiện chỉ nhập **1 dòng / phiếu** (`WarehouseInventoryPage.tsx` ~dòng 811 `lines: [{ assignment_id: row.id, ... }]`), nên mã thứ 2 dùng lại ảnh phiếu bị 409 `WH_RECEIPT_PHOTO_REUSED`.

| # | Màn | Việc FE |
| --- | --- | --- |
| 28.1 | Tồn kho → nút mới **"Phiếu nhập"** (Warehouse Staff, Admin) | Màn phiếu nhập NHIỀU dòng: 1 bộ ảnh phiếu (`ReceiptEvidencePanel` dùng lại) + bảng dòng (mã SKU, ô, số đếm, dòng trên phiếu, lý do lệch) → `POST .../receipts` **1 lần** cho cả phiếu. Nhập mù giữ như mục 20.1. Mỗi dòng ≤ **10.000** (chặn ở ô nhập; số lớn hơn thì tự tách thành nhiều dòng cùng ô) |
| 28.2 | Phiếu nhập | Ô **"Số phiếu NCC"** (`supplier_document_no`), điền sẵn từ `documentNo` của `POST /receipt-ocr`, cho sửa. Lỗi 409 `WH_RECEIPT_DOCUMENT_REUSED` → "Phiếu này đã nhập ở phiếu {details.existingReceiptCode} — hàng chuyển từ ô khác thì dùng Chuyển ô". Bỏ trống vẫn lưu được: sau khi lưu đọc `warnings[]` → toast vàng (`DOCUMENT_NO_MISSING`: "Phiếu không có số — chủ shop sẽ kiểm lại"; `DOCUMENT_NO_MISMATCH`: "Số phiếu khác số trên ảnh"; `OVER_CAPACITY`: "Ô {overCapacityBins} đang vượt sức chứa") |
| 28.3 | Phiếu nhập | Nút **"Tự chia ô"** cạnh mỗi mã: `GET .../putaway-suggestions?platform&shop_id&seller_sku&quantity` → điền sẵn các dòng theo `allocations[]` (nhân viên sửa được). Dòng có `assignmentId` gửi `assignment_id`; dòng `assignmentId = null` (ô trống) gửi `bin_location_id` + `platform` + `shop_id` + `seller_sku` + **`assign_if_missing: true`** + `confirm_other_bin: true`. `shortfall > 0` → báo đỏ "Kho thiếu chỗ cho {shortfall} cái". Nhãn "Khu dự trữ" khi `inReserve` |
| 28.4 | Mọi chỗ đưa hàng vào ô (phiếu nhập, nhập thêm, gán SKU, chuyển ô) | Hộp xác nhận vượt sức chứa (`WH_BIN_OVER_CAPACITY`) ghi thêm "tối đa {details.maxWithForce}". Mã mới **`WH_BIN_OVER_CAPACITY_LIMIT`** (vượt quá +30%): KHÔNG hiện hộp force, báo "chỉ xếp thêm được {details.remainingWithForce}, phần còn lại chọn ô khác" — thêm vào `describeBinPlacementBlock` (`lib/bin-placement.ts`) như `WH_BIN_OVER_CAPACITY_HARD` |
| 28.5 | Tồn kho → tab Phiếu nhập | Bộ lọc **"Cần xem lại"** (`?flagged=true`). Danh sách + chi tiết hiện **Số phiếu NCC** (`supplierDocumentNo`) và nhãn "Thiếu số phiếu" / "Số phiếu khác ảnh" / "Vượt sức chứa ô …" |
| 28.6 | Cấu hình kho → Khu (Admin) | Form tạo / sửa khu thêm **Loại khu**: Khu lấy hàng (`pick`, mặc định) / Khu dự trữ (`reserve`) → `zone_type`. Hiện nhãn "Khu dự trữ" theo `zoneType` |
| 28.7 | Cấu hình kho → dòng SKU trên ô (Admin) | Ô **"Mức tối thiểu"** (chỉ ô ở khu lấy hàng) → `PATCH .../sku-bin-assignments/:id/min-quantity { min_quantity }` (bỏ trống = `null`). Hiện `minQuantity` trong bảng tồn |
| 28.8 | Tồn kho → tab mới **"Cần bổ sung"** (Warehouse Staff, Admin; Store Owner chỉ xem) | `GET .../replenishment-suggestions`: mỗi dòng ô lấy hàng (mã, còn/tối thiểu, bổ sung tới) + danh sách `sources[]`. Nút **"Chuyển"** từng nguồn → `POST .../sku-bin-assignments/{sources[].assignmentId}/transfer { to_bin_location_id: binLocationId, quantity }` (dùng lại hộp Chuyển ô, điền sẵn). `suggestedQuantity = 0` → nhãn "Khu dự trữ hết — cần nhập NCC" |
| 28.9 | Nhập lô mới (phiếu nhập, nhập thêm) | Bắt 409 **`WH_RESERVE_HAS_SAME_SKU`**: hộp 2 nút với nội dung `message` + `details.reserveBins[]` ({binCode, quantity}): **"Hàng mới từ NCC"** → gửi lại kèm `confirm_new_stock: true`; **"Bổ sung từ khu dự trữ"** → đóng phiếu, mở hộp Chuyển ô với ô nguồn là ô dự trữ |
| 28.10 | Chuông thông báo | 2 loại mới: `bin_over_capacity` ("Phiếu nhập vượt sức chứa ô" → mở tab Phiếu nhập, `relatedEntityId` = id phiếu) và `replenishment_needed` ("Ô lấy hàng cần bổ sung" → mở tab Cần bổ sung). Thêm vào `NOTIFICATION_TYPES` (`types/notifications.ts`) + `lib/notification-nav.ts` |
| 28.11 | Cấu hình kho → Kho (Admin) | Mỗi lúc chỉ **1 kho hoạt động**. Tạo kho khi đã có kho hoạt động → BE tạo ở trạng thái tắt: báo "Kho mới đang tắt — chuyển hết hàng khỏi kho cũ, tắt kho cũ rồi bật kho này". Bật kho → 409 `WH_ANOTHER_WAREHOUSE_ACTIVE` (hiện `message`, `details.activeWarehouseCode`). Tắt kho → thêm 409 `WH_HAS_OPEN_GROUPS` (`details.openGroups`). Nhãn "Đang hoạt động" cạnh kho đang bật |
| 28.12 | Khối ảnh phiếu (`ReceiptEvidencePanel.tsx`) | Thêm nút rõ ràng **"Chọn ảnh từ máy"** (hiện chỉ có ô gạch đứt bấm vào mới mở chọn file); đổi tên mục "Ảnh đã tải lên" (dòng ~225) thành "Ảnh phiếu đã tải (7 ngày gần đây)" cho khỏi nhầm là chọn ảnh trên máy. Nhận ảnh HEIC theo đuôi tệp: dòng ~74 lọc `f.type.startsWith('image/')` bỏ mất ảnh `.heic` trên Windows (type rỗng) → thêm `/\.(heic\|heif)$/i.test(f.name)`; `ProofPhotoPicker.tsx` dòng ~37 cũng vậy |

Danh sách lấy hàng: BE tự xếp ô khu lấy hàng trước ô khu dự trữ (không đổi field) — FE không phải sửa. Ảnh minh chứng (`optipack/proof`) không gắn thao tác nào sau 7 ngày bị BE xoá — không cần sửa FE.

#### 31. 🆕 07/12/2026 — Chặn nhập bậy mức cao (dòng 32, BE AOFP-430 – 436)

BE: `API_LIST.md` mục 38. Nguồn: tài liệu "Rà soát unhappy case BE" mục 10.1 – 10.6, 10.15.

| # | Màn | Việc FE |
|---|---|---|
| 31.1 | **Mọi ô lý do** — phiếu nhập (`receipt-evidence.ts` ~65, `receipt-evidence.api.ts`, `warehouse.api.ts`, `useAdminWarehouse.ts`, `AdminWarehousePage.tsx`, `WarehouseInventoryPage.tsx`, `types/warehouse-admin.ts`) | ⚠ **Làm trước:** đổi ô gõ thành **danh sách chọn** + ô ghi chú khi chọn "Khác". Gửi `mismatch_reason_code` (+ `mismatch_reason_note`), `partial_reason_code` (+ `_note`), `no_photo_reason_code` (+ `_note`) thay cho 3 trường chữ cũ. Danh sách mã ở `API_LIST.md` mục 38. "Khác": ≥ 10 ký tự và ≥ 2 từ có ≥ 2 chữ cái (VD "Thùng bị ướt 5 cái") — kiểm luôn ở form cho người dùng biết sớm |
| 31.2 | Phiếu nhập / Nhập thêm → ô "Ngày nhập" | Nhân viên: chặn chọn ngày trước (hôm nay − 30 ngày) (`min` của ô ngày); BE trả 400 `WH_RECEIPT_DATE_TOO_OLD` (`details.earliest`). Admin: chọn cũ hơn thì hiện thêm danh sách lý do `backdate_reason_code` (Nhập tồn đầu kỳ / Nhập bù phiếu cũ / Sửa ngày theo phiếu NCC / Khác + ghi chú); thiếu → `WH_BACKDATE_REASON_REQUIRED`. Chi tiết phiếu hiện `backdateReason` |
| 31.3 | Kiểm kê (web nhân viên kho + trang Kho Admin) | Số đếm tối đa **10.000**. Lý do khớp chiều lệch: lỗi `WH_ADJUST_REASON_DIRECTION` → hiện `message`. Tồn tăng vượt sức chứa → dùng lại hộp `confirmOverCapacity` (đang có cho nhập hàng / chuyển ô): `WH_BIN_OVER_CAPACITY` → hỏi rồi gửi lại kèm `force: true`; `WH_BIN_OVER_CAPACITY_LIMIT` / `_HARD` → chỉ báo lỗi |
| 31.4 | Cấu hình kho → Tạo kệ (`AdminWarehousePage.tsx`) | Ô "Sức chứa mỗi ô" **bắt buộc** 1–100.000. Sửa ô: bỏ lựa chọn "không giới hạn" (BE không nhận `capacity: null`) |
| 31.5 | Cấu hình kho → danh sách ô | Nút lọc **"Ô chưa có sức chứa"** → `GET .../bin-locations?missing_capacity=true` (ô cũ đã tắt: thêm `include_inactive=true`) để Admin điền dần. Nhập / nhập thêm / gán kèm tồn / chuyển vào ô đó → 409 `WH_BIN_CAPACITY_MISSING` → hiện `message` |
| 31.6 | Vật tư đóng gói → Nhập thêm (`PackagingMaterialsPage.tsx`) | Trần mỗi lần: thùng **2.000**, túi **5.000**, vật tư chèn **10.000** (`max` của ô số; route `purchase` trả `PKG_INTAKE_QUANTITY_TOO_LARGE`). Thêm ô **"Số phiếu NCC"** (không bắt buộc) → `supplier_document_no`; trùng → 409 `PKG_SUPPLIER_DOCUMENT_REUSED` → hiện `message`. Lý do lệch dùng mã như 31.1 |
| 31.7 | Phiếu nhập → bước "Đọc phiếu bằng AI" | Khi Cài đặt AI bật `requireReceiptOcr`: **khoá nút Lưu tới khi đã bấm "Đọc phiếu"**. AI trả lỗi 503 / 502 / 422 → lấy `details.ocrAttemptId`, báo "AI đọc phiếu đang tạm ngưng — bạn vẫn lưu được, phiếu sẽ ghi Chưa đối chiếu AI", mở nhập tay và gửi `ocr_attempt_id` khi lưu (đổi ảnh thì phải đọc lại). Lỗi `WH_RECEIPT_OCR_REQUIRED` / `WH_RECEIPT_OCR_ATTEMPT_INVALID` → hiện `message`. Công tắc tắt: giữ như hiện nay |
| 31.8 | Phiếu nhập → số phiếu NCC | Số gõ khác số AI đọc: hiện cả 2 số, bắt chọn `document_no_mismatch_reason_code` (AI đọc sai số phiếu / Phiếu NCC ghi sai / Khác); thiếu → `WH_DOCUMENT_NO_MISMATCH_REASON_REQUIRED`. Số trên ảnh đã nhập → 409 `WH_RECEIPT_DOCUMENT_REUSED` có `details.fromPhoto: true` → hiện `message` ("Ảnh này là phiếu …") |
| 31.9 | Danh sách phiếu nhập (Store Owner, Admin) | Nhãn **"Chưa đối chiếu AI"** (`aiUnverified`), cảnh báo `AI_UNVERIFIED`. Chọn nhiều phiếu → nút **"Đã kiểm"** (không bắt buộc) → `POST .../receipts/review { receipt_ids }`; bộ lọc "Cần xem lại" (`?flagged=true`) tự bỏ phiếu đã kiểm. Hiện `reviewedAt` / người kiểm, `documentNoMismatchReason` |
| 31.10 | Cài đặt AI (`/ai-settings`, Admin) | Công tắc **"Bắt buộc thử đọc phiếu AI khi nhập kho"** → `PUT /ai-settings { require_receipt_ocr }`, mặc định tắt. Chỉ bật sau khi 31.7 xong (web) và app mobile đã có màn phiếu nhập |
| 31.11 | Chuông thông báo | 2 loại mới: `stock_count_increased` ("Kiểm kê làm tồn tăng" → mở tồn của ô, `relatedEntityId` = dòng tồn) và `receipt_review_summary` ("Phiếu nhập hôm nay nên xem lại" → mở danh sách phiếu `?flagged=true`). Thêm vào `NOTIFICATION_TYPES` |

</details>

<details>
<summary>✅ Dòng 29, 30 — mục 27, 29 (rà 16/12/2026: đã xong trên web)</summary>

| # | Việc | Mục | Ước lượng | Trạng thái |
|---|---|---|---|---|
| 30 | 🆕 05/12 **In vận đơn chỉ ở màn Đóng gói** (BE AOFP-411): bỏ "Nhãn PDF" / "Nhãn hãng" ở màn Giao hàng, `canPrintLabel` ở Đóng gói chỉ Packaging + Admin | 27 | ~1 giờ | ✅ Rà 16/12: `ShippingPage` không còn "Nhãn PDF" / `runCarrier('label')`; `canPrintLabel` ở Đóng gói = Packaging Staff + Admin |
| 29 | 🆕 06/12 **Rà FE ↔ BE**: việc BE đã có mà web còn thiếu — in vận đơn chỉ ở Đóng gói (mục 27 chưa làm), mã lỗi ảnh phiếu, chi tiết phiếu nhập thiếu field, nút đẩy tồn AURELLE, chuyển món giữa kiện, `orders[].explanation`, ngừng riêng 1 sàn | 29 | ~1 ngày | ✅ Rà 16/12: 29.1 (như dòng 30), 29.2 (3 mã lỗi ảnh phiếu), 29.3 (`ocrPartialReason`, `codeMismatch`, `noPhotoReason`), 29.4 (`stock/push`), 29.5 (`MoveItemDialog` → `move-item`), 29.6 (`PlanExplanation` tô vàng "< 80%"), 29.7 (`only_this`) đều đã có |

#### 27. 🆕 05/12/2026 — In vận đơn chỉ ở màn Đóng gói (AOFP-411 BE xong)

BE: `GET /documents/shipping-label/:groupId` (nhãn PDF OptiPack) và `GET /shipments/:id/carrier/label` (nhãn A5 của hãng) **chỉ còn Packaging Staff + Admin**. Shipping Coordinator / Warehouse Staff gọi → 403. Bên đóng gói in và dán nhãn ngay ở bước đóng gói (sau khi điều phối tạo vận đơn).

| # | Màn | Việc FE |
| --- | --- | --- |
| 27.1 | Giao hàng (`ShippingPage.tsx`) | Bỏ nút **"Nhãn PDF"** ở thanh dưới và nút **"Nhãn hãng"** trong chi tiết vận đơn (`runCarrier('label')`, `getCarrierLabel`). Giữ "Phiếu bàn giao", "Bảng kê chuyến", nhãn Tiki |
| 27.2 | Đóng gói (`PackagingWorkbench.tsx` ~dòng 378) | `canPrintLabel` = Packaging Staff hoặc Admin (bỏ Warehouse Staff) cho khớp quyền BE. Giữ thẻ "In vận đơn"; nhóm chưa có vận đơn vẫn hiện "Chờ điều phối tạo vận đơn rồi in lại" |
| 27.3 | (tuỳ chọn) Đóng gói | Thêm nút "Nhãn hãng (GHN)" cạnh "In vận đơn" nếu muốn in nhãn A5 của GHN: `GET /shipments/:id/carrier/label` → mở `url` |

**Ảnh phiếu NCC (AOFP-400, không cần sửa FE):** ảnh tải lên mà **7 ngày** chưa gắn vào phiếu nào bị BE xoá khỏi Cloudinary (job 03:17 mỗi đêm). Danh sách "Ảnh đã tải lên" vì vậy chỉ còn ảnh chưa quá 7 ngày và ảnh đã làm chứng từ.

#### 29. 🆕 06/12/2026 — Rà FE ↔ BE: BE đã có, web còn thiếu (dòng 29)

Đối chiếu route trong controller BE với `fe/src` (`main` 06/12, sau PR #306). Bỏ qua route chỉ dành cho app mobile (`/auth/google/mobile`, `/notifications/devices`, `bins/by-code`), webhook/callback, website AURELLE và route cũ không dùng (`/order-groups/:id/fulfillment/ship|deliver|return`).

| # | Màn | Việc FE |
| --- | --- | --- |
| 29.1 | Giao hàng / Đóng gói | **Mục 27 chưa làm:** `ShippingPage.tsx` vẫn còn nút "Nhãn PDF" (~dòng 2480) và "Nhãn hãng" (`runCarrier('label')` ~dòng 2319) — Shipping Coordinator bấm sẽ bị 403. `PackagingWorkbench.tsx` dòng 379 `canPrintLabel` vẫn gồm Warehouse Staff |
| 29.2 | Khối ảnh phiếu | Mục 20.2 / 20.7 chưa rẽ nhánh theo mã: `WH_RECEIPT_OCR_NOT_A_SLIP` (422) → "Ảnh không giống phiếu giao hàng, chụp lại"; `WH_RECEIPT_PHOTO_REUSED` (409) → hiện `message` của BE ("Ảnh phiếu đã được sử dụng trên phiếu nhập kho khác…") và giữ nút chụp lại; `WH_RECEIPT_OCR_UNAVAILABLE` (503) → "Chưa cấu hình AI đọc phiếu — nhập tay". (20.3–20.6, 20.8 vẫn chờ BE: chưa có `WH_RECEIPT_LINE_UNMATCHED`, `stock_receipt_unchecked`, `reviewed`, `source`) |
| 29.3 | Chi tiết phiếu nhập | BE đã trả mà web chưa hiện: `ocrPartialReason` + `ocrExtraLineIndexes` (phiếu khớp một phần — dòng trên phiếu chưa gắn), `ocrChecks[].codeMismatch` (mã in trên phiếu khác SKU đã nhập → nhãn cam), `noPhotoReason` (Admin nhập không ảnh) |
| 29.4 | Kết nối sàn / AURELLE (Admin, Store Owner) | Nút **"Đẩy tồn lên AURELLE ngay"** → `POST /marketplace-writeback/stock/push` (`?force=true` = gửi lại mọi SKU). Hiện chỉ có màn dòng báo trạng thái lỗi (`/admin/writeback/failed`) |
| 29.5 | Kế hoạch đóng gói (dòng 10 còn lại) | Chuyển món giữa 2 kiện cùng `shareGroup`: `POST /order-groups/:groupId/packing-plan/parcels/:parcelNo/move-item` — web chưa gọi |
| 29.6 | Thẻ kế hoạch đóng gói (dòng 25 còn lại) | Hiện `orders[].explanation`, tô vàng câu chứa "< 80%" |
| 29.7 | Product Master (mục 22 còn lại) | Ngừng riêng 1 sàn: `PATCH /product-master/:id/retire { retired: true, only_this: true }` với `id` trong `platforms[]` |

</details>

<details>
<summary>✅ Bảng việc dòng 1–27 (28/10 → 03/12) — đã xong trên web</summary>

| # | Việc | Mục | Ước lượng | Trạng thái |
|---|---|---|---|---|
| 1 | Màn Giao hàng: **điền sẵn 4 ô địa chỉ** từ `GET /shipping/recipients/:groupId` (đơn AURELLE không phải gõ tay), chip **"Địa chỉ mô phỏng #n"** cho đơn bị che, hiện `assumptions` của báo giá | 1 | ~1 giờ | ✅ 09/11 — `ShippingPage` điền sẵn 4 ô từ `GET /shipping/recipients`, chip "Địa chỉ mô phỏng", hiện `assumptions` |
| 2 | **Khung 3D dựng theo kế hoạch thật**: `Packing3DBoxViewer.tsx` hiện chỉ vẽ cảnh mẫu cố định (kích thước thùng đoán theo tên thùng, món hàng vẽ sẵn), **không đọc `parcels[].placements`** mà BE đã trả. Phải vẽ từng món theo `x, y, z, dx, dy, dz` (mm) + `orientation` + `folded`; scale đều, túi zip nằm trong ô, món đỡ | 2 | ~1–2 ngày | ✅ 30/10 — đã làm, chưa thử với kế hoạch thật trên trình duyệt (xem mục 2) |
| 3 | (Tuỳ chọn) Chi tiết 1 sản phẩm Product Master `GET /product-master/:id` (FE chưa có hàm). 🔄 28/10: phần Bảng điều khiển chuyển sang dòng 7 | 3 | Tuỳ | ✅ 31/10 — `getProductMaster` + nút Chi tiết ở tab Nối SKU |
| 4 | 🆕 Màn lấy hàng đơn gộp: **chia khay theo đơn** — mỗi đơn 1 màu + nhãn khay (A, B, C…), bảng "Khay của nhóm", quét SKU có ≥ 2 đơn thì hỏi bỏ vào khay nào và đếm còn lại từng khay (chỉ FE, không đổi BE) | 3.1 | ~nửa ngày | ✅ 31/10 — `WarehousePage` (đếm tạm, không lưu BE) |
| 5 | 🆕 Màn lấy hàng (Warehouse Staff): **lấy chung các nhóm cùng người nhận** (khác sàn / liên kết tay) bằng `GET /warehouse/:warehouseId/picking-list?group_ids=` — hiện chỉ có ở màn Admin | 3.2 | ~nửa ngày | ✅ 31/10 — nút lấy chung trên `WarehousePage` |
| 6 | 🆕 Màn đóng gói: khoá **"Đóng nhanh"** theo field mới `packScanRequired` (nhóm ≥ 2 đơn **hoặc** khác tên) thay cho `recipientNamesDiffer`; xử lý `details.reason = 'multi_order_group'` | 3.3 | ~1 giờ | ✅ 09/11 — `PackagingWorkbench` khoá "Đóng nhanh" theo `packScanRequired`, bắt `PACKING_SCAN_REQUIRED` |
| 7 | 🆕 **Bảng điều khiển dùng số thật**: bỏ `data/dashboard-mock.ts` và các số viết cứng trong `DashboardPage.tsx`, đọc `GET /dashboard/summary` (+ 3 API báo cáo có sẵn). FE **tự chọn** thư viện biểu đồ và cách trình bày | 4 | ~1–2 ngày | ✅ 09/11 — `DashboardPage` đọc `GET /dashboard/summary`; đã bỏ `dashboard-mock.ts` |
| 8 | 🆕 **Đơn hỏa tốc AURELLE (shop tự giao 3 giờ)**: nhãn + đếm ngược ở các hàng chờ (lấy, đóng, giao), màn Giao hàng chọn **shipper** thay cho hãng, chỉ shipper được giao mới bấm giao/thất bại, xử lý 6 mã lỗi mới | 5 | ~1 ngày | ✅ 09/11 — shipper, đếm ngược hạn đóng/giao ở màn Lấy hàng, Đóng gói, Giao hàng; 4 mã lỗi shipper · ⛔ 01/12/2026 — bỏ shop tự giao, hỏa tốc đi Ahamove: phần chọn shipper / chỉ shipper bấm giao **phải gỡ** (dòng 27, mục 26) |
| 9 | 🆕 **Màn quản lý quy tắc gộp đơn** (Admin; Store Owner chỉ xem): danh sách quy tắc, ô gõ câu chữ → AI dịch → form ô tích → xem trước số nhóm → Xác nhận lưu; dự phòng quy tắc mẫu khi AI lỗi | 6 | ~1 ngày | ✅ 01/11 — `ConsolidationRulesPanel` trong trang Luật gộp đơn; chưa bấm thử với dữ liệu thật |
| 11 | 🆕 05/11 **Bảng so sánh thùng từng kiện**: dưới khung 3D, mỗi kiện 1 bảng từ `parcels[].boxComparison` (hạng, điểm /10, cước, giá, lấp đầy, tồn, kết luận), tô dòng đang dùng, cảnh báo khi `scoresConsistent = false`, (tuỳ chọn) nút "Đổi sang thùng này" | 8 | ~nửa ngày | ✅ Đã làm 06/11 (nút "Đổi sang thùng này" tuỳ chọn chưa làm) |
| 12 | 🆕 05/11 **AI hướng dẫn minh bạch + học từ kho**: banner `catalogStale` (+ `catalogChanges[]`) như `profileStale`; nút 👍/👎 chấm hướng dẫn (`POST …/guide/rating`); nút "Xem dữ liệu gửi AI" cho Admin (`GET …/guide/trace`) | 9 | ~nửa ngày | ✅ Đã làm 06/11 |
| 10 | 🆕 31/10 (AOFP-224) **Quy chuẩn đóng gói thời trang**: loại SP `bag` + chọn `outerRequirement` ở Product Master, cài đặt túi niêm phong, vẽ túi niêm phong khi `box.kind = 'mailer'`, hiện kiện gộp nhiều đơn (`orderIds`, `platformOrderIds`, `placements[].orderId`) | 7 | ~1 ngày | ✅ 01/11 — đã làm 7.1–7.6: túi niêm phong 3D (`mailer.glb`, 7.4) và tô màu món theo đơn + chú giải (7.5) có trên `main` từ AOFP-225 (đối chiếu 19/11, AOFP-316); còn UI chuyển món giữa kiện cùng `shareGroup` (7.5) |
| 13 | 🆕 **Tiki**: thẻ "Kết nối Tiki" ở màn Kết nối sàn, nút Đồng bộ ngay, nhãn sàn Tiki trên đơn/nhóm, khối "Xác nhận đủ hàng" trên chi tiết đơn, nút **In nhãn Tiki** (đóng gói + giao hàng), màn Giao hàng ẩn chọn hãng cho nhóm Tiki | 10 | ~1 ngày | ✅ 09/11 — `DirectConnectPanel` Tiki, khối xác nhận đủ hàng, nút In nhãn Tiki, Giao hàng ẩn chọn hãng |
| 14 | 🆕 08/11 **Đồng bộ đơn vị đo**: mọi màn hiển thị kích thước bằng **cm**, khối lượng bằng **kg** (dấu phẩy thập phân); sửa nhãn sai "Đường kính trong/ngoài" → "Kích thước lòng/ngoài thùng"; ô nhập cm/kg đổi về mm/g khi gửi BE; 12 chỗ cụ thể ở mục 11 | 11 | ~1 ngày | ✅ 09/11 — `utils/units.ts` (cm/kg, dấu phẩy), ô nhập đổi về mm/g |
| 15 | 🆕 08/11 **Sắp lại trang Vật liệu đóng gói**: mỗi vật liệu chỉ hiện số tồn ở 1 tab (hiện thùng/vật tư bị lặp ở tab "Kho tái sử dụng"), tách "Tồn/Giữ/Còn" thành 3 cột, thêm cột **Ngưỡng** + trạng thái Sắp hết/Hết ở mọi tab, tab riêng cho túi niêm phong, đổi mã loại vật tư sang tên tiếng Việt | 12 | ~1 ngày | ✅ 09/11 — `PackagingMaterialsPage` 5 tab, cột Ngưỡng + trạng thái, tab Túi niêm phong đọc `stockStatus` của BE |
| 16 | 🆕 08/11 **Tối ưu tải trang + chuẩn bị mobile**: tách gói theo trang (`React.lazy`, nhất là trang 3D), dừng polling khi tab ẩn, huỷ request cũ khi đổi bộ lọc; (tuỳ chọn) gửi `client_event_id` khi nhập thêm / kiểm kê / chuyển ô và bắt 409 `WH_CLIENT_EVENT_REUSED` | 13 | ~1 ngày | ✅ 13/11 — `React.lazy`, dừng polling khi tab ẩn, `client_event_id` kho (09/11); huỷ request cũ khi đổi bộ lọc: `apiRequest` nhận `signal` + `useAbortPrevious` ở Nhóm đơn, Trả hàng, Lịch sử, Đơn sàn, 2 ô tìm nhóm (bàn đóng gói, gộp/tách). Chưa bấm thử trên trình duyệt |
| 17 | 🆕 10/11 **Ảnh bằng chứng** (⚠ **chặn**): màn Giao hàng — nút **Giao thành công** của vận đơn **shop tự giao** (không có hãng, gồm hỏa tốc) phải **mở camera chụp ảnh** (máy tính: webcam qua `getUserMedia`; không có camera thì cho chọn ảnh từ máy), gửi `POST /proof-photos` rồi gửi `photo_urls` kèm `POST /shipments/:id/deliver` — thiếu ảnh BE trả 400 `SHP_PROOF_PHOTO_REQUIRED`. Tuỳ chọn: ảnh ở Giao thất bại, Kiểm hàng hoàn, Báo lỗi kiện; hiện ảnh ở lịch sử vận đơn / phiếu trả / sự cố kiện | 14 | ~nửa ngày | ✅ 13/11 — `ProofPhotoPicker` (webcam `CameraCapture` + chọn file, ≤ 3 ảnh, ≤ 10 MB) ở Giao thành công (shop tự giao: khoá nút tới khi có ảnh, bắt `SHP_PROOF_PHOTO_REQUIRED`), Giao thất bại, Kiểm hàng hoàn, Báo lỗi kiện; `uploadProofPhotos` dùng chung. **Còn:** hiện ảnh ở lịch sử vận đơn / phiếu trả / sự cố kiện. Chưa thử với BE thật · ⛔ 01/12/2026 — ảnh không còn bắt buộc (bỏ shop tự giao): gỡ khoá nút Giao thành công, giữ ô ảnh tuỳ chọn (dòng 27, mục 26) |
| 18 | 🆕 10/11 tối **Thông báo `picking_assigned`** (BE mới): Warehouse Staff được giao lấy hàng 1 nhóm → BE gửi thông báo loại mới `picking_assigned`. Thêm vào `NOTIFICATION_TYPES`, nhãn ("Được giao lấy hàng"), điều hướng khi bấm giống `packing_assigned` (Warehouse → `/app/warehouse?groupId=`). Chưa thêm thì chuông vẫn hiện nhưng nhãn loại hiện mã thô | 15 | ~15 phút | ✅ 13/11 — nhãn "Được giao lấy hàng", bấm mở `/app/warehouse?groupId=` |
| 20 | 🆕 09/11 **Văn phong prompt AI hướng dẫn đóng gói**: khung soạn `guide_style_prompt` + nút "Khôi phục mặc định" ở trang Cài đặt đóng gói | 17 | ~2 giờ | ✅ 13/11 — khung soạn (≤ 4000 ký tự, nhãn "Mặc định") + nút "Khôi phục mặc định" (gửi `null`) trong `PackingSettingsForm`; chỉ gửi khi có sửa |
| 21 | 🆕 11/11 **Phiếu NCC có ảnh + AI đối chiếu số lượng** (góp ý hội đồng): nhập kho (Phiếu nhập / lô) và nhập thùng / túi / vật tư chèn / mua vật liệu bắt buộc ảnh phiếu, AI đọc phiếu, bảng Theo phiếu – Đã nhập – Lệch, lý do lệch, nhãn Lệch phiếu, lọc phiếu lệch | 18 | ~1 ngày | 🟡 11/11 — Claude đã làm web (`ReceiptEvidencePanel`); chụp bằng webcam ✅ 13/11 (nút "Chụp bằng camera" dùng chung `CameraCapture`, chụp tới 3 ảnh rồi tải + đọc phiếu); **còn** app mobile |
| 22 | 🆕 11/11 ⚠ **App mobile gọi sai đường sau khi BE thêm tiền tố `/api`** (⚠ **chặn** — mọi màn app báo 404): sửa địa chỉ mặc định trong `mobile/lib/core/config/env.dart` thành `http://10.0.2.2:3000/api`, mọi lệnh `--dart-define=API_BASE_URL=` thêm `/api` | 19 | Nhỏ | ⛔ 16/11 — bỏ: PR #64 (13/11) đưa BE ra `api.optipack.io.vn`, không còn tiền tố `/api`; `env.dart` đã về `http://10.0.2.2:3000` |
| 24 | 🆕 14/11 **Giao thành công phải quét mã nhãn kiện** (shop tự giao): ô quét / nhập mã + "Nhãn hỏng" có lý do, rồi chụp ảnh | 20.9 | ~2 giờ | ☐ Chờ BE (Thi, R9) · ⛔ 01/12/2026 — **không làm**: bỏ shop tự giao nên bỏ quét nhãn khi giao; BE không nhận `scanned_code` / `scan_skipped_reason` nữa (400) |
| 25 | 🆕 13/11 **Độ dày quần áo từ GSM + cảnh báo lấp đầy**: form xác nhận hồ sơ Product Master thêm ô **GSM** (`fabric_gsm`, g/m², chỉ hiện với quần áo); với quần áo cho **bỏ trống độ dày** (`height_cm` không bắt buộc, BE tự tính và trả trong `dimension.heightCm`); hiện `warnings[]` của response PUT (vàng, không chặn). Hàng khác bỏ trống độ dày → 422 `PM_HEIGHT_REQUIRED`. Thẻ kế hoạch đóng gói hiện `orders[].explanation` (hiện chưa màn nào hiện), tô vàng câu chứa "< 80%" | — | ~2 giờ | 🟡 19/11 (AOFP-318): phần form xong — ô GSM chỉ hiện với 6 loại quần áo, độ dày quần áo được bỏ trống, lưu xong form ở lại hiện độ dày hệ thống dùng + `warnings[]` (vàng, không chặn) — `CatalogPanels.tsx` `PackagingProfileForm`. Còn: `orders[].explanation` trên thẻ kế hoạch |
| 26 | 🆕 16/11 **Danh sách xếp theo lớp**: `parcels[].placements[].layer` (BE mới; sát đáy = 1). Cạnh khung 3D hiện danh sách nhóm theo lớp từ đáy lên — mỗi dòng: tên món, vị trí (cm cách thành trái/trước từ `x`,`y`), nhãn "gập đôi" khi `folded`; bấm dòng thì làm sáng món đó trong 3D. Luật xếp chồng (chỉ BE): từ AOFP-345 hàng cứng được nằm trên quần áo. AOFP-345 thêm `foldCount` (2 = gập tư): FE đã hiện nhãn "gập tư" và phát 2 bước gập | — | ~nửa ngày | ✅ Web xong 03/12 (tab "Theo lớp" cạnh khung 3D, màn rộng) |
| 27 | 🆕 01/12 **Bỏ shop tự giao, hỏa tốc giao qua Ahamove** (⚠ **chặn** — màn Giao hàng đang gửi `shipper_id`, BE giờ trả 400): đổi field `requiresSelfDelivery` → `requiresExpressCarrier`; nhóm hỏa tốc: bỏ ô chọn shipper, hãng cố định Ahamove (bỏ trống hãng cũng được); nhóm thường: bắt chọn hãng; bỏ gọi `GET /shipments/shippers`, `shipper_id=me`; bỏ quét nhãn / ảnh bắt buộc; hiện tài xế Ahamove; 3 mã lỗi mới | 26 | ~nửa ngày | ✅ Web xong 02–03/12 (mobile chưa) |

</details>

<details>
<summary>✅ Mục 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 17, 18, 19, 21, 22, 23, 24, 25, 26 (28/10 → 03/12) — đã xong trên web (06/12 thu gọn)</summary>

#### 1. 🆕 28/10/2026 — Điền sẵn địa chỉ gửi hãng, địa chỉ mô phỏng cho đơn bị che

**Vấn đề hiện tại:** `ShippingPage.tsx` luôn hiện 4 ô Tỉnh / Phường / Số nhà / SĐT **rỗng**. BE vốn đã tự lấy địa chỉ từ đơn khi các ô này rỗng (chúng chỉ là ô **sửa đè**), nhưng người dùng không thấy BE sẽ gửi gì nên tưởng phải gõ tay — kể cả đơn AURELLE đã có đủ địa chỉ.

**BE mới:**

- 🆕 `GET /shipping/recipients/:groupId` (Shipping Coordinator, Store Owner, Admin) → `{ recipients: RecipientPreview[] }`, mỗi đơn còn giao được của nhóm 1 dòng:

  ```ts
  interface RecipientPreview {
    orderId: string
    platformOrderId: string
    platform: string              // 'lazada' | 'aurelle' | ...
    name: string                  // tên của sàn (Lazada vẫn bị che, VD "N**n")
    phone: string | null
    street: string | null         // số nhà + đường
    wardName: string | null
    provinceName: string | null
    address: string | null        // chuỗi đầy đủ BE sẽ gửi hãng
    isDemo: boolean               // true = địa chỉ MÔ PHỎNG (đơn bị che, môi trường demo)
    demoSeq: number | null        // số thứ tự địa chỉ mô phỏng (VD 10 → "47/10 ...")
    assumptions: string[]         // câu giải thích những gì hệ thống tự bổ sung
    errorCode: string | null      // VD 'CARRIER_ADDRESS_INCOMPLETE' → phải nhập tay
    errorMessage: string | null
  }
  ```

- Đơn bị che địa chỉ (Lazada) khi BE bật `CARRIER_DEMO_RECIPIENT_ENABLED=true`: dùng **1 địa chỉ mô phỏng** (số nhà tăng dần `47/10`, `47/11`… theo thứ tự đơn + SĐT di động hợp lệ). BE **không ghi gì vào DB** — tính lại từ dữ liệu đơn nên mở lại màn, báo giá, tạo vận đơn, in nhãn đều ra cùng địa chỉ. Đơn cùng nhóm gộp dùng chung 1 địa chỉ. Đơn AURELLE (đủ địa chỉ thật) không bị ảnh hưởng.
- Nhãn vận đơn (PDF) của đơn mô phỏng in địa chỉ + SĐT mô phỏng, cuối địa chỉ có chữ "(địa chỉ mô phỏng)".
- GHN báo `To address conflict` với số nhà mô phỏng → BE tự gửi lại chỉ phường + tỉnh và thêm 1 câu vào `assumptions` của báo giá. Địa chỉ thật hoặc số nhà Coordinator gõ thì vẫn báo lỗi như cũ.

**FE cần làm (`fe/src/pages/ShippingPage.tsx`, `fe/src/api/shipping.api.ts`):**

1. Thêm hàm API:

   ```ts
   getShippingRecipients(groupId: string): Promise<{ recipients: RecipientPreview[] }>
     → GET /shipping/recipients/${encodeURIComponent(groupId)}
   ```

2. Khi chọn 1 nhóm ở trạng thái `packed` và đã chọn hãng (chỗ đang hiện 4 ô địa chỉ, khoảng dòng 1068–1095): gọi `getShippingRecipients(group.id)`, lấy dòng đầu không có `errorCode` → **điền sẵn** `addrProvince = provinceName`, `addrWard = wardName`, `addrStreet = street`, `addrPhone = phone`. Người dùng vẫn sửa được như cũ. Chỉ điền khi 4 ô đang rỗng (không ghi đè chữ người dùng vừa gõ). Đổi sang nhóm khác thì xoá rồi điền lại.
3. Dòng có `isDemo: true` → chip vàng **"Địa chỉ mô phỏng #{demoSeq}"** + tooltip `assumptions[0]`.
4. Dòng có `errorCode` → giữ 4 ô rỗng, hiện `errorMessage` dưới ô (VD "Địa chỉ đơn hàng thiếu phường/xã hoặc tỉnh/thành — nhập tay…").
5. Hiện `assumptions` của kết quả báo giá (`GET /shipping/quote/:groupId` đã trả sẵn) dạng dòng chữ nhỏ dưới bảng báo giá — có câu "đã gửi lại chỉ phường + tỉnh" khi BE tự bỏ số nhà.

**Kiểm thử tay:** đơn AURELLE → 4 ô tự có địa chỉ khách, báo giá chạy không cần gõ. Đơn Lazada (bật demo) → ô có `47/10 Nguyễn Văn Đậu`, chip "Địa chỉ mô phỏng #10"; mở lại màn vẫn là `#10` (không nhảy số); đơn Lazada thứ 2 (nhóm khác) → `#11` và SĐT khác.

#### 2. Khung 3D dựng theo kế hoạch thật (dòng 2)

> ✅ **30/10/2026 — đã làm** theo [KE_HOACH_3D_HUONG_DAN_DONG_GOI.md](KE_HOACH_3D_HUONG_DAN_DONG_GOI.md): type đọc `placements`, `box.innerMm`, `manualLayout`, `itemProfiles`; bảng file model `fe/src/components/packing/product-models.ts`; hàm thuần `fe/src/utils/packing-layout.ts`; cảnh `fe/src/components/packing/scene/` (dùng clip gấp áo / túi zip có sẵn trong file GLB, ẩn tay / túi nilon / băng keo / nhãn, khít khối `dx×dy×dz`, hàng cứng co đều, nắp thùng gập); viewer có tab kiện + từng bước + câu hướng dẫn; `PackagingWorkbench` tự xin hướng dẫn 1 lần khi `guide` null, tải lại mỗi 3 giây khi kế hoạch đang tính. Đã chụp màn bằng kế hoạch mẫu (BOX-L, 5 món). **Còn phải làm:** thử với kế hoạch thật đã `ready` trên trình duyệt; điền nguồn / giấy phép model trong `fe/public/models/CREDITS.md`. Phần mô tả bên dưới giữ làm lịch sử.

**Hiện trạng (đọc code 28/10):** `fe/src/components/packing/Packing3DBoxViewer.tsx` nhận `boxLabel` rồi đoán kích thước thùng theo chuỗi tên ("Hộp A2", "CARTON-M1"…) và vẽ vài món quần áo/phụ kiện cố định. Không file FE nào đọc `placements`; kiểu `PackingPlan` ở `fe/src/types/packing-plan.ts` chưa có trường này.

**BE đã có sẵn** (`GET /order-groups/:groupId/packing-plan`, mỗi `parcels[i]`): `box.innerMm` / `box.outerMm` (`{ lengthMm, widthMm, heightMm }`), `placements[]` = `{ itemKey, sku, step, x, y, z, dx, dy, dz, orientation, folded }` (mm, gốc tọa độ ở góc trong thùng), `fillRatio`, `manualLayout` (true = kiện nhập tay, không có tọa độ → hiện thông báo thay vì vẽ).

**FE cần làm:**
1. Thêm `placements` + `manualLayout` vào kiểu `PackingPlan`/parcel và hàm đọc response.
2. `Packing3DBoxViewer` nhận `parcel` thay cho `boxLabel`: thùng = `box.innerMm`; mỗi món = 1 khối tại `(x + dx/2, z + dz/2, y + dy/2)` cỡ `dx × dz × dy` (đổi mm → đơn vị cảnh bằng 1 hệ số chung cho cả thùng).
3. Các yêu cầu của mục 1g bước 3 (phụ lục): scale đều không kéo giãn mesh, túi zip vẽ trong ô, `folded` chỉ ở 6 loại quần áo, món đỡ = món có `z + dz` bằng `z` của món trên và hình chiếu XY giao nhau.
4. Đánh số theo `step` (thứ tự xếp) để khớp hướng dẫn đóng gói.

**Nghiệm thu:** mở 1 kế hoạch có 2 món → khung 3D hiện đúng 2 khối, đúng vị trí so với bảng số đo; kiện `manualLayout: true` → hiện "Kiện nhập tay, không có hình 3D".

#### 3. 🆕 28/10/2026 — Màn lấy hàng cho đơn gộp (dòng 4, 5)

**Hiện trạng (31/10):** `WarehousePage.tsx` đã có khay A/B/C + màu theo người nhận, bảng "Khay của nhóm", hộp chọn khay khi SKU thuộc ≥ 2 đơn, banner khác tên, và nút lấy chung nhóm liên kết (`listLinkedOrderGroups` + `getWarehousePickingListForGroups`). Đếm khay chỉ ở FE. Luồng đơn gộp đầy đủ + giới hạn BE: `INTEGRATION_GUIDE_FULFILLMENT.md` **Nghiệp vụ 9**.

##### 3.1 Chia khay theo đơn (dòng 4) — chỉ FE

Dữ liệu đã có: mỗi dòng picking list có `order_allocations: [{ order_id, platform_order_id, recipient_name, quantity }]` (tổng = `quantity` của dòng); nhóm có `orders[]` (xếp theo thời gian tạo) và `recipientNamesDiffer`.

1. **Gán khay cố định cho từng đơn của nhóm:** đơn còn hiệu lực xếp theo `orders[]` → khay **A, B, C…**; màu lấy từ `fe/src/lib/recipient-color.ts` (đang dùng ở màn đóng gói qua `parcel-order-display.ts`) để **cùng 1 đơn cùng 1 màu** ở lấy hàng và đóng gói. Nhóm chỉ 1 đơn → không hiện gì thêm (giữ màn như cũ).
2. **Bảng "Khay của nhóm"** đầu màn lấy hàng: mỗi khay 1 dòng — nhãn khay + màu, mã đơn sàn, người nhận, tổng số món phải bỏ vào, số đã bỏ (đếm tạm ở bước 4).
3. **Mỗi dòng SKU:** thay dòng chữ "Chia theo đơn" bằng các chip màu `A ×2`, `B ×1` (tooltip: tên người nhận + mã đơn). Giữ nguyên cách quét theo SKU.
4. **Quét / bấm "+1" một SKU có ≥ 2 đơn:** sau khi `pick-item` thành công, hiện hộp chọn khay (nút màu A/B/C, gợi ý khay còn thiếu nhiều nhất trước). Đếm tạm trong state của màn (khoá theo `groupId + sku + order_id`), **không gửi BE** — BE chưa có API ghi "món vào khay nào". Tải lại màn thì đếm tạm mất; ghi rõ "đếm khay chỉ để chia tay, không lưu".
5. Khay đã đủ món → chip khay đổi dấu ✓. Bấm "Hoàn tất lấy hàng" khi còn khay chưa đủ (theo đếm tạm) → hỏi xác nhận, không chặn (BE đã đối soát theo SKU).
6. Nhóm `recipientNamesDiffer = true` → banner vàng "Nhóm có nhiều người nhận — chia đúng khay, khi đóng gói phải quét từng món".

**Nghiệm thu:** nhóm 2 đơn (A: áo ×2, B: áo ×1 + quần ×1) → bảng khay A=2, B=2; quét áo 3 lần, chọn A, A, B → A ✓, B còn 1; quét quần → không hỏi (chỉ thuộc B) → B ✓; màu khay A ở màn lấy hàng trùng màu kiện của đơn A ở màn đóng gói.

##### 3.2 Lấy chung các nhóm cùng người nhận (dòng 5) — BE đã có

API (quyền **Warehouse Staff**, Admin): `GET /warehouse/:warehouseId/picking-list?group_ids=G1,G2` → mảng dòng như picking list thường, **mỗi dòng có `order_group_id`** (cùng 1 SKU của 2 nhóm là 2 dòng), đã xếp theo thứ tự đi kệ. Danh sách nhóm cùng người nhận: `GET /order-groups/:id/linked` (nhóm có `linkedGroupCount > 0` hoặc `manualLink` khác null).

1. Ở thẻ/nhóm trên màn lấy hàng: `linkedGroupCount > 0` → nút **"Lấy chung N nhóm cùng người nhận"**.
2. Bấm → gọi `/linked`, chỉ giữ nhóm đang chờ lấy / đang lấy (`awaiting_packaging`, `picking`) **cùng kho** (`warehouseId` trùng hoặc null) → gọi picking list gộp với các id đó (cả nhóm hiện tại).
3. Hiện danh sách theo thứ tự đi kệ; mỗi dòng có nhãn nhóm (đuôi mã nhóm + sàn + màu nhóm). Kết hợp được với khay ở 3.1 (khay = đơn, nhãn = `nhóm·khay`).
4. Quét/`pick-item` gửi đúng `POST /order-groups/{line.order_group_id}/fulfillment/pick-item`. 🔄 **11/12 web không còn nút Báo thiếu hàng** (chỉ còn Báo hàng hỏng); API `report-missing` vẫn có (mobile / nhóm đã dừng). Hoàn tất: gọi `POST /order-groups/:id/fulfillment/pick` **từng nhóm** (nhóm nào đủ thì xong nhóm đó; 409 `ORD_GROUP_PICK_INCOMPLETE` của 1 nhóm không chặn nhóm khác).
5. In PDF dùng chung: `GET /documents/picking-list/:warehouseId/:groupId` vẫn theo từng nhóm — in lần lượt hoặc ẩn nút in ở chế độ lấy chung.
6. Lỗi `ORD_GROUP_WRONG_WAREHOUSE` của 1 nhóm → bỏ nhóm đó khỏi lượt lấy chung, báo "Nhóm … đang lấy ở kho khác".

**Nghiệm thu:** 1 nhóm Lazada + 1 nhóm AURELLE liên kết tay → nút lấy chung hiện ở cả 2; danh sách gộp đúng thứ tự kệ; quét món của nhóm AURELLE chỉ trừ nhóm AURELLE; hoàn tất nhóm Lazada khi nhóm AURELLE còn thiếu vẫn thành công.

##### 3.3 Khoá "Đóng nhanh" cho nhóm ≥ 2 đơn (dòng 6) — 🆕 tối 28/10

**BE đổi (AOFP-210):** mỗi đơn có vận đơn riêng, nên món bỏ nhầm sang kiện của đơn kia sẽ lệch sổ khi khách trả hàng. Trước đây chỉ nhóm **khác tên** người nhận mới bị chặn "đóng nhanh"; giờ nhóm còn **≥ 2 đơn hiệu lực** (kể cả cùng tên) cũng bị chặn.

- Response nhóm đơn (`GET /order-groups`, `GET /order-groups/:id`) có thêm `packScanRequired: boolean` = nhóm ≥ 2 đơn hiệu lực **hoặc** `recipientNamesDiffer`. Chưa gồm cài đặt chung `require_scan` của kho (FE vẫn kết hợp như đang làm).
- `POST /order-groups/:groupId/packing-plan/pack` với nhóm ≥ 2 đơn → `409 PACKING_SCAN_REQUIRED`, `details: { reason: 'multi_order_group', orderCount }`. Nhóm khác tên vẫn trả `reason: 'recipient_names_differ'` như cũ.

Việc FE (`PackagingWorkbench.tsx`):

1. `scanLocked = requireScan || Boolean(group?.packScanRequired)` (thay `recipientNamesDiffer` ở dòng ~993); thêm field vào `fe/src/types/order-groups.ts` và map trong `order-groups.api.ts` (`row.packScanRequired === true || row.pack_scan_required === true`).
2. Hai chỗ nút "Đóng nhanh" (dòng ~1571, ~1834): `disabled` theo `packScanRequired`; ghi chú: khác tên → giữ câu cũ; cùng tên → "Nhóm gộp N đơn — mỗi đơn 1 vận đơn, quét từng món vào đúng kiện rồi niêm phong".
3. Nếu vẫn gọi mà nhận `409` → hiện đúng `message` của BE.

**Nghiệm thu:** nhóm 1 đơn → "Đóng nhanh" bấm được; nhóm 2 đơn cùng tên → nút khoá, ghi chú "Nhóm gộp 2 đơn…"; gọi thẳng API → 409 `multi_order_group`.

**Không cần đổi FE cho G2, G3, G4:** trạng thái giao theo từng đơn là việc BE gửi AURELLE; nhãn PDF do BE in; khoá gộp tính lúc đồng bộ.

#### 4. 🆕 28/10/2026 (khuya) — Bảng điều khiển dùng số thật (dòng 7)

**Hiện trạng (`DashboardPage.tsx` trên `main`):** chỉ 4 số là thật (chi phí đóng gói 30 ngày, tiết kiệm bao bì, nhóm đã đóng, % tái sử dụng). Còn lại là số giả: doanh thu hôm nay/tuần (`OWNER_FINANCE_SUMMARY`), doanh thu theo nền tảng có **Shopee, TikTok Shop** (hệ thống không tích hợp 2 sàn này), bảng nhân viên tên giả, 4 cột "Luồng đơn" mã đơn giả, "4m 32s / -12%", "94.7% / SLA 92%" viết cứng trong JSX.

**Việc FE:** xoá `fe/src/data/dashboard-mock.ts` và mọi số viết cứng; khối nào chưa có số thì **ẩn hoặc ghi "Chưa có dữ liệu"**, không hiện số mẫu. Thư viện biểu đồ, bố cục, màu, kiểu thẻ — **FE tự chọn**. Bảng dưới chỉ là gợi ý cách hiển thị thường gặp ở hệ thống vận hành doanh nghiệp.

**API:** `GET /dashboard/summary?from=<ISO>&to=<ISO>&platform=<lazada|aurelle>` (Store Owner, Admin) → `{ summary }`. Mặc định 30 ngày gần nhất; tối đa 366 ngày; sai → 400 `DASH_INVALID_DATE_RANGE` / `DASH_INVALID_PLATFORM`. Gợi ý bộ lọc trên đầu trang: Hôm nay / 7 ngày / 30 ngày / Tuỳ chọn + chọn sàn. "Hôm nay" theo giờ Việt Nam: `from` = 00:00 hôm nay (UTC+7) đổi sang ISO.

| Khối trong response | Field chính | Ý nghĩa | Gợi ý hiển thị (FE tự quyết) |
|---|---|---|---|
| `range` | `from`, `to`, `previousFrom`, `previousTo`, `platform`, `generatedAt` | Kỳ đang xem và kỳ so sánh | Dòng nhỏ "So với 30 ngày trước", giờ cập nhật |
| `actionQueue` | `expressDueSoon`, `expressOverdue`, `awaitingPick`, `picking`, `partialNeedsReview`, `stockShortageGroups`, `plansAwaitingApproval`, `plansAwaitingPacking`, `plansWithHeldParcels`, `readyToShip`, `shipmentsInFlight`, `deliveryFailed`, `returningToWarehouse`, `carrierBookingErrors`, `ordersAwaitingCancelConfirm`, `returnsToReview`, `returnsToReceive`, `returnsToInspect`, `marketplaceWritebackFailed` | Số việc đang chờ **ngay lúc gọi** (không theo `from/to`, có theo `platform`) | Hàng thẻ số đặt **trên cùng**, thay cho 4 cột kanban giả; thẻ đỏ: `expressOverdue`, `deliveryFailed`, `carrierBookingErrors`, `marketplaceWritebackFailed`; vàng: `expressDueSoon`, `partialNeedsReview`, `plansWithHeldParcels`, `stockShortageGroups`; số 0 làm mờ. Bấm thẻ → mở màn danh sách đã lọc tương ứng |
| `sales.current` / `sales.previous` | `ordersReceived`, `ordersCanceled`, `revenuePlacedVnd`, `ordersDelivered`, `revenueDeliveredVnd`, `avgOrderValueVnd`, `cancelRate` | Doanh thu **đặt hàng** (đơn nhận trong kỳ, trừ hủy) và doanh thu **đã giao** (đơn có vận đơn giao xong trong kỳ) | Thẻ số lớn + mũi tên % từ `sales.change` (`null` = kỳ trước bằng 0 → không hiện %). Ghi rõ nhãn "Đặt hàng" và "Đã giao" để không nhầm |
| `sales.byPlatform[]` | `platform`, `ordersReceived`, `ordersCanceled`, `revenuePlacedVnd`, `ordersDelivered`, `revenueDeliveredVnd` | Chỉ các sàn có đơn trong kỳ | Bảng hoặc cột ngang theo sàn |
| `sales.daily[]` | `date` (YYYY-MM-DD giờ VN), `ordersReceived`, `revenuePlacedVnd`, `ordersDelivered`, `revenueDeliveredVnd` | Đủ mọi ngày trong kỳ, ngày không có đơn = 0 | Biểu đồ đường / cột theo ngày (2 đường: đặt hàng, đã giao) |
| `delivery` | `shipmentsCreated`, `shipmentsDelivered`, `firstAttemptSuccessRate`, `avgDeliveryHours`, `returnedToWarehouse` | Vận đơn tạo / giao xong trong kỳ; tỷ lệ giao được ngay lần 1; giờ trung bình từ tạo vận đơn → giao xong | Thẻ số; tỷ lệ dạng % hoặc vòng tròn |
| `costs` | `shippingCostVnd`, `ordersShipped`, `shippingCostPerOrderVnd`, `packagingCostVnd`, `ordersPacked`, `packagingCostPerOrderVnd`, `fulfillmentCostRate` | Phí ship (phí thật từng kiện GHN, không có thì báo giá lúc tạo vận đơn) + bao bì; tỷ lệ (ship + bao bì) / doanh thu đặt hàng | Thẻ số + cột chồng ship / bao bì; giữ thẻ "Tiết kiệm bao bì" từ `/packaging-materials/savings` |
| `returns` | `customerRequests`, `byType[] { type, count }`, `returnRate` | 🔄 10/12: mọi phiếu khách **đã đóng** (`status=closed`; `return_refund` / `refund_only` / `exchange`) — khớp tab Đã đóng, **không** lọc `from/to`. Không đếm chờ duyệt / đang về kho / từ chối / hủy / giao thất bại. Tỷ lệ ≈ phiếu đã đóng (mọi lúc) / đơn đã giao trong kỳ | Thẻ số + chia theo loại; nhãn «Hoàn trả thành công» |
| `express` | `total`, `onTime`, `late`, `pending`, `onTimeRate` | Đơn hỏa tốc có hạn đóng gói trong kỳ: đóng xong trước hạn = đúng hạn; quá hạn chưa đóng / đóng sau hạn = trễ | Thẻ "Hỏa tốc đúng hạn x%" (thay "94.7% / SLA 92%" giả) |
| `warehouse` | `shortageSkus[] { sku, shortage, groups }`, `shortageSkuCount`, `outOfStockSkus[]`, `outOfStockSkuCount`, `materialsBelowReorder[] { code, name, kind, usable, reorderLevel }` | SKU thiếu so với đơn chờ lấy (top 10); SKU có vị trí kệ nhưng tồn = 0 (top 10); thùng/vật tư dùng được ≤ mức đặt lại | Danh sách ngắn có link sang màn kho / vật tư |

**Không có trong `/dashboard/summary` — dùng API có sẵn:**

- Hiệu suất đóng gói + **theo nhân viên đóng gói** (thay bảng nhân viên giả): `GET /packing/reports/summary?from&to` → `avgWaitMinutes`, `avgPackMinutes`, `heldRate`, `approvedIntactRate`, `scanRate`, `byStaff[]`.
- AI đóng gói (nhân viên làm khác gợi ý): `GET /packing/reports/feedback`.
- Tiết kiệm bao bì: `GET /packaging-materials/savings` (đang dùng).
- **Chưa có số thật, BE chưa làm** (ẩn đi, đừng hiện số mẫu): thời gian lấy hàng trung bình ("4m 32s"), hiệu suất nhân viên kho và điều phối. Muốn có thì báo BE.

**Nghiệm thu:** không còn chữ Shopee/TikTok và không còn số viết cứng trên Bảng điều khiển; đổi bộ lọc 7 ngày ↔ 30 ngày thì số đổi theo; lọc `platform=aurelle` chỉ còn đơn AURELLE; tạo 1 đơn AURELLE mới → `ordersReceived` tăng 1, `actionQueue.awaitingPick` tăng khi nhóm vào hàng chờ lấy; Packaging/Warehouse Staff gọi API → 403.

#### 5. 🆕 29/10/2026 — Đơn hỏa tốc AURELLE, shop tự giao (dòng 8)

**Nghiệp vụ:** khách AURELLE chọn "Giao hỏa tốc" (45.000₫, nội thành TP.HCM + Thủ Dầu Một/Thuận An/Dĩ An, đặt 8:00–14:00 T2–T7). Hẹn khách giao trước **giờ đặt + 3 giờ**; kho phải đóng gói xong trước **giờ đặt + 1 giờ**. Shop tự giao (GHN không có dịch vụ 2–3 giờ), người giao là 1 tài khoản **Shipping Coordinator**. Website (AURELLE) đã làm xong phần khách và Admin website; việc dưới đây là FE **OptiPack** (`fe/`). Đơn Lazada đánh dấu hỏa tốc tay không đổi.

**Field mới trên nhóm đơn** (`GET /order-groups`, `/order-groups/:id`): `requiresSelfDelivery` (true = hỏa tốc AURELLE), `deliveryDeadline` (giờ hẹn khách, ISO), `packagingDeadline` (= giờ đặt + 1 giờ), `orderPriority: 'express'`, `isOverdue`.

| # | Màn | Việc FE |
|---|---|---|
| 5.1 | Mọi hàng chờ nhóm đơn (lấy hàng, đóng gói, tạo vận đơn) | BE **đã ghim** nhóm hỏa tốc chưa giao xong lên đầu trang 1 (sắp theo `packagingDeadline`) — FE **không sắp lại** làm mất thứ tự. Nhãn "Hỏa tốc" + đếm ngược: trước khi đóng gói xong đếm tới `packagingDeadline`, sau đó tới `deliveryDeadline`. Gợi ý màu: còn ≤ 15 phút vàng, quá hạn đỏ. Nút "Gộp nhóm" và "Đổi ưu tiên" ẩn/khoá khi `requiresSelfDelivery` |
| 5.2 | Màn Giao hàng — tạo vận đơn 1 nhóm | `requiresSelfDelivery = true` → **ẩn** chọn hãng/dịch vụ/báo giá/lịch lấy hàng, hiện ô chọn **shipper** từ `GET /shipments/shippers` (`[{ id, name, phone, email }]`), gửi `POST /shipments` với `{ order_group_id, shipper_id, ... }` (không gửi `carrier_code`, `service_code`). Danh sách rỗng → báo "Chưa có Shipping Coordinator nào đang làm" |
| 5.3 | Màn Giao hàng — giao chung chuyến | Không cho chọn nhóm `requiresSelfDelivery` vào `POST /shipments/batch` |
| 5.4 | Chi tiết vận đơn | Hiện `shipperName`, `shipperPhone`, `dueAt` (= giờ hẹn khách). Nút "Giao thành công / Giao thất bại / Giao lại": nếu vận đơn có `shipperId` và người đăng nhập **không phải** shipper đó (và không phải Admin) → ẩn/khoá, ghi "Đơn do {shipperName} giao" |
| 5.5 | Thông báo | Loại `sla_warning` / `sla_breach` mới cho hỏa tốc: sắp hết hạn đóng gói (nhân viên lấy + đóng), quá hạn đóng gói (Store Owner + Coordinator), sắp tới giờ hẹn giao (shipper + Coordinator), trễ giao (Store Owner + Admin + shipper). Bấm thông báo → mở nhóm đơn (`relatedEntityType: 'order_group'`) |
| 5.6 | Bảng điều khiển (dòng 7) | Khối `express`: với hỏa tốc AURELLE "đúng hạn" = **giao tới khách** trước giờ hẹn (không còn là đóng gói trước hạn) — đổi nhãn thành "Hỏa tốc đúng hẹn" |

**Mã lỗi mới:** `SHP_SHIPPER_REQUIRED` (400), `SHP_EXPRESS_SELF_DELIVERY_REQUIRED` (409 — gửi hãng hoặc gộp chuyến cho nhóm hỏa tốc), `SHP_SHIPPER_INVALID` (422 — người chọn không phải Coordinator đang làm, chọn lại), `SHP_NOT_ASSIGNED_SHIPPER` (403), `ORD_GROUP_MERGE_EXPRESS` (409), `ORD_GROUP_PRIORITY_LOCKED` (409).

**Nghiệm thu:** đặt 1 đơn hỏa tốc trên website (8:00–14:00, phường nội thành) → nhóm hiện đầu hàng chờ lấy hàng có đếm ngược; đóng xong → màn Giao hàng chỉ có ô chọn shipper; tài khoản Coordinator khác không bấm được "Giao thành công"; giao xong → website hiện tên + SĐT shipper; để quá giờ hẹn → website hiện "Giao chậm hơn dự kiến" / "Trễ".

#### 6. 🆕 31/10/2026 — Màn quản lý quy tắc gộp đơn (dòng 9)

**Nghiệp vụ:** Admin mô tả bằng câu chữ ("Gộp đơn cùng SĐT và cùng phường, khác tên vẫn gộp"), AI dịch thành quy tắc, Admin xem trước rồi xác nhận. Lúc đồng bộ đơn hệ thống áp quy tắc đã lưu, **không gọi AI**. Tối đa 10 quy tắc, kết hợp với khoá gom cơ bản (`consolidation_key_fields`) theo kiểu **hoặc**. API, body, response: [`INTEGRATION_GUIDE_ORDERS.md` mục 7c](INTEGRATION_GUIDE_ORDERS.md), bảng route `API_LIST.md` mục 28. BE đã xong (AOFP-223); FE chưa làm thì hệ thống chạy y như trước.

Đặt màn trong trang **Cấu hình đồng bộ & gom đơn** đang có (cùng chỗ form `/order-sync-settings`), thêm 1 tab/khối "Quy tắc gộp bổ sung".

| # | Phần | Việc FE |
|---|---|---|
| 6.1 | Danh sách | `GET /order-sync-settings/rules`. Mỗi dòng: tên, các trường (nhãn lấy từ `options.fields`), sàn, giới hạn giờ, công tắc bật/tắt (gọi `PUT` đủ body với `enabled` đổi), nút Sửa / Xoá. Giữ `version` để gửi `expected_version`. Store Owner: chỉ xem, ẩn mọi nút ghi. Đủ `limits.maxRules` → khoá nút Thêm |
| 6.2 | Gõ câu chữ | Ô nhập (≤ 500 ký tự) + nút "Dịch thành quy tắc" → `POST /rules/translate`. `rule ≠ null` → điền form, hiện `warnings` (màu vàng). `rule = null` → hiện `unsupported[]`, không mở form. `503 ORD_CONSOLIDATION_RULE_AI_UNAVAILABLE` → báo "AI chưa dùng được", mở form trống và cho chọn 1 trong `details.suggestions[]`. `429` → "Thử lại sau 1 phút" |
| 6.3 | Form (thêm/sửa) | Ô tích từ `options.fields`, mỗi trường chọn cách so khớp từ `options.matches` (ẩn với `phone`); sàn từ `options.platforms` (không tích = mọi sàn); giới hạn giờ (trống = dùng giới hạn chung). Chặn nút lưu khi chưa tích `phone` hoặc `address_line1` (`limits.requiredOneOf`). Hiện `source_text` (câu gốc) dạng chữ xám |
| 6.4 | Xem trước | Trước khi lưu **bắt buộc** gọi `POST /rules/preview` với **cả bộ** quy tắc sẽ có (quy tắc đã lưu đổi sang body snake_case + quy tắc đang soạn). Hiện "Không quy tắc: `baselineGroups` nhóm → áp bộ này: `projectedGroups` nhóm", `groupsMergedByRules`, bảng `skippedMissingData` ("87 đơn bị bỏ qua vì thiếu/bị che dữ liệu"), tối đa 10 ví dụ (mã đơn + `…567`). `truncated` → ghi "tính trên 5.000 đơn mới nhất" |
| 6.5 | Xác nhận | `POST /rules` hoặc `PUT /rules/:id` kèm `expected_version`. `recomputingKeys: true` → toast "Đang tính lại khoá gom cho đơn chưa xử lý (chạy nền)". Ghi chú rõ "Nhóm đã tạo không bị đổi" |
| 6.6 | Lỗi | `400 ORD_CONSOLIDATION_RULE_INVALID` → hiện `details.errors[]` dưới form; `400 ORD_CONSOLIDATION_RULE_LIMIT`; `404 ORD_CONSOLIDATION_RULE_NOT_FOUND` → tải lại; `409 ORD_SYNC_SETTINGS_CONFLICT` → "Người khác vừa lưu", tải lại rồi cho bấm lại |

**Nghiệm thu:** (1) Gõ "Gộp đơn cùng SĐT và cùng phường, khác tên vẫn gộp" → form tích SĐT + Phường; xem trước có số nhóm giảm và ví dụ; lưu → `version` tăng. (2) Đặt 2 đơn AURELLE cùng SĐT, cùng phường, khác tên, khác số nhà → 2 đơn vào chung 1 nhóm. (3) Gõ "gộp đơn cùng tỉnh" → báo không hỗ trợ. (4) Tắt `AI_API_KEY` → nút dịch báo lỗi và hiện quy tắc mẫu. (5) Mở 2 tab cùng lưu → tab sau nhận 409.

#### 7. 🆕 31/10/2026 — Quy chuẩn đóng gói thời trang (dòng 10, AOFP-224)

**Nghiệp vụ:** [`docs/PACKAGING_STANDARD.md`](../docs/PACKAGING_STANDARD.md). Hàng mềm (áo, quần, đầm) không bắt buộc thùng — engine có thể chọn **túi niêm phong** (cước GHN thấp hơn); hàng cứng/dễ vỡ luôn vào thùng; đơn AURELLE cùng người nhận được **đóng chung kiện**. Lazada không đổi.

| # | Màn | Việc FE |
|---|---|---|
| 7.1 | Product Master (`CatalogPanels.tsx`) | Thêm loại `bag` (túi xách) vào ô danh mục. Ô **"Lớp ngoài"** `outerRequirement`: `mailer_ok` (được dùng túi niêm phong) / `box_required` (bắt buộc thùng) / để trống = theo loại; hiện `effectiveOuterRequirement` (giá trị đang áp) |
| 7.2 | Cài đặt đóng gói (`PUT /packing/settings`) | Công tắc `mailer_enabled` (mặc định tắt) + các ô `mailer_margin_width_mm`, `mailer_margin_length_mm`, `mailer_max_thickness_mm`, `split_min_saving_vnd`, `est_fee_first_step_vnd`, `est_fee_per_extra_step_vnd` |
| 7.3 | Danh mục vật tư | Tạo vật tư `kind: 'mailer'` (túi niêm phong): nhập `width_cm`, `length_cm` (kích thước túi phẳng, không có cao), `tare_g` (bắt buộc), `max_load_g`; vật liệu chèn mới `kraft_paper`, `tissue_paper` (seed `scripts/seed-packaging-materials.ts`) |
| 7.4 | ✅ 01/11 — Khung 3D (`Packing3DBoxViewer.tsx`) | `parcels[].box.kind === 'mailer'` → dựng `mailer.glb`: túi nằm cạnh chồng hàng, trượt vào, phồng, dán nắp, dán tem; không vẽ thùng, bỏ chữ "nắp". Túi chỉ dựng theo kích thước sau nhồi + lề cố định, vì API chưa trả khổ túi trải phẳng. Lời hướng dẫn từng món vẫn lấy từ `parcel.guide` |
| 7.5 | ✅ 01/11 phần tô màu theo đơn + chú giải + bước đặt phiếu trong khung 3D; **chưa có** UI chuyển món giữa kiện cùng `shareGroup` — Màn đóng gói — kiện gộp | Kiện có `orderIds.length ≥ 2`: hiện "Kiện chung đơn A + B" (`platformOrderIds`), tô màu món theo `placements[].orderId`. Mã món dạng `AUR-A/TEE#1`. Chuyển món được giữa các kiện cùng `shareGroup`. Tem vận đơn in "A + B"; phiếu đóng gói in cho từng đơn |
| 7.6 | Hàng chờ đóng gói (`PackagingWorkbench.tsx`) — 🆕 31/10 | Packaging Staff mở trang mặc định ở tab **"Đã lấy hàng" (`picked`) + phạm vi "Của tôi"** → luôn rỗng, vì nhóm `picked` chưa có kế hoạch `ready` nên chưa có người đóng. Sửa: mặc định tab `pending_approval` (việc đã giao cho mình), hoặc tab `picked` thì tự chuyển phạm vi "Tất cả". BE nay giao lại kế hoạch mồ côi mỗi phút (`INTEGRATION_GUIDE_PACKING.md` mục 1.1) |

**Nghiệm thu:** bật `mailer_enabled`, seed túi (`npx ts-node scripts/seed-packaging-mailers.ts`) → đơn 1 áo ra 1 túi niêm phong, khung 3D vẽ túi; đặt 2 đơn AURELLE cùng người nhận (cùng nhóm gộp) → 1 kiện chung 2 đơn, 2 phiếu đóng gói, 1 vận đơn GHN, mã vận đơn hiện ở cả 2 đơn trên website.

#### 8. 🆕 05/11/2026 — Bảng so sánh thùng từng kiện (dòng 11)

**Vấn đề:** màn đóng gói chỉ hiện thùng AI chọn, người dùng không biết vì sao không phải thùng khác.

**BE mới (chỉ thêm field, không đổi route):** `GET /order-groups/:groupId/packing-plan` → mỗi `parcels[]` có `boxComparison` (hoặc `null` với kiện nhập tay / kiện tính trước 05/11). Các route chỉnh tay (đổi thùng, đổi thùng khi đang đóng, chuyển món) trả về kế hoạch đã tính lại bảng. Cấu trúc, gợi ý cột và ví dụ JSON ở `INTEGRATION_GUIDE_PACKING.md` mục 2.7.1.

**FE cần làm:** hiện bảng theo đúng thứ tự `rows[]` (đừng sắp lại theo điểm), hiện `summary` và `verdict` nguyên văn, làm mờ dòng `eligible: false`, đặt ⚠ khi `scoresConsistent: false`. Nút "Đổi sang thùng này" (tuỳ chọn) dùng lại route đổi thùng sẵn có.

#### 9. 🆕 05/11/2026 — AI hướng dẫn minh bạch + học từ kho (dòng 12)

**BE mới:** `plan.catalogStale` / `plan.catalogChanges[]` (danh mục đổi sau lúc tính), `guide.rating` + `guide.examplesUsed`, `POST …/parcels/:parcelNo/guide/rating`, `GET …/parcels/:parcelNo/guide/trace`. Chi tiết: `INTEGRATION_GUIDE_PACKING.md` mục 2.6.1, 2.6.2 và `API_LIST.md`.

**FE cần làm:** (1) banner "Danh mục thùng/vật tư đã đổi sau khi tính" liệt kê `catalogChanges` + nút Tính lại; (2) 👍/👎 dưới hướng dẫn, toast "Đã thêm làm ví dụ mẫu cho AI" khi `savedAsExample`; (3) Admin: nút "Xem dữ liệu gửi AI" hiện `systemPrompt`, `userPayload` (format JSON), `rawResponse`.

#### 10. 🆕 31/10/2026 — Tiki: app Inhouse, đơn dropship (dòng 13)

**Nghiệp vụ:** OptiPack nhận đơn Tiki kiểu **dropship** (shop đóng gói, shipper Tiki tới kho lấy hàng, không qua GHN). Đơn về tự động như Lazada. Khi nhóm đơn giữ đủ tồn, BE **tự xác nhận đủ hàng** lên Tiki; sau đó Tiki cấp **nhãn dán ngoài kiện + tem bỏ trong kiện** (HTML). Chi tiết API: `API_LIST.md` mục 29.

| # | Màn | Việc FE |
|---|---|---|
| 10.1 | Kết nối sàn | Thêm thẻ **Tiki** giống Lazada: nút "Kết nối" gọi `GET /marketplace/tiki/connect` rồi `window.location = authUrl` như cũ (BE đã lưu shop, `authUrl` là trang thành công của FE — **không** mở trang Tiki). Danh sách/ngắt kết nối: `GET /marketplace/tiki/shops`, `DELETE /marketplace/tiki/shops/:shopId`. Lỗi 502 `MKT_TOKEN_EXCHANGE_FAILED` → hiện message BE (sai Secret hoặc nhà bán chưa đồng ý kết nối app) |
| 10.2 | Đơn hàng / Nhóm đơn | Nhận `platform: 'tiki'` ở bộ lọc sàn, chip/màu sàn Tiki. Nút "Đồng bộ ngay" cho Tiki: `POST /orders/tiki/sync?shop_id=` (response thêm `events`, `confirmed`) |
| 10.3 | Chi tiết đơn (`GET /orders/:id`) | Khối mới `marketplace` (chỉ đơn Tiki): hiện "Xác nhận đủ hàng với Tiki": `pending` = "Chờ xác nhận — hạn {confirmSlaAt}" (vàng, đỏ khi còn ≤ 60 phút), `confirmed` = "Đã xác nhận", `canceled` = "Đã báo hết hàng", `confirmError` nếu có (VD kho Tiki chưa gán kho nhà bán). Không có nút xác nhận tay — BE tự xác nhận khi đủ tồn |
| 10.4 | Màn đóng gói + màn Giao hàng | Nhóm đơn có đơn Tiki: nút **"In nhãn Tiki"** cho từng đơn → `GET /orders/:id/marketplace-labels` → mở `shippingLabelUrl` (dán ngoài kiện) và `shippingStampUrl` (bỏ trong kiện) ở tab mới để in. 409 `ORD_MARKETPLACE_LABEL_UNAVAILABLE` → "Đơn chưa xác nhận đủ hàng với Tiki" |
| 10.5 | Màn Giao hàng | Nhóm `platform = 'tiki'`: **ẩn** chọn hãng / báo giá / lịch lấy hàng, ghi "Shipper Tiki tới lấy hàng", tạo vận đơn bằng `POST /shipments` **không** gửi `carrier_code`, `service_code`; không cho chọn vào "giao chung chuyến". Bắt 409 `SHP_MARKETPLACE_PICKUP` |
| 10.6 | Thông báo | Loại mới `marketplace_confirm_required` (critical, Store Owner): đơn Tiki sắp hết hạn xác nhận mà còn thiếu hàng → bấm mở chi tiết đơn (`relatedEntityType: 'order'`) |
| 10.7 | Cài đặt đồng bộ | Danh sách sàn tự có dòng **Tiki** (từ `GET /order-sync-settings`) — không cần sửa nếu màn đang render theo danh sách BE trả |

**Nghiệm thu:** kết nối Tiki → shop `365980` "OptiPackAI Test Shop" hiện ở màn Kết nối sàn; đặt 1 đơn trên Tiki → trong ~1 phút đơn xuất hiện (sàn Tiki), nhóm đơn vào hàng chờ lấy; đủ tồn → chi tiết đơn chuyển "Đã xác nhận"; bấm "In nhãn Tiki" mở được 2 trang nhãn; màn Giao hàng không có ô chọn hãng cho nhóm Tiki.

#### 11. 🆕 08/11/2026 — Đồng bộ đơn vị đo toàn hệ thống (dòng 14)

**Yêu cầu của cô:** đồng bộ đơn vị đo trên toàn hệ thống. Mọi màn hình, mọi role phải hiển thị cùng một cách.

##### 11.0 Quy tắc chung — áp cho mọi màn

| Loại số | Hiển thị | Ví dụ |
|---|---|---|
| Kích thước (thùng, túi, sản phẩm, kiện, đệm/lề trong cài đặt) | **cm**, tối đa 1 chữ số lẻ | `35 × 25 × 12,5 cm`, `0,5 cm` |
| Khối lượng (bì thùng, tải tối đa, vật tư, sản phẩm, cân kiện, cân tính cước) | **kg**, tối đa 2 chữ số lẻ. Số > 0 mà làm tròn ra 0 thì để 3 chữ số lẻ | `0,15 kg`, `3,2 kg`, `0,003 kg` |

- **Định dạng số:** dùng `toLocaleString('vi-VN', { maximumFractionDigits: 1 | 2 })`. **Không dùng `toFixed`**, vì `toFixed` ra dấu chấm (`0.45`).
- **Nhãn:** ghi đơn vị trong ngoặc, ví dụ "Dài (cm)", "Khối lượng (kg)". Bỏ hết chữ "mm", "g", "Gram" trên giao diện.
- **BE KHÔNG đổi field.** Tên field cho biết đơn vị gốc:

  | Hậu tố field | Đơn vị gốc | Lúc hiển thị |
  |---|---|---|
  | `…Mm` / `…_mm` | mm | chia 10 |
  | `…G` / `…_g` | g | chia 1000 |
  | `…Cm` / `…Kg` | cm / kg | giữ nguyên |
- **Ô nhập:** người dùng gõ cm hoặc kg (cho phép số lẻ). Trước khi gửi BE phải đổi về mm hoặc g và **làm tròn số nguyên**, vì BE từ chối số lẻ ở field mm/g:
  - `Math.round(cm * 10)` cho field mm.
  - `Math.round(kg * 1000)` cho field g.
- **Đề xuất:** tạo `fe/src/utils/units.ts` gồm `formatCm`, `formatMmAsCm`, `formatDimsMmAsCm(l, w, h)`, `formatKg`, `formatGAsKg`, `cmToMm`, `kgToG`. Viết giống `be/src/common/utils/measure-format.util.ts` để chữ trên màn hình khớp chữ BE sinh ra.

**BE đã đổi sẵn sang cm/kg — FE hiện nguyên văn, không sửa:**
- `summary`, `verdict`, `ineligibleReason` của bảng so sánh thùng.
- Lỗi xếp thùng và lập kế hoạch tay (`PACKING_MANUAL_INVALID`…).
- Lỗi túi zip không vừa (`PM_ZIP_BAG_TOO_SMALL`).
- `catalogChanges[]`.
- Thông báo lệch cân.
- Lịch sử thao tác.
- Phiếu PDF.

##### 11.1 Danh sách chỗ phải sửa (số dòng theo `main` ngày 06/11)

| # | File | Đang ghi | Sửa thành |
|---|---|---|---|
| 11.1 | `pages/PackagingMaterialsPage.tsx` — tab Thùng, bảng (dòng ~1020, ~1033) | Cột "Đường kính trong (mm)", ô `lengthMm×widthMm×heightMm` | Cột **"Lòng thùng (cm)"**, ô `formatDimsMmAsCm(...)`. "Đường kính" là **sai thuật ngữ** (thùng không có đường kính) |
| 11.2 | Cùng file — `BoxForm` / `BoxEditForm` (`mmFields`, dòng ~1588, ~1667–1673) | "Đường kính trong (mm) L/W/H", "Đường kính ngoài (mm)", "Bì (g)", "Tải tối đa (g)" | "Kích thước lòng thùng (cm)" và "Kích thước ngoài thùng (cm)" — Dài / Rộng / Cao; "Khối lượng thùng rỗng (kg)"; "Tải tối đa (kg)". Gửi `cmToMm` / `kgToG`. Form sửa: hiện giá trị đã đổi về cm/kg |
| 11.3 | Cùng file — tab Túi zip: bảng (~1161, ~1177), `BagForm` / `BagEditForm` (~1807, ~1876) | "Khổ trải (mm)", `widthMm×lengthMm`; "Rộng mm", "Dài mm" | "Khổ trải (cm)" ghi dạng `35 × 45 cm`; "Rộng (cm)", "Dài (cm)". Gửi `cmToMm` |
| 11.4 | Cùng file — `CreateMaterialDialog` (~676–767) | "Dài cm", "Rộng cm (trải phẳng)", "Khối lượng túi (g)", "Tải tối đa (g, có thể trống)". Ghi chú "…tab Thùng (mm). Form này … theo cm". Câu lỗi có "(g)" | Nhãn "Dài (cm)"…; "Khối lượng túi (kg)", "Tải tối đa (kg, có thể để trống)". Gửi `kgToG`. Bỏ phần đơn vị trong ghi chú (giờ mọi nơi đều là cm). Sửa câu lỗi theo kg |
| 11.5 | Cùng file — `CushionForm` / `CushionEditForm` (~1962, ~2038) | "Gram / đơn vị" | "Khối lượng / đơn vị (kg)". Hiện `weightGPerUnit / 1000`, gửi `kgToG` |
| 11.6 | `components/packing/PackingSettingsReports.tsx` (~108, ~188–190) | "Đệm dễ vỡ (mm)", "Lề rộng túi (mm)", "Lề dài túi, gồm nắp dán (mm)", "Chồng hàng dày tối đa (mm)" | Đổi cả 4 sang **(cm)**, cho nhập 1 chữ số lẻ, gửi `cmToMm`. Giới hạn ô đổi tương ứng: 0–5 cm, 0–10 cm, 0–15 cm, 0,5–30 cm |
| 11.7 | `components/packing/BoxComparisonTable.tsx` (~112) | `` `${billableWeightG} g` `` | `formatGAsKg(billableWeightG)` |
| 11.8 | `components/packing/PackagingWorkbench.tsx` (~322, ~2094–2096, ~2132) | `(estimatedWeightG / 1000).toFixed(2) kg`; cỡ thùng ghép `String(lengthCm)` | `formatGAsKg(...)`; cỡ thùng dùng `formatDimsCm` để có dấu phẩy khi số lẻ |
| 11.9 | `pages/ShippingPage.tsx` (~1519, ~1622) | `toFixed(2)} kg` | `formatKg(...)` |
| 11.10 | `pages/WarehousePage.tsx` (~2029–2031) | `{length_cm}×{width_cm}×{height_cm} cm`, `{weight_kg} kg` (in thô, dấu chấm) | `formatDimsCm(...)`, `formatKg(...)` |
| 11.11 | `pages/admin-warehouse/CatalogPanels.tsx` (~1002–1035) | `String(row.weightKg)`; kích thước sàn ghép chuỗi thô | `formatKg`, `formatDimsCm` (nhãn đã đúng cm/kg) |
| 11.12 | `pages/PackagingRulesPage.tsx` (~195–198), `components/packing/Packing3DBoxViewer.tsx` (~261, ~409) | Đã ghi cm/kg nhưng mỗi file tự viết hàm `cm()` riêng | Chuyển sang dùng hàm chung trong `utils/units.ts` cho đồng nhất |

**Size áo:** BE đã tự chuẩn hoá size biến thể AURELLE khi lưu (`m`, `Size M` → `M`), giống Master SKU. FE không cần làm gì, cứ hiển thị size như BE trả về.

**Nghiệm thu:**
- Đăng nhập lần lượt 5 role, mở các màn: Vật liệu đóng gói, Cài đặt đóng gói, Đóng gói (bảng so sánh thùng, cỡ thùng, cân), Giao hàng, Kho (phiếu nhập), Master SKU / Product Master, Quy tắc đóng gói.
- Không còn chữ "mm", "g", "Gram", "Đường kính". Mọi số lẻ dùng dấu phẩy.
- Tạo thùng lòng 35 × 25 × 12,5 cm, bì 0,15 kg → `GET /packaging/boxes` trả `inner = 350 × 250 × 125` (mm), `tareG = 150`. Mở form sửa thấy lại đúng 35 / 25 / 12,5 và 0,15.

#### 12. 🆕 08/11/2026 — Sắp lại trang Vật liệu đóng gói: bỏ cột trùng, hiện ngưỡng (dòng 15)

**Yêu cầu của cô:** chỉnh lại tab quản lý vật liệu đóng gói cho hợp lý, bỏ các cột trùng lặp và khó hiểu, thêm ngưỡng cho từng vật liệu, có cảnh báo gửi Admin / Warehouse Staff khi vật liệu sắp chạm ngưỡng.

**BE đã có sẵn, FE không phải chờ:**
- Mỗi thùng, túi zip, túi niêm phong và vật tư đều có ngưỡng riêng. API danh sách trả `reorderLevel`. 🔄 08/11 (Việt báo thiếu): `GET /packaging-materials` (nguồn của tab Túi niêm phong và Kho tái sử dụng) nay cũng trả `reorderLevel` + `stockStatus`.
- Thùng và vật tư có thêm `stockStatus` (`in_stock` / `low_stock` / `out_of_stock`). Túi zip **không có** `stockStatus`, FE tự tính:
  - `quantityOnHand = 0` → hết hàng.
  - `quantityOnHand ≤ reorderLevel` → sắp hết.
- Sửa ngưỡng: gửi `PATCH /packaging/{boxes|bags|materials}/:id` với `reorder_level`. Các form sửa hiện tại đã có ô này. **Túi niêm phong:** gửi `PATCH /packaging-materials/:code` với `{ "reorder_level": 50 }`.
- Cảnh báo `low_box_stock` / `low_material_stock` do BE tự gửi vào chuông thông báo. FE chỉ cần hiển thị như các thông báo khác; khi bấm vào thì mở trang này, đúng tab của mã đó (`relatedEntityType` = `packaging_box` / `packaging_material`, `relatedEntityId` = mã).

##### Vấn đề trên màn hiện tại (`pages/PackagingMaterialsPage.tsx`, `main` 06/11)

1. **Cùng một vật liệu hiện ở 2 tab với 2 kiểu số tồn.** BE lưu thùng, vật tư chèn và túi niêm phong chung một bảng (`packaging_materials`). Tab mặc định "Kho tái sử dụng" (`ReuseStockPanel`) liệt kê **cả bảng đó** với các cột Mới / Tái sử dụng / Nội bộ. Tab "Thùng" và tab "Vật liệu chống sốc" lại liệt kê lần nữa các thùng và vật tư đó với cách ghi tồn khác. Người xem không biết tin số nào. Riêng túi niêm phong hiện **chỉ** có ở tab Kho tái sử dụng.
2. **Thêm thùng ở 2 nơi, 2 đơn vị.** Form "Thêm vật liệu" ở tab Kho tái sử dụng nhập thùng theo cm. Tab Thùng nhập theo mm. Ghi chú trên form còn phải giải thích sự khác nhau này.
3. **Gộp 3 số vào 1 ô:** "Tồn/Giữ/Còn" (tab Thùng) và "Mới/Tái sử dụng" (tab Vật liệu chống sốc). Khó đọc và không sắp xếp được.
4. **Thiếu cột Ngưỡng** ở tab Thùng, Vật liệu chống sốc và Kho tái sử dụng. Chỉ tab Túi zip có.
5. **Thuật ngữ khó hiểu:**
   - Tab Vật liệu chống sốc hiện mã thô `item.type` (VD `corner_foam`) thay vì tên tiếng Việt.
   - Nút "Sổ" → nên là "Lịch sử nhập/xuất".
   - Nút "Nội bộ" → nên là "Xuất dùng nội bộ".
   - Cột "Đường kính trong (mm)" → xem mục 11.1.

##### Bố cục đề xuất

| Tab | Cột | Ghi chú |
|---|---|---|
| **Thùng** | Mã + tên · Lòng thùng (cm) · Tồn · Đang giữ cho đơn · Còn dùng được · **Ngưỡng** · Trạng thái | Tách "Tồn/Giữ/Còn" thành 3 cột. Trạng thái là badge Còn / Sắp hết / Hết theo `stockStatus` |
| **Túi zip** | Mã + tên · Khổ trải (cm) · Tồn · **Ngưỡng** · Trạng thái | Thêm cột Trạng thái (FE tự tính như trên) |
| **Vật liệu chống sốc** | Mã + tên · Loại (tên tiếng Việt) · Tồn · **Ngưỡng** · Trạng thái | Bỏ cột "Mới/Tái sử dụng" vì vật tư chèn ít khi dùng lại; nếu cần thì để trong form sửa. Đổi `item.type` sang tên tiếng Việt (bảng `CUSHION_TYPES`) |
| **Túi niêm phong** (tab mới) | Mã + tên · Khổ trải (cm) · Tồn · **Ngưỡng** · Trạng thái | Lọc `kind = mailer` từ API đang dùng cho tab Kho tái sử dụng; thêm/sửa túi niêm phong làm ở đây |
| **Kho tái sử dụng** | Mã + tên · Loại · Tái sử dụng được · Chỉ dùng nội bộ · Đơn giá | Chỉ giữ phần **hàng hoàn được kiểm và dùng lại** (thùng, vật tư có `reusable`). Bỏ cột "Mới" vì số tồn mới đã có ở các tab trên. **Bỏ nút thêm vật liệu ở đây** — thêm ở đúng tab của loại đó |

- Đặt tab **Thùng** làm tab mặc định thay cho "Kho tái sử dụng".
- Dòng nào có `stockStatus = low_stock` thì tô nền vàng nhạt, `out_of_stock` thì nền đỏ nhạt. Đầu trang hiện ô tóm tắt "N vật liệu sắp hết / hết", bấm vào thì lọc ra các dòng đó.
- Đơn vị theo mục 11 (cm, kg).

**Nghiệm thu:**
- Mỗi vật liệu chỉ có số tồn mới ở đúng một tab.
- Tab nào cũng có cột Ngưỡng sửa được.
- Đặt ngưỡng của một thùng cao hơn số tồn hiện có → dòng đó chuyển sang "Sắp hết".
- Đóng gói làm tồn tụt xuống bằng hoặc dưới ngưỡng → chuông thông báo nhận cảnh báo; bấm vào thì mở đúng tab, đúng mã. (Người nhận Warehouse Staff: BE đang bổ sung, xem `CLAUDE.md` nhật ký 08/11.)

#### 13. 🆕 08/11/2026 — Tối ưu tải trang, polling và chống ghi trùng thao tác kho (dòng 16)

**Bối cảnh:** chuẩn bị app mobile, rà lại cả web. BE đã làm phần của BE (AOFP-238, AOFP-239). Phần dưới là việc của FE. Rà trên `main` 08/11.

##### 13.1 Tách gói theo trang (ưu tiên cao)

- Hiện **không có chỗ nào dùng `React.lazy`**. `three` + `@react-three/fiber` (dùng ở `Packing3DBoxViewer.tsx`, `PackingScene.tsx`, `StepCamera.tsx`, `Hero3DCanvas.tsx`) nằm chung gói với mọi trang, nên màn đăng nhập, danh sách đơn cũng phải tải thư viện 3D.
- Làm: `const PackingPage = lazy(() => import('./pages/...'))` cho các trang có 3D và các trang lớn (kho, đóng gói, vận chuyển), bọc `<Suspense fallback={…}>` ở router. Riêng `Hero3DCanvas` ở trang giới thiệu cũng lazy.
- Nghiệm thu: `npx vite build` → gói chính nhỏ đi rõ rệt, `three` nằm ở chunk riêng; mở màn đăng nhập không tải chunk 3D (xem tab Network).

##### 13.2 Dừng polling khi tab ẩn (ưu tiên trung bình)

- 7 file dùng `setInterval` (`useNotifications.ts`, `MfaDisabledNotice.tsx`, `ShippingPage.tsx`, `PackagingWorkbench.tsx`, `useLazadaConnection.ts`, `DirectConnectPanel.tsx`, `ForgotPasswordPage.tsx`), không file nào nghe `visibilitychange`.
- Làm: khi `document.hidden` thì dừng interval; khi tab hiện lại thì gọi 1 lần ngay rồi chạy lại interval. Gợi ý viết 1 hook dùng chung `usePolling(fn, ms)`.
- Lợi ích: giảm request khi nhân viên mở nhiều tab, đỡ chạm giới hạn 600 lần/phút theo IP (cả kho chung 1 IP).

##### 13.3 Huỷ request cũ khi đổi bộ lọc (ưu tiên thấp)

- Chỉ 1 file dùng `AbortController`. Đổi bộ lọc nhanh (tab trạng thái nhóm đơn, ô tìm) có thể để kết quả cũ về sau ghi đè kết quả mới.
- Làm: mỗi lần gọi danh sách tạo `AbortController` mới, huỷ cái trước.

##### 13.4 (Tuỳ chọn) Gửi `client_event_id` cho thao tác kho

- BE (AOFP-239) nhận thêm `client_event_id` (chuỗi ≤ 100 ký tự, gợi ý `crypto.randomUUID()`) ở body của 3 route:
  - `POST /warehouse/warehouses/:warehouseId/sku-bin-assignments/:assignmentId/restock`
  - `POST …/adjust`
  - `POST …/transfer`
- Gửi lại cùng mã → BE trả **đúng kết quả lần trước** (200, cùng shape), không cộng / trừ tồn lần 2, không ghi thêm sổ kho.
- Cùng mã nhưng khác thao tác hoặc khác dòng tồn → **409 `WH_CLIENT_EVENT_REUSED`**; hiện `message`, tạo mã mới rồi cho bấm lại.
- Web: sinh mã 1 lần khi mở form, giữ nguyên khi bấm lại sau lỗi mạng / timeout, tạo mã mới khi mở form lần sau. Không gửi thì BE chạy như cũ.
- App mobile: **bắt buộc** gửi (hàng đợi ngoại tuyến).

##### 13.5 Ghi nhận, chưa cần làm

- Token lưu ở `localStorage` (`auth-storage.ts`): chấp nhận cho đồ án vì BE đã bật `helmet`; nếu sau này thêm nội dung HTML do người dùng nhập thì cần xem lại.
- Chưa có lớp cache dữ liệu (React Query / SWR). Nếu làm thì giải luôn 13.2, 13.3; việc lớn, để sau.

**Nghiệm thu chung:** build chạy, đăng nhập không tải chunk 3D; để tab ẩn 2 phút không có request polling nào trong Network; nhập thêm hàng, tắt mạng giữa chừng rồi bấm lại không bị cộng 2 lần (khi làm 13.4).

#### 14. 🆕 10/11/2026 — Ảnh bằng chứng (dòng 17)

**Vì sao chặn:** từ 10/11 BE bắt vận đơn shop tự giao (vận đơn **không có `carrierCode`**, gồm giao hỏa tốc có shipper) phải có ≥ 1 ảnh khi bấm Giao thành công. FE web hiện gửi `POST /shipments/:id/deliver` không kèm ảnh → nhận 400 `SHP_PROOF_PHOTO_REQUIRED`. Vận đơn hãng mẫu cập nhật tay và route cũ `fulfillment/deliver` không bị ảnh hưởng.

**14.1 Gửi ảnh (bắt buộc làm):**
1. Nút Giao thành công (vận đơn không có `carrierCode`): mở **hộp thoại chụp ảnh bằng camera** (máy tính dùng webcam, điện thoại dùng camera sau), tối đa 3 ảnh. Thẻ `<input type="file" capture>` **không** mở được webcam trên máy tính (trình duyệt máy tính bỏ qua `capture`, chỉ mở hộp chọn file) → phải dùng API camera của trình duyệt:
   - Mở camera: `navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1600 } } })` → gắn stream vào thẻ `<video autoplay playsInline>` để người dùng nhìn thấy hình.
   - Bấm **Chụp**: vẽ khung hình hiện tại lên `<canvas>` (`ctx.drawImage(video, 0, 0)`), rồi `canvas.toBlob(cb, 'image/jpeg', 0.8)` → được 1 file JPG (thường 200–500 KB, dưới hạn 10 MB). Hiện ảnh nhỏ xem trước, cho **Chụp lại** / bỏ từng ảnh.
   - Đóng hộp thoại hoặc gửi xong: tắt camera (`stream.getTracks().forEach(t => t.stop())`), nếu không đèn webcam vẫn sáng.
   - Trình duyệt chỉ cho mở camera trên `https://` hoặc `http://localhost` (chạy dev trên máy là được; mở bằng IP LAN `http://192.168...` thì **không** mở được camera). Lần đầu trình duyệt hỏi quyền camera.
   - **Dự phòng:** máy không có camera, người dùng chặn quyền, hoặc lỗi `NotAllowedError` / `NotFoundError` → hiện thông báo và nút "Chọn ảnh từ máy" (`<input type="file" accept="image/*" multiple>`, VD ảnh shipper gửi qua Zalo).
   - Nút "Xác nhận giao thành công" **mờ** cho tới khi có ≥ 1 ảnh (BE cũng chặn, xem bước 4).
2. `POST /proof-photos` dạng `FormData` (mỗi ảnh `formData.append('files', blob, 'proof-1.jpg')` — ảnh chụp từ canvas là Blob nên phải truyền thêm tên file; **không** tự đặt header `Content-Type`, để trình duyệt tự thêm boundary) → `{ photos: [{ url }] }`.
3. Gửi `POST /shipments/:id/deliver` body `{ expected_version, note?, photo_urls: photos.map(p => p.url) }`.
4. Thiếu ảnh → BE trả 400 `SHP_PROOF_PHOTO_REQUIRED`. Lỗi ảnh: `PROOF_PHOTO_TOO_LARGE` / `PROOF_PHOTO_INVALID_TYPE` / `PROOF_PHOTO_TOO_MANY` → báo người dùng chọn lại; `PROOF_PHOTO_UPLOAD_FAILED` (502) → cho thử lại; `PROOF_PHOTO_NOT_CONFIGURED` (503) → báo Admin cấu hình Cloudinary.

**14.2 Tuỳ chọn (không chặn):** dùng lại hộp thoại chụp ảnh ở 14.1, cùng cách gửi `photo_urls` ở Giao thất bại (`/fail`), Kiểm hàng hoàn (`POST /returns/:id/inspect`), Báo lỗi kiện (`.../packing-plan/report-issue`).

**14.3 Hiện ảnh:** `GET /shipments/:id/events` mỗi sự kiện có `photoUrls` (ảnh nhỏ bấm phóng to); phiếu trả `inspectionPhotoUrls`; kế hoạch đóng gói `issues[].photoUrls`. URL là ảnh JPG công khai trên Cloudinary, dùng thẳng trong `<img>`.

Chi tiết + mã lỗi: `API_LIST.md` mục 30.

#### 15. 🆕 10/11/2026 tối — Thông báo `picking_assigned` (dòng 18)

BE vừa thêm push cho app mobile (`API_LIST.md` mục 31). Phía web chỉ cần đúng 1 việc:

1. `fe/src/types/notifications.ts`: thêm `'picking_assigned'` vào `NOTIFICATION_TYPES` và nhãn `picking_assigned: { vi: 'Được giao lấy hàng', en: 'Picking assigned' }`.
2. `fe/src/lib/notification-nav.ts`: thêm `type === 'picking_assigned'` vào nhóm điều hướng cùng `packing_assigned` (Warehouse Staff → `/app/warehouse?groupId=<related_entity_id>`).

Thông báo gửi đích danh người được giao (`related_entity_type: order_group`); nhóm Hỏa Tốc có `severity: warning` và câu có hạn đóng gói.

**Thử push trên điện thoại** (người test FE / mobile): làm theo `MOBILE_UPDATE_CHECKLIST.md` mục **9c** — gồm cách test khi file khoá Firebase chỉ nằm ở máy Thuận.

**Không cần FE làm:** `POST/DELETE /notifications/devices` (chỉ app mobile dùng), `GET /shipments?shipper_id=` (bộ lọc mới cho app; web tuỳ chọn dùng nếu muốn có tab "Vận đơn của tôi"), sửa Swagger `JWT-auth` (chỉ ảnh hưởng trang `/api/docs`).

#### 17. 🆕 09/11/2026 — Cấu hình văn phong prompt AI hướng dẫn đóng gói (dòng 20)

**BE xong.** System prompt gửi AI = **phần lõi cố định** (số bước, mỗi câu có SKU, không đổi vị trí, khuôn JSON) + **phần văn phong** Store Owner/Admin sửa được. Lưu chung bản cài đặt đóng gói (có version, lịch sử).

| # | Màn | Việc FE |
|---|---|---|
| 17.1 | Cài đặt đóng gói | Thêm khung soạn nhiều dòng **"Văn phong hướng dẫn AI"**, hiện `settings.guideStylePrompt` (đã có sẵn văn bản mặc định). Lưu bằng `PUT /packing/settings { guide_style_prompt, expected_version }`. Tối đa 4000 ký tự; gửi chuỗi trống → 400 |
| 17.2 | Cài đặt đóng gói | Nút **"Khôi phục mặc định"** gửi `guide_style_prompt: null`. Khi `guideStylePromptIsDefault: true` thì hiện nhãn "Mặc định" và khoá nút |
| 17.3 | Cài đặt đóng gói | Ghi chú dưới khung: "Không sửa được phần quy tắc bắt buộc và định dạng trả về. Hướng dẫn đã tạo không tự viết lại, bấm **Viết lại** ở kiện để áp dụng." |

**Nghiệm thu:** sửa văn phong → viết lại hướng dẫn 1 kiện → `GET …/guide/trace` thấy đoạn mới trong `systemPrompt` → khôi phục mặc định → nhãn "Mặc định" hiện lại.

#### 18. 🆕 11/11/2026 — Phiếu nhà cung cấp có ảnh + AI đối chiếu số lượng (dòng 21)

**Vì sao:** hội đồng hỏi "phiếu ghi 50 mà nhân viên nhập 48 thì hệ thống có biết không?". BE + web đã làm (AOFP-277, AOFP-278). API: `API_LIST.md` mục 33.

**Đã có trên web:**
| # | Màn | Đã làm |
|---|---|---|
| 18.1 | Tồn kho → chọn ô → tab **Phiếu nhập / lô** | Khối "Ảnh phiếu nhà cung cấp (bắt buộc)": chọn/chụp 1–3 ảnh → tải `POST /proof-photos?purpose=receipt` → tự gọi `POST /receipt-ocr` → tự chọn dòng phiếu có mã trùng SKU sàn / SKU nội bộ (hoặc phiếu chỉ 1 dòng), điền sẵn số lượng + nhà cung cấp. Bảng **Theo phiếu – Đã nhập – Lệch**; lệch thì bắt **lý do**. AI lỗi → báo vàng "Vẫn lưu được — phiếu sẽ ghi Chưa đối chiếu" + nút Đọc lại. Nút lưu mờ khi chưa có ảnh / thiếu lý do |
| 18.2 | Tồn kho → tab **Phiếu nhập** | Cột "Đối chiếu phiếu" (Khớp phiếu / Lệch phiếu / Chưa đối chiếu), ô tích **Chỉ phiếu lệch** (`?ocr_status=mismatch`); chi tiết phiếu: ảnh phiếu (bấm mở to), bảng Hàng – Theo phiếu – Đã nhập + lý do |
| 18.3 | Vật liệu đóng gói → Nhập thùng / túi / vật liệu chống sốc / Nhập mới (túi niêm phong) | Cùng khối ảnh phiếu + đối chiếu (gửi `document_photo_urls`, `ocr_scan_id`, `ocr_line_index`, `mismatch_reason`) |
| 18.4 | Vật liệu đóng gói → Lịch sử nhập/xuất | Cột **Phiếu NCC**: nhãn đối chiếu, số trên phiếu, lý do lệch, link ảnh |
| 18.5 | Chuông thông báo | Loại `stock_receipt_mismatch` ("Nhập hàng lệch phiếu NCC") → mở `/app/inventory?view=receipts` hoặc trang vật liệu |

**Còn lại (chưa làm):**
1. ✅ 13/11 (dòng 21) Chụp bằng **webcam** trên máy tính: hiện dùng `<input type="file" accept="image/*">` (điện thoại mở được camera, máy tính chỉ chọn file). Làm chung hộp thoại chụp ảnh của mục 14.1 rồi thay nút "Chụp / chọn ảnh".
2. **App mobile:** chưa có màn nhập kho có ảnh phiếu.
3. Chi tiết phiếu chưa hiện tên người nhập (BE trả `createdBy` là id).

> ⚠ 14/11: phần **điền sẵn số lượng** ở 18.1 phải bỏ (nhập mù), xem mục 20.

**Nghiệm thu (theo handoff):** nhập không ảnh → nút mờ / BE 400 `WH_RECEIPT_PHOTO_REQUIRED`; chụp phiếu "50" → tự điền 50; sửa 48 → bắt lý do → lưu → nhãn Lệch phiếu, Store Owner nhận thông báo; mở lại chi tiết thấy ảnh, 50, 48, lý do; tắt key AI → vẫn lưu, "Chưa đối chiếu"; nhập BOX-M × 100 có ảnh → tương tự.

**Cấu hình cần trước khi thử:** `CLOUDINARY_*` trong `be/.env` (thiếu thì tải ảnh lỗi 503 → **không nhập kho được**), `AI_API_KEY`, `AI_VISION_MODEL`.

#### 19. 🆕 11/11/2026 — App mobile phải gọi qua tiền tố `/api` (dòng 22) ⛔ đã bỏ

> ⛔ 16/11: không còn áp dụng. BE đã bỏ `app.setGlobalPrefix('api')` (PR #64, chạy ở gốc `api.optipack.io.vn`) → app gọi `http://10.0.2.2:3000` không có `/api`. Giữ mục này chỉ để tra lịch sử.

**Vấn đề:** `main` đã bật `app.setGlobalPrefix('api')` trong `be/src/main.ts` → mọi route BE giờ là `/api/...` (VD `/api/auth/login`, `/api/health`). App mobile vẫn gọi `http://10.0.2.2:3000` + `/auth/login` → **404 ở mọi màn** (đăng nhập, push, lấy hàng…). Web đã được sửa trong `main`; app chưa.

**Cần làm (nhóm mobile, 1 dòng):**
1. `mobile/lib/core/config/env.dart`: `defaultValue: 'http://10.0.2.2:3000'` → `defaultValue: 'http://10.0.2.2:3000/api'` (sửa luôn câu chú thích đầu file: VD `--dart-define=API_BASE_URL=http://192.168.1.10:3000/api`).
2. **Không** sửa các đường trong code (`'/auth/login'`, `'/auth/logout'`, `'/notifications/devices'`…): dio tự ghép `baseUrl` + đường → `http://10.0.2.2:3000/api/auth/login`.
3. Chạy trên điện thoại thật: `flutter run --dart-define=API_BASE_URL=http://<IP máy BE>:3000/api` (có `/api` ở cuối, không có dấu `/` sau `api`).

**Thử:** trình duyệt trên điện thoại mở `http://<IP máy BE>:3000/api/health` → `"status":"ok"`; app đăng nhập được, vào "Việc của tôi" có dữ liệu; terminal BE không còn log `Cannot POST /auth/...`.

#### 21. 🆕 13/11/2026 — Ảnh bằng chứng lúc niêm phong kiện (FE đã làm)

Spec: `docs/specs/anh-bang-chung-niem-phong.md`. Ảnh chỉ để người xem, không AI chấm.

- Phiên đóng gói + đóng nhanh: ô "Chụp ảnh kiện (0/3)" (camera sau, nén ≤ 1600 px trước khi gửi) → gửi `photo_urls` khi niêm phong.
- Cài đặt đóng gói & AI: công tắc "Bắt buộc chụp ảnh khi niêm phong" (`require_seal_photo`).
- Ảnh hiện ở: kiện đã niêm phong, Lịch sử thao tác, dòng thời gian nhóm đơn (`photoUrls` của mốc `packing.parcel_sealed` / `packing.unseal`), màn kiểm hàng hoàn.
- App mobile: chưa làm — nếu app có niêm phong kiện thì gửi thêm `photo_urls` như web.

#### 22. 🆕 27/11/2026 — Hồ sơ kho dùng chung giữa các sàn (Cấu hình kho → Product Master)

> ✅ Web 03/12: 22.1 chip sàn, 22.3 câu xác nhận ghi rõ áp mọi sàn. Chưa làm: ngừng riêng một sàn (`only_this`), bảng `group=false`.

BE đã đổi (không đổi API): cùng 1 hàng bán ở Lazada + AURELLE có 2 dòng product_master; giờ đo/xác nhận 1 dòng thì mọi dòng cùng SKU nội bộ (hoặc trùng mã khi chưa nối) tự nhận số đo, SKU mới kéo về cũng tự nhận.

| # | Màn | Việc FE |
| --- | --- | --- |
| 22.1 | Bảng SKU (cột SKU / Hồ sơ / cm / kg) | `GET /product-master` nay **mặc định gộp 1 dòng / hàng** (user chốt 27/11) — FE không sửa gì cũng hết hiện 2 dòng. Nên thêm chip sàn từ field mới `platforms[]` (`{ id, platform, shopId, sellerSku, packagingProfileStatus, retired }`), VD "Lazada · AURELLE". Cần bảng từng dòng sàn như cũ thì gửi `group=false` |
| 22.3 | Nút **Ngừng dùng** / **Dùng lại** | Mặc định áp cho MỌI sàn của hàng đó. Muốn ngừng riêng 1 sàn (VD trong Chi tiết): `PATCH /product-master/:id/retire` với `{ retired: true, only_this: true }` và `id` lấy từ `platforms[]` |
| 22.2 | Nút **Xác nhận số đo** | Sau khi lưu thành công, tải lại danh sách (dòng cùng hàng ở sàn khác cũng chuyển "Đã đo"); có thể hiện toast "Áp dụng cho N dòng cùng hàng" — đếm lại từ danh sách, BE chưa trả số này |

#### 23. 🆕 27/11/2026 — Giao thiếu đơn AURELLE chờ khách xác nhận (Đóng gói → tab Thiếu hàng)

> ✅ Web 03/12: 23.1, 23.2. 23.3 dùng `summary` có sẵn.

BE: bấm **Giao phần có sẵn** mà nhóm có đơn AURELLE bị thiếu → nhóm KHÔNG sang `picked` ngay, vẫn ở `partial_needs_review` và có `customerConfirmation: { orderIds, requestedAt, deadlineAt }` (24 giờ). Khách bấm Đồng ý / Hủy trên website (hoặc quá hạn = tự đồng ý) → nhóm tự sang `picked` rồi tự tính kế hoạch như cũ. Nhóm chỉ có đơn Lazada → như cũ.

| # | Màn | Việc FE |
| --- | --- | --- |
| 23.1 | Khung "Kho đã báo thiếu hàng" (`PackagingWorkbench`) | `group.customerConfirmation` khác null → thay 2 nút bằng dòng **"Đang chờ khách xác nhận giao thiếu — hạn HH:mm dd/MM"** (`deadlineAt`); vẫn cho **Lấy lại** (huỷ đề nghị, mở lượt lấy mới). Gọi lại Giao phần có sẵn lúc đang chờ → 409 `ORD_GROUP_INVALID_TRANSITION` (hiện message BE) |
| 23.2 | Toast sau khi bấm Giao phần có sẵn | Response có `customerConfirmation` → toast "Đã báo khách, chờ xác nhận tối đa 24 giờ" thay cho "Đã giao phần có sẵn" |
| 23.3 | Lịch sử thao tác | 3 action mới: `order_group.partial_awaiting_customer`, `order_group.customer_confirmation_resolved`, `order.backordered` (khách được báo "chờ bổ sung hàng" sau Lấy lại khi tồn không đủ) — hiện `summary` như các action khác |

#### 24. 🆕 29/11/2026 — Kệ trống theo ô (AOFP-359 BE xong → FE làm AOFP-360)

BE: `GET /warehouse/warehouses/:warehouseId/bin-locations` và `GET /warehouse/zones/:zoneId/bin-locations` mỗi ô trả thêm `assignedSkuCount`, `quantityOnHandTotal`, `occupancy` (`empty` | `in_use` | `full`); lọc `?occupancy=`. `empty` gồm cả ô CHƯA gán SKU và ô gán nhưng tồn 0. Sai giá trị → `400 WH_INVALID_OCCUPANCY`.

| # | Màn | Việc FE (web + mobile) |
| --- | --- | --- |
| 24.1 | Bộ lọc Ô trống / đang chứa / đầy | Gọi `?occupancy=empty|in_use|full` thay cho tự suy từ bảng gán SKU (nguyên nhân lỗi #242) |
| 24.2 | Bảng / sơ đồ ô | Hiện `quantityOnHandTotal` (và `/capacity` nếu có) + màu theo `occupancy` |

#### 25. 🆕 30/11/2026 — 1 ô 1 mã SKU + sức chứa cứng giày/dép/túi (AOFP-368 BE xong)

BE: 2 mã lỗi mới ở mọi thao tác đưa hàng vào ô (gán SKU, nhập thêm, phiếu nhập, chuyển ô, sửa gán nhầm, kiểm hoàn). Danh mục có thêm `allowOverCapacity` (GET) / `allow_over_capacity` (POST, PATCH). Chi tiết: `INTEGRATION_GUIDE_WAREHOUSE.md` mục AOFP-368.

| # | Màn | Việc FE (web + mobile) |
| --- | --- | --- |
| 25.1 | Gán SKU / Nhập / Chuyển ô / Kiểm hoàn | Bắt `409 WH_BIN_HAS_OTHER_SKU`: báo "Ô X đang chứa mã …" (`details.currentSkus`), KHÔNG hỏi "vẫn xếp?", gợi ý chọn ô trống (`?occupancy=empty`) |
| 25.2 | Cùng các màn trên | Bắt `409 WH_BIN_OVER_CAPACITY_HARD`: báo lỗi, KHÔNG hiện hộp thoại force (khác `WH_BIN_OVER_CAPACITY`); gợi ý chỉ nhập `details.remaining`, phần còn lại sang ô khác |
| 25.3 | Cấu hình kho → Danh mục (Admin) | Công tắc "Cho xếp vượt sức chứa" (`allow_over_capacity`) ở form tạo/sửa danh mục cấp 2; hiện nhãn "Hàng cứng" khi `allowOverCapacity = false` |

#### 26. 🆕 01/12/2026 — Bỏ shop tự giao, hỏa tốc giao qua Ahamove (AOFP-381 → 383, dòng 27)

BE: nhóm hỏa tốc AURELLE (hẹn 3 giờ) giao qua **Ahamove**, nhóm thường qua **GHN**; shop không tự giao nữa. Chi tiết: `AHAMOVE_INTEGRATION_GUIDE.md`, `API_LIST.md` mục 27.

| # | Màn | Việc FE |
| --- | --- | --- |
| 26.1 | Mọi chỗ đọc nhóm đơn | Đổi `requiresSelfDelivery` → **`requiresExpressCarrier`** (field cũ đã bỏ). Nhãn "Hỏa tốc — Ahamove" thay "Shop tự giao" |
| 26.2 | Giao hàng — nhóm hỏa tốc | Bỏ ô chọn shipper và lời gọi `GET /shipments/shippers` (route đã bỏ). Báo giá `GET /shipping/quote/:groupId` chỉ ra Ahamove; gửi `POST /shipments { order_group_id }` (bỏ trống hãng = tự chọn AHAMOVE) hoặc kèm `carrier_code: "AHAMOVE"` + `service_code`. **Không gửi `shipper_id`** (gửi → 400 `VALIDATION_ERROR`) |
| 26.3 | Giao hàng — nhóm thường | **Bắt chọn hãng** trước khi bấm tạo vận đơn (bỏ trống → 400 `SHP_CARRIER_REQUIRED`), trừ nhóm Tiki (vẫn ẩn chọn hãng). Danh sách hãng của nhóm thường không có Ahamove |
| 26.4 | Giao thành công / thất bại | Bỏ quét nhãn kiện (`scanned_code`, `scan_skipped_reason` → giờ 400) và khoá "chỉ shipper được giao mới bấm". Ảnh `photo_urls` **không bắt buộc** nữa — giữ ô ảnh tuỳ chọn. Hai nút này chỉ còn cho vận đơn hãng bảng cước / Tiki; vận đơn Ahamove đổi trạng thái theo webhook (như GHN) |
| 26.5 | Chi tiết vận đơn | `shipperId` đã bỏ. `shipperName` / `shipperPhone` = **tài xế Ahamove** (có khi tài xế nhận đơn) — hiện "Tài xế: …". Nút mô phỏng trạng thái hãng và Đồng bộ dùng được cho vận đơn Ahamove. "In nhãn" Ahamove trả trang HTML (`data:text/html`) ghi mã đơn — mở tab mới để in |
| 26.6 | Mã lỗi | Mới: `SHP_EXPRESS_CARRIER_REQUIRED` (409, nhóm hỏa tốc chọn hãng khác / gộp chuyến), `SHP_AHAMOVE_EXPRESS_ONLY` (409, nhóm thường chọn Ahamove), `SHP_CARRIER_REQUIRED` (400, thiếu hãng), `SHIP_EXPRESS_CARRIER_MISSING` (409, chưa seed hãng Ahamove), `CARRIER_OUTSIDE_SERVICE_HOURS`, `CARRIER_COD_NOT_ALLOWED`. Đã bỏ: `SHP_EXPRESS_SELF_DELIVERY_REQUIRED`, `SHP_SHIPPER_REQUIRED`, `SHP_SHIPPER_INVALID`, `SHP_NOT_ASSIGNED_SHIPPER`, `SHP_PROOF_PHOTO_REQUIRED`, `SHP_LABEL_SCAN_REQUIRED`, `SHP_LABEL_SCAN_MISMATCH` |
| 26.7 | Thông báo hạn giao hỏa tốc | Sắp tới / quá giờ hẹn giao giờ báo theo vai trò (Shipping Coordinator; quá hạn thêm Store Owner + Admin), không còn báo riêng shipper |
| 26.8 | Danh sách hãng / báo giá (02/12, AOFP-385) | Hãng mẫu `SAMPLE-EXPRESS` / `SAMPLE-ECONOMY` đã bỏ khỏi danh mục — chỉ còn GHN và AHAMOVE. Không cần sửa code; nhãn "Cước mẫu" (`isSample`) sẽ không còn xuất hiện. Nếu FE có viết cứng mã `SAMPLE-*` ở đâu thì bỏ |

Website AURELLE (Claude đã sửa trong `storefront/`): trang thanh toán gửi thêm số nhà để tính phí hỏa tốc theo quãng đường; câu chữ "shop tự giao" đổi sang Ahamove.

</details>

<details>
<summary>✅ Bảng việc 21–25/10 (dòng 1–30) — 28/30 đã xong (dòng 6 và 30 chuyển lên trên)</summary>

##### Bảng việc cũ (dòng 1–30)

| # | Việc | Mục | Trạng thái |
|---|---|---|---|
| 1 | Màn đóng gói: báo trước lấy thùng ở **kệ mới hay kệ tái sử dụng**, nút **"Dùng thùng mới thay"** kèm lý do | 1.1 | ✅ Đã nối |
| 2 | 5 nút **in PDF**: tem ô kệ, tem SKU, danh sách lấy hàng, phiếu nhập kho | 1.3 | ✅ Đã nối |
| 3 | Cài đặt **người gửi** in trên nhãn vận đơn | 1.2 | ✅ Đã nối |
| 4 | Lô hàng: Picking List hiện lô xuất trước; màn Tồn theo lô; danh sách + chi tiết phiếu nhập | 2 | ✅ Việt (AOFP-185). In phiếu nhập nằm ở dòng 2 |
| 5 | Dọn mã chết (gọi route BE đã gỡ, không màn nào dùng) | 3 | ✅ Đã xoá |
| 6 | (Tuỳ chọn) Chi tiết 1 sản phẩm Product Master; số liệu giả còn lại ở Bảng điều khiển | 4 | ☐ Chưa làm — chuyển lên bảng trên (dòng 3) |
| 7 | Nhóm đơn có `warehouseId`: màn lấy hàng mở đúng kho; bắt 409 `ORD_GROUP_WRONG_WAREHOUSE` | — | ✅ Đã nối |
| 8 | Tab **"Kẹt — SKU chưa đo"** (`packingBlocked`) | 1b.1 | ✅ Đã nối |
| 9 | Tên người đóng gói (`assignedPackerName`) | 1b.2 | ✅ Đã nối |
| 10 | Ô tìm nhóm `GET /order-groups?q=` | 1b.3 | ✅ Đã nối |
| 11 | Bỏ form giả lập trả hàng | 1b.4 | ✅ Đã xoá form |
| 12 | Nút **"Ngắt kết nối"** shop | 1b.5 | ✅ Lazada + AURELLE |
| 13 | Nghỉ phép nhân viên + khoá chọn người nghỉ | 1b.6 | ✅ Đã nối |
| 14 | Thông báo `packing_blocked` | 1b.7 | ✅ Đã nối |
| 15 | SKU sàn ngừng bán / ngừng dùng + **Dùng lại** | 1c | ✅ Đã nối |
| 16 | Nút **"Hủy đơn (người bán)"** + chip | 1d | ✅ Đã nối |
| 17 | Chữ **"Giao phần có sẵn"** | 1d | ✅ Đã nối |
| 18 | Chip **Tự tạo / Tự nối** + cảnh báo tắt SKU nội bộ | 1d | ✅ Đã nối |
| 19 | Chỉ tra liên kết SKU nội bộ có thật | 1d | ✅ Đã nối |
| 20 | Xác nhận ô thứ 2 `WH_SKU_IN_OTHER_BIN` | 1d | ✅ Gán ô, kiểm hoàn, cách ly |
| 21 | Trang **Lịch sử** | 1e | ✅ Đã nối |
| 22 | Tab **Dòng thời gian** | 1e | ✅ Đã nối |
| 23 | Khoá **Đóng nhanh** khi nhiều người nhận + tên trên kiện | 1f.4 | ✅ Đã nối |
| 24 | Chip **Gộp N người nhận** + thông báo `consolidation_name_mismatch` | 1f | ✅ Đã nối |
| 25 | **Chia theo đơn** (`order_allocations`) | 1f.3 | ✅ Đã nối |
| 26 | **Tách** / **Gộp** nhóm | 1f.2 | ✅ Đã nối |
| 27 | Tên người nhận từng kiện + câu địa chỉ sửa áp mọi kiện | 1f.5 | ✅ Đã nối |
| 28 | Banner `plan.profileStale` + Tính lại | 1g bước 1 | ✅ Đã nối |
| 29 | Ô **Gập đôi** chỉ 6 loại quần áo | 1g bước 2 | ✅ Đã nối |
| 30 | Khung 3D: scale đều, túi zip, nhiều món đỡ | 1g bước 3 | ✅ 30/10 — xem dòng 2 / mục 2 |

Không có việc nào ở trên làm **hỏng** màn hiện tại — BE chỉ thêm, chưa làm thì màn cũ vẫn chạy. Ngoại lệ đã ghi rõ: "Đóng nhanh" nhóm nhiều người nhận (dòng 23), ô gập đôi cho loại không phải quần áo (dòng 29), form giả lập trả hàng (dòng 11), đặt mã vào ô thứ 2 (dòng 20) sẽ nhận lỗi từ BE.

> **23/10/2026 — FE OptiPack KHÔNG phải sửa:** thanh tiến trình đơn bên website AURELLE (AOFP-186..188) chỉ đổi phía website + BE. Vận đơn OptiPack vẫn như cũ; riêng hàng đợi gửi AURELLE có thêm 3 mốc (`processing`, `in_transit`, `out_for_delivery`) — không màn OptiPack nào hiển thị hàng đợi này.

> **21/10/2026 — chỉ đổi nghĩa con số, FE không phải sửa:** `activeWorkload` của Warehouse Staff (`GET /order-groups/staff/search`, hiện "N việc" ở `WarehousePage.tsx`) nay chỉ đếm nhóm **còn ở bước lấy hàng** (chờ xử lý, đang lấy, thiếu hàng chờ quyết định) — số sẽ nhỏ hơn trước. Nếu màn có chữ giải thích thì sửa thành "nhóm đang lấy".

</details>

<details>
<summary>✅ 1b–1g (22–23/10): kẹt đóng gói, tên người đóng, tìm nhóm, ngắt shop, nghỉ phép, SKU ngừng dùng, người bán hủy đơn, lịch sử, đơn gộp, cờ hồ sơ đổi, gập đôi (trừ 1g bước 3 — khung 3D, xem mục 2)</summary>

#### 1b. 🆕 Mới 22/10/2026 — kẹt đóng gói, tên người đóng, tìm nhóm, bỏ giả lập trả hàng, ngắt shop, nghỉ phép

> BE đã xong (AOFP-152..158). Chưa làm FE thì màn cũ **vẫn chạy**, chỉ thiếu thông tin — riêng mục 1b.4 (bỏ form giả lập) nên làm sớm vì bấm form cũ sẽ nhận lỗi 410.
> Phần **tự tính lại thiếu hàng khi có hàng về** (AOFP-154) và **hành trình hàng đổi trên website AURELLE** (AOFP-156) KHÔNG cần sửa FE OptiPack.

##### 1b.1 Màn Đóng gói — nhóm kẹt vì SKU chưa đo

**Vấn đề hiện tại:** nhóm đã lấy xong (`picked`) mà có SKU chưa có số đo kho xác nhận thì BE không tính được kế hoạch → nhóm không nằm ở tab nào của `PackagingWorkbench`, người dùng tưởng mất đơn.

**BE trả gì:** mỗi `OrderGroup` (`GET /order-groups`, `GET /order-groups/:id`) có thêm
`packingBlocked: { reason: 'needs_measurement' | 'missing_product_master', skus: string[], at: string | null } | null`.
Lọc riêng: `GET /order-groups?packing_blocked=true`. Kho bấm "Xác nhận số đo" xong → BE tự xoá `packingBlocked` và tự tính lại kế hoạch trong ~10 giây (không cần nút "Tính lại").

**Bước 1 — tầng API** (`fe/src/types/order-groups.ts`, `fe/src/api/order-groups.api.ts`):
1. Thêm type `PackingBlocked = { reason: 'needs_measurement' | 'missing_product_master'; skus: string[]; at: string | null }`.
2. `OrderGroup` thêm `packingBlocked: PackingBlocked | null`.
3. Trong hàm map 1 dòng nhóm đơn (chỗ đang map `stockShortage`), đọc `row.packingBlocked ?? null`.
4. `ListOrderGroupsParams` thêm `packing_blocked?: boolean`; `toQuery` gửi `packing_blocked: 'true' | 'false'`.

**Bước 2 — màn** (`fe/src/components/packing/PackagingWorkbench.tsx`):
1. Trong `queueTabs` thêm tab thứ 5 **"Kẹt — SKU chưa đo"** (key `packing_blocked`, không phải "chỉ xem"), đếm = số nhóm có `packingBlocked !== null`.
2. Khi chọn tab này: gọi `listOrderGroups({ packing_blocked: true })` (Packaging Staff vẫn gửi `assigned_packer_id` như cũ? **Không** — nhóm kẹt chưa có kế hoạch nên chưa có người đóng; tab này bỏ lọc người đóng).
3. Mỗi dòng: mã nhóm + chip đỏ **"Chưa đo: SLL-BRN-37, X-1"** (từ `packingBlocked.skus`), thời điểm `packingBlocked.at`.
4. Khung chi tiết nhóm kẹt: dòng giải thích theo `reason`:
   - `needs_measurement` → "Các SKU sau chưa có số đo kho xác nhận. Vào **Cấu hình kho → Sản phẩm → Nối SKU** → lọc **Chưa đo** → **Xác nhận số đo**. Đo xong, hệ thống tự tính lại kế hoạch trong vài giây."
   - `missing_product_master` → "SKU chưa có hồ sơ sản phẩm. Bấm đồng bộ catalog ở **Cấu hình kho → Sản phẩm** rồi xác nhận số đo."
5. Admin thấy thêm nút **"Đi tới màn đo"** → `navigate('/app/admin/warehouse')` (tab Sản phẩm). Packaging Staff chỉ thấy chữ, không có nút (không có quyền màn này).
6. Ở tab này đặt hẹn giờ tải lại 15 giây (hoặc nút **Tải lại**) để nhóm tự biến khỏi tab khi đã đo xong và chuyển sang "Chờ duyệt kế hoạch".

**Bước 3 — các màn khác (tuỳ chọn):** `OrderGroupsPage.tsx` hiện chip "Kẹt đóng gói" cạnh chip "Thiếu hàng" khi `packingBlocked` khác null.

##### 1b.2 Tên người đóng gói

**BE trả gì:**
- `OrderGroup` (danh sách + chi tiết) thêm `assignedPackerId: string | null`, `assignedPackerName: string | null` (người đóng của kế hoạch đang hoạt động; null = chưa có kế hoạch / chưa giao).
- Kế hoạch đóng gói: `plan.session.assignedPackerName` (cạnh `assignedPackerId`). `GET /packing-plans/summary` thêm `assignedPackerName`.

**Bước:**
1. `fe/src/types/order-groups.ts`: `OrderGroup` thêm 2 trường trên; map trong `order-groups.api.ts`.
2. `fe/src/types/packing-plan.ts`: `session` thêm `assignedPackerName: string | null`; summary thêm `assignedPackerName`.
3. `PackagingWorkbench.tsx`:
   - Thẻ mỗi nhóm ở hàng đợi (Admin/Store Owner xem): thêm dòng nhỏ **"Người đóng: {assignedPackerName ?? 'chưa giao'}"**.
   - Khung "Gán người đóng · {6 ký tự cuối}" (khoảng dòng 1218): thay `assignedPackerId.slice(-6)` bằng `plan.session.assignedPackerName ?? plan.session.assignedPackerId?.slice(-6)`.
   - Hiện tên người đóng ngay ở phần chi tiết nhóm cả khi chưa duyệt (không chỉ trong khối `approved_for_packing`).
4. `OrderGroupsPage.tsx` (tuỳ chọn): cột "Người đóng".

##### 1b.3 Tìm nhóm đơn trên server (`?q=`)

**BE:** `GET /order-groups?q=<chuỗi>` (tối đa 64 ký tự) khớp: mã nhóm đủ 24 ký tự; **đuôi** mã nhóm 4–23 ký tự hex (VD `5beca05d93` như màn kho hiện, `f8d98931` như màn đóng gói hiện); mã đơn sàn / mã đơn AURELLE (`platformOrderId` hoặc số đơn hiển thị — khớp chính xác, không phân biệt hoa thường). Ghép được với mọi bộ lọc khác.

**Bước:**
1. `ListOrderGroupsParams` thêm `q?: string`, gửi trong `toQuery`.
2. `PackagingWorkbench.tsx` ô **"Tìm mã đơn…"**: hiện chỉ lọc trong danh sách đã tải (`groupMatchesSearch`). Giữ lọc tại chỗ; khi không khớp dòng nào và chuỗi ≥ 4 ký tự → gọi `listOrderGroups({ q })` (không truyền `fulfillment_status`) và hiện kết quả kèm trạng thái thật của nhóm, VD "Nhóm …05d93 đang **Đang lấy hàng** — chưa tới bước đóng gói". Đây là điều người dùng gặp ngày 22/10: tìm ở màn Đóng gói nhưng nhóm còn ở bước lấy hàng.
3. `OrderGroupsPage.tsx` và `WarehousePage.tsx` (ô chọn nhóm): dùng `q` thay vì lọc tại chỗ để tìm được cả nhóm ngoài trang đang tải.

##### 1b.4 Bỏ form giả lập trả hàng (làm sớm)

**BE:** `POST /returns` nay **luôn** trả `410 RMA_SIMULATION_DISABLED` cho mọi sàn. Phiếu trả/đổi chỉ còn 2 nguồn: khách gửi trên website AURELLE (tự hiện ở danh sách, `source = 'marketplace'`) và phiếu hoàn tự tạo khi giao thất bại (`source = 'failed_delivery'`). Các bước duyệt → nhận → kiểm → đóng giữ nguyên.

**Bước:**
1. `fe/src/pages/ReturnsPage.tsx`: bỏ nút **"+ Tạo phiếu RMA"** và khối `{isAdmin && createOpen ? <CreateReturnForm …/> : null}` (khoảng dòng 345–375) cùng state `createOpen`.
2. Thay bằng 1 dòng hướng dẫn ở đầu màn: "Phiếu trả/đổi do khách gửi trên website AURELLE và tự hiện ở đây. Giao thất bại thì hệ thống tự tạo phiếu hoàn."
3. Xoá `fe/src/components/returns/CreateReturnForm.tsx` và hàm `createReturn` trong `fe/src/api/returns.api.ts` (không màn nào dùng nữa) — hoặc giữ hàm nhưng không gọi.
4. Nếu còn chỗ nào gọi `createReturn`: bắt `410 RMA_SIMULATION_DISABLED` → hiện `message` của BE.
5. Lọc theo nguồn (tuỳ chọn): dropdown "Nguồn: Khách AURELLE / Giao thất bại" dựa trên `source`.

##### 1b.5 Ngắt kết nối shop

**BE:** `DELETE /marketplace/:platform/shops/:shopId` (chỉ **Admin**) → `200 { shopId, platform, isActive: false, wasActive, disconnectedAt }`. Chỉ tắt shop (`is_active=false`), dừng kéo đơn/catalog/đẩy tồn/kéo yêu cầu trả hàng; **không xoá** đơn, sản phẩm, tồn kho. Gọi lại khi đã ngắt vẫn 200 (`wasActive: false`). Shop chưa từng kết nối → `404 MKT_SHOP_NOT_FOUND`. Kết nối lại = bấm "Kết nối" OAuth như lần đầu. `GET /marketplace/:platform/shops` thêm `disconnectedAt` (null nếu không do Admin ngắt).

**Bước:**
1. `fe/src/api/marketplace.api.ts`: thêm `disconnectShop(platform, shopId)` → `DELETE /marketplace/${platform}/shops/${encodeURIComponent(shopId)}`.
2. `fe/src/types/marketplace-orders.ts`: kiểu shop thêm `disconnectedAt: string | null`.
3. `fe/src/components/marketplace/LazadaConnectPanel.tsx` (dùng cho cả AURELLE): mỗi shop đang `isActive` có nút đỏ **"Ngắt kết nối"** → hộp xác nhận "Ngắt shop {shopName}? Hệ thống ngừng đồng bộ đơn, sản phẩm, tồn kho của shop này. Dữ liệu cũ vẫn giữ." → gọi API → tải lại danh sách.
4. Shop đã ngắt: chip xám **"Đã ngắt {ngày giờ disconnectedAt}"** (hoặc "Token hết hạn" nếu `disconnectedAt` null) + nút **"Kết nối lại"** (luồng OAuth cũ).
5. Store Owner không thấy nút (route chỉ Admin).

##### 1b.6 Nghỉ phép nhân viên

**BE:**
- `PATCH /users/:id/leave` (Admin, Store Owner), body `{ on_leave: boolean, until?: ISO, note?: string (≤200) }` → trả 1 dòng nhân viên như danh sách Admin. `until` (tuỳ chọn) qua hạn thì tự tính đi làm lại. Chỉ cho Warehouse Staff / Packaging Staff / Shipping Coordinator (`422 USER_LEAVE_NOT_STAFF`); `until` đã qua → `400 USER_LEAVE_UNTIL_PAST`.
- `GET /users` mỗi dòng thêm `on_leave` (đã tính hạn), `on_leave_until`, `on_leave_note`.
- Danh sách chọn người: `GET /order-groups/staff/search` và `GET /packing/staff` mỗi dòng thêm `onLeave: boolean`, `onLeaveUntil: string | null`.
- Người nghỉ: hệ thống **không tự giao** việc lấy hàng / đóng gói; giao tay → `409 ORD_GROUP_STAFF_ON_LEAVE` (lấy hàng) / `409 PACKING_PACKER_ON_LEAVE` (đóng gói). Việc họ đang giữ **không tự chuyển** — Admin dùng "Đổi người" (nhân viên kho không có nút này; API 403 `ORD_GROUP_STAFF_REASSIGN_FORBIDDEN`).

**Bước 1 — API** (`fe/src/api/users.api.ts`): thêm `setUserLeaveApi(id, { on_leave, until?, note? })`; kiểu nhân viên thêm `onLeave`, `onLeaveUntil`, `onLeaveNote` (map từ `on_leave`…).

**Bước 2 — màn Nhân viên** (`fe/src/pages/StaffManagementPage.tsx`, và bảng người dùng ở `AdminPage.tsx` nếu có cột trạng thái):
1. Cột trạng thái: thêm chip vàng **"Nghỉ phép"** (kèm "đến dd/mm" nếu có `onLeaveUntil`, tooltip `onLeaveNote`).
2. Nút **"Cho nghỉ phép"** (chỉ hiện với 3 vai trò trên) → popup: ô "Nghỉ đến" (datetime, tuỳ chọn), ô ghi chú → gọi API `on_leave: true`.
3. Người đang nghỉ: nút **"Đi làm lại"** → gọi API `on_leave: false`.
4. Store Owner hiện chỉ xem màn này (`GET /users`) — nay được bấm 2 nút trên (route cho phép Store Owner).

**Bước 3 — dropdown phân công:**
1. `WarehousePage.tsx` ("Phân công nhân viên kho" → "Chọn tay"): option của người `onLeave` hiện "(nghỉ phép)" và `disabled`.
2. `PackagingWorkbench.tsx` ("Gán người đóng" → "Chọn nhân viên"): tương tự.
3. Bắt `409 ORD_GROUP_STAFF_ON_LEAVE` / `409 PACKING_PACKER_ON_LEAVE` → hiện `message`, tải lại danh sách người.

##### 1b.7 Loại thông báo mới `packing_blocked`

1. `fe/src/types/notifications.ts`: thêm `'packing_blocked'` vào danh sách loại + nhãn `{ vi: 'Kẹt đóng gói — SKU chưa đo', en: 'Packing blocked — SKU not measured' }`.
2. `fe/src/lib/notification-nav.ts`: `packing_blocked` → Admin điều hướng `/app/packing` (tab "Kẹt — SKU chưa đo") hoặc `/app/admin/warehouse`; Store Owner → `/app/order-groups`. Gửi cho Admin + Store Owner, 1 lần mỗi lần nhóm chuyển sang kẹt.

---

#### 1c. 🆕 Mới 22/10/2026 (trưa) — SKU AURELLE theo quy tắc OptiPack, tự nối SKU, SKU sàn ngừng dùng

> BE đã xong (AOFP-159..161). Form tạo sản phẩm bên **website AURELLE** đã sửa (không thuộc FE OptiPack). FE OptiPack chỉ cần phần dưới.

**BE đổi gì (ảnh hưởng màn OptiPack):**
- SKU AURELLE mới luôn dạng `{danh mục cấp 2}-{số mẫu 3 số}-{màu}-{size}` (VD `ATHUN-005-DEN-M`). SKU sàn trùng mã một SKU nội bộ đang dùng → BE **tự nối** (không cần bấm ở màn "Nối SKU"); tạo SKU nội bộ mới trùng mã SKU sàn đã có → cũng tự nối. Liên kết tự nối có `created_by = 'system:auto-map'`.
- `GET /product-master` mỗi dòng thêm `marketplaceStatus: 'active' | 'inactive' | null` và `retired: boolean`. Mặc định **ẩn** SKU sàn đã ngừng bán (`inactive`) hoặc đã đánh dấu ngừng dùng; `?include_retired=true` để xem cả.
- "SKU chưa gán" (`GET /warehouse/sku-bin-assignments/unassigned`), "SKU chưa nối" (`GET /master-skus/unmapped-seller-skus`) cũng tự bỏ các SKU đó.
- 🆕 `PATCH /product-master/:id/retire` (Admin), body `{ retired: boolean }`.

**Bước 1 — API** (`fe/src/api/catalog.api.ts` hoặc file đang gọi `/product-master`):
1. Kiểu hồ sơ SKU thêm `marketplaceStatus`, `retired`.
2. Hàm `retireProductMaster(id, retired)` → `PATCH /product-master/${id}/retire`.
3. Hàm danh sách nhận thêm `include_retired?: boolean`.

**Bước 2 — màn** (`fe/src/pages/admin-warehouse/CatalogPanels.tsx`, bảng hồ sơ đóng gói / "Đồng bộ và nối SKU sàn"):
1. Thêm ô chọn **"Hiện cả SKU ngừng dùng"** → gọi lại danh sách với `include_retired=true`.
2. Dòng có `marketplaceStatus = 'inactive'` → chip xám **"Sàn ngừng bán"**; `retired = true` → chip **"Ngừng dùng"**.
3. Mỗi dòng có nút **"Ngừng dùng"** (khi `retired = false`) / **"Dùng lại"** (khi `true`) → gọi API → tải lại. Gợi ý cho mã cũ `SF-…` / mã mẫu của sản phẩm đã xoá bên AURELLE: gỡ khỏi kệ (kiểm kê ô về 0 → bỏ gán) rồi bấm "Ngừng dùng".
4. Màn "Nối SKU": dòng liên kết `createdBy = 'system:auto-map'` hiện nhãn **"Tự nối (trùng mã)"**.

---

#### 1d. 🆕 Mới 22/10/2026 (chiều) — Người bán hủy đơn AURELLE, giao thiếu, đồng bộ 2 bên

> BE đã xong (AOFP-163..169). Website AURELLE (khách + Admin website) đã sửa — **không thuộc FE OptiPack**. FE OptiPack chỉ cần 2 việc dưới.

**BE đổi gì (ảnh hưởng màn OptiPack):**
- 🆕 `POST /order-groups/orders/:orderId/seller-cancel` (Store Owner, Admin), body `{ reason: string }` (1–300 ký tự, **khách thấy lý do này**). Chỉ đơn **AURELLE**, chưa giao cho vận chuyển. Trả `{ order_id, status: 'canceled' }`. Lỗi:
  - `404 ORD_GROUP_ORDER_NOT_FOUND` — không có đơn.
  - `409 ORD_GROUP_SELLER_CANCEL_NOT_ALLOWED` — đơn Lazada / đơn thay thế đổi hàng / đã hủy / nhóm đã `shipped` trở đi. Hiện `message`.
- Sau khi hủy: nhóm tự xử lý như đơn bị hủy (trả hàng dư về kệ, tháo kiện nếu đang đóng, nhả giữ chỗ — giống khách hủy). Website hiện **"Người bán đã hủy đơn" + lý do**, đơn đã thanh toán chuyển "Đã hoàn tiền".
- `GET /orders/:id` thêm `sellerCanceled: boolean` và `origin: 'marketplace' | 'replacement'`.
- **Giao thiếu:** khi Packaging Staff bấm **"Đồng ý đi tiếp với phần có sẵn"** (decide-partial `approve: true`), BE tự chia số đã lấy cho từng đơn (đơn cũ trước) và báo từng đơn AURELLE bị thiếu → website hiện "Kho giao thiếu N sản phẩm — không tính tiền". **Không đổi API**, chỉ cần đổi chữ cảnh báo.

**Bước 1 — API** (`fe/src/api/orders.api.ts`, file đang gọi `GET /orders/:id`):
1. Kiểu chi tiết đơn thêm `sellerCanceled: boolean`, `origin: 'marketplace' | 'replacement'`.
2. Hàm mới:
   ```ts
   export async function sellerCancelOrder(orderId: string, reason: string) {
     return apiRequest<{ order_id: string; status: 'canceled' }>(
       `/order-groups/orders/${encodeURIComponent(orderId)}/seller-cancel`,
       { method: 'POST', body: { reason }, auth: true },
     )
   }
   ```

**Bước 2 — màn chi tiết đơn** (`fe/src/pages/OrderDetailPage.tsx` và `fe/src/pages/AdminOrderDetailPage.tsx`):
1. Hiện nút **"Hủy đơn (người bán)"** khi **đủ cả 4**: `platform === 'aurelle'`, `origin !== 'replacement'`, `status` thuộc `pending | unpaid | packed | ready_to_ship | topack | toship`, và vai trò là Store Owner / Admin.
2. Bấm nút → mở hộp thoại: ô **"Lý do (khách sẽ thấy)"** bắt buộc, gợi ý sẵn 3 lựa chọn bấm nhanh: "Sản phẩm đã hết hàng", "Không liên hệ được người nhận", "Sai thông tin địa chỉ". Dòng cảnh báo: *"Khách sẽ nhận thông báo đơn bị người bán hủy. Không hoàn tác được."*
3. Xác nhận → gọi `sellerCancelOrder` → thành công: toast "Đã hủy đơn, website đã được báo" → tải lại chi tiết đơn. 409 → hiện `message` trong hộp thoại.
4. Đơn có `sellerCanceled = true` → chip đỏ **"Người bán hủy"** cạnh trạng thái (thay cho chip "Đã hủy" thường).
5. (Tuỳ chọn) Danh sách đơn: chip giống bước 4 — cần `GET /orders` trả thêm field, hiện **chưa có**; bỏ qua.

**Bước 3 — màn đóng gói, hộp quyết định giao thiếu** (`fe/src/components/packing/PackagingWorkbench.tsx`, chỗ gọi `decidePartialOrderGroup`):
1. Đổi chữ nút "Đồng ý" thành **"Giao phần có sẵn"**.
2. Thêm 1 dòng dưới nút: *"Đơn AURELLE bị thiếu sẽ được báo cho khách và không tính tiền phần thiếu. Đơn Lazada xử lý trên Seller Center."*

**Bước 4 — màn SKU nội bộ / Nối SKU** (`fe/src/pages/admin-warehouse/CatalogPanels.tsx`, phần "SKU nội bộ" và "Nối SKU"):
1. API `GET /master-skus` và danh sách liên kết nay trả thêm `createdBy` (BE sửa 22/10 chiều — trước đó **chưa trả**, nên việc 1c bước 2.4 chỉ làm được từ bản này). Thêm `createdBy: string` vào 2 kiểu dữ liệu.
2. SKU nội bộ có `createdBy = 'system:auto-create'` → chip xanh **"Tự tạo từ AURELLE"**. Tên của SKU đó là tên sản phẩm bên website, kích thước để trống → nhắc kho bấm "Sửa" để đo bổ sung.
3. Liên kết có `createdBy = 'system:auto-map'` → nhãn **"Tự nối (trùng mã)"** (chính là việc 1c bước 2.4).
4. Nút **"Vô hiệu"** SKU nội bộ: thêm câu xác nhận *"Website AURELLE sẽ hiện Hết hàng cho mọi SKU nối với mã này (tồn đẩy sang = 0)."*

**Bước 6 — sửa log rác `MSKU_NOT_FOUND`** (`fe/src/hooks/useAdminWarehouse.ts`, `useEffect` tra `listSkuMappings`, khoảng dòng 133):
1. Hiện hook gọi `GET /master-skus/:code/mappings` cho **mọi** `row.masterSku` của dòng gán kệ. Với SKU sàn **chưa nối**, `masterSku` là chính mã SKU sàn (VD `SLL-BRN-37`) → BE trả 404 `MSKU_NOT_FOUND` mỗi lần mở màn (6 dòng WARN/lần trong log 22/10).
2. Sửa: chỉ gọi cho mã **có thật** trong danh sách SKU nội bộ — lấy `GET /master-skus` một lần (đã có trong `catalog.api.ts`), lọc `masters` theo tập mã đó trước khi `Promise.all`.
3. Không đổi hành vi màn (lỗi đang bị `.catch(() => [])` nuốt), chỉ hết log rác.

**Bước 7 — hỏi xác nhận khi đặt 1 mã vào ô thứ 2** (BE sửa 22/10 tối — **làm sớm**, chưa làm thì màn hiện lỗi và KHÔNG gán được ô thứ 2):
- BE: gán SKU vào ô (`POST /warehouse/warehouses/:id/sku-bin-assignments`), nhập hàng hoàn sau kiểm (`POST /returns/:id/inspect`, từng dòng `restock`) và nhập lại hàng cách ly (`POST /returns/:id/quarantine/:line/resolve`) — nếu **ô chọn chưa có mã đó** mà mã **đang nằm ở ô khác cùng kho** → `409 WH_SKU_IN_OTHER_BIN`, `details: { sellerSku, masterSku, binCodes: ['KA-D1-T01-T01-1'] }`. Gửi lại kèm `confirm_other_bin: true` (gán ô: ở body; inspect: ở **từng dòng** `lines[i]`; quarantine: ở body) để xác nhận.
1. `fe/src/pages/AdminWarehousePage.tsx`, hàm `submit` của `AssignTab` (khoảng dòng 2071): trong `.catch`, nếu `getApiErrorCode(err) === 'WH_SKU_IN_OTHER_BIN'` → `window.confirm(`${formatApiError(err)}\n\nVẫn đặt thêm vào ô này?`)` → đồng ý thì gọi lại `api.assignSku({ ...input, confirm_other_bin: true })`. Làm giống nhánh `WH_BIN_OVER_CAPACITY` đang có (giữ cả 2 cờ nếu đã xác nhận cả 2). Thêm `confirm_other_bin?: boolean` vào kiểu `AssignSkuInput` (`fe/src/api/warehouse.api.ts`).
2. Màn kiểm hàng hoàn (`fe/src/components/warehouse/WarehouseReturnsPanel.tsx` / `fe/src/pages/ReturnsPage.tsx`, chỗ gửi `inspect`): bắt 409 trên → hỏi xác nhận, đồng ý thì gửi lại với `confirm_other_bin: true` ở **dòng có ô bị hỏi** (hoặc mọi dòng restock cho đơn giản). Kiểu `InspectionLine` thêm field.
3. Nút "Nhập lại kho" của hàng cách ly: tương tự, cờ ở body.
4. (Gợi ý) Ở ô chọn kệ, hiện sẵn dòng phụ "Mã này đang ở: KA-…" lấy từ danh sách dòng tồn đã tải — người dùng biết trước khi bấm.

**Bước 5 — (biết để giải thích, không cần sửa màn):** website AURELLE chỉ bán SKU do kho OptiPack quản. Store Owner hỏi "sao trên web hết hàng" → kiểm tra SKU sàn đó đã nối SKU nội bộ hoặc đã gán kệ/nhập kho chưa (màn "SKU chưa nối", "SKU chưa gán").

---

#### 1e. 🆕 Mới 23/10/2026 — Lịch sử thao tác (mọi vai trò xem lại được)

> BE đã xong (AOFP-176..177). FE OptiPack cần 1 trang mới + 1 tab ở chi tiết nhóm đơn. Không đụng màn cũ.

**BE có gì:**
- `GET /history` — lịch sử **mới → cũ**, mọi vai trò dùng được, mỗi vai trò chỉ thấy loại việc của mình:

  | Vai trò | Loại xem được (`category`) |
  |---|---|
  | Admin | tất cả: `orders, picking, packing, shipping, returns, warehouse, packaging_materials, auth` |
  | Store Owner | tất cả trừ `auth` |
  | Nhân viên kho | `orders, picking, warehouse, returns, packaging_materials` |
  | Nhân viên đóng gói | `orders, picking, packing, packaging_materials` |
  | Điều phối vận chuyển | `orders, shipping, returns` |

  Query (đều tuỳ chọn): `category` (nhiều loại cách nhau dấu phẩy), `from`, `to` (ISO 8601; mặc định 30 ngày gần nhất), `page` (từ 1, mặc định 1), `limit` (số dòng/trang 1–100, mặc định 50), `before` (con trỏ cũ, vẫn chạy), `actor_id`, `mine=true` (chỉ việc của tôi), `sku`, `order_group_id`, `order_code` (mã đơn sàn). Lọc loại không được phép → `403`; `page × limit` > 5.000 → `400` (thu hẹp bộ lọc).
  Trả `{ items: HistoryItem[], page, limit, total, nextBefore: string | null, categories: [{ code, label }] }` — `total` = tổng dòng khớp bộ lọc (13/11/2026).
- `HistoryItem`: `{ id, occurredAt, category, categoryLabel, action, summary, actor: { id, name, role } | null, orderGroupId, entity: { type, id, code } | null, skus, quantity, fromStatus, toStatus, details }`. **`summary` là câu tiếng Việt hiển thị thẳng**, VD *"Bắt đầu giao SHP-1 qua GHN · Hàng nhẹ → Nguyễn Văn A (12 Lê Lợi, …) — mã GHN123"*, *"Niêm phong kiện 1: thùng BOX-S, 0.4 kg — đơn 720000001"*, *"Nhập lô LOT-… (phiếu PN-…): 30 sản phẩm, 2 mã"*. `details` là các field phụ (vận chuyển: `carrier, service, trackingCode, recipientName, recipientPhone, recipientAddress, costVnd, attempt, reason`; kho: `bin, quantityBefore, quantityAfter, reason, note`; phiếu nhập: `lotCode, receivedAt, supplier, lines`…).
- `GET /history/categories` — mảng loại vai trò hiện tại được xem.
- `GET /history/order-groups/:id/timeline` — dòng thời gian **cũ → mới** của 1 nhóm đơn: đơn về → đổi trạng thái → từng lần lấy hàng (ô, số lượng, ai lấy) → tính/duyệt/phân công/bắt đầu/niêm phong từng kiện/xong → vận chuyển (hãng, mã, người nhận, giao thất bại/lại/hoàn) → trả hàng (từng bước) → nhập lại kệ. Mọi vai trò. `{ orderGroupId, items }`.
- `GET /history/export` — CSV mở bằng Excel, cùng bộ lọc, tối đa 5.000 dòng (Admin, Store Owner).

**Bước 1 — API** (tạo `fe/src/api/history.api.ts`):
1. Kiểu `HistoryItem`, `HistoryListResult = { items, page, limit, total, nextBefore, categories }`.
2. `listHistory(params)` → `GET /history?…` (dựng query bằng `URLSearchParams`, bỏ field rỗng).
3. `getGroupTimeline(groupId)` → `GET /history/order-groups/${groupId}/timeline`.
4. `downloadHistoryCsv(params)` → dùng `apiRequestBlob` (đã có trong `fe/src/lib/api.ts`) gọi `GET /history/export?…`, tạo link tải file `lich-su-thao-tac.csv`.

**Bước 2 — trang "Lịch sử"** (tạo `fe/src/pages/HistoryPage.tsx`):
1. Route: thêm `<Route path="history" element={<HistoryPage />} />` vào **cả 2** nhóm route trong `fe/src/App.tsx` (nhóm `/app/...` cho nhân viên và nhóm `/app/admin/...`).
2. Menu: thêm mục **"Lịch sử"** (icon đồng hồ/`History` của lucide) vào `fe/src/components/portal/PortalSidebar.tsx` (mọi vai trò) và `fe/src/modules/admin/components/AdminSidebar.tsx`.
3. Thanh lọc trên cùng:
   - Chip **loại** lấy từ `categories` của response đầu tiên (chọn nhiều; không chọn = tất cả được phép).
   - Ô **Từ ngày / Đến ngày** (mặc định 7 ngày gần nhất → gửi `from`, `to`).
   - Ô tìm **SKU**, ô **Mã đơn sàn** (`order_code`).
   - Công tắc **"Chỉ việc của tôi"** (`mine=true`).
   - Admin/Store Owner: ô chọn **nhân viên** (`actor_id`, lấy danh sách từ `GET /users`) + nút **"Xuất Excel"**.
4. Danh sách: nhóm theo **ngày** (tiêu đề "Thứ Năm, 23/10/2026"). Mỗi dòng: giờ `HH:mm` · chip loại (màu riêng mỗi loại) · **`summary`** · tên + vai trò người làm (`actor.name`, `actor.role`; null → "—"). Bấm dòng → mở khung chi tiết hiện `details` dạng bảng 2 cột (ẩn giá trị null) + nút **"Xem cả đơn"** nếu có `orderGroupId` (mở tab Dòng thời gian bên dưới).
5. Cuối danh sách (13/11/2026): thanh phân trang `QueuePaginationBar` (Trước/Sau, "Trang x/y", "Hiển thị a–b / total dòng") + ô **Số dòng mỗi trang** 20/50/100 (mặc định 20). Đổi bộ lọc hoặc số dòng/trang → về trang 1.
6. Trống: "Chưa có thao tác nào trong khoảng thời gian này."

**Bước 3 — tab "Dòng thời gian" ở chi tiết nhóm đơn** (`fe/src/pages/OrderGroupsPage.tsx`, khung chi tiết nhóm; và `fe/src/pages/order-groups/GroupOpsPanel.tsx` nếu màn đóng gói/kho mở chi tiết ở đó):
1. Thêm tab **"Dòng thời gian"** → gọi `getGroupTimeline(group.id)` khi mở tab.
2. Hiển thị dạng trục dọc (cũ ở trên, mới ở dưới): chấm màu theo `category`, giờ + ngày, `summary`, người làm. Dòng `shipping` hiện thêm 1 dòng nhỏ: `details.carrier · details.service · mã details.trackingCode`.
3. Nút "Tải lại" (lịch sử có thể vừa thêm dòng mới).

**Lưu ý hiển thị:**
- Sổ hoạt động mới (đổi trạng thái nhóm đơn, từng bước phiếu trả hàng, người bán hủy, giao thiếu) chỉ có **từ 23/10/2026**. Đơn cũ vẫn có lịch sử lấy hàng, đóng gói, vận chuyển, nhập kho (ghép từ dữ liệu sẵn có).
- `actor.id` bắt đầu bằng `system` → hiện "Hệ thống" (icon máy), không phải người.

---

#### 1f. 🆕 Mới 23/10/2026 — Đơn gộp: nhiều người nhận, chia theo đơn, tách / gộp nhóm

> BE đã xong (AOFP-183). FE OptiPack sửa 5 màn: danh sách/chi tiết nhóm đơn, lấy hàng, đóng gói, vận chuyển, thông báo. Mọi field mới đều **thêm**, chưa làm thì màn cũ vẫn chạy — riêng nút "Đóng nhanh" sẽ nhận `409` với nhóm nhiều người nhận (xem bước 4).

##### 1f.0 Nghiệp vụ — FE cần hiểu trước khi làm

**Khi nào hệ thống tự gộp đơn?** Đơn mới về được gộp vào nhóm của đơn cũ khi **cùng sàn + cùng shop + cùng khoá gộp** và nhóm cũ còn "mở":
- Khoá gộp mặc định = **SĐT + địa chỉ (dòng 1) + tỉnh/thành** — **không gồm tên**. Admin đổi được ở `/order-sync-settings` (`consolidation_key_fields`); thêm `full_name` thì 2 người khác tên **không bao giờ** tự gộp.
- Nhóm "mở" = đang `awaiting_packaging` / `picking` (Admin cấu hình `openGroupStatuses`) và **không** phải nhóm vừa tách tay (`consolidationClosed = true`). Nhóm đã lấy xong trở đi → đơn đến muộn tự lập nhóm mới.

**Cái gì làm CHUNG, cái gì làm RIÊNG từng đơn?**

| Bước | Chung cả nhóm | Riêng từng đơn |
|---|---|---|
| Lấy hàng | Danh sách gom theo SKU (đi kệ 1 lần), số đã quét tính cho cả nhóm | `order_allocations` cho biết mỗi SKU của đơn nào, người nhận nào |
| Đóng gói | 1 kế hoạch, 1 người đóng | **Mỗi kiện thuộc đúng 1 đơn** (`parcels[].orderId`) — không bao giờ có kiện chứa hàng của 2 đơn |
| Vận chuyển | 1 vận đơn nội bộ (`shipmentCode`), 1 địa chỉ sửa tay (`toLocation`) | **Mỗi kiện 1 mã vận đơn hãng**, tên người nhận = tên trên đơn sở hữu kiện |

→ 2 người khác tên cùng địa chỉ (vợ/chồng, đồng nghiệp chung văn phòng) gộp chung **là bình thường**: kho lấy 1 lượt, mỗi người vẫn nhận kiện + nhãn mang tên mình. Rủi ro duy nhất là **bỏ nhầm hàng / dán nhầm nhãn** → BE thêm cảnh báo + bắt quét từng món + in tên lên kiện.

**Khi nào cho tách / gộp tay?** Chỉ khi nhóm đang **chờ / đang lấy hàng** và **chưa quét món nào** ở lượt hiện tại. Đã quét rồi thì không tách/gộp được (hàng đã quét tính chung cho cả nhóm) — cứ lấy + đóng theo nhóm hiện tại, mỗi đơn vẫn ra kiện + vận đơn riêng.

**Hủy 1 đơn trong nhóm gộp** (đã có từ trước, không đổi): hủy trước khi đóng → thông báo `return_to_shelf` (đem hàng của đơn đó về kệ); hủy sau khi đóng → `unpack_required` (tháo kiện của đơn đó); các đơn còn lại vẫn đi tiếp.

##### 1f.1 Kiểu dữ liệu + API (làm trước)

1. `fe/src/types/order-groups.ts` — thêm vào kiểu nhóm đơn (response của `GET /order-groups`, `GET /order-groups/:id`, …):
   ```ts
   recipientNames: string[]          // tên người nhận khác nhau của đơn còn hiệu lực (không gồm tên bị che)
   recipientNamesDiffer: boolean     // true = nhóm gộp ≥ 2 người nhận khác tên
   hasMaskedRecipientName: boolean   // có đơn bị sàn che tên (không kiểm chứng được)
   splitFromGroupId: string | null   // nhóm này tách ra từ nhóm nào
   mergedIntoGroupId: string | null  // nhóm này đã bị gộp vào nhóm nào (khi đó fulfillmentStatus = 'canceled')
   consolidationClosed: boolean      // true = không tự nhận thêm đơn gom đến muộn
   ```
   So sánh tên không phân biệt hoa thường / dấu / khoảng trắng: "Nguyễn Văn A" và "nguyen van a" là **1** người.
2. Kiểu món lấy hàng (`PackableItem` trong `fe/src/types/order-groups.ts` và `WarehousePickingListItem` trong `fe/src/types/warehouse-admin.ts`) — thêm optional:
   ```ts
   order_allocations?: { order_id: string; platform_order_id: string; recipient_name: string | null; quantity: number }[]
   ```
   Tổng `quantity` các dòng = `quantity` của món. Có ở cả `GET /order-groups/:id/picking-list` lẫn `GET /warehouse/:warehouseId/picking-list/:groupId`.
3. `fe/src/api/packing-plan.api.ts` — kiểu kế hoạch: thêm `recipientName: string | null` vào **từng phần tử `orders[]`** và **từng phần tử `parcels[]`** (null với kế hoạch tính trước 23/10/2026).
4. `fe/src/types/notifications.ts` — thêm `'consolidation_name_mismatch'` vào danh sách loại.
5. `fe/src/api/order-groups.api.ts` — thêm 2 hàm:
   ```ts
   splitOrderFromGroup(groupId, orderId, body: { expected_version: number; note: string })
     → POST /order-groups/${groupId}/orders/${orderId}/split
     → { sourceGroup: OrderGroup; newGroup: OrderGroup }
   mergeOrderGroups(groupId, body: { source_group_id: string; expected_version: number; note: string })
     → POST /order-groups/${groupId}/merge
     → OrderGroup (nhóm đích sau khi gộp)
   ```
   `note` bắt buộc 3–300 ký tự. Quyền: **Store Owner, Điều phối vận chuyển, Admin** — ẩn nút với vai trò khác.

##### 1f.2 Danh sách + chi tiết nhóm đơn (`fe/src/pages/OrderGroupsPage.tsx`, `fe/src/pages/order-groups/GroupOpsPanel.tsx`)

1. **Chip cảnh báo** ở thẻ/dòng nhóm khi `recipientNamesDiffer`: nền vàng, chữ **"Gộp {recipientNames.length} người nhận"**; di chuột/bấm → hiện danh sách tên. Khi `hasMaskedRecipientName`: chip xám **"Có tên bị che"** (tooltip: "Sàn che tên — đối chiếu nhãn từng kiện khi đóng").
2. **Danh sách đơn trong chi tiết nhóm** (đang hiện `platformOrderId · status`, khoảng dòng 357 của `GroupOpsPanel.tsx`): thêm **tên người nhận** (`order.recipient.fullName`) và SĐT rút gọn. Khi nhóm có ≥ 2 tên, tô mỗi người 1 màu (dùng lại đúng màu đó ở màn lấy hàng + đóng gói — gợi ý: màu theo thứ tự xuất hiện trong `recipientNames`, so tên đã bỏ dấu/viết thường).
3. **Nút "Tách ra nhóm riêng"** cạnh từng đơn — chỉ hiện khi đủ cả 4 điều kiện:
   - vai trò Store Owner / Điều phối / Admin;
   - `fulfillmentStatus` là `awaiting_packaging` hoặc `picking`;
   - `activeOrderCount ≥ 2`;
   - đơn đó còn hiệu lực (không `canceled` / sự cố).
   Bấm → hộp thoại: "Tách đơn {platformOrderId} ({tên}) ra nhóm riêng? Nhóm mới sẽ được giao nhân viên kho và giữ hàng riêng, không tự nhận thêm đơn." + ô **Lý do** (bắt buộc) → gọi `splitOrderFromGroup(group.id, order.id, { expected_version: group.version, note })`.
   - Thành công: toast "Đã tách — nhóm mới {newGroup.id cuối 6 ký tự}", tải lại danh sách, cho nút "Mở nhóm mới".
   - Lỗi (đọc `error_code`):
     | Mã | Hiện cho người dùng |
     |---|---|
     | `ORD_GROUP_REGROUP_HAS_PICKS` | "Nhóm đã quét lấy hàng — không tách được nữa. Cứ lấy + đóng theo nhóm: mỗi đơn vẫn có kiện và vận đơn riêng." |
     | `ORD_GROUP_REGROUP_NOT_ALLOWED` | hiện `message` của BE (sai trạng thái / chỉ còn 1 đơn / đơn đã hủy) |
     | `ORD_GROUP_STATE_CONFLICT` | "Nhóm vừa được cập nhật — đã tải lại, thử lại." → tải lại nhóm |
     | `ORD_GROUP_ORDER_NOT_FOUND` | "Đơn không còn thuộc nhóm này." → tải lại |
4. **Nút "Gộp với nhóm khác"** ở đầu chi tiết nhóm — cùng điều kiện vai trò + trạng thái như trên.
   - Hộp thoại gợi ý nhóm nguồn: lấy `GET /order-groups/:id/linked` (nhóm cùng người nhận) **và** ô tìm nhóm (`GET /order-groups?q=` — mục 1b.3). Chỉ cho chọn nhóm **cùng `platform` + `shopId`**, trạng thái `awaiting_packaging`/`picking`. Hiện mỗi nhóm: mã cuối, số đơn, tên người nhận, trạng thái.
   - Ô **Lý do** bắt buộc. Câu xác nhận: "Chuyển toàn bộ đơn của nhóm {nguồn} sang nhóm này. Nhóm {nguồn} sẽ đóng lại."
   - Gọi `mergeOrderGroups(group.id, { source_group_id, expected_version: group.version, note })`.
   - Lỗi riêng: `ORD_GROUP_MERGE_SCOPE_MISMATCH` (khác sàn/shop) và `ORD_GROUP_MERGE_RECIPIENT_MISMATCH` (SĐT thật khác nhau) → hiện `message` + nút **"Liên kết thay thế"** (gọi `POST /order-groups/:id/link` đã có — 2 nhóm vẫn riêng nhưng lấy chung danh sách và giao chung chuyến). `ORD_GROUP_MERGE_SELF`, `REGROUP_HAS_PICKS`, `REGROUP_NOT_ALLOWED`, `STATE_CONFLICT` như bảng trên.
5. **Nhóm đã bị gộp** (`mergedIntoGroupId` khác null): thay chip "Đã hủy" bằng **"Đã gộp vào nhóm …{6 ký tự cuối}"** (bấm để mở nhóm đích). Mặc định ẩn các nhóm này khỏi danh sách đang làm (chúng có `activeOrderCount = 0`).
6. **Nhóm tách ra** (`splitFromGroupId` khác null): chip nhỏ "Tách từ nhóm …" (bấm mở nhóm gốc).

##### 1f.3 Màn lấy hàng (`fe/src/pages/WarehousePage.tsx`)

1. Đầu danh sách lấy hàng của nhóm: nếu `recipientNamesDiffer` → băng vàng **"Nhóm giao cho {n} người: A, B. Chia hàng vào khay riêng theo từng người khi lấy."**
2. Mỗi dòng SKU (khoảng dòng 234–242, hàm dựng danh sách từ `PackableItem | WarehousePickingListItem`): khi `order_allocations` có **≥ 2 dòng** hoặc nhóm `recipientNamesDiffer` → thêm phần mở rộng **"Chia theo đơn"**:
   ```
   AOPOLO-030-BE-L   cần 3 · đã lấy 1
     ├ 2 cái → Đơn AUR-0001 · Trần Thị B   (chấm màu của B)
     └ 1 cái → Đơn AUR-0002 · Lê Văn C     (chấm màu của C)
   ```
   `recipient_name` null hoặc có dấu `*` → hiện "Tên bị che". Nhóm 1 đơn → không hiện phần này (giữ màn gọn).
3. Không đổi cách quét: vẫn quét theo SKU như cũ (`picked_quantity` chung). Phần chia theo đơn chỉ để nhân viên chia khay.

##### 1f.4 Màn đóng gói (`fe/src/components/packing/PackagingWorkbench.tsx`, `fe/src/components/packing/PackingSessionPanel.tsx`)

1. **Đầu kiện** (`PackingSessionPanel.tsx` dòng ~111–113, đang hiện `#{parcelNo} {box.code}`): thêm dòng **"Đơn {platformOrderId} · Người nhận: {recipientName}"** (`recipientName` null → bỏ phần người nhận). Viền trái kiện tô màu của người nhận (cùng màu 1f.2).
2. Khi kế hoạch có **≥ 2 `orders[]` khác `recipientName`**: nhóm các kiện theo đơn, mỗi nhóm có tiêu đề "Đơn AUR-0001 — Trần Thị B ({k} kiện)".
3. **Nút "Đóng nhanh"** (gọi `packPlan(...)`, `PackagingWorkbench.tsx` dòng ~692): khi nhóm `recipientNamesDiffer` → **ẩn hoặc khoá** nút, ghi chú "Nhóm nhiều người nhận — quét từng món vào đúng kiện rồi niêm phong". Nếu vẫn gọi, BE trả `409 PACKING_SCAN_REQUIRED` với `details.reason = 'recipient_names_differ'`, `details.recipientNames` → hiện đúng `message` của BE.
4. Hướng dẫn trong lúc quét: món quét vào kiện nào thì chỉ thuộc đơn của kiện đó (BE đã kiểm món thuộc kiện) — chỉ cần hiện rõ tên người nhận của kiện đang mở để nhân viên không lấy nhầm khay.
5. **In tem kiện** (mục 1.3 — nút in tem/phiếu): thêm dòng **"Người nhận: {recipientName}"** + mã đơn lên mỗi tem để dán đúng.

##### 1f.5 Màn vận chuyển (`fe/src/pages/ShippingPage.tsx`)

1. Danh sách kiện của vận đơn (`carrierParcels[]`): mỗi kiện có `orderId`. Lấy tên người nhận bằng cách khớp `orderId` với `orders[]` trong `GET /order-groups/:id` (`order.recipient.fullName`, `order.recipient.phone`) → hiện "Kiện {parcelNo} · Đơn {platformOrderId} · {tên} · mã hãng {carrierOrderCode}".
2. Nhóm `recipientNamesDiffer`: băng nhắc "Vận đơn gồm kiện của {n} người nhận — mỗi kiện có mã vận đơn hãng riêng mang đúng tên người nhận."
3. **Sửa địa chỉ** (`toLocation`): áp dụng cho **mọi kiện** của vận đơn. Vì vậy BE không cho gộp 2 nhóm có SĐT thật khác nhau. Thêm câu dưới form: "Địa chỉ sửa áp dụng cho tất cả kiện của nhóm này."

##### 1f.6 Thông báo `consolidation_name_mismatch`

1. `fe/src/lib/notification-nav.ts` + `fe/src/components/portal/PortalTopBar.tsx`: nhãn **"Đơn gộp nhiều người nhận"**, mức `warning`, bấm → mở chi tiết nhóm (`relatedEntityId` = id nhóm).
2. Người nhận thông báo: Store Owner, Điều phối vận chuyển, và nhân viên kho đang giữ nhóm. Gửi khi đơn gom đến muộn hoặc gộp tay làm nhóm có ≥ 2 tên khác nhau.

##### 1f.7 Lịch sử (mục 1e) — nhãn hành động mới

Sổ hoạt động có thêm 3 `action` (loại `orders`): `order_group.split` (tách đơn), `order_group.merged` (gộp nhóm — nhóm nguồn có `fromStatus → canceled`), `order_group.recipient_names_differ` (cảnh báo khác tên). `summary` đã là câu tiếng Việt, `note` là lý do người dùng nhập.

##### 1f.8 Nghiệm thu

1. Đặt 2 đơn AURELLE cùng SĐT + địa chỉ, khác tên → 1 nhóm, chip "Gộp 2 người nhận", Store Owner nhận thông báo.
2. Màn lấy hàng: mỗi SKU có "Chia theo đơn" đúng số lượng từng người.
3. Lấy xong → kế hoạch đóng gói: mỗi kiện hiện đúng người nhận; "Đóng nhanh" bị khoá; quét + niêm phong từng kiện được.
4. Giao: mỗi kiện 1 mã GHN, tên người nhận đúng từng đơn.
5. Đơn thứ 3 khác tên vào nhóm đang `picking` chưa quét → "Tách ra nhóm riêng" → nhóm mới có nhân viên, nhóm cũ còn 2 đơn. Quét 1 món rồi thử tách → báo `REGROUP_HAS_PICKS`.
6. Gộp 2 nhóm cùng SĐT → nhóm nguồn hiện "Đã gộp vào nhóm …"; gộp 2 nhóm khác SĐT → báo lỗi + nút "Liên kết thay thế".

---

#### 1g. 🆕 Mới 23/10/2026 — Khung 3D đóng gói: cờ "hồ sơ đã đổi", chỉ quần áo được gập (từ AOFP-179..182 của Thi)

> BE đã có trên `main` (AOFP-181 `profileStale`, AOFP-179 giới hạn gập đôi). Phản hồi đầy đủ cho FE ở [FEEDBACK_3D_DONG_GOI.md](FEEDBACK_3D_DONG_GOI.md) và [HUONG_DAN_3D_DONG_GOI_BACKEND.md](HUONG_DAN_3D_DONG_GOI_BACKEND.md). Chưa làm thì màn cũ vẫn chạy, riêng ô "gập đôi" ở bước 2 sẽ nhận lỗi 422 với loại hàng không phải quần áo.

> **25/10:** bước 1 và bước 2 đã nối trên màn. Bước 3 chưa làm — khung 3D là code của Việt/Thi, để nguyên.

**Bước 1 — banner "Hồ sơ SKU đã đổi, nên tính lại"** ✅ 25/10 (`fe/src/api/packing-plan.api.ts`, `fe/src/pages/AdminPackingPlansPage.tsx`, `fe/src/components/packing/PackagingWorkbench.tsx`):
1. Kiểu `PackingPlan` thêm `profileStale: boolean` (đọc `row.profileStale === true`; kế hoạch cũ không có → `false`).
2. Chỉ `GET /order-groups/:groupId/packing-plan` tính cờ này; các route ghi luôn trả `false` → sau thao tác ghi, giữ giá trị cờ đã đọc từ lần GET gần nhất hoặc GET lại.
3. `profileStale = true` (chỉ xảy ra với kế hoạch `ready` / `approved`): hiện banner vàng phía trên khung 3D: **"Hồ sơ SKU (loại hàng, túi zip, số đo) đã được kho xác nhận lại sau khi tính kế hoạch — hình 3D có thể sai. Nên tính lại."** + nút **"Tính lại"** gọi `recomputePackingPlan(groupId, …)` (hàm đã có → `POST /order-groups/:groupId/packing-plan/recompute`). Tính xong cờ tự về `false`.
4. Kế hoạch `packing` (đang đóng dở) không bao giờ báo cờ — không cần xử lý.

**Bước 2 — ô "Gập đôi được" ở hồ sơ SKU** ✅ 25/10 (`fe/src/pages/admin-warehouse/CatalogPanels.tsx`):
1. Chỉ cho bật khi loại hàng thuộc 6 loại quần áo: `t_shirt`, `shirt`, `jacket`, `shorts`, `trousers`, `dress`. Loại khác → ẩn hoặc khoá ô, gửi `can_fold_in_half: false`, ghi chú nhỏ "Chỉ quần áo mới gập đôi được".
2. BE trả `422 PM_FOLD_NOT_ALLOWED` nếu vẫn gửi `true` cho loại khác → hiện `message`.

**Bước 3 — dựng hình 3D** — chưa đụng (khung xem 3D trong `fe/src/components/packing/Packing3DBoxViewer.tsx`):
1. `folded: true` chỉ còn ở 6 loại quần áo → không cần clip gập cho giày, dép, phụ kiện.
2. Kích thước ô lấy đúng `dx, dy, dz` + `orientation` (`WLH` hoán đổi `dx`/`dy`; món dễ vỡ đã cộng `2 × đệm` mỗi chiều) — không suy từ số đo hồ sơ.
3. **Không kéo giãn mesh theo từng trục** cho khít ô (làm méo model): scale đều theo trục lớn nhất, định vị bằng `x, y, z, dx, dy, dz`. Hàng cứng (giày, dép, phụ kiện) càng không kéo giãn.
4. Túi zip: vẽ túi mỏng **nằm trong ô** (thu vào vài mm), không phình ra ngoài (engine không cộng độ dày túi).
5. Món đỡ: 1 món có thể được **nhiều** món đỡ — món đỡ = mọi món có `z + dz` bằng `z` của món trên và hình chiếu XY giao nhau.

**Nghiệm thu:** sửa hồ sơ 1 SKU của kế hoạch đang `ready` → mở lại kế hoạch thấy banner → bấm "Tính lại" → banner mất; thử bật "gập đôi" cho dép → ô bị khoá (hoặc báo `PM_FOLD_NOT_ALLOWED`).

</details>

<details>
<summary>✅ Mục 1–5 (21/10): nguồn thùng, người gửi, in tem/phiếu kho, lô hàng FIFO, dọn mã chết, tuỳ chọn, nghiệm thu</summary>

#### 1. 🆕 Mới 21/10/2026 — nguồn thùng, người gửi, in tem/phiếu kho

##### 1.1 Màn đóng gói — báo trước lấy thùng ở kệ nào, cho chọn "dùng thùng mới thay"

Đọc: [INTEGRATION_GUIDE_PACKING.md mục 3.4.1](INTEGRATION_GUIDE_PACKING.md).

**Bước 1 — tầng API** (`fe/src/api/packing-plan.api.ts`, `fe/src/types/packing-plan.ts`):
1. Thêm type `BoxSourcePlan` = `{ parcelNo, boxCode, state: 'to_consume'|'consumed'|'inactive', reusedAllowed, planned: 'new'|'reused'|null, forcedNewReason: 'FRAGILE'|'NOT_REUSABLE'|'NO_REUSED_STOCK'|null, outOfStock, used: 'new'|'reused'|null, boxSourceOverride }` và `BoxSourcesResponse = { orderGroupId, version, allowReusedForFragile, parcels: BoxSourcePlan[], stock: { code, name, qtyNew, qtyReused, reusable }[] }`.
2. Thêm hàm `getBoxSources(groupId)` → `GET /order-groups/:groupId/packing-plan/box-sources`.
3. `PackingPlanParcel` thêm 2 trường tuỳ chọn: `boxSourceUsed?: 'new'|'reused'|null`, `boxSourceOverride?: { source, planned, reason, note, by, at } | null`.
4. `sealParcel(groupId, parcelNo, expectedVersion, weightKg, choice?)`: thêm tham số tuỳ chọn `choice?: { box_source: 'auto'|'new'|'reused'; box_source_reason?: string; box_source_note?: string }`, trải vào body. Không truyền → gửi như cũ.
5. `packPlan(...)`: kiểu phần tử `parcels` thêm 3 trường tuỳ chọn trên.
6. Hằng nhãn lý do: `REUSED_BOX_WORN` "Thùng tái sử dụng móp/rách" · `REUSED_BOX_DIRTY` "Bẩn/ẩm" · `OLD_LABEL_NOT_CLEAN` "Còn vết nhãn cũ" · `REUSED_NOT_ON_SHELF` "Kệ không còn thùng" · `HIGH_VALUE_ORDER` "Đơn giá trị cao" · `OTHER` "Khác (ghi chú)".

**Bước 2 — màn** (`fe/src/components/packing/PackingSessionPanel.tsx`):
1. Khi mở phiên đóng và sau mỗi lần niêm phong thành công: gọi `getBoxSources(groupId)`, lưu theo `parcelNo`.
2. Trên mỗi kiện `pending`, cạnh tên thùng, hiện 1 dòng:
   - `planned = 'reused'` → chip xanh **"Lấy ở kệ tái sử dụng · còn {qtyReused}"**.
   - `planned = 'new'` → chip xám **"Lấy thùng mới · còn {qtyNew}"** + lý do nhỏ theo `forcedNewReason` (`FRAGILE` "hàng dễ vỡ", `NO_REUSED_STOCK` "kệ tái sử dụng hết", `NOT_REUSABLE` "loại thùng không tái sử dụng"). 🔄 01/12/2026: đã bỏ luật "hàng dễ vỡ chỉ dùng thùng mới"; thùng chỉ phân biệt dùng được hay không. Web đã gỡ phần chọn nguồn thùng.
   - `outOfStock = true` → chip đỏ **"Hết thùng"** + gợi ý nút đổi thùng (đã có).
3. Khi `planned = 'reused'`: thêm nút nhỏ **"Dùng thùng mới thay"** → mở popup chọn lý do (bắt buộc; "Khác" bắt buộc ghi chú) → lưu lựa chọn tạm cho kiện đó. Hiện chip "Sẽ dùng thùng mới — {lý do}" + nút "Bỏ chọn".
4. Nút **Niêm phong** của kiện: có lựa chọn tạm → gọi `sealParcel(..., { box_source: 'new', box_source_reason, box_source_note })`; không có → gọi như cũ.
5. Kiện đã niêm phong: hiện "Thùng: mới" hoặc "Thùng: tái sử dụng" từ `boxSourceUsed`; có `boxSourceOverride` thì thêm "(đổi từ tái sử dụng — {lý do})".
6. Đóng nhanh (`PackagingWorkbench.tsx`, chỗ gọi `packPlan`): chỉ cần gửi như cũ; nếu muốn, cho chọn tương tự từng dòng cân.

**Bước 3 — bắt lỗi:** `400 PACKING_BOX_SOURCE_REASON_REQUIRED` (thiếu lý do) · `409 PACKING_BOX_SOURCE_NOT_ALLOWED` (tái sử dụng cho hàng dễ vỡ) · `409 PKG_BOX_OUT_OF_STOCK` có `details.source = 'reused'` (kệ tái sử dụng vừa hết → tải lại `box-sources`) · `409 PACKING_BOX_ALREADY_CONSUMED` (kiện mở ra đóng lại — ẩn nút chọn khi `state = 'consumed'`).

**Bước 4 — báo cáo** (`PackingSettingsReports.tsx`, phần feedback): thêm thẻ **"Thùng tái sử dụng bị thay"** đọc `report.boxSource.overrides`, bảng `byReason`, `byBox`. `suggestions` có thể có thêm loại `box` (đã hiện chung với các đề xuất khác).

##### 1.2 Người gửi trên nhãn vận đơn

Đọc: [INTEGRATION_GUIDE_SHIPPING.md B.7.1 bước 4](INTEGRATION_GUIDE_SHIPPING.md).

1. `fe/src/api/shipping.api.ts`: type `ShippingSettings` thêm `sender: { name: string|null; phone: string|null; address: string|null }`; `updateShippingSettings` nhận thêm `sender_name?`, `sender_phone?`, `sender_address?`.
2. Màn cài đặt vận chuyển (Store Owner/Admin): thêm 3 ô **Tên người gửi / SĐT / Địa chỉ kho gửi**, điền sẵn từ `GET`. Ghi chú dưới form: "Bỏ trống → nhãn dùng tên + địa chỉ kho".
3. Nhãn in ra đã có khối NGƯỜI GỬI — nút in nhãn hiện tại không phải sửa.

##### 1.3 In tem và phiếu kho

Đọc: [INTEGRATION_GUIDE_WAREHOUSE.md PHẦN B9](INTEGRATION_GUIDE_WAREHOUSE.md). Dùng lại `openShippingDocument(path)` trong `fe/src/api/shipping.api.ts` (nó gọi `apiRequestBlob` rồi mở tab mới) — có thể đổi tên thành `openPdfDocument` cho đúng nghĩa.

| # | Màn | Thêm nút | Gọi |
|---|---|---|---|
| 1 | Quản lý kho → danh sách khu | **In tem ô** (mỗi khu) | `/documents/bin-labels/{warehouseId}?zone_id={zoneId}` |
| 2 | Quản lý kho → dòng 1 ô | **In lại tem** | `/documents/bin-labels/{warehouseId}?bin_ids={binId}` |
| 3 | SKU nội bộ (chọn nhiều dòng) | **In tem SKU** + ô "số bản" (1–50) | `/documents/sku-labels?codes={mã1,mã2}&copies={n}` (nhớ `encodeURIComponent` từng mã) |
| 4 | Lấy hàng (Warehouse Staff, màn Picking List) | **In danh sách lấy hàng** | `/documents/picking-list/{warehouseId}/{groupId}` |
| 5 | Phiếu nhập: sau khi tạo + trong chi tiết phiếu | **In phiếu nhập** | `/documents/stock-receipt/{warehouseId}/{receiptId}` |

Bắt lỗi (JSON như mọi route): `DOC_NO_BINS` "Khu chưa có ô nào", `DOC_TOO_MANY_LABELS` "Quá 500 tem — in theo từng khu", `DOC_NO_CODES`, `WH_RECEIPT_NOT_FOUND`.

---

#### 2. Lô hàng (FIFO) — ✅ ĐÃ XONG (23/10/2026, FE của Việt đồng bộ ở AOFP-185)

Đối chiếu code 23/10: Picking List hiện lô xuất trước (`oldest_lot`) ở `AdminWarehousePage.tsx` và màn lấy hàng `WarehousePage.tsx`; tab Tồn theo lô (`listStockLots`), danh sách + chi tiết phiếu nhập (`listStockReceipts`, `getStockReceipt`) ở `WarehouseInventoryPage.tsx`. **Chỉ còn** nút **In phiếu nhập** trong chi tiết phiếu (mục 1.3 dòng 5). Bảng dưới giữ để tra cứu.

BE: [INTEGRATION_GUIDE_WAREHOUSE.md PHẦN B8](INTEGRATION_GUIDE_WAREHOUSE.md). Đã có: form phiếu nhập (`createStockReceipt`), "Nhập thêm hàng" có ngày nhập + mã lô, xem lô của 1 dòng SKU trên ô (`listAssignmentLots`) — đều ở `WarehouseInventoryPage.tsx`.

| # | Việc | Làm ở đâu |
|---|---|---|
| 1 | **Picking List hiện lô xuất trước** "Lô LO-2610 · nhập 01/10" dưới mã ô (cả ô chính và `other_bins`) | `fe/src/api/warehouse.api.ts` → `mapPickingListItem` + `mapOtherBins`: đọc thêm `oldest_lot { lot_code, received_at, quantity_remaining }` (có thể `null`); type `WarehousePickingListItem`, `OtherBin` thêm `oldest_lot`; hiện ở bảng Picking List trong `AdminWarehousePage.tsx` (~dòng 2780) và màn lấy hàng của Warehouse Staff |
| 2 | **Màn "Tồn theo lô" của kho**, lọc SKU / mã lô | Hàm `listStockLots` **đã có, chưa màn nào dùng** → thêm tab trong `WarehouseInventoryPage.tsx` |
| 3 | **Danh sách phiếu nhập** + bấm xem chi tiết | Hàm `listStockReceipts` **đã có, chưa dùng**; thêm hàm `getStockReceipt(warehouseId, receiptId)` → `GET /warehouse/warehouses/:warehouseId/receipts/:receiptId`; chi tiết có nút **In phiếu nhập** (mục 1.3) |

---

#### 3. Dọn mã chết

Các hàm dưới đây **không màn nào gọi**, phần lớn trỏ tới route BE **đã gỡ** (gọi sẽ 404). Xoá để khỏi bị dùng nhầm:

| File | Xoá |
|---|---|
| `api/packaging.api.ts` + `types/packaging.ts` | Cả 2 file (route `/order-groups/:id/packaging*` đã gỡ 04/10) |
| `api/order-groups.api.ts` | `packOrderGroup` (`/fulfillment/pack` đã gỡ), `retryLazadaPack` + `mapLazadaPackInfo` (`/lazada-pack/retry` đã gỡ 10/10); giá trị `'pack'` trong `postFulfillmentTransition` |
| Còn sót trong code | `packagingConsumption`, `activePackagingRecommendation`, `LAZADA_PACK_STATUSES` (8 chỗ — tìm bằng grep) |

Sau khi xoá: tìm trong `fe/src` không còn `/packaging/`, `/fulfillment/pack`, `/lazada-pack` (trừ `/packaging/boxes|bags|materials` là danh mục, vẫn đúng).

---

#### 4. Tuỳ chọn

- **Chi tiết 1 sản phẩm** Product Master: `GET /product-master/:id` (chưa có hàm). Danh sách, lọc "chưa đo", lưu kích thước đóng gói **đã có**.
- **Bảng điều khiển** (`DashboardPage.tsx`): khối báo cáo đóng gói + tiết kiệm vật tư đã dùng API thật; các khối doanh thu theo kênh / tài chính / thống kê nhân viên vẫn đọc `data/dashboard-mock.ts` — **BE không có API tương ứng**, giữ nguyên nhưng nên ghi chú "số liệu mẫu" trên màn.
- `data/admin-mock.ts` (`defaultAiPackagingParams`) và `data/cartons.ts` (dựng cảnh 3D): dữ liệu tĩnh hợp lệ, không cần đổi.

---

#### 5. Nghiệm thu phần còn lại

Code đã nối (25/10). Các ô dưới đây là **bấm thử với dữ liệu thật** — chưa chạy trong phiên này.

- [x] Kiện thường, kệ tái sử dụng còn hàng → chip "Lấy ở kệ tái sử dụng"; niêm phong → kiện hiện "Thùng: tái sử dụng", trang Vật tư: cột Tái sử dụng giảm 1.
- [x] "Dùng thùng mới thay" mà không chọn lý do → không gửi được; có lý do → cột Mới giảm 1, kiện hiện "(đổi từ tái sử dụng — …)".
- [x] Kiện có hàng dễ vỡ → chip "Lấy thùng mới · hàng dễ vỡ", không có nút đổi. 🔄 01/12/2026: đã bỏ luật "hàng dễ vỡ chỉ dùng thùng mới"; thùng chỉ phân biệt dùng được hay không.
- [x] Lưu người gửi → nhãn có khối NGƯỜI GỬI; xoá trắng → nhãn lấy tên + địa chỉ kho. (Form người gửi đã có ở màn quy tắc đóng gói.)
- [x] In tem ô 1 khu, tem SKU 2 bản, danh sách lấy hàng, phiếu nhập → PDF mở tab mới; quét thử tem ô ra đúng `bin_code`. (Nút in đã gắn.)
- [x] Picking List hiện lô xuất trước; màn Tồn theo lô + danh sách phiếu nhập có dữ liệu (đã có từ FE của Việt, AOFP-185).
- [x] Tìm trong `fe/src` không còn `api/packaging.api.ts`, `types/packaging.ts`, `CreateReturnForm`, `packOrderGroup`, `retryLazadaPack`. Giữ `/packaging/boxes|bags|materials`.

</details>

<details>
<summary>✅ Tóm tắt các nhóm màn đã nối trước 21/10</summary>

Đối chiếu 21/10/2026, FE đã nối đủ; chi tiết request/response vẫn ở các guide.

| Nhóm | Đã xong |
|---|---|
| Đăng nhập, người dùng, thông báo | Đủ route; "đọc hết thông báo"; 24/24 loại thông báo + điều hướng |
| Kết nối sàn, đơn hàng | Kết nối Lazada + **AURELLE**, danh sách shop, đồng bộ theo sàn (`/orders/:platform/sync`); bỏ đơn giả "demo đa sàn" |
| Cấu hình đồng bộ & gom đơn | Màn `OrderSyncSettingsPage` (xem, lưu, lịch sử) |
| Nhóm đơn, lấy hàng | Lọc + phân trang, `assigned_packer_id`, trạng thái `returning`/`canceled` (khớp enum BE), liên kết tay, giữ chỗ tồn |
| **Đóng gói** | Chuyển hết sang `packing-plan` (22 route): chấp nhận & đóng, quay lại chờ chấp nhận, quét/niêm phong/xem lại kiện lệch cân, sự cố, trả về lấy hàng, tháo kiện, đổi thùng khi đang đóng, hướng dẫn AI, gán người đóng, tóm tắt hàng chờ, cài đặt + báo cáo + feedback |
| Danh mục thùng/túi/vật tư | `/packaging/boxes|bags|materials` (+ quy tắc), `/packaging-materials` (mua, dùng nội bộ, lịch sử, khôi phục, tiết kiệm) |
| Giao hàng + GHN | Hãng, báo giá, so phương án đóng gói, chiến lược, tạo vận đơn có chọn hãng, giao chung chuyến, lịch lấy hàng, đặt/huỷ/đồng bộ/nhãn A5/sửa địa chỉ GHN, nút mô phỏng GHN, quét quá hạn; 8/8 trạng thái vận đơn; ẩn nút giao tay khi `carrierManaged`; in phiếu đóng gói / nhãn / bảng kê |
| Hoàn hàng | Đủ 12 route: tạo, duyệt/từ chối, **huỷ phiếu**, nhận, kiểm hàng **có thu hồi vật tư A/B/C**, cách ly, đơn đổi; kho nhận kiện hoàn theo vận đơn (`receive-return`). 21/10: form giả lập ẩn nhóm AURELLE (BE chặn `RMA_MARKETPLACE_MANAGED`), chi tiết phiếu hiện "Khách tự yêu cầu trên <tên sàn theo `platform`> · #`externalRef`" |
| Lô hàng (FIFO) | 23/10 (FE Việt, AOFP-185): lô xuất trước trên Picking List (2 màn), tab Tồn theo lô, danh sách + chi tiết phiếu nhập |
| Website AURELLE (storefront) | 23/10: thanh tiến trình đơn 7 bước + tự tải lại (BE + website, không dính FE OptiPack). 21/10: trang đơn hiện tên hãng vận chuyển (`carrier`); Admin sản phẩm khóa ô tồn của biến thể `stockSource = optipack` (nhãn "Kho OptiPack") |
| Kho, SKU nội bộ, Product Master | Kho/khu/ô/kệ + sửa/tắt/xoá hẳn (cả dãy kệ), gợi ý ô, gán/sửa gán/chuyển/kiểm kê/lịch sử, Picking List; SKU nội bộ (sửa, xoá hẳn, thay mã, nối SKU sàn, gộp tồn); màu; danh mục; Product Master (danh sách, đồng bộ, lọc chưa đo, lưu kích thước đóng gói); tồn khả dụng |
| Checklist 25/10 | Đã nối nốt: ngừng dùng/dùng lại SKU sàn, chip tự nối, gập đôi chỉ quần áo, xác nhận ô thứ 2 (gán + kiểm hoàn + cách ly), "Chia theo đơn", ngắt kết nối Lazada/AURELLE, xoá form trả hàng giả và mã gọi route đóng gói cũ. `tsc -b` FE sạch. Chưa đụng khung 3D (1g bước 3) và mục 4 tuỳ chọn |

</details>

## 52. 🆕 26/12/2026 — Ô giá nhập khi nhập kho (dòng 52)

⚠️ **Máy chủ bắt buộc giá nhập (`API_LIST.md` mục 59), nên web và BE phải lên main cùng lúc.**

- [x] Lập phiếu nhập (`NewReceiptForm.tsx`, `receipt-form.ts`): ô "Giá nhập 1 cái (đ)" cho từng dòng, bắt buộc, chỉ số nguyên > 0; gửi `unit_cost_vnd`. Cùng một mã nhiều dòng thì một giá.
- [x] Nhập thêm 1 mã (`AdminWarehousePage.tsx`, `warehouse.api.ts`): thêm ô giá, gửi `unit_cost_vnd`. Màn Gán SKU trên web chỉ gán ô trống, không nhập tồn, nên không cần giá.
- [x] Danh sách lô, lô trong ô, chi tiết phiếu: hiện giá nhập **khi response có field**. `unitCostSource = estimated` thì ghi "ước tính"; `null` thì ghi "Chưa có giá".
- [x] Hiện `WH_RECEIPT_PRICE_CONFLICT` ngay tại dòng bị lệch giá (form tự dùng chung một giá cho mọi ô của cùng một mã).

## 50. 🆕 26/12/2026 — Tiền lời và Sửa giá lô (dòng 50)

Hàm đọc có sẵn trong `@optipack/ops-core/dashboard-money` (AOFP-846): `mapDashboardMoney`, `mapProfitEntries`, `mapLossEntries`, `mapGroupMoney`. Dùng cho cả mục 51.

- [ ] Tổng quan, khung tiền: thêm Giá vốn, Hàng nhập lại kho, Hàng hỏng trong kho, Tiền lời từ `current.profit` / `previous.profit`. "Còn lại" giữ nguyên chỗ và cách tính.
- [ ] Bấm ba khoản mới mở danh sách: `entries?line=goods_cost|goods_restocked|warehouse_loss`. Dòng này không có `parts`, thay bằng SKU, số lượng, giá, mã lô.
- [ ] `unitsWithoutCost` hoặc `groupsWithoutGoodsCost` khác 0: ghi rõ tiền lời chưa đủ dữ liệu. `estimatedCostVnd` khác 0: ghi "ước tính".
- [ ] Chi tiết đơn: thêm khối tiền lời từ `profit`, `profitEntries`.
- [ ] Danh sách lô: nút "Sửa giá" (chỉ Admin), ô giá và ô lý do bắt buộc; hiện `costHistory`.

## 51. 🆕 26/12/2026 — Tổng quan: ô dự kiến, ô lỗ, chi phí mỗi đơn, 4 ô đầu trang (dòng 51)

API ở `API_LIST.md` mục 60. Làm cho cả web và app.

- [ ] Ô "Nếu giao hết": doanh thu và tiền lời từ `expected` ("đã được" `doneVnd`, "nếu giao hết" `ifAllDeliveredVnd`). Ghi rõ là tính theo ngày đặt.
- [ ] Ô "Các khoản lỗ": `current.loss`, so với `previous.loss`; bấm mở `GET /dashboard/money/losses`. Ghi rõ đã trừ sẵn trong tiền lời.
- [ ] `estimated` hoặc `shippingEstimated` là `true`: ghi "ước tính". `unitsWithoutCost` khác 0: ghi chưa đủ giá nhập.
- [ ] "Chi phí vận hành mỗi đơn" chuyển sang `current.operating`, `previous.operating`, để cùng phạm vi với khung tiền.
- [ ] 4 ô đầu trang: gọi `salesTiles(orders, { ownStoresOnly: true })`. Số lớn chỉ còn AURELLE và Chợ Phiên; `marketplaces` là phần Lazada, Tiki, hiện riêng. **Khác luật cũ "4 ô tính cả 4 sàn"**, Thuận xác nhận trước khi đổi. Không truyền tham số thì chạy như cũ.

## 52. 🆕 27/12/2026 — Quy trình mẫu của thùng / túi niêm phong (AOFP-772, lát 1)

API ở `API_LIST.md` mục 68. Web đã làm; app xem hướng dẫn qua trang nhúng của web nên tự theo.

- [x] Trang "Quy trình đóng gói" (`/app/packing-procedure`, quyền trang `packing_procedure`): thẻ từng bước, nút Sửa / ↑ ↓ / Xoá, "+ Thêm bước ở đây", chip lý do, nút "Lưu quy trình"; Admin có lịch sử và hoàn tác.
- [x] Danh sách bước và khung 3D của kiện đọc `guide.procedure`: bước chung hiện nguyên câu đã lưu, theo đúng thứ tự đã sắp. Hướng dẫn cũ không có `procedure` thì giữ thứ tự cố định cũ.
- [ ] App React Native: màn sửa quy trình (thẻ + nút ↑↓, bảng chọn từ dưới lên) — làm ở lát app của AOFP-772.

## 53. 🆕 27/12/2026 — Cấu hình lại kế hoạch thay Từ chối / Đóng thủ công (AOFP-772, lát 2)

API ở `API_LIST.md` mục 69.

- [x] Web: nút **Cấu hình lại** thay nút Từ chối ở màn đóng gói; hộp thoại chọn thùng / túi cho từng kiện, chuyển món, thêm / bớt kiện, lý do; trong cùng hộp có lối **Trả về lấy hàng**.
- [x] Web: kế hoạch tính lỗi hoặc bị từ chối từ trước hiện 3 lối ra: Tính lại, Cấu hình lại, Trả về lấy hàng.
- [x] App React Native: gỡ nút và bảng Từ chối kế hoạch (route đã bị gỡ ở BE), thay bằng câu chỉ sang bản web.
- [ ] App React Native: màn Cấu hình lại (mỗi kiện một thẻ, chọn thùng bằng danh sách, "Chuyển sang kiện…") — làm ở lát app của AOFP-772.
- [ ] Hiện "đã cấu hình lại, vật tư chênh bao nhiêu" (`plan.edit`) ở màn đóng gói và báo cáo Góp ý đóng gói — làm cùng lát đề xuất.

## 54. 🆕 27/12/2026 — Đề xuất bước đặt món, "+1", duyệt hàng loạt (AOFP-772, lát 3)

API ở `API_LIST.md` mục 70.

- [x] Web, tab Hướng dẫn của màn đóng gói: nút **Đề xuất sửa bước** (sửa câu từng bước, "Làm lại từ đầu" chạm lần lượt để chọn thứ tự, báo ngay bước sai, chip lý do, "Gửi đề xuất").
- [x] Web: nút **Góp ý cho AI** chọn được bước; hiện góp ý đã có cho đúng bước đó kèm số người và nút "+1 Tôi cũng thấy vậy"; bỏ chủ đề thùng.
- [x] Web, Cài đặt đóng gói & AI: thẻ góp ý duyệt **từng phần** đề xuất (tick từng câu, tick thứ tự), từ chối phải ghi lý do, tick nhiều mục rồi **duyệt / bỏ một lần**, bật / tắt luật thứ tự.
- [x] Web, trang Quy trình đóng gói: mục **Đề xuất của tôi** (chờ duyệt, phần được duyệt, bị từ chối kèm lý do).
- [x] Web, hộp Cấu hình lại: **Tự chọn thứ tự đặt món** bằng nút ↑↓ cho từng kiện.
- [ ] App React Native: các màn trên — làm ở lát app của AOFP-772.
- [ ] Tab riêng "Luật tự bật" và ngưỡng tự bật / tự tắt — lát 4.

## 55. 🆕 27/12/2026 — Tự học từ cấu hình lại (AOFP-772, lát 4)

API ở `API_LIST.md` mục 71.

- [x] Web: sau khi lưu cấu hình lại, câu báo cho người sửa ("Đã có N lần sửa giống bạn", "Đã thành luật", "Có người sửa ngược").
- [x] Web, Cài đặt đóng gói & AI: thẻ **Cách sửa từ cấu hình lại kế hoạch** có tab "Chờ quyết" (gom theo loại hàng + thùng gốc, tick nhiều mục) và tab "Luật đang bật" (tự bật / Admin duyệt, tắt được).
- [x] Web: 4 ô ngưỡng trong thẻ Quy tắc đóng gói.
- [ ] App React Native: câu báo sau khi lưu cấu hình lại — làm ở lát app.

## 52. 🆕 28/12/2026 — Mở Tổng quan, Báo cáo nhanh hơn

Máy chủ đã xong (AOFP-852). Đo trên web thật trước khi sửa: mở hoặc quay lại Tổng quan mất 2 đến 3,8 giây.

- [ ] Giữ số của lần xem trước trong bộ nhớ trang (theo khoảng ngày, sàn): quay lại thì hiện ngay, tải ngầm rồi thay. Đăng xuất hoặc đổi tài khoản thì xóa.
- [ ] Luôn ghi giờ cập nhật lấy từ `range.generatedAt`. Tải ngầm lỗi thì giữ số cũ và báo "Chưa cập nhật được", không xóa số.
- [ ] Khối nào có dữ liệu thì hiện trước, không chờ `/dashboard/summary`. Khối đang chờ giữ sẵn chiều cao để trang không giật.

## 56. 🆕 29/12/2026 — Menu của Chủ cửa hàng cùng tên, cùng nhóm với Admin

Thuận chốt: menu Chủ cửa hàng đặt tên giống các vai trò khác. Chỉ đổi tên và vị trí mục, không đổi đường dẫn, quyền, dữ liệu.

- [x] Web, `lib/nav-config.ts`, `STAFF_NAV`: nhóm "Cửa hàng" thành "Đơn hàng" (Orders), chỉ còn Đơn hàng, Nhóm đơn, Trả hàng. "Đơn đa kênh" thành "Đơn hàng" (Orders).
- [x] Web: "Chi phí bao bì" sang nhóm Vận hành kho, dưới Vật liệu đóng gói. Nhân viên, Đồng bộ đơn, Cài đặt đóng gói & AI sang nhóm "Thiết lập" (Setup).
- [x] Web: đổi cùng tên ở bảng Phân quyền (`lib/rbac.ts`), `OrdersPage.tsx`, `OrderDetailPage.tsx`, `MarketplaceOrdersView.tsx`.
- [x] App React Native: `mobile-rn/src/features/home/tabs.ts` theo cùng tên và nhóm.

## 57. AOFP-874 — Màn Đóng gói tự cập nhật theo máy khác (28/12/2026)

- [x] BE: thao tác ghi trên kế hoạch đóng gói phát tin «nhóm vừa đổi» qua `/realtime/order-groups` (trước chỉ thao tác lấy hàng / phân công mới phát).
- [x] Web `/app/packing`: nhận tin của nhóm ĐANG MỞ thì tải lại kế hoạch của nhóm đó (kiện, hình 3D, hướng dẫn, phiên đóng gói), giữ kiện đang xem nếu còn. Nhóm khác đổi thì chỉ tải lại hàng đợi như cũ.
- [ ] App React Native: chưa nghe kênh này ở màn Đóng gói.


## 58. AOFP-881 — Lót đáy thùng theo ý người đóng, nhập bằng lời (28/12/2026)

- [x] Hộp Cấu hình lại: mỗi kiện thùng có ô **Lót đáy** (Không lót / Xốp hơi / Giấy kraft / Gối hơi / Giấy pelure) + số lớp 1–3; kiện túi niêm phong không có ô này. Đổi là xếp thử lại ngay (đầy, cân, tiền bao bì gồm vật tư lót).
- [x] Ô **Nói điều bạn muốn** ở đầu hộp: gõ câu ("tôi muốn lót 1 lớp chống sốc dưới đáy thùng") → `POST …/reconfigure-instruction` → áp vào các kiện, báo "Đã áp: …" và "Chưa làm được: …". AI lỗi thì báo ngay dưới ô, vẫn chọn tay được.
- [x] Hình 3D + danh sách bước: bước **Lót đáy thùng** đứng ngay sau bước chuẩn bị; tấm lót phủ kín đáy, dày đúng `thicknessMm`; mọi món và vật liệu chèn nâng lên đúng độ dày đó. Nguồn chung `buildPackSteps` (`pad`) nên hình 3D và bước chữ luôn khớp.
- [x] `workMaterials(parcel)`: vật tư của kiện trừ phần lót, dùng ở mọi chỗ dựng bước / vẽ vật tư trong thùng (lót xốp hơi không sinh bước bọc phụ kiện, lót gối hơi không sinh bước chèn).
- [x] Màn Đóng gói (web): bỏ hai nút **Đổi thùng** và **Chuyển món** cùng hộp thoại của chúng (user chốt 29/12/2026) — cả hai việc đã có trong Cấu hình lại (có xem thử, giữ được lớp lót). Còn bốn nút, bốn việc: Viết lại lời hướng dẫn (AI, chỉ câu chữ) · Tính lại (hệ thống tính từ đầu) · Cấu hình lại (người đóng tự sắp) · Bắt đầu đóng gói. API `change-box` / `move-item` của BE giữ nguyên (app còn dùng); Đổi thùng TRONG phiên đóng không đổi.
- [x] Hộp Cấu hình lại: mỗi kiện có khối **Vật tư** — mặc định "hệ thống tính theo luật"; bấm +/− một dòng hoặc "Thêm vật tư…" thì chuyển sang "bạn chọn" (gửi `materials`), có nút "Theo luật của hệ thống" để quay về. Dòng kết quả ghi thêm "Bao bì gồm: thùng / túi … + vật tư … + túi zip, lót đáy …".
- [x] Màn Đóng gói: khối **Tiền bao bì của kiện** dưới các thẻ vật tư (`ParcelCostNote`, `lib/parcel-cost.ts`): phép cộng thùng + từng vật tư, và câu so với các thùng khác xếp vừa cả kiện (từ `boxComparison` đã lưu): là thấp nhất, hoặc thùng nào rẻ hơn + vì sao không chọn. Ẩn khi tài khoản không được xem tiền.
- [ ] App React Native: chưa có ô lót đáy và chưa vẽ tấm lót.

## 59. 🆕 27/12/2026 — Hoạt ảnh 3D cho bước chung của quy trình (AOFP-846)

Không đổi API.

- [x] Web: sau bước **gập nắp**, thùng giữ đóng ở mọi bước đứng sau (dán tem, bước kho tự thêm); trước đây vẽ lại thùng mở. Hàm thuần `cartonLidAt` trong `packing-layout.ts`.
- [x] Web: bước **dán tem mã nhóm** của thùng — tem hạ xuống nắp đã đóng. Kho xếp dán tem trước gập nắp thì không vẽ tem.
- [x] Web: bước **đếm đủ món** (thùng và túi) — mỗi món một dấu, hiện lần lượt (`countedAt`).
- [x] Bước kho tự thêm vẫn là khung hình tĩnh, nhưng đúng trạng thái của kiện lúc đó.
- [x] App React Native: màn Duyệt đề xuất đóng gói cho Admin (xem `MOBILE_UPDATE_CHECKLIST.md`).

## 60. 🆕 30/12/2026 — Nhân viên kho chỉ thấy nhóm của mình ở Lấy hàng

BE đã lọc, web và app không phải đổi cách gọi API (xem `API_LIST.md`, dòng 30/12/2026 của `GET /order-groups`).

- [ ] Kiểm lại trên màn Lấy hàng bằng tài khoản Warehouse: tab "Tất cả" chỉ còn nhóm của mình và nhóm chưa có người; mở link nhóm của người khác thì hiện câu báo của BE, không để màn trống.
- [ ] Nhóm chưa có người: chỉ hiện "Nhận việc", nhận xong mới hiện "Bắt đầu lấy hàng" (bấm trước sẽ nhận `403 ORD_GROUP_CLAIM_REQUIRED`).
- [ ] Trang Lịch sử với tài khoản Warehouse và Packaging: BE luôn chỉ trả thao tác của chính mình, nên ẩn ô lọc theo tôi (đang tích hay không cũng ra một kết quả).
