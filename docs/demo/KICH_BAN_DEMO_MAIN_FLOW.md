# Kịch bản demo main flow OptiPackAI (bản 10/12/2026)

| | |
|---|---|
| Môi trường | Prod: web `https://optipack.io.vn`, shop Chợ Phiên `https://store.optipack.io.vn`, API `https://api.optipack.io.vn` |
| Thời lượng | ~40 phút (8 phần, mỗi phần ghi số phút) + 5 phút hỏi đáp |
| Luồng | Khách đặt đơn trên shop → OptiPack nhận và gộp đơn → lấy hàng → kế hoạch đóng gói 3D + AI → phiên đóng gói, in phiếu, cân, niêm phong → giao GHN → giao thành công / thất bại → trả hàng, kiểm hàng, thu hồi thùng |
| Thiết bị | Laptop chiếu web; 1 điện thoại Android cài app Flutter (bản đầy đủ) hoặc app React Native |

Mỗi bước ghi: **ai làm → màn hình → bấm gì → thấy gì**, kèm câu nói gợi ý (💬).

---

## 0. Dữ liệu đã chuẩn bị sẵn (đặt lúc 17:20–17:35 ngày 10/12/2026)

Đặt qua web Chợ Phiên đúng đường khách thật đi (đăng nhập khách → giỏ → thanh toán COD), bằng script `docs/demo/place-demo-orders.mjs`. Shop gửi webhook, OptiPack tự nhận đơn, gộp nhóm, giữ tồn và giao việc lấy hàng.

### Khách hàng (tài khoản trên shop Chợ Phiên, mật khẩu chung `Demo@2026`)

| Khách | Email | SĐT | Địa chỉ |
|---|---|---|---|
| Nguyễn Thu Hà | demo.thuha@example.com | 0901234561 | 25 Lê Lợi, Phường Bến Thành, TP.HCM |
| Trần Quốc Bảo | demo.quocbao@example.com | 0901234562 | 88 Lê Thánh Tôn, Phường Bến Thành, TP.HCM |
| Lê Minh Châu (đơn đặt trực tiếp lúc demo) | demo.minhchau@example.com | 0901234563 | 40 Pasteur, Phường Bến Thành, TP.HCM |

### Đơn và nhóm đơn

| Nhóm | Đơn trên shop | Mã sàn | Hàng | Điểm để khoe |
|---|---|---|---|---|
| **Nhóm A** `NG-261210-A40A8C95BA` | H1 `KA-MXHF47WG` (giao *25 Lê Lợi*) | 820000006 | Áo thun ulzzang Be/M, Quần jean ống rộng Đen/M | **2 lần đặt của cùng 1 khách, gõ địa chỉ khác nhau, vẫn tự gộp thành 1 nhóm** (prod đang gộp theo SĐT), 1 kiện, 2 tờ phiếu đơn hàng |
| | H2 `KA-MXHF48WU` (giao *Số 25 đường Lê Lợi*) | 820000007 | Kính râm gọng vuông Đen/52, Đầm yếm ngắn Đen/M | Có kính (hàng cứng, hộp kính) nằm chung với quần áo |
| **Nhóm B** `NG-261210-00A6902D68` | B1 `KA-MXHEMEUQ` | 820000005 | Dép bánh mì Trắng/28, Mũ lưỡi trai Xanh dương/54, Áo khoác bomber Trắng/L | Nhiều loại hàng (dép, mũ, áo khoác) → chọn thùng, chèn lót |
| Nhóm C (tạo lúc demo) | C1 | — | Quần short kaki Đen/L, Áo sơ mi ngắn tay Xanh dương/M | Đơn mới về trực tiếp trước mặt hội đồng |

Trạng thái lúc chuẩn bị: nhóm A và B ở **Đang lấy hàng**, đủ tồn (không thiếu hàng), kho `WH-HCM-001`. Hệ thống tự giao việc lấy hàng cho người đang ít việc nhất; trước demo phải đổi sang tài khoản kho dùng để demo (mục 1.3).

Đơn bị huỷ, bỏ qua: bộ đơn đầu `KA-MXHEMCK6`, `KA-MXHEMD4O` (nhóm `NG-261210-AAD5105523`, *Đã huỷ*) đã được khách huỷ trên shop để thay bằng H1/H2.

