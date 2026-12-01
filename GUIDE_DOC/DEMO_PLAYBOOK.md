# OptiPackAI — Sổ tay trình diễn hệ thống (Demo Playbook)

> 🆕 31/10/2026 — **Quy chuẩn đóng gói thời trang** (túi niêm phong, giày luôn vào thùng, kiện gộp nhiều đơn AURELLE): Phần H, mục 8c.
> 🆕 14/10/2026 — Giao hàng qua **GHN** (báo giá phí thật, vận đơn GHN, nút mô phỏng trạng thái, hoàn hàng + thu hồi vật tư): kịch bản 5 phút ở `GHN_INTEGRATION_GUIDE.md` mục 11.6. Cài đặt: chạy `scripts/seed-ghn-carrier.ts`, đặt `CARRIER_MANUAL_STATUS_ENABLED=true`.

| Thông tin         | Giá trị                                                                                                                                                                                            |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Phiên bản         | 1.1 — 07/10/2026 (thêm script chuyển dữ liệu id ở 1.2, 4 dòng xử lý sự cố ở mục 10) · 1.0 — 27/09/2026                                                                                                                                                                                   |
| Phạm vi           | Toàn bộ luồng sau đồng bộ đơn: kho & SKU → lấy hàng → đóng gói & vật liệu → giao hàng → trả / đổi hàng → chống bán lố                                                                              |
| Thời lượng        | Bản đầy đủ ~25 phút · Bản rút gọn trước hội đồng ~12 phút (Mục 9)                                                                                                                                  |
| Tài liệu chi tiết | `INTEGRATION_GUIDE_WAREHOUSE.md`, `INTEGRATION_GUIDE_SKU_STOCK_K4_K5.md`, `INTEGRATION_GUIDE_SHIPPING.md`, `INTEGRATION_GUIDE_PACKAGING_MATERIALS.md`, `INTEGRATION_GUIDE_OPERATIONS_UTILITIES.md` |

Mỗi bước trình bày theo cấu trúc: **Vai trò → Màn hình → Thao tác → API tương ứng → Kết quả cần thấy.** Cột API giúp kiểm tra bằng Swagger/Postman khi giao diện chưa hoàn thiện.

---

## 1. Chuẩn bị môi trường (thực hiện trước buổi demo)

### 1.1. Cấu hình

Thêm vào `.env` của BE để không phải chờ thời gian thực:

```
SHIPMENT_MIN_RETRY_GAP_MINUTES=1
SHIPMENT_DUE_BUSINESS_HOURS=0
```

### 1.2. Lệnh chạy

```bash
cd be
npx ts-node -r dotenv/config scripts/migrate-sku-bin-assignment-multibin.ts   # 1 lần mỗi môi trường
npx ts-node -r dotenv/config scripts/backfill-order-group-counts.ts            # 1 lần mỗi môi trường (01/10/2026) — số đơn còn hiệu lực/đã hủy cho nhóm đơn cũ
npx ts-node -r dotenv/config scripts/migrate-objectid-fields.ts --apply       # 1 lần mỗi môi trường (07/10/2026) — đổi id lưu dạng chuỗi sang ObjectId (chạy không --apply để xem trước)
npm run start:dev                                                              # khởi động lại để tạo index mới
```

### 1.3. Tài khoản

| Vai trò              | Dùng cho                                                                                                              |
| -------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Admin                | Cấu hình kho, SKU, vật liệu (🔄 22/10: không còn giả lập trả/đổi hàng — khách gửi trên website AURELLE)            |
| Store Owner          | Duyệt trả/đổi hàng, nhận thông báo                                                                                    |
| Warehouse Staff      | Xem tồn theo ô, nhập thêm hàng, lấy hàng, kiểm kê, nhận và kiểm hàng hoàn (quyền xem ô và nhập hàng có từ 01/10/2026) |
| Packaging Staff      | Duyệt gợi ý đóng gói, đóng gói                                                                                        |
| Shipping Coordinator | Các thao tác giao hàng                                                                                                |

Mở mỗi vai trò trong một cửa sổ trình duyệt riêng (hoặc chế độ ẩn danh) để chuyển vai nhanh.

### 1.4. Dữ liệu cần có

- Shop Lazada đã kết nối, đơn và sản phẩm đã đồng bộ (`GET /product-master` có dữ liệu).
- Ít nhất **3 nhóm đơn** chứa cùng 1 SKU áo (gọi là SKU-DEMO), ở trạng thái đang lấy hàng. Nếu chưa có, đặt đơn thử trên shop Lazada.
- 2 SKU Lazada khác nhau cùng đại diện 1 sản phẩm (tình huống 2 listing), gọi là LISTING-1 và LISTING-2.

---

## 2. Dựng dữ liệu nền (Admin, ~5 phút — có thể làm trước)

