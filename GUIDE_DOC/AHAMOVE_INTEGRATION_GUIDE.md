# Ahamove — giao hỏa tốc (01/12/2026, AOFP-381 → AOFP-385)

> Từ 01/12/2026 shop **không tự giao** nữa. Nhóm hỏa tốc (khách AURELLE chọn, hẹn nhận trong 3 giờ)
> giao qua **Ahamove**; nhóm thường giao qua **GHN**. Khâu giao hàng chỉ chạy **môi trường demo**
> (Ahamove staging, GHN dev) — không lên production.
>
> Nguồn: tài liệu Ahamove API v3 tại developers-stg.ahamove.com (đọc 01/12/2026).

## 1. Luồng nghiệp vụ

```
Khách AURELLE chọn "Hỏa tốc" lúc đặt
  → BE hỏi Ahamove ước tính cước + thời gian chạy từ kho tới địa chỉ khách
    (quá 2 giờ chạy — tức quá 3 giờ khi tính 1 giờ đóng gói — thì không cho chọn)
  → nhóm riêng, ưu tiên hỏa tốc, hạn đóng gói = giờ đặt + 1 giờ, hạn giao = giờ đặt + 3 giờ
  → lấy hàng → đóng gói
  → Coordinator: POST /shipments { order_group_id }   (bỏ trống hãng = tự chọn AHAMOVE)
  → BE tạo đơn Ahamove (dịch vụ SGN-BIKE), mỗi kiện 1 đơn, mã kiện là tracking_number
  → Ahamove tìm tài xế → webhook báo trạng thái → vận đơn + nhóm đơn đổi theo
  → tên + SĐT tài xế lên vận đơn, báo sang AURELLE cho khách gọi
```

| Trường hợp | Kết quả |
|---|---|
| Nhóm hỏa tốc chọn GHN / hãng khác | 409 `SHP_EXPRESS_CARRIER_REQUIRED` |
| Nhóm thường chọn AHAMOVE | 409 `SHP_AHAMOVE_EXPRESS_ONLY` |
| Nhóm hỏa tốc gộp vào chuyến (`POST /shipments/batch`) | 409 `SHP_EXPRESS_CARRIER_REQUIRED` — dùng `POST /shipments/express-trip` (mục 7) |
| Tạo vận đơn không chọn hãng (nhóm thường, không phải Tiki) | 400 `SHP_CARRIER_REQUIRED` |
| Chưa có hãng AHAMOVE trong danh mục | 409 `SHIP_EXPRESS_CARRIER_MISSING` |
| `GET /shipping/quote/:groupId` | Nhóm hỏa tốc chỉ ra báo giá Ahamove; nhóm thường không có Ahamove |

**Không có tài xế nhận:** Ahamove tự huỷ đơn (staging khoảng 10 phút với SGN-BIKE, ghi chú
"Auto cancel, no driver accepted"). BE nhận trạng thái `cancel` → kiện huỷ → vận đơn `cancelled`,
nhóm về `packed` → Coordinator bấm tạo vận đơn lại (`POST /shipments`, gọi Ahamove tìm tài xế lần nữa). Khi demo,
vào tab **Kiểm thử** của Business Portal STG bấm chuyển trạng thái trong khoảng 10 phút đó.

## 2. Phí hỏa tốc thu khách

```
phí = đúng cước Ahamove báo cho địa chỉ khách, khóa lúc đặt
(25/12/2026 bỏ: phí xử lý 10.000đ, làm tròn 5.000đ, mức trần 100.000đ, miễn ship từ 1.000.000đ)
```

- Báo giá theo 1 kiện ước tính 1 kg, 30×20×10 cm (lúc đặt chưa đóng gói). Cước xe máy Ahamove
  tính chủ yếu theo quãng đường.
