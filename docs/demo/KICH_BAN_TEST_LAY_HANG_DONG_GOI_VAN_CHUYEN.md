# Kịch bản test: Lấy hàng → Đóng gói → Vận chuyển (bản 11/12/2026)

Tách từ [KICH_BAN_DEMO_MAIN_FLOW.md](KICH_BAN_DEMO_MAIN_FLOW.md) (phần 3, 5, 6). Bản này chỉ để **tự test** một đơn đi trọn từ kho tới hãng vận chuyển, và cập nhật theo các thay đổi đã lên prod sau ngày 10/12:

| Mã | Thay đổi | Ảnh hưởng khi test |
|---|---|---|
| AOFP-520 | Nhóm mới **không tự** sang *Đang lấy hàng* | Phải bấm **Bắt đầu lấy hàng** rồi mới quét được |
| AOFP-521 | Chỉ Admin đổi được người lấy hàng | Đổi người phải dùng tài khoản Admin |
| AOFP-522 | Hàng dự trữ chuyển ra **Khu lưu trữ**, ô lấy hàng tối đa 30 | Ô kệ có thể khác bảng ở kịch bản cũ, đọc ô trên màn hình |
| AOFP-518 | Trước niêm phong: in phiếu, gập nắp rồi in **tem mã nhóm**. Điều phối quét tem để tạo vận đơn | Nhãn vận đơn in ở trang **Vận chuyển**, không in ở màn Đóng gói |
| AOFP-525 | **Chụp bằng điện thoại** qua QR cho ảnh niêm phong | Không cần webcam |
| AOFP-526 | Khung **Niêm phong kiện N** 4 bước + **Quét bằng điện thoại** | Điện thoại làm máy quét cho web |

- **Môi trường:** chỉ prod, web `https://optipack.io.vn`. **Đừng chạy BE local trỏ vào CSDL prod**, vì nó có thể ngắt kết nối shop.
- **Thời lượng:** khoảng 25 phút cho 1 nhóm đơn.
- **Thiết bị:**
  - Laptop: Chrome, nhiều cửa sổ, mỗi vai trò một cửa sổ.
  - Điện thoại Android: **Chrome**, chung mạng nào cũng được. Dùng để quét mã QR, quét mã vạch và chụp ảnh.

---

## 1. Chuẩn bị (5 phút)

### 1.1. Tạo đơn mới để test

Đơn cũ ngày 10/12 có thể đã đi hết luồng. Muốn test sạch thì đặt bộ mới; đổi `DEMO_RUN` để không trùng mã đơn cũ:

```bash
cd C:\Users\Admin\orca\workspaces\OptiPackAI\main
# 1 đơn, 2 món: Quần short kaki Đen/L + Áo sơ mi Xanh dương/M (khách Lê Minh Châu)
DEMO_RUN=test-20261211 node docs/demo/place-demo-orders.mjs live
# hoặc 3 đơn H1, H2, B1 (nhiều loại hàng hơn)
DEMO_RUN=test-20261211 node docs/demo/place-demo-orders.mjs
```

Đơn là **đơn thật trên prod**, qua shop Chợ Phiên. Sau 5–30 giây, nhóm mới hiện ở **Nhóm đơn** (`/app/order-groups`). Ghi lại mã nhóm `NG-…` vào bảng kết quả ở mục 5.

### 1.2. Tài khoản, mỗi vai trò một cửa sổ

Các tài khoản test dùng chung một mật khẩu do nhóm giữ (không ghi trong repo).

Mỗi vai trò có 1 tài khoản test `@optipackai.com` (đồng bộ 11/12, đã thử đăng nhập trên prod):

| Cửa sổ | Vai trò | Tài khoản | Dùng ở bước |
|---|---|---|---|
| 1 | Admin | admin@optipackai.com | đổi người lấy hàng (L3), duyệt kiện lệch cân (D16) |
| 2 | Nhân viên kho | warehouse@optipackai.com | Lấy hàng (mục 2) |
| 3 | Nhân viên đóng gói | packing@optipackai.com | Đóng gói (mục 3) |
| 4 | Điều phối giao hàng | shipping@optipackai.com | Vận chuyển (mục 4) |
| 5 | Chủ shop | owner@optipackai.com | nhận thông báo giao thất bại / phiếu hoàn (V7) |