| #   | Màn hình     | Thao tác                                                                                   | API                                        | Kết quả                             |
| --- | ------------ | ------------------------------------------------------------------------------------------ | ------------------------------------------ | ----------------------------------- |
| 2.1 | Kho          | Tạo kho `WH-HCM-01`                                                                        | `POST /warehouse/warehouses`               | Kho mới, `isActive: true`           |
| 2.2 | Kho → Khu    | Tạo khu `KA`                                                                               | `POST /warehouse/warehouses/:id/zones`     | Khu `KA`                            |
| 2.3 | Danh mục     | Tạo `AO` (cấp 1), `ATHUN` (cấp 2, size S/M/L/XL)                                           | `POST /categories` ×2                      | Cây 2 cấp                           |
| 2.4 | Màu          | Tạo `DEN`, `TRANG`, `VANG`                                                                 | `POST /colors` ×3                          | 3 màu                               |
| 2.5 | Kho → Tạo kệ | Dãy D1, bên P, kệ 02, danh mục ATHUN, 4 tầng (XL/L/M/S), 3 ô (Đen/Trắng/Vàng), sức chứa 30 | `POST /warehouse/zones/:zoneId/racks`      | 12 ô `KA-D1-P02-T01-1` … `T04-3`    |
| 2.6 | Vật liệu     | Khai `BOX-S`, `BOX-M`, `BOX-L`, `BUBBLE` (kích thước và đơn giá theo guide vật liệu)       | `POST /packaging-materials` ×4             | Danh mục vật liệu                   |
| 2.7 | Vật liệu     | Nhập 20 thùng mỗi loại, 50 Bubble                                                          | `POST /packaging-materials/:code/purchase` | `qtyNew` tăng                       |
| 2.8 | Tồn kho      | Gán LISTING-1 vào ô `KA-D1-P02-T03-1`, tồn 6; gán LISTING-2 cùng ô, tồn 4                  | `POST .../sku-bin-assignments` ×2          | 2 dòng tồn riêng, `masterSku: null` |

---

## 3. Phần A — Kho và SKU nội bộ (~5 phút)

| #   | Vai trò   | Thao tác                                    | API                                                                                    | Kết quả cần thấy                            | Thông điệp trình bày                              |
| --- | --------- | ------------------------------------------- | -------------------------------------------------------------------------------------- | ------------------------------------------- | ------------------------------------------------- |
| A1  | Admin     | Mở màn tồn kho                              | `GET .../sku-bin-assignments`                                                          | 2 dòng: LISTING-1 = 6, LISTING-2 = 4        | Cùng 1 sản phẩm nhưng hệ thống đang ghi nhận 2 mã |
| A2  | Admin     | Tạo SKU nội bộ: ATHUN · mẫu 5 · DEN · M     | `POST /master-skus`                                                                    | Mã tự sinh `ATHUN-005-DEN-M`                | Mã do hệ thống sinh theo quy ước                  |
| A3  | Admin     | Thử tạo với size `XXL`                      | `POST /master-skus`                                                                    | `400 MSKU_SIZE_NOT_IN_SCALE`                | Kiểm tra theo thang size của danh mục             |
| A4  | Admin     | Màn "SKU chưa nối" → nối LISTING-1          | `GET /master-skus/unmapped-seller-skus` → `POST /master-skus/ATHUN-005-DEN-M/mappings` | Dòng tồn LISTING-1 có `masterSku`           | Tồn chuyển sang tính theo SKU nội bộ              |
| A5  | Admin     | Nối LISTING-2                               | `POST .../mappings`                                                                    | Còn **1 dòng, tồn 10**                      | Tồn 2 listing được gộp đúng với thực tế           |
| A6  | Admin     | Mở sổ cái của dòng tồn                      | `GET .../movements`                                                                    | Dòng `transfer_in +4`, `refType: sku_merge` | Mọi thay đổi tồn đều có dấu vết                   |
| A7  | Admin     | Thử bỏ nối LISTING-2                        | `DELETE /master-skus/mappings/:id`                                                     | `409 MAP_HAS_POOLED_STOCK`                  | Tồn đã gộp không thể tách mà không có căn cứ      |
| A8  | Warehouse | Kiểm kê ô: đếm được 10, lý do "Đếm định kỳ" | `POST .../adjust`                                                                      | Sổ cái dòng `adjust`, chênh lệch 0          | Kiểm kê khớp vẫn được lưu làm bằng chứng          |

---

## 4. Phần B — Chống bán lố (~4 phút)

Chuẩn bị: nhóm đơn G1 và G2 cùng cần 1 SKU-DEMO (là LISTING-1 hoặc LISTING-2).