### Bộ đơn 2 sàn (đặt 19:20–19:44 ngày 10/12)

Khách `trungmao1207@gmail.com` (mật khẩu đặt lại `Trungmao@2026`, đăng nhập được cả 2 shop). Đặt bằng `node docs/demo/place-demo-orders.mjs twoshop`. Cùng người nhận *Trung Thi · 0905749864 · 12 Nguyễn Du, Phường Bến Thành*.

**Nhóm `NG-261210-975425E7A7`**: Đang lấy hàng, đủ tồn, gồm **2 đơn từ 2 sàn**:

| Sàn | Mã đơn | Hàng |
|---|---|---|
| Chợ Phiên (`store.optipack.io.vn`) | `KA-MXHILBI9` | Quần jean ống rộng Trắng/M, Dép bánh mì Trắng/28 |
| AURELLE (`shop.optipack.io.vn`) | `KA-MXHJTNVH` | Áo khoác bomber Trắng/L, Kính râm gọng vuông Đen/52 |

💬 "Cùng một người mua ở 2 sàn khác nhau. Mã hàng 2 sàn cùng nối về 1 SKU nội bộ, nên OptiPack gộp chung 1 nhóm: lấy 1 lần, đóng 1 kiện, phiếu in 2 tờ ghi tên từng sàn, 1 lần ship."

Ghi chú lúc chuẩn bị:
- Shop AURELLE từng tự ngắt lúc 07:39 UTC 10/12, vì một BE chạy local dùng chung CSDL prod gia hạn token vào `localhost:4000` và thất bại. Đã kết nối lại lúc 12:27 UTC.
- Đơn AURELLE đầu tiên `KA-MXHIJHQM` lạc vào nhóm cũ `NG-261005-FC63DA7C2F` (đơn thử `KA-MUU5IQZF` của cùng SĐT từ 04/10, kẹt thiếu hàng). Đã huỷ cả hai ở shop, nhóm cũ đã huỷ, rồi đặt lại `KA-MXHJTNVH`.
- **Đừng chạy BE local trỏ vào CSDL prod** trước buổi demo: nó có thể tắt kết nối shop lần nữa.

### Ô kệ của từng SKU (dùng khi quét lấy hàng)

| SKU | Ô kệ |
|---|---|
| AOTHUN-001-BE-M | KA-D1-T03-T02-2 |
| QUANDAI-006-DEN-M | KB-D1-T02-T01-1 |
| QUANDAI-006-TRANG-M | KB-D1-T02-T01-2 |
| MATKINH-010-DEN-52 | KE-D1-T02-T02-1 |
| DAM-004-DEN-M | KA-D1-P02-T01-1 |
| DEP-008-TRANG-28 | KC-D1-T02-T02-1 |
| MU-011-XANHDUONG-54 | KE-D1-P01-T01-2 |
| KHOAC-003-TRANG-L | KA-D2-T03-T02-2 |
| SHORT-007-DEN-L | KB-D1-P01-T01-1 |
| SOMI-002-XANHDUONG-M | KA-D2-P02-T01-2 |

Nên in mã SKU ra giấy (barcode/QR) để quét bằng điện thoại cho thật. Không có thì gõ tay vào ô quét.

---

## 1. Chuẩn bị trước buổi demo (làm trước ít nhất 30 phút)

### 1.1. Cấu hình prod đã kiểm (10/12)

- `CARRIER_MODE=ghn_staging`, `AHAMOVE_MODE=staging`: giao hàng gọi GHN/Ahamove môi trường thử, không giao thật.
- `CARRIER_MANUAL_STATUS_ENABLED=true`: có khung **"Mô phỏng hãng báo trạng thái"** để bấm giao thành công/thất bại.
- `CARRIER_DEMO_RECIPIENT_ENABLED=true`.
- Shop **Chợ Phiên đang kết nối**. Shop **AURELLE đang ngắt kết nối** và webhook AURELLE để trống, nên **đừng đặt đơn demo trên AURELLE** (đơn sẽ không về OptiPack).
- Cài đặt đóng gói: không bắt buộc quét từng món, không bắt buộc ảnh niêm phong, túi niêm phong đang bật, ngưỡng lệch cân 20%.

### 1.2. Tài khoản, mỗi vai trò một cửa sổ trình duyệt (hoặc một hồ sơ Chrome)

