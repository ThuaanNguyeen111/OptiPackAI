# OptiPackAI — Danh sách API đầy đủ theo Role

> **Bản đồ route theo role** — quét từ `@Controller`/`@Roles` trong code. Việc FE còn thiếu: **`FE_UPDATE_CHECKLIST.md`**.
> **Thay đổi gần nhất:** 01/12/2026 (AOFP-381→383) — **bỏ shop tự giao, hỏa tốc giao qua Ahamove** (mục 27 + `AHAMOVE_INTEGRATION_GUIDE.md`): `POST /shipments` bắt chọn hãng (400 `SHP_CARRIER_REQUIRED`, trừ Tiki), nhóm hỏa tốc chỉ đi AHAMOVE (409 `SHP_EXPRESS_CARRIER_REQUIRED`), nhóm thường không đi AHAMOVE (409 `SHP_AHAMOVE_EXPRESS_ONLY`); bỏ `shipper_id`, `GET /shipments/shippers`, ảnh bắt buộc + quét nhãn khi giao; 🆕 `POST /carriers/ahamove/webhook`; `requiresSelfDelivery` → `requiresExpressCarrier`; phí hỏa tốc AURELLE theo cước Ahamove (`delivery-options` thêm `street`).
>
> **Thay đổi trước đó:** 19/11 (AOFP-338) — `packing-plan/approve` chặn ở BE kế hoạch cũ (409 `PACKING_PLAN_STALE`) và thùng hết tồn (409 `PKG_BOX_OUT_OF_STOCK`); kiện không có cân ước tính bị giữ (`held`) khi niêm phong; `GET /dashboard/summary` doanh thu đặt hàng không tính đơn `unpaid`/`failed`/`returned` (cùng `canceled`); loại thông báo mới `carrier_incident` (hãng báo thất lạc/hư hỏng — trước đây gửi nhầm `delivery_returning`); đăng nhập Google web kiểm `state` với cookie `op_oauth_state` của chính trình duyệt; mã TOTP và mã dự phòng chỉ dùng được 1 lần kể cả gửi song song; đặt lại mật khẩu qua email mở khoá đăng nhập ngay. 13/11 — mục **35**: Admin cấu hình nhà cung cấp / model / API key AI trên web `/ai-settings` (thay biến `AI_*` cứng; .env thành dự phòng). 12/11 — mục **34**: Admin bật/tắt trang cho từng vai trò `/role-permissions` (chặn cả menu, route và API); Admin qua mọi `@Roles`. 11/11 — mục **32**: đăng nhập Google trên app mobile `POST /auth/google/mobile` (`id_token`); `POST /auth/logout` nhận thêm `push_token` (gỡ máy khỏi push). Tra tồn theo SKU sàn chưa nối dùng mã chuẩn hoá có index (không đổi request / response). 10/11 (tối) — mục **31**: push FCM cho app mobile `POST /notifications/devices`, `DELETE /notifications/devices/:token`, loại thông báo mới `picking_assigned`; `GET /shipments?shipper_id=me&before=` ("Việc của tôi" của shipper). Swagger: mọi route dùng chung ổ khoá `JWT-auth` (trước đây 8 nhóm route không gửi token khi thử trong Swagger). 10/11 — mục **30**: ảnh bằng chứng `POST /proof-photos` (Cloudinary) + `photo_urls` ở giao thành công / thất bại, kiểm hàng hoàn, báo lỗi kiện (**shop tự giao thành công bắt buộc ≥ 1 ảnh**). `GET /dashboard/summary` lưu tạm 5 giây theo bộ tham số; `GET /order-groups?q=` tìm đuôi mã qua index (không đổi cách gọi); Swagger `/api/docs` tắt khi `NODE_ENV=production` trừ khi `SWAGGER_ENABLED=true`. 31/10 — mục **29**: tích hợp **Tiki** (app Inhouse, đơn dropship): `GET /marketplace/tiki/connect` kết nối thẳng, `POST /orders/tiki/sync`, `GET /orders/:id/marketplace-labels`, `GET /orders/:id` thêm khối `marketplace`, vận đơn Tiki không chọn hãng. Mục **28**: **quy tắc gộp đơn bổ sung** `/order-sync-settings/rules` (thêm/sửa/xoá, xem trước, AI dịch câu chữ thành quy tắc). 29/10 — mục **27**: giao hỏa tốc AURELLE 3 giờ (shop tự giao): `GET /storefront/delivery-options`, checkout `delivery_option`, Admin website `/storefront/admin/express/*`, `GET /shipments/shippers`, `POST /shipments` thêm `shipper_id`, nhóm hỏa tốc ghim đầu danh sách. 28/10 (khuya) — mục **26**: `GET /dashboard/summary` (số liệu Bảng điều khiển). 28/10 — `GET /shipping/recipients/:groupId` (điền sẵn địa chỉ gửi hãng; địa chỉ mô phỏng cho đơn bị che, chỉ demo). 22/10 (trưa) — mục **21**: SKU AURELLE theo quy tắc OptiPack, tự nối SKU cùng mã, `PATCH /product-master/:id/retire`, webhook `product_updated`. 22/10 (sáng) — mục **20**: nhóm kẹt đóng gói vì SKU chưa đo (`packingBlocked`, `?packing_blocked=`), tên người đóng (`assignedPackerName`), tìm nhóm `?q=`, tự tính lại thiếu hàng khi có hàng về, **`POST /returns` đã tắt (410)**, hành trình hàng đổi gửi về AURELLE, `DELETE /marketplace/:platform/shops/:shopId`, nghỉ phép `PATCH /users/:id/leave`.
> **⚠️ 13/11 — bỏ tiền tố `/api`, backend ra domain riêng:** route đặt ở gốc như viết trong tài liệu này (`GET /orders`). Base URL: `VITE_API_URL` / `NEXT_PUBLIC_API_URL` = `http://localhost:3000` (dev), `https://api.optipack.io.vn` (server). Swagger ở `/api/docs`. Callback/webhook đăng ký bên ngoài (Google OAuth, Lazada, Tiki, AURELLE, GHN) dùng `https://api.optipack.io.vn/<route>`, không có `/api`.
> **Thay đổi trước:** 10/11 — mục **30**: ảnh bằng chứng `POST /proof-photos` (Cloudinary) + `photo_urls` ở giao thành công / thất bại, kiểm hàng hoàn, báo lỗi kiện (**shop tự giao thành công bắt buộc ≥ 1 ảnh**). `GET /dashboard/summary` lưu tạm 5 giây theo bộ tham số; `GET /order-groups?q=` tìm đuôi mã qua index (không đổi cách gọi); Swagger `/api/docs` tắt khi `NODE_ENV=production` trừ khi `SWAGGER_ENABLED=true`. 31/10 — mục **29**: tích hợp **Tiki** (app Inhouse, đơn dropship): `GET /marketplace/tiki/connect` kết nối thẳng, `POST /orders/tiki/sync`, `GET /orders/:id/marketplace-labels`, `GET /orders/:id` thêm khối `marketplace`, vận đơn Tiki không chọn hãng. Mục **28**: **quy tắc gộp đơn bổ sung** `/order-sync-settings/rules` (thêm/sửa/xoá, xem trước, AI dịch câu chữ thành quy tắc). 29/10 — mục **27**: giao hỏa tốc AURELLE 3 giờ (shop tự giao): `GET /storefront/delivery-options`, checkout `delivery_option`, Admin website `/storefront/admin/express/*`, `GET /shipments/shippers`, `POST /shipments` thêm `shipper_id`, nhóm hỏa tốc ghim đầu danh sách. 28/10 (khuya) — mục **26**: `GET /dashboard/summary` (số liệu Bảng điều khiển). 28/10 — `GET /shipping/recipients/:groupId` (điền sẵn địa chỉ gửi hãng; địa chỉ mô phỏng cho đơn bị che, chỉ demo). 22/10 (trưa) — mục **21**: SKU AURELLE theo quy tắc OptiPack, tự nối SKU cùng mã, `PATCH /product-master/:id/retire`, webhook `product_updated`. 22/10 (sáng) — mục **20**: nhóm kẹt đóng gói vì SKU chưa đo (`packingBlocked`, `?packing_blocked=`), tên người đóng (`assignedPackerName`), tìm nhóm `?q=`, tự tính lại thiếu hàng khi có hàng về, **`POST /returns` đã tắt (410)**, hành trình hàng đổi gửi về AURELLE, `DELETE /marketplace/:platform/shops/:shopId`, nghỉ phép `PATCH /users/:id/leave`.
> **Trước đó:** 21/10 (tối) — giữ chỗ tồn **theo kho** (nhóm đơn có `warehouseId`, quét sai kho → 409 `ORD_GROUP_WRONG_WAREHOUSE`); website: đổi hàng (`type: exchange`, `GET /storefront/orders/:id/exchange-options`), khách tự hủy yêu cầu trả (`POST /storefront/returns/:id/cancel`); phiếu trả mở 1 / đơn. 21/10 — `GET .../packing-plan/box-sources`, `seal`/`pack` nhận `box_source*`; `PUT /shipping/settings` nhận `sender_*`; 4 route PDF `/documents/bin-labels|sku-labels|picking-list|stock-receipt`. 18/10 — trả đủ hàng (`returning`), đóng gói một bước chấp nhận. 15/10 — lô hàng (mục 18), cấu hình đồng bộ (mục 19).
> Lịch sử thay đổi theo ngày: `CLAUDE.md` (nhật ký).

> **21/10/2026 (tối) — Giữ chỗ tồn theo kho (K5):** mọi response nhóm đơn có `warehouseId` (kho hệ thống tự chọn khi giữ chỗ lần đầu: 1 kho → kho đó; nhiều kho → kho đủ hàng nhất). Tồn và phần đang giữ chỉ tính trong kho này. `pick-item` ở kho khác: lượt chưa quét gì → nhóm đổi sang kho đó và tính lại giữ chỗ; đã quét → 409 `ORD_GROUP_WRONG_WAREHOUSE` (`details.expectedWarehouseId`). FE Picking/quét nên mở đúng `warehouseId` của nhóm. Nối / bỏ nối / thay SKU nội bộ tự chuyển giữ chỗ sang khóa mới (không đổi request/response). Phiếu trả hàng: phiếu của khách trên sàn **1 phiếu mở / đơn**; phiếu Admin giả lập vẫn 1 / nhóm; trùng → 409 `RMA_OPEN_EXISTS`. Phiếu hoàn khi giao thất bại ghi đúng mã SKU của đơn.

> **AOFP-417 — đồng bộ lượt lấy hàng:** response nhóm đơn có `pickRound` (bắt đầu từ 0). `POST /order-groups/:id/fulfillment/pick-item` nhận `expected_pick_round` tùy chọn; lượt cũ trả `409 ORD_GROUP_STATE_CONFLICT`. Gửi lại cùng `client_event_id` của lượt quét đã ghi nhận vẫn trả kết quả lần ghi nhận đó.

> **18/10/2026 — Trả đủ hàng:** với `return_refund` do Admin tạo, nhóm đơn đi `delivered → returning` khi tạo phiếu, `→ returned` khi Store duyệt, `→ canceled` sau kho kiểm/xử lý tồn. Trả một phần giữ `delivered`; cộng dồn các phiếu cùng loại đã đóng để xét trả đủ. Từ chối/hủy phiếu khôi phục `delivered`. FE đọc `OrderGroup.fulfillmentStatus`; xem [Shipping & Returns, C.0](INTEGRATION_GUIDE_SHIPPING.md).

> **18/10/2026 — Luồng đóng gói rút gọn:** tự tính/tự gán sau lấy hàng, không cần Admin chốt. `GET /order-groups?assigned_packer_id=<userId>` lọc việc người đóng trước phân trang. `POST .../packing-plan/approve` duyệt và bắt đầu trong một transaction, trả `packing` (version +1); FE mở quét/cân ngay, không gọi tiếp `/start`. `/start` giữ tương thích `approved` cũ. Hướng dẫn FE: [INTEGRATION_GUIDE_PACKING.md](INTEGRATION_GUIDE_PACKING.md).

> 🆕 14/10/2026 — FE cần chỉnh gì để khớp danh sách này (route đã bỏ mà FE còn gọi, route mới FE chưa gọi): **`FE_UPDATE_CHECKLIST.md`**.

Tài liệu này liệt kê **toàn bộ** route thật đang tồn tại trong code (đã quét trực tiếp từ `@Controller`/`@Roles` decorator, không phải từ trí nhớ/thiết kế) — dùng làm nguồn tham chiếu DUY NHẤT khi cần biết "route này ai gọi được, dùng để làm gì". Cập nhật lần cuối: 2026-10-21 (🆕 website AURELLE bổ sung: trừ giữ chỗ tồn khi hàng rời kho, tên hãng vận chuyển trên trang đơn của khách, đẩy tồn OptiPack → AURELLE `POST /marketplace-writeback/stock/push` + cron 1 phút, Admin website chỉ xem tồn của SKU kho quản, chặn giả lập trả hàng cho đơn AURELLE `RMA_MARKETPLACE_MANAGED` — mục 11, 16, 16b). Trước đó: 2026-10-20 (🆕 website AURELLE: hành trình đơn + mã vận đơn, khách tự hủy đơn, khách gửi yêu cầu trả hàng; OptiPack ghi ngược trạng thái qua hàng đợi `marketplace_status_outbox`; Open API `/reverse/orders/get`, `/reverse/order/update`, `/order/status/update` ghi thật — mục 16 và `GUIDE_DOC/Aurelle/AURELLE_STOREFRONT_RETURNS_AND_TRACKING.md`). Trước đó: 2026-10-09 (🔄 rà soát BE trước khi giao FE, AOFP-87..97: rate limit 600/phút, mã lỗi `AUTH_*`/`USER_NOT_FOUND`/`SF_*`, `back-to-picking` sau từ chối, `GET /packing/staff`, chặn tự duyệt kế hoạch thủ công, phân trang + bộ lọc `GET /order-groups`, chi tiết nhóm đơn kèm `orders`, thông báo đọc riêng từng người + `read-all`, `POST /returns/:id/cancel`, validate query, response `GET /users`/`assign`/`storefront/categories` đã map, thêm route storefront, sửa ma trận role — xem các mục đánh dấu 09/10/2026). Trước đó: 2026-10-05 (tối — 🆕 đơn hủy **trước** khi đóng: hàng đã lấy tự trả về đúng ô + thông báo `return_to_shelf`; tháo kiện thu hồi vật tư chèn `recovered_materials`; vật tư chèn có `reusable`; sửa giữ chỗ tồn sau khi loại món hỏng — mục 8a.4, 8a.2, 8e). Trước đó: 2026-10-05 (chiều — 🆕 **phiên đóng gói**: quét từng món vào kiện, niêm phong + cân từng kiện, kiện lệch cân chờ người khác xem lại, báo sự cố lúc đóng, tháo kiện khi đơn hủy sau khi đóng, cài đặt đóng gói, giao người đóng, báo cáo hiệu suất — mục 8a; FE quay về bản `main` nên có bảng ánh xạ route cũ → mới ở mục 8a.7). Trước đó: 2026-10-05 (GỘP `main` + `thi_dev`: kế hoạch đóng gói `packing_plans` thay luồng `packaging` cũ, kho vật tư chung, vận chuyển có hãng/cước + chứng từ PDF, sàn AURELLE). Trước đó: 2026-10-04 (Product Master đồng bộ theo danh sách sản phẩm của shop + `POST /product-master/sync`). Trước đó: 2026-10-02 (nút pack báo "đã đóng gói" lên Lazada + route gửi lại). Trước đó: 2026-10-01 (mở quyền vận hành kho cho Warehouse Staff — mục 9; nhóm đơn trả thêm `activeOrderCount`/`canceledOrderCount` — mục 5). Trước đó: 2026-09-27 (K1–K5, G1, G3, G4 và tiện ích vận hành).

> 🔄 10/10/2026: gộp bản sửa kiểu id của `main` (07/10) — xem **mục 17**. Không route nào thêm/bớt.

> 🆕 15/10/2026: **phiếu nhập kho theo lô + lấy hàng lô cũ nhất trước (FIFO theo ngày nhập)** — mục 18; **Admin cấu hình tiêu chí đồng bộ & gom đơn** (`/order-sync-settings`) — mục 19. Thêm trường (không bỏ trường nào) ở: `restock`, Picking List (`oldest_lot`), sổ cái (`lots`).

**Cách đọc**: "Bất kỳ" = mọi role đã đăng nhập đều gọi được. "Public" = không cần token.

---

## Quy ước

- Protected API dùng `Authorization: Bearer <access_token>`; `Public` không cần token.
- Mongo `_id: ObjectId` được đổi thành `id: string` ở các response có mapper.
- Request hiện dùng field `snake_case`; một số response public dùng `camelCase`.
- GET dùng path/query, không có JSON body. Error theo global exception filter và mã trong `*.errors.ts`.
- Không expose password, token hash, encrypted marketplace token hoặc `__v`.
- `planned` nghĩa là chưa implement, không phải contract đang chạy.
- 🔄 ĐÃ ĐỔI (09/10/2026) — **Giới hạn request**: 600 request/phút/IP cho mọi route (cấu hình bằng env `THROTTLE_LIMIT_PER_MINUTE`; trước đây 20/phút làm cả kho dùng chung 1 IP bị 429 giả). Không giới hạn: `GET /notifications/unread-count`, `POST /order-groups/:id/fulfillment/pick-item`, `POST .../packing-plan/parcels/:parcelNo/scan|unscan`. Giữ giới hạn riêng chặt hơn: `POST /auth/login` 5/phút, `POST /auth/forgot-password` 3/phút, `POST .../packing-plan/parcels/:no/guide` 10/phút. Vượt → 429 `RATE_LIMITED`. 🔄 09/11/2026: đếm theo **user** khi request có access token hợp lệ (mỗi người 600/phút riêng), chưa đăng nhập / token sai thì vẫn theo IP.
- 🔄 ĐÃ ĐỔI (09/10/2026) — **FE phân biệt lỗi bằng `error_code`, không so câu chữ `message`**. Auth, Users, website AURELLE trước đây chỉ trả mã chung (`UNAUTHORIZED`/`FORBIDDEN`/`NOT_FOUND`); nay có mã riêng `AUTH_*`, `USER_NOT_FOUND`, `SF_*` (xem "Bảng mã lỗi"). HTTP status giữ nguyên. Ví dụ: `AUTH_PASSWORD_CHANGE_REQUIRED` (403) → chuyển sang màn đổi mật khẩu.
- 🔄 ĐÃ ĐỔI (09/10/2026) — Query sai kiểu/thiếu tham số bắt buộc trả 400 `VALIDATION_ERROR` (trước đây một số route đọc chuỗi trần, id sai định dạng lọt thành 500).

Error response chuẩn:

```json
{
  "success": false,
  "error_code": "VALIDATION_ERROR",
  "message": "Request không hợp lệ",
  "details": null,
  "timestamp": "2026-09-14T00:00:00.000Z",
  "path": "/orders"
}
```

---

## 0. System

| Method | Route | Auth | Request | Response |
|---|---|---|---|---|
| GET | `/` | Public | Không body | Chuỗi health/welcome từ `AppService` |
| 🆕 GET | `/health` | Public (không tính giới hạn gọi) | Không body | 🆕 09/11/2026 — 200 `{ status: 'ok', mongo: 'up', redis: 'up', uptime_s, time }`; MongoDB hoặc Redis không trả lời → **503** cùng hình dạng, `status: 'degraded'`, field lỗi = `'down'` |

## 1. Auth (`/auth`)

| Method | Route                   | Role   | Mô tả                                                        |
| ------ | ----------------------- | ------ | ------------------------------------------------------------ |
| POST   | `/auth/login`           | Public | Đăng nhập — có thể trả `mfa_required` nếu tài khoản bật MFA  |
| POST   | `/auth/forgot-password` | Public | Gửi email link đặt lại mật khẩu                              |
| POST   | `/auth/reset-password`  | Public | Đặt mật khẩu mới bằng token từ email                         |
| POST   | `/auth/change-password` | Bất kỳ | Đổi mật khẩu khi đã đăng nhập                                |
| POST   | `/auth/mfa/setup`       | Bất kỳ | Bắt đầu bật / cài lại MFA — trả `otpauthUrl` + `qrDataUrl` (19/11) |
| POST   | `/auth/mfa/verify`      | Bất kỳ | Xác nhận mã TOTP đầu tiên — bật MFA thật, trả 10 mã dự phòng |
| POST   | `/auth/refresh`         | Public | Lấy cặp access/refresh token mới                             |
| POST   | `/auth/logout`          | Bất kỳ | Thu hồi refresh token hiện tại                               |
| GET    | `/auth/google`          | Public | Bắt đầu luồng đăng nhập Google (redirect). 🆕 19/11 đặt cookie `op_oauth_state` (httpOnly, 5 phút) |
| GET    | `/auth/google/callback` | Public | Google gọi lại sau khi user xác thực. 🆕 19/11 `state` khác cookie của trình duyệt (hoặc thiếu cookie) → redirect `?error=invalid_state` |

🔄 ĐÃ ĐỔI (19/11/2026, AOFP-333) — bảo mật MFA + Google:
- `POST /auth/mfa/setup`: trả thêm `qrDataUrl` (ảnh PNG data-URL do BE vẽ — FE không gọi dịch vụ QR ngoài). Secret mới lưu ở `mfa_pending_secret`; **MFA đang bật giữ nguyên** tới khi `POST /auth/mfa/verify` đúng mã mới. MFA đang bật thì body phải có `current_token` (mã TOTP hiện tại) hoặc `password`, thiếu/sai → 401 `AUTH_MFA_REAUTH_REQUIRED`. Giới hạn 5 lần/phút.
- `POST /auth/mfa/verify`: chỉ kiểm theo secret chờ; chưa gọi setup → 401 `AUTH_MFA_SETUP_NOT_STARTED`.
- Đăng nhập Google (web callback và `POST /auth/google/mobile`) với tài khoản bật MFA → `{ mfa_required: true, mfa_challenge }` (không có token). 🆕 `POST /auth/google/mfa` (công khai, 5 lần/phút) body `{ mfa_challenge, mfa_token?, backup_code? }` → cùng dạng `POST /auth/login`. Challenge sống 5 phút, dùng 1 lần; sai/hết hạn → 401 `AUTH_GOOGLE_MFA_CHALLENGE_INVALID`; mã sai → `AUTH_MFA_TOKEN_INVALID` / `AUTH_MFA_BACKUP_CODE_INVALID` (challenge vẫn dùng tiếp được). App mobile hiện vẫn bảo người dùng bật MFA đăng nhập bằng email + mật khẩu.
- `GET /auth/google/callback` **không còn** đặt `access_token` / `refresh_token` lên URL: redirect `CLIENT_REDIRECT_CALLBACK?login_code=<64 hex>` (lỗi vẫn `?error=`). 🆕 `POST /auth/google/exchange` (công khai, 10 lần/phút) body `{ login_code }` → kết quả đăng nhập (token, hoặc `mfa_required` + `mfa_challenge`). Mã sống 60 giây (Redis), dùng 1 lần; sai/đã dùng → 401 `AUTH_GOOGLE_LOGIN_CODE_INVALID`.

🔄 ĐÃ ĐỔI (09/10/2026): `POST /auth/refresh` và `POST /auth/logout` validate body `{ refresh_token: string }` (bắt buộc, khác rỗng) — thiếu/sai kiểu → 400 `VALIDATION_ERROR`. Lỗi đăng nhập/token trả mã `AUTH_*` riêng (xem "Bảng mã lỗi" → Auth).

🔄 AOFP-334 (19/11/2026):
- `POST /auth/refresh`: gửi lại refresh token **vừa bị xoay trong 10 giây** (2 tab / tab + app refresh gần nhau) → nhận cặp token mới, **không** còn bị coi là dùng lại và thu hồi mọi phiên. Quá 10 giây vẫn là `AUTH_REFRESH_TOKEN_REUSED`.
- Access token mang thêm `tv` (phiên bản phiên). Đổi mật khẩu / đặt lại mật khẩu / Admin reset / vô hiệu hoá tài khoản → mọi access token cũ bị từ chối ngay lượt gọi kế tiếp: 401 `AUTH_SESSION_REVOKED`. Client xử lý như hết phiên (refresh token cũng đã bị xoá). 🆕 19/11: `POST /auth/logout` cũng tăng `tv` → access token vừa đăng xuất bị từ chối ngay; máy/tab khác của cùng người nhận 401 `AUTH_SESSION_REVOKED` **một lần** rồi gọi `POST /auth/refresh` bằng refresh token của nó (không bị xoá) — client gặp 401 nào cũng thử refresh trước.
- FE: chỉ xoá phiên khi `/auth/refresh` trả **401**; lỗi khác (mạng, 500) giữ phiên.

## 2. Users (`/users`)

| Method | Route                       | Role               | Mô tả                                      |
| ------ | --------------------------- | ------------------ | ------------------------------------------ |
| POST   | `/users`                    | Admin              | Tạo tài khoản nhân viên mới                |
| GET    | `/users`                    | Admin, Store Owner | Danh sách toàn bộ user                     |
| GET    | `/users/me`                 | Bất kỳ             | Xem thông tin chính mình                   |
| PATCH  | `/users/me`                 | Bất kỳ             | Tự sửa phone/address/avatar                |
| POST   | `/users/:id/reset-password` | Admin              | Reset mật khẩu hộ 1 user                   |
| POST   | `/users/:id/disable-mfa`    | Admin              | Tắt MFA hộ user mất thiết bị/mã dự phòng   |
| POST   | `/users/:id/reactivate`     | Admin              | Mở lại tài khoản bị khóa                   |
| PATCH  | `/users/:id`                | Admin              | Sửa tên/role/phone/address/mã NV/phòng ban |
| DELETE | `/users/:id`                | Admin              | Xóa mềm 1 user                             |

🔄 ĐÃ ĐỔI (19/11/2026, AOFP-335) — bảo vệ tài khoản Admin:
- `PATCH /users/:id` (đổi `role` khác Admin) và `DELETE /users/:id` với **Admin cuối cùng còn hoạt động** → 409 `USR_LAST_ADMIN`.
- Admin tự `DELETE /users/:id`, tự đổi `role`, tự `POST /users/:id/reset-password` → 403 `USR_SELF_ACTION_FORBIDDEN` (sửa tên/SĐT của mình vẫn được).
- Tạo tài khoản, đổi vai trò, vô hiệu hóa, reset mật khẩu ghi sổ hoạt động (nhóm `auth`, action `user.created` / `user.role_changed` / `user.deactivated` / `user.password_reset`).
- **Mật khẩu tạm chặn mọi API có JWT** (trước chỉ `/users`): `must_change_password = true` → mọi route trả 403 `AUTH_PASSWORD_CHANGE_REQUIRED`, trừ `POST /auth/change-password`, `POST /auth/logout`, `GET /users/me`, `GET /role-permissions/me`.
- Phân quyền trang: `PUT /packing/settings` theo trang **Quy tắc đóng gói** (`packaging_rules`); `GET /packing/reports/summary` theo **Báo cáo** hoặc **Tổng quan**; `GET /packing/reports/feedback` theo **Báo cáo**. `GET /packing-plans/summary`, `/packing/staff`, `/packing/settings` (đọc), `/master-skus/*`, `/marketplace/:platform/shops`, `/marketplace-writeback/*` giờ cũng bật/tắt theo trang. Controller không theo trang (auth, webhook, website AURELLE, chỉ Admin…) được đánh dấu `@NoFeatureGate(lý do)`.

🔄 ĐÃ ĐỔI (09/10/2026) — `GET /users` (`?role&page&limit`) trả `{ data, total, page, limit }`, mỗi phần tử **đã map** (không còn `_id`, `__v`, `failed_login_attempts`, `reset_password_expires`, `created_by`): `id, name, email, role, avatar, phone, address, employee_code, department, is_active, mfa_enabled, login_type, must_change_password, must_change_password_by, locked_until, last_login_at, created_at` (snake_case như `/users/me`). Id không tồn tại ở mọi route `/users/:id` → 404 `USER_NOT_FOUND`.

## 3. Marketplace Integration (`/marketplace`)

| Method | Route                             | Role   | Mô tả                                                    |
| ------ | --------------------------------- | ------ | -------------------------------------------------------- |
| GET    | `/marketplace/:platform/connect`  | Admin  | Tạo URL OAuth để kết nối shop 1 sàn (lazada/tiktok/tiki). 🔄 31/10: `tiki` kết nối THẲNG (không có trang đăng nhập) — BE lưu shop ngay, `authUrl` trả về là trang "kết nối thành công" của FE (mục 29) |
| GET    | `/marketplace/:platform/shops`    | Admin, Store Owner | 🆕 (04/10/2026) Shop đã kết nối OAuth của 1 sàn, đọc từ DB, không kèm token |
| GET    | `/marketplace/:platform/callback` | Public | Sàn tự gọi lại sau khi seller authorize; 🔄 redirect kèm `platform` |

`platform` là enum marketplace (`lazada`, `tiktok`, `tiki`, 🆕 `aurelle` — sàn thứ 2 tự dựng tương thích khung Lazada, xem `AURELLE_MARKETPLACE_DESIGN.md`). Callback state dùng một lần để chống CSRF. Access/refresh token được mã hóa trong `marketplace_shops`, không expose.

## 3b. 🆕 Webhook AURELLE (`/marketplace/webhooks`) — 29/09/2026

| Method | Route                             | Role   | Mô tả                                                    |
| ------ | ---------------------------------- | ------ | -------------------------------------------------------- |
| POST   | `/marketplace/webhooks/:platform` | Public (không JWT) | AURELLE gọi khi có sự kiện đơn hàng — không expose Swagger |

Không dùng Bearer token — bảo mật bằng chữ ký HMAC trong header `Authorization` (không tiền tố "Bearer"), công thức `UPPER(HEX(HMAC_SHA256(app_secret, app_key + raw_body)))` (`AurelleAdapter.verifyWebhookSignature()`), so sánh bằng `timingSafeEqual`. Chữ ký sai hoặc thiếu → 401 `MKT_WEBHOOK_SIGNATURE_INVALID`. Chống replay: `|now - timestamp| > 5 phút` → cũng 401 cùng mã lỗi. Chống trùng (Rule #17, tạo record trước — bắt lỗi trùng khóa E11000 — thay vì kiểm tra rồi tạo) theo `{platform, event_id: message_id}` trong `processed_webhook_events` (TTL 7 ngày) — `message_id` đã xử lý → ack `{received:true}` ngay, không xử lý lại.

Body: `{ message_id, seller_id, message_type, timestamp, data: { trade_order_id, order_status?, status_update_time? } }`. 3 giá trị `message_type` đã biết: `order_status_changed`/`order_updated` (gọi `syncSingleOrder(platform, seller_id, trade_order_id)` — nếu shop chưa từng connect thì ack, không xử lý), `authorization_revoked` (bắn Notification `CONNECTION_LOST` cho Store Owner + Admin, KHÔNG sync). Giá trị lạ khác vẫn ack 200 (tương thích ngược). Luôn trả 2xx trong vài giây trừ 2 case từ chối ở trên; AURELLE tự retry nếu không nhận được ack.

## 4. Orders (`/orders`)

| Method | Route                    | Role                   | Mô tả                                                                               |
| ------ | ------------------------ | ---------------------- | ----------------------------------------------------------------------------------- |
| POST   | `/orders/lazada/sync`    | Admin                  | Kích hoạt tay 1 lần đồng bộ đơn từ Lazada (giữ nguyên, tương thích ngược)           |
| POST   | `/orders/:platform/sync` | Admin                  | 🆕 29/09/2026 — bản tổng quát, dùng cho MỌI sàn đã đăng ký adapter (`lazada`, `aurelle`...); `/orders/lazada/sync` giờ chỉ là alias gọi lại route này. 🔄 31/10: `tiki` → kéo event queue + quét dự phòng, trả thêm `events`, `confirmed` (mục 29) |
| 🆕 GET | `/orders/:id/marketplace-labels` | Admin, Store Owner, Warehouse, Packaging, Coordinator | 31/10 — nhãn do sàn cấp (chỉ Tiki dropship đã xác nhận đủ hàng) (mục 29) |
| GET    | `/orders`                | **Admin, Store Owner** | Danh sách đơn đã đồng bộ                                                            |
| GET    | `/orders/:id`            | **Admin, Store Owner** | Chi tiết 1 đơn hàng                                                                 |

**Chi tiết query/response**

| Query | Type | Validation/meaning |
|---|---:|---|
| `shop_id` | string | Shop trên sàn |
| `status` | `OrderStatus` | Trạng thái chuẩn hóa |
| `consolidated_group_id` | ObjectId string | Group gom đơn |
| `before` | ISO date | Cursor theo `created_at` |
| `limit` | integer | Mặc định 20, min 1, max 100 |

List item: `id`, `platform`, `shopId`, `platformOrderId`, `platformOrderNumber?`, `status`, `recipientName`, `recipientCity`, `isConsolidated`, `consolidatedGroupId`, `fulfillmentStatus`, `totalAmount`, `paymentMethod`, `codAmountVnd`, `currency`, `itemCount`, `createdAt`. 🆕 19/11 (AOFP-319): `paymentMethod` = cách trả tiền sàn gửi (VD `"COD"`, null = sàn không gửi), `codAmountVnd` = tiền phải thu khi giao (đơn COD = `totalAmount`, trả trước = 0; có cả ở `GET /orders/:id`). 🔄 11/12: `fulfillmentStatus` = bước xử lý nội bộ của nhóm (`awaiting_packaging` … `delivered`, null nếu chưa có nhóm) — FE hiện nhãn trùng Tiến trình xử lý, không kẹt `pending` sàn.

Detail bổ sung địa chỉ nhận đầy đủ, `recipientProvince`, `recipientDistrict`, `recipientWard` (`string | null`) và `items[]`. Items được aggregate theo `sku + variation + status`, có quantity, unit price, line total và `platformOrderItemIds`.

## 5. Order Groups — Đọc (`/order-groups`)

| Method | Route                                 | Role                                                   | Mô tả                                                                                                                                                                                                                                                                                                                    |
| ------ | ------------------------------------- | ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| GET    | `/order-groups`                       | **Store Owner**, Warehouse, Packaging, Shipping, Admin | Danh sách nhóm đơn — lọc theo `fulfillment_status`/`platform`/**`order_priority`** (MỚI — xem toàn bộ đơn Hỏa Tốc bằng `?order_priority=express`). 🔄 **01/10/2026**: mỗi nhóm có thêm `activeOrderCount` (đơn còn phải xử lý) và `canceledOrderCount` (đơn đã hủy) — xem `INTEGRATION_GUIDE_FULFILLMENT.md` Nghiệp vụ 3 |
| GET    | `/order-groups/:id`                   | **Store Owner**, Warehouse, Packaging, Shipping, Admin | Chi tiết 1 nhóm đơn — đọc `version` ở đây trước mọi request ghi. 🆕 thêm `linkedGroupCount` (nhóm khác, có thể khác sàn, cùng `recipient_key` **hoặc liên kết tay**, chưa giao xong). 🆕 13/10/2026: mọi response nhóm đơn có `manualLink` (`null` hoặc `{ linkId, linkedBy, linkedAt, note }`)                                                                                                                                                                                                                                                          |
| GET    | `/order-groups/:id/picking-list`      | Warehouse, Admin                                       | Toàn bộ SKU cần lấy. 🔄 21/09: mỗi dòng có `quantity` (số đặt), `picked_quantity` (đã quét trong lượt), `packaging_profile_ready`; số đo `null` nếu SKU chưa đo — **không còn 422 khi SKU chưa có hồ sơ** |
| GET    | `/order-groups/shortage-count`        | Admin hoặc có quyền `order_groups`                     | Tổng số nhóm thiếu hàng cần xử lý cho badge Thiếu hàng. Ví dụ `{"count":12}`, trả `{"count":0}` nếu không có nhóm nào. |
| GET    | `/order-groups/:id/picking-list/:sku` | Warehouse, Admin                                       | Chi tiết 1 SKU riêng lẻ trong nhóm đơn                                                                                                                                                                                                                                                                                   |
| 🆕 GET | `/order-groups/:id/linked`            | **Store Owner**, Warehouse, Packaging, Shipping, Admin | **MỚI (29/09/2026, Mục 9.5)** — danh sách đầy đủ các nhóm khác cùng `recipient_key` (cùng người nhận thật, có thể khác sàn) **hoặc cùng liên kết tay (13/10/2026)**, chưa tới `delivered`/`returned`/`canceled`. Trả `{ linkedGroups: OrderGroupResponse[] }` |
| 🆕 POST | `/order-groups/:id/link` | Coordinator, Admin | **MỚI (13/10/2026)** — liên kết tay nhóm này với `target_group_id` (body `{ target_group_id, note? }`) khi hệ thống không tự nhận ra cùng người nhận (đơn Lazada bị che dữ liệu). Sau đó giao chung chuyến được. 2 nhóm phải chưa giao. Trả `{ linkedGroups }`. Lỗi: 400 `ORD_GROUP_LINK_SELF`, 409 `ORD_GROUP_LINK_NOT_ALLOWED` |
| 🆕 DELETE | `/order-groups/:id/link` | Coordinator, Admin | **MỚI (13/10/2026)** — bỏ liên kết tay của nhóm (nhóm chưa giao). 409 `ORD_GROUP_NOT_MANUALLY_LINKED` nếu nhóm không có liên kết tay |

**Badge Thiếu hàng.** Gọi `GET /order-groups/shortage-count` với Bearer JWT. API đếm nhóm có `stock_shortage=true` ở bước `awaiting_packaging` hoặc `picking`, cộng với mọi nhóm `partial_needs_review`. Mỗi nhóm được tính một lần. Số đếm bao gồm toàn bộ kết quả và độc lập với bộ lọc của trang.

**Mã nhóm nghiệp vụ.** Response nhóm đơn có `groupCode` (field lưu `group_code`), ví dụ `NG-261129-A2B3C4D5E6`. Tìm theo mã này bằng `GET /order-groups?q=NG-261129-A2B3C4D5E6`. Nhóm cũ trả `groupCode: null` đến khi được bổ sung mã. Script `be/scripts/backfill-order-group-code.ts` mặc định chỉ đếm nhóm thiếu mã. Khi chạy với `--apply`, script tạo index duy nhất và chỉ cập nhật các nhóm còn thiếu mã.

Các response khác cũng trả mã nhóm để FE không phải cắt ID: đơn hàng (`GET /orders`, `GET /orders/:id`) có `consolidatedGroupCode`; vận đơn có `orderGroupCode`; phiếu trả có `orderGroupCode` và `replacementGroupCode`. `GET /orders` nhận thêm `consolidated_group_code` (lọc theo mã nhóm, không khớp thì trả danh sách rỗng).

**Dữ liệu mẫu.** Đơn, nhóm đơn và sản phẩm mẫu có cờ nội bộ `is_demo` (không trả ra response). `GET /order-groups?hide_demo=true` ẩn nhóm mẫu (màn Nhóm đơn có ô "Ẩn dữ liệu mẫu" cho Admin). `GET /dashboard/summary` và `GET /packing/reports/summary` không tính nhóm mẫu.

🔄 ĐÃ ĐỔI (30/12/2026) — **Nhân viên kho chỉ thấy và làm nhóm của mình; chỉ Admin thấy và làm hết.** BE ép theo tài khoản, không tin tham số gửi lên:

- `GET /order-groups` với tài khoản Warehouse: nhóm giao cho mình, cộng nhóm **chưa có người** còn ở bước lấy hàng (để «Nhận việc»). `mine=true` vẫn chỉ trả nhóm của mình.
- Xem (`GET /order-groups/:id`, `/linked`, `/picking-list`, `/picking-list/:sku`, `/stock-reservation`, `GET /warehouse/:warehouseId/picking-list…`, bản in `GET /documents/picking-list/…`): nhóm của người khác → `403 ORD_GROUP_NOT_ASSIGNED_TO_YOU`.
- Lịch sử: `GET /history` với tài khoản Warehouse luôn chỉ trả thao tác của chính mình (gửi `actor_id` người khác cũng không đổi); `GET /history/order-groups/:id/timeline` của nhóm giao cho người khác → `403 ORD_GROUP_NOT_ASSIGNED_TO_YOU`.
- Làm (`start-pick`, `pick-item`, `pick`, `report-missing`, `report-damaged`, `resume-missing`): như trên, và nhóm chưa có người → `403 ORD_GROUP_CLAIM_REQUIRED` (nhận việc trước). Lượt quét gửi lại đã ghi trước khi đổi người vẫn trả kết quả cũ.

🔄 ĐÃ ĐỔI (30/12/2026) — **Đóng gói: nhóm giao cho ai thì chỉ người đó và Admin làm được.** Nhóm đang giao cho người đóng khác → `403 ORD_GROUP_NOT_ASSIGNED_TO_YOU`:

- Tài khoản Packaging: mọi route `/order-groups/:groupId/packing-plan…`, `GET /order-groups/:id`, `/linked`, `decide-partial`, phiếu đóng gói, tem mã nhóm, nhãn kiện, nhãn hãng, `GET /shipments/group/:groupId`, `GET /shipping/packaging-options/:groupId`. `GET /packing-plans/summary` bỏ các nhóm đó khỏi kết quả.
- Tài khoản Warehouse: chỉ chặn thao tác ghi của `packing-plan`; vẫn đọc được kế hoạch để kiểm hàng trả.
- Nhóm chưa có người đóng thì không chặn (hệ thống tự giao trong vòng một phút).
- Lịch sử: tài khoản Packaging chỉ nhận thao tác của chính mình, như tài khoản Warehouse.

🔄 ĐÃ ĐỔI (09/10/2026) — **`GET /order-groups`**: vẫn trả **mảng**, mới nhất trước. Query thêm:

| Query | Kiểu | Ý nghĩa |
|---|---|---|
| `assigned_staff_id` | ObjectId | Nhóm giao cho 1 nhân viên lấy hàng ("việc của tôi") |
| `assigned_packer_id` | ObjectId | Nhóm giao cho người đóng trên kế hoạch `is_active: true`; lọc trước phân trang, kết hợp được với bộ lọc cũ (18/10/2026) |
| `stock_shortage` | `true`/`false` | Chỉ nhóm đang thiếu hàng (K5) / không thiếu |
| `is_overdue` | `true`/`false` | 🔄 25/12 `true` = hỏa tốc quá hạn đóng gói và chưa đóng xong, tính lúc gọi; thêm `hide_demo=true` thì đúng bằng `actionQueue.expressOverdue`. `false` = mọi nhóm còn lại. Trường `isOverdue` trong response có nghĩa rộng hơn, gồm cả nhóm từng trễ |
| `is_due_soon` | `true`/`false` | 🆕 25/12 (AOFP-817) `true` = hỏa tốc chưa đóng xong, còn tối đa 60 phút tới hạn đóng gói, tính lúc gọi; thêm `hide_demo=true` thì đúng bằng `actionQueue.expressDueSoon`. `false` = mọi nhóm còn lại |
| `before` | ISO date | Con trỏ trang kế: `createdAt` của dòng **cuối** trang trước |
| `limit` | 1–200 | Mặc định 100 (trước đây cố định 100, không có trang kế) |

Giá trị sai kiểu → 400 `VALIDATION_ERROR`.

🆕 MỚI (09/10/2026) — **`GET /order-groups/:id`** trả thêm `orders[]` (gồm cả đơn đã hủy, xếp theo thời gian tạo) để Warehouse/Packaging/Shipping xem được đơn nào, món gì, giao cho ai mà không cần quyền `GET /orders`:

```json
"orders": [{
  "id": "…", "platform": "lazada", "platformOrderId": "123456", "status": "pending",
  "recipient": { "fullName": "N**n", "phone": "09******67", "addressLine1": "…", "addressLine2": null, "city": "…" },
  "items": [{ "sku": "TSHIRT-RED-M", "name": "Áo thun", "variation": "Đỏ, M", "status": "pending",
              "quantity": 2, "unitPrice": 150000, "lineTotal": 300000, "platformOrderItemIds": ["1", "2"] }],
  "createdAt": "2026-10-09T01:00:00.000Z"
}]
```

`items` gộp theo SKU + biến thể + trạng thái (giống `GET /orders/:id`). Tên/SĐT có thể đã bị sàn che (PDPA).

## 6. Order Groups — Fulfillment (ghi trạng thái)

| Method  | Route                                          | Role                           | Mô tả                                                                                                                                                                                                     |
| ------- | ---------------------------------------------- | ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| POST   | `/order-groups/:id/fulfillment/pick-item`      | Warehouse, Admin           | Quét/nhập tay 1 SKU — trừ tồn + ghi pick_event trong 1 transaction, chống trừ trùng khi mất mạng. 🔄 21/09: chỉ khi group `picking`; chặn quét vượt số đặt trong lượt; KHÔNG cần hồ sơ đóng gói 🔄 07/10/2026 (main): hết báo `409 INSUFFICIENT_STOCK` sai khi kho đã gán đúng; tìm được tồn chưa "Đồng bộ tồn"; không phân biệt hoa thường. 🔄 21/12/2026 (AOFP-682): ô quét có ít hơn số xin trừ thì **trừ hết ô** (không còn 409), response thêm `requestedQuantity` + `shortBy` (số còn phải lấy ở ô khác); ô đã hết hàng vẫn 409 `INSUFFICIENT_STOCK` |
| POST    | `/order-groups/:id/fulfillment/report-missing` | Warehouse, Admin               | Báo thiếu hàng lúc lấy — dừng đơn, chờ duyệt. 🔄 ĐÃ ĐỔI (09/10/2026): báo cả Store Owner **và Packaging Staff** (người quyết `decide-partial`). 🆕 19/11 (AOFP-329): kiểm SKU thuộc nhóm + `missing_quantity` ≤ số còn cần lấy (đặt − đã lấy lượt này), sai → **400** `ORD_GROUP_MISSING_REPORT_INVALID`; lưu báo cáo lên nhóm và trả trong response `missingReport { sku, quantity, stillNeeded, ordered, note, reporterId, reporterName, pickRound, at }` (null = chưa báo; ghi đè mỗi lần báo); ghi nhật ký `order_group.missing_reported` |
| POST    | `/order-groups/:id/fulfillment/report-damaged` | Warehouse, Admin               | 🆕 09/12/2026 — Báo hàng HỎNG khi lấy hàng: body `items[]` (1–50 sản phẩm: `sku`, `quantity`, `bin_location_id?`, `already_scanned`), `warehouse_id`, `note?`, `expected_version` — nhiều sản phẩm một lần, kiểm hết trước khi ghi, cùng một transaction, một thông báo. Nhóm phải `picking` hoặc `picked` (khác → **409** `ORD_GROUP_DAMAGE_REPORT_NOT_ALLOWED`; SKU ngoài nhóm / báo hỏng nhiều hơn số đã quét → **400** `ORD_GROUP_DAMAGE_REPORT_INVALID`). Mỗi món hỏng tốn **2** trong kho: `already_scanned=false` (còn trên kệ) → xuất hủy 1 ngay (sổ kho `adjust`, lý do `damaged`) + 1 khi quét món thay; `already_scanned=true` (kho đã trừ lúc quét) → chỉ bỏ khỏi số đã lấy (pick_event `pick_damage`, không cộng lại kệ) + 1 khi quét món thay. Nhóm `picked` quay về `picking` và kế hoạch đóng gói cũ bị vô hiệu. Báo Admin + Store Owner (loại `packing_issue`). Hết tồn để xuất hủy → **409** `ORD_GROUP_INSUFFICIENT_STOCK` |
| POST    | `/order-groups/:id/fulfillment/decide-partial` | Packaging, Admin | Duyệt tiếp với phần có sẵn, hoặc hủy làm lại. 🔄 Gộp 04/10: hủy = vào lại `picking` với lượt mới (`pick_round + 1`), hàng đã quét của lượt bị hủy **tự nhập lại đúng ô** (sổ kho loại `pick_cancel`) và giữ chỗ tồn lại |
| POST   | `/order-groups/:id/fulfillment/pick`           | Warehouse, Admin           | `picking → picked`: 🔄 21/09 server đối soát mọi SKU đã quét đủ số đặt trong lượt; thiếu → 409 `ORD_GROUP_PICK_INCOMPLETE` kèm danh sách |
| ~~POST~~ | ~~`/order-groups/:id/fulfillment/pack`~~ | — | 🔄 **ĐÃ GỠ khi gộp (04/10/2026)** — đóng gói xác nhận qua `POST /order-groups/:groupId/packing-plan/pack` (mục 8): cân từng kiện, trừ thùng/vật tư theo kế hoạch, chỉ ghi trạng thái đóng gói trong OptiPack (10/10/2026), không ghi ngược lên Lazada; nhóm hủy hết → 409 `ORD_GROUP_ALL_ORDERS_CANCELED` |
| ~~POST~~ | ~~`/order-groups/:id/lazada-pack/retry`~~ | — | **ĐÃ BỎ (10/10/2026)** — OptiPack không ghi ngược lên Lazada                                                                                                             |
| POST    | `/order-groups/:id/fulfillment/ship`           | Shipping, Admin                | ⚠️ **LEGACY — FE KHÔNG gọi** (09/10/2026). Tạo vận đơn không có hãng/cước. Dùng `POST /shipments` hoặc `POST /shipments/batch` (mục 10) |
| POST    | `/order-groups/:id/fulfillment/deliver`        | Shipping, Admin                | ⚠️ **LEGACY — FE KHÔNG gọi**. Dùng `POST /shipments/:id/deliver` (mục 10). 🔄 19/11 (AOFP-315): vận đơn shop tự giao bị chặn (400 `SHP_PROOF_PHOTO_REQUIRED`) vì route này không gửi được ảnh / mã quét |
| POST    | `/order-groups/:id/fulfillment/return`         | Shipping, Warehouse, Admin     | ⚠️ **LEGACY — FE KHÔNG gọi**. Bỏ qua luồng kiểm tra (đặt thẳng `returned_to_warehouse`/`returned`, không có hạn trả, không kiểm hàng, không nhập lại tồn). Dùng `/shipments/:id/fail` + `/receive-return` (giao thất bại) hoặc `/returns` (khách trả, mục 11) |

> 🆕 MỚI (09/10/2026) — Nhóm kẹt `awaiting_packaging` (bước chuyển sang `picking` lúc tạo nhóm bị lỗi) được cron 5 phút tự đưa sang `picking`; hết đơn hợp lệ thì đi đường hủy tự động. Khi nhóm tự hủy, **giữ chỗ tồn kho (K5) được nhả ngay**; khi chỉ một phần đơn bị hủy, giữ chỗ tính lại theo số đặt của đơn còn lại (trước đây phải gọi tay `stock-reservation/release`).
| 🆕 GET  | `/realtime/order-groups`                       | Mọi role có trang Nhóm đơn / Lấy hàng / Đóng gói / Vận chuyển | **MỚI (18/12/2026, AOFP-618)** — luồng `text/event-stream` (gửi Bearer như mọi API, nên web đọc bằng `fetch`, không dùng `EventSource`). `event: group` + `data: {"group_id","at"}` mỗi khi một ghi thành công lên `/order-groups/:id/...` (quét món, hoàn tất lấy, báo thiếu, phân công…); `event: ping` mỗi 25 s giữ kết nối. Chỉ báo nhóm nào đổi — màn đang mở nhóm đó tự `GET` lại. Đẩy qua Redis pub/sub nên đúng cả khi chạy nhiều pod BE **AOFP-874 (28/12/2026):** mọi thao tác ghi trên `/order-groups/:groupId/packing-plan/...` (tính lại, cấu hình lại, đổi thùng, quét, niêm phong, báo sự cố…) và việc chạy nền (tự tính kế hoạch, CP-SAT) cũng phát tin `group`; `reconfigure-preview` và `parcels/:n/guide` thì không. Web màn Đóng gói tải lại kế hoạch của nhóm đang mở khi nhận tin của nhóm đó. |
| PATCH   | `/order-groups/:id/priority`                   | **Store Owner**, Admin         | Đánh dấu đơn Hỏa Tốc/Bình thường, tự tính hạn đóng gói. 🔄 29/10/2026: nhóm hỏa tốc do khách AURELLE chọn (`requiresSelfDelivery: true`) → 409 `ORD_GROUP_PRIORITY_LOCKED` (mục 27) |

**🆕 Trạng thái mới `canceled` (29/09/2026, N1 — Mục 9.6)**: KHÔNG có endpoint ghi riêng — hệ thống **tự động** chuyển 1 Order Group sang `canceled` khi MỌI đơn bên trong không còn fulfill được (đơn bị khách/sàn hủy, hoặc sự cố logistics `lost`/`damaged_by_3pl`/`package_scrapped`...), miễn nhóm đó **chưa** tới `packed`/`shipped`/`delivered` (hàng đã đóng/giao vật lý thì không tự hủy ngầm, cần luồng `return` thủ công). Trigger: mỗi lần `syncShopOrders()`/webhook cập nhật 1 đơn sang trạng thái không-fulfill-được, hệ thống tự kiểm tra và hủy nhóm nếu đủ điều kiện — không cần Warehouse/Packaging Staff xác nhận riêng (ngoại lệ có chủ đích so với nguyên tắc "người xác nhận thay đổi quan trọng" thường dùng, vì rủi ro thấp khi nhóm chưa đóng gói). Khi hủy: tự nhả giữ chỗ đóng gói (🔄 04/10: kế hoạch `packing_plans` đang hoạt động chuyển `superseded`) + bắn Notification `group_auto_canceled` cho Store Owner, Admin và người phụ trách (nếu có).

## 7. Staff Assignment — Phân công / Đổi nhân viên phụ trách

| Method | Route                        | Role                        | Mô tả                                                                                                                                                                                                                                                                   |
| ------ | ---------------------------- | --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| POST   | `/order-groups/:id/assign`   | Admin, Warehouse            | **Gán người lấy hàng.** Admin: body rỗng = Least-Busy; `staff_id` = gán tay / đổi người. Warehouse Staff: chỉ nhận việc cho **chính mình** khi nhóm chưa có người. Đổi người khác hoặc nhóm đã gán → 403 `ORD_GROUP_STAFF_REASSIGN_FORBIDDEN`. |
| GET    | `/order-groups/staff/search` | Admin, Warehouse, Packaging | Tìm **Warehouse Staff** theo tên/email, kèm số việc đang xử lý (`activeWorkload` — 🔄 21/10: chỉ đếm nhóm còn ở bước lấy hàng) — dùng để CHỌN AI khi muốn đổi tay ở API trên. Danh sách **Packaging Staff** dùng `GET /packing/staff` (mục 8a) |

🔄 ĐÃ ĐỔI (09/10/2026) — `POST /order-groups/:id/assign` trả `OrderGroupResponse` camelCase giống mọi route nhóm đơn khác (trước đây trả document thô `_id`, `__v`, snake_case).

> **Lưu ý — đổi người hỏa tốc:** không có route riêng. Admin gọi `POST /order-groups/:id/assign` với `staff_id` cho mọi đơn (hỏa tốc lẫn thường). 🔄 **10/12/2026:** nhân viên kho không đổi người — chỉ Admin.

## 8. Kế hoạch đóng gói (`/order-groups/:groupId/packing-plan`) — 🔄 ĐÃ LÀM LẠI 04/10/2026

> 📘 **Hướng dẫn FE tích hợp đầy đủ (luồng màn hình, request/response mẫu, mã lỗi): [`INTEGRATION_GUIDE_PACKING.md`](INTEGRATION_GUIDE_PACKING.md)** — bảng dưới chỉ là tra cứu nhanh.

🔄 **ĐÃ THAY ĐỔI 04/10/2026** — toàn bộ route `/order-groups/:groupId/packaging/*` (generate, approve, adjust, reject, guide, cartonization-preview) và `POST /order-groups/:id/fulfillment/pack` **đã gỡ**. Thay bằng **1 kế hoạch cho cả nhóm** (collection `packing_plans`), gồm mọi đơn và mọi kiện của nhóm:

- **Tự tính**: khi nhóm vào `picked`, job nền (quét mỗi 10 giây) tính kế hoạch rồi chuyển nhóm sang `pending_approval` và báo Packaging Staff — **không còn nút "generate"**. Kế hoạch có trạng thái riêng: `computing` → `ready` (tự giao người, chờ chấp nhận) → `packing` (chấp nhận và bắt đầu ngay) → `packed`; nhánh phụ `failed` (lỗi dữ liệu, kèm `failureReason`; 🆕 09/10/2026 kế hoạch kẹt `computing` quá 5 phút — app dừng giữa lúc tính — cũng được tự đánh `failed` với lý do "Quá thời gian tính", bấm "Tính lại"), `rejected` (🔄 08–09/10/2026: chờ xử lý — 3 lối ra `recompute` / `manual` / `back-to-picking`), `superseded` (bị thay bởi lần tính mới — không hiện ra API).
- **Bộ giải**: BRKGA (TypeScript, xác định — cùng đầu vào cùng kết quả) cho mọi đơn; đơn ≤ 12 món được service CP-SAT (`packer/`) kiểm tra thêm ở nền. Mỗi đơn có **nhãn chứng minh**: `optimal_global` (không thể ít kiện hơn và mọi tổ hợp thùng rẻ hơn đều không chứa được, đúng với mọi cách xếp), `optimal_in_model` (CP-SAT chứng minh mọi tổ hợp tốt hơn không xếp được theo luật chồng hàng chặt hơn thực tế), `heuristic` (phương án tốt nhất tìm được, chưa chứng minh). `proof` cấp kế hoạch = nhãn yếu nhất các đơn. `cpSatPending: true` = CP-SAT đang chạy, nhãn có thể còn nâng.
- **Không còn "Từ chối, tính lại"**: sai thì **chỉnh tay** (đổi thùng 1 kiện, chuyển món sang kiện khác cùng đơn hoặc tách kiện mới) hoặc **tính lại có điều kiện** (loại thùng, ưu tiên rẻ). `reject` giờ chỉ dùng khi nhóm phải xử lý **ngoài hệ thống** (vd cần thùng gỗ).
- **Khoá lạc quan bằng `version` của kế hoạch** (không phải version nhóm): mọi thao tác ghi gửi `expected_version`; lệch → 409 `PACKING_VERSION_CONFLICT`, tải lại kế hoạch.

| Method | Route | Role | Mô tả |
| ------ | ----- | ---- | ----- |
| GET | `/order-groups/:groupId/packing-plan` | Packaging, Warehouse, Shipping, Store Owner, Admin | `{ plan }` — kế hoạch đang hoạt động, `null` nếu chưa có (nhóm chưa lấy xong hoặc job chưa chạy tới). 🆕 23/10: `plan.profileStale` · 🆕 05/11: `plan.catalogStale`, `plan.catalogChanges[]`, `plan.solver.inputs` |
| POST | `/order-groups/:groupId/packing-plan/parcels/:parcelNo/guide/rating` | Packaging, Warehouse, Admin | 🆕 05/11 `{ helpful, comment? }` → `{ plan, savedAsExample }` — chấm hướng dẫn; tốt + AI viết → ví dụ mẫu few-shot |
| GET | `/order-groups/:groupId/packing-plan/verification` | Admin | AOFP-575 — kiểm lại kế hoạch đã lưu: `violations` (validator độc lập; `null` = không có tọa độ) + `formula` (cân quy đổi tính lại, `matches`, `ruleSnapshot`) từng kiện còn giao |
| GET | `/order-groups/:groupId/packing-plan/parcels/:parcelNo/explanation` | Packaging, Warehouse, Shipping, Store Owner, Admin | AOFP-597 — vì sao chọn thùng/túi bằng lời: `{ source: 'ai'\|'template', model, fallbackReason, summary, points[{title, body}] }`. AI chỉ diễn đạt lại số liệu bộ giải; số lạ / tự nhận tối ưu khi chưa chứng minh → bản viết sẵn. Lưu đệm Redis theo phiên bản kế hoạch (AI 7 ngày, bản viết sẵn 10 phút) |
| GET | `/order-groups/:groupId/packing-plan/parcels/:parcelNo/alternatives` | Packaging, Warehouse, Shipping, Store Owner, Admin | AOFP-699 — so cách đang chọn với các cách xếp khác, từng bước: `{ prefer, proof, unavailableReason, rows[{kind, title, verdict, reason, violationCodes, fillRatio, tier, box, placements, failedStep, failedItemKeys}] }`. Dòng đầu `kind: chosen` (`verdict: chosen`) = cách đang chọn; `proof` = nhãn chứng minh của đơn. `kind`: `stack_on_fragile` \| `hard_on_soft` \| `less_fold` \| `rotate` \| `mirror` \| `drop_material` \| `other_box` (từ bảng so sánh thùng; kiện ≤ 12 món thì giải lại để có tọa độ). `verdict`: `invalid` (sai luật) \| `worse` (thua ở bậc `tier`) \| `tie` \| `better` (bộ giải bỏ sót). `box` (đã cắt hạ) + `placements` theo thứ tự bước để dựng 3D, null/[] khi không có; `failedStep` = bước đầu tiên sai luật (1-based), `failedItemKeys` = món dính lỗi ở bước đó. Thêm (21/12): dòng `kind: greedy` = cách xếp thông thường (đồ to trước, 1 lần giải mã, cùng danh mục thùng đang bật, không xét tồn); `itemRules[{sku, quantity, productCategory, fragile, foldable, uprightOnly, maxStackLoadG, minSupportPct, foldCount, loadOnTopG, onFloor, onTop}]` = luật + cách đặt từng mã; `checks[{code, label, pass}]` = luật cứng của cách đang chọn kiểm lại bằng validator; `greedyCompare{greedy, chosen: {parcels, boxCodes, fillRatio, billableG}, verdict, decidedBy{tier, greedy, chosen}}` (null khi không dựng được; `decidedBy` = tiêu chí đầu tiên hai cách khác nhau, null = hòa); `smallerBoxes[{boxCode, boxName, innerVolumeMm3, itemsVolumeMm3, maxLoadG, itemsWeightG, longestInnerMm, longestItemMm, parcels, reason}]` = thùng lòng nhỏ hơn (gần nhất trước, tối đa 4), `parcels` null = không xếp được, `reason` lấy từ bảng so sánh thùng. Chỉ đọc, không lưu |
| GET | `/order-groups/:groupId/packing-plan/parcels/:parcelNo/guide/trace` | Admin | `{ trace \| null }` — system prompt, JSON dữ kiện đã gửi AI, phản hồi thô, model, ví dụ đã dùng (lưu 30 ngày) |
| POST | `/order-groups/:groupId/packing-plan/parcels/:parcelNo/guide/feedback` | Packaging, Warehouse, Admin | AOFP-489/490 `{ topic, comment, suggested_box_code? }` → `{ ok }`. `topic`: `wrong_step·unclear·missing_step·too_long·box_choice·other`. `box_choice` (có thùng hợp hơn) bắt buộc `suggested_box_code` (thùng đang dùng trong danh mục, khác thùng hiện tại → sai thì `400 PACKING_FEEDBACK_BOX_INVALID`), gửi được khi kiện chưa có hướng dẫn; chủ đề khác cần hướng dẫn (`409 PACKING_GUIDE_NOT_AVAILABLE`) |
| GET | `/packing/guide-feedback?unreviewed=&limit=` | Store Owner, Admin | `{ items, unreviewed }`; mỗi góp ý có thêm (AOFP-490) `productTypes, suggestedBoxCode, decision (null·approved·rejected), aiNote, ruleActive` |
| POST | `/packing/guide-feedback/:id/review` | **Admin** | 🔄 AOFP-490 `{ decision: 'approved'\|'rejected', note? }` (trước là "đánh dấu đã xem", không body). Chỉ góp ý **đã duyệt** mới được AI dùng: `box_choice` → luật ưu tiên thùng cho kiện cùng tập loại sản phẩm; chủ đề khác → `note` (≤ 300 ký tự, bỏ trống = nội dung góp ý) gửi kèm prompt viết hướng dẫn. Đã quyết định rồi → `409` |
| POST | `/packing/guide-feedback/:id/rule` | **Admin** | AOFP-490 `{ active }` — tắt / bật lại luật ưu tiên thùng của góp ý `box_choice` đã duyệt |
| POST | `/order-groups/:groupId/packing-plan/undo-approve` | Packaging, Admin | Quay lại chờ chấp nhận trước khi từng niêm phong. Body `{ expected_version }`, response `{ plan }`. Kế hoạch `packing`/`approved` → `ready`, nhóm → `pending_approval`; version +1, giữ kế hoạch/phân công, xóa lượt quét và người/giờ chấp nhận/bắt đầu, ghi `activity.kind = undo_approve`. Không hoàn tồn/hao hụt. Đã/từng niêm phong hoặc có kiện phải tháo → 409 `PACKING_UNDO_APPROVE_NOT_ALLOWED`; version cũ → 409 `PACKING_VERSION_CONFLICT`; sai trạng thái → 409 `PACKING_WRONG_PLAN_STATUS`. Chi tiết: guide Packing mục 2.3.1 |
| GET | `/packing-plans/summary?group_ids=a,b,c` | Packaging, Warehouse, Shipping, Store Owner, Admin | `{ summaries[] }` tóm tắt tối đa 200 nhóm (trạng thái, version, nhãn, `cpSatPending`, số kiện, chi phí đóng gói, `failureReason`) — dùng cho bảng hàng chờ |
| POST | `/order-groups/:groupId/packing-plan/recompute` | Packaging, Admin | Tính lại, thay kế hoạch `ready`/`failed`/`rejected` hiện tại (nhóm `pending_approval` tạm về `picked` rồi tính ngay). Body `{ expected_version?, exclude_box_codes?: string[], prefer?: 'fewest_parcels' \| 'fullest' }` — `expected_version` bắt buộc khi đã có kế hoạch |
| POST | `/order-groups/:groupId/packing-plan/approve` | Packaging, Admin | Chấp nhận và bắt đầu ngay: `ready → packing`, nhóm `pending_approval → approved_for_packing`, version +1 trong cùng transaction; ghi người/giờ duyệt và bắt đầu. Còn đơn chưa xếp hết món → 409 `PACKING_HAS_UNPLACED`; nhóm đã hủy hết đơn → 409 `ORD_GROUP_ALL_ORDERS_CANCELED`; tự duyệt kế hoạch `source: manual` → 403 `PACKING_SELF_APPROVE_FORBIDDEN`; 🆕 19/11 hồ sơ hàng / danh mục bao bì đổi sau lúc tính → 409 `PACKING_PLAN_STALE` (`details.catalogChanges`, gọi `recompute`); thùng của kế hoạch hết tồn → 409 `PKG_BOX_OUT_OF_STOCK` |
| POST | `/order-groups/:groupId/packing-plan/reject` | Packaging, Admin | 🔄 ĐÃ ĐỔI 08/10/2026 — từ chối **có kiểm soát**: kế hoạch `rejected` (vẫn hoạt động để job không tự tính lại), nhóm về `picked`, báo Admin + Store Owner (hoặc đích danh `owner_id`). Body `{ expected_version, reason, note?, owner_id? }` — `reason` là **mã** (xem 8a.8), `note` bắt buộc khi `OTHER`. Có hạn xử lý 2 giờ làm việc (`rejection.dueAt`), quá hạn được nhắc 1 lần. Lối ra: `recompute`, `manual` hoặc `back-to-picking` (🆕 09/10/2026). Danh sách người xử lý (`owner_id`): `GET /packing/staff` |
| 🆕 POST | `/order-groups/:groupId/packing-plan/back-to-picking` | Packaging, Admin | **MỚI (09/10/2026)** — lối ra thứ 3 sau khi từ chối: trả nhóm về bước lấy hàng (vd phát hiện áo bẩn, cần lấy cái khác). Chỉ khi kế hoạch `rejected` (khác → 409 `PACKING_WRONG_PLAN_STATUS`). Body `{ expected_version, items: [{ sku, quantity, restock? }] (≥1 dòng), note? (≤500) }`. `restock` mặc định `false` = món hỏng, rút khỏi số "đã lấy", **không về kệ**; `true` = món lấy nhầm còn tốt, **cộng lại tồn đúng ô đã lấy** (sổ kho loại `reject_return`). Kế hoạch → `superseded` (`rejection.resolution = back_to_picking`), nhóm `picked → picking`, giữ chỗ tồn tính lại; người lấy hàng được giao (không có thì mọi Warehouse Staff) nhận thông báo `packing_issue`. Kho quét bù đúng số món đã rút rồi bấm `fulfillment/pick` — kế hoạch mới tự tính. SKU không có trong hàng đã lấy hoặc khai vượt số đã lấy → 400 `PACKING_BACK_TO_PICKING_INVALID` (`details: {sku, requested, picked}`) |
| POST | `/order-groups/:groupId/packing-plan/parcels/:parcelNo/change-box-in-session` | Packaging, Warehouse, Admin | 🆕 08/10/2026 — đổi thùng khi **đang đóng** (kế hoạch `approved`/`packing`, kiện chưa niêm phong). Body `{ expected_version, box_code, reason, note?, old_box_outcome: 'unused' \| 'damaged' }`. `unused` = thùng cũ chưa dùng, trả kệ, không trừ gì; `damaged` = đã hỏng/rách → trừ 1 thùng cũ khỏi tồn + ghi sổ `waste`. Xếp lại qua validator, **giữ các lần quét đã có**. Lỗi: 409 `PACKING_PARCEL_WRONG_STATUS` (kiện đã niêm phong), 409 `PACKING_WRONG_PLAN_STATUS`, 400 `PACKING_SAME_BOX` (trùng thùng cũ mà khai chưa dùng), 422 `PACKING_BOX_DOES_NOT_FIT`, 409 `PKG_BOX_OUT_OF_STOCK` |
| POST | `/order-groups/:groupId/packing-plan/slips-printed` | Packaging, Warehouse, Admin | 🆕 AOFP-474 (09/12/2026) — ghi nhận đã in phiếu đơn hàng (`GET /documents/packing-slip/:groupId?parcel=N`). Body `{ expected_version, parcel_no? }` — bỏ `parcel_no` = mọi kiện chờ niêm phong. Response `{ plan }` (`parcels[].slipPrintedAt`, `slipPrintedBy`). Chưa ghi nhận thì `seal` / `pack` trả 409 `PACKING_SLIP_NOT_PRINTED` (`details.parcelNos`); kiện không còn `pending` → 409 `PACKING_PARCEL_WRONG_STATUS` |
| POST | `/order-groups/:groupId/packing-plan/parcels/:parcelNo/unseal` | Packaging, Warehouse, Store Owner, Admin | 🆕 08/10/2026 — **hoàn tác niêm phong** 1 kiện (`sealed`/`held`) để đóng lại. Body `{ expected_version, reason, note?, box_condition: 'reusable' \| 'damaged', rescan? }`. Kế hoạch còn `packing`: nhân viên đóng gói làm được. Nhóm đã `packed` (chưa giao): **chỉ Admin/Store Owner** (nhân viên → 403 `PACKING_UNSEAL_NOT_ALLOWED`); kế hoạch về `packing`, nhóm về `approved_for_packing`. Đã giao (`shipped`+) → 409 `PACKING_WRONG_PLAN_STATUS`. `reusable` = dùng lại thùng, niêm phong lại **không trừ tồn lần 2**; `damaged` = thùng + vật tư lần trước coi như mất, niêm phong lại trừ cái mới, ghi hao hụt. Response `{ plan, wasPacked, warnings[] }` — nếu `wasPacked` có cảnh báo Lazada không hoàn tác được Pack |
| POST | `/order-groups/:groupId/packing-plan/manual` | Packaging, Admin | 🆕 08/10/2026 — **đóng gói thủ công** sau khi từ chối. Body `{ expected_version, parcels: [{ order_id, box_code, item_keys[] }], note }`. Kiểm đủ món (mỗi món đúng 1 kiện), thùng còn tồn, không quá tải. Tạo kế hoạch mới `source: 'manual'` ở `ready`, nhóm `pending_approval` — người KHÁC duyệt như luồng thường (🔄 09/10/2026: nay được kiểm thật — người lập tự `approve` → 403 `PACKING_SELF_APPROVE_FORBIDDEN`). Lỗi: 422 `PACKING_MANUAL_PACK_INVALID`, 409 `PKG_BOX_OUT_OF_STOCK`, 409 `PACKING_WRONG_PLAN_STATUS` (chỉ khi đang `rejected`) |
| POST | `/order-groups/:groupId/packing-plan/parcels/:parcelNo/change-box` | Packaging, Admin | Đổi thùng 1 kiện: xếp lại đúng các món của kiện vào thùng mới, phải qua validator (không vừa → 422 `PACKING_BOX_DOES_NOT_FIT`, hết thùng → 409 `PKG_BOX_OUT_OF_STOCK`). Body `{ expected_version, box_code, reason, note? }` |
| POST | `/order-groups/:groupId/packing-plan/parcels/:parcelNo/move-item` | Packaging, Admin | Chuyển 1 món sang kiện khác **cùng đơn** (`to_parcel_no`) hoặc tách kiện mới (`to_parcel_no` bỏ trống/null — hệ thống chọn thùng). Cả 2 kiện bị ảnh hưởng xếp lại và validate. Sang kiện của đơn khác → 400 `PACKING_MOVE_ACROSS_ORDERS`. Body `{ expected_version, item_key, to_parcel_no?, reason, note? }` |
| POST | `/order-groups/:groupId/packing-plan/parcels/:parcelNo/guide` | Packaging, Warehouse, Admin | Hướng dẫn đóng gói từng bước cho 1 kiện (engine quyết định vị trí/thứ tự, AI Groq viết lời; chưa cấu hình/AI trả sai → câu mẫu). Body `{ regenerate? }`. Không cần `expected_version`, không đổi `version`. Giới hạn 10 lần/phút |
| POST | `/order-groups/:groupId/packing-plan/pack` | Packaging, Warehouse, Admin | 🔄 **ĐÃ ĐỔI 05/10/2026 — giờ là LỐI TẮT** (không quét từng món): nhận kế hoạch `approved` hoặc `packing`. Body `{ expected_version, parcels: [{ parcel_no, weight_kg }] }` — cân cho **đủ các kiện CHƯA niêm phong**, mỗi kiện đúng 1 lần (sai → 400 `PACKING_PACK_WEIGHTS_MISMATCH`; khi chưa niêm phong kiện nào thì vẫn là "đủ mọi kiện" như trước). Món chưa quét được ghi quét `bypass`. Trừ 1 thùng/kiện + vật tư. **Kiện lệch cân quá ngưỡng KHÔNG còn thành packed ngay** — kiện vào `held`, kế hoạch dừng ở `packing` tới khi có người xem lại (mục 8a.3). Response thêm `completed` (true = nhóm vừa sang packed) — trạng thái chỉ ghi trong OptiPack, không còn `lazadaPackSync`. Cài đặt `require_scan = true` → 409 `PACKING_SCAN_REQUIRED`. 🆕 13/11: mỗi phần tử `parcels[]` nhận thêm `photo_urls?` (như route `seal`); `require_seal_photo = true` mà kiện thiếu ảnh → 409 `PACKING_SEAL_PHOTO_REQUIRED` |
| POST | `/order-groups/:groupId/packing-plan/approve` (🔄 05/10) | Packaging, Admin | Body thêm `override_reason?` (3–500 ký tự) — **bắt buộc** khi có đơn vượt số kiện tối đa trong cài đặt (`orders[].overParcelLimit = true`), thiếu → 422 `PACKING_PARCEL_LIMIT_EXCEEDED` |

`reason` của chỉnh tay: `PRODUCT_MORE_FRAGILE_THAN_EXPECTED` / `RECOMMENDED_BOX_NOT_IN_STOCK` / `OTHER` (`OTHER` bắt buộc `note`, thiếu → 400 `PACKING_NOTE_REQUIRED`). Mọi chỉnh tay ghi vào `adjustments[]`.

🆕 **23/10/2026 — `plan.profileStale`** (boolean): `true` khi có hồ sơ SKU của kế hoạch được kho xác nhận lại SAU lúc tính, tức `itemProfiles` (loại hàng, túi zip) và số đo đã cũ. Chỉ tính cho kế hoạch `ready`/`approved`; `computing`, `packing`, `packed`, `failed`, `rejected` luôn `false` (đã niêm phong kiện thì không tính lại được). **Chỉ `GET .../packing-plan` tính cờ này**; mọi route ghi (approve, change-box, move-item, recompute, ...) trả `false` — FE đọc cờ từ GET, đừng lấy từ response của route ghi. Có thể báo nhầm khi kho xác nhận lại hồ sơ mà không đổi giá trị. Cách xử lý ở FE: hiện banner "Hồ sơ SKU đã đổi sau khi tính kế hoạch, nên tính lại" và nút Tính lại (`POST .../recompute`, đã có). Không có migration, không route mới.

🆕 **05/11/2026 — `plan.catalogStale` + `plan.catalogChanges[]`**: mỗi kế hoạch tính từ 05/11 chụp lại danh mục bộ giải đã đọc (`plan.solver.inputs` = `{boxCodes, mailerCodes, materialCodes, materialRulesVersion, volumetricDivisor, billingStepG}`; bên trong lưu dấu vân tay số đo/bì/tải/giá từng mã). GET so với danh mục hiện tại: thùng/túi/vật tư mới, đổi số đo hoặc giá, ngừng dùng, luật vật tư đổi phiên bản, luật cước đổi → `catalogStale: true` + câu nêu đích danh. Tồn kho đổi **không** tính. Cùng phạm vi trạng thái và cách xử lý FE như `profileStale` (banner + nút Tính lại); kế hoạch trước 05/11 luôn `false`.

**Response `plan`** (camelCase, đơn vị mm và gram, trục z hướng lên): `id`, `orderGroupId`, `revision` (lần tính thứ mấy), `version`, 🆕 23/10 `profileStale` (xem dưới), `status`, `failureReason`, `proof`, `cpSatPending`, `orders[]` (`orderId`, `platformOrderId`, `status` `ok|partial|no_fit`, `unplaced[]` `{itemKey, code, reason}`, `proof`, `lowerBoundParcels`, `explanation[]`, `strategy`, `cpSat` `pending|done|skipped|unavailable`, 🆕 04/10 `stockSuggestion` — `null` hoặc `{parcels, packagingCostVnd, avgFill, currentParcels, currentAvgFill, savingVnd, missing[] {boxCode, boxName, needed, available}}`: nếu kho đủ các thùng ở `missing` thì đơn đóng được như vậy; chụp lúc tính, đổi thùng/chuyển món không tính lại), `parcels[]` (`parcelNo` 1..N trong cả nhóm, `orderId`, `platformOrderId`, `box` `{code, name, innerMm, outerMm, tareG, maxLoadG, priceVnd, 🆕 08/11 cutFromInnerHeightMm}` (chỉ kế hoạch lưu trước 22/12/2026 có thùng cắt hạ, từ đó luôn `null`: `innerMm`/`outerMm` là số SAU cắt, `cutFromInnerHeightMm` = chiều cao lòng gốc, `null` = không cắt; cước/lấp đầy tính theo số sau cắt), `placements[]` `{itemKey, sku, step, x, y, z, dx, dy, dz, orientation, folded}`, `fillRatio`, 🆕 17/11 `fillHint` — `null` hoặc `{suggestInnerMm {lengthMm, widthMm, heightMm}, suggestFill}`: thùng đầy < 80% mà danh mục không có thùng nhỏ hơn chứa vừa kiện → lòng thùng nhỏ nhất xếp vừa (đã giải lại thật, đúng luật xếp chồng) và tỉ lệ lấp đầy nếu dùng cỡ đó; chỉ bộ giải ghi; chỉnh tay làm mất cả gợi ý lẫn câu lấp đầy trong `explanation`, CP-SAT thay kiện thì tính lại theo thùng mới, `itemsWeightG`, `estimatedWeightG`, `volumetricWeightG` (cân quy đổi, g — theo hệ số chia khối của kế hoạch), 🆕 29/11 `billableWeightG` (cân tính cước, g = max(`actualWeightKg` nếu đã cân, không thì `estimatedWeightG`; `volumetricWeightG`) làm tròn lên bậc của hãng — FE chỉ đọc, không tự tính), `materials[]`, `materialsWeightG`, `materialsCostVnd`, `shippingCostVnd`, `guide`, `actualWeightKg`, `isAbnormal`, `materialsShortfall[]`, 🆕 05/11 `boxComparison` — `null` hoặc bảng so sánh thùng của kiện `{prefer, weights, rows[] {boxCode, boxName, kind, isChosen, eligible, 🆕 08/11 parcels (số thùng loại đó cần; >1 = phải tách kiện, số liệu là tổng; thùng không chứa hết 1 kiện giờ vẫn được so), rank, score, criteria, billableWeightG, packagingCostVnd, fillRatio, folds, estimatedWeightG, available, verdict}, scoresConsistent, summary, generatedAt}`: thứ hạng theo luật bậc của bộ giải, điểm 0–10 có trọng số; tính lúc giải và sau mỗi lần chỉnh tay — chi tiết `INTEGRATION_GUIDE_PACKING.md` mục 2.7.1), `itemProfiles[]`, `adjustments[]`, `solver` `{engineVersion, computationMs, options}`, `totals` `{parcels, packagingCostVnd, estimatedWeightG, avgFill}` (🆕 04/10 `avgFill` = tổng thể tích hàng ÷ tổng lòng thùng, 0..1), `approvedAt`, `rejectedAt`, `rejectionReason`, `packedAt`, `createdAt`, `updatedAt`.

🆕 **Response `plan` thêm (05/10/2026)**: `orders[].overParcelLimit`, `orders[].status` có thêm `canceled` (đơn hủy sau khi đã bắt đầu đóng); mỗi `parcels[]` thêm `status` (`pending|sealed|held|to_unpack|voided`), `hasFragile`, `boxConsumed`, `scannedCount`, `itemCount`, `scans[]` `{itemKey, sku, method: barcode|manual|bypass, by, at}`, `sealedBy`, `sealedAt`, `weighings[]` `{weightKg, kind: seal|reweigh, isAbnormal, by, at}`, `reviews[]` `{action, reason, note, by, at}`, `unpack` (`null` hoặc `{reason, requestedAt, boxCondition, unitsRestocked, note, by, doneAt}`); cấp kế hoạch thêm `issues[]`, `activity[]`, `session` `{assignedPackerId, assignedPackerAt, startedBy, startedAt, packMode: scan|quick|null, approveOverrideReason, parcelCounts}`, `solver.options.fragileCushionMm`. `status` kế hoạch có thêm `packing`. `totals` chỉ tính kiện còn giao (bỏ `to_unpack`/`voided`). `GET /packing-plans/summary` thêm `assignedPackerId`, `parcelCounts`.

Dữ liệu cũ: `packaging_recommendations` giữ nguyên làm lịch sử. Nhóm đang `pending_approval`/`approved_for_packing` chỉ có phương án cũ cần chạy `npx ts-node -r tsconfig-paths/register scripts/migrate-to-packing-plans.ts` (mặc định chỉ in, `--apply` mới ghi; nhãn luôn `heuristic`).

## 8a. 🆕 Phiên đóng gói, cài đặt, báo cáo — 05/10/2026

### 8a.1 Luồng

```
kế hoạch ready ──approve (chấp nhận & bắt đầu)──► packing ──(mọi kiện còn giao đều sealed)──► packed
mỗi kiện:  pending ──quét đủ món──► seal + cân ──┬─ trong ngưỡng ─► sealed
                                                └─ lệch quá ngưỡng ─► held ──review──► sealed | held | pending (reopen)
đơn hủy sau khi đã bắt đầu đóng:  kiện của đơn ─► to_unpack ──unpack──► voided
```

- Nhóm đơn **vẫn ở `approved_for_packing`** suốt phiên; sang `packed` cùng transaction với kiện cuối cùng (response `completed: true`; không ghi ngược lên Lazada).
- Thùng + vật tư bị trừ tồn **lúc niêm phong từng kiện** (trước đây trừ cả nhóm lúc `pack`). Mở kiện ra đóng lại (`reopen`) không trừ lần 2.
- 🔄 01/12/2026: đã bỏ luật "hàng dễ vỡ chỉ dùng thùng mới"; thùng chỉ phân biệt dùng được hay không. Mọi kiện lấy được cả hàng mới lẫn hàng tái sử dụng (tự lấy tái sử dụng trước). `allow_reused_box_for_fragile` còn nhận nhưng không còn tác dụng; mã `PACKING_BOX_SOURCE_NOT_ALLOWED` đã gỡ. Web không còn gửi `box_source` (BE vẫn nhận cho app mobile).

### 8a.2 Route phiên đóng gói (`/order-groups/:groupId/packing-plan/...`)

| Method | Route | Role | Body / Mô tả |
| ------ | ----- | ---- | ------------ |
| POST | `start` | Packaging, Warehouse, Admin | `{ expected_version }` — tương thích `approved` cũ → `packing`. Luồng mới `/approve` đã bắt đầu đóng; gọi lại khi `packing` không đổi version/người/giờ/hoạt động |
| POST | `parcels/:parcelNo/scan` | Packaging, Warehouse, Admin | `{ code, quantity?=1, scan_method: barcode\|manual, client_event_id? }` — **không cần `expected_version`** (quét liên tục). `code` = SKU sàn hoặc SKU nội bộ đã nối, không phân biệt hoa/thường. Response `{ plan, scan: { parcelNo, sku, itemKeys[], remainingInParcel, duplicate } }`. Trùng `client_event_id` → `duplicate: true`, không đếm thêm. Lỗi: 409 `PACKING_SCAN_WRONG_PARCEL` (món của kiện khác — `details.belongsToParcels`), 404 `PACKING_SCAN_NOT_IN_PLAN`, 409 `PACKING_SCAN_OVER`, 409 `PACKING_PARCEL_WRONG_STATUS` (kiện đã niêm phong/đang giữ/phải tháo) |
| POST | `parcels/:parcelNo/confirm-all` 🆕 01/12 | Packaging, Warehouse, Admin | `{ expected_version }` — xác nhận đủ mọi món còn lại của 1 kiện mà không quét; ghi `bypass` + `activity` `confirm_all`. Dùng cho mọi nhóm (kể cả ≥ 2 đơn). 409 `PACKING_SCAN_REQUIRED` khi cài đặt bắt buộc quét |
| POST | `parcels/:parcelNo/unscan` | Packaging, Warehouse, Admin | `{ expected_version, item_key, reason }` — gỡ 1 lần quét nhầm, ghi `activity[]`. 404 `PACKING_SCAN_NOT_FOUND` |
| GET | `box-sources` 🆕 21/10 | Packaging, Warehouse, Store Owner, Admin | Chỉ đọc: mỗi kiện `planned` = `reused`/`new` (tái sử dụng trước; web chỉ dùng `outOfStock`), `forcedNewReason`, `outOfStock`, `used` (đã niêm phong), tồn 2 ngăn của từng mã thùng |
| POST | `parcels/:parcelNo/seal` | Packaging, Warehouse, Admin | `{ expected_version, weight_kg, box_source?: 'auto'\|'new'\|'reused', box_source_reason?, box_source_note? }` (🆕 21/10: khác `planned` → bắt buộc lý do, 400 `PACKING_BOX_SOURCE_REASON_REQUIRED`; tái sử dụng cho kiện dễ vỡ → 409 `PACKING_BOX_SOURCE_NOT_ALLOWED`) — kiện phải quét đủ (409 `PACKING_PARCEL_NOT_FULLY_SCANNED`, `details.missing[]`). Trừ thùng + vật tư của kiện (hết thùng → 409 `PKG_BOX_OUT_OF_STOCK`). Lệch quá ngưỡng → kiện `held` + thông báo `packing_parcel_held` (Packaging Staff, Store Owner). Response `{ plan, completed }`. 🆕 13/11: `photo_urls?` (tối đa 3 URL từ `POST /proof-photos`) — ảnh bằng chứng lúc niêm phong, lưu vào kiện (`parcels[].sealPhotoUrls`); cài đặt `require_seal_photo = true` mà thiếu ảnh → 409 `PACKING_SEAL_PHOTO_REQUIRED` (`details.parcelNos`). Hoàn tác / mở lại kiện: ảnh cũ chuyển vào `activity[].photoUrls` (kind `unseal`), niêm phong lại phải chụp mới |
| POST | `parcels/:parcelNo/review` | Packaging, Admin | `{ expected_version, action: accept\|reweigh\|reopen, weight_kg?, reason, note?, rescan? }` — chỉ cho kiện `held`. `accept` và 🔄 (19/11, AOFP-331) `reweigh`: người KHÁC người niêm phong (tự làm → 403 `PACKING_SELF_REVIEW_FORBIDDEN`; `reopen` vẫn tự làm được). `reweigh`: bắt buộc `weight_kg` (400 `PACKING_WEIGHT_REQUIRED`), hết lệch → `sealed`. `reopen`: kiện về `pending` (`rescan: true` xóa các lần quét). `reason`: `SCALE_ERROR` / `MATERIALS_HEAVIER` / `PRODUCT_WEIGHT_WRONG` / `WRONG_ITEM_INSIDE` / `OTHER` (cần `note`). Response như `seal` |
| GET | `replacement-warehouses` | Packaging, Warehouse, Store Owner, Admin | 🆕 AOFP-332 (19/11/2026) — kho đang hoạt động `[{ id, code, name }]` để chọn `warehouse_id` khi `report-issue` với `resolution: replace` (Staff đóng gói không gọi được `/warehouse/warehouses`). Chỉ đọc |
| POST | `report-issue` | Packaging, Warehouse, Admin | `{ expected_version, parcel_no, item_key, issue: damaged\|missing\|wrong_item, resolution: replace\|back_to_picking, warehouse_id?, bin_location_id?, note?, photo_urls? }` (🔄 10/11: `photo_urls` ảnh món lỗi, không bắt buộc; `issues[].photoUrls` trong response) — kiện phải đang `pending`. **replace**: lấy 1 món thay từ kệ ngay (bắt buộc `warehouse_id`, 400 `PACKING_REPLACEMENT_WAREHOUSE_REQUIRED`; kho hết → 409 `ORD_GROUP_INSUFFICIENT_STOCK`), món đó phải quét lại. **back_to_picking**: kế hoạch bị thay, nhóm `approved_for_packing → picking` để Warehouse lấy món thay (chỉ khi chưa niêm phong kiện nào — 409 `PACKING_ISSUE_HAS_SEALED_PARCELS`); khi lấy xong hệ thống tự tính lại kế hoạch. Thông báo `packing_issue` |
| POST | `parcels/:parcelNo/unpack` | Packaging, Warehouse, Admin | `{ expected_version, box_condition: reusable\|damaged, recovered_materials?: [{ code, quantity }], note? }` — chỉ kiện `to_unpack`. Hàng về **đúng ô đã lấy** (sổ kho loại `cancel_unpack`), thùng `reusable` vào kho tái sử dụng (sổ vật tư `recover`), `damaged` ghi bỏ. 🔄 AOFP-332: kiện dùng thùng **đã cắt hạ** (`box.cutFromInnerHeightMm` khác null) luôn tính `damaged` dù gửi `reusable` — thùng cắt không vào ngăn tái sử dụng nguyên cỡ. 🆕 `recovered_materials`: vật tư chèn còn dùng lại được (mã phải có trong `parcels[].materials`, không vượt số lượng — sai → 400 `PACKING_RECOVER_MATERIAL_INVALID`; vật tư chưa bật `reusable` → 400 `PKG_MATERIAL_NOT_REUSABLE`); không gửi = bỏ hết như trước. Kiện thành `voided`, `unpack.recoveredMaterials[]` ghi kết quả. Response `{ plan, completed, restocked, withoutLocation, box: reused\|discarded\|not_consumed\|unknown, materials[] {code, quantity, outcome} }` — `withoutLocation > 0` = có món không biết trả về ô nào (lần quét cũ không lưu ô), kho đối soát tay |
| POST | `finish` | Packaging, Warehouse, Admin | `{ expected_version }` — hoàn tất khi mọi kiện còn giao đã niêm phong nhưng kế hoạch chưa tự sang packed (vd đơn còn kiện chưa đóng vừa bị hủy). Chưa đủ → 409 `PACKING_NOT_COMPLETE` (`details.parcels[]`) |
| POST | `assign` | Packaging, Admin | `{ mode: auto\|manual, staff_id? }` — giao người đóng (Packaging Staff). `auto` = ít kế hoạch đang mở nhất; `manual` phải là Packaging Staff đang hoạt động (422 `PACKING_PACKER_INVALID`). Không có ai → 409 `PACKING_NO_PACKER_AVAILABLE`. Kế hoạch mới `ready` được **tự giao** (tính lại thì giữ người cũ), người được giao nhận thông báo `packing_assigned`. Danh sách chọn `staff_id`: `GET /packing/staff` (🆕 09/10/2026, xem dưới) |

🆕 MỚI (09/10/2026) — **`GET /packing/staff?q=`** — Role: Packaging, Store Owner, Admin. Packaging Staff đang hoạt động (tìm theo tên/email, không phân biệt hoa thường), kèm số kế hoạch đang mở (`ready`/`approved`/`packing`) được giao cho họ. Response `{ staff: [{ staffId, fullName, email, activeWorkload }] }` — nguồn cho dropdown `assign.staff_id` và `reject.owner_id` (trước đây không có route nào trả danh sách Packaging Staff).

### 8a.3 Kiện lệch cân — ai được làm gì

| Việc | Ai |
| ---- | -- |
| Niêm phong, cân | Packaging, Warehouse, Admin |
| Chấp nhận dù lệch (`accept`) | Packaging Staff **khác** người niêm phong, hoặc Admin (Admin cũng không tự duyệt kiện chính mình niêm phong) |
| Cân lại, mở ra đóng lại | Packaging, Admin (kể cả người niêm phong) |

### 8a.4 Đơn hủy sau khi đã bắt đầu đóng

- Kế hoạch `packing`/`packed`: **không thay cả kế hoạch** như trước. Đơn bị hủy → `orders[].status = canceled`, mọi kiện của đơn → `to_unpack` (kể cả kiện chưa niêm phong — hàng đã lấy khỏi kệ vẫn phải trả). Kiện các đơn khác giữ nguyên. Thông báo `unpack_required` (Packaging Staff + người đóng được giao).
- Mọi đơn đều hủy: nhóm → `canceled` (🆕 cho phép cả từ `packed`), kế hoạch vẫn hoạt động tới khi tháo xong mọi kiện rồi mới kết thúc.
- Còn kiện `to_unpack` → **không giao được**: `POST /shipments/batch` và bắt đầu giao trả 409 `SHP_PARCELS_TO_UNPACK`. Kiện `to_unpack`/`voided` không xuất hiện trong báo giá, phiếu đóng gói, nhãn.
- Kế hoạch còn `ready`/`approved` (chưa bắt đầu đóng): kế hoạch bị thay, nhóm về `picked`, hệ thống tự tính lại. 🆕 **(05/10 tối)** Đồng thời — và cả khi nhóm đang `picking`/`picked` — hàng **đã lấy vượt nhu cầu các đơn còn lại** (= hàng của đơn bị hủy) **tự cộng lại tồn đúng ô đã lấy** (sổ kho loại `cancel_return`), Warehouse Staff + người lấy hàng được giao nhận thông báo `return_to_shelf` liệt kê `SKU ×số lượng → ô <mã ô>` để đem hàng trong giỏ trả về. Hủy hết nhóm → trả mọi món đã lấy. Gọi lặp không cộng 2 lần.
- 🆕 **Giữ chỗ tồn (K5) khớp hàng thật**: món hỏng bị loại / trả kệ làm giảm bộ đếm "đã lấy" của giữ chỗ; lấy món thay cộng lại. Nhờ vậy "trả về lấy hàng" giữ chỗ đúng món thay (trước đây giữ 0).

### 8a.5 Cài đặt đóng gói (`/packing/settings`)

| Method | Route | Role | Mô tả |
| ------ | ----- | ---- | ----- |
| GET | `/packing/settings` | Packaging, Warehouse, Store Owner, Admin | `{ settings: { version, abnormalWeightThreshold, weightToleranceMinG, weightToleranceMaxG, fragileCushionMm, defaultPrefer, maxParcelsPerOrder, allowReusedBoxForFragile, requireScan, requireSealPhoto, guideStylePrompt, guideStylePromptIsDefault, guideStylePromptDefault, guidePromptCoreHead, guidePromptCoreTail, updatedBy, updatedAt } }` — `version: null` = đang dùng mặc định (0.2 / 5 mm / fewest_parcels / không giới hạn / false / false). 13/11: system prompt gửi AI = `guidePromptCoreHead` + `guideStylePrompt` + `guidePromptCoreTail` (lõi chỉ xem, không sửa); `guideStylePromptDefault` = văn phong mặc định để hiện khi bấm khôi phục |
| PUT | `/packing/settings` | Store Owner, Admin | Body (đều tùy chọn): `expected_version`, `abnormal_weight_threshold` (0.01–1), 🆕 01/12 `weight_tolerance_min_g` (0–5000, `null` = không đặt), `weight_tolerance_max_g` (1–100000, `null` = không đặt) — **3 trường sai số cân chỉ Admin được đổi**: vai trò khác gửi giá trị khác giá trị đang dùng → 403 `PACKING_TOLERANCE_ADMIN_ONLY`; ít nhất > nhiều nhất → 400 `PACKING_TOLERANCE_INVALID`, `fragile_cushion_mm` (0–50), `default_prefer`, `max_parcels_per_order` (≥1, `null` = bỏ giới hạn), `allow_reused_box_for_fragile`, `require_scan`, `require_seal_photo` (🆕 13/11: bắt buộc ảnh khi niêm phong; server chưa cấu hình Cloudinary → 409 `PACKING_SEAL_PHOTO_STORAGE_MISSING`), `guide_style_prompt` (09/11: văn phong prompt AI hướng dẫn, ≤ 4000 ký tự, `null` = khôi phục mặc định). Mỗi lần lưu = 1 version mới (giữ lịch sử). Trùng/lệch version → 409 `PACKING_SETTINGS_CONFLICT` |

🆕 01/12: được lệch = ước tính × tỷ lệ, nâng lên mức ít nhất rồi hạ xuống mức nhiều nhất. Mọi response kế hoạch có `parcels[].allowedWeightG: { min, max } | null` (g, theo cài đặt đang dùng; `null` = không có cân ước tính, kiện luôn bị giữ). Cân đúng biên vẫn qua.

Sai số cân + luật dễ vỡ + bắt buộc quét áp dụng **ngay** cho các lần niêm phong sau. Đệm dễ vỡ, mục tiêu mặc định, số kiện tối đa áp dụng cho **lần tính kế hoạch tiếp theo** (kế hoạch đã tính giữ đệm đã chụp trong `solver.options.fragileCushionMm`).

### 8a.6 Báo cáo hiệu suất (`GET /packing/reports/summary`)

Role: Store Owner, Admin. Query `from`, `to` (ISO, mặc định 30 ngày gần nhất), `staff_id?`. Sai khoảng ngày → 400 `PACKING_INVALID_DATE_RANGE`. Response `{ report: { from, to, groups, orders, parcels, avgWaitMinutes, avgPackMinutes, heldRate, acceptedDespiteDeviation, approvedIntactRate, minimalParcelRate, scanRate, packagingCostVnd, issues: {damaged, missing, wrongItem}, byStaff[] {staffId, name, groups, parcels, avgPackMinutes, heldParcels, quickPackGroups} } }`. Từ 18/10/2026, giờ bắt đầu được ghi ngay khi chấp nhận (kể cả sau đó dùng lối tắt `pack`), nên `avgWaitMinutes` của dữ liệu mới bằng 0; `avgPackMinutes` tính từ lúc chấp nhận tới hoàn tất. Bản ghi cũ thiếu giờ bắt đầu không tính thời gian. Đọc tối đa 5.000 kế hoạch mỗi lần.

### 8a.8 Vòng phản hồi cho Admin (🆕 08/10/2026)

**Mã lý do** (dùng cho `change-box`, `move-item`, `reject`): `PRODUCT_MORE_FRAGILE_THAN_EXPECTED`, `RECOMMENDED_BOX_NOT_IN_STOCK`, `ITEM_DIMENSION_WRONG`, `ITEM_WEIGHT_WRONG`, `BOX_TOO_TIGHT`, `BOX_TOO_LOOSE`, `BOX_SPEC_WRONG`, `TOO_MANY_PARCELS`, `ITEM_DAMAGED`, `OTHER` (bắt buộc `note`). Riêng `reject` còn nhận `SPECIAL_PACKING_NEEDED`, `PLAN_UNREALISTIC`.

`GET /packing/reports/feedback` — Store Owner, Admin. Query `from`, `to` (ISO, mặc định 30 ngày), `min_count` (số lần tối thiểu để sinh đề xuất, mặc định 3). Response `{ report: { plans, followedRate, adjustedPlans, rejectedPlans, byReason[], bySku[] {sku, reason, count}, byBox[] {boxCode, reason, count}, rejections {total, open, overdue, byReason[], resolvedBy {recompute, manual, backToPicking 🆕 09/10}}, suggestions[] {target {type: 'sku'|'box'|'settings', code}, reason, count, message, action {label, method, route}} } }`. `suggestions` chỉ là **đề xuất** (vd SKU bị báo sai kích thước ≥ 3 lần → đo lại hồ sơ SKU `PUT /product-master/:id/packaging-profile`); Admin tự quyết, hệ thống không tự sửa.

Báo cáo feedback có thêm `waste {events, costVnd, byBox[]}` — hao hụt thùng hỏng khi đang đóng. Sổ kho vật tư có loại movement `waste`. `adjustments[]` thêm `oldBoxOutcome`, `wasteCostVnd`.

Response kế hoạch thêm: `rejection {reasonCode, rejectedBy, rejectedByName (🆕 AOFP-322 — tên người từ chối, null với kế hoạch từ chối trước 19/11), ownerId, dueAt, overdue, resolution, resolvedAt}`, `source` (`solver`|`manual`), `parcels[].manualLayout` (true = kiện nhập tay, không có tọa độ để dựng 3D), `adjustments[].skus/boxCodes`.

### 8a.7 Bảng ánh xạ cho FE bản `main` (route cũ đã gỡ → route mới)

| FE `main` đang gọi | Thay bằng |
| ------------------ | --------- |
| `GET /order-groups/:id/packaging` | `GET /order-groups/:id/packing-plan` (1 kế hoạch cho cả nhóm, `parcels[]` thay cho từng recommendation) |
| `POST .../packaging/generate` | Không còn — kế hoạch **tự tính** khi nhóm `picked`. Muốn tính lại: `POST .../packing-plan/recompute` |
| `POST .../packaging/approve` | `POST .../packing-plan/approve` `{ expected_version, override_reason? }` |
| `POST .../packaging/adjust` | `POST .../packing-plan/parcels/:no/change-box` hoặc `.../move-item` |
| `POST .../packaging/reject` | `POST .../packing-plan/reject` `{ expected_version, reason: <mã>, note? }` — rồi `recompute`, `manual` hoặc `back-to-picking` |
| `POST .../fulfillment/pack` | Chấp nhận: `approve` → `packing`; đóng có quét: `scan` → `seal` từng kiện. Đóng nhanh: `POST .../packing-plan/pack` |
| Khóa version của nhóm (`expected_group_version`) | Khóa version của **kế hoạch** (`expected_version` = `plan.version`) |

## 8b. 🆕 Danh mục thùng (`/packaging/boxes`) — 21/09/2026

| Method | Route | Role | Mô tả |
| ------ | ----- | ---- | ----- |
| GET | `/packaging/boxes?active=true` | Packaging, Warehouse, Store Owner, Admin | Danh mục thùng (mặc định chỉ thùng đang dùng) |
| POST | `/packaging/boxes` | Admin | Thêm thùng |
| PATCH | `/packaging/boxes/:id` | Admin | Sửa thùng, 🆕 `reorder_level`, `storage_location` / ngừng dùng (`is_active: false`). Không sửa được tồn |
| POST | `/packaging/boxes/:id/stock-in` | Admin, Warehouse | 🆕 22/09: nhập thêm thùng `{ quantity, note? }`, ghi 1 dòng sổ |
| GET | `/packaging/boxes/:id/movements` | Admin, Warehouse, Packaging | 🆕 22/09: sổ xuất/nhập 20 dòng gần nhất |

Body (đơn vị **mm/g**, số nguyên): `code`, `name`, `inner{length_mm,width_mm,height_mm}` (lòng thùng), `outer{...}` (≥ lòng thùng), `tare_g`, `max_load_g`, `price_vnd?`. Response có `isSample` = thùng mẫu seed tạm (số giả lập). 🆕 22/09: response có tồn kho `quantityOnHand`, `reserved` (phương án chưa đóng giữ chỗ), `available` (còn trống — engine chỉ chọn thùng `available > 0`), `reorderLevel`, `storageLocation`, `stockStatus`. Tồn chỉ đổi qua `stock-in` hoặc lúc `pack` (mỗi kiện trừ 1 thùng); thiếu thùng → 409 `PKG_BOX_OUT_OF_STOCK`. Module `/materials/cartons` cũ đã gỡ (gộp vào đây). Nhập hàng loạt từ CSV (cm/g): `npx ts-node scripts/seed-packaging-boxes.ts ./boxes.csv`.

> 🔄 **Gộp 04/10/2026 — KHO VẬT TƯ CHUNG**: `/packaging/boxes` và `/packaging/materials` giờ là 2 màn xem/sửa trên CÙNG collection `packaging_materials` của `/packaging-materials` (mục 12) — thùng = `kind: box`, vật tư chèn = `kind: cushioning`. Tồn = mới + tái sử dụng; đóng gói ưu tiên hàng tái sử dụng (ghi tiết kiệm); sổ chung `packaging_movements`. Chuyển dữ liệu cũ: `scripts/migrate-unify-packaging-materials.ts`.

## 8d. 🆕 Danh mục túi zip (`/packaging/bags`) — 21/09/2026

Túi zip bọc **từng món** (áo, quần…) trước khi xếp vào thùng — khác thùng carton (bao bì ngoài). Engine **không** dùng kích thước túi; dùng cho hướng dẫn đóng gói, cấp vật tư, chi phí.

| Method | Route | Role | Mô tả |
| ------ | ----- | ---- | ----- |
| GET | `/packaging/bags?active=true` | Packaging, Warehouse, Store Owner, Admin | Danh mục túi (mặc định chỉ túi đang dùng) |
| POST | `/packaging/bags` | Admin | Thêm túi: `code`, `name`, `width_mm`, `length_mm` (trải phẳng), `price_vnd?`, `reorder_level?` (mặc định 20) |
| POST | `/packaging/bags/:id/stock-in` | Warehouse, Admin | 🆕 08/10/2026 — nhập thêm túi `{ quantity, note? }`: tăng tồn + ghi sổ vật tư (loại `purchase`) |
| PATCH | `/packaging/bags/:id` | Admin | Sửa túi / ngừng dùng (`is_active: false`) |

🆕 **08/10/2026 — túi theo size món:** response túi thêm `quantityOnHand`, `reorderLevel`. `PUT /product-master/:id/packaging-profile` **kiểm túi có vừa gói đã đo không** (gói sắp 3 cạnh a ≥ b ≥ t mm: cần `b + t + 10 ≤ rộng túi` và `a + t + 30 ≤ dài túi`, thử cả hai chiều xoay túi). Túi chọn quá nhỏ → **422 `PM_ZIP_BAG_TOO_SMALL`** (`details.suggestedZipBagCode` = túi nhỏ nhất còn vừa, hoặc `null` nếu không túi nào đủ lớn). Response PUT luôn có `suggestedZipBagCode` (gợi ý, không tự gán). **Túi bị trừ lúc niêm phong kiện:** mỗi món có túi = 1 túi, trừ cùng lúc với thùng (chỉ lần niêm phong đầu; mở lại bằng thùng `reusable` không trừ lần 2). Thiếu túi **không chặn** niêm phong — phần thiếu vào `parcels[].materialsShortfall`, báo Admin + Store Owner, tồn ≤ `reorderLevel` cũng báo. Sổ túi nằm chung `packaging_movements` (`GET /packaging-materials/movements?material_code=<mã túi>`).

Lỗi: `PKG_INVALID_BAG_ID` (400), `PKG_BAG_NOT_FOUND` (404), `PKG_BAG_CODE_IN_USE` (409). Phương án đóng gói (`GET .../packaging`) có thêm `itemProfiles[]` = `{ sku, productCategory, zipBagCode, zipBagFolded }` chụp từ hồ sơ SKU lúc tính.

## 8e. 🆕 Vật tư chèn (`/packaging/materials`) — 28/09/2026

Góc xốp, tấm ngăn carton, gối hơi, xốp hơi, tem cảnh báo dễ vỡ. **Số lượng trên mỗi phương án là ƯỚC LƯỢNG theo bộ luật** (loại hàng, số món, độ trống của thùng) — vật tư **không** chiếm thể tích trong hình học/validator, đừng trình bày như lượng đệm tính chính xác. Danh mục trống = engine vẫn đóng gói bình thường nhưng `materials` rỗng.

| Method | Route | Role | Mô tả |
| ------ | ----- | ---- | ----- |
| GET | `/packaging/materials?active=true` | Packaging, Warehouse, Store Owner, Admin | Danh mục vật tư + tồn (mặc định chỉ vật tư đang dùng) |
| POST | `/packaging/materials` | Admin | Thêm vật tư: `code`, `name`, `type` (`foam_corner` \| `corrugated_divider` \| `air_pillow` \| `bubble_wrap` \| `fragile_tape`), `unit`, `weight_g_per_unit`, `price_vnd_per_unit`, `reorder_level?`, `storage_location?`, 🆕 `reusable?` (mặc định `false` — dùng 1 lần; `true` = thu hồi được khi tháo kiện). Tồn ban đầu 0 |
| PATCH | `/packaging/materials/:id` | Admin | Sửa tên/đơn vị/khối lượng/giá/mức cảnh báo/vị trí, 🆕 `reusable`, hoặc ngừng dùng (`is_active: false`). Không sửa được `code`, `type`, tồn. 🆕 Response vật tư thêm `reusable`, `quantityNew`, `quantityReused` (`quantityOnHand` = tổng 2 loại; khi đóng gói ưu tiên trừ hàng tái sử dụng) |
| POST | `/packaging/materials/:id/stock-in` | Admin, Warehouse | Nhập thêm `{ quantity, note? }`, ghi 1 dòng sổ |
| GET | `/packaging/materials/:id/movements` | Admin, Warehouse, Packaging | Sổ xuất/nhập 20 dòng gần nhất (`reason`: `stock_in` \| `pack`) |
| GET | `/packaging/materials/rules` | Packaging, Warehouse, Store Owner, Admin | Bộ luật chọn vật tư hiện hành. `version: null` + `isDefault: true` = luật mặc định trong code |
| PUT | `/packaging/materials/rules` | Admin | Lưu bộ luật mới `{ rules[] }` (tạo version kế tiếp, bản cũ tắt — giữ lịch sử). Áp dụng từ lần tính kế hoạch sau |

Luật (`rules[]`): `material_type`, `applies_to` (`fragile` \| `shoes` \| `fragile_or_shoes` \| `any`), `min_units?`, `basis` (`per_unit` \| `per_extra_unit` \| `per_carton` \| `void_band`), `quantity?`, `void_bands?` (`[{ min_void_ratio, quantity }]`, chỉ dùng cho `void_band`).

Response vật tư: `id, code, name, type, unit, weightGPerUnit, priceVndPerUnit, quantityOnHand, reorderLevel, storageLocation, isSample, isActive, stockStatus` (`in_stock` \| `low_stock` \| `out_of_stock`). **Khác thùng:** không có `reserved/available` — vật tư không giữ chỗ mềm.

**Trừ tồn + thiếu vật tư:** vật tư được trừ lúc đóng gói (🔄 04/10: `POST .../packing-plan/pack`) (cùng transaction với thùng, mỗi lần 1 dòng sổ). Thiếu vật tư **không chặn** đóng gói (khác thùng: hết thùng → 409 `PKG_BOX_OUT_OF_STOCK`) — trừ phần có, phần thiếu ghi vào `materialsShortfall` của kiện và bắn Notification `low_material_stock` cho Admin + Store Owner (cũng bắn khi tồn rơi xuống ≤ `reorderLevel`). 🔄 08/11/2026: người nhận **Admin + Store Owner + Warehouse Staff**; 3 mức — **sắp chạm** (tồn ≤ ngưỡng + 20%, VD ngưỡng 10 → còn ≤ 12), **dưới ngưỡng** (≤ `reorderLevel`), **hết** (0, severity `critical`); chỉ báo khi mức xấu đi. Báo cả khi thùng hỏng lúc đóng (hao hụt) và khi `PATCH` sửa `reorder_level` làm tồn hiện có rơi vào mức cảnh báo. `relatedEntityType` = `packaging_box` / `packaging_material`, `relatedEntityId` = mã.

(🔄 09/10/2026: `GET /order-groups/:id/packaging` **đã gỡ** từ 04/10 — đoạn dưới là lịch sử; vật tư mỗi kiện nay đọc ở `GET .../packing-plan` → `parcels[].materials`, cùng cấu trúc.) Phương án đóng gói (`GET .../packaging`) — 🔄 ĐÃ ĐỔI 28/09: `materials[]` giờ là `{ type, quantity, code, name, unit, weightG, costVnd }` (bản ghi trước 28/09 chỉ có `type` + `quantity`, các field còn lại `null`/`0`); thêm `materialsWeightG`, `materialsCostVnd`, `materialsShortfall[]` (`{ code, missing }`). `estimatedPackageWeightG` **đã cộng** khối lượng vật tư (hàng + bì thùng + vật tư).

Lỗi: `PKG_INVALID_MATERIAL_ID` (400), `PKG_MATERIAL_NOT_FOUND` (404), `PKG_MATERIAL_CODE_IN_USE` (409), `PKG_MATERIAL_RULES_CONFLICT` (409 — 2 Admin lưu luật cùng lúc, tải lại rồi lưu lại).

> 🔄 **Gộp 04/10/2026 — KHO VẬT TƯ CHUNG**: `/packaging/boxes` và `/packaging/materials` giờ là 2 màn xem/sửa trên CÙNG collection `packaging_materials` của `/packaging-materials` (mục 12) — thùng = `kind: box`, vật tư chèn = `kind: cushioning`. Tồn = mới + tái sử dụng; đóng gói ưu tiên hàng tái sử dụng (ghi tiết kiệm); sổ chung `packaging_movements`. Chuyển dữ liệu cũ: `scripts/migrate-unify-packaging-materials.ts`.

## 9. Warehouse (`/warehouse`)

🔄 **ĐÃ ĐỔI (16/09/2026)** — thêm 3 route GET còn thiếu (trước đây chỉ tạo được, không xem lại được); sửa `GET .../zones` không trả dữ liệu dù đã tạo thành công (ép kiểu `ObjectId` tường minh).

| Method    | Route                                                                          | Role                   | Mô tả                                                                                                                                                                                                                 |
| --------- | ------------------------------------------------------------------------------ | ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| POST      | `/warehouse/warehouses`                                                        | Admin                  | Tạo kho mới (bước 1/4)                                                                                                                                                                                                |
| GET       | `/warehouse/warehouses`                                                        | Admin, Warehouse Staff | 🔄 Danh sách kho — **mở thêm Warehouse Staff (19/09/2026)**: trước đây chỉ Admin xem được, nhưng picking-list/pick-item/report-missing đều bắt buộc `warehouse_id`, Warehouse Staff không có cách nào biết ID kho nào |
| POST      | `/warehouse/warehouses/:warehouseId/zones`                                     | Admin                  | Tạo khu trong kho (bước 2/4)                                                                                                                                                                                          |
| GET       | `/warehouse/warehouses/:warehouseId/zones`                                     | Admin, Warehouse Staff | 🔄 Danh sách khu trong 1 kho — **sửa lỗi 16/09/2026**: trước đây có thể không trả ra dữ liệu dù tạo thành công. 🔄 **Mở thêm Warehouse Staff (01/10/2026)**                                                           |
| POST      | `/warehouse/zones/:zoneId/bin-locations/generate`                              | Admin                  | ⛔ Đã khoá 07/12/2026 (AOFP-427, mục 37) — luôn 410. Trước: tạo HÀNG LOẠT kệ theo dãy/rack/tầng                                                                                                                                                                        |
| 🆕 GET    | `/warehouse/zones/:zoneId/bin-locations`                                       | Admin                  | **MỚI (16/09/2026)** — Danh sách kệ đã tạo trong 1 khu (trước đây chỉ tạo được, không xem lại được) 🆕 **AOFP-359 (29/11/2026)**: mỗi ô có `assignedSkuCount`, `quantityOnHandTotal`, `occupancy` (`empty`/`in_use`/`full`); lọc `?occupancy=` |
| 🆕 GET    | `/warehouse/warehouses/:warehouseId/bin-locations`                             | Admin, Warehouse Staff | **MỚI (16/09/2026)** — Danh sách TOÀN BỘ kệ trong 1 kho (gộp mọi khu). 🔄 **Mở thêm Warehouse Staff (01/10/2026)** 🆕 **AOFP-359 (29/11/2026)**: mỗi ô có `assignedSkuCount`, `quantityOnHandTotal`, `occupancy` — `empty` = tổng tồn 0 (kể cả ô chưa gán SKU), `in_use` = có hàng chưa đầy, `full` = tổng ≥ `capacity`; lọc `?occupancy=empty` để lấy kệ trống; sai giá trị → `400 WH_INVALID_OCCUPANCY` |
| POST      | `/warehouse/warehouses/:warehouseId/sku-bin-assignments`                       | Admin                  | Gán 1 SKU vào 1 kệ, kèm số lượng ban đầu (bước 4/4)                                                                                                                                                                   |
| 🆕 GET    | `/warehouse/warehouses/:warehouseId/sku-bin-assignments`                       | Admin, Warehouse Staff | **MỚI (16/09/2026)** — Danh sách SKU đã gán vị trí trong 1 kho, kèm số lượng từng ô (trước đây chỉ GET được danh sách CHƯA gán, không GET được danh sách ĐÃ gán). 🔄 **Mở thêm Warehouse Staff (01/10/2026)**         |
| 🆕 GET    | `/warehouse/warehouses/:warehouseId/bins/by-code/:binCode` | Admin, Warehouse Staff | 🆕 09/11/2026 (app mobile) — tra 1 ô theo mã vừa quét: `{ bin, zoneCode, zoneName, assignments[] }` (mỗi dòng tồn có `binCode`). Bỏ khoảng trắng 2 đầu, thử cả bản viết hoa. Không có ô → 404 `WH_BIN_NOT_FOUND`; mã rỗng / id kho sai → 400. Ô đã ngừng dùng vẫn trả (`bin.isActive: false`) |
| POST      | `/warehouse/warehouses/:warehouseId/sku-bin-assignments/:assignmentId/restock` | Admin, Warehouse Staff | Nhập thêm hàng (cộng dồn, không ghi đè; ghi sổ cái `receive`). 🔄 **Mở thêm Warehouse Staff (01/10/2026)**. 🔄 **Sửa lỗi luôn trả 404 (07/10/2026)**. 🆕 08/11: body nhận thêm `client_event_id?` (≤ 100 ký tự) — gửi lại cùng mã trả kết quả cũ, không cộng lần 2; mã đã dùng cho thao tác khác → 409 `WH_CLIENT_EVENT_REUSED` |
| GET       | `/warehouse/sku-bin-assignments/unassigned`                                    | Admin                  | SKU đã có trong hệ thống nhưng CHƯA gán kệ                                                                                                                                                                            |
| GET       | `/warehouse/:warehouseId/picking-list/:groupId`                                | Warehouse, Admin       | Picking list CÓ vị trí kệ thật, đã sắp xếp theo lộ trình đi. 🔄 **07/10/2026**: hết báo "CHƯA GÁN VỊ TRÍ" sai khi kho đã gán đúng |
| 🆕 GET    | `/warehouse/warehouses/:warehouseId`                                           | Admin, Warehouse       | **K1 (26/09/2026)** — chi tiết 1 kho (kể cả đã tắt)                                                                                                                                                                   |
| 🆕 PATCH  | `/warehouse/warehouses/:warehouseId`                                           | Admin                  | K1 — sửa tên/địa chỉ, KHÔNG sửa mã                                                                                                                                                                                    |
| 🆕 DELETE | `/warehouse/warehouses/:warehouseId`                                           | Admin                  | K1 — vô hiệu hóa (xóa mềm) + dây chuyền khu/kệ; 409 nếu còn hàng                                                                                                                                                      |
| 🆕 DELETE | `/warehouse/warehouses/:warehouseId/permanent` | Admin | **10/10/2026** — XOÁ HẲN kho chưa từng dùng + khu/ô bên trong; 409 `WH_HAS_STOCK` / `WH_HAS_HISTORY` |
| 🆕 POST   | `/warehouse/warehouses/:warehouseId/reactivate`                                | Admin                  | K1 — bật lại CHỈ kho                                                                                                                                                                                                  |
| 🆕 PATCH  | `/warehouse/zones/:zoneId`                                                     | Admin                  | K1 — sửa tên/mô tả khu                                                                                                                                                                                                |
| 🆕 DELETE | `/warehouse/zones/:zoneId`                                                     | Admin                  | K1 — vô hiệu hóa khu + kệ; 409 nếu còn hàng                                                                                                                                                                           |
| 🆕 DELETE | `/warehouse/zones/:zoneId/permanent` | Admin | **10/10/2026** — XOÁ HẲN khu chưa từng dùng + ô trong khu |
| 🆕 POST   | `/warehouse/zones/:zoneId/reactivate`                                          | Admin                  | K1 — bật lại khu + kệ (kho phải đang bật)                                                                                                                                                                             |
| 🆕 DELETE | `/warehouse/bin-locations/:binId`                                              | Admin                  | K1 — vô hiệu hóa 1 kệ; 409 nếu còn hàng                                                                                                                                                                               |
| 🆕 DELETE | `/warehouse/bin-locations/:binId/permanent` | Admin | **10/10/2026** — XOÁ HẲN 1 ô chưa từng dùng |
| 🆕 DELETE | `/warehouse/zones/:zoneId/racks/permanent?aisle=&side=&bay=` | Admin | **10/10/2026** — XOÁ HẲN nguyên kệ / nguyên dãy chưa từng dùng trong 1 lần gọi; có 1 ô đã dùng → 409, không xoá ô nào |
| 🆕 POST   | `/warehouse/bin-locations/:binId/reactivate`                                   | Admin                  | K1 — bật lại 1 kệ (khu phải đang bật)                                                                                                                                                                                 |

> 🔄 **ĐÃ ĐỔI (26/09/2026, K1)**: các GET danh sách kho/khu/kệ nhận thêm `?include_inactive=true` (mặc định chỉ trả mục đang hoạt động); response khu/kệ có thêm `isActive`; tạo khu, sinh kệ, gán SKU, nhập hàng, Picking List bị chặn `409` khi kho/khu/kệ đã tắt; gán SKU giờ kiểm tra kệ tồn tại + thuộc đúng kho. Chi tiết: **`INTEGRATION_GUIDE_WAREHOUSE.md`**.

| 🆕 POST | `/warehouse/zones/:zoneId/racks` | Admin | **K2 (26/09/2026)** — tạo kệ chuẩn mới `KA-D1-P02-T03-1` + toàn bộ ô |
| 🆕 PATCH | `/warehouse/bin-locations/:binId` | Admin | K2 — sức chứa + danh mục/size/màu đăng ký của ô |
| 🆕 GET | `/warehouse/warehouses/:warehouseId/bin-suggestions` | Admin, Warehouse | K2 — gợi ý ô theo danh mục/size/màu. 🔄 09/10: `category_code` **bắt buộc** (thiếu → 400 `VALIDATION_ERROR`), `size`, `color_code` tùy chọn |
| 🆕 GET | `/warehouse/:warehouseId/picking-list?group_ids=G1,G2` | Warehouse, Admin | (29/09, 🆕 09/10 bổ sung vào bảng) Picking list **gộp nhiều nhóm**, mỗi dòng có `order_group_id`; join vị trí 1 lần. `group_ids` rỗng/sai định dạng → 400 `WH_INVALID_GROUP_IDS` |

> 🔄 **ĐÃ ĐỔI (01/10/2026)**: 4 route vận hành kho (danh sách khu, danh sách ô của kho, tồn theo ô, nhập thêm hàng) mở thêm cho Warehouse Staff. Nguyên tắc: route **cấu hình** kho chỉ Admin; route **vận hành** kho mở cho Admin và Warehouse Staff. Request/response không đổi. Chi tiết và màn hình gợi ý: `INTEGRATION_GUIDE_WAREHOUSE.md` PHẦN B5.

> 🔄 **ĐÃ ĐỔI (K2)**: `zone_code` mới bắt buộc `KA..KZ`; gán SKU/nhập hàng có thể trả `409 WH_BIN_OVER_CAPACITY` (gửi lại kèm `force: true`); Picking List sắp theo lộ trình hình rắn; `POST .../bin-locations/generate` deprecated. Route cũ `POST .../bin-locations/generate` bị chặn `409 WH_ZONE_V2_USE_RACKS` ở khu `KA..KZ`; đổi đăng ký ô đang có hàng bị chặn `409 WH_BIN_HAS_STOCK_DESIGNATION`.

## 9c. 🆕 Categories (`/categories`) — K2 (26/09/2026)

| Method | Route                          | Role                                     | Mô tả                             |
| ------ | ------------------------------ | ---------------------------------------- | --------------------------------- |
| GET    | `/categories`                  | Admin, Store Owner, Warehouse, Packaging | Cây danh mục 2 cấp                |
| GET    | `/categories/:code`            | (như trên)                               | Chi tiết                          |
| POST   | `/categories`                  | Admin                                    | Tạo (cấp 2 bắt buộc `size_scale`) |
| PATCH  | `/categories/:code`            | Admin                                    | Tên + thang size. 🆕 **AOFP-368 (30/11/2026)**: nhận thêm `allow_over_capacity` (boolean, cả POST). `false` = giày/dép/túi → xếp vượt sức chứa ô bị chặn cứng `409 WH_BIN_OVER_CAPACITY_HARD`. Response có `allowOverCapacity` |
| DELETE | `/categories/:code`            | Admin                                    | Vô hiệu hóa                       |
| POST   | `/categories/:code/reactivate` | Admin                                    | Kích hoạt lại                     |

## 9b. Product Master (`/product-master`) — 🔄 gộp 04/10/2026

| Method | Route | Role | Mô tả |
| ------ | ----- | ---- | ----- |
| GET | `/product-master` | Warehouse, Packaging, Store Owner, Admin | Danh sách hồ sơ SKU (mảng, tối đa 200): `?status=needs_measurement\|ready&shop_id=&search=` |
| GET | `/product-master/:id` | Warehouse, Packaging, Store Owner, Admin | Chi tiết 1 hồ sơ |
| PUT | `/product-master/:id/packaging-profile` | Warehouse, Admin | Kho xác nhận số đo thật sau gấp/bọc + quy cách xếp → `ready` (writer DUY NHẤT của `dimension`). 🆕 13/11: thêm `fabric_gsm` (tuỳ chọn); quần áo được bỏ trống `height_cm` → BE tính từ GSM (PACKAGING_STANDARD §5.2); hàng khác thiếu → 422 `PM_HEIGHT_REQUIRED`; response thêm `fabricGsm`, `warnings[]` (độ dày đo lệch > 50% so với GSM, không chặn) |
| POST | `/product-master/sync` | Admin | Đồng bộ ngay catalog từ sàn: `?shop_id=&platform=lazada\|aurelle&full=true`. Bỏ `shop_id` = mọi shop của mọi sàn hỗ trợ. Cron tự chạy mỗi giờ (tăng dần) + 3h sáng (toàn bộ) |

> 🔄 **Quyết định khi gộp**: số đo từ sàn chỉ ghi vào `marketplaceDimension` (tham khảo). Engine đóng gói chỉ dùng `dimension` do **kho xác nhận**; thiếu thì báo thiếu, không mặc định 20 cm/0,5 kg. Đã **bỏ** `PATCH /product-master/:id` và `DELETE /product-master/:id/manual-override` của main — sửa số đo đi qua `PUT .../packaging-profile`.

## 10. Notifications (`/notifications`)

| Method | Route                         | Role   | Mô tả                                                       |
| ------ | ----------------------------- | ------ | ----------------------------------------------------------- |
| GET    | `/notifications`              | Bất kỳ | Danh sách thông báo của chính user đang login. 🔄 09/10/2026: query `is_read`, `before` (ISO `created_at` dòng cuối trang trước), `limit` (1–100, mặc định 50) |
| GET    | `/notifications/unread-count` | Bất kỳ | Số chưa đọc — FE gọi định kỳ (polling) cho chuông thông báo. Không bị giới hạn request |
| PATCH  | `/notifications/:id/read`     | Bất kỳ | Đánh dấu 1 thông báo đã đọc (không phải của mình / không tồn tại → cùng 404 `NOTI_NOT_FOUND`) |
| 🆕 PATCH | `/notifications/read-all`   | Bất kỳ | **MỚI (09/10/2026)** — đánh dấu tất cả thông báo của người gọi đã đọc. Response `{ updated }` |
| 🆕 POST | `/notifications/devices` | Bất kỳ | **10/11/2026** — đăng ký máy nhận push FCM, xem mục 31 |
| 🆕 DELETE | `/notifications/devices/:token` | Bất kỳ | **10/11/2026** — gỡ máy khi đăng xuất, xem mục 31 |

🔄 ĐÃ ĐỔI (09/10/2026):
- `GET /notifications` và `PATCH /notifications/:id/read` trả dạng đã map (không còn `_id`, `__v`, `read_by`, `channels_sent`, `recipient_*`): `{ id, type, severity, title, message, related_entity_type, related_entity_id, is_read, created_at }` — `GET` trả **mảng**, mới nhất trước.
- `is_read` là trạng thái **của người gọi**. Thông báo gửi theo role (vd mọi Packaging Staff) giờ mỗi người đọc riêng — trước đây 1 người bấm đọc là cả role mất thông báo. Thông báo role cũ đã đánh dấu đọc trước 09/10 vẫn coi là đã đọc.
- Giá trị `type` trên dây là chuỗi snake_case, vd `connection_lost` (mất kết nối sàn), `missing_item`, `pending_approval`, `packing_issue`, `return_to_shelf`... `abnormal_package` có trong enum nhưng **hệ thống không phát** (kiện lệch cân dùng `packing_parcel_held`).
- 🔄 07/10/2026 (main): `related_entity_id` luôn là id hoặc `null`; loại `sync_failed` mang id shop đã kết nối (trước là mã shop Lazada, mã shop vẫn có trong `title`).

---

## Ma trận theo Role

> 🔄 Gộp 04/10/2026 — thay đổi quyền chính: **Packaging Staff** duyệt/chỉnh/đóng kế hoạch qua `/order-groups/:groupId/packing-plan/*` (không còn `/packaging/*` cũ); **Warehouse Staff** xác nhận hồ sơ SKU (`PUT /product-master/:id/packaging-profile`) và cũng đóng gói được; **Shipping Coordinator** thêm `/shipping/*`, `POST /shipments/batch`, `PATCH /shipments/:id/pickup`, `/documents/*`; **Store Owner** xem `/product-master`, `/shipping/quote`, đổi `/shipping/settings`. Chi tiết route ở từng mục trên.

### 👑 Admin

Toàn quyền — gọi được mọi route liệt kê ở trên.

### 🏪 Store Owner

```
GET   /users                          Xem danh sách nhân viên
GET   /marketplace/:platform/shops    Shop đã kết nối
GET   /orders, /orders/:id            Xem đơn hàng của shop mình
GET   /order-groups, /:id, /:id/linked   Tổng quan nhóm đơn (🆕 09/10: chi tiết kèm orders[])
PATCH /order-groups/:id/priority      Đánh dấu Hỏa Tốc — DUY NHẤT role này (ngoài Admin)
GET   /stock-availability, /order-groups/:id/stock-reservation   Tồn khả dụng, giữ chỗ
POST  /order-groups/:id/stock-reservation/recheck               Tính lại giữ chỗ
GET   /order-groups/:groupId/packing-plan, /packing-plans/summary   Xem kế hoạch đóng gói
POST  .../packing-plan/parcels/:no/unseal                       Hoàn tác niêm phong (kể cả nhóm đã packed)
GET   /packing/settings, PUT /packing/settings                  Cài đặt đóng gói
GET   /packing/reports/summary, /packing/reports/feedback       Báo cáo hiệu suất, vòng phản hồi
GET   /dashboard/summary                                        🆕 28/10 Số liệu Bảng điều khiển (cả Admin)
GET   /dashboard/money, /money/entries, /money/order-groups/:groupId, /dashboard/orders-by-day   🆕 25/12 Khung tiền, đơn theo ngày (mục 55)
GET   /packing/staff                                            🆕 09/10 Danh sách Packaging Staff
GET   /product-master, /:id, /categories*, /colors, /master-skus*, /master-skus/unmapped-seller-skus, /unpooled-stock
GET   /packaging/boxes|bags|materials, /packaging-materials*, /packaging-materials/savings
GET   /warehouse/.../sku-bin-assignments/:assignmentId/movements   Sổ cái tồn 1 ô
GET   /shipments*, /shipments/group/:groupId, /shipments/:id/events   Xem vận đơn, tracking
GET   /shipping/carriers, /shipping/quote/:groupId, /shipping/settings; PUT /shipping/settings
GET   /documents/packing-slip/:groupId, /documents/manifest/:tripCode
GET   /returns*; POST /returns/:id/approve|reject|cancel (🆕 09/10)|create-replacement
GET   /notifications*                 Nhận cảnh báo thiếu hàng, SLA breach, sync failed
+ route tự phục vụ (users/me, change-password, mfa, logout)
```

### 📦 Warehouse Staff

```
GET   /order-groups, /:id, /picking-list, /picking-list/:sku    Xem việc cần làm
POST  .../pick-item, /pick, /report-missing                     Thao tác lấy hàng (🔄 09/10: `/pack` đã gỡ — đóng gói qua .../packing-plan/start|scan|seal|pack; `/return` là legacy, dùng /shipments/:id/receive-return và /returns)
POST  .../packing-plan/start, /parcels/:no/scan|unscan|seal|unseal|unpack, /report-issue, /finish, /pack   Đóng gói (nếu được giao)
POST  /order-groups/:id/assign                                  Tự nhận việc HOẶC đổi cho đồng nghiệp khác
GET   /order-groups/staff/search                                Tìm đồng nghiệp để chuyển việc
GET   /warehouse/:warehouseId/picking-list/:groupId              Picking list có vị trí kệ
GET   /warehouse/warehouses, /:id, /:id/zones                    Chọn kho, xem khu (zones mở 01/10/2026)
GET   /warehouse/warehouses/:id/bin-locations, /sku-bin-assignments   Xem ô và tồn theo ô (mở 01/10/2026)
POST  .../sku-bin-assignments/:assignmentId/restock, /adjust, /transfer   Nhập hàng (mở 01/10/2026), kiểm kê, chuyển ô
GET   /notifications*
```

### 🎁 Packaging Staff

```
GET   /order-groups, /:id, /:groupId/packing-plan     Xem kế hoạch đóng gói (🔄 05/10: thay /packaging cũ)
POST  .../packing-plan/approve, /undo-approve, /recompute, /reject   Chấp nhận / quay lại chờ chấp nhận / tính lại / từ chối
POST  .../packing-plan/manual, /back-to-picking       Lối ra sau từ chối (🆕 09/10: back-to-picking; không tự duyệt kế hoạch thủ công mình lập)
GET   /packing/staff                                  🆕 09/10 Danh sách Packaging Staff (giao người đóng, người xử lý từ chối)
POST  .../packing-plan/parcels/:no/change-box|move-item   Chỉnh tay
POST  .../packing-plan/start, /parcels/:no/scan|unscan|seal|review|unpack, /report-issue, /finish, /pack
                                                      🆕 05/10 Phiên đóng gói (review: không tự duyệt kiện mình niêm phong)
POST  .../packing-plan/assign                         🆕 05/10 Giao người đóng
GET   /packing/settings                               🆕 05/10 Xem cài đặt đóng gói
POST  .../fulfillment/decide-partial                  Quyết định đơn thiếu hàng
GET   /order-groups/staff/search                       Xem tải việc của Warehouse Staff (tham khảo)
GET   /notifications*
```

### 🚚 Shipping Coordinator

```
GET   /order-groups, /:id, /:id/linked
GET   /order-groups/:groupId/packing-plan, /packing-plans/summary      Xem kiện đã đóng (🔄 09/10: thay /packaging cũ đã gỡ)
GET   /shipping/carriers, /shipping/quote/:groupId, /shipping/settings   Hãng, báo giá theo kiện
GET   /shipments*, /shipments/group/:groupId, /shipments/:id/events, /shipments/reason-codes
POST  /shipments, /shipments/batch                                     Bắt đầu giao (chọn hãng/dịch vụ), giao chung chuyến
POST  /shipments/:id/deliver|fail|retry; PATCH /shipments/:id/pickup   Cập nhật giao hàng, lịch lấy hàng
GET   /documents/shipping-label/:groupId, /documents/manifest/:tripCode   Nhãn kiện, bảng kê chuyến
GET   /returns, /returns/:id, /returns/reason-codes                    Xem phiếu trả hàng
GET   /notifications*
```

🔄 ĐÃ ĐỔI (09/10/2026): ghi chú cũ "chưa có API chọn carrier/lên lịch pickup/tracking" không còn đúng — các route `/shipping/*`, `/shipments/*`, `/documents/*` ở trên đã có. `POST /order-groups/:id/fulfillment/ship|deliver|return` vẫn gọi được nhưng là **legacy — FE không dùng**.

---

## Bảng mã lỗi

Xem chi tiết đầy đủ ở `INTEGRATION_GUIDE_FULFILLMENT.md` PHẦN D.3 (đã đổi cấu trúc từ "mục 1-10" sang "PHẦN A-D" từ bản v3) — không lặp lại ở đây tránh 2 nguồn dễ lệch nhau.

### Mã lỗi bổ sung khi gộp thi_dev (04/10/2026)

Xem chi tiết đầy đủ ở `INTEGRATION_GUIDE_FULFILLMENT.md` PHẦN D.3 (đã đổi cấu trúc từ "mục 1-10" sang "PHẦN A-D" từ bản v3) — không lặp lại ở đây tránh 2 nguồn dễ lệch nhau.

Bảng tra nhanh theo module (chi tiết "khi nào xảy ra" vẫn ở guide trên):

| Module | Codes |
|---|---|
| Auth 🔄 09/10 | `AUTH_INVALID_CREDENTIALS` (401), `AUTH_ACCOUNT_LOCKED` (403 — sai quá 5 lần, khóa 15 phút), `AUTH_ACCOUNT_INACTIVE` (401), `AUTH_PASSWORD_DEADLINE_LOCKED` (403 lúc login / 401 với token — quá 72h chưa đổi mật khẩu tạm), `AUTH_PASSWORD_CHANGE_REQUIRED` (403 — phải đổi mật khẩu trước, FE chuyển màn đổi mật khẩu), `AUTH_MFA_MISCONFIGURED` (401), `AUTH_MFA_TOKEN_INVALID` (401), `AUTH_MFA_BACKUP_CODE_INVALID` (401), `AUTH_MFA_SETUP_NOT_STARTED` (401), `AUTH_CURRENT_PASSWORD_INVALID` (401), `AUTH_RESET_TOKEN_INVALID` (401), `AUTH_GOOGLE_AUTH_FAILED` (401), `AUTH_GOOGLE_RESPONSE_INVALID` (401), `AUTH_REFRESH_TOKEN_INVALID` (401), `AUTH_REFRESH_TOKEN_EXPIRED` (401), `AUTH_REFRESH_TOKEN_REUSED` (401 — dùng lại token đã xoay, mọi phiên bị thu hồi), `AUTH_SESSION_REVOKED` (401 — 🆕 AOFP-334, access token cấp trước lần đổi/đặt lại mật khẩu hoặc đăng xuất), `AUTH_ROLE_INVALID` (401), `AUTH_FORBIDDEN_ROLE` (403 — vai trò không được gọi route), `AUTH_UNAUTHENTICATED` (401). Không có token / token hết hạn ở guard JWT vẫn là `UNAUTHORIZED` (401). Google OAuth callback báo lỗi qua redirect `?error=<GoogleOAuthErrorCode>` |
| Users 🔄 09/10 | `USER_EMAIL_IN_USE` (409), `USER_EMAIL_INACTIVE` (409, `details.existingUserId`), `USER_NOT_FOUND` (404) |
| Website AURELLE 🆕 09/10 | `SF_PRODUCT_NOT_FOUND` (404), `SF_VARIANT_INVALID` (400), `SF_VARIANT_NOT_FOUND` (404), `SF_VARIANT_UNAVAILABLE` (400), `SF_OUT_OF_STOCK` (400), `SF_QUANTITY_INVALID` (400), `SF_CART_ITEM_NOT_FOUND` (404), `SF_CART_EMPTY` (400), `SF_ORDER_NOT_FOUND` (404, kể cả id sai định dạng), `SF_EMAIL_IN_USE` (409), `SF_INVALID_CREDENTIALS` (401), `SF_ACCOUNT_INACTIVE` (401) |
| Categories | `CAT_PARENT_NOT_FOUND` (404), `CAT_NOTHING_TO_UPDATE` (400) (🆕 09/10 bổ sung vào bảng; các mã khác xem `INTEGRATION_GUIDE_WAREHOUSE.md`) |
| Master SKU / Màu / Nối SKU | `MSKU_NOT_FOUND` (404), `MSKU_INACTIVE` (409), `MSKU_NOTHING_TO_UPDATE` (400), `COLOR_CODE_IN_USE` (409), `MAP_NOT_FOUND` (404; 400 khi id sai định dạng) (🆕 09/10 bổ sung; các mã khác xem `INTEGRATION_GUIDE_SKU_STOCK_K4_K5.md`) |
| Vật liệu đóng gói (`/packaging-materials`) | `PKG_MATERIAL_INACTIVE` (409), `PKG_MATERIAL_NOTHING_TO_UPDATE` (400), `PKG_MATERIAL_INSUFFICIENT_STOCK` (409 — không đủ thùng khi niêm phong/đóng gói) (🆕 09/10 bổ sung) |
| Marketplace | `MKT_OAUTH_STATE_INVALID`, `MKT_ADAPTER_NOT_REGISTERED`, `MKT_SHOP_NOT_CONNECTED`, `MKT_TOKEN_EXCHANGE_FAILED`, `MKT_TOKEN_REFRESH_FAILED`, `MKT_TOKEN_DECRYPT_FAILED`, `MKT_WEBHOOK_SIGNATURE_INVALID`, `MKT_SHOP_LOOKUP_FAILED`, `MKT_SERVER_ERROR` |
| Orders | `ORD_SYNC_FAILED`, `ORD_UNSUPPORTED_PLATFORM`, `ORD_INVALID_ORDER_ID`, `ORD_ORDER_NOT_FOUND` |
| Order Groups | `ORD_GROUP_INVALID_ID`, `ORD_GROUP_NOT_FOUND`, `ORD_GROUP_STATE_CONFLICT`, `ORD_GROUP_INVALID_TRANSITION`, `ORD_GROUP_INSUFFICIENT_STOCK`, `ORD_GROUP_ITEM_NOT_IN_GROUP`, `ORD_GROUP_PACKAGING_PROFILE_NOT_READY`, `ORD_GROUP_ALL_ORDERS_CANCELED`, 🆕 21/09: `ORD_GROUP_PICK_NOT_ALLOWED`, 🆕 21/10: `ORD_GROUP_WRONG_WAREHOUSE`, `ORD_GROUP_PICK_EXCEEDS_ORDERED`, `ORD_GROUP_PICK_INCOMPLETE`, `ORD_GROUP_NO_PICK_EVENTS`, 🆕 19/11 (AOFP-327): `ORD_GROUP_STOCK_RESERVED_BY_OTHER` (409 pick-item: tồn còn trên kệ nhưng đang giữ cho nhóm khác; `details { onHand, reservedByOthers, allowed }`), 🆕 19/11 (AOFP-329): `ORD_GROUP_MISSING_REPORT_INVALID` (400 report-missing) |
| Staff assignment | `ORD_GROUP_NO_STAFF_AVAILABLE`, `ORD_GROUP_STAFF_NOT_FOUND`, `ORD_GROUP_STAFF_INACTIVE`, 🆕 05/10 `ORD_GROUP_STAFF_WRONG_ROLE` (422 — gán tay lấy hàng cho người không phải Warehouse Staff) |
| Shipping 🆕 30/09 | `SHIP_INVALID_CARRIER_ID`, `SHIP_CARRIER_NOT_FOUND`, `SHIP_CARRIER_CODE_IN_USE`, `SHIP_SERVICE_NOT_FOUND`, `SHIP_INVALID_RATE_TABLE`, `SHIP_NO_PARCELS`, `SHIP_SETTINGS_SERVICE_INVALID`, `SHIP_SERVICE_WEIGHT_MISMATCH` (12/12 — LIGHT/HEAVY lệch dải 20 kg) |
| Documents 🆕 30/09 | `DOC_NO_ORDERS`, `DOC_SHIPMENT_NOT_FOUND`, `DOC_TRIP_NOT_FOUND` |
| Shipments 🆕 29/09 | 🆕 05/10 `SHP_PARCELS_TO_UNPACK` (409 — còn kiện của đơn đã hủy chưa tháo), `SHP_PICKUP_IN_PAST`, `SHP_SHIPMENT_NOT_FOUND`, `SHP_EMPTY_GROUP_LIST`, `SHP_GROUP_NOT_PACKED`, `SHP_RECIPIENT_MISMATCH`, `SHP_GROUP_ALREADY_SHIPPED` |
| Packaging (danh mục) | `PKG_INVALID_BOX_ID`, `PKG_BOX_NOT_FOUND`, `PKG_BOX_CODE_IN_USE`, `PKG_BOX_INVALID_DIMENSIONS`, `PKG_BOX_OUT_OF_STOCK`, `PKG_INVALID_BAG_ID`, `PKG_BAG_NOT_FOUND`, `PKG_BAG_CODE_IN_USE`, `PKG_INVALID_MATERIAL_ID`, `PKG_MATERIAL_NOT_FOUND`, `PKG_MATERIAL_CODE_IN_USE`, `PKG_MATERIAL_RULES_CONFLICT` (🔄 04/10: các mã của phương án cũ — `PKG_*RECOMMENDATION*`, `PKG_HAS_NO_FIT`, `PKG_ADJUSTMENT_NOTE_REQUIRED`, `PKG_CARTON_NOT_FOUND`... — đã gỡ) |
| Kế hoạch đóng gói 🆕 04/10 | `PACKING_INVALID_ID` (400), `PACKING_PLAN_NOT_FOUND` (404), `PACKING_PLAN_COMPUTING` (409), `PACKING_WRONG_PLAN_STATUS` (409), `PACKING_VERSION_CONFLICT` (409), `PACKING_HAS_UNPLACED` (409), `PACKING_PARCEL_NOT_FOUND` (404), `PACKING_ITEM_NOT_IN_PARCEL` (404), `PACKING_MOVE_ACROSS_ORDERS` (400), `PACKING_BOX_DOES_NOT_FIT` (422), `PACKING_NOTE_REQUIRED` (400), `PACKING_PACK_WEIGHTS_MISMATCH` (400), `PACKING_GUIDE_NOT_AVAILABLE` (409); 🆕 05/10: `PACKING_PARCEL_WRONG_STATUS` (409), `PACKING_SCAN_NOT_IN_PLAN` (404), `PACKING_SCAN_WRONG_PARCEL` (409), `PACKING_SCAN_OVER` (409), `PACKING_SCAN_NOT_FOUND` (404), `PACKING_PARCEL_NOT_FULLY_SCANNED` (409), `PACKING_SCAN_REQUIRED` (409), `PACKING_WEIGHT_REQUIRED` (400), `PACKING_SELF_REVIEW_FORBIDDEN` (403), `PACKING_NOT_COMPLETE` (409), `PACKING_PARCEL_LIMIT_EXCEEDED` (422), `PACKING_ISSUE_HAS_SEALED_PARCELS` (409), `PACKING_REPLACEMENT_WAREHOUSE_REQUIRED` (400), `PACKING_PACKER_INVALID` (422), `PACKING_NO_PACKER_AVAILABLE` (409), `PACKING_SETTINGS_CONFLICT` (409), `PACKING_INVALID_DATE_RANGE` (400), `PACKING_RECOVER_MATERIAL_INVALID` (400); 🆕 09/10: `PACKING_BACK_TO_PICKING_INVALID` (400), `PACKING_SELF_APPROVE_FORBIDDEN` (403); 🆕 19/11: `PACKING_PLAN_STALE` (409) |
| Product Master | 🆕 21/09: `PM_INVALID_ID`, `PM_NOT_FOUND`; 🆕 09/10 bổ sung: `PM_UNSUPPORTED_PLATFORM` (501 — sàn chưa hỗ trợ đọc catalog) |
| Warehouse | `WH_WAREHOUSE_NOT_FOUND`, `WH_ZONE_NOT_FOUND`, `WH_INVALID_BIN_RANGE`, `WH_WAREHOUSE_CODE_IN_USE`, `WH_ZONE_CODE_IN_USE` (2 mã cuối 🆕 19/09/2026 — trùng mã kho/khu, trả 409 thay vì 500), `WH_INVALID_GROUP_IDS` (🆕 29/09/2026 — 400, `group_ids` rỗng/sai định dạng ở picking-list gộp) |
| Notifications | `NOTI_INVALID_ID`, `NOTI_NOT_FOUND` |
| Chung (không thuộc module) | `VALIDATION_ERROR` (400 — DTO/query sai), `UNAUTHORIZED` (401), `FORBIDDEN` (403), `NOT_FOUND` (404), `CONFLICT` (409), `RATE_LIMITED` (429), `INTERNAL_ERROR` (500) |

## 9d. 🆕 K3 — Sổ cái kho, kiểm kê, chuyển ô (27/09/2026)

| Method | Route                                                                            | Role                          | Mô tả                                                  |
| ------ | -------------------------------------------------------------------------------- | ----------------------------- | ------------------------------------------------------ |
| POST   | `/warehouse/warehouses/:warehouseId/sku-bin-assignments/:assignmentId/adjust`    | Admin, Warehouse              | Kiểm kê: số đếm thực tế + lý do, ghi sổ cái. 🆕 08/11: `client_event_id?` chống ghi trùng (như `restock`) |
| POST   | `/warehouse/warehouses/:warehouseId/sku-bin-assignments/:assignmentId/transfer`  | Admin, Warehouse              | Chuyển hàng sang ô khác (1 transaction, 2 dòng sổ cái). 🆕 08/11: `client_event_id?` chống ghi trùng (mã lưu trên dòng `transfer_out`) |
| DELETE | `/warehouse/warehouses/:warehouseId/sku-bin-assignments/:assignmentId`           | Admin                         | Bỏ gán SKU khỏi ô (tồn phải = 0)                       |
| 🆕 PATCH | `/warehouse/warehouses/:warehouseId/sku-bin-assignments/:assignmentId` | Admin | **10/10/2026** — sửa gán nhầm: dời SKU sang ô đúng (còn hàng thì chuyển toàn bộ, ghi sổ cái) |
| GET    | `/warehouse/warehouses/:warehouseId/sku-bin-assignments/:assignmentId/movements` | Admin, Warehouse, Store Owner | Sổ cái của SKU trên ô                                  |

> 🔄 K3: gán SKU vào ô khác nay là THÊM ô (không còn dời); Picking List có `bin_location_id` + `other_bins`; `pick-item` nhận thêm `bin_location_id`. **Phải chạy `scripts/migrate-sku-bin-assignment-multibin.ts` trên mỗi môi trường.**

## 10. 🆕 Giao hàng (`/shipments`) — G1 (27/09/2026)

| Method | Route                           | Role                                       | Mô tả                                            |
| ------ | ------------------------------- | ------------------------------------------ | ------------------------------------------------ |
| GET    | `/shipments/reason-codes`       | Admin, Coordinator, Store Owner, Warehouse | Lý do giao thất bại                              |
| GET    | `/shipments` · `/shipments/:id` | Admin, Coordinator, Store Owner, Warehouse | Danh sách / chi tiết vận đơn                     |
| GET    | `/shipments/:id/events`         | Admin, Coordinator, Store Owner, Warehouse | Tracking dạng dòng thời gian                     |
| POST   | `/shipments`                    | Coordinator, Admin                         | Bắt đầu giao (nhóm đơn packed). `carrier_code` + `service_code` (+ `pickup_at`) → ghi cước/ETA lên vận đơn và từng kiện. 🔄 01/12/2026: **bắt buộc chọn hãng** (thiếu → 400 `SHP_CARRIER_REQUIRED`), trừ đơn Tiki (shipper Tiki tới lấy); nhóm hỏa tốc bỏ trống = tự chọn AHAMOVE, chọn hãng khác → 409 `SHP_EXPRESS_CARRIER_REQUIRED`; nhóm thường chọn AHAMOVE → 409 `SHP_AHAMOVE_EXPRESS_ONLY`; bỏ `shipper_id` (mục 27) |
| POST   | `/shipments/:id/deliver`        | Coordinator, Admin                         | Giao thành công — chỉ vận đơn không do hãng API quản lý (hãng bảng cước, Tiki tới lấy). `photo_urls?` tùy chọn. 🔄 01/12/2026 bỏ shop tự giao: không còn bắt ảnh (`SHP_PROOF_PHOTO_REQUIRED`), quét nhãn (`scanned_code`, `scan_skipped_reason`, `SHP_LABEL_SCAN_*`) và kiểm đúng shipper (`SHP_NOT_ASSIGNED_SHIPPER`) |
| POST   | `/shipments/:id/fail`           | Coordinator, Admin                         | Giao thất bại (lần 2 / khách từ chối -> tự hoàn). 🔄 10/11: thêm `photo_urls?` (không bắt buộc). 🔄 01/12: bỏ kiểm đúng shipper |
| POST   | `/shipments/:id/retry`          | Coordinator, Admin                         | Giao lại. 🔄 29/10: như `deliver`                |
| POST   | `/shipments/:id/receive-return` | Warehouse, Admin                           | Kho nhận kiện hoàn (tự tạo phiếu hoàn)           |
| 🆕 POST | `/shipments/batch` | Coordinator, Admin | **Gộp từ thi_dev** — giao chung chuyến 1..N nhóm `packed` trong 1 transaction, chung `tripCode`; ≥2 nhóm phải cùng `recipient_key` 🔄 **hoặc cùng liên kết tay (13/10/2026)**. **Bắt buộc** `carrier_code` + `service_code`. Mỗi vận đơn đi đúng vòng đời G1 (`out_for_delivery`, có lịch sử + SLA) |
| 🆕 GET | `/shipments/group/:groupId` | Admin, Coordinator, Store Owner, Warehouse | Vận đơn của 1 nhóm (`null` nếu chưa có) |
| 🆕 PATCH | `/shipments/:id/pickup` | Coordinator, Admin | Đặt/đổi lịch hãng đến lấy hàng `{ pickup_at }` (chỉ lưu lịch) |

> 🔄 G1: `POST /order-groups/:id/fulfillment/ship|deliver|return` giữ nguyên URL/body/response nhưng nay đi qua vận đơn (deprecated — 🔄 09/10/2026: **FE không gọi**, xem mục 6). Chi tiết: **`INTEGRATION_GUIDE_SHIPPING.md`**.

> 🔄 ĐÃ ĐỔI (09/10/2026): `GET /shipments` validate query — `status` (enum trạng thái vận đơn), `order_group_id` (ObjectId), `overdue` (`true`/`false`), `trip_code`, `carrier_code`, `page` ≥ 1, `limit` 1–100 (mặc định 20). Sai → 400 `VALIDATION_ERROR` (trước đây id sai định dạng lọt thành 500). ⛔ 01/12/2026 đã bỏ `shipper_id` (gửi lên → 400). Trước đó 10/11/2026: `shipper_id` (`me` = người đang đăng nhập, hoặc id người dùng — chỉ là bộ lọc, quyền xem không đổi) và `before` (ISO = `updatedAt` của vận đơn cuối trang trước; có `before` thì bỏ qua `page`, `total` vẫn là tổng theo bộ lọc). App shipper: `GET /shipments?shipper_id=me&status=out_for_delivery`.

> 🆕 19/11/2026 (AOFP-336): `GET /shipments` và `GET /shipments/:id` trả thêm `recipientName`, `recipientPhone`, `recipientAddress` (người nhận của nhóm đơn; `null` khi không đọc được đơn) và `recipientCodVnd` (tổng tiền thu hộ các đơn COD của nhóm, 0 = đã trả trước). `POST /returns/:id/reject`: `note` phải ≥ 3 ký tự (thiếu → 400 `RMA_NOTE_REQUIRED`).

> 🆕 Gộp 04/10/2026: response vận đơn có thêm `tripCode`, `trackingCode` (= `shipmentCode`), `carrierCode/Name`, `serviceCode/Name`, `parcelCount`, `chargeableWeightG`, `estimatedCostVnd`, `isSampleRate`, `etaFrom/To`, `pickupAt` (null khi giao đội xe nhà). `GET /shipments` lọc thêm `trip_code`, `carrier_code`. Lỗi mới: `SHP_EMPTY_GROUP_LIST`, `SHP_RECIPIENT_MISMATCH`, `SHP_PICKUP_IN_PAST`, `SHP_CARRIER_REQUIRED`. Đã bỏ collection/route giao chung chuyến riêng của thi_dev — dùng chung `shipments` của G1.

## 10b. 🆕 Vận chuyển — hãng, bảng cước, báo giá (`/shipping`) — 30/09/2026

Báo giá đọc các **kiện thật** của nhóm (phương án đóng gói đã duyệt/đã đóng): cân thực = cân đo lúc `pack` nếu có, chưa pack thì cân ước tính; cân quy đổi = thể tích ngoài của thùng ÷ hệ số của hãng; **cước mỗi kiện = bậc cước theo max(cân thực, cân quy đổi)**, vượt bậc cuối cộng theo mỗi 500 g. Hãng/bảng cước hiện là **số mẫu** (`is_sample`) — Admin thay bằng số thật.

| Method | Route | Role | Mô tả |
| ------ | ----- | ---- | ----- |
| GET | `/shipping/carriers?active=false` | Shipping, Store Owner, Warehouse, Admin | Danh mục hãng + dịch vụ + bảng cước (mặc định chỉ hãng đang dùng) |
| POST | `/shipping/carriers` | Admin | Tạo hãng (`code`, `name`, `volumetric_divisor`, `services[]` gồm `bands[]`, `eta_min_days/eta_max_days`, `extra_price_vnd_per_500g`) |
| PATCH | `/shipping/carriers/:id` | Admin | Sửa hãng (không đổi `code`; `is_active:false` = ngừng dùng) |
| GET | `/shipping/quote/:groupId` | Shipping, Store Owner, Admin | Báo giá MỌI dịch vụ cho nhóm: `{ groupId, parcelCount, strategy, quotes[], recommended }` |
| 🆕 GET | `/shipping/recipients/:groupId` | Shipping, Store Owner, Admin | 28/10/2026 — địa chỉ BE **sẽ gửi hãng** cho từng đơn còn giao được của nhóm: `{ recipients: [{ orderId, platformOrderId, platform, name, phone, street, wardName, provinceName, address, isDemo, demoSeq, assumptions[], errorCode, errorMessage }] }`. FE điền sẵn 4 ô địa chỉ ở màn Giao hàng. Đơn bị che + `CARRIER_DEMO_RECIPIENT_ENABLED=true` → địa chỉ mô phỏng (`isDemo: true`, chỉ đọc — không ghi DB, gọi lại ra cùng địa chỉ, đơn cùng nhóm dùng chung). Đơn chưa dựng được địa chỉ → `errorCode` (VD `CARRIER_ADDRESS_INCOMPLETE`) thay vì lỗi cả nhóm |
| GET | `/shipping/settings` | Shipping, Store Owner, Admin | Chiến lược chọn hãng: `cheapest` / `fastest` / `fixed` (+ hãng/dịch vụ mặc định) |
| PUT | `/shipping/settings` | Store Owner, Admin | Đổi chiến lược. 🆕 21/10: thêm `sender_name?`, `sender_phone?`, `sender_address?` (không gửi = giữ, `""`/`null` = xoá) — người gửi in trên nhãn; GET trả `sender` |

Lỗi: `SHIP_INVALID_CARRIER_ID`, `SHIP_CARRIER_NOT_FOUND`, `SHIP_CARRIER_CODE_IN_USE`, `SHIP_SERVICE_NOT_FOUND`, `SHIP_INVALID_RATE_TABLE`, `SHIP_NO_PARCELS` (nhóm chưa có kiện hợp lệ để báo giá), `SHIP_SETTINGS_SERVICE_INVALID`. Seed hãng mẫu: `npx ts-node -r tsconfig-paths/register scripts/seed-shipping-carriers.ts`.

> ✅ **GHN (C4–C6, 14/10/2026 — ĐÃ CODE):** hãng `GHN` (`kind: "live"`, seed `scripts/seed-ghn-carrier.ts`) nằm chung danh mục `/shipping/carriers`. Báo giá `GET /shipping/quote/:groupId` (thêm query địa chỉ `province_name`, `ward_name`, `street`, `phone`); 🆕 `GET /shipping/packaging-options/:groupId?carrier_code=&service_code=` (C6 — so tổng chi phí theo thùng); tạo vận đơn `POST /shipments` · `/shipments/batch` với `carrier_code: "GHN"` (+ `to_location`) → `awaiting_pickup`, mỗi kiện 1 mã GHN; 🆕 `POST /shipments/:id/carrier/book|cancel|sync|simulate`, `PATCH /shipments/:id/to-location`, `GET /shipments/:id/carrier/label`, `GET /shipments/carrier/statuses`; 🆕 `POST /carriers/ghn/webhook` (public + `X-OptiPack-Secret`). Trạng thái vận đơn mới: `awaiting_pickup`, `in_transit`, `cancelled`. Chi tiết: `GHN_INTEGRATION_GUIDE.md` mục 11.

## 10c. 🆕 Chứng từ in PDF (`/documents`) — 30/09/2026

Trả `application/pdf` (font DejaVu nhúng nên đủ tiếng Việt). FE cần gửi Bearer nên tải bằng `fetch` → blob → mở tab mới (xem `fe/src/api/shipping.api.ts::openDocument`), không mở thẳng bằng thẻ `<a>`.

| Method | Route | Role | Nội dung |
| ------ | ----- | ---- | -------- |
| GET | `/documents/packing-slip/:groupId` | Warehouse, Packaging, Store Owner, Admin | Phiếu đóng gói — mỗi đơn 1 trang A5: tên sàn + mã đơn (kèm mã vạch mã đơn), người nhận, hàng (ô tích), các kiện/thùng, barcode nhóm. 🆕 AOFP-474: `?parcel=N` chỉ in các đơn có hàng trong kiện N (404 `DOC_PARCEL_NOT_FOUND`) |
| GET | `/documents/shipping-label/:groupId` | Packaging, Admin (🔄 05/12/2026 — chỉ bên đóng gói in) | Nhãn 100×150 mm — **mỗi kiện 1 nhãn** (k/n), barcode Code128 + QR mã vận đơn, hãng, ETA. Cần đã có vận đơn |
| GET | `/documents/shipping-labels?group_ids=a,b` | Packaging, Shipping, Admin | 🆕 26/12/2026 — nhãn của nhiều nhóm trong một file PDF, đúng thứ tự gửi lên. Tối đa 100 nhóm, 500 nhãn. Một nhóm chưa có vận đơn → 404 `DOC_SHIPMENT_NOT_FOUND`. Dùng sau khi tạo vận đơn hàng loạt ở trang Giao hàng |
| GET | `/documents/shipping-label/:groupId/codes` | Packaging, Admin | Mã in trên nhãn: `{ trackingCode, parcels: [{ parcelNo, trackingCode }] }`; `null` khi nhóm chưa có vận đơn |
| GET | `/documents/manifest/:tripCode` | Shipping, Store Owner, Admin | Bảng kê chuyến A4 — mọi vận đơn cùng mã chuyến, tổng kiện/cân/cước, chỗ ký giao nhận |
| GET | 🆕 `/documents/bin-labels/:warehouseId` | Warehouse, Store Owner, Admin | Tem ô kệ 70×40 mm — mã ô + Code128 `bin_code`. Query `zone_id?`, `bin_ids?` (id cách dấu phẩy), `copies?` 1–10. Tối đa 500 tem/lần |
| GET | 🆕 `/documents/sku-labels` | Warehouse, Packaging, Store Owner, Admin | Tem SKU 50×30 mm — tên + Code128 mã SKU. Query `codes` (cách dấu phẩy), `copies?` 1–50 |
| GET | 🆕 `/documents/picking-list/:warehouseId/:groupId` | Warehouse, Store Owner, Admin | Danh sách lấy hàng A4 theo lộ trình ô kệ, lô xuất trước (FIFO), ô tích |
| GET | 🆕 `/documents/stock-receipt/:warehouseId/:receiptId` | Warehouse, Store Owner, Admin | Phiếu nhập kho A4 — lô, ngày nhập, nhà cung cấp, dòng SKU × ô × số lượng, 3 chỗ ký |

Lỗi: `DOC_NO_ORDERS` (409, nhóm không còn đơn hợp lệ), `DOC_SHIPMENT_NOT_FOUND` (404, chưa có vận đơn), `DOC_TRIP_NOT_FOUND` (404). 🆕 21/10: `DOC_INVALID_ID` (400), `DOC_WAREHOUSE_NOT_FOUND` (404), `DOC_NO_BINS` (404), `DOC_NO_CODES` (400), `DOC_TOO_MANY_LABELS` (400).

## 11. 🆕 Trả hàng (`/returns`) — G3 (27/09/2026)

| Method | Route                                                 | Role                                       | Mô tả                                                        |
| ------ | ----------------------------------------------------- | ------------------------------------------ | ------------------------------------------------------------ |
| GET    | `/returns/reason-codes` · `/returns` · `/returns/:id` | Admin, Store Owner, Warehouse, Coordinator |                                                              |
| ~~POST~~ | `/returns` — **ĐÃ TẮT 22/10/2026** → `410 RMA_SIMULATION_DISABLED` (xem mục 20.5) | Admin (đóng vai khách)                     | Phiếu requested; return_refund trả đủ nhóm → nhóm returning. Hạn 15 ngày từ ngày giao gốc. 🔄 21/10: nhóm đơn **AURELLE** → 409 `RMA_MARKETPLACE_MANAGED` (khách tự gửi yêu cầu trên website, phiếu tự về với `source = marketplace`); Lazada vẫn giả lập như cũ. Response phiếu thêm `externalRef`, `sourceOrderId`; 08/12 thêm `platform` (mã sàn của đơn bị trả) |
| POST   | `/returns/:id/approve`                                | Store Owner, Admin                         | Người tạo không tự duyệt; return_refund trả đủ nhóm → nhóm returned, phiếu awaiting_receipt |
| POST   | `/returns/:id/reject`                                 | Store Owner, Admin                         | Bắt buộc lý do; return_refund trả đủ nhóm khôi phục delivered |
| 🆕 POST | `/returns/:id/cancel`                                | Store Owner, Admin                         | **MỚI (09/10/2026)** — hủy phiếu đã duyệt mà hàng không bao giờ về (khách không gửi). Body `{ expected_version, note }` (`note` bắt buộc → thiếu 400 `RMA_NOTE_REQUIRED`). `awaiting_receipt → canceled` (trạng thái cuối mới); phiếu khác trạng thái → 409 `RMA_INVALID_STATUS`. Trước đây phiếu này không có lối ra và chặn mọi phiếu mới của nhóm đơn |
| POST   | `/returns/:id/receive`                                | Warehouse, Admin                           | Phiếu received; nhóm trả đủ giữ returned, chưa nhập tồn/chưa canceled |
| POST   | `/returns/:id/inspect`                                | Warehouse, Admin                           | Kiểm đủ: restock/discard (🔄 19/12: đã bỏ `quarantine`, gửi lại → 400); phiếu closed, return_refund trả đủ nhóm → canceled cùng transaction xử lý tồn. 🔄 10/11: thêm `photo_urls?` (không bắt buộc), response `inspectionPhotoUrls` |

> 🔄 ĐÃ ĐỔI (09/10/2026):
> - `POST /returns`: số lượng mỗi SKU tối đa = **số đã mua − số đã khai ở các phiếu trước** (trừ phiếu `rejected`/`canceled`) — trước đây so với toàn bộ số đã mua nên 1 món trả được nhiều lần. Vượt → 400 `RMA_INVALID_ITEMS`.
> - `GET /returns` validate query: `status` (enum `requested|rejected|awaiting_receipt|received|closed|canceled`), `order_group_id` (ObjectId), `page` ≥ 1, `limit` 1–100 — sai → 400 `VALIDATION_ERROR`.
> - Trạng thái phiếu thêm `canceled` (cuối).

**18/10/2026:** `cancel` phiếu `return_refund` trả đủ nhóm còn khôi phục nhóm về `delivered`; `canceled` của phiếu nghĩa là khách không gửi hàng, khác `canceled` của nhóm sau kiểm hàng thành công. Các API phiếu giữ nguyên body/response. `GET /order-groups?fulfillment_status=returning` đã lọc được trạng thái mới; sau thao tác phiếu, tải lại nhóm bằng `orderGroupId`. Snapshot ngày giao là dữ liệu nội bộ, không thêm field response. Đổi hàng, chỉ hoàn tiền, giao thất bại giữ luồng cũ.

> Gộp 04/10/2026: route nhận hàng hoàn riêng của thi_dev (`POST /order-groups/:id/fulfillment/return-receive`, collection `return_receipts`) **đã bỏ** — dùng luồng `/returns` ở trên (có kiểm chất lượng và ghi sổ kho).

## 12. 🆕 Vật liệu đóng gói (`/packaging-materials`) — G4 (27/09/2026)

| Method         | Route                                            | Role                                     | Mô tả                                                         |
| -------------- | ------------------------------------------------ | ---------------------------------------- | ------------------------------------------------------------- |
| GET            | `/packaging-materials` · `/:code` · `/movements` | Admin, Store Owner, Warehouse, Packaging | Danh mục + tồn mới/tái sử dụng, sổ cái. 🔄 08/11/2026: mỗi dòng thêm `reorderLevel` và `stockStatus` (`in_stock` / `low_stock` / `out_of_stock`, tính trên tồn mới + tái sử dụng) |
| GET            | `/packaging-materials/savings`                   | Admin, Store Owner                       | Tổng tiết kiệm, tỷ lệ dùng lại                                |
| POST           | `/packaging-materials`                           | Admin                                    | Khai vật liệu (thùng: 3 kích thước; đệm: match_material_type) |
| PATCH · DELETE | `/packaging-materials/:code`                     | Admin                                    | Sửa tên/đơn giá · vô hiệu hóa (chặn nếu còn tồn). 🔄 08/11/2026: body nhận thêm `reorder_level` (số nguyên ≥ 0); sửa ngưỡng làm tồn hiện có rơi vào mức cảnh báo thì báo Admin, Store Owner, Warehouse Staff |
| POST           | `/packaging-materials/:code/reactivate`          | Admin                                    |                                                               |
| POST           | `/packaging-materials/:code/purchase`            | Admin, Warehouse                         | Nhập vật liệu mới                                             |

> 🔄 Gộp 04/10/2026: đây là **kho vật tư chung** — engine đóng gói đọc thùng (`kind: box` có `inner`/`outer` mm, `tare_g`, `max_load_g`) và vật tư chèn (`kind: cushioning` có `material_type`, `weight_g_per_unit`) từ đây; xác nhận đóng gói (`packing-plan/pack`) trừ tồn theo từng kiện, ưu tiên hàng tái sử dụng. Thùng hết → 409 `PKG_BOX_OUT_OF_STOCK`; vật tư chèn thiếu → không chặn, chỉ báo. `POST /returns/:id/inspect` nhận thêm `packaging[]`. Chi tiết: **`INTEGRATION_GUIDE_PACKAGING_MATERIALS.md`**.

## 13. 🆕 Màu & SKU nội bộ (`/colors`, `/master-skus`) — K4a (27/09/2026)

| Method                | Route                                                                  | Role                                     | Mô tả                                      |
| --------------------- | ---------------------------------------------------------------------- | ---------------------------------------- | ------------------------------------------ |
| GET                   | `/colors`                                                              | Admin, Store Owner, Warehouse, Packaging | Danh mục màu chuẩn                         |
| POST · PATCH · DELETE | `/colors` · `/colors/:code`                                            | Admin                                    |                                            |
| POST                  | `/colors/:code/reactivate`                                             | Admin                                    |                                            |
| GET                   | `/master-skus` · `/master-skus/:code` · `/:code/mappings`              | Admin, Store Owner, Warehouse, Packaging |                                            |
| 🆕 DELETE | `/master-skus/:code/permanent` | Admin | **10/10/2026** — XOÁ HẲN SKU nội bộ chưa từng dùng (409 `MSKU_HAS_MAPPINGS` / `MSKU_HAS_STOCK` / `MSKU_HAS_HISTORY`) |
| GET                   | `/master-skus/unmapped-seller-skus`                                    | Admin, Store Owner                       | SKU sàn chưa nối                           |
| POST                  | `/master-skus`                                                         | Admin                                    | Tạo — hệ thống tự ghép mã                  |
| PATCH · DELETE        | `/master-skus/:code`                                                   | Admin                                    | Sửa thuộc tính mô tả · vô hiệu hóa         |
| POST                  | `/master-skus/:code/reactivate` · `/:code/replace` · `/:code/mappings` | Admin                                    | Kích hoạt lại · Thay thế SKU · Nối SKU sàn |
| 🆕 GET | `/master-skus/:code/replace-check?category_code=&model_no=` | Admin | **20/12/2026** — kiểm trước Thay thế SKU, cùng luật với `POST /:code/replace`; xem mục 46 |
| DELETE                | `/master-skus/mappings/:id`                                            | Admin                                    | Bỏ nối                                     |

> 🔄 K4a: `pick-item` + Picking List lọc thêm platform/shop_id; pick-item chạy trong 1 transaction. Request/response không đổi.

## 14. 🆕 K4b + K5 — Tồn chung theo SKU nội bộ & chống bán lố (27/09/2026)

| Method | Route                                             | Role                          | Mô tả                                                            |
| ------ | ------------------------------------------------- | ----------------------------- | ---------------------------------------------------------------- |
| GET    | `/master-skus/unpooled-stock`                     | Admin, Store Owner            | Dòng tồn > 0 chưa tính theo SKU nội bộ (chưa nối / chưa đồng bộ) |
| POST   | `/master-skus/sync-stock`                         | Admin                         | Gắn nhãn/gộp tồn cho mọi liên kết (idempotent)                   |
| GET    | `/stock-availability?platform&shop_id&seller_sku` | Admin, Store Owner, Warehouse | Tồn thực / đã giữ / khả dụng. 🔄 09/10: 3 tham số **bắt buộc**, `platform` phải đúng enum — thiếu/sai → 400 `VALIDATION_ERROR` (trước đây vẫn chạy và trả số 0) |
| GET    | `/order-groups/:id/stock-reservation`             | Admin, Store Owner, Warehouse | Giữ chỗ theo SKU                                                 |
| POST   | `/order-groups/:id/stock-reservation/recheck`     | Admin, Store Owner            | Tính lại giữ chỗ                                                 |
| POST   | `/order-groups/:id/stock-reservation/release`     | Admin                         | Nhả giữ chỗ                                                      |

> 🔄 K4b: nối SKU sàn tự gắn nhãn/gộp tồn; bỏ liên kết cuối cùng chặn khi tồn gộp > 0 (`MAP_HAS_POOLED_STOCK`; 🔄 20/12/2026: còn liên kết khác thì bỏ được, chỉ chặn khi SKU sàn còn đơn đang giữ hàng — `MAP_HAS_PENDING_ORDERS`); dòng tồn + sổ cái có `masterSku`; Picking List có `master_sku`; pick-item tự trừ vào tồn chung (request/response không đổi). 🔄 K5: nhóm đơn có `stockShortage`, `stockShortageItems`. Chi tiết + demo: **`INTEGRATION_GUIDE_SKU_STOCK_K4_K5.md`**.

## 15. 🆕 Tiện ích vận hành (27/09/2026)

| Method | Route                                        | Role                                       | Mô tả                                    |
| ------ | -------------------------------------------- | ------------------------------------------ | ---------------------------------------- |
| POST   | `/shipments/overdue-scan`                    | Admin                                      | Quét vận đơn quá hạn ngay                |
| GET    | `/shipments?overdue=true`                    | Admin, Coordinator, Store Owner, Warehouse | Lọc vận đơn quá hạn                      |
| POST   | `/returns/:id/create-replacement`            | Store Owner, Admin (🔄 09/10: sửa — trước ghi chỉ Admin) | Tạo lại đơn thay thế khi tạo tự động lỗi |
| POST   | `/packaging-materials/:code/internal-use`    | Admin, Warehouse                           | Xuất vật liệu hạng B dùng nội bộ         |

> 🔄 Trường tùy chọn mới: `fail` nhận `reschedule_at`; `retry` nhận `override_reason`; ~~`pack` nhận `materials_used`~~ (🔄 09/10: route `fulfillment/pack` đã gỡ khi gộp 04/10 — vật tư trừ theo kiện lúc niêm phong `packing-plan/parcels/:no/seal` hoặc `packing-plan/pack`, không khai tay); `POST /returns` nhận `type: exchange` + `exchange_items`. Response bổ sung: vận đơn `nextAttemptNotBefore`, `dueAt`, `isOverdue`; phiếu trả `exchangeItems`, `replacementStatus`, `replacementGroupId`, `replacementError`; nhóm đơn `origin`, `sourceReturnId`; vật liệu `qtyInternal`. Chi tiết: **`INTEGRATION_GUIDE_OPERATIONS_UTILITIES.md`**.

## 16. 🆕 Website AURELLE — storefront + tài khoản khách (bổ sung vào danh sách 09/10/2026)

Không dùng JWT nhân viên. "Khách" = token khách hàng (`type: customer`) lấy từ cookie httpOnly `storefront_access_token` (do `register`/`login` đặt) hoặc header `Authorization: Bearer <token>`. Response sản phẩm/danh mục dạng camelCase. Đơn đặt ở website về OptiPack **qua Open API AURELLE bằng app key** (mục 3, 3b), không ghi thẳng vào `orders`.

| Method | Route | Auth | Mô tả |
| ------ | ----- | ---- | ----- |
| GET | `/storefront/settings` | Public | `{ store_name }` |
| GET | `/storefront/categories` | Public | 🔄 09/10: đã map camelCase `[{ id, name, slug, parentId, description, imageUrl, sortOrder }]` (trước đây trả document thô `_id`, `__v`, snake_case) |
| GET | `/storefront/products` | Public | Danh sách sản phẩm đang bán kèm biến thể + tồn |
| GET | `/storefront/products/:slug` | Public | Chi tiết sản phẩm; không có → 404 `SF_PRODUCT_NOT_FOUND` |
| GET | `/storefront/cart` | Khách | Giỏ hàng |
| POST | `/storefront/cart/items` | Khách | Thêm biến thể vào giỏ |
| PATCH | `/storefront/cart/items/:variantId` | Khách | Đổi số lượng |
| DELETE | `/storefront/cart/items/:variantId` | Khách | Bỏ 1 dòng |
| DELETE | `/storefront/cart` | Khách | Xóa giỏ |
| POST | `/storefront/cart/sync` | Khách | Gộp giỏ của khách vãng lai sau khi đăng nhập |
| POST | `/storefront/orders/checkout` | Khách | Đặt đơn (giữ tồn, cấp `public_order_id`, báo webhook cho OptiPack) |
| GET | `/storefront/orders` | Khách | 50 đơn gần nhất của khách |
| GET | `/storefront/orders/:id` | Khách | Chi tiết đơn; không phải của mình / id sai định dạng → 404 `SF_ORDER_NOT_FOUND`. 🔄 20/10: thêm `trackingCode`, `tripCode`, `events[]` (hành trình đơn). 🔄 21/10: thêm `carrier` (tên hãng, VD "Giao Hàng Nhanh"; `null` khi tự giao/chưa biết); `trackingCode` là mã GHN của đúng kiện chứa đơn |
| POST | `/storefront/orders/:id/cancel` | Khách | 🆕 20/10 — hủy đơn khi `pending` + 🔄 23/12 kho chưa lấy hàng (mục 52); trả lại tồn đã giữ, báo OptiPack qua webhook. Đã xử lý → 409 `SF_ORDER_NOT_CANCELLABLE` |
| POST | `/storefront/orders/:id/returns` | Khách | 🆕 20/10 — gửi yêu cầu trả hàng (`return_refund`/`refund_only`); chỉ khi đã giao, ≤ 15 ngày, không vượt số lượng; mã `SF_RETURN_*`. 🆕 21/10: thêm `type: "exchange"` + `exchange_items: [{ sku, quantity }]` (cùng sản phẩm, tổng = số trả, còn hàng) → sai 400 `SF_EXCHANGE_INVALID` / `SF_OUT_OF_STOCK`; response thêm `exchangeItems` |
| ~~GET~~ | ~~`/storefront/orders/:id/exchange-options`~~ | Khách | 🔄 19/12/2026: **đã gỡ** cùng việc bỏ đổi hàng trên website |
| 🆕 POST | `/storefront/returns/:id/cancel` | Khách | 21/10 — khách tự hủy yêu cầu khi còn `requested`; đã xử lý → 409 `SF_RETURN_NOT_CANCELLABLE`; báo OptiPack webhook `return_canceled` |
| GET | `/storefront/returns` · `/storefront/returns/:id` | Khách | 🆕 20/10 — danh sách / chi tiết yêu cầu trả hàng kèm hành trình xử lý |
| POST | `/customer-auth/register` | Public | Đăng ký, đặt cookie; email trùng → 409 `SF_EMAIL_IN_USE` |
| POST | `/customer-auth/login` | Public | Đăng nhập, đặt cookie; sai → 401 `SF_INVALID_CREDENTIALS` |
| POST | `/customer-auth/logout` | Public | Xóa cookie |
| GET | `/customer-auth/me` | Khách | Hồ sơ khách |

Mã lỗi `SF_*`: xem "Bảng mã lỗi".

**🔄 21/10/2026 — Admin website (`/storefront/admin/products`):** mỗi biến thể thêm `stockSource` (`storefront` | `optipack`) và `stockSyncedAt`. `optipack` = SKU đã có ô trong kho OptiPack, tồn do OptiPack đẩy sang → BE **bỏ qua** `quantityOnHand` gửi lên khi lưu sản phẩm; FE hiện số + nhãn "Kho OptiPack", không cho sửa.

## 16b. 🆕 Đẩy tồn OptiPack → AURELLE (phương án A) — 21/10/2026

| Method | Route | Role | Mô tả |
| ------ | ----- | ---- | ----- |
| POST | `/marketplace-writeback/stock/push` | Admin, Store Owner | Đẩy ngay tồn bán được của kho OptiPack sang website AURELLE (khỏi chờ cron). Query `force=true` gửi lại mọi SKU kể cả số không đổi. Response `{ checked, pushed, unchanged, unmanaged, failed }` |
| 🆕 GET | `/admin/writeback/failed` | Admin | AOFP-330 — các dòng báo trạng thái lên website đã **dừng** sau 8 lần lỗi (mới nhất trước, tối đa 100). Response `{ rows: [{ id, orderGroupId, orderId, kind, status, attempts, lastError, eventTime, updatedAt }] }`. Dòng dừng còn bắn thông báo `sync_failed` (critical) cho Admin |
| 🆕 POST | `/admin/writeback/:id/retry` | Admin | AOFP-330 — gửi lại 1 dòng đã dừng: về `pending`, đếm lượt từ 0, cron gửi trong ≤ 1 phút. `404 MKT_WRITEBACK_NOT_RETRYABLE` nếu dòng không còn `failed`. Ghi chú: dòng của 1 nhóm chờ dòng cũ hơn cùng nhóm gửi xong mới gửi; "chờ mã hãng" không tính vào số lần thử |

- Cron mỗi phút (giây 30) chạy cùng logic, chỉ gửi SKU có số đổi.
- Số đẩy = tồn thực OptiPack − đang giữ chỗ (mọi kênh). Website đặt `quantity_on_hand = số đẩy + giữ chỗ của website` nên đơn đặt giữa 2 lượt vẫn bị trừ đúng 1 lần.
- Chỉ SKU kho đã có ô (`managed`, kể cả đang 0); SKU kho chưa từng nhập để website tự quản (`unmanaged`). Lazada không đẩy.
- `GET /order-groups/stock-availability` trả thêm `managed`.

## 17. 🔄 Sửa lỗi kiểu id (07/10/2026, gộp vào thi_dev 10/10/2026)

Không có route mới. Các route dưới đây trước đây có thể trả kết quả sai dù dữ liệu đúng, do các trường id trong schema bị Mongoose hiểu là kiểu Mixed (không đổi chuỗi id sang ObjectId):

| Route | Trước | Sau |
| ----- | ----- | --- |
| `GET /warehouse/:warehouseId/picking-list/:groupId` | "CHƯA GÁN VỊ TRÍ" dù đã gán ô | Có vị trí ô |
| `POST /order-groups/:id/fulfillment/pick-item` | `409 ORD_GROUP_INSUFFICIENT_STOCK` dù còn hàng | Trừ tồn bình thường |
| `POST /warehouse/warehouses/:warehouseId/sku-bin-assignments/:assignmentId/restock` | Luôn `404` | Cộng tồn bình thường |
| `POST /returns/:id/inspect` (`restock` vào ô mới) | Dòng tồn mới có thể thiếu `masterSku`/`sellerSku` | Dòng tồn mới đủ thông tin |
| Chứng từ PDF, kế hoạch đóng gói, cài đặt, storefront | Một số truy vấn theo id dạng chuỗi ra 0 dòng | Khớp đúng |

Việc bắt buộc sau khi deploy: chạy `npx ts-node -r dotenv/config scripts/migrate-objectid-fields.ts --apply` trên mỗi database (nay gồm cả `packing_plans.orders[].order_id` / `parcels[].order_id` từng lưu dạng chuỗi). Chi tiết: **`INTEGRATION_GUIDE_WAREHOUSE.md` PHẦN B6**.

## 18. 🆕 Nhập kho theo lô + FIFO theo ngày nhập (15/10/2026)

Mỗi lần nhập hàng tạo **lô** có **ngày nhập kho** (`received_at`). Lấy hàng (`pick-item`), lấy món thay lúc đóng gói, kiểm kê đếm thiếu và chuyển ô đều **trừ lô có ngày nhập cũ nhất trước**. Hệ thống tự trừ, nhân viên **không quét mã lô**. `quantityOnHand` của dòng "SKU trên ô" vẫn là tổng các lô.

| Method | Route | Role | Mô tả |
| ------ | ----- | ---- | ----- |
| POST | `/warehouse/warehouses/:warehouseId/receipts` | Admin, Warehouse | Phiếu nhập NHIỀU SKU = 1 lô (cùng `lot_code` + `received_at`). Body: `received_at?` (ISO, mặc định bây giờ, không được ở tương lai), `lot_code?` (mặc định = mã phiếu `PN-yymmdd-XXXX`), `supplier?`, `note?`, `force?` (bỏ qua sức chứa), `lines[]` (1–200): `{ assignment_id, quantity }` HOẶC `{ bin_location_id, platform, shop_id, seller_sku, quantity }` (SKU phải đã gán vào ô đó) |
| GET | `/warehouse/warehouses/:warehouseId/receipts?limit=` | Admin, Warehouse, Store Owner | Danh sách phiếu nhập (mới nhất trước, tối đa 200) |
| GET | `/warehouse/warehouses/:warehouseId/receipts/:receiptId` | Admin, Warehouse, Store Owner | Chi tiết phiếu nhập |
| GET | `/warehouse/warehouses/:warehouseId/lots?master_sku=&seller_sku=&lot_code=&include_empty=` | Admin, Warehouse, Store Owner | Tồn theo lô của kho, lô cũ nhất trước (tối đa 500) |
| GET | `/warehouse/warehouses/:warehouseId/sku-bin-assignments/:assignmentId/lots?include_empty=` | Admin, Warehouse, Store Owner | Các lô của 1 SKU trên 1 ô theo đúng thứ tự sẽ xuất |
| 🔄 POST | `/warehouse/warehouses/:warehouseId/sku-bin-assignments/:assignmentId/restock` | Admin, Warehouse | Nhận thêm `received_at?`, `lot_code?`; mỗi lần nhập tạo 1 phiếu nhập 1 dòng |

**Response lô** (`StockLotResponse`): `id`, `assignmentId`, `binLocationId`, `platform`, `shopId`, `sellerSku`, `masterSku`, `lotCode`, `receivedAt`, `quantityReceived`, `quantityRemaining`, `source` (`receipt`/`initial`/`opening`/`count_found`/`return`/`transfer`), `receiptId`.

**Response phiếu nhập**: `id`, `receiptCode`, `warehouseId`, `lotCode`, `receivedAt`, `supplier`, `note`, `totalQuantity`, `createdBy`, `createdAt`, `lines[]` (`assignmentId`, `binLocationId`, `lotId`, `platform`, `shopId`, `sellerSku`, `masterSku`, `quantity`).

**Thay đổi ở route có sẵn (chỉ thêm trường)**
- Picking List (`GET /warehouse/:warehouseId/picking-list...`): ô chính (`bin_location_id`) nay là ô còn hàng có **lô cũ nhất** (hoà thì theo lộ trình); thêm `oldest_lot { lot_code, received_at, quantity_remaining }` (null khi chưa gán ô), `other_bins[].oldest_lot`.
- `pick-item` không gửi `bin_location_id` → hệ thống tự lấy ở ô có lô cũ nhất (trước đây là ô bất kỳ đủ hàng).
- Sổ cái (`GET .../movements`): thêm `lots[] { lotId, lotCode, receivedAt, quantity }`.

**Mã lỗi mới**: `WH_RECEIPT_DATE_IN_FUTURE` (400), `WH_RECEIPT_LINE_INVALID` (400), `WH_RECEIPT_LINE_NOT_ASSIGNED` (422), `WH_RECEIPT_NOT_FOUND` (404). Vượt sức chứa vẫn `WH_BIN_OVER_CAPACITY` (409).

**Dữ liệu cũ**: tồn có trước ngày 15/10 được coi là lô `TON-DAU-KY` (ngày nhập = lần nhập/gán sớm nhất trong sổ cái) và luôn xuất trước. Hệ thống tự tạo lô này khi dòng tồn bị đụng tới; chạy `npx ts-node -r dotenv/config scripts/backfill-stock-lots.ts` (thêm `--apply` để ghi) để thấy ngay trên màn hình. Chi tiết: **`INTEGRATION_GUIDE_WAREHOUSE.md` PHẦN B7**.

## 19. 🆕 Tiêu chí đồng bộ & gom đơn do Admin cấu hình (`/order-sync-settings`) — 15/10/2026

| Method | Route | Role | Mô tả |
| ------ | ----- | ---- | ----- |
| GET | `/order-sync-settings` | Admin, Store Owner | Tiêu chí đang hiệu lực + `options` (danh sách lựa chọn có nhãn tiếng Việt để dựng form) |
| PUT | `/order-sync-settings` | Admin | Lưu phiên bản mới; trường không gửi giữ nguyên; gửi `expected_version` để không ghi đè người khác |
| GET | `/order-sync-settings/history?limit=` | Admin, Store Owner | Lịch sử phiên bản (ai đổi, lúc nào, ghi chú) |

**Body PUT** (mọi trường tùy chọn): `expected_version`, `platforms[] { platform: lazada|aurelle, auto_sync_enabled }`, `interval_minutes` (5–1440), `first_sync_lookback_days` (1–90), `sync_failed_cooldown_minutes` (5–1440), `consolidation_enabled`, `consolidation_key_fields` (tập con `phone`, `address_line1`, `city`, `full_name`; bắt buộc có `phone` hoặc `address_line1`), `consolidation_time_window_hours` (1–720 hoặc `null`), `open_group_statuses` (tập con `awaiting_packaging`, `picking`), `consolidatable_statuses` (tập con 6 trạng thái chờ xử lý), `not_packable_statuses` (phải có `canceled`, không được chứa trạng thái luồng giao bình thường), `note`.

**Mặc định = giá trị cũ trong code**: tự đồng bộ cả 2 sàn, 5 phút, lần đầu lùi 30 ngày, báo lỗi cách 20 phút; gom theo SĐT + địa chỉ + tỉnh/phường, không giới hạn thời gian, nhóm `awaiting_packaging`/`picking` còn nhận đơn; trạng thái như cũ. Response PUT thêm `recomputingKeys: true` khi đổi trường gom (hệ thống tính lại khoá gom cho đơn chưa xử lý xong, chạy nền).

**Mã lỗi**: `ORD_SYNC_SETTINGS_INVALID` (400), `ORD_SYNC_SETTINGS_CONFLICT` (409).

**Luôn cố định (không cấu hình)**: chỉ gom đơn **cùng sàn + cùng shop** — nhóm đơn trừ tồn và tra hồ sơ SKU theo đúng 1 shop. Muốn giao chung đơn khác shop/khác sàn dùng liên kết nhóm (`POST /order-groups/:id/link`) và giao chung chuyến. Chi tiết: **`INTEGRATION_GUIDE_ORDERS.md`** mục "Cấu hình tiêu chí đồng bộ & gom đơn".

**Sửa kèm**: đồng bộ đơn nay **lấy theo trang** (100 đơn/trang, tối đa 50 trang/lượt). Trước đây chỉ lấy 100 đơn đầu nên shop có hơn 100 đơn thay đổi giữa 2 lượt bị sót.

## 20. 🆕 22/10/2026 — Kẹt đóng gói, tên người đóng, tìm nhóm, thiếu hàng tự tính lại, bỏ giả lập trả hàng, hàng đổi, ngắt shop, nghỉ phép

### 20.1 Nhóm kẹt đóng gói vì SKU chưa đo (AOFP-152)
- Response nhóm đơn (`GET /order-groups`, `GET /order-groups/:id`, mọi route trả nhóm) thêm `packingBlocked: { reason: 'needs_measurement' | 'missing_product_master', skus: string[], at } | null`.
- `GET /order-groups?packing_blocked=true|false` — lọc nhóm kẹt.
- Khi tính kế hoạch thất bại vì `ORD_GROUP_PACKAGING_PROFILE_NOT_READY`: BE ghi cờ lên nhóm (liệt kê **mọi** SKU thiếu trong 1 lần, `details.skus`), giữ kế hoạch `failed` (cron không tính lặp), gửi thông báo mới **`packing_blocked`** (warning) cho Admin + Store Owner **1 lần** mỗi lần nhóm chuyển sang kẹt.
- `PUT /product-master/:id/packaging-profile` (xác nhận số đo) → tự gỡ kế hoạch `failed` (thành `superseded`) + xoá cờ của các nhóm `picked` đang chờ đúng SKU đó → cron tự tính lại trong ~10 s. Cron mới `packing-blocked-recheck` (giây 15 mỗi phút) làm lưới an toàn, kể cả cho kế hoạch hỏng trước 22/10 (đọc SKU từ `failure_reason`).

### 20.2 Tên người đóng gói (AOFP-153)
- Response nhóm đơn thêm `assignedPackerId`, `assignedPackerName` (theo kế hoạch đang hoạt động; null = chưa có).
- Kế hoạch: `session.assignedPackerName`; `GET /packing-plans/summary` thêm `assignedPackerName`. Tên được lưu sẵn lúc giao việc (`packing_plans.assigned_packer_name`); kế hoạch cũ chưa có thì danh sách nhóm tự tra `users`.

### 20.3 Tự tính lại thiếu hàng (AOFP-154) — không có route mới
- Sau `POST .../sku-bin-assignments` (có `initial_quantity` > 0), `.../restock`, `.../adjust`, `POST .../receipts`, kiểm hàng hoàn / nhập lại hàng cách ly: BE chạy nền 1 lượt tính lại giữ chỗ cho nhóm đang `stockShortage` (cũ nhất trước, tối đa 50/lượt; đang chạy thì xếp đúng 1 lượt nữa). Cron backfill 5 phút gọi lại làm lưới an toàn.
- Nhóm đã lấy xong trở đi mà còn nhãn thiếu hàng cũ → tự xoá nhãn. `POST /order-groups/:id/stock-reservation/recheck` giữ nguyên.

### 20.4 Tìm nhóm (AOFP-152, cùng commit 20.1)
- `GET /order-groups?q=` (≤ 64 ký tự): mã nhóm 24 ký tự · đuôi mã nhóm 4–23 ký tự hex (🔄 10/11/2026: tìm qua field `id_reversed` có index, cách gọi không đổi) · mã đơn sàn / số đơn (`platform_order_id` / `platform_order_number`, khớp chính xác, thử cả chữ hoa). Không khớp gì → `[]`. Ghép được với mọi bộ lọc khác.

### 20.5 Bỏ giả lập trả hàng cho mọi sàn (AOFP-155)
- `POST /returns` → **`410 RMA_SIMULATION_DISABLED`** (mọi sàn). Phiếu trả/đổi chỉ đến từ: khách gửi trên AURELLE (`source = marketplace`, đồng bộ mỗi 2 phút + webhook) và phiếu hoàn tự tạo khi giao thất bại (`source = failed_delivery`). Mọi route duyệt/nhận/kiểm/hủy giữ nguyên.

### 20.6 Hành trình hàng đổi gửi về AURELLE (AOFP-156)
- Đơn thay thế `EXC-…` của phiếu đổi hàng **do khách gửi trên AURELLE** đổi trạng thái `packed | shipped | delivered | failed_delivery` → hàng đợi ghi ngược gọi Open API mới **`POST /rest/reverse/exchange/shipment/update`** (mock `be/scripts/aurelle-mock-server.ts`) với `return_id` (mã yêu cầu trên website), `status`, `event_time`, `carrier`, `tracking_code`, `reason`, `idempotency_key`. 400 nếu yêu cầu không phải đổi hàng, 404 nếu không có.
- Website: `GET /storefront/returns/:id` thêm `exchangeShipment: { status, statusLabel, carrier, trackingCode, updatedAt } | null`; `events[]` thêm `trackingCode` và các mốc `return_exchange_*` ("Hàng đổi đã đóng gói / đang giao / Đã giao hàng đổi / Giao hàng đổi không thành công").

### 20.7 Ngắt kết nối shop (AOFP-157)
| Method | Route | Role | Mô tả |
| ------ | ----- | ---- | ----- |
| 🆕 DELETE | `/marketplace/:platform/shops/:shopId` | Admin | Chỉ đặt `is_active=false` (mọi môi trường của shop), ghi `disconnected_at/by`. Dừng mọi đồng bộ của shop; KHÔNG xoá dữ liệu. Gọi lại → 200 `wasActive: false`. Kết nối lại bằng OAuth. `404 MKT_SHOP_NOT_FOUND` |
- `GET /marketplace/:platform/shops` thêm `disconnectedAt`.

### 20.8 Nghỉ phép nhân viên (AOFP-158)
| Method | Route | Role | Mô tả |
| ------ | ----- | ---- | ----- |
| 🆕 PATCH | `/users/:id/leave` | Admin, Store Owner | Body `{ on_leave, until?, note? }`. Chỉ Warehouse/Packaging/Shipping. Trả dòng nhân viên (có `on_leave`, `on_leave_until`, `on_leave_note`) |
- `GET /users` thêm `on_leave` (đã tính hạn), `on_leave_until`, `on_leave_note`. `GET /order-groups/staff/search`, `GET /packing/staff` thêm `onLeave`, `onLeaveUntil`.
- Tự giao lấy hàng / đóng gói bỏ qua người đang nghỉ (kể cả "giữ người cũ" khi tính lại kế hoạch). Việc đang giữ không tự chuyển.

**Mã lỗi mới 22/10:** `RMA_SIMULATION_DISABLED` (410), `MKT_SHOP_NOT_FOUND` (404), `ORD_GROUP_STAFF_ON_LEAVE` (409), `PACKING_PACKER_ON_LEAVE` (409), `USER_LEAVE_NOT_STAFF` (422), `USER_LEAVE_UNTIL_PAST` (400). Loại thông báo mới: `packing_blocked`. (19/11, AOFP-335: `USR_LAST_ADMIN` (409), `USR_SELF_ACTION_FORBIDDEN` (403).)

## 21. 🆕 22/10/2026 (trưa) — SKU AURELLE theo quy tắc OptiPack, tự nối SKU cùng mã, SKU sàn ngừng dùng

| Method | Route | Role | Mô tả |
| ------ | ----- | ---- | ----- |
| 🆕 GET | `/storefront/admin/products/sku-options` | Admin website AURELLE | Danh mục **cấp 2** đang dùng của OptiPack (`code`, `name`, `parentCode`, `sizes`) + màu đang dùng (`code`, `name`, `hex`) + chuỗi quy tắc |
| 🔄 POST/PATCH | `/storefront/admin/products[/:id]` | Admin website AURELLE | Body thêm `skuCategoryCode`, `skuModelNo` (sản phẩm), `variants[].colorCode`. **Biến thể mới** bắt buộc đủ 4 phần → SKU `{danh mục}-{3 số}-{màu}-{size}`; size phải thuộc thang size. Lỗi 400 (thiếu/sai phần, trùng trong form, đổi danh mục/số mẫu khi đã khoá, đổi màu/size biến thể theo mã), 409 (SKU đã dùng cho sản phẩm khác). Response admin thêm `skuCategoryCode`, `skuModelNo`, `variants[].colorCode` |
| 🆕 PATCH | `/product-master/:id/retire` | Admin | `{ retired: boolean }` — ngừng dùng / dùng lại 1 SKU sàn |

- **Tự nối SKU:** SKU sàn (mọi sàn) trùng mã 1 SKU nội bộ đang dùng → tự tạo liên kết (`created_by = system:auto-map`, gộp tồn + chuyển giữ chỗ như nối tay) khi: ghi hồ sơ SKU (đồng bộ catalog / theo đơn / webhook) hoặc Admin vừa tạo SKU nội bộ (`POST /master-skus`).
- **Webhook mới** `POST /marketplace/webhooks/aurelle` `message_type = product_updated`, `data.seller_skus[]` — website phát sau khi lưu biến thể mới; OptiPack kéo hồ sơ các SKU đó ngay.
- **Đẩy tồn:** SKU AURELLE đã nối SKU nội bộ luôn được đẩy (kể cả kho = 0) → website và kho cùng số.
- `GET /product-master`: thêm `marketplaceStatus`, `retired`; mặc định ẩn SKU sàn ngừng bán/ngừng dùng, `?include_retired=true` để xem hết. Cũng ẩn ở "SKU chưa gán", "SKU chưa nối", không đẩy tồn.

## 22. 🆕 22/10/2026 (chiều) — Đồng bộ AURELLE ↔ OptiPack: người bán hủy, giao thiếu, hoàn tiền, danh mục, tồn chỉ từ kho

| Method | Route | Role | Mô tả |
| ------ | ----- | ---- | ----- |
| 🆕 POST | `/order-groups/orders/:orderId/seller-cancel` | Store Owner, Admin | `{ reason }` — người bán hủy 1 đơn **AURELLE** chưa giao vận chuyển. Đơn `canceled` (raw `seller_canceled`), nhóm xử lý như đơn bị hủy, xếp hàng báo website `canceled_by_seller`. `404 ORD_GROUP_ORDER_NOT_FOUND`, `409 ORD_GROUP_SELLER_CANCEL_NOT_ALLOWED`. 🔄 AOFP-330: hủy đơn + xếp lịch báo website + nhật ký chung 1 transaction (báo website lỗi → đơn không đổi); xử lý nhóm lỗi thì cron 5 phút làm lại. FE bắt buộc hộp xác nhận, nút **Hủy và báo khách** khoá tới khi có lý do |
| 🆕 POST | `/order-groups/:id/seller-cancel` | Store Owner, Admin | 08/12 — `{ reason, order_ids }`: người bán hủy **mọi đơn còn xử lý** của nhóm gộp (website AURELLE, Chợ Phiên) trong 1 transaction. `order_ids` phải khớp đúng các đơn còn xử lý của nhóm (nhóm vừa thêm/bớt đơn → từ chối). Trả `{ group_id, order_ids }`. `404 ORD_GROUP_NOT_FOUND`, `409 ORD_GROUP_SELLER_CANCEL_NOT_ALLOWED` (không đơn nào bị hủy) |
| 🔄 GET | `/orders/:id` | Admin, Store Owner | Thêm `sellerCanceled`, `origin` |
| 🔄 POST | `/order-groups/:id/fulfillment/decide-partial` | Packaging, Admin | `approve: true` → thêm: chia số đã lấy cho từng đơn (đơn cũ trước), mỗi đơn AURELLE bị thiếu được xếp hàng báo website `short_shipped` kèm `items[{ sku, shipped_quantity }]` |
| 🆕 GET/POST | `/storefront/admin/categories` | Admin website AURELLE | Danh sách (kèm `skuCategoryCode`, `productCount`) / tạo danh mục website. Body `{ name, description?, parentId?, sortOrder?, isActive?, skuCategoryCode? }` — `skuCategoryCode` phải là danh mục cấp 2 đang dùng của OptiPack |
| 🆕 PATCH | `/storefront/admin/categories/:id` | Admin website AURELLE | Sửa; đổi `skuCategoryCode` khi danh mục có sản phẩm mang mã khác → 409 |
| 🆕 DELETE | `/storefront/admin/categories/:id` | Admin website AURELLE | **Ẩn** (soft). Còn sản phẩm đang bán → 409 |
| 🔄 POST/PATCH | `/storefront/admin/products[/:id]` | Admin website AURELLE | `variants[]` thêm `weightKg`, `lengthCm`, `widthCm`, `heightCm` (null = xoá). Chọn danh mục website đã nối OptiPack → tự điền `skuCategoryCode`; khác mã → 400 |
| 🔄 GET | `/storefront/products`, `/storefront/cart`, POST `/storefront/orders` | Khách | `availableQuantity` = **0** với SKU chưa do kho OptiPack quản (env `STOREFRONT_REQUIRE_OPTIPACK_STOCK`, mặc định `true`) → đặt hàng trả `OUT_OF_STOCK` |
| 🔄 GET | `/storefront/orders[/:id]` | Khách | Thêm `cancelSource` (`customer`/`seller`), `cancelReason`, `shortRefundAmount`, `refundedAmount`; dòng hàng thêm `short_quantity`; `paymentStatus` thêm `partially_refunded` |
| 🔄 GET | `/storefront/returns[/:id]` | Khách | Thêm `refundAmount`, `refundedAt` (ghi khi yêu cầu `closed`; đổi hàng = 0) |
| 🔄 POST | mock `/rest/order/status/update` | Đối tác (OptiPack) | `status` thêm `short_shipped` (kèm `items` JSON) và `canceled_by_seller` (kèm `reason`) |
| 🔄 GET | mock `/rest/products/get` | Đối tác | Nhận `update_after` (ISO 8601) — chỉ trả sản phẩm/biến thể sửa từ thời điểm đó |

- **Tự tạo SKU nội bộ:** SKU AURELLE đúng quy tắc (`ATHUN-005-DEN-M`) mà OptiPack chưa có SKU nội bộ cùng mã → lúc đồng bộ catalog BE tự tạo (kiểm danh mục cấp 2 / thang size / màu như tạo tay; `created_by = system:auto-create`) rồi tự nối.
- **SKU nội bộ bị vô hiệu** (`is_active = false`) → lượt đẩy tồn gửi **0** cho mọi SKU AURELLE nối với nó.
- **Hoàn hàng về kho** (`returned`) → website cộng lại tồn phần đã trừ (1 lần, `stock_state: restocked`).
- Script `be/scripts/normalize-storefront-variants.ts` (chạy thử mặc định, `--apply` để ghi): đổi biến thể cũ **chưa có đơn** sang SKU theo quy tắc.

## 23. 🆕 23/10/2026 — Lịch sử thao tác (mọi vai trò)

| Method | Route | Role | Mô tả |
| ------ | ----- | ---- | ----- |
| 🆕 GET | `/history` | Mọi vai trò | Lịch sử mới → cũ. Query: `category` (phẩy), `from`, `to`, `page` (từ 1, mặc định 1), `limit` ≤ 100 (mặc định 50), `before` (con trỏ cũ), `actor_id`, `mine=true`, `sku`, `order_group_id`, `order_code`. Trả `{ items, page, limit, total, nextBefore, categories }` (`total` = tổng dòng khớp bộ lọc). `page × limit` > 5.000 → 400. Lọc loại vai trò không được xem → 403 |
| 🆕 GET | `/history/categories` | Mọi vai trò | Loại lịch sử vai trò hiện tại được xem |
| 🆕 GET | `/history/order-groups/:id/timeline` | Mọi vai trò | Dòng thời gian cũ → mới của 1 nhóm đơn (gồm cả nhóm thay thế). Tham số `id` nhận `groupCode` hoặc ID của nhóm. |
| 🆕 GET | `/history/export` | Admin, Store Owner | CSV (Excel, UTF-8 BOM), cùng bộ lọc, tối đa 5.000 dòng |
| 🔄 POST | `/order-groups/:id/fulfillment/decide-partial`, `/order-groups/orders/:orderId/seller-cancel` | như cũ | Ghi thêm người quyết định vào lịch sử |

- **Quyền theo vai trò:** Admin tất cả (cả `auth` — nhật ký đăng nhập); Store Owner tất cả trừ `auth`; Kho `orders, picking, warehouse, returns, packaging_materials`; Đóng gói `orders, picking, packing, packaging_materials`; Điều phối `orders, shipping, returns`.
- **Nguồn gộp:** sổ cái kho, phiếu nhập lô, mốc vận đơn (+ hãng, dịch vụ, mã, người nhận, phí), kế hoạch đóng gói (tính, duyệt, từ chối, phân công, bắt đầu, niêm phong từng kiện, xong, nhật ký phiên), phiếu trả hàng (tạo, xử lý cách ly), vật liệu đóng gói, nhật ký đăng nhập, **sổ hoạt động mới `activity_logs`** (đổi trạng thái nhóm đơn, từng bước phiếu trả hàng, người bán hủy, giao thiếu, quyết định thiếu hàng — ghi cùng transaction với thao tác gốc).
- Sổ hoạt động có dữ liệu từ 23/10/2026; các nguồn còn lại có sẵn từ trước.

## 24. 🆕 23/10/2026 — Đơn gộp: nhiều người nhận, chia theo đơn, tách / gộp nhóm

| Method | Route | Role | Mô tả |
| ------ | ----- | ---- | ----- |
| 🆕 POST | `/order-groups/:id/orders/:orderId/split` | Store Owner, Shipping Coordinator, Admin | Tách 1 đơn ra nhóm riêng. Body `{ expected_version, note }` (note 3–300). Chỉ khi nhóm `awaiting_packaging`/`picking` **và chưa quét món nào** ở lượt hiện tại, nhóm còn ≥ 2 đơn hiệu lực. Nhóm mới: `split_from_group_id`, `consolidation_closed = true` (không tự nhận đơn gom đến muộn), được gán nhân viên kho + giữ chỗ + chuyển `picking`. Trả `{ sourceGroup, newGroup }` |
| 🆕 POST | `/order-groups/:id/merge` | Store Owner, Shipping Coordinator, Admin | Gộp nhóm `source_group_id` VÀO nhóm `:id`. Body `{ source_group_id, expected_version, note }`. Cùng sàn + shop, cả 2 nhóm chờ/đang lấy + chưa quét, SĐT thật (không bị che) phải trùng. Đơn chuyển sang `:id`; nhóm nguồn → `canceled` + `merged_into_group_id`, nhả giữ chỗ; nhóm đích giữ chỗ lại. Trả nhóm đích |
| 🔄 GET | `/order-groups`, `/order-groups/:id`, … (mọi response nhóm đơn) | như cũ | Thêm `recipientNames[]`, `recipientNamesDiffer`, `hasMaskedRecipientName`, `splitFromGroupId`, `mergedIntoGroupId`, `consolidationClosed` |
| 🔄 GET | `/order-groups/:id/picking-list`, `/warehouse/:warehouseId/picking-list/:groupId` | như cũ | Mỗi món thêm `order_allocations[] { order_id, platform_order_id, recipient_name, quantity }` ("chia theo đơn") |
| 🔄 GET | `/order-groups/:id/picking-list`, `/warehouse/:warehouseId/picking-list/:groupId`, `/warehouse/:warehouseId/picking-list?group_ids=` | như cũ | 🆕 27/12/2026 (AOFP-848): mỗi món thêm `name`, `variation` lấy từ đơn trong nhóm (đơn đặt trước đứng trước); `null` khi đơn không ghi. Chưa có ảnh |
| 🔄 GET/POST | `/order-groups/:groupId/packing-plan/...` (mọi response kế hoạch) | như cũ | `orders[].recipientName`, `parcels[].recipientName` (ảnh chụp lúc tính kế hoạch; kế hoạch cũ → null) |
| 🔄 POST | `/order-groups/:groupId/packing-plan/pack` ("đóng nhanh") | như cũ | Nhóm có ≥ 2 người nhận khác tên → `409 PACKING_SCAN_REQUIRED`, `details.reason = 'recipient_names_differ'`. 🔄 28/10/2026 (G7): nhóm còn **≥ 2 đơn** (kể cả cùng tên) → `409 PACKING_SCAN_REQUIRED`, `details: { reason: 'multi_order_group', orderCount }` |
| 🔄 GET | `/order-groups`, `/order-groups/:id` | như cũ | 🆕 28/10/2026: thêm `packScanRequired` (nhóm ≥ 2 đơn hiệu lực hoặc khác tên → đóng gói phải quét từng món) |

- **Mã lỗi mới:** `ORD_GROUP_REGROUP_NOT_ALLOWED` (409 sai trạng thái / chỉ còn 1 đơn / đơn đã hủy), `ORD_GROUP_REGROUP_HAS_PICKS` (409 đã quét), `ORD_GROUP_MERGE_SELF` (400), `ORD_GROUP_MERGE_SCOPE_MISMATCH` (409 khác sàn/shop), `ORD_GROUP_MERGE_RECIPIENT_MISMATCH` (409 SĐT khác nhau). Version cũ → `ORD_GROUP_STATE_CONFLICT`.
- **Thông báo mới** `consolidation_name_mismatch` (warning) → Store Owner, Shipping Coordinator, nhân viên kho đang giữ nhóm — khi đơn gom đến muộn / gộp tay làm nhóm có ≥ 2 tên khác nhau.
- **Lịch sử** (`activity_logs`, loại `orders`): `order_group.split`, `order_group.merged`, `order_group.recipient_names_differ`.
- So tên không phân biệt hoa thường, dấu, khoảng trắng; tên có `*` (sàn che) không đem so.

## 49. 🔄 23/12/2026 — Giao thất bại, kiện mất, trả hàng đơn gộp (đổi hành vi, không đổi route)

- **Kiện mất / hỏng (`lost`, `damage`, `scrap`, `exception`):** vận đơn nhiều kiện không còn thành `delivered` khi các kiện còn lại giao xong. Trạng thái giữ nguyên, `carrierIncident` có giá trị. Đơn khác trong nhóm mà kiện của nó đã giao thì website vẫn nhận `delivered` cho đơn đó.
- **`POST /shipments/:id/receive-return`:** phiếu hoàn (`failed_delivery`) chỉ gồm món nằm trong các kiện đang hoàn, theo kế hoạch đóng gói. Kế hoạch thiếu dữ liệu → số đặt của đơn như trước.
- **Yêu cầu trả hàng từ website:** xét đã giao theo từng đơn. Nhóm còn `shipped` vì kiện của đơn khác thì đơn đã giao xong vẫn tạo được phiếu; nhóm không đổi trạng thái cho tới khi vận đơn xong.
- **`platform` của phiếu trả:** với yêu cầu từ website là sàn của đơn khách gửi, không phải sàn của nhóm. Nhóm gộp AURELLE + Chợ Phiên có thể có phiếu của cả hai sàn.

## 48. 🆕 23/12/2026 — Lịch bàn giao, bàn giao theo kiện, ngưỡng hỏa tốc (AOFP-771, đợt 2)

| Method | Route | Role | Nội dung |
|---|---|---|---|
| 🆕 GET | `/shipments/pickup-schedule?date=YYYY-MM-DD` | Admin, Coordinator, Warehouse Staff | Lịch của một ngày (giờ VN; bỏ trống = hôm nay). `{date, isToday, expressWarnMinutes, canSimulate, rows[], unbooked[]}`. Xem hôm nay thì `rows` gồm cả vận đơn còn chờ lấy từ ngày trước (`previousDay: true`). `unbooked` = nhóm đã đóng gói chưa có vận đơn (chỉ hôm nay). Gồm cả đơn Tiki |
| 🆕 POST | `/shipments/handover` | Coordinator, Admin | `{items: [{shipment_id, parcel_no}], missing?: [{shipment_id, parcel_no, reason}]}`; `reason` = `not_found` / `label_damaged` / `carrier_refused`. Chỉ ghi nhận trong OptiPack (giờ, người, lịch sử `handed_over`), **không đổi trạng thái vận đơn**, không báo hãng |
| 🆕 PUT | `/shipping/express-warning` | Admin | `{minutes}` (5–240, mặc định 60): còn dưới số phút này thì làn hỏa tốc tô vàng. `GET /shipping/settings` trả thêm `expressWarnMinutes` |

Dòng `rows[]`: `shipmentId, shipmentCode, orderGroupId, groupCode, carrierCode, carrierName, status, pickupShift, pickupAt, etaTo, express, deliveryDeadline, previousDay, parcels[]`. Kiện: `parcelNo, carrierOrderCode, weightG, carrierStatus, waiting, atShop, handedOverAt, handedOverByName, missingReason` (`waiting` = còn chờ bàn giao).

- Response vận đơn: `carrierParcels[].handedOverAt`.
- Lỗi mới (409): `SHP_PICKUP_ALREADY_HANDED_OVER` (kiện đã bàn giao; cũng trả khi đổi ca mà mọi kiện đã bàn giao), `SHP_HANDOVER_NOT_ALLOWED` (vận đơn không còn chờ lấy, hoặc kiện không còn ở kho).
- Đổi ca chỉ dời các kiện **chưa** bàn giao.
- Nút "hãng đã tới lấy cả ca" trên web gọi `POST /shipments/:id/carrier/simulate` cho từng kiện đã bàn giao (chỉ khi `canSimulate`).
- Cron 15 phút: kiện đã bàn giao hơn 2 giờ mà hãng vẫn báo chờ lấy → hỏi lại hãng rồi báo Điều phối một lần (thông báo `pickup_unconfirmed`).

## 47. 🆕 23/12/2026 — Chọn ca GHN tới lấy hàng (AOFP-771, đợt 1)

| Method | Route | Role | Nội dung |
|---|---|---|---|
| 🆕 GET | `/shipments/pickup-shifts?carrier_code=GHN` | Coordinator, Admin | Ca còn nhận được: `[{id, title, from, to}]` (`from`/`to` ISO, ca đang diễn ra vẫn tính). Hãng không có ca (Ahamove) trả `[]`. Mã ca của GHN đổi theo ngày, không lưu sẵn ở client |
| 🔄 POST | `/shipments`, `/shipments/batch` | như cũ | Thêm `pickup_shift_id?` (tùy chọn). Bỏ trống = gửi ca sớm nhất còn hạn. Cả chuyến / mọi kiện chung một ca. `pickup_at` = giờ đầu ca |
| 🔄 POST | `/shipments/:id/carrier/book` | như cũ | Body mới tùy chọn `{pickup_shift_id?}` |
| 🔄 PATCH | `/shipments/:id/to-location` | như cũ | Thêm `pickup_shift_id?` |
| 🔄 PATCH | `/shipments/:id/pickup` | như cũ | Vận đơn đã hẹn ca → 409 `SHP_PICKUP_ALREADY_BOOKED` |

Response vận đơn thêm `pickupShift: {id, title, from, to} | null` (null = vận đơn cũ, hãng không có ca, hoặc không lấy được danh sách ca lúc đặt nên hãng tự xếp).

Lỗi mới: `SHP_PICKUP_SHIFT_UNAVAILABLE` (409) — ca đã chọn không còn, hoặc ca đã hẹn đã qua khi đặt lại (chọn ca mới). Đã có kiện đặt ở ca còn hạn thì không đổi ca được (409 `SHP_PICKUP_ALREADY_BOOKED`).

**Đổi ca + quá ca (23/12/2026):**

| Method | Route | Role | Nội dung |
|---|---|---|---|
| 🆕 POST | `/shipments/:id/carrier/pickup-shift` | Coordinator, Admin | Body `{pickup_shift_id}`. Đổi ca mọi kiện đã đặt, giữ mã vận đơn. Chỉ khi `awaiting_pickup` (không thì 409 `SHP_PICKUP_SHIFT_LOCKED`). Hãng từ chối ≥ 1 kiện → 502 `SHP_PICKUP_CHANGE_FAILED` (`details.done`, `details.failed`), giữ ca cũ, gọi lại được |
| 🔄 POST | `/shipments/:id/carrier/sync` | như cũ | Đọc cả ca hãng đang ghi; khác thì cập nhật `pickupShift` |

Cron 15 phút: vận đơn qua ca mà vẫn `awaiting_pickup` → hỏi lại hãng rồi báo Điều phối một lần (thông báo `pickup_shift_missed`).

## 46. 🆕 20/12/2026 — Thay thế SKU nội bộ: chỉ khi chưa nối sàn, chỉ đổi danh mục / số mẫu

Mã đã nối sàn là cố định (sàn còn mang mã cũ). `POST /master-skus/:code/replace` body `{ category_code?, model_no?, reason }` (lý do 3–300 ký tự sau khi bỏ khoảng trắng). Được đổi khi đủ: SKU đang hoạt động, **chưa nối SKU sàn nào**, chỉ đổi danh mục và/hoặc số mẫu, mã mới chưa có. Tồn, lô, giữ chỗ chuyển sang mã mới; SKU cũ khoá + `replacedBy`. Response giữ `movedMappings` (luôn 0).

Lỗi, kiểm theo thứ tự (POST ném lỗi đầu tiên):

| # | Trường hợp | Mã lỗi | HTTP |
|---|---|---|---|
| 1 | Không có SKU | `MSKU_NOT_FOUND` | 404 |
| 2 | SKU đã tắt / đã được thay (câu báo nêu mã thay thế) | `MSKU_INACTIVE` | 409 |
| 3 | Đang nối SKU sàn — `details.mappings[{ platform, shopId, sellerSku }]` | `MSKU_REPLACE_HAS_MAPPINGS` | 409 |
| 4 | Gửi `color_code` / `size` khác mã cũ | `MSKU_REPLACE_COLOR_SIZE_LOCKED` | 400 |
| 5 | Không đổi gì | `MSKU_REPLACE_SAME` | 400 |
| 6 | Danh mục mới không có / cấp 1 / đã tắt | lỗi danh mục (`CAT_*`) | 400 / 404 / 409 |
| 7 | Size cũ ngoài thang size danh mục mới | `MSKU_SIZE_NOT_IN_SCALE` | 400 |
| 8 | Mã mới đã có (kể cả đã tắt) — kiểm trước khi ghi | `MSKU_ALREADY_EXISTS` | 409 |
| 9 | Có người nối sàn đúng lúc đổi — kiểm lại trong giao dịch | `MSKU_REPLACE_HAS_MAPPINGS` | 409 |

`GET /master-skus/:code/replace-check?category_code=&model_no=` (Admin) trả `{ currentSku, newSku, allowed, issues: [{ code, message }], mappings }` — cùng luật, liệt kê mọi lý do, không ném lỗi nghiệp vụ (chỉ 404 khi không có SKU, 400 khi sai định dạng). Kèm theo: tên SKU (tạo / sửa) bỏ khoảng trắng đầu/cuối trước khi kiểm 2–150 ký tự. Web đã làm (AOFP-650); app: `MOBILE_UPDATE_CHECKLIST.md` mục 8j.

## 45. 🆕 11/12/2026 — Phiếu nhập phải khớp số trên phiếu, Từ chối lô, AI đọc sai; hỏa tốc thiếu hàng (AOFP-553 – 555)

**Phiếu nhập (`/warehouse`, `/receipt-ocr`)**

| Method | Route | Role | Mô tả |
| ------ | ----- | ---- | ----- |
| 🔄 POST | `/warehouse/warehouses/:warehouseId/receipts` | Admin, Warehouse Staff | **Số đếm phải bằng số AI đọc trên phiếu.** Dòng lệch (thiếu hoặc dư), dòng trên phiếu không gắn dòng nhập nào, dòng nhập không có trên phiếu → 409 `WH_RECEIPT_COUNT_MISMATCH` (`details.problems[]`: `count_mismatch` `{ lineIndex, label, ocrQuantity, quantity }`, `count_mismatch_lines` `{ extraOcrLines, unlinkedLines }`), không lưu gì. Bỏ luật "khớp một phần + lý do": `partial_reason_code` / `mismatch_reason_code` không còn tác dụng. Thêm `ai_misread?: boolean`, `ai_misread_note?: string` (≤ 300): nhận cả lô theo số đếm tay (cần `ocr_scan_id`), phiếu `aiMisread: true`, báo Admin `receipt_ai_misread`. Mã lô trùng phiếu đã bị từ chối → vẫn lưu, `rejectedLotReceiptCode` + cảnh báo `LOT_CODE_REJECTED_BEFORE`. |
| 🆕 POST | `/warehouse/warehouses/:warehouseId/receipts/reject` | Admin, Warehouse Staff | **Từ chối lô.** Body: `document_photo_urls[]`, `ocr_scan_id?` hoặc `ocr_attempt_id?`, `supplier` (2–120), `supplier_document_no` (3–60), `lot_code?`, `reason_code` (`count_short`, `count_over`, `wrong_items`, `wrong_lot`, `damaged`, `other` — `other` cần `reason_note` có nghĩa), `reason_note?`, `lines?[] { label, quantity, ocr_line_index? }` (số đếm thật), `client_event_id?`. Lưu phiếu `status: rejected`, **không cộng tồn**, khoá ảnh + số phiếu NCC (giao lại phải số phiếu mới), báo Admin + Store Owner `receipt_rejected`. |
| 🔄 GET | `/warehouse/warehouses/:warehouseId/receipts` | Admin, Warehouse Staff, Store Owner | Phiếu thêm `status: 'rejected'`, `rejectedAt`, `rejectedBy`, `rejectReason`, `rejectedLines[] { label, quantity, ocrLineIndex, ocrQuantity }`, `aiMisread`, `aiMisreadNote`, `rejectedLotReceiptCode`; `warnings` thêm `AI_MISREAD`, `LOT_CODE_REJECTED_BEFORE`, `REJECTED`. `?flagged=true` thêm phiếu AI đọc sai và phiếu trùng mã lô bị từ chối; bỏ phiếu đã từ chối. |
| 🔄 POST | `.../receipts/:id/approve` / `request-retake` / `cancel` | Admin, Store Owner | Phiếu đã từ chối → 409 `WH_RECEIPT_REJECTED`. |
| 🔄 POST | `/receipt-ocr` | Admin, Warehouse Staff | Nhiều ảnh: AI đọc **riêng từng ảnh** rồi ghép. Ảnh không có đầu phiếu = trang tiếp theo. Các ảnh khác NCC / số phiếu / ngày / mã lô → 422 `WH_RECEIPT_OCR_MIXED_SLIPS` "Các ảnh là nhiều phiếu khác nhau — nhập từng phiếu riêng" (`details.conflicts[] { field, values, photoIndexes }`), không lưu lần đọc. |

**Hỏa tốc thiếu hàng (đơn website AURELLE / Chợ Phiên)**

| Method | Route | Role | Mô tả |
| ------ | ----- | ---- | ----- |
| 🔄 POST | `/order-groups/:id/fulfillment/report-missing` | Warehouse Staff, Admin | Nhóm hỏa tốc có đơn website: **xử lý ngay, không chờ Packaging Staff.** Đơn còn món giao được → nhóm đứng ở `partial_needs_review`, `customerConfirmation { orderIds, requestedAt, deadlineAt (+30 phút), express: true }`, website + email hỏi khách. Đơn không còn món nào (1 món) → hủy ngay (`canceled_by_seller`, mail xin lỗi), nhả giữ chỗ, hàng đã lấy về kệ. Lazada hỏa tốc và đơn thường giữ cách cũ. |
| 🔄 POST | `/order-groups/:id/fulfillment/pick` | Warehouse Staff, Admin | Khách đã đồng ý nhận phần còn lại mà kho chưa lấy xong các món khác → nhóm về `picking`, "Hoàn tất lấy hàng" cho thiếu đúng các món đó (`short_allowance` trong lượt hiện tại). |
| 🔄 GET | `/order-groups`, `/order-groups/:id` (và mọi response nhóm đơn) | (như cũ) | 🆕 12/12 (AOFP-563): `customerConfirmation` thêm `express` (true = hỏa tốc, chờ 30 phút) và `shortItems[] { orderId, sku, quantity }` (món khách được hỏi nhận thiếu); thêm `shortAllowance { pickRound, items[] { orderId, sku, quantity } }` (null khi không có hoặc khác lượt lấy hiện tại). `GET .../picking-list` mỗi dòng thêm `short_allowed_quantity` — "Hoàn tất lấy hàng" chỉ cần `quantity - short_allowed_quantity`. |

- Khách đồng ý → nhóm sang `picked` (đã lấy đủ phần còn lại) hoặc `picking`; COD = tổng − tiền món thiếu, phí giao giữ nguyên. Khách hủy hoặc quá 30 phút → hủy đơn (quá hạn: lý do "Chưa nhận được lựa chọn của khách…"), nhả giữ chỗ, hàng đã lấy về kệ (luồng hủy đơn đã có; nay áp cả nhóm đang `partial_needs_review`).
- Cron xét hạn chạy **mỗi phút** (trước 5 phút).
- Loại thông báo mới: `receipt_rejected`, `receipt_ai_misread`.

## 44. 🆕 11/12/2026 — Phiếu nhập: giữ phần dư trong ô lấy hàng tới +30% (AOFP-539)

| | Route | Role | Thay đổi |
|---|---|---|---|
| 🔄 POST | `/warehouse/warehouses/:warehouseId/receipts` | Admin, Warehouse | Mỗi dòng `lines[]` nhận thêm `keep_extra_in_bin?: boolean`. Không gửi / `false`: như cũ, đổ đầy ô lấy hàng **đúng sức chứa**, phần dư vào Khu lưu trữ. `true` (hàng mềm): ô nhận tới **sức chứa + 30%** (VD ô 20 → tối đa 26), phần còn lại vẫn vào Khu lưu trữ; ô đó được tính là "xếp vượt" (cờ `over_capacity`, báo Store Owner + Admin như `force`). Giày / dép / túi (danh mục không cho vượt): BE bỏ qua cờ, đổ đầy đúng sức chứa, không báo lỗi |

VD ô sức chứa 20 đang có 15, nhập 500: không tích → ô 20/20, 495 vào Khu lưu trữ; tích → ô 26/20, 474 vào Khu lưu trữ. `force` cấp phiếu giữ nguyên (không chia phần dư, nhập vượt quá 130% thì 409 `WH_BIN_OVER_CAPACITY_LIMIT`).

## 43. 🆕 11/12/2026 — AI đọc phiếu NCC điền sẵn SKU, số lượng, mã lô (AOFP-525)

| | Route | Role | Thay đổi |
|---|---|---|---|
| 🔄 POST | `/receipt-ocr` | Admin, Warehouse Staff | Body thêm `warehouse_id?` (ObjectId). Response thêm `lotCode` (mã lô in trên phiếu, đúng khuôn `^[A-Z0-9-]{3,40}$`, hoặc `null`) và `lines[].match` (`null` = không tìm thấy, hoặc `{ kind: master\|seller, masterSku, sellerSku, platform, shopId, name, matchedBy: code\|name, score, bins: [{ assignmentId, binLocationId, binCode, quantityOnHand }] }`). Dò trên mọi SKU nội bộ đang dùng + SKU sàn đang bán: có mã thì so mã, mã không khớp hoặc không có mã thì so tên (+ màu, size), lấy SKU khớp nhất (điểm ≥ 0,5). `bins` chỉ có khi gửi `warehouse_id`. Lỗi khi dò SKU không làm hỏng lần đọc (mọi dòng `match: null`). Scan lưu thêm `lot_code` |

- FE điền sẵn cả số lượng (🔄 bỏ nhập mù của AOFP-311). Luật lưu phiếu không đổi: vẫn bắt đọc AI, vẫn so số đã lưu với số trên phiếu theo `ocr_line_index`.

## 42. 🆕 10–11/12/2026 — Khu lưu trữ nằm ngoài kệ, sức chứa ô lấy hàng ≤ 30, ngưỡng bổ sung cố định (AOFP-522)

Khu lưu trữ (trước: khu dự trữ có dãy / kệ) giờ là **1 khu + 1 ô hệ thống mỗi kho**, mã `LUU-TRU` (`is_system: true`), tự tạo khi cần. Mỗi mã 1 dòng tồn, tối đa **500 / mã** (tính trên mọi ô dự trữ của kho), ô không có sức chứa.

| Method | Route | Role | Mô tả |
| ------ | ----- | ---- | ----- |
| 🔄 GET | `/warehouse/warehouses/:warehouseId/zones`, `.../bin-locations`, `/warehouse/zones/:zoneId/bin-locations` | như cũ | Không trả khu / ô hệ thống |
| 🔄 POST / PATCH | `/warehouse/warehouses/:warehouseId/zones`, `/warehouse/zones/:zoneId` | Admin | `zone_type: 'reserve'` → 400 `WH_RESERVE_ZONE_RETIRED`. Đổi khu dự trữ cũ sang `pick` khi còn ô sức chứa > 30 → 409 `WH_ZONE_BINS_OVER_PICK_CAP` (`details.bins`). Sửa / tắt / xoá / tạo kệ trong khu hệ thống, sửa / tắt / xoá ô hệ thống → 409 `WH_STORAGE_ZONE_LOCKED` |
| 🔄 POST / PATCH | tạo kệ (`capacity_per_cell`), sửa ô (`capacity`) | Admin | Khu lấy hàng 1–30, quá → 400 `WH_BIN_CAPACITY_LIMIT` |
| 🔄 PATCH | `.../sku-bin-assignments/:assignmentId/min-quantity` | Admin | Luôn 400 `WH_MIN_QUANTITY_FIXED` — ngưỡng cố định: ô lấy hàng còn **dưới 5** (ô sức chứa ≤ 5 thì dưới sức chứa) là cần bổ sung |
| 🔄 POST | `/warehouse/warehouses/:warehouseId/receipts` | Admin, Warehouse | Phần dư của ô lấy hàng luôn vào Khu lưu trữ (kể cả kho chưa từng có khu dự trữ). Bỏ lỗi `WH_RESERVE_NO_FREE_BIN`. Vượt 500 / mã → 409 `WH_RESERVE_LIMIT` (`details.sku`) |
| 🔄 GET | `.../putaway-suggestions` | Admin, Warehouse | Phần dư gợi ý vào ô dự trữ mã đang có hàng, không có thì `binCode: "LUU-TRU"` |
| 🔄 GET | `.../reserve-stock` | Admin, Warehouse, Store Owner | Mỗi dòng thêm `lowThreshold` (5), `inStorage` (true = ở Khu lưu trữ, false = còn ở ô khu dự trữ cũ) |

- **Thông báo mới `restock_needed`** (Warehouse Staff, Admin, Store Owner): mã ở Khu lưu trữ về 0 → "N mã hết hàng ở Khu lưu trữ — cần nhập lô mới (kho X)". Báo 1 lần tới khi mã có hàng lại.
- **Dữ liệu cũ:** `scripts/migrate-reserve-to-storage.ts` (chạy thử mặc định, `--apply` để ghi) chuyển hàng ở khu dự trữ cũ sang Khu lưu trữ bằng Chuyển ô (giữ lô, ghi sổ), rồi tắt khu cũ đã trống. Dòng lỗi (VD vượt 500) giữ nguyên.

## 41. 🆕 09/12/2026 — Đồng bộ catalog Tiki (AOFP-492)

| Method | Route | Role | Mô tả |
| ------ | ----- | ---- | ----- |
| 🔄 POST | `/product-master/sync` | Admin | Không `shop_id` → đồng bộ mọi shop của Lazada, AURELLE, Chợ Phiên **và Tiki**. Có `shop_id` → nhận thêm `platform=tiki`. Tăng dần như Lazada (`updated_from_date`), `full=true` lấy toàn bộ. `results[]` như cũ (`platform`, `shopId`, `mode`, `products`, `synced`, `complete`, hoặc `ok: false` + `error`) |

- **Nguồn:** Tiki `GET /integration/v2.1/products?page=&limit=` (Bearer). SKU sàn = `original_sku` (mã nhà bán, trùng `seller_product_code` trên đơn); không có thì bỏ sản phẩm đó; `active = 0` → inactive, còn lại active. 🔄 10/12: code là bản của Việt (main, AOFP-492 — kèm đẩy số bán được lên kho nhà bán Tiki qua `PUT /v2.1/products/updateSkus`, hàng `instock` không ghi). Không có kích thước → `needs_measurement`.
- Cron đồng bộ catalog mỗi giờ cũng chạy Tiki. Mã trùng SKU nội bộ tự nối (`autoMapSellerSkus`).
- **Chưa gọi thử thật** (máy chạy test không ra được api.tiki.vn): field theo doc open.tiki.vn.

## 40. 🆕 09/12/2026 — Bỏ kiểm kê, khu dự trữ 500, tạo kho theo Tỉnh/Quận, phiếu chưa xác minh ảnh (AOFP-478 – 481)

| Method | Route | Role | Mô tả |
| ------ | ----- | ---- | ----- |
| ❌ POST | `/warehouse/warehouses/:warehouseId/sku-bin-assignments/:assignmentId/adjust` | — | **(AOFP-478) Đã gỡ** — bỏ hẳn Kiểm kê (404). Sổ kho cũ loại `adjust`, lô `count_found` vẫn đọc được |
| 🔄 POST | `/warehouse/warehouses/:warehouseId/receipts` | Admin, Warehouse | **(AOFP-479)** Dòng vào ô lấy hàng vượt sức chứa (không gửi `force`) → BE đổ đầy ô lấy hàng, phần dư vào ô dự trữ của đúng mã (chưa có thì tự gán 1 ô dự trữ trống). Lỗi: 409 `WH_RESERVE_LIMIT` (dự trữ của mã > 500, chặn cả phiếu, `details.limit/current/incoming/remaining`), 409 `WH_RESERVE_NEEDS_PICK_LEVELS` (ô lấy hàng chưa đặt ngưỡng bổ sung), 409 `WH_RESERVE_NO_FREE_BIN` (khu dự trữ hết ô trống). **(AOFP-509)** 409 `WH_RESERVE_SKU_HAS_BIN` (mã đã có hàng ở ô dự trữ khác — mỗi mã 1 ô dự trữ; cũng chặn ở gán SKU vào ô, chuyển ô, sửa gán; `details.sku/reserveBinCode/quantity`). **(AOFP-481)** `supplier` (2–120) + `supplier_document_no` (3–60) **bắt buộc**; AI lỗi (`ocr_attempt_id`) → lưu + báo Admin, Store Owner ngay (`receipt_ai_unverified`) |
| 🔄 POST | restock / gán ô / `transfer` vào ô khu dự trữ | như cũ | **(AOFP-479)** Ô dự trữ: mỗi mã tối đa **500**, không xếp vượt (+30% không áp) → 409 `WH_RESERVE_LIMIT` |
| 🆕 POST | `/warehouse/warehouses/:warehouseId/replenishment/:assignmentId/confirm` | Admin, Warehouse | Bấm "Bổ sung": chuyển trên sổ từ ô dự trữ cùng mã (lô cũ trước) lên đầy ô lấy hàng. Trả `{ assignmentId, binCode, moved, quantityOnHand, transfers[] { fromAssignmentId, fromBinCode, quantity } }`. 409 `WH_NOTHING_TO_REPLENISH` |
| 🔄 GET | `/warehouse/warehouses/:warehouseId/replenishment-suggestions` | Admin, Warehouse, Store Owner | **(AOFP-484)** Thêm lý do (b): tổng tồn kệ lấy hàng của mã < số đang giữ cho đơn (chưa lấy) — kể cả ô chưa đặt ngưỡng. Mỗi dòng thêm `reasons[]` (`below_min` \| `short_for_orders`), `reservedForOrders`, `pickOnHand`; `minQuantity` có thể `null`; dòng `short_for_orders` xếp đầu. Thông báo `replenishment_needed` ghi "kệ còn X, đơn đang giữ Y" |
| 🔄 POST | `/warehouse/warehouses/:warehouseId/receipts` | Admin, Warehouse | **(AOFP-486)** Bỏ hỏi 409 `WH_RESERVE_HAS_SAME_SKU` ở phiếu nhập lô; `confirm_new_stock` bị bỏ qua. `.../restock` (Nhập thêm) vẫn hỏi |
| 🆕 GET | `/warehouse/warehouses/:warehouseId/reserve-stock` | Admin, Warehouse, Store Owner | Bảng khu dự trữ: `[{ assignmentId, binLocationId, binCode, masterSku, sellerSku, quantityOnHand, maxQuantity: 500, freeSpace, status: out\|low\|full\|ok }]` (`low` < 5) |
| 🆕 GET | `/warehouse/warehouse-locations/provinces` | Admin | 63 tỉnh/thành kiểu cũ `[{ code, name, fullName, abbr }]` (nguồn Tổng cục Thống kê, dữ liệu tĩnh trong BE) |
| 🆕 GET | `/warehouse/warehouse-locations/provinces/:provinceCode/districts` | Admin | `[{ code, fullName }]`; mã tỉnh sai → 400 `WH_INVALID_LOCATION` |
| 🆕 GET | `/warehouse/warehouse-locations/next-code?province_code=` | Admin | `{ warehouseCode: "WH-HCM-001", abbr }` — mã sẽ cấp (số lớn nhất + 1) |
| 🔄 POST | `/warehouse/warehouses` | Admin | **(AOFP-480)** Body `{ warehouse_name (2–120), province_code, district_code, address (số nhà/đường 5–255), warehouse_code? }`. Không gửi mã → BE sinh `WH-{viết tắt}-{nnn}`. Lỗi: 400 `WH_INVALID_LOCATION`, 400 `WH_WAREHOUSE_CODE_PROVINCE_MISMATCH`, 409 `WH_WAREHOUSE_CODE_IN_USE`. `address` lưu = đường + quận + tỉnh. Response thêm `provinceCode`, `districtCode`, `streetAddress` |
| 🔄 PATCH | `/warehouse/warehouses/:warehouseId` | Admin | Thêm `province_code` + `district_code` (gửi cả 2) → ghép lại địa chỉ |
| 🔄 POST | `/warehouse/warehouses/:warehouseId/zones` · `PATCH /warehouse/zones/:zoneId` | Admin | Tên khu 2–60, không toàn dấu cách |
| 🔄 POST | tạo kệ (`/warehouse/zones/:zoneId/racks`) | Admin | `aisle` chỉ **D1..D5**, `bay` **1..5** |
| 🔄 POST | `/receipt-ocr` | Admin, Warehouse | **(AOFP-481)** AI phân loại `is_delivery_slip`: ảnh không phải phiếu → 422 `WH_RECEIPT_OCR_NOT_A_SLIP` **không** kèm `ocrAttemptId` (không lưu phiếu bằng ảnh đó được). Là phiếu mà đọc thiếu → vẫn trả kết quả (có thể 0 dòng) |
| 🔄 POST | `/warehouse/warehouses/:warehouseId/receipts` | Admin, Warehouse | **(AOFP-483)** Luôn bắt đọc AI (bỏ phụ thuộc công tắc `require_receipt_ocr`): thiếu cả `ocr_scan_id` lẫn `ocr_attempt_id` → 400 `WH_RECEIPT_OCR_REQUIRED` |
| 🆕 GET | `/warehouse/warehouses/:warehouseId/receipts/:receiptId/actions` | Admin, Warehouse, Store Owner | `{ canApprove, canRequestRetake, canCancel, unitsOut, lines[] { lotId, sellerSku, masterSku, received, remaining } }` — `canCancel` = chưa có sản phẩm nào của phiếu rời ô |
| 🆕 POST | `/warehouse/warehouses/:warehouseId/receipts/:receiptId/approve` | Admin, Store Owner | Duyệt: bỏ cờ cần xem lại |
| 🆕 POST | `/warehouse/warehouses/:warehouseId/receipts/:receiptId/request-retake` | Admin, Store Owner | `{ note? }` — báo nhân viên lập phiếu chụp lại; tồn không đổi |
| 🆕 POST | `/warehouse/warehouses/:warehouseId/receipts/:receiptId/photos` | Admin, Warehouse | `{ document_photo_urls }` — ảnh mới cho phiếu đã bị yêu cầu chụp lại; chưa yêu cầu → 409 `WH_RECEIPT_RETAKE_NOT_REQUESTED` |
| 🆕 POST | `/warehouse/warehouses/:warehouseId/receipts/:receiptId/cancel` | Admin, Store Owner | `{ reason }` (5–500). Trừ đúng lô của phiếu (sổ kho `receipt_cancel`), phiếu `status: cancelled`, gỡ khoá số phiếu NCC + ảnh, tính lại giữ chỗ (nhóm thiếu → `stock_shortage`), báo nhân viên `receipt_cancelled`. Đã có sản phẩm rời ô → 409 `WH_RECEIPT_STOCK_ALREADY_OUT`; đã huỷ → 409 `WH_RECEIPT_CANCELLED` |

- Response phiếu nhập thêm `status`, `cancelledAt`, `cancelledBy`, `cancelReason`, `retakeRequestedAt`, `retakeNote`, `retakeSubmittedAt`, `previousPhotoUrls`; `warnings` thêm `RETAKE_REQUESTED`. `?flagged=true` bỏ phiếu đã huỷ, thêm phiếu chờ ảnh mới.
- Thông báo mới: `receipt_ai_unverified`, `receipt_retake_requested`, `receipt_photo_resubmitted`, `receipt_cancelled`. `replenishment_needed` ghi thêm "dự trữ có N".

## 39. 🆕 07/12/2026 (tối) — Sửa các tình huống kho bình thường bị xử lý sai (AOFP-442 – 447)

Rà lại 10.1 – 10.15 sau báo lỗi của Việt (1 dòng phiếu cất nhiều ô).

| Method | Route | Role | Thay đổi |
| ------ | ----- | ---- | -------- |
| 🔄 POST | `/warehouse/warehouses/:warehouseId/receipts` · nhập vật tư | như cũ | **(AOFP-442)** Nhiều dòng nhập **cùng mã** gắn chung 1 dòng phiếu (`ocr_line_index` giống nhau — chia 1 dòng phiếu ra nhiều ô) → so **tổng** với số trên phiếu. VD phiếu 45, cất 20/20/5 → khớp; 20/15/5 = 40 → lệch, cần 1 `mismatch_reason_code` cho cả nhóm (ghi ở dòng nào trong nhóm cũng được). Khác mã gắn chung → 400 `WH_RECEIPT_OCR_LINE_INVALID` như cũ. `ocrChecks[]` thêm `lineIndexes` (mọi dòng nhập của nhóm), `quantity` = tổng |
| 🔄 POST | `/packaging/boxes|bags|materials/:id/stock-in` · `/packaging-materials/:code/purchase` | Admin, Warehouse | **(AOFP-443)** Phiếu NCC nhiều dòng, nhập từng mã: kiểm trùng theo **NCC + số phiếu + mã vật tư** (`PKG_SUPPLIER_DOCUMENT_REUSED` chỉ khi cùng mã); ảnh phiếu đã dùng cho mã **khác** của cùng phiếu (cùng NCC + số) dùng lại được, không bị `WH_RECEIPT_PHOTO_REUSED` |
| 🔄 POST | `/warehouse/warehouses/:warehouseId/sku-bin-assignments/:assignmentId/adjust` | Admin, Warehouse | **(AOFP-444)** Kiểm kê tăng vượt sức chứa **không chặn nữa** (bỏ `WH_BIN_OVER_CAPACITY_LIMIT` / `_HARD` ở kiểm kê, kể cả hàng cứng): chưa xác nhận → 409 `WH_BIN_OVER_CAPACITY` (`details.capacity`, `current`, `incoming`, `after`); gửi lại `force: true` → lưu + báo Store Owner, Admin (`bin_over_capacity`, "Ô X vượt sức chứa sau kiểm kê (12/10)"). **(AOFP-445)** `stock_count_increased` chỉ báo ngay khi tăng **> 50**; tăng ít gộp vào thông báo tổng 18:00 (`receipt_review_summary`, thêm "N lần kiểm kê làm tồn tăng", tiêu đề "Tổng hợp kho hôm nay: …") |
| 🔄 POST | `/customer-auth/register` · `/storefront/orders/checkout` (AURELLE) | Khách | **(AOFP-446)** SĐT tự chuẩn hoá trước khi kiểm: bỏ dấu cách / chấm / gạch / ngoặc, `+84` / `84` đầu số → `0` (VD "+84 912 345 678" → "0912345678") |
| 🔄 GET | `/warehouse/warehouses` · `/warehouse/warehouses/:warehouseId` | Admin, Warehouse, **Store Owner** | **(AOFP-447)** Chủ cửa hàng chỉ xem (để mở phiếu nhập, cần bổ sung, tồn theo lô). Kho đã tắt trong danh sách vẫn chỉ Admin thấy; sửa / tạo / tắt kho vẫn chỉ Admin |

## 38. 🆕 07/12/2026 — Chặn nhập bậy mức cao: lý do chọn từ danh sách, ngày nhập lùi, kiểm kê, ô phải có sức chứa, vật tư, bắt buộc thử đọc AI (AOFP-430 – 436)

**Lý do chọn từ danh sách (AOFP-430).** Các ô lý do gõ tự do đổi thành **mã lý do** + ghi chú. Chọn `other` (Khác) thì ghi chú phải ≥ 10 ký tự **và** có ≥ 2 từ dài ≥ 2 chữ cái (VD "Thùng bị ướt 5 cái" qua; ".", "a b c d e", "aaaaaaaaaa" bị chặn — lỗi validate 400). Tên trường cũ (`mismatch_reason`, `partial_reason`, `no_photo_reason`) **không còn nhận** (400 "property should not exist"). Lưu xuống phiếu vẫn là chữ: nhãn, hoặc `Khác: <ghi chú>`.

| Trường (mã + ghi chú) | Dùng ở | Mã → nhãn |
| --- | --- | --- |
| `mismatch_reason_code` + `mismatch_reason_note` | dòng phiếu nhập (`lines[]`), nhập vật tư | `supplier_short` NCC giao thiếu · `supplier_over` NCC giao dư · `damaged_returned` Hàng hỏng lúc nhận, đã trả NCC · `slip_wrong` Phiếu NCC ghi sai · `ai_misread_quantity` AI đọc sai số trên phiếu · `other` Khác |
| `partial_reason_code` + `partial_reason_note` | phiếu nhập khớp một phần | `supplier_missing_item` NCC giao thiếu mã · `ai_missed_line` AI đọc thiếu dòng · `ai_extra_line` AI đọc thừa dòng · `other` Khác |
| `no_photo_reason_code` + `no_photo_reason_note` | Admin nhập thêm không ảnh | `opening_stock` Nhập tồn đầu kỳ · `slip_lost` Phiếu NCC bị mất · `other` Khác |
| `backdate_reason_code` + `backdate_reason_note` | Admin chọn ngày nhập cũ > 30 ngày | `opening_stock` Nhập tồn đầu kỳ · `late_entry` Nhập bù phiếu cũ · `slip_date` Sửa ngày theo phiếu NCC · `other` Khác |
| `document_no_mismatch_reason_code` + `document_no_mismatch_reason_note` | số phiếu gõ khác số AI đọc | `ai_misread_document_no` AI đọc sai số phiếu · `slip_wrong` Phiếu NCC ghi sai · `other` Khác |
| `note` khi `reason_code: other` | kiểm kê | (danh sách kiểm kê giữ nguyên) — ghi chú theo luật trên |

| Method | Route | Role | Thay đổi |
| ------ | ----- | ---- | -------- |
| 🔄 POST | `/warehouse/warehouses/:warehouseId/receipts` | Admin, Warehouse | Mã lý do như bảng trên. **Ngày nhập (AOFP-431):** `received_at` trước 00:00 giờ VN của (hôm nay − 30 ngày) → nhân viên: 400 **`WH_RECEIPT_DATE_TOO_OLD`** (`details.earliest`); Admin: phải gửi `backdate_reason_code`, thiếu → 400 **`WH_BACKDATE_REASON_REQUIRED`**. **Số phiếu (AOFP-436):** dưới 3 ký tự coi như không có số; số gõ khác số AI đọc → kiểm trùng **cả số trên ảnh** (đã nhập → 409 `WH_RECEIPT_DOCUMENT_REUSED`, `details.fromPhoto: true`, câu "Ảnh này là phiếu …, đã nhập ở phiếu PN-… ngày …"); cả 2 số chưa nhập → bắt `document_no_mismatch_reason_code`, thiếu → 400 **`WH_DOCUMENT_NO_MISMATCH_REASON_REQUIRED`**. **Bắt buộc thử đọc AI** (chỉ khi công tắc `require_receipt_ocr` bật): không có `ocr_scan_id` thì phải có `ocr_attempt_id` (lấy từ lỗi `/receipt-ocr`) — thiếu → 400 **`WH_RECEIPT_OCR_REQUIRED`**; mã của người khác / quá 30 phút / ảnh khác ảnh đã đọc → 400 **`WH_RECEIPT_OCR_ATTEMPT_INVALID`**; hợp lệ → lưu, phiếu `aiUnverified: true`. Ô chưa có sức chứa → 409 **`WH_BIN_CAPACITY_MISSING`**. Response thêm `backdateReason`, `aiUnverified`, `documentNoMismatchReason`, `reviewedAt`, `reviewedBy`; `warnings` thêm `AI_UNVERIFIED` |
| 🔄 GET | `/warehouse/warehouses/:warehouseId/receipts?flagged=true` | Admin, Warehouse, Store Owner | Thêm phiếu `aiUnverified`; **bỏ phiếu đã "Đã kiểm"** |
| 🆕 POST | `/warehouse/warehouses/:warehouseId/receipts/review` | Store Owner, Admin | "Đã kiểm" (không bắt buộc), nhiều phiếu một lần: `{ receipt_ids: string[] }` (1–200) → `{ reviewed }`. Phiếu đã kiểm / khác kho bỏ qua |
| 🔄 POST | `/warehouse/warehouses/:warehouseId/sku-bin-assignments/:assignmentId/restock` | Admin, Warehouse | `no_photo_reason` → `no_photo_reason_code` (+ `_note`); ngày nhập như phiếu nhập (+ `backdate_reason_code` / `_note`); ô chưa có sức chứa → 409 `WH_BIN_CAPACITY_MISSING` |
| 🔄 POST | `/warehouse/warehouses/:warehouseId/sku-bin-assignments/:assignmentId/adjust` | Admin, Warehouse | **Kiểm kê (AOFP-432):** `counted_quantity` tối đa **10.000**; thêm `force?`. Lý do phải khớp chiều lệch: `damaged`/`lost` phải **nhỏ hơn** tồn, `found` phải **lớn hơn** → sai: 400 **`WH_ADJUST_REASON_DIRECTION`** (`details.current`, `counted`). Tồn **tăng** → kiểm sức chứa như phiếu nhập (409 `WH_BIN_OVER_CAPACITY` hỏi xác nhận / `WH_BIN_OVER_CAPACITY_LIMIT` quá +30% / `WH_BIN_OVER_CAPACITY_HARD` hàng cứng) và báo Store Owner (`stock_count_increased`). Tồn **giảm** (AOFP-433) → tính lại giữ chỗ theo **tổng kho của mã**: tổng tồn < tổng đang giữ thì nhóm tạo trước giữ trước, nhóm thiếu gắn `stock_shortage` + 1 thông báo `stock_shortage` cho Store Owner ("Ô B-02 kiểm kê giảm 8 → 2: 2 nhóm đơn thiếu hàng (G1 thiếu 1, G2 thiếu 4)"). `other` → ghi chú theo luật mới |
| 🔄 POST | `/warehouse/zones/:zoneId/racks` | Admin | **(AOFP-434)** `capacity_per_cell` **bắt buộc** 1–100.000 (trước: bỏ trống = không giới hạn) |
| 🔄 PATCH | `/warehouse/bin-locations/:binId` | Admin | `capacity` **không nhận `null`** nữa (400 "Ô phải có sức chứa") |
| 🔄 GET | `/warehouse/warehouses/:warehouseId/bin-locations` · `/warehouse/zones/:zoneId/bin-locations` | như cũ | Thêm `?missing_capacity=true` = chỉ ô chưa có sức chứa (ô cũ đã tắt: gửi kèm `include_inactive=true`) |
| 🔄 POST | `.../receipts` · `.../restock` · `.../sku-bin-assignments` (kèm `initial_quantity` > 0) · `.../transfer` (ô đích) | như cũ | Ô chưa có sức chứa → 409 **`WH_BIN_CAPACITY_MISSING`** ("Admin cần điền sức chứa trước"). Nhập lại hàng hoàn và kiểm kê **không** bị chặn |
| 🔄 POST | `/packaging/boxes/:id/stock-in` · `/packaging/bags/:id/stock-in` · `/packaging/materials/:id/stock-in` · `/packaging-materials/:code/purchase` | Admin, Warehouse | **(AOFP-435)** Trần mỗi lần: thùng **2.000**, túi **5.000**, vật tư chèn **10.000** (route `purchase` áp theo loại → 400 **`PKG_INTAKE_QUANTITY_TOO_LARGE`**, `details.max`). `mismatch_reason_code` (+ `_note`). Thêm `supplier_document_no?` (≤ 60, **không bắt buộc**): cùng NCC + cùng số đã nhập vật tư → 409 **`PKG_SUPPLIER_DOCUMENT_REUSED`** (chỉ so trong vật tư; không kiểm số AI đọc) |
| 🔄 POST | `/receipt-ocr` | Admin, Warehouse Staff | Lỗi 503 `WH_RECEIPT_OCR_UNAVAILABLE` / 502 `WH_RECEIPT_OCR_FAILED` / 422 `WH_RECEIPT_OCR_NOT_A_SLIP` thêm **`details.ocrAttemptId`** (lần thử thất bại, dùng được 30 phút, đúng người, đúng ảnh) |
| 🔄 GET · PUT | `/ai-settings` | Admin | Thêm `require_receipt_ocr?: boolean` (PUT) / `requireReceiptOcr` (GET) — công tắc "bắt buộc thử đọc phiếu AI" cho phiếu nhập kho hàng bán, **mặc định tắt** |

- **Thông báo mới:** `stock_count_increased` (Store Owner — kiểm kê làm tồn tăng: ô, số cũ → mới, người làm), `receipt_review_summary` (Store Owner — **1 lần/ngày lúc 18:00 giờ VN**, chỉ khi có phiếu hôm nay chưa đối chiếu AI / số phiếu khác ảnh mà chưa ai "Đã kiểm"). Kiểm kê giảm làm thiếu hàng dùng lại `stock_shortage`.
- **Không có** việc chạy nền đọc lại ảnh; "Đã kiểm" không bắt buộc.

## 37. 🆕 07/12/2026 — Chặn nhập bậy: số đo sản phẩm, hạn hỏa tốc, danh mục thùng/túi, hãng bảng cước, cài đặt cân, độ dài ô chữ, tạo ô kiểu cũ, mức tối thiểu (AOFP-420 – 428)

| Method | Route | Role | Thay đổi |
| ------ | ----- | ---- | -------- |
| 🔄 PUT | `/product-master/:id/packaging-profile` | Admin, Warehouse | Số đo vượt **ngưỡng bất thường của loại hàng** → 422 `PM_UNUSUAL_MEASUREMENT` (`message` là câu hỏi lại; `details` = `{ productCategory, label, limits { maxSideCm, maxWeightKg }, given { lengthCm, widthCm, heightCm, weightKg }, exceeded[] }`). Người dùng xác nhận đúng → gửi lại kèm **`confirm_unusual_size: true`** thì lưu. Ngưỡng (mỗi chiều / cân): áo thun, sơ mi ≤ 50 cm / 1 kg; short ≤ 40 / 1; quần dài, váy ≤ 50 / 1,5; áo khoác ≤ 60 / 2,5; giày (hộp) ≤ 45 / 2,5; dép ≤ 40 / 1,5; túi ≤ 60 / 3; phụ kiện ≤ 40 / 1; `other` không có ngưỡng riêng. Độ dày bỏ trống (quần áo tính từ GSM) thì không xét chiều cao |
| 🔄 POST · PATCH | `/master-skus` · `/master-skus/:code` | Admin | `weight_kg` tối đa **100** kg (trước 200) |
| 🔄 PATCH | `/order-groups/:id/priority` | Store Owner, Admin | `deadline_hours` 1–**24** (lỗi 400 "Hạn đóng gói hỏa tốc tối đa 24 giờ") |
| 🔄 POST · PATCH | `/packaging/boxes` · `/packaging/boxes/:id` | Admin | `price_vnd` ≤ 1.000.000; `tare_g` ≤ 5.000; `max_load_g` ≤ 50.000; `storage_location` ≤ 100 ký tự. Tải tối đa ≤ cân vỏ → 400 **`PKG_BOX_LOAD_NOT_ABOVE_TARE`** (`details.tareG`, `maxLoadG`; khi sửa chỉ kiểm nếu lần sửa đụng `tare_g` / `max_load_g`) |
| 🔄 POST · PATCH | `/packaging/bags` · `/packaging/bags/:id` | Admin | `price_vnd` ≤ 1.000.000 |
| 🔄 POST · PATCH | `/packaging/materials` · `/packaging/materials/:id` | Admin | `price_vnd_per_unit` ≤ 100.000; `weight_g_per_unit` ≤ 1.000; `storage_location` ≤ 100 ký tự |
| 🔄 POST | `/packaging/boxes/:id/stock-in` · `/packaging/bags/:id/stock-in` · `/packaging/materials/:id/stock-in` | Admin, Warehouse | `note` ≤ 500 ký tự |
| 🔄 POST | `/shipping/carriers` | Admin | **Đã khoá:** luôn trả 410 **`SHIP_TABLE_CARRIER_RETIRED`** — bỏ hãng bảng cước tự nhập. GHN, Ahamove thêm bằng `scripts/seed-ghn-carrier.ts`, `seed-ahamove-carrier.ts`. GET/PATCH giữ nguyên |
| 🔄 PUT | `/packing/settings` | Store Owner, Admin | `abnormal_weight_threshold` 0,01–**0,5**; `weight_tolerance_min_g` 0–**500**; `max_parcels_per_order` 1–**20** (`null` = không giới hạn). Bản đã lưu trước đó vượt trần **vẫn nằm trong DB**, nhưng GET và lúc cân **trả / dùng giá trị đã áp trần** (VD lưu 1 → dùng 0,5) |
| 🔄 POST · PATCH | `/users` · `/users/:id` | Admin | `name` ≤ 100 ký tự |
| 🔄 POST | `/warehouse/warehouses/:warehouseId/zones` | Admin | `description` ≤ 500 ký tự (khớp PATCH) |
| 🔄 POST | `/order-groups/:id/fulfillment/report-missing` | Warehouse | `note` ≤ 500 ký tự |
| 🔄 POST | `/customer-auth/register` (AURELLE) | Khách | `name` ≤ 100; `phone` không bắt buộc (bỏ trống / `""` = không có), có thì phải `^0\d{9}$` |
| 🔄 POST | `/storefront/orders/checkout` (AURELLE) | Khách | `customer_note` ≤ 500; `shipping_address.province` ≤ 100, `ward` ≤ 120 |
| 🔄 POST | `/warehouse/zones/:zoneId/bin-locations/generate` | Admin | **Đã khoá (AOFP-427):** luôn trả 410 **`WH_LEGACY_BIN_GENERATE_RETIRED`**, không tạo ô nào. Tạo ô bằng `POST /warehouse/zones/:zoneId/racks` (khu `KA..KZ`). Ô, khu đang có không bị đổi. `WH_ZONE_V2_USE_RACKS` không còn trả |
| 🔄 PATCH | `/warehouse/warehouses/:warehouseId/sku-bin-assignments/:assignmentId/min-quantity` | Admin | (AOFP-428) Gửi số (khác `null`): ô thuộc khu dự trữ → 409 **`WH_MIN_IN_RESERVE_ZONE`**; ô chưa có sức chứa → 409 **`WH_MIN_NEEDS_CAPACITY`**; mức ≥ sức chứa → 400 **`WH_MIN_NOT_BELOW_CAPACITY`** (`details.capacity`, `minQuantity`). Gửi `null` (bỏ mức) luôn được |
| 🔄 PATCH | `/warehouse/bin-locations/:binId` | Admin | (AOFP-428) `capacity` mới ≤ mức tối thiểu đang đặt trong ô → 409 **`WH_CAPACITY_NOT_ABOVE_MIN`** (`details.minLevels[] { assignmentId, sku, minQuantity }`) — hạ / bỏ mức trước |
| 🔄 PATCH | `/warehouse/zones/:zoneId` | Admin | (AOFP-428) `zone_type: "reserve"` khi ô trong khu còn đặt mức tối thiểu → 409 **`WH_ZONE_HAS_MIN_LEVELS`** (`details.binCodes[]`) — bỏ mức ở các ô đó trước |

## 36. 🆕 06/12/2026 — Kho: số phiếu NCC, trần sức chứa, chia lô nhiều ô, khu dự trữ, 1 kho hoạt động

| Method | Route | Role | Mô tả |
| ------ | ----- | ---- | ----- |
| 🔄 POST | `/warehouse/warehouses/:warehouseId/receipts` | Admin, Warehouse | Thêm `supplier_document_no?` (≤ 60, số phiếu in trên phiếu NCC; bỏ trống = lấy số AI đọc), `confirm_new_stock?`. Mỗi dòng thêm `assign_if_missing?` (SKU chưa gán vào ô → tự gán trong cùng lần lưu) + `confirm_other_bin?`. `quantity` mỗi dòng tối đa **10.000**. Response thêm `supplierDocumentNo`, `documentNoMissing`, `documentNoMismatch`, `overCapacityBins[]`, `warnings[]` (`DOCUMENT_NO_MISSING` / `DOCUMENT_NO_MISMATCH` / `OVER_CAPACITY`), `ocr.documentNo` |
| 🔄 GET | `/warehouse/warehouses/:warehouseId/receipts?flagged=true` | Admin, Warehouse, Store Owner | Chỉ phiếu cần xem lại: thiếu số phiếu NCC, số phiếu khác ảnh, xếp vượt sức chứa |
| 🔄 POST | `/warehouse/warehouses/:warehouseId/sku-bin-assignments/:assignmentId/restock` | Admin, Warehouse | Thêm `supplier?`, `supplier_document_no?`, `confirm_new_stock?`; `quantity` ≤ 10.000 |
| 🔄 POST | `/receipt-ocr` | Admin, Warehouse Staff | Response thêm `documentNo` (số phiếu AI đọc, có thể `null`) |
| 🆕 GET | `/warehouse/warehouses/:warehouseId/putaway-suggestions?platform&shop_id&seller_sku&quantity` | Admin, Warehouse | Chia 1 mã hàng (lô lớn) vào các ô còn chỗ. **10/12 (AOFP-507):** khu lấy hàng trước, phần dư mới sang khu dự trữ; khu dự trữ nhận tối đa 500 − số mã đang có ở khu dự trữ. **AOFP-509:** mỗi mã chỉ 1 ô dự trữ → chỉ gợi ý ô dự trữ mã đang có (đầy thì không gợi ý ô khác), chưa có thì 1 ô dự trữ trống. Trong mỗi khu: ô đang chứa đúng mã → ô trống đúng danh mục → ô trống chưa đặt danh mục. Không gợi ý ô chứa mã khác, không xếp vượt. Trả `{ masterSku, categoryCode, quantity, allocated, shortfall, reserveLimit, reserveHeld, reserveCapped, allocations[] { binLocationId, binCode, zoneId, assignmentId \| null, currentQuantity, capacity, freeCapacity, quantity, matchesCategory, inReserve } }` |
| 🆕 GET | `/warehouse/warehouses/:warehouseId/replenishment-suggestions` | Admin, Warehouse, Store Owner | Ô khu lấy hàng có `min_quantity` mà tồn ≤ mức đó, gấp nhất trước: `{ assignmentId, binLocationId, binCode, masterSku, sellerSku, quantityOnHand, minQuantity, targetQuantity, suggestedQuantity, reserveAvailable, sources[] { assignmentId, binLocationId, binCode, quantityOnHand, quantity } }`. Thực hiện bằng `POST .../sku-bin-assignments/{sources[].assignmentId}/transfer` với `to_bin_location_id = binLocationId` |
| 🆕 PATCH | `/warehouse/warehouses/:warehouseId/sku-bin-assignments/:assignmentId/min-quantity` | Admin | Body `{ min_quantity: number \| null }` (0–100.000, `null` = thôi theo dõi). Dòng tồn trả thêm `minQuantity` |
| 🔄 POST · PATCH | `/warehouse/warehouses/:warehouseId/zones` · `/warehouse/zones/:zoneId` | Admin | Thêm `zone_type?`: `pick` (khu lấy hàng, mặc định) \| `reserve` (khu dự trữ). Khu trả thêm `zoneType` (khu cũ = `pick`) |
| 🔄 POST | `/warehouse/warehouses` | Admin | Đang có kho hoạt động → kho mới tạo ở trạng thái **tắt** (`isActive: false`) |
| 🔄 POST | `/warehouse/warehouses/:warehouseId/reactivate` | Admin | Kho khác đang hoạt động → 409 `WH_ANOTHER_WAREHOUSE_ACTIVE` (mỗi lúc chỉ 1 kho) |
| 🔄 DELETE | `/warehouse/warehouses/:warehouseId` | Admin | Thêm chặn 409 `WH_HAS_OPEN_GROUPS` khi còn nhóm đơn chưa xuất kho ở kho này |

- **Luật mới:** hàng mềm xếp vượt sức chứa ô tối đa **+30%** (đã xác nhận `force`); hàng cứng vẫn chặn như AOFP-368. Phiếu nhập xếp vượt → báo Store Owner + Admin (`bin_over_capacity`). Ô lấy hàng xuống ≤ mức tối thiểu mà khu dự trữ còn hàng → báo Warehouse Staff (`replenishment_needed`, mỗi ô 1 lần tới khi tồn lên lại). Danh sách lấy hàng ưu tiên ô khu lấy hàng trước ô khu dự trữ. Hàng hoàn về kho không bị trần 30%.
- **Mã lỗi mới:** `WH_RECEIPT_DOCUMENT_REUSED` (409 — cùng NCC + cùng số phiếu đã nhập; `details.existingReceiptCode`), `WH_BIN_OVER_CAPACITY_LIMIT` (409 — quá sức chứa + 30%, force không qua; `details.maxWithForce`, `remainingWithForce`), `WH_RESERVE_HAS_SAME_SKU` (409 — nhập vào ô lấy hàng mà khu dự trữ còn cùng mã; `details.reserveBins[]`; gửi `confirm_new_stock: true` nếu đúng là hàng mới), `WH_ANOTHER_WAREHOUSE_ACTIVE` (409), `WH_HAS_OPEN_GROUPS` (409). `WH_BIN_OVER_CAPACITY` thêm `details.maxWithForce`. `WH_RECEIPT_LINE_NOT_ASSIGNED` vẫn trả khi dòng không gửi `assign_if_missing`.
- **Ảnh minh chứng (`optipack/proof`):** ảnh tải lên mà quá 7 ngày không gắn vào thao tác nào (niêm phong, món lỗi, sự kiện vận đơn, kiểm hàng hoàn) bị BE xoá khỏi Cloudinary, giống ảnh phiếu NCC (AOFP-400). Không đổi API.

## 35. 🆕 13/11/2026 — Cấu hình AI trên web (`/ai-settings`, chỉ Admin)

Admin chọn nhà cung cấp AI, nhập API key và chọn model ở trang **Cài đặt đóng gói & AI**, không cần sửa `.env`. Một kết nối dùng chung cho 3 việc: viết hướng dẫn đóng gói, dịch quy tắc gộp đơn, đọc ảnh phiếu NCC. Chưa lưu key trên web → dùng biến `AI_*` trong `.env` như cũ.

| Method | Route | Role | Ghi chú |
|---|---|---|---|
| GET | `/ai-settings` | Admin | `{ settings: { provider, baseUrl, model, visionModel, timeoutMs, hasApiKey, apiKeyLast4, source, presets[], updatedAt } }`. `source`: `db` (nhập trên web) · `env` (.env server) · `none` (AI tắt). **Không bao giờ trả key**, chỉ 4 ký tự cuối. `presets[]`: `{ key, label, baseUrl, defaultModel, defaultVisionModel, keyUrl }` cho `groq`, `openai`, `gemini`, `openrouter`, `custom` |
| PUT | `/ai-settings` | Admin | Body (đều tùy chọn): `provider`, `base_url` (bắt buộc với `custom`), `model`, `vision_model` (`null` = dùng `model`), `api_key` (không gửi = giữ, `null` = xoá → quay về .env), `timeout_ms` (3000–120000). Đổi `provider` mà không gửi URL/model → điền mặc định của nhà cung cấp. Lỗi 400 `AI_BASE_URL_REQUIRED`, `AI_MODEL_REQUIRED`. Key lưu mã hoá AES-256-GCM (`TOKEN_ENCRYPTION_KEY`) |
| POST | `/ai-settings/test` | Admin | Body `{ provider?, base_url?, model?, api_key? }` — giá trị đang nhập, chưa lưu; `api_key` trống = dùng key đã lưu/.env. Gọi `GET {baseUrl}/models`. Trả 200 `{ result: { ok, latencyMs, models[], modelFound, error } }` kể cả khi thất bại (`ok: false`, `error` tiếng Việt). Không có key nào → 400 `AI_KEY_MISSING` |
| POST | `/ai-settings/reveal-key` | Admin | Body `{ password }` — mật khẩu tài khoản đang đăng nhập. Trả 200 `{ key: { apiKey, source: 'db'\|'env' } }` (key thật, lấy từ web hoặc `.env`). Sai mật khẩu → 400 `AI_REVEAL_PASSWORD_INVALID` (400 chứ không 401 để FE không tự đăng xuất); tài khoản Google chưa đặt mật khẩu → 400 `AI_REVEAL_PASSWORD_NOT_SET`; không có key → 404 `AI_KEY_MISSING`; quá 5 lần/phút → 429. Mọi lần thử ghi Lịch sử thao tác (`ai_settings.key_revealed` / `ai_settings.key_reveal_failed`, chỉ lưu 4 ký tự cuối). FE hiện key 60 giây rồi tự ẩn |
| 🆕 GET · PUT | `/ai-settings` (22/12, AOFP-765) | Admin | GET thêm `tasks[]`: `{ task, temperature, maxTokens, machineRead, defaultTemperature, defaultMaxTokens, customized }` cho 5 việc `packing_guide` (mặc định 0,3), `choice_explanation` (0,2), `consolidation_rule`, `model_prompt`, `receipt_ocr` (0, `machineRead: true`). `maxTokens: null` = không gửi. PUT nhận `tasks?: [{ task, temperature (0–1), max_tokens (null hoặc 200–8000) }]`; việc không gửi giữ nguyên, gửi đúng số mặc định = quay về mặc định. Đọc phiếu với Groq vẫn kẹp `max_tokens` ≤ 950. **26/12 (AOFP-791) — bỏ khoá cứng:** trường `locked` đổi tên thành `machineRead` (việc trả kết quả cho máy đọc, mặc định 0); mọi việc nhận `temperature` 0–1, kể cả `receipt_ocr`; bỏ mã lỗi `AI_TASK_TEMPERATURE_LOCKED`. Nút khoá trên web chỉ là chốt chống kéo nhầm ở giao diện, BE không lưu trạng thái khoá |
| 🆕 POST | `/ai-settings/temperature-demo` (26/12, AOFP-837) | Admin | Minh hoạ tác dụng của temperature: BE hỏi nhà cung cấp cùng một câu ngắn 3 lần ở `temperature: 0` và 3 lần ở `1` (không body, không lưu gì). Trả `{ result: { ok, prompt, runs: [{ temperature, outputs: string[] }], error } }`; một lượt lỗi (thường 429) → `ok: false`, `runs: []`. Giới hạn 6 lần/phút. Chưa có key → 400 `AI_KEY_MISSING` |
| 🆕 POST | `/ai-settings/tasks/:task/try` (22/12, AOFP-765) | Admin | Body `{ temperature, max_tokens? }` — chạy 1 ca mẫu của việc đó với tham số đang nhập, **không lưu**. Ca mẫu dùng đúng system prompt + khung JSON (`response_format` json_schema, 400 thì lùi `json_object`) của việc thật, dữ liệu đầu vào cố định (25/12); `content` là chuỗi JSON thô AI trả. Trả 200 `{ result: { ok, latencyMs, content, finishReason, promptTokens, completionTokens, error } }` (`finishReason: 'length'` = bị cắt vì max_tokens). `receipt_ocr` → 400 `AI_TASK_TRY_UNSUPPORTED`; chưa có key → 400 `AI_KEY_MISSING`; tối đa 10 lần/phút |

Cache cấu hình 30 giây mỗi pod. `GET /packing/settings` không đổi; `PackingSettingsForm` đã gỡ khỏi trang Báo cáo — chỉnh quy tắc ở `/app/packaging-rules`. 13/11: gỡ trang Admin "Chốt kế hoạch đóng gói" (`/app/admin/packing-plans` chuyển sang `/app/packing`) vì BE tự tính và tự giao người đóng, không có bước Admin chốt (xem `INTEGRATION_GUIDE_PACKING.md`).

## 34. 🆕 12/11/2026 — Phân quyền trang cấu hình được (`/role-permissions`)

Admin bật/tắt từng **trang** cho mỗi vai trò (trừ Admin — luôn toàn quyền). Tắt trang thì FE ẩn menu + chặn route **và** BE trả 403 `AUTH_FORBIDDEN_ROLE` cho API của trang đó.

| Method | Route | Role | Mô tả |
| ------ | ----- | ---- | ----- |
| 🆕 GET | `/role-permissions/me` | Mọi user đã đăng nhập | `{ role, features: string[] }` — trang role mình được vào (Admin: tất cả). FE gọi 1 lần sau đăng nhập để dựng menu + chặn route |
| 🆕 GET | `/role-permissions` | Admin | `{ features, roles, matrix, defaults }` — `matrix`/`defaults` dạng `{ "<role số>": string[] }` cho 4 role cấu hình được (0–3) |
| 🆕 PUT | `/role-permissions/:role` | Admin | Body `{ features: string[] }` = **danh sách đầy đủ** trang bật cho role (không phải phần thêm). Trả lại như GET. `:role = 4` (Admin) → 403 `AUTH_FORBIDDEN`; role không tồn tại → 400 `AUTH_ROLE_INVALID`; trang lạ → 400 `VALIDATION_ERROR` |

- **Trang (`features`)**: `dashboard` (/app), `orders`, `order_groups`, `returns`, `order_sync`, `picking` (/app/warehouse), `inventory`, `packing`, `shipping`, `packaging_rules`, `packaging_materials`, `staff`, `analytics`, `history`. Hồ sơ cá nhân luôn vào được; `/app/admin/*` chỉ Admin.
- **Mặc định** (role chưa có bản ghi = đúng quyền trước 12/11): Store Owner = dashboard, orders, order_groups, returns, order_sync, packaging_rules, packaging_materials, staff, analytics, history · Nhân viên kho = picking, inventory, packaging_materials, history · Nhân viên đóng gói = packing, packaging_materials, history · Điều phối vận chuyển = shipping, history.
- **API theo trang (BE)**: controller gắn `@Features(...)`; `RolesGuard` tự suy mỗi endpoint thuộc trang nào từ `@Roles` cũ, nên với ma trận mặc định quyền API **không đổi**. Bật trang X cho role R = R gọi được đúng những endpoint mà role mặc định của X gọi được. Endpoint chỉ Admin không mở được bằng bật trang. Ngoại lệ còn theo `@Roles` cứng: `GET /history/export` (chỉ Store Owner).
- 🔄 **Admin qua mọi `@Roles`** (trước đây chỉ qua nếu route liệt kê Admin — thực tế route nào cũng có).
- Đổi quyền có hiệu lực ở API trong ≤ 30 giây (cache từng máy chủ); FE của nhân viên đang mở nhận menu mới khi tải lại trang. Mỗi lần lưu ghi 1 dòng sổ hoạt động `role_permissions.updated` (loại `auth`).

## 33. 🆕 11/11/2026 — Phiếu nhà cung cấp: ảnh minh chứng + AI đọc phiếu đối chiếu số lượng

| Method | Route | Role | Mô tả |
| ------ | ----- | ---- | ----- |
| 🔄 POST | `/proof-photos?purpose=receipt` | như mục 30 | Tải 1–3 ảnh **phiếu nhập / phiếu giao hàng của NCC**, lưu thư mục riêng `optipack/receipts`. 🆕 16/11: nhận thêm **file PDF** (lưu trang đầu thành ảnh JPG; ảnh bằng chứng vẫn chỉ nhận ảnh). Không gửi `purpose` = ảnh bằng chứng như cũ. `purpose` khác `proof`/`receipt` → 400 `PROOF_PHOTO_INVALID_PURPOSE` |
| 🆕 POST | `/receipt-ocr` | Admin, Warehouse Staff | Body `{ photo_urls: string[] }` (1–3 URL từ dòng trên, nhiều ảnh = nhiều trang 1 phiếu). AI (Groq vision, `AI_VISION_MODEL`) đọc phiếu → `{ scanId, model, supplier, documentDate, lines: [{ index, text, code, quantity, unit }] }`. **Không cộng tồn.** Kết quả giữ 7 ngày |
| 🔄 POST | `/warehouse/warehouses/:warehouseId/receipts` | Admin, Warehouse Staff | Thêm **bắt buộc** `document_photo_urls` (1–3 URL ảnh phiếu). Tuỳ chọn `ocr_scan_id` + mỗi dòng `ocr_line_index` (dòng số mấy trên phiếu, = `lines[].index`) và `mismatch_reason` (≤ 300, **bắt buộc khi `quantity` khác số trên phiếu**) |
| 🔄 GET | `/warehouse/warehouses/:warehouseId/receipts?ocr_status=` | Admin, Warehouse Staff, Store Owner | Lọc `matched` / `mismatch` / `not_checked`. Mỗi phiếu (danh sách + chi tiết) thêm `documentPhotoUrls`, `photoSuspect` (AOFP-311), `ocrStatus`, `ocr { model, readAt, supplier, documentDate, lines[] } \| null`, `ocrChecks[] { lineIndex, label, ocrLineIndex, ocrText, ocrQuantity, quantity, mismatchReason }` |
| 🔄 POST | `/packaging/boxes/:id/stock-in`, `/packaging/materials/:id/stock-in`, `/packaging/bags/:id/stock-in`, `/packaging-materials/:code/purchase` | Admin, Warehouse Staff | Thêm **bắt buộc** `document_photo_urls`; tuỳ chọn `supplier`, `ocr_scan_id`, `ocr_line_index`, `mismatch_reason` (cùng luật như phiếu nhập, 1 lần nhập = 1 dòng phiếu) |
| 🔄 GET | `/packaging/boxes/:id/movements`, `/packaging/materials/:id/movements`, `/packaging-materials/movements?ocr_status=` | như cũ | Mỗi dòng sổ thêm `documentPhotoUrls`, `supplier`, `ocrStatus` (`null` với dòng không phải nhập NCC), `ocrText`, `ocrQuantity`, `mismatchReason`, `photoSuspect` (AOFP-311) |

- **Luồng:** chụp/chọn ảnh → `POST /proof-photos?purpose=receipt` → `POST /receipt-ocr` → FE điền sẵn số theo phiếu, nhân viên đếm thật và sửa → lưu kèm `ocr_scan_id` + `ocr_line_index`. BE tự lấy số trên phiếu từ `ocr_scan_id` (client không tự khai số OCR) và kiểm ảnh đã đọc nằm trong `document_photo_urls`.
- **Lệch không chặn** (NCC giao thiếu / hàng lỗi là chuyện thường): bắt `mismatch_reason`, tồn cộng **đúng số nhân viên nhập**, phiếu `ocrStatus = mismatch`, gửi thông báo in-app `stock_receipt_mismatch` (warning, không push) cho **Store Owner + Admin** (`related_entity_type`: `stock_receipt` → id phiếu, hoặc `packaging_material` → mã vật tư).
- **AI lỗi / hết hạn mức / chưa có key:** `/receipt-ocr` trả lỗi, vẫn lưu được không kèm `ocr_scan_id` → `ocrStatus = not_checked` ("Chưa đối chiếu"). Không gắn dòng nào với phiếu cũng là `not_checked`.
- **Không bắt ảnh:** nhập lại hàng hoàn, kiểm kê, chuyển ô, script seed. (🔄 19/11, AOFP-328: `restock` và gán ô kèm tồn ban đầu **đã bắt ảnh** — xem dưới.) Phiếu / dòng sổ cũ: `documentPhotoUrls: []`, `ocrStatus: not_checked` (phiếu kho) hoặc `null` (sổ vật tư).
- **Mã lỗi mới:** `WH_RECEIPT_PHOTO_REQUIRED` (400 — phiếu nhập kho thiếu ảnh), `PKG_PURCHASE_PHOTO_REQUIRED` (400 — nhập vật tư thiếu ảnh), `WH_RECEIPT_OCR_UNAVAILABLE` (503 — chưa có `AI_API_KEY`), `WH_RECEIPT_OCR_FAILED` (502 — AI lỗi / trả sai), `WH_RECEIPT_OCR_SCAN_INVALID` (400 — `ocr_scan_id` sai/hết hạn hoặc ảnh đã đọc không thuộc phiếu), `WH_RECEIPT_OCR_LINE_INVALID` (400 — `ocr_line_index` ngoài phạm vi, 2 dòng trùng 1 dòng phiếu, hoặc thiếu `ocr_scan_id`; `details.kind`), `WH_RECEIPT_MISMATCH_REASON_REQUIRED` (400 — `details: { index, ocrQuantity, quantity }`), `PKG_INVALID_QUERY` (400 — `ocr_status` sai).
- **AOFP-311 — ảnh phiếu dùng lại + nhập mù:**
  - Mỗi ảnh phiếu chỉ gắn được **1 lần nhập** (phiếu nhập kho hoặc nhập vật tư NCC). Cùng URL, hoặc tải lại đúng file đó (md5 trùng) → `WH_RECEIPT_PHOTO_REUSED` (409, `details: { url, usedBy: { kind, ref, at } }`), không cộng tồn.
  - Ảnh **rất giống** ảnh đã dùng (pHash Cloudinary cách ≤ 5 bit — VD chụp lại phiếu cũ) → **không chặn**, lưu `photoSuspect: true` và gửi thông báo cho Store Owner + Admin.
  - `POST /receipt-ocr`: ảnh không phải phiếu (0 dòng hàng, hoặc không đọc được cả NCC lẫn ngày) → `WH_RECEIPT_OCR_NOT_A_SLIP` (422).
  - **Nhập mù:** web / app **không** điền số trên phiếu vào ô số lượng, không hiện số phiếu trong danh sách chọn dòng; chỉ hiện bảng Theo phiếu – Đã nhập – Lệch sau khi nhân viên đã nhập số.
- **🔄 19/11/2026 (AOFP-328) — bắt ảnh ở mọi đường cộng tồn, chống trùng phiếu, khớp một phần:**
  - `POST .../sku-bin-assignments/:assignmentId/restock`: body thêm `document_photo_urls?` (như phiếu nhập) và `no_photo_reason?` (≤ 300). Thiếu ảnh → Warehouse Staff 400 `WH_RECEIPT_PHOTO_REQUIRED`; **chỉ Admin** nhập không ảnh được và phải gửi `no_photo_reason` (thiếu → 400 `WH_NO_PHOTO_REASON_REQUIRED`). Ảnh dùng lại → 409 `WH_RECEIPT_PHOTO_REUSED` như phiếu nhập. Phiếu 1 dòng sinh ra lưu `document_photo_urls` / `no_photo_reason`.
  - `POST .../sku-bin-assignments` (Admin): `initial_quantity > 0` phải kèm `document_photo_urls` (thiếu → 400 `WH_RECEIPT_PHOTO_REQUIRED`). Web đã bỏ ô "Tồn ban đầu" — gán xong thì Lập phiếu nhập.
  - `POST .../receipts`: thêm `client_event_id?` (≤ 100) — gửi lại cùng mã trả **phiếu cũ**, tồn không cộng lần 2 (unique index `stock_receipts.client_event_id`). Thêm `partial_reason?` (≤ 300): phiếu có `ocr_scan_id` mà còn dòng phiếu NCC chưa gắn, hoặc có dòng nhập không gắn dòng phiếu → **bắt buộc**, thiếu → 400 `WH_RECEIPT_PARTIAL_REASON_REQUIRED` (`details: { extraOcrLines[], unlinkedLines[] }`, chỉ số 0-based); có lý do → `ocrStatus = partial` (`mismatch` vẫn ưu tiên khi có dòng lệch số). Phiếu lưu `ocr_extra_line_indexes`, `ocr_partial_reason`.
  - `ocr_status` / `?ocr_status=` nhận thêm `partial`. Mỗi `ocrChecks[]` (và dòng sổ vật tư) thêm `code_mismatch` — mã in trên phiếu khác SKU đã nhập (so bỏ hoa/thường, ký tự ngăn cách); chỉ cảnh báo, không chặn. Nhập vật tư (1 mã/lần) **không** xét khớp một phần.
  - Ô đã tắt: `restock` và `receipts` → 409 `WH_BIN_INACTIVE` (chuyển ô / hàng hoàn đã chặn từ trước).
- **Cấu hình:** `CLOUDINARY_*` (như mục 30 — thiếu thì **không nhập kho / nhập vật tư được** vì ảnh bắt buộc), `AI_API_KEY`, `AI_VISION_MODEL` (mặc định `qwen/qwen3.8-27b`).

## 32. 🆕 11/11/2026 — Đăng nhập Google trên app mobile

| Method | Route | Role | Mô tả |
| ------ | ----- | ---- | ----- |
| 🆕 POST | `/auth/google/mobile` | Công khai (10 lần/phút) | Body `{ id_token }` — Google ID token app lấy bằng `google_sign_in` với `serverClientId` = `GOOGLE_CLIENT_ID` (client **Web** của BE). BE kiểm token qua Google `tokeninfo` (chữ ký, hạn), `aud` phải là `GOOGLE_CLIENT_ID` (hoặc 1 giá trị trong `GOOGLE_EXTRA_AUDIENCES`), `iss` là Google. Áp đúng luật đăng nhập Google của web: chỉ tài khoản **đã có** (không tự đăng ký), chặn vô hiệu hoá / quá hạn đổi mật khẩu tạm; tài khoản bật MFA trả `mfa_required` + `mfa_challenge` (19/11, AOFP-333). Response **cùng dạng `POST /auth/login`**: `{ access_token, refresh_token, must_change_password, role }` |
| 🔄 POST | `/auth/logout` | Đã đăng nhập | Body `{ refresh_token, push_token? }` — 🆕 `push_token` (FCM token của máy) → BE gỡ máy khỏi danh sách nhận push của người gọi |

- **Mã lỗi `/auth/google/mobile`:** `AUTH_GOOGLE_ID_TOKEN_INVALID` (401 — token sai / hết hạn / của app khác), `AUTH_GOOGLE_ACCOUNT_NOT_REGISTERED` (401 — email chưa có tài khoản, liên hệ Admin), `AUTH_GOOGLE_EMAIL_NOT_VERIFIED` (401), `AUTH_ACCOUNT_INACTIVE` (401), `AUTH_PASSWORD_DEADLINE_LOCKED` (403), `AUTH_GOOGLE_AUTH_FAILED` (401 — không gọi được Google).
- Luồng web cũ `GET /auth/google` → `/auth/google/callback` giữ nguyên.

## 31. 🆕 10/11/2026 (tối) — Push thông báo tới app mobile (FCM)

| Method | Route | Role | Mô tả |
| ------ | ----- | ---- | ----- |
| 🆕 POST | `/notifications/devices` | Bất kỳ (đã đăng nhập) | Body `{ token, platform: 'android' \| 'ios', app_version? }`. Gửi sau khi đăng nhập và mỗi khi Firebase đổi token. Cùng token gửi lại = cập nhật; máy đăng nhập tài khoản khác → token chuyển sang người mới. Tối đa 10 máy / người (quá thì bỏ máy lâu không mở nhất). Response `{ registered: true, push_enabled }` (`push_enabled: false` = server chưa cấu hình FCM) |
| 🆕 DELETE | `/notifications/devices/:token` | Bất kỳ | Gỡ máy khi đăng xuất. Chỉ gỡ được token của chính mình. Response `{ removed }` |

- **Gửi khi nào:** cùng lúc với thông báo in-app (`notify()`), chỉ với loại **phải làm ngay hoặc có hạn chót**: `missing_item`, `return_to_shelf`, `sla_warning`, `stock_shortage`, `picking_assigned`, `packing_assigned`, `pending_approval`, `packing_parcel_held`, `packing_issue`, `unpack_required`, `packing_blocked`, `delivery_failed`, `delivery_overdue`, `sla_breach`, `cancel_confirmation_required`, `marketplace_confirm_required`, `connection_lost`, `return_requested`, `group_auto_canceled` (chỉ khi gửi đích danh nhân viên đang làm nhóm), `mfa_disabled`. Loại khác chỉ hiện trong chuông. Gửi tới mọi máy của người nhận (đích danh) hoặc của mọi người đang hoạt động thuộc role.
- **Nội dung push:** `notification.title` / `notification.body` (cắt 100 / 240 ký tự), `data` (chuỗi): `notification_id`, `type`, `severity`, `related_entity_type`, `related_entity_id` (rỗng nếu không có). Android `priority` HIGH khi `severity` là `warning` / `critical`, kênh `channel_id: optipack_alerts`.
- **Token chết:** FCM trả `UNREGISTERED` / `INVALID_ARGUMENT` → BE tự xoá token. Lỗi tạm (5xx, 429) giữ token.
- **🆕 `picking_assigned`:** nhân viên kho được giao lấy hàng 1 nhóm (tự động hoặc gán tay) → thông báo đích danh (`related_entity_type: order_group`); Hỏa Tốc → `severity: warning` kèm hạn đóng gói. Gán lại đúng người đang nhận việc → không báo lại.
- **Cấu hình:** `FCM_SERVICE_ACCOUNT_FILE` trong `be/.env` = đường dẫn tuyệt đối tới file JSON service account (để ngoài repo). Thiếu → không gửi push, in-app + email vẫn chạy.

## 30. 🆕 10/11/2026 — Ảnh bằng chứng (`/proof-photos`, Cloudinary)

| Method | Route | Role | Mô tả |
| ------ | ----- | ---- | ----- |
| 🆕 POST | `/proof-photos` | Admin, Store Owner, Warehouse, Packaging, Shipping | `multipart/form-data`, field **`files`** (1–3 ảnh, mỗi ảnh ≤ 10 MB, JPG / PNG / WebP / HEIC — kiểm theo nội dung file, không theo đuôi). Ảnh được thu nhỏ cạnh dài ≤ 1600 px, nén và lưu JPG trên Cloudinary (thư mục `optipack/proof`). Response `{ photos: [{ url, publicId, width, height, bytes }] }` |
| 🆕 PUT | `/proof-photos/handoff/:token/board` | như `POST /proof-photos` (chỉ người tạo mã) | AOFP-534 — mã nối loại `scan` (điện thoại làm máy quét): web gửi `{ note?: { text ≤160, tone: 'success'\|'danger'\|'info' }, action?: { code ≤60, label ≤60 } (AOFP-538 — nút trên điện thoại, bấm = gửi `code` như một lần quét), items: [{ title, subtitle?, detail?, done, total, active? }] (≤ 100) }`, ghi đè bảng cũ, 204. Điện thoại đọc lại ở `GET /photo-handoff/:token` trường `board` (null khi web chưa gửi). Mã khác người / loại `photo` / hết hạn → 404 `PROOF_PHOTO_HANDOFF_EXPIRED` |

- **Cách dùng:** gửi ảnh lên trước → lấy `photos[].url` → gửi kèm `photo_urls` (mảng tối đa 3) ở: `POST /shipments/:id/deliver`, `POST /shipments/:id/fail`, `POST /returns/:id/inspect`, `POST /order-groups/:groupId/packing-plan/report-issue`. BE chỉ nhận URL nằm đúng thư mục ảnh bằng chứng trên cloud của hệ thống (URL khác → 400 validation).
- **Bắt buộc ảnh:** chỉ `deliver` của vận đơn **shop tự giao** (vận đơn không có hãng — gồm giao hỏa tốc) phải có ≥ 1 ảnh → thiếu: 400 `SHP_PROOF_PHOTO_REQUIRED`. Giao thất bại (đã bắt chọn lý do), kiểm hàng hoàn, báo lỗi kiện: không bắt buộc. Vận đơn hãng mẫu cập nhật tay: không bắt buộc. Đơn GHN: ảnh nằm bên GHN.
- **Xem lại ảnh:** `GET /shipments/:id/events` → mỗi sự kiện có `photoUrls` (sự kiện cũ: `[]`); phiếu trả `inspectionPhotoUrls`; kế hoạch đóng gói `issues[].photoUrls`.
- **Mã lỗi:** `PROOF_PHOTO_NOT_CONFIGURED` (503 — thiếu `CLOUDINARY_*` trong `be/.env`), `PROOF_PHOTO_NO_FILE` (400), `PROOF_PHOTO_TOO_MANY` (400, > 3), `PROOF_PHOTO_TOO_LARGE` (400, > 10 MB), `PROOF_PHOTO_INVALID_TYPE` (400), `PROOF_PHOTO_UPLOAD_FAILED` (502 — Cloudinary lỗi, thử lại), `SHP_PROOF_PHOTO_REQUIRED` (400).

## 29. 🆕 31/10/2026 — Tiki (app Inhouse, đơn dropship)

**Nghiệp vụ (Thuận chốt 31/10):** shop Tiki "OptiPackAI Test Shop" (seller `365980`) chạy mô hình `dropship` (shop đóng gói, shipper Tiki tới kho lấy) + `instock` (hàng ở kho Tiki, Tiki tự đóng). OptiPack **chỉ nhận đơn dropship**, chỉ các món ở kho nhà bán (`inventory_type = backorder`). Tự "xác nhận đủ hàng" lên Tiki khi nhóm đơn giữ chỗ đủ tồn; thiếu hàng thì không xác nhận, còn ≤ 60 phút tới hạn thì báo Store Owner. Đồng bộ "như Lazada" (tự động + nút Đồng bộ ngay) nhưng theo cách Tiki khuyên: kéo event queue.

**Cấu hình:** app Inhouse trên open.tiki.vn (Application Create → Inhouse, Seller ID `365980`), nhà bán đồng ý kết nối trên Seller Center (`Thông tin nhà bán` → `Thiết lập gian hàng`). `be/.env`: `TIKI_CLIENT_ID`, `TIKI_CLIENT_SECRET` (`TIKI_SANDBOX=false` — Tiki chỉ có production). Không cần redirect URI.

| Method | Route | Role | Mô tả |
| ------ | ----- | ---- | ----- |
| 🔄 GET | `/marketplace/tiki/connect` | Admin | Lấy token `client_credentials` + đọc nhà bán (`GET /integration/v2/sellers/me`) → lưu shop (`shop_id` = id nhà bán Tiki). Trả `{ authUrl }` = URL trang "kết nối thành công" của FE (`CLIENT_MARKETPLACE_REDIRECT_CALLBACK?shopId=&shopName=&connected=true&platform=tiki`) — FE vẫn chỉ chuyển trang. Lỗi (sai Secret / chưa đồng ý kết nối) → 502 `MKT_TOKEN_EXCHANGE_FAILED` |
| GET · DELETE | `/marketplace/tiki/shops`, `/marketplace/tiki/shops/:shopId` | như cũ | Danh sách / ngắt kết nối như Lazada |
| 🔄 POST | `/orders/tiki/sync?shop_id=365980` | Admin | Đồng bộ ngay: kéo sự kiện + quét đơn tạo sau lần quét trước + đọc lại đơn Tiki còn đang xử lý, rồi tự xác nhận đủ hàng. Trả `{ fetched, upserted, newlyConsolidated, events, confirmed }` |
| 🆕 GET | `/orders/:id/marketplace-labels` | Admin, Store Owner, Warehouse, Packaging, Coordinator | `{ platformOrderId, shippingLabelUrl, shippingStampUrl }` — link HTML Tiki cấp: nhãn dán NGOÀI kiện, tem bỏ TRONG kiện. Chưa xác nhận / không phải đơn Tiki dropship → 409 `ORD_MARKETPLACE_LABEL_UNAVAILABLE` |
| 🔄 GET | `/orders/:id` | như cũ | Thêm `marketplace` (null với sàn khác): `{ fulfillmentType, warehouseCode, confirmationStatus: pending\|confirmed\|canceled\|not_required, confirmSlaAt, confirmError }` |
| 🔄 POST | `/shipments` | như cũ | Nhóm đơn Tiki: KHÔNG gửi `carrier_code`/`service_code` (shipper Tiki tới lấy) → có thì 409 `SHP_MARKETPLACE_PICKUP`. Vận đơn ghi `carrierName` "Tiki tới lấy hàng" |
| 🔄 POST | `/shipments/batch` | như cũ | Có nhóm đơn Tiki → 409 `SHP_MARKETPLACE_PICKUP` |
| 🔄 GET · PUT | `/order-sync-settings` | như cũ | `platforms` thêm `tiki` (bật/tắt tự đồng bộ, mặc định bật) |

- **Tự đồng bộ:** cron **mỗi phút** kéo event queue (OptiPack tự tạo hàng đợi `optipack-orders-<shopId>`, đăng ký `ORDER_CREATED_SUCCESSFULLY`, `ORDER_STATUS_UPDATED`, gửi lại `ack_id`); quét dự phòng theo `interval_minutes` của cài đặt đồng bộ. Đơn mới chỉ nhận khi Tiki đã tiếp nhận (bỏ `processing`, `waiting_payment`, `paid`, `payment_review`).
- **Trạng thái Tiki → OptiPack:** `queueing`/`holded` → pending; `picking`/`packaging`/`finished_packing`/`ready_to_ship` → ready_to_ship; `shipping`/`handover_to_partner` → shipped; `successful_delivery`/`delivered`/`complete` → delivered; `canceled`/`closed` → canceled (nhóm đơn tự hủy như Lazada); `returned` → returned. Món shop đã hủy (`seller_canceled`) → món canceled.
- **Dữ liệu đơn:** mỗi dòng có số lượng thật (`invoice.quantity`, khác Lazada luôn 1); SKU = mã nhà bán `seller_product_code` (thiếu thì SKU Tiki).
- **Mã lỗi mới:** `ORD_MARKETPLACE_LABEL_UNAVAILABLE` (409), `SHP_MARKETPLACE_PICKUP` (409). Thông báo mới `marketplace_confirm_required` (critical, Store Owner).

## 27. 🆕 29/10/2026 — Giao hỏa tốc AURELLE 3 giờ (shop tự giao)

**Nghiệp vụ (Thuận chốt 29/10):** website có 2 cách giao — Tiêu chuẩn 30.000₫ (GHN) và Hỏa tốc 45.000₫ (shop tự giao trong 3 giờ); ~~đơn từ 1 triệu miễn phí cả hai~~ (25/12/2026 bỏ miễn ship, khách trả đúng giá hãng báo, mục 55). Hỏa tốc chỉ chọn được khi phường nhận hàng thuộc danh sách (mặc định 91 phường TP.HCM mới, tương ứng 16 quận nội thành cũ + TP Thủ Đức + Thủ Dầu Một/Thuận An/Dĩ An; Admin website sửa được) **và** đặt trong 8:00–14:00, thứ 2 – thứ 7 (giờ VN). Hẹn khách: giao trước giờ đặt + 3 giờ; kho: đóng gói xong trước giờ đặt + 1 giờ. Trễ không hoàn tiền. Đơn Lazada đánh dấu hỏa tốc tay **giữ nguyên** (4 giờ làm việc, vẫn giao GHN).

**Website AURELLE (BE storefront):**

| Method | Route | Auth | Mô tả |
| ------ | ----- | ---- | ----- |
| 🆕 GET | `/storefront/delivery-options?province&ward&street&subtotal` | Public | Tên tỉnh + tên phường (địa chỉ mới) + 🆕 01/12 `street` (số nhà, đường — phí hỏa tốc = đúng giá Ahamove báo, 25/12 bỏ phần cộng thêm và mức trần, mục 55; quá xa 3 giờ → `unavailableReason: too_far`) + tạm tính → `{ options: [{ code: standard\|express, label, feeVnd, listFeeVnd, available, unavailableReason: missing_address\|outside_area\|outside_hours\|null, unavailableText, promise, promisedDeliveryAt }] }` (25/12 bỏ `freeShippingThreshold`) |
| 🔄 POST | `/storefront/orders/checkout` | Khách | Body thêm `delivery_option` (`standard` mặc định \| `express`). BE kiểm lại vùng + giờ; không đạt → 400 `SF_EXPRESS_UNAVAILABLE`. Phí ship tính theo cách giao. 🔄 01/12: phí hỏa tốc theo báo giá Ahamove cho địa chỉ giao, quá xa → 400 `SF_EXPRESS_UNAVAILABLE` |
| 🔄 GET | `/storefront/orders`, `/storefront/orders/:id` | Khách | Thêm `deliveryOption`, `promisedDeliveryAt`, `isLate` (hỏa tốc chưa giao mà quá giờ hẹn, hoặc giao sau giờ hẹn). Chi tiết thêm `shipperName`, `shipperPhone` |
| 🆕 GET · PUT · DELETE | `/storefront/admin/express/wards` | Admin website | Xem / lưu (`{ wards: string[] }`, ≥ 1 phường, rỗng → 400 `SF_EXPRESS_WARDS_INVALID`) / quay về mặc định. Trả `{ wards, isDefault }`. Lưu ở collection mới `storefront_settings` (`_id: express_delivery`) |
| 🆕 GET | `/storefront/admin/express/orders?days=7` | Admin website | Đơn hỏa tốc 1–90 ngày gần nhất (tối đa 500): người nhận, phường, giờ đặt, giờ hẹn, giờ giao, shipper, `isLate` |

Open API (đơn sang OptiPack) thêm `delivery_option`, `promised_delivery_time` (ISO). Cập nhật trạng thái từ OptiPack (`/rest/order/status/update`) thêm `shipper_name`, `shipper_phone` → lưu trên vận đơn website.

**OptiPack:**

| Method | Route | Role | Mô tả |
| ------ | ----- | ---- | ----- |
| 🔄 GET | `/order-groups`, `/order-groups/:id` | như cũ | Thêm `requiresExpressCarrier` (nhóm hỏa tốc AURELLE, 🔄 01/12/2026 thay `requiresSelfDelivery`), `deliveryDeadline` (giờ hẹn khách). `packagingDeadline` = giờ đặt + 1 giờ. **Trang đầu** `GET /order-groups` ghim nhóm hỏa tốc chưa giao xong lên đầu (sắp theo hạn đóng gói, tối đa 50), rồi mới tới danh sách thường; không ghim khi `order_priority=normal`, khi có `before`, hoặc lọc trạng thái đã giao/hoàn/hủy |
| 🔄 POST | `/order-groups/:id/merge` | như cũ | Nhóm hỏa tốc AURELLE → 409 `ORD_GROUP_MERGE_EXPRESS` (luôn đi riêng) |
| ⛔ GET | `/shipments/shippers` | — | **Đã bỏ 01/12/2026** (bỏ shop tự giao) |
| 🔄 POST | `/shipments` | Coordinator, Admin | 🔄 01/12/2026: nhóm hỏa tốc giao qua Ahamove — bỏ trống hãng = tự chọn AHAMOVE; chọn hãng khác → 409 `SHP_EXPRESS_CARRIER_REQUIRED`. Bỏ `shipper_id` (trước: bắt chọn shipper, `SHP_SHIPPER_REQUIRED` / `SHP_EXPRESS_SELF_DELIVERY_REQUIRED` / `SHP_SHIPPER_INVALID` — đã bỏ) |
| 🔄 POST | `/shipments/batch` | Coordinator, Admin | Có nhóm hỏa tốc → 409 `SHP_EXPRESS_CARRIER_REQUIRED` (01/12/2026, trước là `SHP_EXPRESS_SELF_DELIVERY_REQUIRED`); chọn AHAMOVE → 409 `SHP_AHAMOVE_EXPRESS_ONLY` |
| 🆕 POST | `/carriers/ahamove/webhook` | Public (khoá `AHAMOVE_WEBHOOK_SECRET` ở header `apikey` hoặc `Authorization: Bearer`) | 01/12/2026 — Ahamove báo trạng thái đơn hỏa tốc; đổi sang luồng sự kiện hãng như GHN, ghi tài xế lên vận đơn. Sai khoá → 401 |

- Đơn hỏa tốc AURELLE luôn **1 đơn = 1 nhóm** (khoá gom riêng theo mã đơn), tự gắn `order_priority: express`; không gộp, không đổi tay mức ưu tiên.
- Cảnh báo (cron **mỗi phút**, mỗi mốc báo 1 lần): còn 15 phút tới hạn đóng gói → nhân viên lấy hàng + người đóng gói; quá hạn đóng gói → Store Owner + Shipping Coordinator; còn 15 phút tới giờ hẹn giao → Shipping Coordinator; quá giờ hẹn → Store Owner + Admin + Shipping Coordinator (🔄 01/12/2026 bỏ báo shipper). Mốc đóng gói chỉ xét nhóm **chưa đóng xong**, mốc giao bỏ nhóm đã giao/hoàn/hủy.
- `GET /dashboard/summary` khối `express`: nhóm có `deliveryDeadline` → đúng hạn = vận đơn giao xong trước giờ hẹn; nhóm cũ / Lazada tay → như cũ (đóng gói trước hạn).

## 28. 🆕 31/10/2026 — Quy tắc gộp đơn bổ sung (`/order-sync-settings/rules`)

Admin thêm tối đa **10 quy tắc** gộp đơn bên cạnh khoá gom cơ bản (`consolidation_key_fields`, mục 19). Đơn mới gộp được khi trùng khoá cơ bản **hoặc** trùng 1 quy tắc đang bật (luôn cùng sàn + cùng shop, chỉ vào nhóm còn mở). AI chỉ **dịch câu chữ** thành quy tắc lúc Admin soạn; lúc đồng bộ hệ thống áp quy tắc đã lưu, không gọi AI. Thiết kế: `GUIDE_DOC/CONSOLIDATION_RULES_DESIGN.md`. Hướng dẫn FE: `INTEGRATION_GUIDE_ORDERS.md` mục 7c, `FE_UPDATE_CHECKLIST.md` mục 6.

| Method | Route | Role | Mô tả |
| ------ | ----- | ---- | ----- |
| GET | `/order-sync-settings/rules` | Admin, Store Owner | `{ version, rules[], recomputingKeys: false, limits, options }` — `options.fields/matches/platforms` có nhãn tiếng Việt để dựng form ô tích |
| POST | `/order-sync-settings/rules` | Admin | Thêm quy tắc → phiên bản cấu hình mới. Body: quy tắc + `expected_version` |
| PUT | `/order-sync-settings/rules/:ruleId` | Admin | Sửa **toàn bộ** 1 quy tắc (giữ `id`). Body như POST |
| DELETE | `/order-sync-settings/rules/:ruleId?expected_version=N` | Admin | Xoá quy tắc |
| POST | `/order-sync-settings/rules/preview` | Admin | `{ rules: [...] }` (bộ quy tắc nháp) → ước lượng số nhóm trên ≤ 5.000 đơn chưa xong. Không ghi DB |
| POST | `/order-sync-settings/rules/translate` | Admin | `{ text }` → quy tắc nháp do AI dịch (không lưu). **10 lần/phút** |

**Body quy tắc** (POST/PUT, và mỗi phần tử `rules[]` của preview — preview không cần `expected_version`): `name` (1–80), `source_text?` (≤ 500, câu Admin gõ), `fields[] { field, match }` (field ∈ `phone`, `full_name`, `address_line1`, `city`, `province_name`, `district_name`, `ward_name`; match ∈ `normalized`, `exact`; **bắt buộc có `phone` hoặc `address_line1`**), `platforms?` (`lazada`/`aurelle`, rỗng = mọi sàn), `max_window_hours?` (1–720, `null` = dùng giới hạn chung), `enabled?` (mặc định `true`), `expected_version` (bắt buộc với POST/PUT, `null` khi cấu hình đang mặc định).

**Response POST/PUT/DELETE**: giống GET, `version` là phiên bản mới, `recomputingKeys: true` khi phần ảnh hưởng tới khoá đổi (BE tính lại khoá cho đơn chưa xong, chạy nền). Mỗi `rules[]` dạng `{ id, name, sourceText, fields, platforms, maxWindowHours, enabled }`.

**Response preview**: `{ ordersScanned, truncated, currentGroups, baselineGroups, projectedGroups, groupsMergedByRules, skippedMissingData: [{ ruleName, orders }], examples: [{ ruleNames, platformOrderIds, phoneLast3 }] }` (≤ 10 ví dụ, chỉ mã đơn + 3 số cuối SĐT). So `baselineGroups` (mô phỏng không quy tắc) với `projectedGroups` để thấy đúng tác dụng của quy tắc; `currentGroups` là số nhóm thực tế.

**Response translate**: `{ source: 'ai', model, rule: <body quy tắc> | null, unsupported: string[], warnings: string[] }`. `rule = null` khi yêu cầu không làm được (theo giá trị đơn, theo SKU, khác sàn, chỉ cùng tỉnh...).

**Mã lỗi mới**: `ORD_CONSOLIDATION_RULE_INVALID` (400, `details.errors[]`), `ORD_CONSOLIDATION_RULE_LIMIT` (400, đã đủ 10 quy tắc), `ORD_CONSOLIDATION_RULE_NOT_FOUND` (404), `ORD_CONSOLIDATION_RULE_AI_UNAVAILABLE` (503 — thiếu `AI_API_KEY` / AI lỗi / AI trả sai; `details.reason` + `details.suggestions[]` là quy tắc mẫu dùng ngay được). Lệch phiên bản dùng lại `ORD_SYNC_SETTINGS_CONFLICT` (409). `GET /order-sync-settings` (mục 19) nay có thêm `consolidation.rules`.

## 26. 🆕 28/10/2026 — Bảng điều khiển (`/dashboard`)

| Method | Route | Role | Mô tả |
| ------ | ----- | ---- | ----- |
| 🆕 GET | `/dashboard/summary?from&to&platform` | Store Owner, Admin | Trả `{ summary }` gồm 8 khối: `range`, `actionQueue` (việc chờ xử lý **ngay lúc gọi**), `sales` (kỳ này + kỳ trước + % thay đổi + theo sàn + theo ngày giờ VN), `delivery`, `costs`, `returns`, `express`, `warehouse`. `from`/`to` ISO, mặc định 30 ngày gần nhất, tối đa 1.830 ngày; 🔄 26/12 (AOFP-829) khoảng so sánh = lùi nguyên số ngày, cùng khung giờ: xem Hôm nay lúc 11:26 thì so với 0:00–11:26 hôm qua, `range.previousTo` = 11:26 hôm qua (trước đây = `from`). Áp cho cả `/dashboard/money` và `/dashboard/orders-by-day`. `platform` = 1 giá trị `MarketplacePlatform` (`lazada`, `aurelle`, …), bỏ trống = mọi sàn. Chỉ đọc. 🔄 10/11/2026: kết quả lưu tạm **30 giây (🔄 28/12/2026, trước là 5 giây)** theo đúng bộ `from/to/platform` (gọi lại trong 30 giây (🔄 28/12/2026, trước là 5 giây) nhận cùng số liệu, `range.generatedAt` không đổi) |

- **Mã lỗi:** `DASH_INVALID_DATE_RANGE` (400 — sai ISO, `from >= to`, > 1.830 ngày), `DASH_INVALID_PLATFORM` (400).
- **Định nghĩa số** (đầy đủ ở `FE_UPDATE_CHECKLIST.md` mục 4): doanh thu đặt hàng = tổng `total_amount` đơn **nhận trong kỳ** (theo thời điểm OptiPack đồng bộ về), trừ đơn hủy; doanh thu đã giao = đơn trong nhóm có vận đơn **giao thành công trong kỳ** (theo vận đơn OptiPack, không theo trạng thái đơn Lazada); phí ship = phí thật từng kiện GHN, không có thì báo giá lúc tạo vận đơn; chi phí bao bì = cùng số `GET /packing/reports/summary`. Không gồm đơn thay thế khi đổi hàng.
- Hiệu suất đóng gói, theo nhân viên đóng gói, AI đóng gói: vẫn dùng `GET /packing/reports/summary`, `/packing/reports/feedback`, `/packaging-materials/savings` (không lặp lại).
- 🔄 `PackingReportService.summary` nhận thêm `groupIds` (nội bộ, để lọc theo sàn) — route `/packing/reports/summary` **không đổi**.

## 25. 🆕 23/10/2026 — AURELLE: thanh tiến trình đơn cho khách

| Method | Route | Role | Mô tả |
| ------ | ----- | ---- | ----- |
| 🔄 GET | `/storefront/orders` | Khách (cookie) | Mỗi đơn thêm `trackingStage` (chặng chi tiết, null với đơn cũ) và `displayStatus { label, tone, isFinal }` — nhãn trạng thái dùng chung cho danh sách và chi tiết |
| 🔄 GET | `/storefront/orders/:id` | Khách (cookie) | Thêm `progress { steps[7], branch, hint, displayStatus }`: 7 bước cố định Đặt hàng → Đang chuẩn bị → Đã đóng gói → Chờ hãng lấy hàng → Đang vận chuyển → Đang giao tới bạn → Đã nhận hàng; `state` = `done/current/upcoming/problem/skipped`; nhánh `canceled/failed_delivery/shipped_back/returned` kèm lý do |
| 🔄 POST | `/rest/order/status/update` (mock AURELLE :4000) | Ứng dụng đối tác (HMAC) | `status` nhận thêm `processing`, `in_transit`, `out_for_delivery`. `processing` không đổi `fulfillment_status`; 2 chặng sau → `shipped`. Ghi `storefront_orders.tracking_stage` |

- **OptiPack gửi:** `processing` ở lần quét lấy hàng đầu tiên của nhóm đơn (1 lần/nhóm); vận đơn `awaiting_pickup → shipped`, `in_transit → in_transit`, `out_for_delivery → out_for_delivery` (trước 23/10 cả 3 đều là `shipped`). Hàng đổi vẫn chỉ nhận `shipped`.

## 50. 🔄 23/12/2026 — COD chia theo kiện, khai giá trị hàng (đổi hành vi, không đổi route)

- `carrierParcels[].codAmountVnd`: đơn nhiều kiện chia theo giá trị hàng từng kiện (trước đây thu cả đơn ở kiện đầu). `codAmountVnd` của vận đơn vẫn là tổng.
- Báo giá và cước hãng nay gồm phí khai giá trị hàng: GHN 0,5% khi kiện từ 1 triệu trở lên.
- Vận đơn đã tạo trước đó giữ nguyên số tiền đang thu.

## 51. 🔄 23/12/2026 — Hàng trả: khách chọn đổi hoặc hoàn tiền, hoàn theo kết quả kiểm

| Lý do khách chọn | Khách được chọn | Hàng về bị hỏng |
| --- | --- | --- |
| Hàng lỗi, giao sai, không đúng mô tả (lỗi của shop) | Đổi sản phẩm mới hoặc hoàn tiền | Vẫn hoàn đủ |
| Không vừa size, đổi ý, khác | Hoàn tiền | Món hỏng không hoàn |

- `POST /storefront/orders/:id/returns` nhận lại `type: exchange` (đổi lấy đúng sản phẩm đã mua, không gửi `exchange_items`). Lỗi: 400 `SF_EXCHANGE_INVALID` (lý do không do shop), 400 `SF_OUT_OF_STOCK` (không đủ hàng để đổi).
- `GET /returns`: `items[].shopFault`; `refundAmount` tính theo kết quả kiểm; `refundState = none` khi mọi món đều hỏng.
- Website: `items[].refundedQuantity` (null = chưa kiểm hoặc hoàn đủ, 0 = không hoàn).
- Open API `/reverse/order/update`: khi `closed` có thêm `refund_items` (JSON `[{ seller_sku, quantity }]`), bỏ trống thì hoàn đủ như cũ. Phải chạy lại mock server bản mới.
- Phiếu đã đóng trước đó giữ nguyên số tiền.

## 52. 🔄 23/12/2026 — Khách không tự hủy được khi kho đã lấy hàng

Áp dụng AURELLE và Chợ Phiên. Mốc khóa là món đầu tiên được lấy khỏi kệ (`tracking_stage = processing`), đơn gộp thì khóa mọi đơn trong nhóm, kể cả đơn vào nhóm sau.

- `POST /storefront/orders/:id/cancel`: đã lấy hàng → 409 `SF_ORDER_NOT_CANCELLABLE` kèm câu "Kho đã lấy hàng…".
- Vẫn hủy được sau khi lấy hàng nếu shop đang hỏi khách về giao thiếu (`shortShipConfirmation.status = pending`) hoặc hàng tạm hết (`backorder`).
- `GET /storefront/orders` và `/:id` thêm `canCancel`, `cancelLockedByPicking`.
- Người bán vẫn hủy được tới khi giao cho hãng (`seller-cancel` không đổi). Đơn Lazada, Tiki không chặn được.
- OptiPack báo website mỗi 15 giây, nên khách hủy trong khoảng đó vẫn thành công và kho trả hàng về kệ như trước.

## 53. 🆕 23/12/2026 — Hãng làm mất kiện: Điều phối xác nhận, hỏi khách, gửi lại (AOFP-788)

Luồng: hãng báo `lost` / `damage` / `scrap` → báo Điều phối → Điều phối xác nhận mất → báo Chủ cửa hàng, website hỏi khách → khách chọn gửi lại hoặc không nhận nữa.

| Method | Path | Vai trò | Ghi chú |
| --- | --- | --- | --- |
| POST | `/shipments/:id/parcels/:parcelNo/confirm-lost` | Điều phối, Admin | Body `{ note }` (5–500 ký tự). 409 `SHP_LOST_NOT_ALLOWED` khi hãng chưa báo mất hoặc đã xác nhận |
| POST | `/shipments/lost/:lossId/answer` | Điều phối, Admin | Ghi thay khách: `{ decision }`, giá trị `resend` hoặc `decline`. 409 `SHP_LOST_ALREADY_ANSWERED` khi đã có câu trả lời |
| POST | `/storefront/orders/:id/lost-parcels/:lossId` | Khách | `{ decision }` như trên. 409 `SF_LOST_NOT_WAITING` khi đã trả lời |

- `carrierParcels[]` thêm `canConfirmLost`, `lostConfirmedAt`, `lostNote`, `losses[{ id, orderId, items, amountVnd, inStock, state, byCustomer, resendOrderCode, resendGroupId }]`; `state` = `waiting | resending | declined`.
- Trạng thái vận đơn mới `lost` (mọi kiện đều mất). Vận đơn còn kiện khác thì theo trạng thái các kiện còn lại.
- Gửi lại: tạo đơn `RES-<mã vận đơn>-<số kiện>` (kiện chung nhiều đơn thì đơn sau thêm `-2`, `-3`) chỉ gồm món bị mất, vào nhóm mới, lấy hàng và đóng gói như đơn thường; COD bằng phần tiền của kiện mất, khách không trả thêm phí. Kho lấy thiếu mà chọn «Giao phần có sẵn» thì trừ tiền món thiếu.
- Không nhận nữa: phần đó không tính tiền; mất hết hàng thì đơn đóng lại.
- Đơn website thêm `lostParcels[]`, `partialDeliveryReason`. Open API: trạng thái `parcel_lost`, `parcel_lost_resolved`, `lost_canceled`. Phải chạy lại mock server bản mới.
- Khách không trả lời thì không có gì tự chạy, Điều phối gọi hỏi rồi ghi thay. Đơn Lazada, Tiki chỉ có cách ghi thay này.

## 54. 🆕 24/12/2026 — Chỉ chung kiện khi cùng người nhận, báo khách đơn đi chung (AOFP-789)

- Kế hoạch đóng gói: đơn website trong một nhóm chỉ chung kiện khi cùng tên và cùng SĐT. Response kế hoạch không đổi hình dạng; nhóm nhiều người nhận sẽ có nhiều kiện hơn trước.
- `GET /storefront/orders/:id` thêm `sharedDelivery: { orders: [{ number, shop }], collectAmount } | null`: các đơn khác đi cùng kiện và số tiền shipper thu một lần (null khi không thu, kiện chưa đặt được ở hãng, hoặc hàng của các đơn nằm ở nhiều kiện).
- `POST /rest/order/status/update` (Open API website) nhận thêm `shared_delivery` (JSON), chỉ đi kèm trạng thái `shipped`.
- Trang Giao hàng: nhóm có người nhận khác SĐT hoặc địa chỉ thì web không gửi phần khác nhau trong `to_location`, máy chủ lấy theo từng đơn. Giao chung chuyến chỉ gửi `to_location` khi người dùng tự sửa địa chỉ.
- Kế hoạch `ready` tính theo luật cũ không tự tính lại. Xem trước bằng `be/scripts/recompute-ready-plans.ts --mixed-recipients`, thêm `--apply` mới ghi. Kế hoạch đã duyệt hoặc đang đóng không được script tính lại.

## 55. 🆕 25/12/2026 — Tiền của đơn: chênh lệch ship, lỗ do trả hàng, bồi thường, báo giá ship lúc đặt

Chỉ tính cho AURELLE và Chợ Phiên. Số tính lúc gọi nên đơn cũ cũng có. Chi phí mang dấu **âm**: cộng thẳng các dòng ra "Còn lại".

`Còn lại = doanh thu sau hoàn trả + chênh lệch ship − ship trả về và hàng đổi − thùng, vật tư + thùng thu hồi + hãng bồi thường`. Chưa trừ giá nhập hàng nên không gọi là lợi nhuận.

| Method | Route | Role | Mô tả |
|---|---|---|---|
| 🆕 GET | `/dashboard/money?from&to&platform` | Store Owner, Admin | `{ money: { range, platforms, current, previous, notCounted } }`. `current/previous`: `totals { revenue, shipping_difference, return_shipping, packaging, box_recovered, compensation, remaining }`, `deliveredOrders`, `returnLoss { totalVnd, count, estimatedCount, byReason[] }` (chỉ để xem, đã nằm trong `totals`). `notCounted`: `ordersInTransit`, `returnsNotInspected`, `damagedUnits`, `lostParcelsWithoutCompensation`, `groupsMissingCarrierFee`. Lọc Lazada / Tiki → `platforms: []` |
| 🆕 GET | `/dashboard/money/entries?line&from&to&platform&page&limit` | Store Owner, Admin | Mở 1 dòng tiền. `line` = 1 trong 6 khóa ở trên. Mỗi dòng: `date`, `amountVnd`, `reason`, `estimated`, `groupId`, `groupCode`, `orders[]`, `returnId`, `rmaCode`, `parts` (chênh lệch ship: `customerPaidVnd`, `carrierChargedVnd`). `totalVnd` bằng đúng số của dòng |
| 🆕 GET | `/dashboard/money/order-groups/:groupId` | Store Owner, Admin | Tiền của 1 nhóm đơn cho màn chi tiết đơn. `applicable: false` với Lazada, Tiki |
| 🆕 GET | `/dashboard/orders-by-day?from&to&platform` | Store Owner, Admin | `days[]` và `total`: `ordersReceived`, `ordersCounted`, `receivedVnd`, `ordersDelivered`, `deliveredVnd`, `refundedVnd`, `revenueNetVnd`, `whereNow`, `receivedAgo`, `byPlatform[] { platform, ordersReceived, ordersCanceled, ordersDelivered, revenueNetVnd }` (cộng `ordersCanceled` các sàn = `whereNow.canceled`); `returns { closed, rate }` chia cho đơn giao trong đúng kỳ. Web bán hàng: chỉ tiền hàng, không gồm ship |
| 🔄 GET | `/returns` | như cũ | Thêm lọc `reason_code`, `from`, `to`. Riêng Store Owner, Admin: thêm `sort=loss_desc\|loss_asc` (thêm tab, ô tìm, cách xếp khác: mục 57), mỗi phiếu có `cost`, và `totals { lossVnd, countedCount, notCountedCount, notApplicableCount, refundedVnd }`. Vai trò khác gửi `sort` → 403 |
| 🔄 GET | `/returns/:id` | như cũ | Thêm `boxState`; `cost` chỉ có trong câu trả lời cho Store Owner, Admin. `cost.status`: `ready`, `pending`, `missing_fee`, `not_applicable`, `no_cost`; `cost.returnShipping.source`: `carrier`, `manual`, `outbound` (bằng phí chuyến đi), `default` (30.000) |
| 🆕 PUT | `/returns/:id/return-shipping-fee` | Store Owner, Admin | `{ amount_vnd, note? }`; `null` = quay về ước tính. Giữ lịch sử. 409 `RMA_COST_NOT_APPLICABLE` khi phiếu không có chuyến về |
| 🔄 POST | `/returns/:id/inspect` | Warehouse, Admin | Thêm `box_state?`: `own_reusable`, `own_damaged`, `other_packaging`. Không khớp `packaging` → 400 `RMA_BOX_STATE_MISMATCH`. Bỏ trống vẫn chạy như cũ |
| 🆕 GET | `/shipments/lost-parcels?page&limit` | Store Owner, Admin | Mọi kiện đã xác nhận mất, hỏng: hàng mất, khách chọn gì, đơn gửi lại, tiền bồi thường và lịch sử sửa, `totals` |
| 🆕 PUT | `/shipments/:id/parcels/:parcelNo/compensation` | Store Owner, Admin | `{ amount_vnd, note? }`. Tính vào **ngày xác nhận mất**. Kiện chưa xác nhận mất → 409 `SHP_COMPENSATION_NOT_ALLOWED` |
| 🔄 GET | `/shipping/quote/:groupId` | như cũ | Thêm `customerShippingVnd`: tiền ship khách đã trả theo giá báo lúc đặt; null với sàn khác |
| 🔄 GET | `/history` | như cũ | 2 loại dòng mới có số tiền: `return.shipping_fee_updated`, `shipment.compensation_updated` (`details.fromVnd`, `details.toVnd`). Chỉ Store Owner, Admin nhận được |
| 🔄 GET | `/storefront/delivery-options` | Public | Thêm tham số `items=variantId:số lượng,…`; `feeVnd` = đúng giá GHN / Ahamove báo, `quotedByCarrier: false` khi hãng chưa báo được (dùng tạm 30.000 / 45.000). Bỏ `freeShippingThreshold` |
| 🔄 POST | `/storefront/orders/checkout` | Khách | Thêm `quoted_shipping_fee?`: phí khách đang thấy. Khác giá vừa báo → 409 `SF_SHIPPING_FEE_CHANGED`. Phí khóa theo đơn. Bỏ miễn ship từ 1 triệu |

## 56. 🆕 25/12/2026 — Tổng quan thành bảng kinh doanh (issue #650, AOFP-762)

Chỉ thêm trường, không bỏ trường cũ. Store Owner và Admin. Web và app dùng chung phép tính ở `packages/ops-core/src/dashboard-money.ts`.

| Method | Route | Thêm |
|---|---|---|
| 🔄 GET | `/dashboard/orders-by-day?from&to&platform` | `total`, `days[]`: `unitsSold` (số món của `ordersCounted`, không trừ món khách trả), `progress { packed, shipped, delivered }` (trong chính các đơn nhận ở đó, bao nhiêu đơn đã qua từng bước, nên không vượt 100%). `byPlatform[]`: `ordersCounted`, `receivedVnd`, `unitsSold`; cộng các sàn bằng số chung. `previous`: kỳ trước cùng độ dài, cùng dạng với `total`. `topProducts[] { sku, name, variation, quantity, revenueVnd, orders }`: tối đa 10, xếp theo số món rồi tới tiền hàng. `returns.byType[]`. `range.previousFrom`, `range.previousTo` |
| 🔄 GET | `/dashboard/summary?from&to&platform` | `sales.current.unitsSold`, `sales.previous.unitsSold`, `sales.topProducts[]` (cùng số với route trên), `costs.previous` (đủ trường như `costs`) |

🆕 `GET /orders?need_cancel_confirm=true` (AOFP-810; Admin, Store Owner): chỉ đơn đang chờ xác nhận hủy, đúng số `actionQueue.ordersAwaitingCancelConfirm` khi xem tất cả sàn. Dùng chung với `q`, `before`, `limit`.

🔄 **Đổi cách tính `returns` của `/dashboard/summary`:** `customerRequests`, `byType` chỉ đếm phiếu khách trả đã đóng của các đơn **giao trong kỳ**; `returnRate` = số ĐƠN có phiếu / số đơn giao trong kỳ, nên không vượt 100% (1 đơn trả làm 2 phiếu vẫn là 1 đơn). Trước đây đếm mọi phiếu từ trước tới nay. Khác câu chữ của issue ("lọc theo closed_at trong kỳ"): lọc theo ngày đóng phiếu thì tháng ít đơn giao mà nhiều phiếu cũ vẫn ra trên 100%.

`costs.fulfillmentCostRate` giữ cách tính cũ (chia cho tổng tiền đơn gồm cả ship). Màn hình dùng `operatingCosts()` ở ops-core: chia cho `receivedVnd` đang hiện, để người xem tự chia lại được.

## 57. 🆕 25/12/2026 — Trả hàng và Lịch sử: tab, ô tìm, giờ và tên người làm (AOFP-814, AOFP-815)

Chỉ thêm, không đổi trường hay tham số cũ. Không cần chạy lại dữ liệu.

| Method | Route | Role | Mô tả |
|---|---|---|---|
| 🔄 GET | `/returns` | như cũ | Thêm `tab=need_action\|warehouse\|done`, `q` (mã phiếu, mã đơn, mã nhóm, SKU, tên hàng; không cần gõ dấu), `sort=newest\|work_first` (mọi vai trò). Response thêm `counts { all, byTab, byStatus }`: đếm theo các bộ lọc còn lại, không đổi theo `tab` và `status` đang chọn. Mỗi phiếu thêm `orderCodes[]`, `tab` |
| 🔄 GET | `/returns/:id` và các thao tác trên phiếu | như cũ | Thêm `createdByName`, `decidedByName`, `receivedByName`, `inspectedByName`, `inspection[].binCode`, `cost.returnShipping.edits[].byName`, `timeline[] { step, at, by, byName }`. Danh sách không kèm các trường này, trừ `edits` có `byName: null` |
| 🔄 GET | `/history`, `/history/export` | như cũ | Thêm `q`: đúng mã đơn, mã nhóm hoặc mã phiếu → mọi thao tác của nhóm đơn đó; không khớp mã nào → tìm đúng SKU. Mỗi dòng thêm `orderGroupCode`; dòng của phiếu trả thêm `returnInfo { rmaCode, type, typeLabel, platform, orderCodes, items[], inspection, boxState }`, không có số tiền |

- `need_action`: phiếu chờ duyệt, hoặc phiếu đổi hàng chưa tạo được đơn thay thế. `warehouse`: chờ hàng về, kho đã nhận. `done`: còn lại. Mỗi phiếu nằm đúng một tab.
- `timeline[].step`: `created`, `approved`, `rejected`, `canceled`, `received`, `inspected`, `replacement_shipped` (hãng lấy kiện hàng đổi). `at: null` = phiếu có trước sổ hoạt động (23/10/2026), biết ai làm nhưng không có giờ. Phiếu giao thất bại: giờ nhận = giờ tạo phiếu.
- Vận đơn hãng đang hoàn chưa phải phiếu nên không nằm trong `counts`.

## 58. 🆕 26/12/2026 — Số vận hành của Tổng quan và trang Báo cáo, xuất Excel, PDF, CSV (AOFP-838, AOFP-839)

Chỉ đọc, không đổi trường cũ, không cần chạy lại dữ liệu. Store Owner, Admin. `from`, `to`, `platform` và mã lỗi giống `/dashboard/summary`.

| Method | Route | Mô tả |
|---|---|---|
| 🆕 GET | `/dashboard/bounds` | `{ firstOrderDay: "2026-09-01" }`: ngày Việt Nam của đơn đầu tiên, bỏ đơn mẫu và đơn đổi hàng; `null` khi chưa có đơn. Dùng cho nút "Tất cả" |
| 🆕 GET | `/dashboard/operations?from&to&platform` | `{ operations: { range, completion, materials[], staff[], pickMinutes, packMinutes, packing, issues, byCategory[], trend[], shipping, backlog } }` |
| 🔄 GET | `/dashboard/report/export?format&sections&from&to&platform&charts&compare` | Tải file. `format` = `xlsx`, `pdf`, `csv` (bắt buộc; CSV luôn là một file `.zip` gồm nhiều bảng). 🔄 `sections` = `handling,shipping,packaging,warehouse` (AOFP-908), bỏ trống là cả 4; `channels` của web cũ được bỏ qua, mục lạ trả 400. 🆕 `charts` = `true`, `false` (AOFP-868), bỏ trống là có biểu đồ; CSV không có biểu đồ. 🆕 `compare` = `true`, `false` (AOFP-908), bỏ trống là có cột so với khoảng trước; web gửi `false` khi xem "Tất cả". Tên file ở header `Content-Disposition`, ví dụ `bao-cao_2026-12-20_2026-12-26_tiki.xlsx` |
| 🔄 GET | `/dashboard/summary`, `/dashboard/orders-by-day` | Khoảng ngày tối đa 1.830 ngày (trước là 366). `/dashboard/money*` cũng vậy |

- **Quyền:** `bounds`, `operations`, `report/export`, `summary`, `orders-by-day` mở được khi có trang Báo cáo (`analytics`) hoặc trang Tổng quan (`dashboard`). `/dashboard/money*` vẫn chỉ theo `dashboard`.
- **`completion`** (`null` khi không có đơn đủ mốc): `orders`, `placedToPacked`, `packedToShipped`, `shippedToDelivered`, đơn vị phút. Ba chặng tính trên cùng những đơn giao xong nên cộng lại đúng bằng tổng thời gian. Đơn AURELLE, Chợ Phiên tính từ lúc khách đặt; đơn Lazada, Tiki tính từ lúc đơn về OptiPack. "Gửi" là lúc tạo vận đơn, chưa phải lúc hãng tới lấy.
- **`materials[]`**: `code`, `name`, `kind` (`box`, `mailer`, `cushioning`, `bag`), `used` = `fresh` + `reused`, `costVnd`, `savedVnd`. Cộng `costVnd` mọi loại = `costs.packagingCostVnd` của `/dashboard/summary`. Thùng tái sử dụng tính đủ giá; `savedVnd` chỉ để xem. Túi zip: có `costVnd` khi kiện niêm phong từ lúc có giá túi (AOFP-845, mục 61); các kiện trước đó `costVnd: null`, chỉ đếm số lượng. Dòng `code: ''` là tiền vật tư của kế hoạch cũ không ghi mã.
- **`staff[]`**: 🆕 `role` (AOFP-906, `null` khi tài khoản không còn hoặc không rõ người), `units`, `pickGroups`, `pickMinutes`, `pickDays`, `parcels`, `packGroups`, `packMinutes`, `packDays`. Dòng `id: ''`, `name: null` là phần không rõ người, đứng cuối. Cộng `parcels` mọi dòng = `packing.parcels`. Lượt lấy đã hủy không đếm. Thời gian lấy tính từ lúc bấm "Bắt đầu lấy hàng" (hoặc lần lấy lại gần nhất) tới lần quét cuối; nhóm trước 10/12/2026 không có giờ bắt đầu nên tính từ lần quét đầu. Nhiều người lấy chung một nhóm thì thời gian tính cho người quét cuối.
- **`packing`**: `parcels`, `groups`, `orders`, `scanRate`, `sealPhotoRate`, `plans` = `followed` + `adjusted` + `rejected` (mỗi kế hoạch vào đúng một ô), `suggestions[]` (tối đa 5 câu), 🆕 `suggestionItems[]` (AOFP-906) = cùng các câu đó tách thành `type` (`sku`, `box`, `settings`), `code` (`null` với `settings`), `reason`, `count`. **`trend[]`** (theo ngày đóng xong, đủ mọi ngày): `date`, `costVnd`, `orders`, 🆕 `parcels`, `units` (AOFP-849). Cộng `parcels` = `packing.parcels`; cộng `units` = tổng `units` của `staff[]`. `units` là số món đã lấy cho các nhóm **đóng xong** ngày đó, không phải số món quét trong ngày.
- 🆕 **`backlog`** (AOFP-875): `days[]` = `date`, `toPack`, `toShip`, `delivering`: số đơn **còn nằm ở khâu đó lúc hết ngày**, đủ mọi ngày, ngày cuối tính tới `to`. Là số tồn nên KHÔNG cộng các ngày; gộp tuần, tháng thì lấy ngày cuối. `toPack` = đã nhận, chưa đóng xong; `toShip` = đã đóng xong, chưa có vận đơn; `delivering` = đã có vận đơn, chưa giao xong, chưa về kho, chưa xác nhận mất. Không tính đơn hủy, chờ thanh toán. `ordersWithoutTime` = đơn đã qua một khâu mà không có giờ của khâu đó (ví dụ sàn báo đã giao, không có vận đơn), không nằm trong `days`. File xuất bỏ hai cột phút lấy, phút đóng; `pickMinutes`, `packMinutes` ở API vẫn trả.
- 🆕 **`backlog.toPack`** (AOFP-902): các đơn chờ đóng của ngày cuối (`total` = `toPack` ngày cuối). `stuck` = số đơn chờ quá `stuckAfterDays` (3) ngày kể từ lúc nhận; `oldestDays` = đơn chờ lâu nhất, null khi không còn đơn nào. `steps` = đơn đang vướng ở đâu: `pick` chưa lấy xong hàng, `shortage` chờ quyết định hàng thiếu, `approve` chờ tính hoặc chấp nhận kế hoạch, `pack` đã chấp nhận, đang đóng; cộng lại bằng `total`. Nhóm đơn chỉ lưu trạng thái hiện tại nên `steps` là null khi `to` đã qua hơn 1 giờ. Chỉ đọc, không migration.
- 🆕 **`shipping`** (AOFP-849): `byCarrier[]` = `code` (`''` = vận đơn không ghi hãng, đứng cuối), `name`, `shipments`, `feeVnd`, `delivered`, `firstAttempts`, `avgDeliveryHours` (giờ, `null` khi chưa giao xong đơn nào); `trend[]` = `date`, `shipments`, 🆕 `orders` (AOFP-866), `feeVnd` (theo ngày tạo vận đơn), `delivered` (số vận đơn, theo ngày giao xong). `orders` là số đơn chưa hủy đi trong các vận đơn đó: nhóm gộp 3 đơn đi một vận đơn thì `shipments` 1, `orders` 3; cộng các ngày = `costs.ordersShipped` của `/dashboard/summary`. Cộng các hãng hoặc các ngày bằng `delivery.shipmentsCreated`, `delivery.shipmentsDelivered`, `costs.shippingCostVnd` của `/dashboard/summary`. Tỷ lệ giao lần đầu của một hãng = `firstAttempts` / `delivered`. `delivered` có thể lớn hơn `shipments` vì gồm vận đơn tạo trước khoảng ngày.
- 🆕 **`byCategory[]`** (AOFP-868): tiền bao bì theo loại hàng, cùng các trường với `byCategory[]` của `/packing/reports/summary` nhưng **đã lọc theo sàn**: `category`, `orders`, `parcels`, `packagingCostVnd`, `avgPerOrderVnd`, `mailerRate`.
- 🆕 **Đầu file xuất** (AOFP-908): logo, tên và địa chỉ cửa hàng lấy từ Cài đặt, mục người gửi; thiếu thì lấy của kho đang hoạt động, vẫn thiếu thì bỏ trống mà vẫn xuất được. Kèm khoảng ngày, sàn, khoảng so sánh, giờ xuất, tên người đang đăng nhập. Mục đầu tiên luôn là Tóm tắt. Khoảng trước là `range.previousFrom`, `range.previousTo`, cùng khoảng trang web đang so. Chỉ đọc, quyền không đổi.
- 🆕 **Biểu đồ trong file xuất** (AOFP-868): đứng trước bảng của từng mục, số lấy từ chính các bảng đó. Excel là biểu đồ thật, sửa ô thì hình đổi theo; PDF là hình nét. Bảng dưới 2 dòng hoặc toàn số 0 thì không vẽ. File có thêm bảng: so các hãng vận chuyển, phí vận chuyển theo ngày (tuần, tháng), tiền bao bì theo loại hàng.
- **File xuất** gọi đúng các service trên nên số bằng số trên màn hình. Excel: mỗi mục một trang tính, tiền và số là ô số. CSV: mỗi bảng một file có BOM; nhiều bảng thì trả một file `.zip`. PDF: A4 đứng. Tiền bao bì gộp theo tuần khi quá 60 ngày, theo tháng khi quá 26 tuần, giống biểu đồ trên web. Số chưa có ghi "Chưa có".
- **Mã lỗi mới:** `DASH_INVALID_REPORT_OPTION` (400, `format` hoặc `sections` lạ, `details.allowed`), `DASH_REPORT_EMPTY` (409, không có đơn nào trong khoảng ngày và sàn đã chọn).
- 🔄 `/packing/reports/summary`, `/packing/reports/feedback`: đọc đủ mọi kế hoạch. Trước đây dừng ở 5.000 kế hoạch mà không báo.
- Thư viện mới ở `be/`: `exceljs`, `jszip`.
- 🔄 28/12/2026 (AOFP-852): `/dashboard/summary`, `/dashboard/money`, `/dashboard/orders-by-day`, `/dashboard/operations` giữ kết quả **30 giây** theo khoảng ngày và sàn; `to` là lúc đang xem (lệch giờ máy chủ dưới 1 phút) thì coi như nhau. Giờ tính thật ở `range.generatedAt`. Sửa phí, sửa giá lô thì số ở bốn lệnh này đổi sau tối đa 30 giây; `/dashboard/money/entries`, `/money/losses`, `/money/order-groups/:groupId`, file xuất luôn tính mới. Đường dẫn, trường và cách tính không đổi.

## 59. 🆕 26/12/2026 — Giá nhập theo lô (AOFP-845)

**Không có giá nhập thì không nhập kho được.** Giá là số nguyên, đơn vị đồng, từ 1 đến 50.000.000 cho **1 cái**. Thiếu, bằng 0, số lẻ → 400.

| Method | Route | Role | Thay đổi |
|---|---|---|---|
| 🔄 POST | `/warehouse/warehouses/:warehouseId/receipts` | như cũ | Mỗi dòng `lines[]` **bắt buộc** `unit_cost_vnd`. Cùng 1 mã có 2 giá trên cùng phiếu → 400 `WH_RECEIPT_PRICE_CONFLICT` (sửa cho giống hoặc lập 2 phiếu). Phần dư sang Khu lưu trữ giữ cùng giá |
| 🔄 POST | `.../sku-bin-assignments/:assignmentId/restock` | như cũ | **Bắt buộc** `unit_cost_vnd` |
| 🔄 POST | `.../sku-bin-assignments` | như cũ | **Bắt buộc** `unit_cost_vnd` khi `initial_quantity` > 0. Gán ô trống thì không cần |
| 🔄 GET | `.../lots`, `.../sku-bin-assignments/:id/lots` | như cũ | Admin, Store Owner nhận thêm `unitCostVnd`, `unitCostSource` (`entered` = ghi trên phiếu, `estimated` = ước tính). `null` = chưa có giá |
| 🔄 GET / POST | `.../receipts`, `.../receipts/:id` và mọi thao tác trên phiếu | như cũ | Admin, Store Owner nhận thêm `lines[].unitCostVnd` (phiếu cũ: `null`) |
| 🔄 GET | `.../sku-bin-assignments/:id/movements` | như cũ | Admin, Store Owner nhận thêm `lots[].unitCostVnd`, `lots[].unitCostSource` |

- 🆕 **Sửa giá:** `PATCH /warehouse/warehouses/:warehouseId/lots/:lotId/unit-cost` (chỉ **Admin**), body `{ unit_cost_vnd, reason }`, lý do 5–300 ký tự. Trả `{ lots }` là mọi lô vừa đổi giá. Không có lô → 404 `WH_LOT_NOT_FOUND`.
  - `lotId` là lô bất kỳ, kể cả `TON-DAU-KY` và `HOAN-…`. Lấy `lotId` ở danh sách lô.
  - Đổi luôn mọi bản ghi của cùng lần nhập (cất nhiều ô, đã chuyển ô, đã bán hết), dòng của phiếu nhập, và lô hàng hoàn lấy giá từ đó. Lô hoàn Admin đã sửa riêng thì giữ nguyên.
  - Giá thành `entered`, hết dấu ước tính. Tiền lời của ngày cũ đổi theo ngay lần gọi sau.
  - Danh sách lô trả thêm `costHistory[]` (`fromVnd`, `toVnd`, `reason`, `followsSourceLot`, `by`, `at`) cho Admin, Store Owner. Lịch sử thao tác có dòng `stock_lot.unit_cost_updated`, nhân viên khác không thấy.
- 🆕 28/12/2026 — **Giá khác lần nhập trước thì hỏi lại.** Áp cho cả ba route nhập ở trên. Giá vừa gõ khác giá lần nhập gần nhất (theo ngày nhập) của mã đó → 409 `WH_UNIT_COST_CHANGED`, chưa ghi gì. Người dùng kiểm lại, đúng thì gửi lại y nguyên kèm `confirm_cost_change: true`.
  - `details.changes[]` có đủ mọi mã đổi giá trong một lần: `sku`, `lineIndexes` (vị trí trong `lines[]`, bắt đầu từ 0). Chỉ Admin, Store Owner nhận thêm `previousUnitCostVnd`, `unitCostVnd`; nhân viên kho chỉ biết mã và dòng.
  - Mã đã nối SKU nội bộ thì so chung mọi sàn, mã chưa nối thì so theo sàn + shop + SKU. Không so với giá ước tính, lô hàng hoàn, lô chuyển ô và phiếu đã hủy. Mã chưa từng có giá thật thì không hỏi.
  - Hỏi sau mọi kiểm tra khác, nên cờ này và `force` có thể cần gửi cùng nhau. Phiếu đã lưu được gửi lại cùng `client_event_id` thì trả phiếu cũ, không hỏi.
  - Phiếu nhập trả thêm `lines[].previousUnitCostVnd` cho Admin, Store Owner: giá trước khi đổi, `null` = giá không đổi, mã mới hoặc phiếu cũ. "Nhập thêm" cũng tạo phiếu nên có trường này; gán SKU kèm tồn không tạo phiếu nên không có.
- 🆕 28/12/2026 — **Lưu xong với giá khác thì báo Admin, Store Owner.** Loại thông báo `unit_cost_changed`, mức `warning`, một thông báo cho mỗi lần lưu, ghi mã, giá cũ, giá mới, tỷ lệ đổi (tối đa 5 mã). Gắn phiếu nhập (`stock_receipt`); gán SKU kèm tồn thì gắn dòng tồn (`sku_bin_assignment`). Gửi thông báo lỗi không làm hỏng phiếu.
- 🆕 28/12/2026 — `GET /warehouse/warehouses/:warehouseId/bin-costs` (Admin, Store Owner): giá nhập của hàng đang nằm trong ô, một lần gọi cho cả kho, không giới hạn số lô. Mỗi phần tử là một mã trong một ô: `assignmentId`, `binLocationId`, `minUnitCostVnd`, `maxUnitCostVnd`, `lotCount` (gồm lô chưa có giá), `totalValueVnd`, `missingCostQuantity`, `levels[]`. `levels[]` gộp theo mức giá, mức có lô cũ nhất đứng đầu: `unitCostVnd` (null = chưa có giá), `quantity`, `lotCount`, `receivedFrom`, `estimated`, `shipsNext`. Dòng tồn không có lô nào thì không có trong danh sách.
- Nhân viên kho vẫn gõ giá khi nhập nhưng **không nhận lại** field giá ở bất kỳ route nào, kể cả câu trả lời lúc vừa lưu phiếu.
- Giá đi theo lô: chuyển ô, phần dư, trả kệ đều giữ giá. Mỗi lượt lấy hàng chụp lại giá lúc đó (`pick_events.lot_allocations[].unit_cost_vnd`).
- Hàng khách trả nhập lại kho lấy giá bình quân của các lô nhóm đã lấy, và lô `HOAN-…` lưu danh sách lô gốc (`stock_lots.origin_lots`); không biết giá thì lấy giá lô mới nhất cùng mã, ghi `estimated`. Không có giá vẫn nhận hàng.
- Lô `TON-DAU-KY` tự tạo cho tồn cũ thì chưa có giá (`null`), không đoán theo lô khác.
- Lô có trước 26/12/2026: giá = 50% giá bán trên AURELLE, ghi `estimated` (`be/scripts/backfill-lot-unit-cost.ts`, chạy lại an toàn).
- Giá in trên phiếu: `POST /receipt-ocr` trả thêm `lines[].unitPriceVnd` (đơn giá đọc được, `null` = phiếu không in hoặc đọc không rõ). Web chỉ điền sẵn ô giá, nhân viên vẫn sửa được. `unit` nay luôn `null`.

## 60. 🆕 26/12/2026 — Giá vốn và tiền lời (AOFP-845)

Chỉ AURELLE, Chợ Phiên. Chỉ Admin, Store Owner. Chỉ **thêm** field vào ba route tiền của mục 55, `totals` và "Còn lại" giữ nguyên.

| Method | Route | Thêm |
|---|---|---|
| 🔄 GET | `/dashboard/money` | `current.profit`, `previous.profit` |
| 🔄 GET | `/dashboard/money/entries` | `line` nhận thêm `goods_cost`, `goods_restocked`, `warehouse_loss` |
| 🔄 GET | `/dashboard/money/order-groups/:groupId` | `profit`, `profitEntries[]` |

```json
"profit": {
  "goodsCostVnd": -450000,
  "goodsRestockedVnd": 90000,
  "warehouseLossVnd": -90000,
  "totalVnd": 520000,
  "estimatedCostVnd": -120000,
  "unitsWithoutCost": 2,
  "groupsWithoutGoodsCost": 0
}
```

- `totalVnd` = `totals.remaining` + ba khoản đầu. Khoản chi là số âm.
- `estimatedCostVnd`: phần của `goodsCostVnd` lấy từ giá ước tính. Khác 0 thì ghi "ước tính".
- `unitsWithoutCost`: số món đã rời kho mà lô chưa có giá. Khác 0 thì tiền lời đang cao hơn thật, phải hiện cảnh báo.
- `groupsWithoutGoodsCost`: số nhóm đơn cũ thiếu dữ liệu nên chưa tính đủ giá vốn, cần cảnh báo như trên.
- Dòng chi tiết có thêm `sku`, `quantity`, `unitCostVnd` (bình quân, `null` = chưa có giá), `unitsWithoutCost`, `estimatedVnd`, `lotCodes[]`; không có `parts`. `reason` của `warehouse_loss`: `damaged_on_shelf`, `damaged_after_pick`, `rejected_at_packing`.

**Cách tính:** món rời kho thì trừ giá vốn, món nhập lại kho được thì cộng lại, món phải bỏ thì không cộng lại.

| Trường hợp | Giá vốn | Cộng lại | Ngày |
|---|---|---|---|
| Giao thành công | trừ | | ngày giao |
| Khách trả, kho kiểm xong | giữ nguyên | món nhập lại kho | ngày giao của đơn |
| Đổi hàng, đã gửi hàng mới | trừ thêm hàng mới | hàng cũ nhập lại kho | ngày giao của đơn gốc |
| Giao thất bại, **kho kiểm xong** | trừ | món nhập lại kho | ngày kho nhận |
| Hãng làm mất | trừ | | ngày xác nhận mất |
| Hỏng trong lúc lấy, đóng gói | trừ ở `warehouse_loss` | | ngày báo |

- Giá đọc từ lô lúc gọi, không lưu sẵn. Một SKU lấy từ nhiều lô khác giá thì tính bình quân trong nhóm đơn.
- Lô hàng hoàn có trước 26/12/2026 không ghi lô gốc nên không đổi theo khi sửa giá lô gốc, phải sửa riêng.

## 61. 🆕 26/12/2026 — Dự kiến, các khoản lỗ, chi phí mỗi đơn (AOFP-845)

Chỉ AURELLE, Chợ Phiên. Chỉ Admin, Store Owner. Thêm vào `GET /dashboard/money`, các field cũ giữ nguyên.

```json
"expected": {
  "ordersPlaced": 10, "ordersDelivered": 6, "ordersPending": 3,
  "revenue": { "doneVnd": 1800000, "ifAllDeliveredVnd": 2700000 },
  "profit": { "doneVnd": 840000, "ifAllDeliveredVnd": 1269000 },
  "pending": { "revenueVnd": 900000, "shippingDifferenceVnd": 0, "packagingVnd": -21000, "goodsCostVnd": -450000 },
  "estimate": { "packagingPerOrderVnd": 7000, "ordersWithoutPacking": 1, "ordersWithEstimatedCost": 0, "unitsWithoutCost": 0 }
},
"current": {
  "loss": { "totalVnd": 30000, "estimated": true, "unitsWithoutCost": 0, "byKind": [{ "kind": "return_shipping", "lossVnd": 30000, "count": 1 }] },
  "operating": { "deliveredOrders": 6, "shippingVnd": 210000, "packagingVnd": 42000, "shippingPerOrderVnd": 35000, "packagingPerOrderVnd": 7000, "perOrderVnd": 42000, "rate": 0.14 },
  "shippingEstimated": true
}
```

- `expected` tính theo **ngày đặt**, còn `current` theo **ngày giao**, nên hai số không trừ được cho nhau. Đơn chưa đóng gói thì lấy bao bì bình quân; món chưa lấy thì lấy giá lô mới nhất.
- `loss` chỉ gom lại để xem, đã nằm trong `totals` và `profit`, **không trừ thêm**. `kind`: `discarded_goods`, `lost_goods`, `warehouse_loss`, `return_shipping`, `failed_delivery`, `packaging`.
- 🆕 `GET /dashboard/money/losses?kind&from&to&platform&page&limit`: từng khoản lỗ, `{ items, total, page, limit, totalVnd }`. Mỗi dòng có `date`, `kind`, `reason`, `lossVnd` (số dương), `estimated`, `groupCode`, `orders`, `rmaCode`.
- `operating`: chi phí của đúng các đơn trong khung tiền. Khác `summary.costs` của `/dashboard/summary` (tính cả 4 sàn). `null` khi chưa giao đơn nào.
- `shippingEstimated: true`: có phí ship đang lấy giá báo trước, hãng chưa trả phí thật. Dòng `shipping_difference` trong `entries` cũng có `estimated`.
- 🔄 Tiền bao bì **cộng thêm túi zip**, ở mọi nơi tính bao bì. Giá túi chụp lúc niêm phong (`packing_plans.parcels[].zip_bags`); kiện niêm phong trước khi có field này không đổi số.

## 62. 🆕 26/12/2026 — Gợi ý giá bán trên website (AOFP-845)

Trang quản trị AURELLE, Chợ Phiên (đăng nhập riêng của website). Khách không thấy các field này.

| Method | Route | Mô tả |
|---|---|---|
| 🆕 GET | `/storefront/admin/sale-price` | `{ markupPercent }`, `null` = chưa đặt |
| 🆕 PUT | `/storefront/admin/sale-price` | Body `{ markupPercent }`: 0–500, tối đa 1 số lẻ, hoặc `null`. Mỗi website một mức |
| 🔄 GET / POST / PATCH | `/storefront/admin/products` | Biến thể thêm `importCostVnd`, `importCostEstimated`, `markupPercent` (riêng SKU, `null` = theo mức chung), `suggestedPrice`. Gửi lên: `markupPercent` |

- Giá gợi ý = giá nhập lô mới nhất (không tính lô hàng hoàn) cộng phần trăm lời, làm tròn lên 1.000 đ.
- Giá bán **không tự đổi**, Admin phải bấm dùng giá gợi ý rồi lưu.

## 63. 🆕 27/12/2026 — Ước tính tiền bao bì bằng chạy thử bộ giải (AOFP-763, lát 1)

Bộ giải chạy thử với đúng danh mục, luật vật tư và cài đặt của lúc lập kế hoạch thật. **Không ghi gì vào CSDL**, không chạy CP-SAT.

| Method | Route | Role | Mô tả |
|---|---|---|---|
| 🆕 POST | `/packing/estimate` | Warehouse, Store Owner, Admin | Body `{ items: [{ product_id, quantity }] }` (1–30 dòng, `quantity` 1–100; `product_id` là id `product_master`). Coi các sản phẩm này là **một đơn**, dùng toàn bộ thùng / túi đang bật, **không trừ tồn**. Trả 200 `{ estimate }`. `product_id` không tồn tại → 404 `PACKING_ESTIMATE_PRODUCT_NOT_FOUND` |
| 🆕 GET | `/order-groups/:groupId/packing-plan/estimate` | mọi role nội bộ | Ước tính cho nhóm đơn theo **số đặt**, chia từng đơn như kế hoạch thật, theo tồn thùng thật của kho. Dùng khi nhóm chưa có kế hoạch |
| 🔄 GET | `/order-groups/:groupId/packing-plan` | — | `totals.packagingCostVnd` của kiện **chưa niêm phong** giờ gồm cả túi zip dự kiến (mỗi món có túi = 1 túi, giá chụp lúc tính kế hoạch). Kiện đã niêm phong vẫn dùng giá túi chụp lúc niêm phong |

`estimate`:

```
{
  parcelCount, totalVnd,
  parcels: [{
    boxCode, boxName, boxKind: 'box' | 'mailer',
    outerMm: { length_mm, width_mm, height_mm }, estimatedWeightG, billableWeightG,
    items: [{ sku, quantity }],
    lines: [{ kind: 'box' | 'mailer' | 'material' | 'zip_bag', code, name, quantity, costVnd }],
    costVnd,
    reasons: ('fragile' | 'box_required' | 'mailer' | 'zip_bag')[]
  }],
  notReady: string[],                 // SKU chưa có hồ sơ đóng gói được kho xác nhận: chưa ước tính, parcels rỗng
  unplaced: [{ sku, reason }]         // món không thùng / túi nào chứa vừa
}
```

- `costVnd` của kiện = tổng `lines`; `totalVnd` = tổng các kiện.
- `reasons` là mã để FE tự dịch: `fragile` (có món dễ vỡ → thùng + vật tư chống sốc), `mailer` (hàng mềm đi túi niêm phong), `box_required` (quy cách bắt buộc thùng), `zip_bag` (có món bọc túi zip).
- Kế hoạch tính từ nay lưu thêm `item_profiles[].zip_bag_price_vnd`. Kế hoạch cũ không có trường này nên túi zip dự kiến của chúng tính 0 đ như trước.

## 64. 🆕 27/12/2026 — Bảng chi phí bao bì theo sản phẩm, báo cáo theo loại hàng (AOFP-763, lát 2)

| Method | Route | Role | Mô tả |
|---|---|---|---|
| 🆕 GET | `/packing/sku-costs` | Store Owner, Admin (trang `packaging_costs`) | `?page` (mặc định 1), `?limit` (1–50, mặc định 20), `?category` (mã loại hàng), `?search` (theo mã SKU). Mỗi SKU **đã đo** một dòng; Lazada và website cùng SKU gộp một dòng. Trả `{ items, total, page, limit }` |
| 🔄 POST | `/packing/estimate` | Warehouse, Store Owner, Admin | Giờ theo trang `packaging_costs` hoặc `inventory` (trước theo các trang của nhóm route `packing`) |
| 🔄 GET | `/packing/reports/summary` | Store Owner, Admin | Thêm `byCategory[]` |

`items[]` của `/packing/sku-costs`:

```
{ productId, sku, name, category, isFragile, outerRequirement: 'mailer_ok' | 'box_required' | null,
  estimate }        // cùng khuôn `estimate` ở mục 63, tính cho 1 cái; null khi hồ sơ thiếu số đo
```

- Mỗi dòng là một lượt chạy thử, **lưu tạm Redis 24 giờ**. Khoá gồm danh mục thùng / túi / vật tư kèm giá, luật vật tư, luật cân tính cước, giá túi zip, cài đặt đóng gói, phiên bản bộ giải, quy cách của SKU và luật ưu tiên thùng đang áp. Đổi một thứ trong số đó thì dòng liên quan tự tính lại; Redis lỗi thì tính trực tiếp.
- Hiện tối đa 200 SKU (giới hạn của danh sách hồ sơ SKU).

`byCategory[]` của báo cáo:

```
{ category,            // mã loại hàng, hoặc 'unknown' khi kế hoạch cũ không ghi loại / không ghi món
  orders, parcels,     // đơn / kiện có ít nhất một món loại này
  packagingCostVnd, avgPerOrderVnd,
  mailerRate }         // kiện loại này đi túi niêm phong / kiện loại này
```

- Kiện nhiều loại hàng chia tiền theo **tỷ lệ thể tích** món; phần lẻ do làm tròn dồn vào loại lớn nhất. Tổng `packagingCostVnd` các dòng bằng đúng `packagingCostVnd` của kỳ.
- Trang mới `packaging_costs` mặc định bật cho Chủ shop. Vai trò đã có bản ghi phân quyền riêng trong CSDL **không** tự nhận trang mới: Admin bật ở trang Phân quyền.

## 65. 🆕 27/12/2026 — Hàng có hộp hãng, ước tính theo quy cách đang sửa (AOFP-763, lát 4)

| Method | Route | Thay đổi |
|---|---|---|
| 🔄 PUT | `/product-master/:id/packaging-profile` | Body thêm `has_brand_box?: boolean` (bỏ trống = false). Response SKU thêm `hasBrandBox`; `effectiveOuterRequirement` là `box_required` khi có hộp hãng |
| 🔄 POST | `/packing/estimate` | `items[]` thêm `profile?` = quy cách **đang sửa dở** (`length_cm`, `width_cm`, `height_cm`, `weight_kg`, `is_fragile` bắt buộc; `product_category`, `outer_requirement`, `orientation_rule`, `max_stack_load_kg`, `zip_bag_code`, `zip_bag_folded`, `can_fold_in_half`, `has_brand_box` tuỳ chọn). Có `profile` thì dùng số này thay cho hồ sơ đã lưu, kể cả SKU chưa đo. `reasons` thêm mã `brand_box` |
| 🔄 GET | `/packing/sku-costs` | Mỗi dòng thêm `hasBrandBox` |
| 🔄 — | Vật tư và luật vật tư | Loại vật tư mới `tamper_tape` (băng keo chống bóc); phạm vi luật mới `brand_box` |

- Món có hộp hãng **luôn là một kiện riêng** trong kế hoạch đóng gói và trong ước tính (xem `docs/PACKAGING_STANDARD.md` mục 12). Kế hoạch có món hộp hãng không chạy CP-SAT.
- Kế hoạch lưu thêm `item_profiles[].has_brand_box`; dữ kiện hướng dẫn của bước có thêm `brand_box: true` (chỉ có khi đúng).

## 66. 🆕 27/12/2026 — Hàng ép được, cạnh sắc, loại hàng gấu bông (AOFP-763, lát 5)

| Method | Route | Thay đổi |
|---|---|---|
| 🔄 PUT | `/product-master/:id/packaging-profile` | Body thêm `compressible_pct?: number \| null` (số nguyên 1–60, null = không ép; hàng dễ vỡ luôn lưu null) và `has_sharp_edges?: boolean`. Response SKU thêm `compressiblePct`, `hasSharpEdges`. `product_category` nhận thêm `plush` |
| 🔄 POST | `/packing/estimate` | `items[].profile` thêm `compressible_pct`, `has_sharp_edges`. `reasons` thêm `compressed`, `sharp_edge` |
| 🔄 GET | `/packing/sku-costs` | Mỗi dòng thêm `compressiblePct`, `hasSharpEdges`; `?category=plush` |
| 🔄 — | Luật vật tư | Phạm vi luật mới `sharp_edge` (mặc định 1 xốp hơi mỗi món), tự bù vào bộ luật đã lưu |

- Dữ kiện hướng dẫn của bước có thêm `compressed_pct`, `sharp_edges`, `long_thin` (chỉ có khi áp dụng). Xem `docs/PACKAGING_STANDARD.md` mục 13.
- Kế hoạch lưu thêm `item_profiles[].compressible_pct`, `item_profiles[].has_sharp_edges`.

## 67. 🔄 27/12/2026 — Tồn theo kho trả tính chất đóng gói của SKU (AOFP-763, lát 6)

| Method | Route | Thay đổi |
|---|---|---|
| 🔄 GET | `/warehouse/warehouses/:warehouseId/sku-bin-assignments` | Mỗi dòng có thêm `hasBrandBox: true` khi SKU có hộp hãng và `compressiblePct: number` khi SKU khai ép được. Không có tính chất thì không trả trường (như `productName`) |

App React Native: màn nhóm đơn có dòng **Bao bì** ("Ước tính ~N kiện · X ₫" khi chưa có kế hoạch, "N kiện · X ₫" khi đã có); tra cứu SKU ở Tồn kho hiện nhãn "Hộp hãng · đóng riêng" và "Ép được N%".

## 68. 🆕 27/12/2026 — Quy trình mẫu: bước thao tác của thùng / túi niêm phong (AOFP-772, lát 1)

Các việc chung của một kiện (đặt phiếu, đếm món, dán thùng, dán tem…) tách khỏi phần tóm tắt, thành **quy trình mẫu** có 2 bản: `carton` và `mailer`. Người đóng gói sửa thẳng, áp cho kiện viết hướng dẫn sau đó.

| Method | Route | Quyền | Ghi chú |
|---|---|---|---|
| 🆕 GET | `/packing/procedures` | Packaging Staff, Admin · trang `packing_procedure` | `{ procedures: { carton, mailer } }`. Mỗi bản: `kind`, `version` (0 = chưa ai sửa, đang dùng mặc định), `steps[]`, `updatedByName`, `updatedAt` |
| 🆕 PUT | `/packing/procedures/:kind` | như trên | Body `{ expected_version, steps: [{ code?, text?, tip? }], reason, note? }`. `reason`: `faster` \| `safer` \| `missing_step` \| `wrong_in_practice` \| `other` (`other` bắt buộc `note`). Bước mới thêm bỏ trống `code`, BE cấp mã `custom_…`. Trả `{ procedure }` |
| 🆕 GET | `/packing/procedures/:kind/history` | Admin | `{ items[] }` mới nhất trước; mỗi bản thêm `reason`, `note`, `revertedFrom`, `active` |
| 🆕 POST | `/packing/procedures/:kind/revert` | Admin | Body `{ expected_version, to_version }` (`to_version: 0` = quy trình mặc định). Tạo phiên bản mới chép các bước bản đó |

- `steps[]`: `code`, `text`, `tip`, `type` (`placements` = chỗ của khối bước đặt món do bộ giải sinh · `builtin` · `custom`), `locked`.
- Bước `locked` (`slip` đặt phiếu, `count` đếm đủ món, `label` dán tem mã nhóm) sửa câu được, **không xoá được**. Thiếu bước khoá, mất khối `placements`, mã bước lạ, bước thiếu câu → 400 `PACKING_PROCEDURE_INVALID`.
- `expected_version` khác bản đang dùng → 409 `PACKING_PROCEDURE_CONFLICT`, `message` nêu tên và giờ người sửa trước, `details.procedure` là bản mới để nạp lại.
- Quy trình chỉ là hướng dẫn hiển thị, **không đổi cổng chặn** của phiên đóng gói (in phiếu, quét, cân, niêm phong).
- Trang mới `packing_procedure` trong phân quyền: mặc định Packaging Staff; Admin tắt được cho từng vai trò.

| Method | Route | Thay đổi |
|---|---|---|
| 🔄 GET | `/order-groups/:groupId/packing-plan` (và mọi response trả kế hoạch) | `parcels[].guide` thêm `procedure?: [{ code, text, tip }]` = quy trình mẫu **lúc viết hướng dẫn** (kiện đang đóng giữ nguyên khi quy trình bị sửa sau). Hướng dẫn viết trước lát này không có trường này |
| 🔄 POST | `/order-groups/:groupId/packing-plan/parcels/:parcelNo/guide` | `guide.summary` không còn các câu việc chung (đặt phiếu, đếm lại, ép khí, dán thùng, dán tem); các việc đó nằm ở `guide.procedure` |

## 69. 🆕 27/12/2026 — Cấu hình lại kế hoạch, gỡ Từ chối và Đóng thủ công (AOFP-772, lát 2)

Không đồng ý kế hoạch thì **cấu hình lại** ngay trên kế hoạch đó. Hai luồng Từ chối và Đóng thủ công bị gỡ.

| Method | Route | Quyền | Ghi chú |
|---|---|---|---|
| 🆕 POST | `/order-groups/:groupId/packing-plan/reconfigure` | Packaging Staff, Admin | Body `{ expected_version, parcels: [{ box_code, items: [{ order_id, item_key }] }], reason, note? }`. `reason` thuộc `ADJUSTMENT_REASONS` (`OTHER` bắt buộc `note`). Kế hoạch phải ở `ready` hoặc `failed` (`rejected` cũ cũng được). Trả `{ plan }` là kế hoạch MỚI: `source: "edited"`, `status: "ready"`, `version: 1`; bản cũ thành `superseded` |
| 🆕 GET | `/order-groups/:groupId/packing-plan/reconfigure-options` | Packaging Staff, Admin | `{ items: [{ orderId, platformOrderId, itemKey, sku, parcelNo, shareGroup }], boxes: [{ code, name, kind, sizeCm, available }] }`. `parcelNo: null` = món chưa nằm kiện nào (kế hoạch tính lỗi). `available` không tính phần chính kế hoạch này đang giữ |
| ❌ POST | `/order-groups/:groupId/packing-plan/reject` | — | **Đã gỡ** (404) |
| ❌ POST | `/order-groups/:groupId/packing-plan/manual` | — | **Đã gỡ** (404) |
| 🔄 POST | `/order-groups/:groupId/packing-plan/back-to-picking` | Packaging Staff, Admin | Gọi thẳng khi kế hoạch `ready` hoặc `failed` (trước đây phải từ chối trước). Nhóm `pending_approval → picking` |
| 🔄 POST | `/order-groups/:groupId/packing-plan/approve` | như cũ | Bỏ luật "kế hoạch thủ công phải người khác duyệt": người cấu hình lại tự chấp nhận được |

- Luật của `reconfigure`: mọi món đúng 1 kiện; một kiện chỉ chứa món **cùng đơn**, hoặc của các đơn đang đóng chung kiện (cùng `shareGroup`). Sai → 400 `PACKING_RECONFIGURE_INVALID` / `PACKING_MOVE_ACROSS_ORDERS`.
- Vị trí từng món do bộ giải xếp lại trong **đúng thùng đã chọn**. Không vừa → 422 `PACKING_BOX_DOES_NOT_FIT`, `message` dạng "Kiện 2 (CTN-005): không xếp vừa … — chọn thùng lớn hơn hoặc chuyển bớt món sang kiện khác", `details: { parcelNo, boxCode, skus }`. Không còn kiện không toạ độ (`manualLayout`).
- Thùng không đủ tồn → 409 `PKG_BOX_OUT_OF_STOCK`. Sai `expected_version` → 409 `PACKING_VERSION_CONFLICT`.
- Response kế hoạch thêm `source: "solver" | "edited" | "manual"` (`manual` chỉ còn ở dữ liệu cũ) và `edit` (chỉ khi `edited`): `{ reasonCode, note, changes: [{ kind: "box" | "move" | "parcel_count", from, to, skus, detail }], materialsDelta: { before, after } | null }`. `before` / `after` là tổng của bản bộ giải tính và bản đã sửa: `parcels`, `packaging_cost_vnd`, `box_cost_vnd`, `materials_cost_vnd`, `zip_bags`, `estimated_weight_g`, `avg_fill_ratio`.
- Gỡ theo: `RejectPlanDto`, `ManualPackDto`, `REJECT_REASONS` (BE), hạn xử lý 2 giờ làm việc (BR-08), cron `packing-rejection-overdue`, thông báo từ chối. Kế hoạch `rejected` có sẵn vẫn đọc được, vẫn tính lại / cấu hình lại / trả về lấy hàng được.
- **Chưa làm ở lát này:** chọn thứ tự đặt món trong kiện khi cấu hình lại (làm cùng luật thứ tự ở lát 3); tự tạo đề xuất cho AI học (lát 4); route `change-box`, `move-item` vẫn giữ.

## 70. 🆕 27/12/2026 — Đề xuất bước đặt món, luật thứ tự, "+1" (AOFP-772, lát 3)

Nhân viên đề xuất sửa **câu** và **thứ tự** của các bước đặt món; Admin duyệt thì AI mới học. Vị trí từng món luôn giữ theo bộ giải, chỉ đổi thứ tự. Luật duy nhất của thứ tự: **món đỡ bên dưới phải đặt trước món nằm trên nó**.

| Method | Route | Quyền | Ghi chú |
|---|---|---|---|
| 🆕 POST | `/order-groups/:groupId/packing-plan/parcels/:parcelNo/guide/step-proposal` | Packaging Staff, Admin | Body `{ steps?: [{ step, instruction, tip? }], order?: string[], reason, note? }`. `steps` = các bước có câu được sửa (câu phải còn nguyên mã SKU của món, ≤ 400 ký tự). `order` = mọi mã món của kiện theo thứ tự đặt mới. `reason`: `faster` \| `safer` \| `missing_step` \| `wrong_in_practice` \| `other` (`other` bắt buộc `note`). Kiện đang đóng không đổi |
| 🆕 GET | `/order-groups/:groupId/packing-plan/parcels/:parcelNo/guide/feedback-similar?step=N` | Packaging Staff, Warehouse Staff, Admin | `{ items[] }`: góp ý câu chữ đã có cho đúng bước N của kiện cùng tập loại sản phẩm (chưa bị từ chối), nhiều người +1 nhất trước |
| 🆕 POST | `/packing/guide-feedback/:id/support` | Packaging Staff, Warehouse Staff, Admin | "+1 Tôi cũng thấy vậy". Mỗi người tính một lần; người gửi không +1 góp ý của mình. Trả `{ supportCount }` |
| 🆕 GET | `/packing/guide-feedback/mine` | Packaging Staff, Warehouse Staff, Admin | "Đề xuất của tôi": `{ items[] }` kèm `decision`, `approvedSteps`, `orderApproved`, `decisionNote` |
| 🔄 POST | `/order-groups/:groupId/packing-plan/parcels/:parcelNo/guide/feedback` | như cũ | Body thêm `step_no?: number` (góp ý cho đúng một bước đặt món) |
| 🔄 POST | `/packing/guide-feedback/:id/review` | Admin | Body thêm `approve_steps?: number[]`, `approve_order?: boolean`, `edited_steps?: [{ step, instruction, tip? }]` cho đề xuất bước đặt món (duyệt từng phần; bỏ trống = duyệt hết). Từ chối đề xuất bước đặt món phải có `note` (lý do) → thiếu thì 400. Không tick phần nào mà duyệt → 400. Người gửi nhận thông báo `packing_proposal_reviewed` |
| 🔄 POST | `/packing/guide-feedback/:id/rule` | Admin | Bật / tắt được cả **luật thứ tự** (đề xuất đã duyệt thứ tự), không chỉ luật thùng |
| 🔄 GET | `/packing/guide-feedback` | như cũ | Mỗi mục thêm `typeKey`, `stepNo`, `stepEdits[]` (`{ step, sku, before, after }`), `orderItemKeys[]`, `orderTypes[]`, `reasonCode`, `approvedSteps[]`, `orderApproved`, `decisionNote`, `supportCount`, `supportedByMe`. Chủ đề mới `step_edit`. Mục nhiều người +1 đứng trước |
| 🔄 POST | `/order-groups/:groupId/packing-plan/reconfigure` | như cũ | `parcels[]` thêm `ordered?: boolean`: `true` thì `items` là **thứ tự đặt người đóng tự chọn**. Sai luật → 422 `PACKING_ORDER_INVALID`, `message` dạng "Kiện 1 — Bước 1: AO nằm trên KINH, phải đặt KINH trước.". `edit.changes[].kind` thêm `order` |

- Thứ tự sai → 400 `PACKING_ORDER_INVALID`, `message` nêu bước sai ("Bước 2: áo thun ATHUN-021 nằm trên phụ kiện KINH-001, phải đặt phụ kiện KINH-001 trước."), `details: { step, item_key, missing[] }`. Đề xuất không có thay đổi, câu mất mã SKU, bước không tồn tại → 400 `PACKING_PROPOSAL_INVALID`.
- **Duyệt câu** → câu đã duyệt thành ví dụ mẫu (few-shot) cho AI. **Duyệt thứ tự** → luật thứ tự theo tập loại sản phẩm (`typeKey`), lưu theo mã loại sản phẩm nên áp được cho kiện khác cùng loại. Có món chưa phân loại thì thứ tự không thành luật.
- Lúc tính kế hoạch, kiện cùng tập loại sản phẩm với một luật đang bật được sắp lại thứ tự đặt. Response kiện thêm `orderRule: { feedbackId, applied, reason } | null`: `applied: false` kèm `reason` khi luật làm một món bị đặt trước món đỡ nó (khi đó giữ thứ tự bộ giải).
- Hình 3D từng bước, câu hướng dẫn và phiếu cùng đọc `placements[].step`, nên đổi thứ tự là đổi cả ba.
- Sửa lỗi: ví dụ mẫu và lưu ý đã duyệt lưu theo **mã** loại sản phẩm nhưng trước đây tra bằng **tên tiếng Việt**, nên lưu ý gắn loại hàng không bao giờ khớp. Nay tra theo mã.
- Web: nút "Góp ý cho AI" bỏ chủ đề "Có thùng hợp hơn" (muốn đổi thùng thì Cấu hình lại); góp ý thùng cũ vẫn xem được.

## 71. 🆕 27/12/2026 — Tự học từ cấu hình lại: gom trùng, tự bật / tự tắt luật (AOFP-772, lát 4)

Mỗi lần người đóng **Lưu cấu hình lại**, BE tự ghi các thay đổi vào `packing_reconfigure_proposals`. Nhân viên không gửi đề xuất riêng.

| Method | Route | Quyền | Ghi chú |
|---|---|---|---|
| 🔄 POST | `/order-groups/:groupId/packing-plan/reconfigure` | như cũ | Response thêm `learned[]`: mỗi cách sửa vừa ghi kèm `count`, `userCount`, `status`, `contested`, `canBecomeRule`. Dùng để báo "Đã có 12 lần sửa giống bạn" / "Đã thành luật". Ghi cho AI học lỗi thì `learned: []`, kế hoạch vẫn lưu |
| 🆕 GET | `/packing/reconfigure-proposals?view=pending\|rules` | Admin | `pending`: ca chưa thống nhất hoặc chưa đủ ngưỡng, nhiều lần nhất trước (đề xuất chỉ 1 lần quá hạn không hiện). `rules`: các luật đang bật |
| 🆕 POST | `/packing/reconfigure-proposals/:id/decision` | Admin | Body `{ action: "approve" \| "reject" \| "disable" }`. `approve` chỉ cho `box` / `order`; `disable` tắt luật đang bật (về danh sách chờ). Sai trạng thái → 409 |
| 🔄 GET / PUT | `/packing/settings` | như cũ | Thêm `autoRuleMinCount` (5), `autoRuleMinUsers` (2), `autoRuleReverseToDisable` (3), `proposalExpireDays` (30). PUT nhận `auto_rule_min_count`, `auto_rule_min_users`, `auto_rule_reverse_to_disable`, `proposal_expire_days` |

- **Mã nhận dạng** một cách sửa (trùng tuyệt đối, không dùng AI): tập mã loại sản phẩm của kiện + kiểu (`box` / `order` / `move` / `parcel_count`) + từ → sang. Trùng khoá → cùng 1 đề xuất, `count` tăng bằng `$inc` + upsert trên unique index, `users` thêm bằng `$addToSet`.
- Có người sửa **ngược** (`to → from`) → `reverseCount` tăng, `contested: true`, không tự bật.
- **Tự thành luật** khi `count ≥ autoRuleMinCount`, `userCount ≥ autoRuleMinUsers`, không ai sửa ngược. Chỉ `box` (luật ưu tiên thùng) và `order` (luật thứ tự). `move` và `parcel_count` chỉ là ví dụ. Admin nhận thông báo, tắt được bất cứ lúc nào.
- **Luật tự tắt** khi bị sửa ngược `≥ autoRuleReverseToDisable` lần từ ≥ 2 người (đếm từ lúc luật được bật).
- Lúc tính kế hoạch: luật từ góp ý Admin duyệt được xét trước, không có thì xét luật ở đây (cùng tập loại sản phẩm).
- Câu chữ của hướng dẫn **không bao giờ** tự áp; luôn qua Admin duyệt (mục 70).

## 72. 🔄 27/12/2026 — Quy trình mẫu theo từng kho và các chỗ hoàn thiện (AOFP-772)

| Method | Route | Thay đổi |
|---|---|---|
| 🔄 GET | `/packing/procedures` | Nhận `?warehouse_id=` (bỏ trống = quy trình dùng chung). Response thêm `warehouses: [{ id, code, name }]`. Mỗi quy trình thêm `warehouseId`, `inherited` |
| 🔄 PUT | `/packing/procedures/:kind` | Nhận `?warehouse_id=`. Kho chưa có bản riêng thì `expected_version: 0`, lưu sẽ tạo bản riêng (version 1) cho kho đó |
| 🔄 GET | `/packing/procedures/:kind/history` | Nhận `?warehouse_id=`: lịch sử của đúng kho đó |
| 🔄 POST | `/packing/procedures/:kind/revert` | Nhận `?warehouse_id=`. `to_version: 0` = về mặc định (bản dùng chung) hoặc về bản dùng chung (bản của kho) |

- Quy trình lưu **theo từng kho**. `warehouse_id` trống là bản dùng chung; kho chưa có bản riêng thì dùng bản chung (`inherited: true`, `version: 0`). Version đếm riêng cho từng kho.
- Hướng dẫn của kiện chụp quy trình của **kho đang đóng nhóm đó** (`order_groups.warehouse_id`).
- Luật thứ tự đặt món nay áp cả cho kiện CP-SAT thay ở nền.
- Web: trang Quy trình đóng gói có ô chọn kho và kéo thả thẻ; màn duyệt cho Admin sửa lại câu trước khi duyệt (`edited_steps`); màn đóng gói hiện dòng "Kế hoạch đã được cấu hình lại … so với bản hệ thống tính".

## 73. 🆕 28/12/2026 — Cấu hình lại tự do hơn: xem thử trước khi lưu, để hệ thống chọn thùng (AOFP-848)

| | Route | Quyền | Ghi chú |
|---|---|---|---|
| 🆕 POST | `/order-groups/:groupId/packing-plan/reconfigure-preview` | Packaging Staff, Admin | Body `{ parcels: [{ box_code, items: [{ order_id, item_key }], ordered? }] }` (cùng dạng kiện như `reconfigure`, không cần `expected_version` hay `reason`). **Không ghi gì.** Trả `{ parcels: [{ parcelNo, boxCode, auto, ok, message, code, fillRatio, estimatedWeightG, packagingCostVnd, placing: [{ orderId, itemKey }] }], ok, packagingCostVnd, currentPackagingCostVnd }`. `code` = mã lỗi của kiện không xếp được (`PACKING_BOX_DOES_NOT_FIT`, `PKG_BOX_OUT_OF_STOCK`); `warning` = lời nhắc KHÔNG chặn lưu khi thứ tự đặt người đóng chọn (`ordered: true`) chưa đúng luật an toàn (kiện vẫn `ok: true`); thùng không chứa vừa theo thứ tự đó thì `ok: false`, `code: PACKING_ORDER_INVALID`; `placing` = thứ tự đặt món bộ giải tính cho kiện xếp được (điểm bắt đầu hợp lệ khi người đóng tự chọn thứ tự). Kiện không vừa / hết thùng / sai thứ tự đặt báo ở đúng kiện đó (`ok: false`, `message`), các kiện khác vẫn có kết quả. `packagingCostVnd` tổng chỉ có khi mọi kiện `ok`. |
| 🆕 POST | `/order-groups/:groupId/packing-plan/reconfigure-instruction` | Packaging Staff, Admin | **MỚI (28/12/2026, AOFP-881)** — dịch câu nói của người đóng thành chỉ dẫn cấu hình. Body `{ text (3–300 ký tự), parcel_count }`. Chỉ gửi câu chữ + số kiện cho AI; AI không thấy đơn hàng, không quyết định cách xếp. Trả `{ action: set_bottom_pad \| remove_bottom_pad \| none, parcel_no (null = mọi kiện thùng), material_type (bubble_wrap \| kraft_paper \| air_pillow \| tissue_paper), layers (1–3), unsupported: string[], model }`. Không ghi gì, không phát tin realtime; web áp vào bản đang sửa rồi gọi `reconfigure-preview`. AI lỗi / chưa cấu hình → 503 `PACKING_INSTRUCTION_AI_UNAVAILABLE`. **Lót đáy (AOFP-881):** mỗi kiện của `reconfigure` / `reconfigure-preview` nhận thêm `bottom_pad: { material_type, layers }` (chỉ thùng carton; túi niêm phong → 422 `PACKING_PAD_UNAVAILABLE`, kho chưa có vật tư loại đó cũng vậy). Lớp lót chiếm chiều cao lòng thùng (xốp hơi 5 mm/lớp, giấy kraft 2, gối hơi 20, giấy pelure 1): BE xếp trong lòng thùng đã hạ, **toạ độ `z` của món tính từ mặt trên lớp lót**; vật tư lót cộng vào `materials` (trừ tồn, tính tiền). Kế hoạch trả `parcels[].bottomPad: { materialType, code, name, layers, thicknessMm } \| null`. Tính lại / đổi thùng / chuyển món thì bỏ lớp lót. **`GET …/reconfigure-options` (AOFP-881):** mỗi món trả thêm `volumeMm3` và `shapesMm` (mọi dáng đặt được `[dài, rộng, cao]` theo hướng cho phép + mức gập, như bộ xếp tính, gồm đệm hàng dễ vỡ) để web tự ước tỉ lệ lấp đầy của từng thùng và loại thùng mà món không lọt, không gọi máy chủ cho từng thùng. Kiện không xếp vừa thùng chỉ định: câu báo nêu món không lọt lòng thùng và dáng gọn nhất của nó, hoặc "hàng chiếm khoảng N% thể tích" khi quá khít. Thùng đang chọn không còn đủ cao vì lớp lót → 422 `PACKING_BOX_DOES_NOT_FIT` với câu "lót đáy dày X mm thì lòng thùng chỉ còn cao Y mm…". **Kích thước vật liệu đệm (AOFP-881):** `PATCH /packaging-materials/:code` nhận thêm `length_cm`, `width_cm` (1–500) và `height_cm` = độ dày một lớp (0,01–50 cm) cho vật liệu đệm; thùng / túi gửi các trường này → 400 `PKG_MATERIAL_INVALID_DEFINITION`. `POST /packaging-materials` lưu 3 số này cho vật liệu đệm (không bắt buộc). Lớp lót đáy dùng độ dày đã khai; chưa khai thì mặc định theo loại (xốp hơi 5 mm, giấy kraft 2, gối hơi 20, giấy pelure 1). `GET …/reconfigure-options` trả thêm `padLayerMm` (loại vật tư lót kho đang có → độ dày một lớp, mm). **Lớp lót thay đệm dưới (AOFP-881, 29/12/2026):** món dễ vỡ ĐẶT ĐỨNG nằm ngay trên lớp lót không tính thêm đệm phía dưới (bớt `min(độ dày lót, đệm một phía)` chiều cao); bộ xếp thử cách này trước, có món như vậy không nằm trên sàn thì xếp lại như thường. Kế hoạch trả `bottomPad.cushionCreditMm` (0 = không bớt); `reconfigure-options` trả `padCreditMm` theo món. **Tỉ lệ lấp đầy** của kiện có lót = (hàng + lớp lót) / lòng thùng thật. **Vật tư tự chọn (AOFP-881, 29/12/2026):** mỗi kiện của `reconfigure` / `reconfigure-preview` nhận `materials: [{ code, quantity 0–99 }]` THAY danh sách hệ thống tính theo luật (không gồm lớp lót đáy; bỏ trống = theo luật). Mã không có trong danh mục → 400 `PACKING_RECONFIGURE_INVALID`; bỏ vật tư mà luật yêu cầu chỉ trả `warning`. Kế hoạch trả `parcels[].materialsCustom`. `reconfigure-preview` trả thêm theo kiện `materials` (kèm `costVnd`) và `boxPriceVnd`; `reconfigure-options` trả thêm `materials` (danh mục: mã, tên, đơn vị, giá). |
| 🔄 POST | `/order-groups/:groupId/packing-plan/reconfigure` | như cũ | `box_code` nhận thêm `"auto"`: hệ thống thử lần lượt từ túi / thùng nhỏ nhất **còn trống** tới khi chứa vừa các món của kiện. Thùng chỉ định giữ chỗ trước, kiện `auto` lấy trong phần còn lại. Không cái nào vừa → 422 `PACKING_BOX_DOES_NOT_FIT` ("chia bớt món sang kiện khác"). **Thứ tự đặt tự chọn (`ordered: true`)**: BE xếp lại VỊ TRÍ theo đúng thứ tự gửi lên (món đặt trước nằm dưới; `packInOrder`), nên các bước và hình 3D khớp nhau, không bao giờ có món lơ lửng. Thử đúng luật trước; không được thì chỉ xét vật lý và trả lời nhắc KHÔNG chặn ("Kiện N — thứ tự bạn chọn chưa đúng luật an toàn: …"), lúc lưu ghi vào `adjustments[0].detail` ("Lưu ý: …"). `box_code: auto` thì lấy thùng lớn hơn kế tiếp nếu thùng nhỏ nhất không chứa vừa theo thứ tự đó. Thùng chỉ định không chứa vừa theo thứ tự đó → 422 `PACKING_ORDER_INVALID`. |

- Web: form Cấu hình lại mỗi kiện một thẻ; kéo món sang thẻ khác hoặc thả vào ô "Thêm kiện"; ô chọn thùng có mục "Hệ thống tự chọn"; mỗi lần đổi gọi `reconfigure-preview` (chờ 400 ms) và hiện kết quả trên từng thẻ. Kiện rỗng không gửi lên. "Bỏ kiện" dồn món sang kiện bên cạnh.
- App React Native: chưa đổi (vẫn chọn thùng tay, chưa có xem thử).

## 74. 🆕 29/12/2026 — Chuyến hỏa tốc nhiều khách (AOFP-769)

| | Route | Quyền | Ghi chú |
|---|---|---|---|
| 🆕 POST | `/shipments/express-trip/quote` | Coordinator, Admin | Body `{ order_group_ids: [2–10 nhóm, đúng thứ tự giao] }`. **Không ghi gì.** Trả `{ stops: [{ orderGroupId, groupCode, parcelCount, arriveAt, extraMinutes, deadline, problems }], totalMinutes, totalCostVnd, limits: { maxExtraMinutes, maxStops }, ok }`. `problems` gồm `too_far` (đi thêm quá lâu), `late` (trễ hẹn) |
| 🆕 POST | `/shipments/express-trip` | Coordinator, Admin | Body như trên + `note?`. Tính lại rồi tạo mỗi nhóm một vận đơn, gọi một tài xế Ahamove. Trả `{ tripCode, carrierOrderCode, shipments: [{ id, orderGroupId, trackingCode }] }` |
| 🆕 POST | `/shipments/express-trip/:tripCode/cancel` | Coordinator, Admin | Huỷ cả chuyến khi tài xế chưa lấy hàng; mọi nhóm về `packed`. Trả `{ cancelled }` |
| 🆕 PUT | `/shipping/express-trip-limits` | Admin | `{ max_extra_minutes (1–60, mặc định 10), max_stops (2–10, mặc định 5) }`. `GET /shipping/settings` trả thêm `expressTrip` |
| 🔄 POST | `/shipments/:id/carrier/cancel` | như cũ | Vận đơn nằm trong chuyến hỏa tốc → 409 `SHP_EXPRESS_TRIP_CANCEL_TOGETHER` |

**Mã lỗi mới:** `SHP_EXPRESS_TRIP_TOO_SMALL` (400), `SHP_EXPRESS_TRIP_EXPRESS_ONLY` (409), `SHP_EXPRESS_TRIP_OVER_LIMIT` (409, `details.problems` hoặc `details.maxStops`), `SHP_EXPRESS_TRIP_CANCEL_TOGETHER` (409), `SHP_EXPRESS_TRIP_NOT_FOUND` (404).

- Web: tab "đã đóng gói" ở Vận chuyển có nút "Gom chuyến hỏa tốc" khi có từ 2 nhóm hỏa tốc chờ; vận đơn trong chuyến hiện các khách cùng chuyến và nút "Huỷ cả chuyến".
- App React Native: chưa có màn gom chuyến.

## 75. 🆕 31/12/2026 — Kiện giao thất bại đã về kho: giao lại nguyên kiện hoặc nhập lại kho (issue #656)

Kho nhận kiện (`POST /shipments/:id/receive-return`) → **mỗi kiện một phiếu** `failed_delivery` ở trạng thái mới `waiting_decision`. Kho giữ nguyên kiện, chưa mở. Chủ cửa hàng hoặc Admin chọn một trong hai:

| | Route | Quyền | Ghi chú |
|---|---|---|---|
| 🆕 POST | `/returns/:id/redeliver` | Store Owner, Admin | Giao lại nguyên kiện. Body `{ expected_version, reason_code, customer_agreed, expected_total, to_location?, pickup_shift_id?, delivery_note? }`. Phiếu → `closed`, `outcome: redelivered`; kiện có vận đơn hãng mới. `bookingError` khác `null` = hãng chưa nhận, Điều phối tạo lại ở trang Giao hàng |
| 🆕 POST | `/returns/:id/restock` | Store Owner, Admin | Không giao lại. Body `{ expected_version, note? }`. Phiếu → `received`, `outcome: restocked`, kho kiểm bằng `/returns/:id/inspect` như cũ |
| 🆕 POST | `/returns/:id/new-order` | Store Owner, Admin | Đã nhập kho xong mà khách muốn mua lại: tạo đơn `GL-…` đúng các món của kiện, đi qua lấy hàng và đóng gói. Body `{ expected_version, customer_agreed, expected_total }` |
| 🆕 POST | `/returns/:id/new-order/decline` | Store Owner, Admin | Kho không đủ hàng để gửi lại: khép phần này và báo khách |
| 🔄 GET | `/returns`, `/returns/:id` | như cũ | Thêm trạng thái `waiting_decision`, `parcel` (kiện, người nhận, `goodsVnd`, `shipVnd`, `redeliverFeeVnd`, `trips[]`), `outcome`; chi tiết phiếu thêm `newOrder { code, inStock }` |
| 🔄 GET | `/shipments/pickup-shifts` | thêm Store Owner | Để chọn ca lúc giao lại |

**Ai trả phí giao lại:** `customer_unreachable`, `customer_rescheduled`, `customer_refused`, `wrong_address` → khách trả; `area_inaccessible`, `other` → shop trả. Phí mỗi lượt = đủ phí giao khách trả lúc đặt (đơn nhiều kiện mà giao lại một kiện vẫn tính một lượt; kiện chung nhiều đơn lấy mức cao nhất, không cộng), cộng dồn cho mỗi lần giao hỏng do khách. Phí chuyến về shop chịu, không thu khách. Khách trả thì `customer_agreed` phải là `true`.

**Mã lỗi mới:** `RMA_PARCEL_NOT_WAITING`, `RMA_REDELIVER_TOTAL_CHANGED` (số tiền trên màn đã cũ), `RMA_CUSTOMER_NOT_AGREED`, `RMA_ADDRESS_REQUIRED` (sai địa chỉ mà chưa sửa), `RMA_RENEW_NOT_ALLOWED`, `RMA_RENEW_OUT_OF_STOCK`.

- Vận đơn nhiều kiện: kiện khác giao tiếp bình thường; nhóm đơn chỉ kết thúc khi mọi kiện có kết quả. Hủy lần giao lại trước khi hãng lấy thì phiếu mở lại `waiting_decision`.
- Nhãn in sau khi giao lại chỉ gồm kiện giao lại, đúng địa chỉ đã sửa. Nhãn thường cũng in địa chỉ Điều phối đã sửa (trước đây in địa chỉ gốc của đơn).
- Website: `GET /storefront/orders/:id` thêm `redelivery { tripNo, extraFee, … } | null`; Open API nhận thêm `redelivery` trong báo trạng thái đơn.
- Thông báo mới `parcel_waiting_decision` cho Admin và Chủ cửa hàng; link mở đúng phiếu (`?slip=<id>`).
- Mô phỏng ở trang Giao hàng: Giao thất bại chọn được lý do, `reason_code` gửi kèm như hãng thật.
- Vận đơn không có hãng (shop tự giao) và phiếu cũ giữ luồng cũ: kho nhận xong thì kiểm luôn.

## 02/01/2027 — Khu hết ô (AOFP-918)

| Phương thức | Đường dẫn | Vai trò | Ghi chú |
|---|---|---|---|
| 🆕 POST | `/warehouse/zones/:zoneId/racks/cells` | Admin | Thêm ô vào 1 tầng của kệ đã có. Body `{ aisle, side, bay, tier, category_code, cells: [{ size?, color_code? }], capacity_per_cell }`. Ô mới nối sau ô cuối, trả các ô vừa tạo. Lỗi `WH_RACK_NOT_FOUND`, `WH_TIER_FULL`, `WH_BIN_WRONG_CATEGORY`, `WH_SIZE_NOT_IN_SCALE` |
| 🆕 POST | `/warehouse/warehouses/:warehouseId/rack-requests` | Admin, Warehouse | Báo Admin khu hết ô. Body `{ zone_id, category_code }`, trả `{ sent }`; cùng khu + loại trong 30 phút thì `sent: false` |

- Thông báo mới `rack_needed` cho Admin, link `/app/admin/warehouse?area=warehouse&warehouse=layout&zone=<id khu>`.