| #   | Vai trò     | Thao tác                                       | API                                               | Kết quả cần thấy                                                                                           |
| --- | ----------- | ---------------------------------------------- | ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| B1  | Warehouse   | Kiểm kê ô về **1** cái (lý do "Chuẩn bị demo") | `POST .../adjust`                                 | Tồn = 1                                                                                                    |
| B2  | Admin       | Nhóm đơn G1 → "Tính lại giữ chỗ"               | `POST /order-groups/G1/stock-reservation/recheck` | `stockShortage: false`                                                                                     |
| B3  | Admin       | Nhóm đơn G2 → "Tính lại giữ chỗ"               | `POST /order-groups/G2/stock-reservation/recheck` | `stockShortage: true`, thiếu 1; Store Owner nhận thông báo `stock_shortage`                                |
| B4  | Store Owner | Mở chuông thông báo, mở danh sách nhóm đơn     | `GET /notifications`, `GET /order-groups`         | Nhóm G2 mang nhãn **Thiếu hàng**                                                                           |
| B5  | Admin       | Tra tồn khả dụng                               | `GET /stock-availability?...`                     | Tồn thực 1 · Đã giữ 1 · Khả dụng 0                                                                         |
| B6  | Warehouse   | Nhập thêm 5 cái                                | `POST .../restock`                                | Tồn = 6; sổ cái có dòng `receive` ghi tên nhân viên kho (Warehouse Staff gọi được route này từ 01/10/2026) |
| B7  | Admin       | G2 → "Tính lại giữ chỗ"                        | `POST .../recheck`                                | `stockShortage: false`                                                                                     |

Thông điệp: nhóm đơn thiếu hàng được phát hiện ngay khi đơn về, không phải khi nhân viên đã tới kệ. Khi hai đơn về cùng thời điểm, giao dịch cơ sở dữ liệu đảm bảo chỉ một đơn giữ được món cuối.

---

## 5. Phần C — Lấy hàng, đóng gói và vật liệu (~4 phút)

| #   | Vai trò   | Thao tác                                                                  | API                                                | Kết quả cần thấy                                               |
| --- | --------- | ------------------------------------------------------------------------- | -------------------------------------------------- | -------------------------------------------------------------- |
| C1  | Warehouse | Mở Picking List của G1                                                    | `GET /warehouse/:warehouseId/picking-list/G1`      | Có `bin_code`, `bin_location_id`, `master_sku`                 |
| C2  | Warehouse | Quét SKU tại ô, xác nhận lấy xong                                         | `POST .../pick-item` → `POST .../fulfillment/pick` | Tồn giảm; giữ chỗ chuyển `released`                            |
| C3  | Packaging | Mở kế hoạch đóng gói (tự tính khi lấy xong), duyệt                        | `GET .../packing-plan` → `POST .../packing-plan/approve` | Kế hoạch `approved`, nhóm `approved_for_packing`          |
| C4 🔄 09/10 | Packaging | Đổi thùng kiện 1 sang `BOX-L` (`change-box` trước khi duyệt, hoặc `change-box-in-session` khi đang đóng) → `start` → quét từng món (`parcels/:no/scan`) → `seal` từng kiện; thử cân lệch để thấy kiện bị giữ, nhờ **người khác** `review accept`. (Bản cũ dùng `POST .../fulfillment/pack` + `materials_used` — route đã gỡ 04/10) | `POST .../packing-plan/start`, `.../scan`, `.../seal`, `.../review` (lối tắt không quét: `POST .../packing-plan/pack`) | Kiện `sealed`/`held` đúng ngưỡng; kiện cuối → nhóm `packed`; sổ thùng có 1 dòng/kiện |
| C5  | Admin     | Màn vật liệu                                                              | `GET /packaging-materials`                         | `BOX-L` giảm 1 (mới hoặc tái sử dụng — ưu tiên tái sử dụng) |
| C6 🆕 09/10 | Packaging | (tùy chọn) Từ chối 1 kế hoạch vì áo bẩn → "Trả về lấy hàng" khai SKU ×1 | `POST .../packing-plan/reject` → `POST .../packing-plan/back-to-picking` | Nhóm về `picking`; kho quét bù 1 món, xác nhận lấy xong → kế hoạch mới tự tính |

Thông điệp: kho vật liệu phản ánh đúng thùng/vật tư của từng kiện; niêm phong kiện và trừ tồn được cập nhật trong cùng một giao dịch.

---

## 6. Phần D — Giao hàng (~5 phút)

Chuẩn bị: 3 nhóm đơn đã `packed` (G1 từ Phần C, và G3, G4).

### D-1. Giao thành công