| Cửa sổ | Vai trò | Tài khoản | Dùng ở phần |
|---|---|---|---|
| 1 | Khách Chợ Phiên | demo.minhchau@example.com, demo.thuha@example.com | 2, 7 |
| 2 | Admin | admin@optipackai.com | mọi phần (dự phòng cho mọi vai) |
| 3 | Nhân viên kho | warehouse@optipackai.com | 3, 7 |
| 4 | Nhân viên đóng gói | packing@optipackai.com | 4, 5 |
| 5 | Điều phối giao hàng | tài khoản *Bao_shipper* | 6 |
| 6 | Chủ shop | tài khoản *Hải Phượng* (Store Owner) | 7, 8 |

Lưu ý:
- Kiện lệch cân phải do **người khác người niêm phong** chấp nhận, nên cần ít nhất 2 tài khoản (đóng gói + Admin).
- Đăng nhập sẵn hết trước giờ demo. Phiên tự gia hạn, nhưng đừng để máy ngủ.

### 1.3. Việc phải làm trên web trước giờ demo

1. **Đổi người lấy hàng** (Admin → *Lấy hàng trong kho* → chọn nhóm → **Đổi người** → *Chọn tay*):
   - Nhóm A → *Nhân viên kho* (warehouse@optipackai.com), để lấy trên web.
   - Nhóm B → *Nhân viên kho*, để lấy trên điện thoại. Tài khoản đang được giao (*Huỳnh Việt PB*) bật MFA nên khó đăng nhập lúc demo.
2. Mở thử `https://store.optipack.io.vn`, đăng nhập `demo.minhchau@example.com` để giỏ trống, sẵn sàng đặt đơn C1.
3. Mở thử 1 PDF phiếu đơn hàng để chắc trình duyệt không chặn cửa sổ bật lên (popup). Cho phép popup cho `optipack.io.vn`.
4. Xem *Tổng quan* (Admin) còn đơn quá hạn nào đỏ chói thì biết trước để giải thích.

### 1.4. Điện thoại

**Phương án 1: Flutter (`mobile/`), có đủ lấy hàng, đóng gói, giao hàng native**

```bash
cd mobile
C:/Users/Admin/flutter/bin/flutter pub get
C:/Users/Admin/flutter/bin/flutter build apk --release \
  --dart-define=API_BASE_URL=https://api.optipack.io.vn \
  --dart-define=WEB_BASE_URL=https://optipack.io.vn
adb install -r build/app/outputs/flutter-apk/app-release.apk
```

- `WEB_BASE_URL` bắt buộc, vì màn 3D trên app mở trang `/embed/packing` của web.
- ⚠️ README Flutter ghi app **chưa từng chạy trên máy thật**. Phải cài và thử đăng nhập, mở 1 nhóm đơn ít nhất 1 ngày trước demo.

**Phương án 2: React Native (`mobile-rn/`)**

- Lấy hàng và tra cứu tồn là màn native. Các tab đóng gói, giao hàng, trả hàng là trang web nhúng trong app.
- `mobile-rn/.env.local` đã trỏ prod (`EXPO_PUBLIC_API_BASE_URL=https://api.optipack.io.vn`).

```bash
cd mobile-rn
npm install
npx expo start            # quét QR bằng Expo Go (SDK 58); không đăng nhập Google được trong Expo Go
# hoặc bản APK:
npx expo prebuild --platform android && cd android && ./gradlew assembleRelease
```

- Thử trước xem tab Đóng gói (web nhúng) có tự đăng nhập không. Nếu bắt đăng nhập lại thì bản web prod chưa có phần chuyển phiên `#embed=1`, khi đó dùng Flutter cho phần đóng gói trên điện thoại.

Chiếu màn điện thoại lên laptop bằng `scrcpy` để hội đồng thấy.

---

## 2. Mở đầu + khách đặt đơn (5 phút)