`staff@optipackai.com` không có trên prod, đừng dùng.

### 1.3. Việc làm trước

1. **Admin** → *Lấy hàng trong kho* → nhóm vừa tạo → **Đổi người** → *Chọn tay* → *Nhân viên kho*. Hệ thống tự giao cho người đang ít việc nhất, có thể là tài khoản bật MFA.
2. Cho phép cửa sổ bật lên (popup) cho `optipack.io.vn`, vì phiếu, tem và nhãn đều mở PDF.
3. Ảnh kiện đã niêm phong **luôn bắt buộc** (AOFP-529), không có công tắc tắt.
4. Có mã vạch thật thì in mã SKU ra giấy (Code 128 hoặc QR) để quét bằng điện thoại. Không có thì gõ SKU tay trên trang điện thoại; luồng vẫn kiểm được.

---

## 2. Lấy hàng (7 phút): Nhân viên kho, cửa sổ 2

| # | Màn hình | Thao tác | Kết quả đúng |
|---|---|---|---|
| L1 | **Lấy hàng trong kho** (`/app/warehouse`), tab **Cần lấy** | Chọn kho `WH-HCM-001` → nhóm vừa tạo | Trạng thái **Đơn mới — cần lấy**. Có dòng "Nhóm đang chờ xử lý — bấm «Bắt đầu lấy hàng»…". Ô quét **chưa** dùng được. |
| L2 | | Bấm **Bắt đầu lấy hàng** | Toast "Đã bắt đầu lấy hàng". Nhóm sang **Đang lấy hàng**, danh sách lấy hàng sắp theo ô kệ. |
| L3 | | (kiểm âm) Đăng nhập Nhân viên kho, thử **Đổi người** | Không đổi được: chỉ Admin (AOFP-521) |
| L4 | Ô **Quét hoặc nhập** | Quét/gõ từng SKU, bấm **Xác nhận lấy**. Ô kệ đọc trên màn hình, vì sau AOFP-522 có thể khác bảng cũ. | Từng dòng tích xanh, tồn ô giảm |
| L5 | | (kiểm âm) Gõ 1 SKU không thuộc nhóm, vd `DEP-008-TRANG-28` khi nhóm không có dép | Báo sai món, không ghi nhận |
| L6 | | **Hoàn tất lấy hàng** → **Xác nhận đã lấy xong** | **Đã lấy xong — đang tính kế hoạch**, khoảng 10 giây sau thành **Chờ chấp nhận kế hoạch** |

**Biến thể trên điện thoại:** app RN, tab **Lấy hàng** → nhóm → **Bắt đầu lấy hàng** → **Quét ô kệ** → **Quét SKU** → **Ghi nhận lấy** → **Hoàn tất lấy hàng**.

---

## 3. Đóng gói (10 phút): Nhân viên đóng gói, cửa sổ 3

### 3a. Kế hoạch

| # | Thao tác | Kết quả đúng |
|---|---|---|
| D1 | **Đóng gói** (`/app/packing`), tab **Chờ chấp nhận kế hoạch** → nhóm | Có kế hoạch: thùng/túi, số kiện, vật tư, cước ước tính, Hướng dẫn 3D |
| D2 | Chọn **Người đóng gói** → *Nhân viên đóng gói* → **Bắt đầu đóng gói** | Nhóm **Đang đóng gói**. Khung **Phiên đóng gói** mở, có nút **Quét bằng điện thoại**. |

### 3b. Quét hàng bằng điện thoại (AOFP-526)