| #   | Vai trò     | Thao tác                                 | API                           | Kết quả cần thấy                                  |
| --- | ----------- | ---------------------------------------- | ----------------------------- | ------------------------------------------------- |
| D1  | Coordinator | Danh sách chờ giao → G1 → "Bắt đầu giao" | `POST /shipments`             | Vận đơn `out_for_delivery`, có `dueAt`            |
| D2  | Coordinator | "Giao thành công"                        | `POST /shipments/:id/deliver` | `delivered`; nhóm đơn `delivered`                 |
| D3  | Coordinator | Mở tab "Hành trình"                      | `GET /shipments/:id/events`   | Dòng thời gian đầy đủ người thao tác và thời điểm |

> 🆕 **23/10/2026 — khách AURELLE theo dõi đơn:** mở song song trang **Đơn của tôi → chi tiết đơn** trên website :3001 khi làm Phần C–D với 1 đơn AURELLE. Thanh 7 bước tự cập nhật (≤ 30 giây, cộng ≤ 1 phút hàng đợi ghi ngược): đặt xong → **Đặt hàng**; quét món đầu tiên → **Đang chuẩn bị**; đóng gói xong → **Đã đóng gói**; tạo vận đơn → **Chờ hãng lấy hàng** (có hãng + mã); GHN mô phỏng "đã lấy hàng" → **Đang vận chuyển**; "đang giao" → **Đang giao tới bạn**; giao xong → **Đã nhận hàng**. Giao thất bại (D-2) → bước "Đang giao tới bạn" báo đỏ kèm lý do.

### D-2. Giao thất bại, giao lại, hoàn về kho

| #   | Vai trò     | Thao tác                                                                 | API                                  | Kết quả cần thấy                                                                       |
| --- | ----------- | ------------------------------------------------------------------------ | ------------------------------------ | -------------------------------------------------------------------------------------- |
| D4  | Coordinator | G3 → "Bắt đầu giao" → "Giao thất bại", lý do _Không liên lạc được khách_ | `POST /shipments/:id/fail`           | `delivery_failed`; `nextAttemptNotBefore` = +1 phút; thông báo `delivery_failed`       |
| D5  | Coordinator | Bấm "Giao lại" ngay                                                      | `POST /shipments/:id/retry`          | `409 SHP_RETRY_TOO_EARLY`                                                              |
| D6  | Coordinator | Chờ 1 phút → "Giao lại"                                                  | `POST .../retry`                     | `out_for_delivery`, lần giao 2                                                         |
| D7  | Coordinator | "Giao thất bại" lần 2                                                    | `POST .../fail`                      | Hệ thống tự chuyển `returning_to_warehouse`; thông báo `delivery_returning` (critical) |
| D8  | Warehouse   | "Nhận hàng hoàn"                                                         | `POST /shipments/:id/receive-return` | `returned_to_warehouse`; phiếu hoàn `failed_delivery` được tạo tự động                 |

### D-3. Khách từ chối và vận đơn quá hạn

| #   | Vai trò     | Thao tác                                         | API                            | Kết quả cần thấy                                                           |
| --- | ----------- | ------------------------------------------------ | ------------------------------ | -------------------------------------------------------------------------- |
| D9  | Coordinator | G4 → "Bắt đầu giao"                              | `POST /shipments`              | `dueAt` = thời điểm hiện tại (cấu hình demo 0 giờ)                         |
| D10 | Admin       | "Quét quá hạn ngay"                              | `POST /shipments/overdue-scan` | `{ "flagged": 1 }`; G4 mang nhãn **Quá hạn**; thông báo `delivery_overdue` |
| D11 | Coordinator | G4 → "Giao thất bại", lý do _Khách từ chối nhận_ | `POST .../fail`                | Hoàn về kho ngay ở lần giao đầu tiên                                       |

Thông điệp: các quy tắc nghiệp vụ được hệ thống thực thi — không thể kết thúc đơn bằng cách bấm liên tục, khách từ chối được xử lý ngay, đơn trễ hạn được cảnh báo chủ động.

---

## 7. Phần E — Kiểm hàng hoàn, hàng cách ly, tái sử dụng vật liệu (~4 phút)