| # | Ai | Màn hình | Thao tác | Thấy gì |
|---|---|---|---|---|
| 2.1 | Người trình bày | Landing `optipack.io.vn` | Cuộn câu chuyện đóng gói | 💬 "Shop bán trên nhiều sàn, đơn về rời rạc, đóng gói tốn thùng, tốn ship. OptiPack gom đơn về một chỗ, tự tính cách đóng gói ít tốn nhất." |
| 2.2 | Khách (Lê Minh Châu) | `store.optipack.io.vn` | Chọn **Quần short kaki Đen/L** + **Áo sơ mi ngắn tay Xanh dương/M** → giỏ → **Thanh toán** → địa chỉ *40 Pasteur, Phường Bến Thành, TP.HCM*, SĐT 0901234563 → COD → đặt hàng | Mã đơn `KA-…` |
| 2.3 | Admin | `/app/order-groups` (**Nhóm đơn**) | Đợi 5–30 giây rồi tải lại | Nhóm C mới, trạng thái **Đang lấy hàng**. 💬 "Shop bắn webhook có chữ ký, OptiPack kéo đơn về, gộp theo người nhận, giữ tồn và giao việc cho kho, không ai phải bấm." |
| 2.4 | Admin | Nhóm A `NG-261210-A40A8C95BA` | Mở chi tiết | 2 đơn H1 + H2 trong 1 nhóm. 💬 "Chị Hà đặt 2 lần, lần sau gõ địa chỉ kiểu khác, nhưng cùng SĐT nên hệ thống vẫn gộp: 1 kiện, 1 lần ship. Khoá gộp (SĐT / địa chỉ / tỉnh) cấu hình được ở **Đồng bộ đơn**." |
| 2.5 | Admin | (tuỳ chọn) cùng nhóm A, khung thao tác nhóm | **Tách đơn này** cho H2 → H2 thành nhóm riêng. Mở nhóm H1 → **Gộp vào nhóm này** → chọn nhóm của H2 | Hai nhóm thành một, nhóm H2 sang *Đã huỷ* (đã gộp). 💬 "Trường hợp hệ thống không tự gộp được (vd sàn che SĐT), nhân viên gộp tay. Chỉ được khi cùng SĐT và chưa quét món nào." **Làm bước này trước khi lấy hàng**: quét món rồi thì không tách hay gộp được nữa. |
| 2.6 | Admin | `/app/admin/orders/:id` (**Đơn hàng** → mở H1) | Xem khung **Tiến trình xử lý** | Bước *Nhận đơn* xong, *Bắt đầu lấy hàng* đang chờ. Mở lại khung này cuối mỗi phần để thấy tiến trình đi tiếp. |

Đơn không về sau 1 phút: xem mục 10 (Dự phòng).
Nếu không muốn đặt tay ở 2.2: `node docs/demo/place-demo-orders.mjs live`.

---

## 3. Lấy hàng (6 phút): nhóm A trên web, nhóm B trên điện thoại

### 3a. Web: nhóm A (Nhân viên kho)

| # | Màn hình | Thao tác | Thấy gì |
|---|---|---|---|
| 3.1 | **Lấy hàng trong kho** (`/app/warehouse`), tab **Cần lấy** | Chọn kho → nhóm A | Danh sách lấy hàng sắp theo ô kệ. 💬 "Đi theo lộ trình ô, không phải chạy lòng vòng." |
| 3.2 | | (tuỳ chọn) **In danh sách lấy hàng** | PDF |
| 3.3 | Ô **Quét hoặc nhập** | Quét/gõ `AOTHUN-001-BE-M` → **Xác nhận lấy**, lặp với `QUANDAI-006-DEN-M`, `MATKINH-010-DEN-52`, `DAM-004-DEN-M` | Từng dòng tích xanh, tồn ô giảm ngay |
| 3.4 | | Gõ thử 1 SKU không có trong nhóm (vd `SHORT-007-DEN-L`) | Báo sai món. 💬 "Quét nhầm là chặn liền." |
| 3.5 | | **Hoàn tất lấy hàng** → **Xác nhận đã lấy xong** | Nhóm sang **Đã lấy xong — đang tính kế hoạch**, khoảng 10 giây sau thành **Chờ chấp nhận kế hoạch** |

### 3b. Điện thoại: nhóm B (Nhân viên kho)

Flutter hoặc RN, tab **Lấy hàng**:

1. Mở nhóm B → **Nhận việc** (đã giao sẵn ở 1.3 thì bỏ qua).
2. **Quét bằng camera**: quét mã SKU in sẵn (`DEP-008-TRANG-28`, `MU-011-XANHDUONG-54`, `KHOAC-003-TRANG-L`) → **Xác nhận lấy** cho từng món. Trên RN: **Quét ô kệ** → **Quét SKU** → **Ghi nhận lấy**.
3. 💬 "Mất sóng trong kho vẫn quét được, app xếp hàng đợi rồi tự gửi khi có mạng." Nếu muốn khoe: bật chế độ máy bay, quét 1 món, tắt chế độ máy bay → **Đồng bộ lượt quét**.
4. **Hoàn tất lấy hàng**.