| # | Thao tác | Kết quả đúng |
|---|---|---|
| D3 | Web: bấm **Quét bằng điện thoại** | Hiện khung xanh có mã QR, dòng "Quét mã QR này bằng camera điện thoại" |
| D4 | Điện thoại: mở camera, quét QR, mở link bằng **Chrome** | Trang **OptiPack · Quét mã**, hỏi quyền camera, cho phép. Khung camera có viền ngắm. |
| D5 | Điện thoại: đưa camera vào mã vạch SKU món 1 (hoặc gõ SKU → **Gửi**) | Điện thoại rung nhẹ, dòng ✓ SKU. **Trong ~1 giây** web hiện "Điện thoại · Đã quét … · kiện 1 còn N món", mã QR tự ẩn, khung ghi "đã nhận 1 mã". |
| D6 | Quét các món còn lại | Danh sách món trên web tích đủ |
| D7 | (kiểm âm) Điện thoại gửi 1 SKU không có trong kiện | Web báo "Điện thoại · …" màu vàng (sai món / thuộc kiện khác); điện thoại vẫn báo đã gửi |
| D8 | (kiểm âm) Giữ camera yên trên **một** mã 3–4 giây | Chỉ tính **1** lần quét, không tự cộng nhiều lần |

Cách quét cũ vẫn phải chạy: gõ SKU vào ô *SKU sàn hoặc SKU nội bộ* trên web → **Quét**.

### 3c. Niêm phong kiện: khung **Niêm phong kiện N**, 4 bước (niêm phong xong mới chụp, AOFP-529)

| # | Thao tác | Kết quả đúng |
|---|---|---|
| D9 | (kiểm âm) Chưa in phiếu, bấm **Xác nhận niêm phong kiện 1** | Bị chặn, nhảy về bước 1, báo "Chưa in phiếu đơn hàng…" |
| D10 | Bước 1: **In phiếu đơn hàng** | PDF mỗi đơn 1 tờ, ghi tên sàn. Bước 1 có ✓, nút đổi thành **In lại phiếu**. |
| D11 | Bước 2: **In tem mã nhóm** | PDF tem 70×40 mm: mã nhóm cỡ lớn, mã vạch, "Kiện n/N". Bước 2 có ✓. |
| D12 | Bước 3: dán băng keo niêm phong, nhập **Cân kiện 1 (kg)** đúng | Bước 3 có ✓ |
| D13 | Bước 4: bấm **Chụp bằng điện thoại** → điện thoại quét QR, chụp kiện **đã niêm phong** (thấy băng keo + tem) → **Gửi** | Ảnh hiện trong hộp và ô ảnh kiện; bước 4 ghi `1/3`. Bấm **Xong**. Trang điện thoại ghi "Kiện 1 đã niêm phong". |
| D14 | (kiểm) Nút **Webcam** và **Chọn ảnh có sẵn** | Vẫn dùng được; tối đa 3 ảnh mỗi kiện |
| D15 | **Xác nhận niêm phong kiện 1** | Kiện **Đã niêm phong**. Kiện cuối xong thì nhóm **Đã đóng gói**, Điều phối nhận thông báo. |
| D16 | (kiểm âm, cần ≥ 2 kiện hoặc nhóm khác) Nhập cân gấp đôi → niêm phong | Kiện **giữ lại vì lệch cân**. Admin (người khác) → **Cân lại** hoặc **Chấp nhận**. Người niêm phong không tự duyệt được. |
| D17 | (kiểm âm) Bấm **Xác nhận niêm phong** mà chưa có ảnh | Báo thiếu ảnh tại chỗ, con trỏ về nút **Chụp bằng điện thoại**, không có lối bỏ qua. Trang **Quy tắc đóng gói**: công tắc *Bắt buộc chụp ảnh khi niêm phong* bật và bị khoá. |

### 3d. Ràng buộc chụp ảnh / quét bằng điện thoại (AOFP-527, sau khi PR #414 lên prod)

**Ví dụ 1: bấm xong thì điện thoại thấy gì.** Kiện 1 có 3 chỗ ảnh, đã chụp 1 ảnh bằng webcam.