| #   | Vai trò   | Thao tác                                                                                                                                | API                                                                           | Kết quả cần thấy                                                            |
| --- | --------- | --------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| E1  | Warehouse | Danh sách phiếu trả → phiếu `failed_delivery` của G3                                                                                    | `GET /returns?status=received`                                                | Phiếu ở bước chờ kiểm                                                       |
| E2  | Warehouse | Kiểm hàng: 1 sản phẩm _Nhập lại kho_ (chọn ô), 1 sản phẩm _Cách ly_; vật liệu: `BOX-M` Dùng lại được (đã gỡ nhãn) | `POST /returns/:id/inspect`                                                   | Phiếu `closed`; tồn tăng 1; `BOX-M.qtyReused` +1; `BUBBLE.qtyInternal` tăng |
| E3  | Warehouse | Thử chọn Dùng lại được khi chưa tick "Đã gỡ nhãn cũ"                                                                                            | `POST .../inspect`                                                            | `400 PKG_OLD_LABEL_NOT_REMOVED`                                             |
| E4  | Warehouse | Màn "Hàng cách ly" → dòng vừa cách ly → _Nhập lại kho_                                                                                  | `GET /returns/quarantine` → `POST /returns/:id/quarantine/:lineIndex/resolve` | Dòng biến mất khỏi danh sách; tồn tăng; sổ cái `return_restock`             |
| E5  | Packaging | Đóng gói 1 nhóm đơn gợi ý `BOX-M`, không khai vật liệu                                                                                  | `POST .../pack`                                                               | Hệ thống dùng thùng tái sử dụng, `savingVnd` = đơn giá thùng                |
| E6  | Admin     | Màn thống kê vật liệu                                                                                                                   | `GET /packaging-materials/savings`                                            | Tổng tiết kiệm, tỷ lệ tái sử dụng, số dùng nội bộ, số loại bỏ               |
| E7  | Warehouse | (Chỉ khi còn tồn cũ dùng nội bộ) Xuất 1 Bubble dùng nội bộ                                                                                                        | `POST /packaging-materials/BUBBLE/internal-use`                               | `qtyInternal` giảm; sổ cái `internal_use`                                   |

---

## 8. Phần F — Trả hàng và đổi hàng qua website AURELLE (~5 phút)

> 🔄 **22/10/2026:** đã **bỏ giả lập trả hàng** cho mọi sàn (`POST /returns` trả `410 RMA_SIMULATION_DISABLED`). Demo trả/đổi hàng **chỉ bằng đơn AURELLE**: khách tự gửi yêu cầu trên website, phiếu tự về OptiPack. Phiếu hoàn khi giao thất bại (Phần D-2, E) vẫn tự tạo như cũ, cả Lazada lẫn AURELLE.

Chuẩn bị: chạy BE :3000, mock AURELLE :4000 (`npm run dev:aurelle`), website :3001. Một đơn AURELLE đã **giao thành công** (đặt trên :3001 → lấy → đóng → giao ở Phần C, D-1). Biến thể đổi sang (cùng sản phẩm, khác size) còn hàng trên website.

| #   | Vai trò                 | Thao tác                                                                                   | API                                                                  | Kết quả cần thấy                                                                                 |
| --- | ----------------------- | ------------------------------------------------------------------------------------------ | -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| F1  | Khách (:3001)           | Tài khoản → Đơn hàng → đơn đã giao → **Đổi hàng**: trả size L, chọn đổi sang size M         | `GET /storefront/orders/:id/exchange-options` → `POST /storefront/orders/:id/returns` (`type: exchange`) | Yêu cầu "Chờ cửa hàng duyệt"                                                     |
| F2  | —                       | Chờ ≤ 2 phút (hoặc webhook ngay)                                                           | Cron `marketplace-returns-sync`                                      | OptiPack màn **Trả hàng** có phiếu mới, ghi "Khách tự yêu cầu trên AURELLE · #mã"; Store Owner nhận `return_requested` |
| F3  | Store Owner             | **Duyệt**                                                                                  | `POST /returns/:id/approve`                                          | `awaiting_receipt`; website hiện "Đã duyệt — gửi hàng về cửa hàng"                               |
| F4  | Warehouse               | "Nhận hàng trả" → "Kiểm hàng" (nhập lại kho)                                               | `POST .../receive` → `POST .../inspect`                              | Phiếu `closed`, `replacementStatus: created`; nhóm đơn mới **Đơn đổi hàng** `EXC-...` đã giữ chỗ |
| F5  | Kho → Đóng gói → Vận chuyển | Đưa đơn thay thế qua lấy hàng → đóng gói → giao                                       | Các bước C, D-1                                                      | 🆕 Website: trang yêu cầu đổi hiện khối **Hàng đổi** (đã đóng gói → đang giao → đã giao) kèm hãng + mã vận đơn |
| F6  | Khách (:3001)           | Gửi 1 yêu cầu trả hàng khác rồi **Hủy yêu cầu** khi chưa duyệt                             | `POST /storefront/returns/:id/cancel`                                | Phiếu OptiPack tự chuyển `canceled`                                                              |
| F7  | Admin                   | Màn Trả hàng không còn nút "Tạo phiếu"; thử `POST /returns` qua Swagger                     | `POST /returns`                                                      | `410 RMA_SIMULATION_DISABLED`                                                                    |

Thông điệp: trả/đổi hàng đi đúng luồng thật — khách khởi tạo, cửa hàng duyệt, kho nhận và kiểm, hàng đổi được giao lại và khách theo dõi được trên website.

---

## 8b. Phần G — Người bán hủy đơn, giao thiếu, tồn khớp 2 bên (~4 phút)