Nhánh phụ (nếu dư giờ): ở nhóm C bấm **Báo cáo sự cố → Báo thiếu hàng** 1 món → nhóm sang **Thiếu hàng — chờ quyết định**. Ở màn Đóng gói, tab **Thiếu hàng**, chọn **Giao phần có sẵn**. Làm xong phải lấy lại đủ hoặc huỷ nhóm C.

---

## 4. Kế hoạch đóng gói 3D + AI (9 phút): nhóm A

Vai: Nhân viên đóng gói (hoặc Admin). Màn **Đóng gói** (`/app/packing`), tab **Chờ chấp nhận kế hoạch** → nhóm A.

| # | Thao tác | Thấy gì / 💬 |
|---|---|---|
| 4.1 | Xem **Kế hoạch đóng gói** | Thùng hoặc túi được chọn, số kiện, vật tư (túi zip, chèn lót), cước ước tính. 💬 "Hệ thống chỉ dùng kích thước SKU do kho đo và xác nhận, không tin số sàn khai." |
| 4.2 | Khung **Hướng dẫn 3D** → bấm Phát | Hoạt ảnh từng bước: gấp áo, cho vào túi zip, kính vào hộp, đặt vào thùng, chèn lót, đặt phiếu đơn hàng, gập nắp. ⚠️ Hoạt ảnh từng tờ phiếu rơi xuống và nút **In phiếu đơn hàng** ngay ở bước "Đặt phiếu đơn hàng" chỉ có sau khi deploy bản sửa 10/12. Chưa deploy thì phiếu hiện ra tức thì, còn nút in chỉ nằm ở khung Phiên đóng gói (5.3). |
| 4.3 | Tab **Theo lớp** | Món nào nằm lớp đáy, lớp trên. 💬 "Hàng cứng không đè lên đồ dễ vỡ, quần áo đỡ ít nhất 80% đáy món bên trên." |
| 4.4 | Tab **So sánh thùng** | Bảng các thùng ứng viên: thể tích lấp đầy, cước, lý do xếp sau. 💬 "Không chỉ chọn thùng vừa, mà chọn thùng rẻ tổng (thùng + ship) theo luật bậc, điểm số chỉ để tham khảo." |
| 4.5 | **Viết hướng dẫn** (hoặc **Viết lại**) | Lời hướng dẫn từng bước bằng AI, dẫn mã món. 💬 "Engine tính hình học, AI chỉ viết lời. Không có AI thì dùng câu mẫu, không bao giờ để nhân viên trống tay." |
| 4.6 | (Admin) **Xem dữ liệu gửi AI** | Đúng những dữ kiện chữ gửi đi, không lộ dữ liệu khách. 💬 "Minh bạch dữ liệu." |
| 4.7 | **Đổi thùng** → chọn thùng lớn hơn → xem cước đổi → huỷ | 💬 "Nhân viên vẫn được quyền quyết, nhưng thấy rõ cái giá." |
| 4.8 | **Góp ý cho AI** → chủ đề *Có thùng hợp hơn* → ghi 1 câu → gửi | Góp ý chờ Admin duyệt (dùng ở phần 8) |
| 4.9 | Chọn **Người đóng gói** → *Nhân viên đóng gói* → **Bắt đầu đóng gói** | Nhóm sang **Đang đóng gói** |

Nhóm B: chỉ mở 3D cho hội đồng thấy kiện khác loại hàng (dép, mũ, áo khoác), không cần nói lại.

---

## 5. Phiên đóng gói (7 phút)

### 5a. Web: nhóm A

Khung **Phiên đóng gói** (cột phải):