| Thời điểm | Máy tính (hộp «Chụp bằng điện thoại») | Điện thoại |
|---|---|---|
| Bấm nút | QR + "Đang chờ điện thoại quét mã…", "tối đa **2** ảnh" | — |
| Quét QR | "Điện thoại đã kết nối — đang chờ ảnh…" (≤ 2,5 giây) | Trang **Kiện 1**, nút to **Chụp ảnh**, "Mã còn 10 phút" |
| Chụp 2 ảnh | Chưa có gì (ảnh chưa gửi) | 2 ảnh ở mục **Chưa gửi**, mỗi ảnh có nút X; nút chụp thành **Đã chụp đủ — bấm Gửi** |
| Bấm X bỏ 1 ảnh mờ, chụp lại | — | Vẫn 2 ảnh chờ, nút **Gửi 2 ảnh sang máy tính** |
| Bấm **Gửi** | Vài giây sau 2 ảnh hiện, "Đã đủ 2 ảnh — bấm Xong" | "Đang gửi 1/2… 2/2", rồi ảnh có ✓ *Đã gửi* → ✓✓ *Máy tính đã nhận* |
| Bấm **Xong** | Hộp đóng, ô ảnh kiện có 3/3 | ≤ 3 giây: "Mã này đã đóng…", nút chụp biến mất |
| (lỗi) mất mạng khi đang gửi | Chỉ nhận ảnh đã gửi xong | Dừng, báo "… bấm Gửi lại", ảnh chưa gửi vẫn còn trong hàng chờ |

**Ví dụ 2: 2 điện thoại quét cùng một QR.**

| Thời điểm | Điện thoại A | Điện thoại B |
|---|---|---|
| A quét trước | Mở trang chụp, chụp bình thường | — |
| B quét cùng QR | Không ảnh hưởng | Báo "Mã này đang dùng trên một điện thoại khác. Muốn chụp bằng máy này, trên máy tính bấm lại «Chụp bằng điện thoại» để lấy mã mới." — không có nút chụp |
| A tải lại trang | Vẫn dùng tiếp (máy nhớ mã máy trong trình duyệt) | — |
| Muốn đổi sang B | — | Trên máy tính bấm **Xong** rồi bấm lại **Chụp bằng điện thoại** → QR mới, B quét |

| # | Thao tác | Kết quả đúng |
|---|---|---|
| R1 | Làm ví dụ 1 (chụp, xoá, gửi một lần) | Đúng từng dòng bảng trên; ảnh đã xoá **không** về máy tính |
| R2 | Làm ví dụ 2 với 2 điện thoại | B bị chặn, A gửi được |
| R3 | Mở link QR bằng tab ẩn danh trên **cùng** điện thoại A | Cũng bị chặn như B (tab ẩn danh là "máy" khác) |
| R4 | Khung **Quét bằng điện thoại**: máy B quét cùng QR | B bị chặn; A quét tiếp được |
| R5 | Khung quét: bấm **Ngắt** (hoặc rời trang Đóng gói) | Điện thoại đang quét báo mã đã đóng, camera tắt |
| R6 | Mở lại link QR cũ sau khi bấm Xong | "Mã này đã đóng…" |

---

## 4. Vận chuyển (6 phút): Điều phối, cửa sổ 4

| # | Thao tác | Kết quả đúng |
|---|---|---|
| V1 | Chuông thông báo | "Nhóm NG-… đã đóng gói xong", bấm vào mở **Vận chuyển** tab **Chờ tạo vận đơn** |
| V2 | **Vận chuyển** (`/app/shipping`): ô *Quét hoặc nhập SHP-… / mã nhóm kiện* → quét tem in ở D11 (hoặc gõ mã nhóm) | Đúng nhóm được chọn |
| V3 | **Hãng vận chuyển**: GHN → **Cập nhật báo giá** | Cước GHN staging theo cân + kích thước kiện thật |
| V4 | **Bắt đầu giao** → **Xác nhận** | Tạo vận đơn GHN, **PDF nhãn vận đơn tự mở**, mỗi kiện 1 nhãn. Nhóm **Đã giao vận**. Màn Đóng gói ghi "Đã chuyển sang Vận chuyển". |
| V5 | Tab **Chờ hãng lấy** → **In phiếu bàn giao**; **In vận đơn** để in lại | Biên bản bàn giao, nhãn in lại được |
| V6 | **Mô phỏng hãng báo trạng thái**: *Đã lấy hàng* → **Áp dụng** → *Đang giao* → *Giao thành công* | Nhóm **Đã giao**; shop Chợ Phiên cập nhật đơn *Đã giao* |
| V7 | (nhánh lỗi, nhóm khác) mô phỏng *Giao thất bại* → *Đang hoàn về shop* | Vận đơn **Đang hoàn về**, chủ shop nhận thông báo, tự sinh phiếu hoàn |