Chuẩn bị: như Phần F. 1 sản phẩm AURELLE có SKU đúng quy tắc, kho OptiPack còn **1** đơn vị của 1 SKU.

| #  | Vai trò            | Thao tác | API | Kết quả cần thấy |
| -- | ------------------ | -------- | --- | ---------------- |
| G1 | Admin website (:3001/admin) | Thêm biến thể **chưa** có ở kho | `POST /storefront/admin/products` | Ô tồn có cảnh báo đỏ; trang sản phẩm hiện "Hết hàng" |
| G2 | — | Chờ ≤ 1 phút | Đồng bộ catalog + đẩy tồn | OptiPack tự tạo SKU nội bộ cùng mã (nếu danh mục/màu hợp lệ), website hiện tồn kho OptiPack |
| G3 | Khách | Đặt 2 đơn, mỗi đơn 1 cái SKU chỉ còn 1 | `POST /storefront/orders` | Đơn thứ 2 bị chặn `OUT_OF_STOCK` hoặc vào nhóm thiếu hàng |
| G4 | Store Owner OptiPack | Chi tiết đơn AURELLE chưa giao → **Hủy đơn (người bán)** "Sản phẩm đã hết hàng" | `POST /order-groups/orders/:id/seller-cancel` | ≤ 1 phút website: "Người bán đã hủy" + lý do; tồn website trả lại |
| G5 | Warehouse → Packaging | Đơn 2 sản phẩm, kho chỉ có 1 → báo thiếu → **Giao phần có sẵn** | `report-missing` → `decide-partial approve` | Website: dòng "Giao thiếu 1 — không tính tiền", "Giảm trừ do giao thiếu" |
| G6 | Khách → Store/Kho | Trả hàng 1 sản phẩm → duyệt → nhận → kiểm | Luồng Phần F | Trang yêu cầu "Đã hoàn …₫"; đơn "Đã hoàn tiền một phần" |

Thông điệp: website không bao giờ bán quá số kho OptiPack có; mọi quyết định của kho (hủy, giao thiếu, hoàn tiền) hiện lại cho khách đúng lý do và đúng số tiền.

---

## 8c. Phần H — Quy chuẩn đóng gói thời trang (AOFP-224, ~6 phút)

> 🆕 31/10/2026. Quy chuẩn: [`docs/PACKAGING_STANDARD.md`](../docs/PACKAGING_STANDARD.md). **FE chưa có màn cho phần này** (checklist FE mục 7) → thao tác bằng Swagger (`http://localhost:3000/api/docs`) hoặc Postman; màn Packaging hiện kế hoạch như cũ, khung 3D chưa vẽ túi niêm phong (hiện như thùng dẹt).

**Thông điệp:** "Không phải lúc nào cũng cần thùng." Engine chọn lớp ngoài theo **bảo vệ hàng → cước GHN theo bậc → vật liệu**: áo vào túi niêm phong, giày luôn vào thùng, đơn AURELLE cùng người nhận đóng chung 1 kiện.

### H.0. Chuẩn bị (trước buổi demo)