| # | Thao tác | Thấy gì |
|---|---|---|
| 5.1 | **Làm kiện 1** → ô *SKU sàn hoặc SKU nội bộ* → quét lần lượt 4 SKU → **Quét** | Từng món tích đủ. Quét món của nhóm khác sẽ bị chặn. |
| 5.2 | Bấm **Niêm phong** khi chưa in phiếu | Bị chặn, con trỏ nhảy tới khung in phiếu. 💬 "Bắt buộc có phiếu đơn hàng trong kiện." |
| 5.3 | **Bước cuối trước khi gập nắp** → **In phiếu đơn hàng** | PDF **2 tờ**, mỗi đơn 1 tờ (H1, H2), ghi tên sàn Chợ Phiên. Nút đổi thành **In lại phiếu**. |
| 5.4 | **Cân kiện 1 (kg)**: nhập gấp đôi số dự kiến (vd 3) → **Niêm phong kiện 1** | Kiện bị **giữ lại vì lệch cân**. 💬 "Lệch quá 20% là có thể thiếu hoặc nhầm hàng." |
| 5.5 | Cửa sổ Admin (người khác) → nhóm A → **Cân lại** (nhập đúng, vd 1,4) hoặc **Chấp nhận** | Kiện niêm phong xong → nhóm **Đã đóng gói** → hộp **Đã đóng gói xong**. 💬 "Người niêm phong không tự duyệt kiện lệch của mình." |
| 5.6 | **Vật liệu đóng gói** (`/app/packaging-materials`) | Tồn thùng/túi vừa dùng giảm 1, túi zip giảm theo số món |

### 5b. Điện thoại: nhóm B (Flutter, tài khoản Nhân viên đóng gói)

Đóng gói xong nhóm A thì nhóm B phải đã ở *Chờ chấp nhận kế hoạch*. Trên web bấm **Bắt đầu đóng gói** cho nhóm B, rồi:

1. Tab **Đóng gói** → nhóm B → **Từng thao tác** (3D từng bước trên điện thoại).
2. **Phiên đóng gói** → **Làm kiện 1** → quét 3 món bằng camera.
3. **In phiếu đơn hàng**: app mở hộp in. Huỷ hộp in thì *không* tính là đã in.
4. **Chụp ảnh kiện**: app bắt ít nhất 1 ảnh, ảnh lưu làm bằng chứng.
5. Nhập cân đúng → **Niêm phong kiện 1** → nhóm B **Đã đóng gói**.
6. (tuỳ chọn) **Góp ý cho AI** ngay trên app.

Trên RN, tab Đóng gói là trang web nhúng, các bước giống 5a.

---

## 6. Giao hàng (7 phút)

Từ AOFP-518 (cần deploy): niêm phong xong, **Đóng gói in tem mã nhóm đơn** dán lên từng kiện, hệ thống **báo Điều phối**. Điều phối quét tem, chọn hãng, tạo vận đơn, **nhãn vận đơn mở ra in ngay ở trang Vận chuyển**. Bản prod chưa deploy: chưa có tem mã nhóm, nhãn in ở màn Đóng gói.

| # | Thao tác | Thấy gì / 💬 |
|---|---|---|
| 6.1 | Nhân viên đóng gói, ngay sau khi niêm phong kiện cuối nhóm A: ô **Tem mã nhóm đơn** → **In tem mã nhóm** | Mỗi kiện một tem 70×40 mm: mã nhóm cỡ lớn + mã vạch + "Kiện n/N". Dán lên kiện, để ở khu chờ giao. |
| 6.2 | Điều phối: chuông thông báo | "Nhóm NG-… đã đóng gói xong", bấm vào mở thẳng nhóm ở tab **Chờ tạo vận đơn**. |
| 6.3 | Màn **Vận chuyển** (`/app/shipping`): quét tem (hoặc gõ mã nhóm) ở ô quét → **Hãng vận chuyển**: GHN → **Cập nhật báo giá** | Nhóm A được chọn đúng. Cước thật từ GHN staging theo cân và kích thước kiện thật |
| 6.4 | **Tạo vận đơn & in nhãn** → **Xác nhận** | Vận đơn GHN tạo xong, **PDF nhãn vận đơn tự mở** (mỗi kiện 1 nhãn, mã GHN dạng mã vạch + QR) để in và dán đè cạnh tem nhóm. Nhóm **Đã giao vận**, shop Chợ Phiên tự cập nhật. Màn Đóng gói của nhóm A hiện "Đã chuyển sang Vận chuyển". |
| 6.4b | Tab **Chờ hãng lấy**: nhãn hỏng hoặc chưa in thì **Tài liệu → In vận đơn** | Nhãn in lại được, chờ shipper hãng tới lấy |
| 6.5 | Vận đơn nhóm A → **Mô phỏng hãng báo trạng thái** → *Đã lấy hàng* → **Áp dụng**, rồi *Đang giao*, rồi *Giao thành công* | Nhóm A **Đã giao**. 💬 "Ngoài đời GHN gọi webhook, ở đây giả lập đúng gói tin đó." |
| 6.6 | Nhóm B: tem + tạo vận đơn như 6.1–6.4 → Điều phối mô phỏng *Giao thất bại* | Vận đơn **Giao thất bại**, chủ shop nhận thông báo, tự sinh phiếu hoàn |
| 6.7 | Nhóm B → mô phỏng *Đang hoàn về shop* | Vận đơn **Đang hoàn về** |
| 6.8 | Điện thoại (Flutter, Điều phối): tab **Giao hàng** | Thẻ vận đơn có người nhận, SĐT, **Thu …đ (COD)** |
| 6.9 | Admin: mở lại **Tiến trình xử lý** của H1 | Đủ các bước tới *Giao thành công*, có tên tài xế ở bước bàn giao |