- Cùng địa chỉ trong 10 phút thì dùng lại báo giá (không gọi lại Ahamove).
- Ahamove lỗi mạng / chưa cấu hình → dùng mức dự phòng **45.000đ**, vẫn cho đặt.
- Ahamove báo không phục vụ địa chỉ / ngoài giờ → không cho chọn hỏa tốc (`outside_area`).
- Cước thật khi tạo đơn ghi vào vận đơn như GHN (đối soát phí thu khách với cước hãng).
- Website AURELLE gửi thêm `street` (số nhà, đường) cho `GET /storefront/delivery-options`.

## 3. Trạng thái Ahamove → trạng thái OptiPack

BE đổi trạng thái Ahamove sang mã kiểu GHN rồi chạy chung luồng sự kiện hãng
(`be/src/modules/carriers/utils/ahamove-status.util.ts`):

| Ahamove | Mã kiểu GHN | Vận đơn |
|---|---|---|
| IDLE / ASSIGNING | `ready_to_pick` | Chờ lấy hàng |
| ACCEPTED (BOARDED / ARRIVED) | `picking` | Chờ lấy hàng (tài xế đang tới) |
| IN PROCESS | `delivering` | Đang giao |
| COMPLETED + điểm giao COMPLETED | `delivered` | Đã giao |
| COMPLETED / IN PROCESS + điểm giao FAILED | `delivery_fail` | Giao thất bại |
| sub_status IN_RETURN | `returning` | Đang hoàn |
| sub_status RETURNED | `returned` | Đã hoàn (kho vẫn quét nhận) |
| CANCELLED | `cancel` | Kiện huỷ |

Lưu ý của Ahamove: COMPLETED **chưa chắc** đã giao được — phải xem trạng thái điểm giao.
Nút **mô phỏng trạng thái hãng** trên màn Giao hàng dùng được cho vận đơn Ahamove (chỉ đổi DB).

## 4. Cài đặt (staging)

1. Đăng ký đối tác tại business.ahamove.com/integration-request → Ahamove gửi API key staging.
2. Điền `be/.env` (mẫu ở `be/.env.example`, mục Ahamove):
   - `AHAMOVE_API_KEY`, `AHAMOVE_MOBILE` (SĐT tài khoản, dạng 84…) — hoặc `AHAMOVE_TOKEN` dán sẵn.
   - `AHAMOVE_PICKUP_ADDRESS`, `AHAMOVE_PICKUP_PHONE` (kho), tuỳ chọn `AHAMOVE_PICKUP_LAT/LNG`.
   - `AHAMOVE_WEBHOOK_SECRET` (tự đặt chuỗi bí mật).
   - Chưa có key: để trống → **chế độ mock** (không gọi mạng, cước 30.000đ + 5.000đ/kg trên 3 kg,
     chạy 45 phút). Có thể ép bằng `AHAMOVE_MODE=mock`.
3. Tạo hãng trong danh mục: `npx ts-node -r dotenv/config scripts/seed-ahamove-carrier.ts`.
4. Xoá 2 hãng mẫu (AOFP-385): `npx ts-node -r dotenv/config scripts/remove-sample-carriers.ts --apply`
   (bỏ `--apply` để chạy thử; hãng mặc định đang là hãng mẫu → đổi sang GHN).
5. Đổi tên trường dữ liệu cũ: `npx ts-node -r dotenv/config scripts/migrate-express-carrier-flag.ts --apply`
   (`requires_self_delivery` → `requires_express_carrier`, bỏ `shipments.shipper_id` + index).
6. Webhook: trên Business Portal STG (Tích hợp → Webhook) khai URL
   `https://<domain API>/carriers/ahamove/webhook`, xác thực kiểu `apikey` hoặc `Bearer`
   với giá trị `AHAMOVE_WEBHOOK_SECRET`.
7. Đổi trạng thái đơn thử: tab **Kiểm thử** trên Business Portal STG (cần Ahamove cấp quyền),
   hoặc app AhaDriver STG (Android, tài xế trong 1 km quanh kho).