---

## 5. Bảng ghi kết quả

Mã nhóm: `NG-______________` · Người test: ______ · Giờ bắt đầu: ______

| Bước | Đạt | Lỗi / ghi chú (chụp màn hình nếu lỗi) |
|---|---|---|
| L1 Đơn mới — cần lấy, chưa quét được | ☐ | |
| L2 Bắt đầu lấy hàng | ☐ | |
| L3 Kho không đổi người được | ☐ | |
| L4–L6 Quét lấy, hoàn tất, ra kế hoạch | ☐ | |
| D1–D2 Bắt đầu đóng gói | ☐ | |
| D3–D6 Quét bằng điện thoại | ☐ | |
| D7–D8 Kiểm âm quét | ☐ | |
| D9–D11 In phiếu, in tem | ☐ | |
| D12–D14 Ảnh kiện qua điện thoại | ☐ | |
| D15 Niêm phong → Đã đóng gói | ☐ | |
| D16–D17 Lệch cân / thiếu ảnh | ☐ | |
| R1–R6 Ràng buộc điện thoại (AOFP-527) | ☐ | |
| V1–V4 Quét tem, tạo vận đơn, nhãn | ☐ | |
| V5–V6 Bàn giao, giao thành công | ☐ | |
| V7 Giao thất bại → hoàn | ☐ | |

---

## 6. Sự cố thường gặp

| Sự cố | Cách xử lý |
|---|---|
| Đơn không về sau 1 phút | Admin → **Đồng bộ đơn** → Chợ Phiên → đồng bộ ngay |
| Không thấy nút **Bắt đầu lấy hàng** | Nhóm không ở *Đơn mới — cần lấy*, hoặc đang đăng nhập vai khác Kho/Admin |
| Kẹt ở *Đã lấy xong — đang tính kế hoạch* > 30 giây | Màn Đóng gói, nhóm đó → **Tính lại** |
| Điện thoại báo "Mã này đã đóng" / "đang dùng trên một điện thoại khác" | Máy tính đã bấm Xong/Ngắt, mã quá hạn (ảnh 10 phút, quét 60 phút), hoặc máy khác quét trước. Trên máy tính bấm lại nút để lấy mã mới. |
| Trang quét báo "chưa đọc được mã vạch" | Mở link bằng **Chrome** (Safari iPhone, Samsung Internet có thể không đọc được). Vẫn gõ SKU tay được. |
| Quét trên điện thoại mà web không thấy gì | Web phải còn mở trang Đóng gói và chưa bấm **Ngắt**. Kiểm khung xanh có ghi "đã nhận N mã" không. |
| Ảnh chụp không về web | Giữ hộp **Chụp bằng điện thoại** mở tới khi ảnh hiện; đóng hộp sớm thì ảnh không được thêm |
| Bấm in không thấy gì | Cho phép popup cho `optipack.io.vn` |
| **Bắt đầu giao** báo lỗi GHN | Đọc lỗi; thường do địa chỉ → **Sửa địa chỉ** chọn lại phường. GHN staging chậm thì bấm lại sau 10 giây. |
| Lỗi xung đột phiên bản (409) | Người khác vừa sửa cùng nhóm: tải lại trang |

## 7. Dọn dẹp sau test

- Nhóm chưa giao xong: Admin huỷ ở **Nhóm đơn** để nhả giữ tồn, hoặc khách huỷ trên shop khi đơn còn *Chờ xử lý*: `node docs/demo/place-demo-orders.mjs cancel chau KA-…`.
- Nhóm đã giao: giữ làm dữ liệu lịch sử.