Đơn hoả tốc (Ahamove) chỉ đặt được **thứ 2 – thứ 7, 8:00–14:00** và trong danh sách phường hỗ trợ. Demo trong khung giờ đó mới đặt thêm 1 đơn *Giao hỏa tốc* trên Chợ Phiên để khoe nhãn hoả tốc và hạn giao.

---

## 7. Hoàn hàng và trả hàng (7 phút)

### 7a. Hàng giao thất bại quay về kho: nhóm B

| # | Ai | Thao tác | Thấy gì |
|---|---|---|---|
| 7.1 | Nhân viên kho (web hoặc app tab **Hoàn hàng**) | `/app/warehouse?tab=returns` → vận đơn nhóm B → **Nhận hàng hoàn** | Nhóm B **Hoàn hàng** |
| 7.2 | | **Đã nhận hàng về kho** → **Kết quả kiểm** từng SKU: Dép → *Nhập lại ô bán*, Mũ → *Cách ly*, Áo khoác → *Nhập lại ô bán* | |
| 7.3 | | **Thùng / vật tư hoàn**: *Dùng lại được, nhập vào tồn* → **Lưu kết quả kiểm** | Tồn SKU tăng lại. Thùng vào **Kho tái sử dụng**. 💬 "Thùng còn tốt thì dùng lại, giảm chi phí." |

### 7b. Khách đổi ý trả hàng: nhóm A

| # | Ai | Thao tác | Thấy gì |
|---|---|---|---|
| 7.4 | Khách Thu Hà | `store.optipack.io.vn` → Tài khoản → Đơn H2 `KA-MXHF48WU` (đã **Đã giao**) → **Trả hàng** → Kính râm × 1, lý do *Không vừa ý* | Phiếu trả hàng trên shop |
| 7.5 | Chủ shop | `/app/returns` | Phiếu trả hàng mới (về trong ~2 phút qua webhook) → **Duyệt** |
| 7.6 | Nhân viên kho | Tab **Hoàn hàng** → nhận và kiểm như 7.2 | Kính về lại ô kệ |

Nếu nút **Trả hàng** chưa hiện trên shop: đơn trên shop chưa nhận trạng thái *Đã giao* (OptiPack ghi ngược qua hàng đợi, thường mất dưới 1 phút). Tải lại trang sau 1 phút.

---

## 8. Quản trị: AI học từ góp ý, số liệu, lịch sử (4 phút)

| # | Ai | Màn hình | Thao tác | Thấy gì / 💬 |
|---|---|---|---|---|
| 8.1 | Admin | **Cài đặt đóng gói & AI** → **Góp ý về hướng dẫn AI** | Góp ý ở 4.8 → **Duyệt cho AI** | Thành luật ưu tiên thùng, bật/tắt được. 💬 "AI không tự học bừa: người duyệt rồi mới vào luật hoặc prompt." |
| 8.2 | Admin | cùng trang | Xem *Bắt buộc quét từng món*, *Bắt buộc chụp ảnh khi niêm phong*, *Văn phong hướng dẫn AI* | Cấu hình được theo từng shop |
| 8.3 | Chủ shop | **Tổng quan** (`/app`) → tab **Báo cáo đóng gói** | Chọn *Hôm nay* | Số đơn theo bước, tiền bao bì tiết kiệm, giao lần đầu thành công |
| 8.4 | Chủ shop | **Lịch sử thao tác** → nhóm A → **Dòng thời gian** | | Ai làm gì, lúc nào, từ lúc đơn về tới lúc trả hàng. **Xuất CSV**. |
| 8.5 | Admin | **Phân quyền** | Tắt 1 trang cho vai *Nhân viên kho* → cửa sổ kho tải lại mất menu đó → bật lại | 💬 "Phân quyền cấu hình được, chặn cả giao diện lẫn API." |