**Token:** lấy token mới làm token cũ hết hạn ngay. BE giữ 1 token trong bộ nhớ và chỉ lấy lại khi
gặp 401; nếu nhiều nơi cùng dùng 1 tài khoản, nên dán `AHAMOVE_TOKEN` cố định.

## 5. Mã lỗi hãng mới

| Mã | Khi nào |
|---|---|
| `CARRIER_OUTSIDE_SERVICE_HOURS` | Ahamove `INVALID_SERVICE_HOUR` — ngoài giờ phục vụ |
| `CARRIER_COD_NOT_ALLOWED` | Tài khoản chưa được duyệt thu hộ / vượt hạn mức COD |
| `CARRIER_NOT_SUPPORTED` | Gọi chức năng Ahamove không có (tính phí theo mã quận của GHN) |

Mã lỗi Ahamove khác: `INVALID_DELIVERY_AREA`, `INVALID_PICKUP_AREA`, `INVALID_MAX_DISTANCE`,
`SERVICE_NOT_VALID_AT_PICKUP` → `CARRIER_ROUTE_NOT_SUPPORTED`; `INVALID_PHONE_NUMBER` →
`CARRIER_INVALID_PHONE`; `NOT_AUTHORIZED` → `CARRIER_UNAUTHORIZED`.

## 6. Giới hạn

- Ahamove không có nhãn vận đơn: "In nhãn" trả 1 trang HTML ghi mã đơn Ahamove để dán lên kiện.
- Nhóm nhiều kiện → mỗi kiện 1 đơn Ahamove (có thể nhiều tài xế); đi trong chuyến (mục 7) thì mọi kiện chung 1 đơn.
- Tài liệu Ahamove không ghi giới hạn số request, chính sách gửi lại webhook, giới hạn cân/kích
  thước của SGN-BIKE và phí huỷ — cần hỏi support@ahamove.com nếu dùng thật.
- Đã lấy hàng (IN PROCESS) thì Ahamove không cho huỷ (`cancelled = false`).

## 7. 🆕 29/12/2026 — Chuyến hỏa tốc nhiều khách (AOFP-769)

Một đơn Ahamove ghé nhiều điểm: `path[0]` là kho, `path[1..n]` là các khách theo thứ tự Điều phối xếp.
Mỗi kiện là một điểm, có `tracking_number` và `cod` riêng. Mỗi nhóm đơn vẫn có vận đơn riêng.

- **Mã:** kiện ở điểm thứ i mang mã `{mã đơn Ahamove}-{i}`; các vận đơn chung `trip_code`.
- **Điều kiện đi chung:** khách thêm vào làm chuyến dài thêm không quá 10 phút, mọi khách kịp hạn 3 giờ,
  tối đa 5 kiện. Admin đổi được hai số (`PUT /shipping/express-trip-limits`).
- **Số phút đi thêm** = thời gian Ahamove ước tính cho lộ trình có khách đó trừ lộ trình chưa có khách đó.
- **Trạng thái đọc theo từng điểm:** một khách giao thất bại không đụng khách khác; `IN_RETURN` / `RETURNED`
  của cả đơn chỉ áp cho điểm thất bại.
- **Huỷ:** chỉ huỷ được cả chuyến, khi tài xế chưa lấy hàng. Hãng từ chối lúc tạo thì mọi nhóm về "đã đóng gói".
- **Cước:** chia đều cho các kiện, phần lẻ vào kiện đầu.

Chưa kiểm với Ahamove thật: số điểm tối đa của SGN-BIKE (quá thì trả `INVALID_MAX_STOP_POINT` →
`CARRIER_ROUTE_NOT_SUPPORTED`), đơn vị của `duration` (code hiểu là giây), callback từng điểm có kèm đủ `path` không.
Giờ tới chưa gồm thời gian chờ tài xế nhận đơn.