1. Chạy BE **từ nhánh `feature/packaging-standard`** (PR #29). Nếu đang ở worktree `OptiPackAI-packaging`: chép `be/.env` từ thư mục chính sang `OptiPackAI-packaging/be/.env`, rồi `npm run dev:be` trong worktree (tắt BE ở thư mục chính để khỏi trùng cổng 3000).
2. Seed túi niêm phong + giấy chèn (chạy 1 lần, trong `be/`):
   ```bash
   npx ts-node -r dotenv/config scripts/seed-packaging-mailers.ts      # MAILER-20X30 / 25X35 / 32X45 / 38X52
   npx ts-node -r dotenv/config scripts/seed-packaging-materials.ts    # thêm KRAFT-PAPER, TISSUE-PAPER
   ```
3. Bật túi niêm phong (Admin): `PUT /packing/settings` body `{ "mailer_enabled": true }` → response `mailerEnabled: true`. **Chỉ bật cho demo** — chưa xác nhận GHN nhận túi làm lớp ngoài duy nhất.
4. Hồ sơ SKU (Warehouse/Admin, `PUT /product-master/:id/packaging-profile`) — có sẵn 3 SKU đã `ready`:
   - **SKU-AO**: `product_category: "t_shirt"`, size M ~ `24 × 30 × 2.5` cm, `0.2` kg, `can_fold_in_half: true` (`outer_requirement` để trống = mặc định `mailer_ok`).
   - **SKU-GIAY**: `product_category: "shoes"` (mặc định `box_required`), hộp ~ `33 × 22 × 12` cm.
   - **SKU-TUI**: `product_category: "bag"`, `outer_requirement: "box_required"` (túi xách form cứng).
5. Có 1 tài khoản **Packaging Staff role 2** (kiểm `GET /packing/staff` có tên) để kế hoạch tự giao người đóng.

### H.1. Các tình huống

| #  | Vai trò | Thao tác | API | Kết quả cần thấy |
|----|---------|----------|-----|------------------|
| H1 | Khách → Warehouse | Đặt 1 đơn AURELLE **1 SKU-AO**; kho lấy xong | Website AURELLE → `POST .../fulfillment/pick` | ~10 giây sau nhóm `pending_approval`, kế hoạch tự giao người đóng |
| H2 | Packaging | Mở kế hoạch | `GET /order-groups/:groupId/packing-plan` | `parcels[0].box.kind = "mailer"`, `box.code = "MAILER-25X35"`, món `folded: true`, không có vật liệu chèn |
| H3 | (giải thích) | So với thùng | — | Cân tính cước = `max(estimatedWeightG, volumetricWeightG)` làm tròn lên bậc 500 g → **0,5 kg**. Cùng áo vào thùng mẫu phải dùng `BOX-M` → bậc **4 kg** (khối lượng quy đổi = D×R×C/**5000**, đúng công thức GHN) |
| H4 | Khách → Warehouse → Packaging | Đơn **1 SKU-AO + 1 SKU-GIAY** | như H1–H2 | Mặc định **1 thùng chung** (giày dưới, áo nằm phẳng trên); `orders[0].explanation` có dòng nhắc **§6** — tách túi + thùng không rẻ hơn đủ **5.000đ** |
| H5 | Khách → … → Packaging | Đơn **1 SKU-TUI** | như H1–H2 | Vào **thùng** (`box_required`), vật liệu có `kraft_paper` (nhồi giữ form) |
| H6 | Khách → Warehouse | Cùng 1 người nhận đặt **2 đơn AURELLE** (A: 1 SKU-AO, B: 1 SKU-AO) → 2 đơn vào chung 1 nhóm → kho lấy xong | `GET /order-groups/:groupId` (`orders` có 2 đơn) | Nhóm 2 đơn |
| H7 | Packaging | Mở kế hoạch nhóm H6 | `GET .../packing-plan` | **1 kiện** cho cả 2 đơn: `orderIds` có 2 id, `platformOrderIds` = [A, B], `shareGroup` ≠ null; mã món dạng `A/SKU-AO#1`, `B/SKU-AO#1`, mỗi món có `orderId` riêng; `explanation` có dòng **§8** |
| H8 | Packaging | Đóng kiện, in giấy tờ | `POST .../packing-plan/start` → `scan` → `seal`; `GET /documents/...` phiếu đóng gói + tem | **2 phiếu đóng gói** (mỗi đơn 1 tờ, kẹp chung kiện); tem vận đơn ghi mã đơn **"A + B"** |
| H9 | Shipping | Tạo vận đơn GHN → mô phỏng giao xong | `POST /shipments` (`carrier_code: "GHN"`) → `POST /shipments/:id/carrier/simulate` `{ "status": "delivered" }` | 1 mã GHN; website AURELLE hiện **cùng mã vận đơn và "Đã giao" ở cả đơn A và B** |
| H10 | So sánh | Lặp H6 với **2 đơn Lazada** cùng người nhận | — | Lazada **vẫn mỗi đơn 1 kiện** (sàn quản lý vận đơn theo đơn) |

### H.2. Câu hỏi hay gặp

- **Vì sao không bật túi niêm phong mặc định?** Văn bản GHN hướng dẫn quần áo "bọc nylon rồi cho vào thùng", chưa nói rõ nhận túi niêm phong là lớp ngoài duy nhất → gửi thử 1 đơn thật rồi mới bật.
- **Kích thước gấp lấy ở đâu?** Khuôn gấp chuẩn theo size (PACKAGING_STANDARD §5.2) là **giả định**; kho đo món thật và ghi đè vào hồ sơ SKU.
- **Đơn gộp nhờ quy tắc bổ sung (AOFP-223), khác tên người nhận, có đóng chung không?** Không — chỉ đơn cùng khoá gộp cơ bản mới chung kiện, để mỗi tem có đúng 1 người nhận.
- **Hủy 1 đơn trong kiện gộp sau khi đã niêm phong?** Kiện chuyển `to_unpack` → tháo, lấy hàng đơn hủy ra, tính lại, niêm phong lại.
- **Kiện gộp có chứng minh tối ưu bằng CP-SAT không?** Chưa — chỉ BRKGA; giải thích ghi rõ điều này.

### H.3. Sau demo

`PUT /packing/settings` `{ "mailer_enabled": false }` nếu chưa xác nhận với GHN.

---

## 9. Kịch bản rút gọn trước hội đồng (~12 phút)

| Thời gian     | Nội dung                                        | Các bước                                      |
| ------------- | ----------------------------------------------- | --------------------------------------------- |
| 0:00 – 2:30   | Gộp tồn 2 listing vào SKU nội bộ                | A1, A2, A4, A5, A6                            |
| 2:30 – 5:00   | Chống bán lố món cuối cùng                      | B1, B2, B3, B4                                |
| 5:00 – 6:30   | Đóng gói với vật liệu thực tế                   | C4, C5                                        |
| 6:30 – 9:00   | Giao thất bại, khoảng cách giao lại, tự hoàn về | D4, D5, D6, D7, D8                            |
| 9:00 – 11:00  | Kiểm hàng hoàn, tái sử dụng thùng, tiết kiệm    | E2, E5, E6                                    |
| 11:00 – 12:00 | Đổi hàng tạo đơn thay thế                       | F1, F3, F4, F5 (chuẩn bị sẵn phiếu ở bước F3) |

### Câu hỏi thường gặp

| Câu hỏi                                       | Trả lời                                                                                                                           |
| --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Chỉ kết nối Lazada thì gộp tồn có ý nghĩa gì? | Một sản phẩm thường có nhiều listing trên cùng sàn; khi kết nối thêm sàn hoặc shop khác, cơ chế giữ nguyên                        |
| SKU chưa nối thì sao?                         | Hệ thống tính tồn theo SKU sàn như trước; báo cáo `unpooled-stock` liệt kê phần còn lại                                           |
| Hai đơn về cùng lúc tranh món cuối?           | Mỗi khóa tồn có một bản ghi tổng được ghi trong giao dịch; giao dịch đến sau được chạy lại với số liệu mới nên không giữ vượt tồn |
| Có chặn khách đặt trên Lazada khi hết hàng?   | Hệ thống không ghi ngược tồn lên sàn; phát hiện thiếu hàng ngay khi đơn về để xử lý sớm                                           |
| Vì sao đơn đổi hàng có giá trị 0?             | Chênh lệch giá do sàn xử lý; hệ thống quản lý hàng hóa và vận hành                                                                |
| Tái sử dụng thùng có an toàn không?           | Chỉ thùng nhân viên đánh giá dùng lại được và đã gỡ nhãn cũ; nhân viên thấy thùng không còn dùng được thì mở niêm phong và báo hỏng                                             |

---

## 10. Xử lý sự cố khi demo

| Hiện tượng                               | Nguyên nhân                                                                       | Cách xử lý                                                             |
| ---------------------------------------- | --------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| Nối SKU báo `MAP_SELLER_SKU_UNKNOWN`     | Sản phẩm chưa đồng bộ                                                             | Admin gọi `POST /product-master/sync` (hoặc chờ cron mỗi giờ)          |
| Picking List "CHƯA GÁN VỊ TRÍ" / quét báo thiếu tồn dù đã gán ô | BE chưa phải bản 07/10/2026 | Cập nhật BE, khởi động lại, chạy `migrate-objectid-fields.ts --apply` |
| Nhập thêm hàng (`restock`) báo 404 | BE chưa phải bản 07/10/2026 | Như trên; tạm thời dùng kiểm kê (`adjust`) để tăng tồn |
| Thông báo cũ không hiện ở chuông | Chưa chạy script chuyển dữ liệu id | Chạy `migrate-objectid-fields.ts --apply` |
| Gợi ý đóng gói không khớp số đã quét | Nhóm đơn quét trước khi chạy script | Chạy script, rồi tạo lại gợi ý |
| Gán SKU vào ô thứ 2 lỗi trùng khóa       | Chưa chạy script K3                                                               | Chạy `migrate-sku-bin-assignment-multibin.ts`, khởi động lại BE        |
| `pack` trả `warnings` "Chưa khai thùng…" | Kích thước thùng trong danh mục không khớp gợi ý                                  | Khai đúng 3 kích thước (20×15×10, 35×25×20, 50×40×35)                  |
| "Giao lại" luôn báo quá sớm              | Chưa đặt `SHIPMENT_MIN_RETRY_GAP_MINUTES`                                         | Đặt biến môi trường, khởi động lại BE                                  |
| Không có vận đơn quá hạn                 | `SHIPMENT_DUE_BUSINESS_HOURS` chưa đặt 0, hoặc vận đơn tạo trước khi đổi cấu hình | Đặt biến, tạo vận đơn mới, bấm "Quét quá hạn ngay"                     |
| Tính lại giữ chỗ không báo thiếu         | Nhóm đơn khác đã giữ trước/không giữ                                              | Nhả giữ chỗ các nhóm đơn khác (`.../release`) rồi thực hiện lại B2, B3 |
| Không thấy nhóm đơn thay thế             | Tạo tự động lỗi                                                                   | Xem `replacementError`, bấm `POST /returns/:id/create-replacement`     |