Kết: 💬 "Từ một cú bấm mua trên shop tới kiện hàng trên tay khách và cả đường quay về: OptiPack gom đơn, chọn bao bì, hướng dẫn đóng, kiểm cân, giao, nhận hoàn, đều có dấu vết."

---

## 9. Bản rút gọn (nếu bị cắt còn ~20 phút)

Giữ 2.2–2.4 → 3a → 4.1–4.5 + 4.9 → 5.1–5.5 → 6.1, 6.2, 6.5 → 8.1. Bỏ toàn bộ phần điện thoại và phần trả hàng.

---

## 10. Dự phòng khi có sự cố

| Sự cố | Cách xử lý |
|---|---|
| Đơn đặt trên shop không về OptiPack sau 1 phút | Admin → **Đồng bộ đơn** → shop Chợ Phiên → đồng bộ ngay. Cron vét đơn chạy 5 phút/lần. Vẫn không có thì dùng nhóm A/B đã chuẩn bị. |
| Nhóm kẹt ở *Đã lấy xong — đang tính kế hoạch* quá 30 giây | Màn Đóng gói, nhóm đó → **Tính lại** |
| Nhóm nằm ở tab *Kẹt — SKU chưa đo* | SKU thiếu kích thước. Các SKU trong kịch bản đều đã *ready*; nếu gặp là đơn khác, bỏ qua. |
| Bấm in phiếu không thấy gì | Trình duyệt chặn popup, cho phép popup cho `optipack.io.vn` |
| **Tạo vận đơn & in nhãn** báo lỗi GHN | Đọc lỗi. Lỗi trước khi tạo vận đơn (báo giá, địa chỉ thiếu): nhóm vẫn ở tab **Chờ tạo vận đơn**. Hãng từ chối sau khi đã tạo: nhãn chưa tự mở, vận đơn ở tab **Chờ hãng lấy**, bấm **Tạo lại ở hãng** rồi **Tài liệu → In vận đơn**. Thường do địa chỉ: **Sửa địa chỉ** → chọn lại phường. GHN staging chậm thì bấm lại sau 10 giây; vận đơn đã tạo thì **Cập nhật từ hãng**. |
| Không thấy khung *Mô phỏng hãng báo trạng thái* | Prod đã bật cờ (10/12). Mất cờ thì không giả lập được, chỉ trình bày tới *Chờ hãng lấy*. |
| Báo lỗi xung đột phiên bản (409) | Người khác vừa sửa cùng nhóm: tải lại trang rồi làm tiếp |
| Điện thoại không đăng nhập được | Dùng web trên laptop cho đúng bước đó, nói "app gọi cùng API" |
| Cần đơn thay thế giữa chừng | `DEMO_RUN=demo-b node docs/demo/place-demo-orders.mjs` đặt bộ 3 đơn mới (đổi `DEMO_RUN` để không trùng mã đơn cũ) |

---

## 11. Sau buổi demo

- Đơn demo là đơn thật trên prod (tên khách có chữ demo, email `@example.com`).
- Nhóm chưa giao xong: huỷ ở shop bằng `node docs/demo/place-demo-orders.mjs cancel <ha|bao|chau> <mã KA-...>` (chỉ được khi đơn trên shop còn *Chờ xử lý*), hoặc Admin huỷ ở **Nhóm đơn**, để nhả giữ tồn.
- Nhóm đã giao/hoàn: giữ làm dữ liệu lịch sử.
- Muốn diễn tập lại từ đầu: đặt bộ mới bằng `DEMO_RUN=<tên-mới> node docs/demo/place-demo-orders.mjs`, rồi làm lại mục 1.3 (đổi người lấy hàng).
