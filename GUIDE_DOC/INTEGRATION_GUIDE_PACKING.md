# Hướng dẫn FE tích hợp API Đóng gói (Packing)

> **Trạng thái FE (21/10/2026):** ✅ đã nối đủ mọi route trong tài liệu này (màn đóng gói dùng `packing-plan`). ❗ Còn thiếu: **3.4.1 Nguồn thùng** (`box-sources`, `box_source` khi niêm phong) — xem `FE_UPDATE_CHECKLIST.md` mục 1.1.
> **Thay đổi gần nhất:** 21/10 — 3.4.1 nguồn thùng mới/tái sử dụng, 6.2 báo cáo thêm `boxSource`. 18/10 — chấp nhận là bắt đầu đóng ngay; `undo-approve` (2.3.1).
> Lịch sử thay đổi theo ngày: `CLAUDE.md` (nhật ký).

Tài liệu gom **mọi API đóng gói** vào một chỗ, theo thứ tự màn hình FE cần dựng. Lấy hàng: `INTEGRATION_GUIDE_FULFILLMENT.md`; giao/hoàn: `INTEGRATION_GUIDE_SHIPPING.md`; kho: `INTEGRATION_GUIDE_WAREHOUSE.md`.

---

## 0. Đọc trước 5 phút

### 0.1 Quy ước chung

- **Base URL:** cùng backend (mặc định `http://localhost:3000`). Mọi route cần header `Authorization: Bearer <access_token>`.
- **Response thành công:** JSON trực tiếp, field **camelCase** (`orderGroupId`, `parcelNo`). **Body gửi lên dùng snake_case** (`expected_version`, `box_code`).
- **Response lỗi:**
  ```json
  { "success": false, "error_code": "PACKING_VERSION_CONFLICT", "message": "…", "details": null, "timestamp": "…", "path": "…" }
  ```
  FE chỉ nên rẽ nhánh theo `error_code`, hiển thị `message` cho người dùng.
- **ID dùng trong URL là `groupId`** (id của nhóm đơn — `orderGroupId`), không phải id của kế hoạch. Mỗi nhóm có **tối đa 1 kế hoạch đang hoạt động**.
- **Kiện** được định danh bằng `parcelNo` (1..N trong cả nhóm, đánh lại sau mỗi lần chỉnh).
- **Món** được định danh bằng `itemKey` dạng `SKU#số` (2 áo cùng SKU = `TEE#1`, `TEE#2`).
- Đơn vị: kích thước **mm**, khối lượng **g** trong kế hoạch; riêng cân thật gửi lên là **kg**.

### 0.2 Khóa lạc quan `version` (QUAN TRỌNG)

Hầu hết thao tác ghi cần `expected_version` = `plan.version` **lúc người dùng xem**. Backend tăng `version` sau mỗi thay đổi người dùng thấy được.

```ts
// Mẫu dùng cho MỌI thao tác ghi
async function act(path: string, body: object) {
  const { plan } = await api.post(`/order-groups/${groupId}/packing-plan/${path}`, {
    expected_version: currentPlan.version,
    ...body,
  });
  setCurrentPlan(plan); // luôn thay bằng plan trả về, KHÔNG tự cộng version
}
```

- Lỗi `409 PACKING_VERSION_CONFLICT` = có người khác vừa đổi → **tải lại** `GET …/packing-plan` rồi cho người dùng thao tác lại. Không tự retry mù.
- **Ngoại lệ không cần `expected_version`:** `scan` (quét liên tục), `assign`, `GET`.
- Hướng dẫn AI (`…/guide`) **không** tăng version.

### 0.3 Vòng đời — FE chỉ cần nhớ sơ đồ này

```
Nhóm đơn:  … → picked ─(tự tính ≤10 s)→ pending_approval ─(duyệt)→ approved_for_packing ─(kiện cuối niêm phong)→ packed → (giao hàng)
Kế hoạch:       computing → ready ─(chấp nhận & bắt đầu đóng)──────────────────────→ packing ───────────────→ packed
                              └─ rejected (từ chối) ─ recompute | manual | back-to-picking (🆕 09/10)
                 failed (lỗi dữ liệu, vd thiếu hồ sơ SKU; hoặc kẹt computing > 5 phút) ─ sửa dữ liệu rồi "Tính lại"
Kiện:      pending ─(niêm phong + cân)→ sealed | held (lệch cân, chờ người khác xem) ─ accept/reweigh → sealed | reopen → pending
           sealed ─(unseal)→ pending ;   to_unpack ─(unpack)→ voided   (đơn bị hủy sau khi đã đóng)
```

**Không có bước chốt riêng ở Admin hay API "Tạo kế hoạch".** Khi nhóm sang `picked`, cron backend tự tính (BRKGA, vài trăm ms; CP-SAT chạy nền để chứng minh tối ưu), tự gán Packaging Staff ít việc nhất và gửi thông báo `packing_assigned`. Admin chỉ cần gán lại khi cần. FE chỉ **thăm dò**:

- Nhóm vừa `picked`, `GET …/packing-plan` trả `{ "plan": null }` → chờ 3 s hỏi lại.
- `plan.status === 'computing'` → chờ 3 s hỏi lại. 🆕 (09/10/2026) Bộ giải chỉ chạy vài giây; nếu app backend dừng giữa lúc tính, cron tự đánh kế hoạch `computing` quá **5 phút** thành `failed` (`failureReason`: "Quá thời gian tính (tiến trình bị dừng giữa chừng) — bấm Tính lại.") — FE không bị kẹt màn "Đang tính" mãi.
- `plan.status === 'failed'` → hiện `plan.failureReason` (VD "Hồ sơ SKU X chưa sẵn sàng") + nút **Tính lại** sau khi người dùng sửa dữ liệu. Backend **không** tự tính lặp.
- `plan.cpSatPending === true` → kế hoạch dùng được ngay; nhãn "tối ưu" sẽ cập nhật sau → thăm dò thưa (10 s) nếu muốn hiện nhãn mới.

`approved` chỉ còn là trạng thái tương thích cho dữ liệu cũ; không cần migration. FE phải chấp nhận `/approve` trả `packing` trước khi dùng backend mới.

Nhánh quay lại: kế hoạch `packing` (hoặc `approved` cũ) → `ready`, nhóm `approved_for_packing` → `pending_approval` bằng `undo-approve`, chỉ trước khi từng niêm phong. Sau đó vẫn chấp nhận và bắt đầu đóng ngay bằng `approve`.

### 0.4 Phân quyền theo vai trò

| Vai trò                | Làm được                                                                                                                     |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| **Packaging Staff**    | Xem, tính lại, duyệt, từ chối, đóng thủ công, đổi thùng/chuyển món, giao người đóng, quét/niêm phong/xem lại kiện, hoàn tác |
| **Warehouse Staff**    | Xem, đổi thùng **lúc đang đóng**, hướng dẫn, bắt đầu/quét/niêm phong, báo sự cố, tháo kiện, hoàn tác (kế hoạch còn đang đóng) |
| **Admin**              | Tất cả                                                                                                                       |
| **Store Owner**        | Xem; cài đặt + báo cáo; hoàn tác kiện **sau khi nhóm đã `packed`**                                                           |
| **Shipping Coordinator** | Chỉ xem (GET, summary)                                                                                                    |

Gửi sai vai trò → `403`. Ẩn nút theo vai trò ở FE, nhưng **không** coi đó là bảo mật.

---

## 1. Màn "Hàng chờ đóng gói" (`/app/packing`)

### 1.1 Lấy danh sách nhóm cần đóng

Danh sách mặc định là **việc của người đang đăng nhập** (`<userId>`). Lấy nhóm đã được giao bằng API nhóm đơn có sẵn:

```
GET /order-groups?assigned_packer_id=<userId>&fulfillment_status=pending_approval
GET /order-groups?assigned_packer_id=<userId>&fulfillment_status=approved_for_packing
GET /order-groups?assigned_packer_id=<userId>&fulfillment_status=packed
```

- `assigned_packer_id` là ObjectId của **người đóng** trên kế hoạch `is_active: true`; khác `assigned_staff_id` (người **lấy** hàng). ID sai → `400 VALIDATION_ERROR`.
- Backend lọc **trước phân trang**, kết hợp được với các bộ lọc cũ. `limit` mặc định 100, tối đa 200; trang kế dùng `before=<createdAt dòng cuối>`. Response vẫn là `OrderGroupResponse[]`; lấy thông tin kế hoạch bằng summary bên dưới.
- Sau khi gán/đổi người thành công, lần GET kế tiếp phản ánh ngay người mới; không cần chốt hoặc chấp nhận trước để xuất hiện trong danh sách. FE không tải danh sách chung rồi lọc người đóng sau khi đã phân trang.
- Mở trang/nhận thông báo giao việc thì tải lại; khi còn ở trang, thăm dò mỗi 10 giây. Đây là cập nhật bằng GET, không có push thời gian thực mới.
- Không có Packaging Staff hoạt động thì kế hoạch vẫn `ready`, chưa có người nhận; Admin xem danh sách không truyền `assigned_packer_id` và gán khi có nhân viên. Không truyền bộ lọc giữ hành vi danh sách chung hiện tại.
- 🆕 31/10/2026 — **Giao lại tự động mỗi phút** (giây 45): kế hoạch `ready`/`approved` chưa có người, hoặc người được giao đang nghỉ phép / bị khoá / không còn role Packaging Staff (role `2`) → giao cho Packaging Staff ít việc nhất và gửi thông báo `packing_assigned`. Kế hoạch đang `packing` giữ nguyên người. Chỉ ghi khi người giữ kế hoạch chưa đổi, nên không đè lượt "Giao cho tôi" hay giao tay vừa làm.
- Nhóm còn ở `picked` **chưa có người đóng** (kế hoạch đang tính, `failed` vì SKU chưa đo, hoặc `rejected`) → lọc `assigned_packer_id` không ra nhóm này. Tab "Đã lấy hàng" của Packaging Staff phải xem phạm vi **Tất cả**, không phải "Của tôi".

(Chi tiết bộ lọc khác: `INTEGRATION_GUIDE_FULFILLMENT.md`.)

### 1.2 Tóm tắt kế hoạch hàng loạt — **1 lần gọi cho cả bảng**

```
GET /packing-plans/summary?group_ids=<id1>,<id2>,…      (tối đa 200 id)
Role: Packaging, Warehouse, Shipping, Store Owner, Admin
```

```jsonc
{
  "summaries": [
    {
      "orderGroupId": "…",
      "status": "ready",              // computing | ready | approved | packing | packed | rejected | failed
      "version": 3,
      "proof": "optimal_global",      // optimal_global | optimal_in_model | heuristic | null
      "cpSatPending": false,
      "parcels": 2,
      "packagingCostVnd": 14500,
      "failureReason": null,
      "assignedPackerId": "…",
      "parcelCounts": { "pending": 2, "sealed": 0 }   // đếm theo trạng thái kiện
    }
  ],
  "groups": [                         // để hiện mã đơn thay vì ObjectId
    {
      "orderGroupId": "…",
      "orderNumbers": ["710000123"],
      "recipientName": "N**n",
      "units": 3,
      "skus": [{ "sku": "TEE-M-WHITE", "quantity": 2 }]
    }
  ]
}
```

Gợi ý trạng thái trong cùng danh sách: **Chờ chấp nhận** (`ready`) · **Đang đóng** (`packing`) · **Đã đóng** (`packed`); lỗi/từ chối hiện khi có. Không tạo bước "Đã duyệt — chờ bắt đầu".

---

## 2. Màn làm việc của một nhóm (`/app/packing/:groupId`)

### 2.1 Xem kế hoạch

```
GET /order-groups/:groupId/packing-plan
Role: Packaging, Warehouse, Shipping, Store Owner, Admin
→ { "plan": PackingPlanResponse | null }
```

Các field FE dùng nhiều nhất (đầy đủ ở Swagger):

```ts
interface PackingPlan {
  id: string; orderGroupId: string;
  version: number;                       // dùng làm expected_version
  status: 'computing'|'ready'|'approved'|'packing'|'packed'|'rejected'|'failed'|'superseded';
  failureReason: string | null;
  proof: 'optimal_global'|'optimal_in_model'|'heuristic' | null;  // nhãn YẾU NHẤT các đơn
  cpSatPending: boolean;
  source: 'solver' | 'manual';           // manual = đóng thủ công sau từ chối
  totals: { parcels: number; packagingCostVnd: number; estimatedWeightG: number; avgFill: number };
  catalogStale: boolean;                 // 🆕 05/11 — danh mục thùng/vật tư/luật đổi sau lúc tính (chỉ GET)
  catalogChanges: string[];              // 🆕 05/11 — VD "Thùng M2 mới được thêm (Thùng M2)." — hiện nguyên văn
  orders: {                              // mỗi đơn một khối giải thích
    orderId: string; platformOrderId: string | null;
    status: 'ok'|'partial'|'no_fit'|'canceled';      // ≠ ok ⇒ chưa duyệt được
    unplaced: { itemKey: string; code: string; reason: string }[];
    proof: string; lowerBoundParcels: number;
    explanation: string[];               // dòng "Vì sao phương án này?"
    strategy: string;                    // 'exhaustive' | 'brkga' | 'manual'
    cpSat: string;                       // 'pending' | 'done' | 'skipped' | 'unavailable'
    search: {…} | null;                  // 🆕 17/12 — các bước bộ giải (xem 2.7.0a)
    cpSatChecks: { boxes: string[]; status: 'feasible'|'infeasible'|'unknown'; wallMs: number }[];
    cpSatChecked: number;
    overParcelLimit: boolean;            // true ⇒ duyệt phải kèm override_reason
    stockSuggestion: {…} | null;         // gợi ý nhập thêm thùng (xem 2.6)
  }[];
  parcels: {
    parcelNo: number; orderId: string; platformOrderId: string | null;
    status: 'pending'|'sealed'|'held'|'to_unpack'|'voided';
    box: { code: string; name: string; innerMm: Dims; outerMm: Dims; tareG: number; maxLoadG: number; priceVnd: number|null;
           cutFromInnerHeightMm: number|null }; // 🆕 08/11: thùng cắt hạ — innerMm/outerMm là số SAU cắt, đây là cao lòng gốc; null = không cắt (từ 22/12 luôn null, chỉ kế hoạch cũ còn)
    placements: { itemKey: string; sku: string; step: number; x:number;y:number;z:number; dx:number;dy:number;dz:number; orientation: string; folded: boolean }[]; // tọa độ mm cho 3D
    manualLayout: boolean;               // true ⇒ không có tọa độ thật, đừng dựng 3D
    fillRatio: number; estimatedWeightG: number; actualWeightKg: number | null;
    fillHint: { suggestInnerMm: Dims; suggestFill: number } | null; // 🆕 17/11 thùng đầy < 80% vì danh mục thiếu cỡ → cỡ lòng thùng nhỏ nhất xếp vừa
    isAbnormal: boolean;                 // lệch cân vượt ngưỡng
    materials: { name: string; quantity: number; unit: string; costVnd: number }[];
    materialsShortfall: { code: string; missing: number }[];   // thiếu thùng/vật tư/túi lúc niêm phong
    scannedCount: number; itemCount: number;
    guide: { source: 'ai'|'template'; summary: string; steps: { step:number; instruction:string; tip:string|null }[] } | null;
    boxComparison: BoxComparison | null; // 🆕 05/11/2026 — bảng so sánh thùng (mục 2.7.1); null = kiện nhập tay / dữ liệu cũ
    // + scans[], weighings[], reviews[], unpack, sealedBy, sealedAt, boxConsumed, hasFragile
  }[];
  rejection: { reasonCode: string|null; rejectedBy: string|null; rejectedByName: string|null /* 🆕 AOFP-322 */; ownerId: string|null; dueAt: string|null; overdue: boolean; resolution: 'recompute'|'manual'|'back_to_picking'|null } | null;   // 🆕 09/10: back_to_picking
  session: { assignedPackerId: string|null; startedAt: string|null; packMode: 'scan'|'quick'|null; parcelCounts: Record<string, number> };
  adjustments: { kind: string; detail: string; reason: string; note: string|null; at: string; oldBoxOutcome: 'unused'|'damaged'|null; wasteCostVnd: number }[];
  issues: …[]; activity: …[];
}
interface BoxComparison {               // 🆕 05/11/2026 — "vì sao thùng này mà không phải thùng khác" (mục 2.7.1)
  prefer: 'fewest_parcels' | 'cheapest' | 'lowest_total_vnd' | 'fullest';
  weights: { billable: number; packaging: number; fill: number; handling: number };   // 0.4 / 0.3 / 0.2 / 0.1
  rows: {
    boxCode: string; boxName: string; kind: 'box' | 'mailer';
    isChosen: boolean;                   // thùng kiện đang dùng
    eligible: boolean;                   // false ⇒ không dùng được, xem verdict
    rank: number | null;                 // 1 = tốt nhất theo luật ưu tiên của bộ giải; null khi eligible = false
    score: number;                       // 0–10, 1 chữ số thập phân; 0 khi eligible = false
    criteria: { billable: number; packaging: number; fill: number; handling: number } | null;  // điểm con 0–10
    billableWeightG: number | null; packagingCostVnd: number | null; fillRatio: number | null;
    lowFill: number | null; cuts: number | null;   // 🆕 22/12: số kiện carton đầy dưới 80% / số thùng cắt hạ, 2 bậc xếp hạng ngay sau số kiện; null = kế hoạch cũ
    folds: number | null; estimatedWeightG: number | null;
    available: number | null;            // thùng trống còn lại (đã trừ các kiện khác)
    verdict: string;                     // câu kết luận của dòng — hiện nguyên văn
  }[];
  scoresConsistent: boolean;             // false ⇒ có thùng điểm cao hơn mà xếp sau (hiện cảnh báo)
  summary: string;                       // câu tóm tắt — hiện nguyên văn trên bảng
  generatedAt: string;
}
```

**Dựng 3D:** mỗi `placements[]` là một khối hộp tại `(x,y,z)` kích thước `(dx,dy,dz)` **mm** bên trong `box.innerMm`, vẽ theo `step` tăng dần. Món `folded: true` là hàng mềm đã gập đôi. Bỏ qua kiện có `manualLayout: true`.

### 2.2 Tính lại (có điều kiện)

```
POST …/packing-plan/recompute                 Role: Packaging, Admin
{ "expected_version": 3,                      // bắt buộc nếu đã có kế hoạch
  "exclude_box_codes": ["BOX-L"],          // tùy chọn: không dùng các thùng này
  "prefer": "fullest" }                       // tùy chọn: fewest_parcels (mặc định) | fullest (ít kiện rồi đầy thùng nhất; thêm kiện chỉ khi vừa đầy hơn vừa rẻ hơn)
→ { "plan": … }
```

Dùng khi: kế hoạch `failed` (sau khi sửa hồ sơ SKU), `rejected`, hoặc muốn loại thùng hỏng. Chỉ chạy được ở `ready` / `failed` / `rejected`.

### 2.3 Chấp nhận & đóng gói

```
POST …/packing-plan/approve                   Role: Packaging, Admin
{ "expected_version": 3, "override_reason": "Khách yêu cầu tách kiện" }   // override_reason chỉ bắt buộc khi orders[].overParcelLimit = true
```

| Lỗi                             | HTTP | Ý nghĩa                                                       |
| ------------------------------- | ---- | ------------------------------------------------------------- |
| `PACKING_HAS_UNPLACED`          | 409  | Còn đơn `partial`/`no_fit` — chuyển món, đổi thùng, tính lại, hoặc từ chối |
| `PACKING_PARCEL_LIMIT_EXCEEDED` | 422  | Vượt số kiện tối đa mà thiếu `override_reason`                |
| `PACKING_SELF_APPROVE_FORBIDDEN` | 403 | 🆕 09/10 — kế hoạch `source: "manual"` do chính người gọi lập. Response hiện **không** trả người lập (`adjustments[]` không có `by`), nên FE bắt lỗi này và báo "Cần người khác duyệt kế hoạch thủ công" |

Một lần gọi vừa duyệt vừa bắt đầu: kế hoạch **`ready → packing`**, nhóm `pending_approval → approved_for_packing`, cùng một transaction. `version` tăng đúng 1; BE lưu `approved_by`/`approved_at` và `packing_started_by`/`packing_started_at` cùng người, cùng thời điểm; thêm đúng một `activity` loại `start`. Không trừ thùng/vật tư, không tự quét hay đánh dấu đã đóng xong.

Ví dụ với `expected_version: 3` (trích response; BE trả toàn bộ kế hoạch):

```json
{
  "plan": {
    "status": "packing",
    "version": 4,
    "approvedAt": "2026-10-18T14:00:00.000Z",
    "session": {
      "startedBy": "6a9fa00000000000000000aa",
      "startedAt": "2026-10-18T14:00:00.000Z"
    }
  }
}
```

FE đặt nhãn nút **"Chấp nhận & đóng gói"**, thay state bằng `plan` trả về rồi mở ngay phần quét/cân/niêm phong cùng hướng dẫn 3D. **Không gọi `/start` sau `/approve`, không hiện màn Approved trung gian.** Bấm lặp sau thành công trả `409 PACKING_WRONG_PLAN_STATUS`; xung đột version trả `409 PACKING_VERSION_CONFLICT` — tải lại kế hoạch, không tự gửi lại mù. Nhóm đã hủy hết đơn bị chặn bởi `409 ORD_GROUP_ALL_ORDERS_CANCELED`.

### 2.3.1 Quay lại chờ chấp nhận

```http
POST /order-groups/:groupId/packing-plan/undo-approve
Authorization: Bearer <access_token>
Content-Type: application/json

{ "expected_version": 4 }
```

**Quyền:** Packaging Staff, Admin. Dùng `plan.version`, không dùng version nhóm. Response `{ "plan": { ... } }` giữ cấu trúc hiện tại:

- Kế hoạch `packing` hoặc `approved` cũ → `ready`; nhóm `approved_for_packing` → `pending_approval` trong cùng transaction. `plan.version` tăng 1, `revision` giữ nguyên.
- Giữ cách xếp, thùng đã chọn, người được giao, chỉnh sửa và sự cố. **Xóa lượt quét ở mọi kiện**, người/giờ chấp nhận, người/giờ bắt đầu và lý do duyệt vượt số kiện. Lịch sử thêm `activity.kind = undo_approve` ghi người, giờ và số lượt quét bị xóa. Không hoàn tồn hoặc xóa hao hụt đã ghi nhận.
- Chỉ được quay lại nếu mọi kiện còn `pending`, chưa trừ thùng và chưa từng niêm phong/cân. Kiện `sealed`, `held`, `to_unpack`, `voided`, hoặc đã mở niêm phong lại đều bị chặn bởi `409 PACKING_UNDO_APPROVE_NOT_ALLOWED` (`details.parcelNos` là các kiện đang chặn).
- Sai version hoặc gửi lại request cũ → `409 PACKING_VERSION_CONFLICT`; sai trạng thái kế hoạch/nhóm → `409 PACKING_WRONG_PLAN_STATUS`. Nhóm hết đơn hoạt động → `409 ORD_GROUP_ALL_ORDERS_CANCELED`.

FE đặt nút **“Quay lại chờ chấp nhận”** tại phiên đang đóng, báo rõ tiến độ quét sẽ bị xóa. Sau thành công, thay kế hoạch bằng response, tải lại nhóm và hiển thị “Chờ chấp nhận” trong danh sách của người được giao. Khi chấp nhận lại, gọi `/approve` và quét lại từ đầu; giờ bắt đầu tính theo lần chấp nhận mới. Không gọi `/start` khi kế hoạch đang `ready`, không dùng `back-to-picking` cho thao tác này.

### 2.4 Chỉnh tay trước khi duyệt (kế hoạch `ready`)

**Mã lý do dùng chung** (`reason`):

| Mã                                   | Khi nào                         |
| ------------------------------------ | ------------------------------- |
| `PRODUCT_MORE_FRAGILE_THAN_EXPECTED` | Hàng dễ vỡ hơn dữ liệu          |
| `RECOMMENDED_BOX_NOT_IN_STOCK`       | Thùng gợi ý thực tế hết         |
| `ITEM_DIMENSION_WRONG`               | Số đo hồ sơ SKU sai             |
| `ITEM_WEIGHT_WRONG`                  | Cân nặng hồ sơ SKU sai          |
| `BOX_TOO_TIGHT` / `BOX_TOO_LOOSE`    | Thùng chật / rộng quá           |
| `BOX_SPEC_WRONG`                     | Số đo thùng trong danh mục sai  |
| `TOO_MANY_PARCELS`                   | Chia quá nhiều kiện             |
| `ITEM_DAMAGED`                       | Món bị hỏng                     |
| `OTHER`                              | Khác — **bắt buộc `note`** (thiếu → 400 `PACKING_NOTE_REQUIRED`) |

Nên làm **dropdown** lấy từ danh sách trên. Lý do này đi vào báo cáo cải thiện (mục 6).

**Đổi thùng một kiện:**

```
POST …/packing-plan/parcels/:parcelNo/change-box        Role: Packaging, Admin
{ "expected_version": 3, "box_code": "BOX-L", "reason": "BOX_TOO_TIGHT", "note": "tuỳ chọn" }
```

Hệ thống xếp lại đúng các món của kiện vào thùng mới qua validator. Lỗi: `422 PACKING_BOX_DOES_NOT_FIT` (không vừa), `409 PKG_BOX_OUT_OF_STOCK` (hết thùng).

**Chuyển món sang kiện khác (cùng đơn) hoặc tách kiện mới:**

```
POST …/packing-plan/parcels/:parcelNo/move-item        Role: Packaging, Admin
{ "expected_version": 3, "item_key": "TEE#2", "to_parcel_no": 2, "reason": "TOO_MANY_PARCELS" }
//  bỏ trống / null to_parcel_no  ⇒  tách ra kiện MỚI (hệ thống tự chọn thùng)
```

Sang kiện của đơn khác → `400 PACKING_MOVE_ACROSS_ORDERS`.

Mỗi lần chỉnh: nhãn chứng minh của đơn đó thành `heuristic`, `version` tăng, ghi một dòng `adjustments[]`.

### 2.5 Từ chối — có kiểm soát, không còn là ngõ cụt

```
POST …/packing-plan/reject                     Role: Packaging, Admin
{ "expected_version": 3,
  "reason": "SPECIAL_PACKING_NEEDED",           // mã: các mã ở 2.4 + SPECIAL_PACKING_NEEDED | PLAN_UNREALISTIC
  "note": "Khách yêu cầu thùng gỗ",             // bắt buộc khi reason = OTHER
  "owner_id": "<userId>" }                      // tùy chọn: giao đích danh người xử lý — lấy từ GET /packing/staff (mục 3.1)
```

- ⚠️ **`reason` là MÃ, không còn chữ tự do** (thay đổi từ 08/10/2026). Gửi chuỗi tự do → 400.
- Kế hoạch thành `rejected`, nhóm về `picked`, **không tự tính lại**. Có **hạn 2 giờ làm việc** (`rejection.dueAt`, `rejection.overdue`); quá hạn hệ thống nhắc 1 lần. Thông báo gửi Admin + Store Owner (hoặc `owner_id`).

**Phải kết thúc bằng một trong 3 cách** — FE hiện 3 nút khi `status === 'rejected'`:

1. **Tính lại** — `POST …/recompute` (mục 2.2).
2. **Đóng gói thủ công:**
   ```
   POST …/packing-plan/manual                    Role: Packaging, Admin
   { "expected_version": 5,
     "note": "Khách yêu cầu gói chung 1 thùng",          // 3–500 ký tự, bắt buộc
     "parcels": [
       { "order_id": "<orderId>", "box_code": "BOX-L", "item_keys": ["TEE#1","TEE#2","JEAN#1"] }
     ] }
   ```
   Phủ **đủ mọi món, mỗi món đúng 1 kiện**. Hệ thống kiểm: thùng còn tồn, không quá tải. Tạo kế hoạch **mới** `source: "manual"` ở `ready` → **người KHÁC duyệt** (mục 2.3; 🔄 09/10 backend chặn thật — người lập tự duyệt → `403 PACKING_SELF_APPROVE_FORBIDDEN`) rồi đóng như bình thường. Kiện không xếp được 3D sẽ có `manualLayout: true`.
   Lỗi: `422 PACKING_MANUAL_PACK_INVALID` (thiếu/trùng/sai món/quá tải), `409 PKG_BOX_OUT_OF_STOCK`, `409 PACKING_WRONG_PLAN_STATUS` (chỉ dùng khi đang `rejected`).
3. 🆕 **Trả về lấy hàng** (09/10/2026) — khi có món hỏng/lấy nhầm cần kho lấy cái khác:
   ```
   POST …/packing-plan/back-to-picking           Role: Packaging, Admin
   { "expected_version": 5,
     "items": [
       { "sku": "TEE-RED-M", "quantity": 1 },                    // món hỏng: loại bỏ, không về kệ (mặc định)
       { "sku": "JEAN-BLU-30", "quantity": 1, "restock": true }  // món lấy nhầm còn tốt: cộng lại tồn đúng ô đã lấy
     ],
     "note": "Áo bẩn cổ" }                                        // tùy chọn, ≤ 500 ký tự
   → { "plan": { …, "status": "superseded", "rejection": { "resolution": "back_to_picking", … } } }
   ```
   - Chỉ khi kế hoạch đang `rejected` (khác → `409 PACKING_WRONG_PLAN_STATUS`).
   - Món khai bị rút khỏi số "đã lấy" của lượt hiện tại; nhóm `picked → picking`; giữ chỗ tồn tính lại; người lấy hàng được giao (không có thì mọi Warehouse Staff) nhận thông báo `packing_issue`.
   - Kho chỉ cần **quét bù đúng các món đã rút** rồi bấm "Lấy xong" (`POST /order-groups/:id/fulfillment/pick`) → cron tự tính kế hoạch mới. FE sau khi gọi nên rời màn kế hoạch (kế hoạch đã `superseded`, `GET …/packing-plan` trả `null` tới khi tính lại).
   - Lỗi: `400 PACKING_BACK_TO_PICKING_INVALID` — SKU không có trong hàng đã lấy, hoặc khai vượt số đã lấy (`details: { sku, requested, picked }`); `400 VALIDATION_ERROR` khi `items` rỗng.
   - ⚠️ Bản trước ghi lối này là `POST …/report-issue` — **sai**: `report-issue` chỉ dùng khi đang đóng (kế hoạch `approved`/`packing`, mục 3.5), không dùng được với kế hoạch `rejected`.

### 2.6 Hướng dẫn đóng gói từng bước (AI)

Cách dựng hình 3D từ `placements` và bảng file model: `KE_HOACH_3D_HUONG_DAN_DONG_GOI.md` (30/10/2026). Mục này chỉ là API câu chữ.

```
POST …/packing-plan/parcels/:parcelNo/guide     Role: Packaging, Warehouse, Admin
{ "regenerate": false }                         // true = viết lại dù đã có
→ { "plan": … }   // đọc plan.parcels[n].guide
```

- AI **chỉ viết lời**; vị trí/xoay/thứ tự do thuật toán quyết. Khi AI lỗi hoặc không bật → `guide.source = "template"` (câu mẫu) — **vẫn dùng được**, hiển thị nhãn "Câu mẫu".
- Giới hạn tốc độ 10 lần/phút. Không tăng `version`. Kiện `manualLayout` → `409 PACKING_GUIDE_NOT_AVAILABLE`.
- Gọi khi mở kiện lần đầu; nút "Viết lại" gửi `regenerate: true`.
- 🆕 05/11/2026 `guide.examplesUsed` = số ví dụ mẫu (đã được chấm tốt) gửi kèm cho AI; `guide.rating` = `{ helpful, comment, by, at } | null`.

#### 2.6.1 🆕 05/11/2026 — Chấm hướng dẫn (vòng phản hồi cho AI)

```
POST …/packing-plan/parcels/:parcelNo/guide/rating     Role: Packaging, Warehouse, Admin
{ "helpful": true, "comment": "rõ ràng" }              // comment tuỳ chọn, ≤ 300 ký tự
→ { "plan": …, "savedAsExample": true }
```

- `helpful: true` + hướng dẫn do AI viết (`source = "ai"`) + ≤ 8 bước → kiện thành **ví dụ mẫu**: các lần viết sau, BE gửi kèm tối đa 2 ví dụ giống nhất (theo loại sản phẩm) cho AI dạng few-shot. Không fine-tune model.
- `helpful: false` → gỡ kiện khỏi bộ ví dụ (nếu có). Chấm lại được nhiều lần, lần sau ghi đè.
- Chưa có hướng dẫn → `409 PACKING_GUIDE_NOT_AVAILABLE`. Không tăng `version`.
- Gợi ý UI: 2 nút 👍 "Dễ làm theo" / 👎 "Khó hiểu" dưới hướng dẫn, ô góp ý tuỳ chọn.

#### 2.6.1b 🆕 AOFP-490 — Góp ý của nhân viên, Admin duyệt rồi AI mới học

```
POST …/packing-plan/parcels/:parcelNo/guide/feedback      Role: Packaging, Warehouse, Admin
{ "topic": "box_choice", "comment": "áo + quần gập tư vừa CTN-002", "suggested_box_code": "CTN-002" }
POST /packing/guide-feedback/:id/review                   Role: Admin
{ "decision": "approved", "note": "Nói rõ gập áo theo chiều dài trước khi cho vào túi" }
POST /packing/guide-feedback/:id/rule   { "active": false }   Role: Admin
```

- Nút "Góp ý cho AI" ở mỗi kiện. Chủ đề **Có thùng hợp hơn** (`box_choice`) chọn thùng trong bảng so sánh thùng của kiện (chỉ thùng xếp vừa); gửi được cả khi kiện chưa có hướng dẫn.
- Góp ý mới ở trạng thái **chờ duyệt**; AI không dùng góp ý chưa duyệt hoặc bị từ chối.
- Duyệt góp ý **chọn thùng** → luật "kiện gồm đúng các loại sản phẩm này (VD áo thun + quần dài) thì thử thùng đề xuất trước". Lần tính kế hoạch sau, bộ giải giải lại đơn chỉ với thùng đó và **chỉ nhận khi vẫn xếp đủ mọi món, không thêm kiện, kho còn thùng**; không đạt thì giữ phương án cũ. Cả hai trường hợp đều ghi 1 câu vào `orders[].explanation` ("Góp ý đã duyệt: … đã áp dụng / chưa áp dụng: …"). Nhiều luật cùng tập loại → luật duyệt gần nhất thắng. Admin tắt luật bằng `…/rule`.
- Duyệt góp ý **chủ đề khác** → lưu ý (`note`) gửi kèm system prompt viết hướng dẫn cho kiện cùng loại sản phẩm (hoặc góp ý không ghi loại), tối đa 3 lưu ý, đặt sau văn phong và trước khuôn JSON; lõi (số bước, thứ tự, SKU, thùng) vẫn thắng và `parseGuide()` vẫn kiểm đầu ra. Xem ở `…/guide/trace`.
- Duyệt / từ chối chỉ 1 lần; Store Owner xem được danh sách nhưng không duyệt.

#### 2.6.2 🆕 05/11/2026 — Xem dữ liệu đã gửi cho AI

```
GET …/packing-plan/parcels/:parcelNo/guide/trace     Role: Admin
→ { "trace": { source, model, fallbackReason, systemPrompt, userPayload, rawResponse,
               examplesUsed, exampleRefs, latencyMs, createdAt } | null }
```

- `userPayload` là **chuỗi JSON** đúng như đã gửi trong user message (`box`, `fill_ratio`, `materials`, `steps[]`); `systemPrompt` là luật viết cố định; `rawResponse` là nội dung thô model trả (`null` khi dùng câu mẫu hoặc gọi lỗi).
- Lưu 30 ngày (TTL), quá hạn → `trace: null`. Gợi ý UI: nút "Xem dữ liệu gửi AI" (Admin) mở hộp thoại hiện 3 khối có định dạng JSON.

### 2.7 Giải thích cho người dùng ("Vì sao phương án này?")

Dùng `plan.orders[]`:

| Field               | Hiển thị                                                                                          |
| ------------------- | ------------------------------------------------------------------------------------------------- |
| `proof`             | `optimal_global` "Đã chứng minh tối ưu" · `optimal_in_model` "Tối ưu theo mô hình (CP-SAT)" · `heuristic` "Chưa chứng minh tối ưu", **đừng** gọi là tối ưu. Chế độ khác `fewest_parcels` không chạy chứng minh → ghi rõ (AOFP-575) |
| `lowerBoundParcels` | "Tối thiểu cần N kiện" — nếu bằng số kiện hiện tại ⇒ "đã đạt mức tối thiểu"                      |
| `explanation[]`     | Liệt kê nguyên văn                                                                                |
| `stockSuggestion`   | Thẻ "Nhập thêm thùng X thì còn Y kiện / rẻ hơn Z đ" (chụp lúc tính; không cập nhật sau chỉnh tay) |

#### 2.7.0 🆕 15/12/2026 — Kiểm lại kế hoạch đã lưu (AOFP-575)

```
GET …/packing-plan/verification     Role: Admin
→ { prefer, parcels: [{ parcelNo, boxCode, itemCount, uncheckedReason,
      violations: [{ code, itemKey, message }] | null,
      formula: { outerMm, divisor, volumetricG, storedVolumetricG, weightG, weightSource,
                 stepG, billableG, matches, ruleSnapshot } }] }
```

- Chỉ đọc, không chạy lại bộ tìm kiếm. `violations`: tọa độ đã lưu qua `validator.ts` (độc lập với thuật toán); `[]` = hợp lệ, `null` = không có tọa độ để kiểm (lý do ở `uncheckedReason`).
- `formula`: cân quy đổi tính lại từ kích thước ngoài; `matches` = khớp `volumetric_weight_g` đã lưu. `ruleSnapshot = false` là kế hoạch cũ chưa lưu hệ số chia lúc tính (hồi đó 6000), lệch là do hệ số chứ không do công thức.
- Web: khối "Bằng chứng (Admin)" ở `OptimalityPanel` — Hợp lệ / Công thức cước / Chứng chỉ tối ưu (`proof`, `lowerBoundParcels`, `explanation[]`). Vai trò khác chỉ thấy nhãn.

#### 2.7.0a 🆕 17/12/2026 — Các bước bộ giải (`orders[].search`, `cpSatChecks`) (AOFP-575)

```
orders[].search: {
  evaluations, generations,      // số cách xếp đã thử ở bước tìm chính, số thế hệ BRKGA
  populationSize: number | null, // null khi vét cạn
  bestAt: number | null,         // lần thử thứ mấy ra phương án tốt nhất (≤ populationSize ⇒ có ngay trong quần thể đầu)
  improvements,                  // số thế hệ tìm được cách tốt hơn
  byParcels: [{ parcels, count }], incomplete,   // các cách đã thử theo số kiện; cách còn sót món
  rejectedByMeasure,             // tổ hợp thùng có thể tốt hơn bị phép đo loại (đúng với mọi cách xếp)
  openAfterMeasure               // tổ hợp còn lại, chuyển cho CP-SAT
} | null
orders[].cpSatChecks: [{ boxes, status, wallMs }]   // theo thứ tự kiểm, tối đa 50 dòng; tổng ở cpSatChecked
```

- `search = null`: kế hoạch tính trước 17/12/2026, hoặc đã chỉnh tay / đóng thủ công (vết không còn mô tả phương án). Tính lại để có.
- CP-SAT dừng ở tổ hợp đầu tiên không phải `infeasible` → số chưa tới lượt = `openAfterMeasure − cpSatChecked`.
- Kiện đi túi niêm phong: `search` là lượt tìm bằng thùng carton (túi thắng ở bước so túi/thùng).
- Web: `SolverSteps` trong `OptimalityPanel` — 1. Tìm cách xếp, 2. Phép đo, 3. CP-SAT, 4. Kết luận.

### 2.7.1 🆕 05/11/2026 — Bảng so sánh thùng từng kiện (`parcels[].boxComparison`)

Trả lời câu hỏi "vì sao chọn thùng này mà không phải thùng khác". BE xếp **đúng các món của kiện** vào **từng loại thùng** trong danh mục (cùng bộ giải + validator với đổi thùng), rồi lưu kết quả vào kiện. Bảng được tính khi bộ giải chạy xong, khi CP-SAT thay kiện, và **sau mỗi lần chỉnh tay** (đổi thùng, đổi thùng khi đang đóng, chuyển món). Kiện cũ (trước 05/11) có `null` cho tới lần chỉnh tay kế tiếp. Kiện nhập tay luôn `null`.

**Gợi ý giao diện:** một bảng dưới khung 3D của kiện, mỗi `rows[]` là 1 dòng, giữ đúng thứ tự BE trả (đã xếp hạng sẵn):

| Cột | Field | Ghi chú |
| --- | --- | --- |
| Hạng | `rank` | `null` ⇒ hiện "—" và làm mờ dòng |
| Thùng | `boxCode` · `boxName` | dòng `isChosen` tô đậm + nhãn "Đang dùng" |
| Điểm | `score` /10 | thanh ngang 0–10; di chuột hiện 4 điểm con `criteria` kèm trọng số `weights` |
| Cân tính cước | `billableWeightG` | g |
| Lấp đầy | `fillRatio` | % |
| Tồn trống | `available` | `null` ⇒ không xét tồn |
| Kết luận | `verdict` | nguyên văn, VD "Thua thùng S: cân tính cước 1.500 g so với 500 g." |

Trên bảng hiện `summary` nguyên văn. Có `scoresConsistent: false` thì thêm biểu tượng ⚠ cạnh cột Điểm: điểm tổng chỉ để so nhanh, **thứ hạng mới là quyết định thật** (theo luật bậc của bộ giải: số kiện → cân tính cước → giá thùng + vật tư → cân quy đổi → số món gập). Đừng sắp lại bảng theo `score`.

**Điểm con (0–10):** `billable` = cân tính cước thấp nhất ÷ cân của thùng; `packaging` = giá thấp nhất ÷ giá của thùng; `fill` = lấp đầy của thùng ÷ lấp đầy cao nhất; `handling` = tỉ lệ món không phải gập. "Thấp nhất/cao nhất" tính trong các thùng dùng được của **cùng kiện**. Điểm tổng = Σ trọng số × điểm con.

**Khi thùng đang dùng không đứng đầu** (thường sau chỉnh tay): dòng hạng 1 có `verdict` "Tốt hơn thùng X: … — có thể đổi thùng cho kiện này." Có thể đặt nút **Đổi sang thùng này** gọi route đổi thùng có sẵn (mục 2.4 khi `ready`, mục 4.1 khi đang đóng). Bảng không tự đổi gì.

**Dòng không dùng được** (`eligible: false`, `score: 0`): `verdict` nêu lý do — món không vừa lòng thùng (kèm SKU và kích thước lòng), món/tổng hàng vượt tải, kho hết thùng trống (vẫn có số liệu cân/giá để xem "nếu có thùng thì thế nào"), hoặc đã bị loại khi tính lại.

Ví dụ (kiện 1 áo 30×20×5 cm):

```json
{
  "summary": "Chọn thùng S (10/10): đứng đầu theo luật ưu tiên (số kiện → cân tính cước → giá thùng + vật tư → cân quy đổi → số món gập). Xếp sau: XL (2,5/10) — thua thùng S: cân tính cước 21.000 g so với 1.500 g. 1 thùng khác không dùng được (xem lý do từng dòng).",
  "scoresConsistent": true,
  "rows": [
    { "boxCode": "S",  "isChosen": true,  "eligible": true,  "rank": 1,    "score": 10,  "verdict": "Thùng đang chọn." },
    { "boxCode": "XL", "isChosen": false, "eligible": true,  "rank": 2,    "score": 2.5, "verdict": "Thua thùng S: cân tính cước 21.000 g so với 1.500 g." },
    { "boxCode": "XS", "isChosen": false, "eligible": false, "rank": null, "score": 0,   "verdict": "Món AO-01 không vừa lòng thùng 250×150×40 mm (mọi hướng, kể cả khi gập)." }
  ]
}
```

---

## 3. Chế độ đóng gói (`ready` → `packing` → `packed`)

Đóng **từng kiện**: quét từng món → niêm phong + cân. Thùng + vật tư + túi zip chỉ bị trừ tồn **lúc niêm phong**.

### 3.1 Giao người đóng — phần quản lý của Admin

```
POST …/packing-plan/assign        Role: Packaging, Admin
{ "mode": "auto" }                                   // người ít việc nhất
{ "mode": "manual", "staff_id": "<packagingStaffId>" }
```

Backend tự giao khi kế hoạch `ready` và báo người đó (🆕 31/10: cùng lượt quét giao lại mỗi phút cho kế hoạch mồ côi — xem quy định bên dưới). API này dùng khi Admin muốn gán/đổi người, trả `{ plan }`, không tăng `version` và không thay trạng thái kế hoạch. Không đặt khối "Tự gán / Gán tay" trong màn nhân viên như một bước bắt buộc; quyền API hiện có vẫn giữ. Lỗi: `409 PACKING_NO_PACKER_AVAILABLE`, `422 PACKING_PACKER_INVALID`.

🆕 **Danh sách để chọn `staff_id` (09/10/2026):**

```
GET /packing/staff?q=an                 Role: Packaging, Store Owner, Admin
→ { "staff": [ { "staffId": "…", "fullName": "Nguyễn An", "email": "an@…", "activeWorkload": 2 } ] }
```

Packaging Staff đang hoạt động, tìm theo tên/email (không phân biệt hoa thường), `activeWorkload` = số kế hoạch `ready`/`approved`/`packing` đang giao cho người đó. Dùng chung cho dropdown người xử lý khi từ chối (`reject.owner_id`). (`GET /order-groups/staff/search` chỉ trả **Warehouse Staff** — không dùng cho đóng gói.)

🆕 **Quy định phân công người đóng (31/10/2026, AOFP-222)**

| Lúc nào | Ai được giao | Ghi chú |
|---|---|---|
| Kho lấy xong (`picked`) | — chưa ai | Cron 10 giây tự tính kế hoạch. Nhóm còn `picked` (đang tính, `failed`, `rejected`) **không có người đóng** |
| Kế hoạch vừa `ready` | Người đóng của lần tính trước (nếu còn nhận việc), không thì người **ít kế hoạch đang mở nhất** (`ready`/`approved`/`packing`); hoà → người được giao lâu nhất | Thông báo `packing_assigned` |
| Mỗi phút (giây 45) | Kế hoạch `ready`/`approved` chưa có người, hoặc người giữ đang nghỉ phép / bị khoá / không còn role `2` → giao lại cho người ít việc nhất | Kế hoạch `packing` giữ nguyên người. Ghi có điều kiện (người giữ chưa đổi) nên không đè "Giao cho tôi" / giao tay |
| Bất kỳ lúc nào trước khi đóng | Nhân viên bấm "Giao cho tôi" (`assign` manual với `staff_id` của mình) hoặc Admin giao tay / tự gán | Người nghỉ phép → `409 PACKING_PACKER_ON_LEAVE` |

"Người nhận việc" = tài khoản `role = 2` (`PACKAGING_STAFF`), `is_active = true`, không nghỉ phép. Tài khoản đặt tên "đóng gói" nhưng role khác (VD `1` Nhân viên kho) **không bao giờ** được giao — đổi role qua `PATCH /users/:id`.

**Khi Packaging Staff không thấy việc — kiểm theo thứ tự:**
1. Role tài khoản có đúng `2` không, có đang nghỉ phép / bị khoá không.
2. Đang xem tab nào: việc đã giao nằm ở `pending_approval` / `approved_for_packing` với `assigned_packer_id=<mình>`; tab `picked` phải xem phạm vi "Tất cả".
3. Kế hoạch của nhóm: `failed` vì SKU chưa đo (`packing_blocked_reason = needs_measurement`, kho đo xong là tự tính lại); `failed` vì "chưa có lần quét lấy hàng nào" (nhóm bị chuyển trạng thái tay, không qua quét — trả về lấy hàng hoặc hủy); `rejected` (bấm Tính lại).
4. Không có Packaging Staff nào nhận việc → kế hoạch `ready` để trống; có người lại là lượt quét mỗi phút tự giao.

### 3.2 Tương thích kế hoạch `approved` cũ

```
POST …/packing-plan/start         Role: Packaging, Warehouse, Admin
{ "expected_version": 6 }          // bấm lại khi đã packing: không lỗi
```

Luồng mới đã bắt đầu tại `/approve`, **không cần nút "Bắt đầu đóng"**. Khi mở kế hoạch cũ còn `approved`, FE có thể gọi `/start` một lần bằng version đang có rồi mở cùng phần đóng gói; quét món đầu tiên cũng vẫn tự bắt đầu được. Gọi `/start` khi đã `packing` trả kế hoạch hiện tại, không đổi version/người/giờ bắt đầu và không thêm hoạt động.

### 3.3 Quét món vào kiện

```
POST …/packing-plan/parcels/:parcelNo/scan     Role: Packaging, Warehouse, Admin
{ "code": "TEE-M-WHITE",            // SKU sàn HOẶC SKU nội bộ, không phân biệt hoa/thường
  "quantity": 1,                    // tùy chọn, mặc định 1
  "scan_method": "barcode",         // barcode | manual
  "client_event_id": "dev1-1699…" } // tùy chọn nhưng NÊN gửi
→ { "plan": …,
    "scan": { "parcelNo": 1, "sku": "TEE-M-WHITE", "itemKeys": ["TEE-M-WHITE#1"], "remainingInParcel": 2, "duplicate": false } }
```

- **Không cần `expected_version`** (quét liên tục từ máy quét).
- **`client_event_id`**: sinh trên thiết bị lúc quét; mất mạng gửi lại **không bị đếm 2 lần** (`scan.duplicate: true`). Mẫu offline: lưu hàng đợi cục bộ, gửi tuần tự khi có mạng.
- Hiển thị tiến độ từ `parcels[n].scannedCount / itemCount` và `scan.remainingInParcel`.

| Lỗi                       | HTTP | Xử lý ở FE                                                             |
| ------------------------- | ---- | ---------------------------------------------------------------------- |
| `PACKING_SCAN_WRONG_PARCEL` | 409 | Bỏ vào **sai kiện** — `details.belongsToParcels` cho biết kiện đúng; báo to, rung máy |
| `PACKING_SCAN_NOT_IN_PLAN`  | 404 | Mã lạ, không thuộc nhóm này                                            |
| `PACKING_SCAN_OVER`         | 409 | Quét thừa — kiện đã đủ món đó                                          |
| `PACKING_PARCEL_WRONG_STATUS` | 409 | Kiện đã niêm phong — mở lại bằng `unseal` nếu cần                    |

Gỡ lần quét nhầm (bắt buộc lý do):

```
POST …/parcels/:parcelNo/unscan
{ "expected_version": 7, "item_key": "TEE-M-WHITE#2", "reason": "Quét nhầm món" }
```

### 3.3b In phiếu đơn hàng — bước cuối trước khi gập nắp (AOFP-474, 09/12/2026)

Mọi kiện (kể cả kiện 1 đơn) phải **in phiếu đơn hàng** rồi mới niêm phong: mỗi đơn có hàng trong kiện 1 tờ A5 (tên sàn + mã đơn + mã vạch mã đơn + danh sách món). Nhân viên đặt phiếu **lên trên hàng**, gập nắp, rồi niêm phong. Kiện gộp AURELLE + Chợ Phiên in 2 tờ, mỗi tờ ghi đúng sàn.

```
GET  /documents/packing-slip/:groupId?parcel=N            PDF, chỉ các đơn có hàng trong kiện N
POST …/packing-plan/slips-printed                         Role: Packaging, Warehouse, Admin
{ "expected_version": 8, "parcel_no": 1 }                 // bỏ parcel_no = mọi kiện đang chờ niêm phong (đóng nhanh)
→ { "plan": … }                                           // parcels[].slipPrintedAt, slipPrintedBy
```

- Tải PDF trước, in xong mới gọi `slips-printed` (FE web: nút "In phiếu đơn hàng" trong thẻ kiện; mobile: nút cùng tên, đóng nhanh in từng kiện rồi ghi nhận cả nhóm).
- Chưa ghi nhận ⇒ `seal` / `pack` trả `409 PACKING_SLIP_NOT_PRINTED` (`details.parcelNos`), không trừ thùng.
- Kiện đã niêm phong ⇒ `409 PACKING_PARCEL_WRONG_STATUS`. Mở ra đóng lại (unseal / review reopen) **giữ** lần in vì phiếu vẫn trong thùng; kiện dựng mới (tính lại, chỉnh tay) phải in lại.

### 3.4 Niêm phong + cân một kiện

```
POST …/packing-plan/parcels/:parcelNo/seal     Role: Packaging, Warehouse, Admin
{ "expected_version": 8, "weight_kg": 0.46 }    // cân THẬT sau khi đóng
→ { "plan": …, "completed": false, "lazadaPackSync": null }
```

- Phải **quét đủ** trước, thiếu → `409 PACKING_PARCEL_NOT_FULLY_SCANNED` (`details.missing`).
- Phải **in phiếu đơn hàng** trước (3.3b), chưa in → `409 PACKING_SLIP_NOT_PRINTED`.
- Trừ thùng, vật tư chèn, túi zip của kiện. Hết thùng → **rollback**, `409 PKG_BOX_OUT_OF_STOCK` (đổi thùng bằng mục 4.1). Thiếu vật tư/túi **không chặn** — xem `materialsShortfall`.
- **Lệch cân** vượt ngưỡng (mặc định 20% so với `estimatedWeightG`) ⇒ kiện thành **`held`**, `isAbnormal: true` → chờ người khác xem (3.6).
- Kiện cuối cùng niêm phong xong ⇒ `completed: true`, kế hoạch + nhóm sang `packed`. `lazadaPackSync` cho biết kết quả báo "Đã đóng gói" lên Lazada (xem 3.8).

### 3.4.1 Nguồn thùng: thùng mới hay thùng tái sử dụng (21/10/2026)

Kho mỗi mã thùng có 2 ngăn **giao hàng được**: `qtyNew` (mới) và `qtyReused` (tái sử dụng hạng A, thu hồi từ hàng hoàn). Hạng B (`qtyInternal`) chỉ dùng nội bộ, **không bao giờ** dùng để giao. Lúc niêm phong BE tự lấy **tái sử dụng trước**, trừ khi kiện có hàng dễ vỡ mà cài đặt `allowReusedBoxForFragile = false`.

**Bước 1 — trước khi niêm phong, hỏi BE mỗi kiện sẽ lấy ở ngăn nào:**

```
GET …/packing-plan/box-sources      Role: Packaging, Warehouse, Store Owner, Admin   (chỉ đọc)
→ { "orderGroupId": "…", "version": 9, "allowReusedForFragile": false,
    "parcels": [
      { "parcelNo": 1, "boxCode": "BOX-M", "state": "to_consume", "reusedAllowed": true,
        "planned": "reused", "forcedNewReason": null, "outOfStock": false, "used": null, "boxSourceOverride": null },
      { "parcelNo": 2, "boxCode": "BOX-S", "state": "to_consume", "reusedAllowed": false,
        "planned": "new", "forcedNewReason": "FRAGILE", "outOfStock": false, "used": null, "boxSourceOverride": null },
      { "parcelNo": 3, "boxCode": "BOX-M", "state": "consumed", "planned": null, "used": "reused", … } ],
    "stock": [ { "code": "BOX-M", "name": "Thùng M", "qtyNew": 20, "qtyReused": 1, "reusable": true }, … ] }
```

| Trường | Ý nghĩa — FE hiện gì |
|---|---|
| `state` | `to_consume` = niêm phong sẽ trừ thùng · `consumed` = đã trừ (mở ra đóng lại không trừ lần 2) · `inactive` = kiện hủy/phải tháo |
| `planned` | `reused` → "Lấy thùng **BOX-M ở kệ tái sử dụng**" · `new` → "Lấy thùng **mới**" · `null` + `outOfStock: true` → "Hết thùng" (đổi thùng bằng 4.1 hoặc nhập thêm) |
| `forcedNewReason` | Vì sao lấy từ ngăn hàng mới: `NOT_REUSABLE` (loại thùng không tái sử dụng) · `NO_REUSED_STOCK` (ngăn tái sử dụng hết). Giá trị `FRAGILE` đã bỏ từ 01/12/2026 |
| `used` | Kiện đã niêm phong: thùng thật đã lấy từ ngăn nào |
| `stock` | Tồn 2 ngăn của từng mã thùng trong kế hoạch |

Mô phỏng theo thứ tự kiện: 2 kiện cùng BOX-M mà ngăn tái sử dụng còn 1 → kiện 1 `reused`, kiện 2 `new` (`NO_REUSED_STOCK`). Gọi lại sau mỗi lần niêm phong (tồn đã đổi).

**Bước 2 — niêm phong, kèm lựa chọn nguồn thùng (tùy chọn):**

```
POST …/packing-plan/parcels/:parcelNo/seal
{ "expected_version": 9, "weight_kg": 0.46,
  "box_source": "new",                         // auto (mặc định) | new | reused
  "box_source_reason": "REUSED_BOX_WORN",      // BẮT BUỘC khi khác `planned`
  "box_source_note": "" }                      // BẮT BUỘC khi reason = OTHER
```

`box_source_reason`: `REUSED_BOX_WORN` (móp/rách/yếu) · `REUSED_BOX_DIRTY` (bẩn/ẩm/mùi) · `OLD_LABEL_NOT_CLEAN` (còn vết nhãn khách cũ) · `REUSED_NOT_ON_SHELF` (hệ thống báo còn nhưng kệ không có) · `HIGH_VALUE_ORDER` (đơn giá trị cao/quà tặng) · `OTHER`.

- Không gửi `box_source` hoặc gửi `auto` = như trước (tái sử dụng trước).
- Chọn **đúng** `planned` → không cần lý do, không ghi gì thêm.
- Chọn **khác** `planned` mà thiếu lý do → `400 PACKING_BOX_SOURCE_REASON_REQUIRED` (`details.planned`, `details.chosen`).
- Chọn `reused` cho kiện dễ vỡ khi cài đặt không cho → `409 PACKING_BOX_SOURCE_NOT_ALLOWED`.
- Chọn `reused` mà ngăn tái sử dụng hết → `409 PKG_BOX_OUT_OF_STOCK` (`details.source = "reused"`) — BE **không** âm thầm lấy thùng mới.
- Kiện đã trừ thùng (mở ra đóng lại) mà gửi `new`/`reused` → `409 PACKING_BOX_ALREADY_CONSUMED`.
- Lối tắt `POST …/pack` (3.9): mỗi phần tử `parcels[]` nhận đúng 3 trường trên.

Sau khi niêm phong, mỗi kiện trong response kế hoạch có thêm `boxSourceUsed` (`new`/`reused`/`null`) và `boxSourceOverride` (`{ source, planned, reason, note, by, at }` hoặc `null`). Lần chọn khác gợi ý được ghi vào `activity` (`kind: "box_source"`), sổ kho vật tư (`note`) và báo cáo feedback (6.2, `boxSource`).

### 3.5 Báo sự cố lúc đóng (món hỏng / thiếu / sai)

```
POST …/packing-plan/report-issue               Role: Packaging, Warehouse, Admin
{ "expected_version": 8, "parcel_no": 1, "item_key": "TEE#1",
  "issue": "damaged",                      // damaged | missing | wrong_item
  "resolution": "replace",                 // replace | back_to_picking
  "warehouse_id": "<id>",                  // bắt buộc khi replace
  "bin_location_id": "<id>",               // tùy chọn: ô lấy món thay
  "note": "…" }
```

- `replace`: lấy ngay 1 món thay từ kệ (trừ tồn, sổ kho ghi `pack_replace`).
- `back_to_picking`: trả cả nhóm về lấy hàng — **chỉ khi chưa niêm phong kiện nào** (`409 PACKING_ISSUE_HAS_SEALED_PARCELS`); kế hoạch bị thay, tự tính lại sau khi lấy xong.
- Chỉ áp dụng cho kiện `pending`.

### 3.6 Xem lại kiện lệch cân (`held`)

```
POST …/packing-plan/parcels/:parcelNo/review   Role: Packaging, Admin
{ "expected_version": 9,
  "action": "accept",                    // accept | reweigh | reopen
  "reason": "SCALE_ERROR",               // SCALE_ERROR | MATERIALS_HEAVIER | PRODUCT_WEIGHT_WRONG | WRONG_ITEM_INSIDE | OTHER
  "note": "…",                           // bắt buộc khi OTHER
  "weight_kg": 0.5,                      // bắt buộc khi reweigh
  "rescan": false }                      // reopen: true = quét lại từ đầu
```

- `accept` và 🔄 `reweigh` (19/11/2026, AOFP-331 — cân lại cũng gỡ được kiện giữ) **phải do người KHÁC người niêm phong** → `403 PACKING_SELF_REVIEW_FORBIDDEN`. FE ẩn 2 nút nếu `sealedBy === currentUserId` và hiện "Cần người khác xem lại kiện này". `reopen` người niêm phong vẫn tự làm được.
- `reopen` mở kiện ra đóng lại, **không trừ thùng lần 2**.

### 3.7 Hoàn tất thủ công

```
POST …/packing-plan/finish    { "expected_version": 12 }
```

Chỉ dùng khi mọi kiện còn giao đã `sealed` mà kế hoạch chưa tự sang `packed` (VD đơn cuối chưa đóng vừa bị hủy). Lỗi: `409 PACKING_NOT_COMPLETE`.

### 3.8 ~~Báo "Đã đóng gói" lên Lazada~~ — ĐÃ BỎ (10/10/2026)

`seal`/`review`/`finish`/`pack` không còn trả `lazadaPackSync`; `packed` chỉ ghi trong OptiPack.

### 3.9 Lối tắt: cân cả nhóm một lần (không quét)

```
POST …/packing-plan/pack       Role: Packaging, Warehouse, Admin
{ "expected_version": 6,
  "parcels": [ { "parcel_no": 1, "weight_kg": 0.46 }, { "parcel_no": 2, "weight_kg": 1.2 } ] }   // ĐỦ mọi kiện chưa niêm phong, mỗi kiện 1 lần
```

> 🔄 **01/12/2026 — web không còn dùng route này** (chỉ còn một luồng: phiên đóng gói + nút "Đủ cả kiện"). Route giữ cho app mobile.

Tự ghi quét `bypass` (đánh dấu "đóng nhanh"). Kiện lệch cân vẫn `held`. Bị chặn `409 PACKING_SCAN_REQUIRED` khi cài đặt `requireScan = true`. Sai danh sách cân → `400 PACKING_PACK_WEIGHTS_MISMATCH`.

---

## 4. Thao tác đặc biệt khi đang đóng

### 4.1 Đổi thùng khi **đang đóng** (kiện chưa niêm phong)

```
POST …/packing-plan/parcels/:parcelNo/change-box-in-session     Role: Packaging, Warehouse, Admin
{ "expected_version": 8, "box_code": "BOX-L", "reason": "BOX_TOO_TIGHT", "note": "…",
  "old_box_outcome": "unused" }        // BẮT BUỘC: unused | damaged
```

| `old_box_outcome` | Tốn gì                                                                |
| ----------------- | --------------------------------------------------------------------- |
| `unused`          | Không tốn — thùng cũ trả lại kệ                                       |
| `damaged`         | Trừ 1 thùng cũ khỏi tồn + ghi sổ **hao hụt** (`waste`) kèm chi phí    |

- Giữ nguyên các lần quét đã có. Xếp lại qua validator.
- Lỗi: `409 PACKING_PARCEL_WRONG_STATUS` (đã niêm phong), `409 PACKING_WRONG_PLAN_STATUS` (chưa duyệt — dùng `change-box` ở 2.4), `400 PACKING_SAME_BOX` (trùng thùng cũ mà khai `unused`), `422 PACKING_BOX_DOES_NOT_FIT`, `409 PKG_BOX_OUT_OF_STOCK`.

### 4.2 Hoàn tác niêm phong (`unseal`)

```
POST …/packing-plan/parcels/:parcelNo/unseal    Role: Packaging, Warehouse, Store Owner, Admin
{ "expected_version": 10, "reason": "BOX_TOO_TIGHT", "note": "…",
  "box_condition": "reusable",          // reusable (dùng lại, KHÔNG trừ lần 2) | damaged (mất, niêm phong lại trừ cái mới)
  "rescan": false }
→ { "plan": …, "wasPacked": false, "warnings": [] }
```

| Tình huống                              | Ai làm được            | Kết quả                                                       |
| --------------------------------------- | ---------------------- | ------------------------------------------------------------- |
| Kế hoạch còn `packing`                  | Packaging, Warehouse, Store Owner, Admin | Kiện về `pending`                          |
| Nhóm đã `packed`, chưa giao             | **Chỉ Admin / Store Owner** (`403 PACKING_UNSEAL_NOT_ALLOWED` với người khác) | Kế hoạch `packed→packing`, nhóm về `approved_for_packing` |
| Đã giao (`shipped`+)                    | Không ai               | `409 PACKING_WRONG_PLAN_STATUS` — dùng luồng hoàn hàng        |

Khi `wasPacked: true`, hiện nguyên văn `warnings[]`: **Lazada không hoàn tác được lệnh Pack**, trạng thái trên sàn giữ nguyên.

### 4.3 Tháo kiện của đơn bị hủy sau khi đã đóng (`to_unpack`)

Khi một đơn trong nhóm bị hủy sau khi đã bắt đầu đóng (**từ lúc chấp nhận kế hoạch**), các kiện của đơn đó chuyển `to_unpack` (FE hiện banner đỏ) và **chặn giao hàng** (`409 SHP_PARCELS_TO_UNPACK`) tới khi tháo xong:

```
POST …/packing-plan/parcels/:parcelNo/unpack    Role: Packaging, Warehouse, Admin
{ "expected_version": 11,
  "box_condition": "reusable",                           // reusable (vào kho tái sử dụng) | damaged
  "recovered_materials": [ { "code": "FOAM-CORNER", "quantity": 4, "condition": "reusable" } ],   // tùy chọn
  "note": "…" }
→ { "plan": …, "completed": false, "restocked": 3, "withoutLocation": 0, "box": "BOX-M",
    "materials": [ { "code": "FOAM-CORNER", "quantity": 4, "outcome": "reused" } ], "lazadaPackSync": null }
```

Hàng về đúng ô đã lấy (`restocked`); `withoutLocation > 0` = có món không tìm lại được ô → kho đối soát tay. Vật tư khai thu hồi phải bật "reusable" trong danh mục (`400 PKG_MATERIAL_NOT_REUSABLE`).

---

## 5. Danh mục & cài đặt FE cần cho các màn

### 5.1 Thùng — chọn thùng khi đổi thùng / đóng thủ công

```
GET /packaging/boxes?active=true     Role: Packaging, Warehouse, Store Owner, Admin
→ [{ id, code, name, inner, outer, tareG, maxLoadG, priceVnd,
     quantityOnHand, reserved, available, reorderLevel, stockStatus: 'in_stock'|'low_stock'|'out_of_stock', … }]
```

Khóa nút/chọn thùng khi `available <= 0`. Nhập thùng: `POST /packaging/boxes/:id/stock-in { quantity, note? }` (Admin, Warehouse). Thêm/sửa thùng: Admin (`POST` / `PATCH /packaging/boxes/:id`). Sổ kho: `GET /packaging/boxes/:id/movements`.

### 5.2 Túi zip

```
GET /packaging/bags?active=true     → [{ code, name, widthMm, lengthMm, priceVnd, quantityOnHand, reorderLevel, … }]
POST /packaging/bags/:id/stock-in   { "quantity": 200, "note": "…" }     Role: Warehouse, Admin
```

Túi được chọn **khi đo hồ sơ SKU** (`PUT /product-master/:id/packaging-profile`): quá nhỏ → `422 PM_ZIP_BAG_TOO_SMALL` (`details.suggestedZipBagCode`); response PUT luôn có `suggestedZipBagCode` để FE điền sẵn.

### 5.3 Vật tư chèn

`GET /packaging/materials` (danh mục + tồn), luật chọn vật tư `GET/PUT /packaging/materials/rules`. Số lượng trong mỗi kiện là **ước lượng theo luật** (không chiếm thể tích) — đừng trình bày như lượng đệm tính chính xác.

### 5.4 Cài đặt đóng gói

```
GET /packing/settings     Role: Packaging, Warehouse, Store Owner, Admin
PUT /packing/settings     Role: Store Owner, Admin      (field không gửi ⇒ giữ nguyên)
{ "expected_version": 2,
  "abnormal_weight_threshold": 0.2,       // 0.01–1: sai số theo tỷ lệ (CHỈ ADMIN đổi)
  "weight_tolerance_min_g": 50,           // 0–5000, null = không đặt (CHỈ ADMIN đổi)
  "weight_tolerance_max_g": 300,          // 1–100000, null = không đặt (CHỈ ADMIN đổi)
  "fragile_cushion_mm": 5,                // 0–50: đệm quanh hàng dễ vỡ (áp cho LẦN TÍNH TIẾP THEO)
  "default_prefer": "fewest_parcels",     // hoặc fullest. Cấu hình cũ dùng cheapest/lowest_total_vnd được đọc thành fewest_parcels.
  "max_parcels_per_order": 3,             // null = bỏ giới hạn
  "allow_reused_box_for_fragile": false,
  "require_scan": true,
  "guide_style_prompt": "- Giọng thân thiện..." } // 09/11: văn phong prompt AI hướng dẫn; null = khôi phục mặc định; ≤ 4000 ký tự
```

**Sai số cân (01/12):** được lệch = ước tính × tỷ lệ, nâng lên mức ít nhất rồi hạ xuống mức nhiều nhất; đúng biên vẫn qua. Hiện khoảng cho qua bằng `parcels[].allowedWeightG` (g) BE trả, không tự tính lại ở FE (trừ bảng xem trước khi Admin đang sửa). 3 trường này chỉ Admin đổi: người khác gửi **giá trị khác** → `403 PACKING_TOLERANCE_ADMIN_ONLY` (gửi lại đúng giá trị cũ vẫn lưu được); ít nhất > nhiều nhất → `400 PACKING_TOLERANCE_INVALID`.

`guide_style_prompt` chỉ thay **phần văn phong**. Phần lõi (giữ số bước, mỗi câu có SKU, không đổi vị trí, khuôn JSON) cố định trong code, nên sửa sai cũng không làm hỏng màn đóng gói (`parseGuide()` vẫn kiểm tra, sai thì dùng câu mẫu). GET trả `guideStylePrompt` (đã bù mặc định) và `guideStylePromptIsDefault`. Hướng dẫn đã lưu không tự viết lại, phải gọi viết lại hướng dẫn của kiện.

Hai người lưu cùng lúc → người sau `409 PACKING_SETTINGS_CONFLICT` (tải lại). `version: null` = đang dùng mặc định trong code.

---

## 6. Báo cáo (Store Owner, Admin)

### 6.1 Hiệu suất

`GET /packing/reports/summary?from&to&staff_id` — thời gian chờ/đóng, tỷ lệ lệch cân, duyệt nguyên vẹn, đạt số kiện tối thiểu, quét kiểm, chi phí, sự cố, theo nhân viên. `from`/`to` ISO (mặc định 30 ngày); sai khoảng ngày → `400 PACKING_INVALID_DATE_RANGE`.

Từ 18/10/2026, thời điểm bắt đầu chính là lúc chấp nhận: `avgWaitMinutes` của dữ liệu mới bằng 0; `avgPackMinutes` tính tới lúc hoàn tất (kể cả sau đó dùng lối tắt `pack`). Dữ liệu cũ giữ cách tính hiện có, bản ghi thiếu giờ bắt đầu không tính thời gian.

### 6.2 Vòng phản hồi — Admin cải thiện gợi ý

```
GET /packing/reports/feedback?from&to&min_count=3
→ { "report": {
      "plans": 120, "followedRate": 0.82,          // tỷ lệ kế hoạch được làm ĐÚNG gợi ý
      "adjustedPlans": 14, "rejectedPlans": 4,
      "byReason": [{ "reason": "BOX_TOO_TIGHT", "count": 6 }],
      "bySku":   [{ "sku": "TEE-M-WHITE", "reason": "ITEM_DIMENSION_WRONG", "count": 4 }],
      "byBox":   [{ "boxCode": "BOX-M", "reason": "RECOMMENDED_BOX_NOT_IN_STOCK", "count": 5 }],
      "rejections": { "total": 4, "open": 1, "overdue": 0, "byReason": […], "resolvedBy": { "recompute": 2, "manual": 1, "backToPicking": 0 } },
      "waste": { "events": 2, "costVnd": 6000, "byBox": [{ "boxCode": "BOX-M", "count": 2, "costVnd": 6000 }] },
      "boxSource": {                                // (21/10/2026) chọn nguồn thùng khác gợi ý (3.4.1)
        "overrides": 5,
        "byReason": [{ "reason": "REUSED_BOX_WORN", "count": 4 }],
        "byBox": [{ "boxCode": "BOX-M", "reason": "REUSED_BOX_WORN", "count": 4 }] },
      "suggestions": [{
        "target": { "type": "sku", "code": "TEE-M-WHITE" },     // sku | box | settings
        "reason": "ITEM_DIMENSION_WRONG", "count": 4,
        "message": "SKU TEE-M-WHITE bị báo sai kích thước 4 lần — đo lại sau khi gấp/bọc.",
        "action": { "label": "Đo lại hồ sơ SKU", "method": "PUT", "route": "/product-master/:id/packaging-profile" } }]
} }
```

Từ 21/10/2026 `suggestions` có thêm loại `box` cho thùng tái sử dụng hay bị thay bằng thùng mới (VD "Thùng tái sử dụng BOX-M bị thay 4 lần vì móp — thùng như vậy nên xếp hạng B") → Admin siết khâu xếp hạng A khi kiểm hàng hoàn.

`suggestions` chỉ là **đề xuất** — FE hiện thành thẻ và đặt nút dẫn tới màn sửa tương ứng (`action.label`); không tự gọi `action.route`. Khi trình bày: "gợi ý tốt lên nhờ dữ liệu đầu vào đúng hơn", không phải hệ thống tự học.

---

## 7. Bảng mã lỗi

Mã bắt đầu `PACKING_` thuộc module này; `PKG_` / `PM_` / `SHP_` của module liên quan.

| `error_code`                          | HTTP | Ý nghĩa & hành động FE                                                   |
| ------------------------------------- | ---- | ------------------------------------------------------------------------ |
| `PACKING_INVALID_ID`                  | 400  | `groupId` sai định dạng                                                  |
| `PACKING_PLAN_NOT_FOUND`              | 404  | Nhóm chưa có kế hoạch                                                    |
| `PACKING_PLAN_COMPUTING`              | 409  | Đang tính — chờ rồi hỏi lại                                              |
| `PACKING_WRONG_PLAN_STATUS`           | 409  | Thao tác không hợp trạng thái kế hoạch/nhóm → tải lại, ẩn nút            |
| `PACKING_VERSION_CONFLICT`            | 409  | Có người khác vừa đổi → **tải lại**                                      |
| `PACKING_HAS_UNPLACED`                | 409  | Duyệt khi còn đơn chưa xếp hết                                           |
| `PACKING_PARCEL_LIMIT_EXCEEDED`       | 422  | Vượt số kiện tối đa — cần `override_reason`                              |
| `PACKING_PARCEL_NOT_FOUND`            | 404  | Không có kiện đó                                                         |
| `PACKING_ITEM_NOT_IN_PARCEL`          | 404  | Món không nằm trong kiện                                                 |
| `PACKING_MOVE_ACROSS_ORDERS`          | 400  | Chuyển món sang kiện của đơn khác                                        |
| `PACKING_BOX_DOES_NOT_FIT`            | 422  | Thùng không xếp vừa (validator từ chối)                                  |
| `PACKING_SAME_BOX`                    | 400  | Đổi sang đúng thùng đang dùng mà khai chưa dùng                          |
| `PACKING_NOTE_REQUIRED`               | 400  | Lý do `OTHER` thiếu `note`                                               |
| `PACKING_MANUAL_PACK_INVALID`         | 422  | Đóng thủ công: thiếu/trùng/sai món, quá tải thùng                        |
| `PACKING_GUIDE_NOT_AVAILABLE`         | 409  | Kiện không có cách xếp để hướng dẫn                                      |
| `PACKING_PARCEL_WRONG_STATUS`         | 409  | Thao tác không hợp trạng thái kiện                                       |
| `PACKING_SCAN_NOT_IN_PLAN`            | 404  | Mã quét không thuộc kế hoạch                                             |
| `PACKING_SCAN_WRONG_PARCEL`           | 409  | Quét vào sai kiện (`details.belongsToParcels`)                           |
| `PACKING_SCAN_OVER`                   | 409  | Quét thừa                                                                |
| `PACKING_SCAN_NOT_FOUND`              | 404  | Gỡ lần quét không tồn tại                                                |
| `PACKING_PARCEL_NOT_FULLY_SCANNED`    | 409  | Niêm phong khi chưa quét đủ                                              |
| `PACKING_SCAN_REQUIRED`               | 409  | Cài đặt bắt buộc quét — lối tắt `pack` bị chặn                           |
| `PACKING_WEIGHT_REQUIRED`             | 400  | `reweigh` thiếu `weight_kg`                                              |
| `PACKING_PACK_WEIGHTS_MISMATCH`       | 400  | Danh sách cân của `pack` không khớp đúng các kiện chưa niêm phong        |
| `PACKING_SELF_REVIEW_FORBIDDEN`       | 403  | Tự chấp nhận / cân lại kiện mình niêm phong                              |
| `PACKING_UNSEAL_NOT_ALLOWED`          | 403  | Nhóm đã `packed`: chỉ Admin/Store Owner hoàn tác                         |
| `PACKING_UNDO_APPROVE_NOT_ALLOWED`    | 409  | Không thể quay lại chờ chấp nhận: có kiện đã/từng niêm phong hoặc phải tháo |
| `PACKING_NOT_COMPLETE`                | 409  | `finish` khi còn kiện chưa niêm phong/đang giữ                           |
| `PACKING_ISSUE_HAS_SEALED_PARCELS`    | 409  | `back_to_picking` khi đã niêm phong kiện                                 |
| `PACKING_REPLACEMENT_WAREHOUSE_REQUIRED` | 400 | `replace` thiếu `warehouse_id`                                         |
| `PACKING_PACKER_INVALID`              | 422  | Người được giao không phải Packaging Staff đang hoạt động                |
| `PACKING_NO_PACKER_AVAILABLE`         | 409  | Không có Packaging Staff nào để tự giao                                  |
| `PACKING_RECOVER_MATERIAL_INVALID`    | 400  | Thu hồi vật tư không có trong kiện / vượt số lượng                       |
| `PACKING_BOX_SOURCE_REASON_REQUIRED`  | 400  | Chọn nguồn thùng khác gợi ý mà không có `box_source_reason` (3.4.1)     |
| `PACKING_BOX_SOURCE_NOT_ALLOWED`      | 409  | Chọn thùng tái sử dụng cho kiện dễ vỡ khi cài đặt không cho (3.4.1)     |
| `PACKING_BOX_ALREADY_CONSUMED`        | 409  | Kiện đã trừ thùng (mở ra đóng lại) — không chọn lại nguồn thùng         |
| `PACKING_SETTINGS_CONFLICT`           | 409  | Cài đặt vừa bị người khác lưu                                            |
| `PACKING_INVALID_DATE_RANGE`          | 400  | `from`/`to` báo cáo sai                                                  |
| `PACKING_BACK_TO_PICKING_INVALID`     | 400  | 🆕 09/10 — `back-to-picking`: SKU không có trong hàng đã lấy / khai vượt số đã lấy (`details: {sku, requested, picked}`) |
| `PACKING_SELF_APPROVE_FORBIDDEN`      | 403  | 🆕 09/10 — người lập kế hoạch thủ công tự duyệt                          |
| `RATE_LIMITED`                        | 429  | 🔄 09/10 — quá 600 request/phút/IP (quét `scan`/`unscan` không bị giới hạn; `guide` 10/phút) |
| `PKG_BOX_OUT_OF_STOCK`                | 409  | Hết thùng (`details.boxCode`)                                            |
| `PKG_MATERIAL_NOT_REUSABLE`           | 400  | Vật tư không bật "reusable"                                              |
| `PM_ZIP_BAG_TOO_SMALL`                | 422  | Túi zip không vừa gói đã đo                                              |
| `SHP_PARCELS_TO_UNPACK`               | 409  | (Giao hàng) còn kiện phải tháo                                           |

---

## 8. Công thức dựng màn hình (gợi ý)

### 8.1 Màn làm việc — trạng thái nào hiện gì

| `plan.status` | Hiện                                                                                                            |
| ------------- | --------------------------------------------------------------------------------------------------------------- |
| `null` / `computing` | Màn "Đang tính phương án…", thăm dò 3 s (quá 5 phút backend tự chuyển `failed`)                          |
| `failed`      | Lỗi `failureReason` + **Tính lại**                                                                              |
| `ready`       | 3D + danh sách kiện; nút chính **Chấp nhận & đóng gói**, **Từ chối**; chỉnh phương án để trong phần phụ khi cần |
| `rejected`    | Banner đỏ + hạn (`rejection.dueAt`) + 3 nút **Tính lại / Đóng thủ công / Trả về lấy hàng**                      |
| `approved`    | Dữ liệu cũ: gọi `/start` rồi mở cùng phần đóng gói, không thêm bước xác nhận trên UI                         |
| `packing`     | Chế độ đóng: từng kiện → quét → cân; kiện `held` có nút xem lại; kiện `to_unpack` có nút Tháo; **Quay lại chờ chấp nhận** chỉ trước khi từng niêm phong |
| `packed`      | Tóm tắt + nút **Hoàn tác niêm phong** (chỉ Admin/Store Owner)                                                   |

FE giữ một danh sách và phần chi tiết đang chọn: không màn chốt riêng ở Admin, không khối gán người trong luồng nhân viên, không màn Approved trung gian. Hướng dẫn 3D giữ bên cạnh trong lúc quét/cân.

### 8.2 Thứ tự khuyến nghị trong chế độ đóng một kiện

1. Mở kiện → gọi `…/guide` (lần đầu) → hiện `summary` + `steps`.
2. Quét từng món → thanh tiến độ `scannedCount/itemCount`; sai kiện thì rung/báo to.
3. Đủ món → bật ô nhập cân → `seal`.
4. Nếu `status === 'held'` → hiện "Chờ người khác xem lại"; người khác mở `review`.
5. Còn kiện khác → sang kiện kế; hết → `completed: true` → màn hoàn tất + hiện `lazadaPackSync`.

### 8.3 Thăm dò & làm mới

| Màn                  | Chu kỳ  | Khi nào dừng                                      |
| -------------------- | ------- | ------------------------------------------------- |
| Hàng chờ             | 10 s    | Rời trang                                         |
| Đang tính            | 3 s     | `status` ≠ `computing`/null                       |
| Đang đóng nhiều máy  | 5 s     | Rời trang (để thấy kiện người khác vừa niêm phong) |

### 8.4 Checklist test FE (chạy tay trên Swagger/Postman trước khi tích hợp)

- [ ] Kho lấy xong → tự tính/tự gán → GET theo `assigned_packer_id` có đơn mà không cần Admin chốt
- [ ] Gán lại → đơn rời danh sách người cũ và hiện ở người mới sau lần tải lại
- [ ] Chấp nhận một lần → response `packing`, version tăng 1 → quét/cân ngay, không có nút "Bắt đầu đóng"
- [ ] Tải lại kế hoạch đang `packing` giữ nguyên người/giờ bắt đầu; dữ liệu `approved` cũ vẫn dùng được
- [ ] Chấp nhận → quét một số món → `undo-approve`: kế hoạch `ready`, nhóm `pending_approval`, lượt quét rỗng, vẫn nằm trong danh sách người được giao; chấp nhận lại rồi quét lại được
- [ ] Đã niêm phong/giữ cân lệch hoặc đã mở niêm phong lại → `undo-approve` trả 409 `PACKING_UNDO_APPROVE_NOT_ALLOWED`; gửi version cũ → 409 `PACKING_VERSION_CONFLICT`

- [ ] Nhóm `picked` → ≤ 10 s sau có `plan` `ready`
- [ ] Duyệt khi còn đơn `no_fit` → 409 `PACKING_HAS_UNPLACED`
- [ ] Gửi `expected_version` cũ → 409 `PACKING_VERSION_CONFLICT`
- [ ] Từ chối bằng mã → thông báo Admin tăng; gửi chữ tự do → 400
- [ ] Đóng thủ công thiếu 1 món → 422; đủ món → kế hoạch mới `source: "manual"`; người lập tự duyệt → 403 `PACKING_SELF_APPROVE_FORBIDDEN`; người khác duyệt được
- [ ] 🆕 Từ chối → `back-to-picking` khai 1 món hỏng → kế hoạch `superseded`, nhóm `picking`; khai SKU lạ → 400 `PACKING_BACK_TO_PICKING_INVALID`; kho quét bù + `fulfillment/pick` → kế hoạch mới tự tính
- [ ] 🆕 `GET /packing/staff` → danh sách Packaging Staff kèm `activeWorkload`; chọn 1 người cho `assign` manual
- [ ] Quét sai kiện → 409 kèm `belongsToParcels`; gửi lại cùng `client_event_id` → `duplicate: true`
- [ ] Niêm phong khi chưa quét đủ → 409; cân lệch > 20% → kiện `held`; tự chấp nhận → 403
- [ ] Đổi thùng lúc đóng `damaged` → báo cáo feedback `waste.events` tăng
- [ ] `unseal` `reusable` rồi niêm phong lại → tồn thùng không giảm thêm
- [ ] Nhóm `packed`: Packaging Staff gọi `unseal` → 403; Admin gọi → nhóm về `approved_for_packing`
- [ ] Hủy 1 đơn trong nhóm đã đóng → kiện `to_unpack`; giao hàng bị chặn tới khi `unpack`

---

## 9. Thay đổi so với FE bản `main` (route cũ)

✅ Đã xong (21/10/2026): FE không còn gọi route `/packaging*`, `/fulfillment/pack`. Chỉ còn mã chết cần xoá — `FE_UPDATE_CHECKLIST.md` mục 3. Lưu ý từ 08/10: `reject.reason` là **mã lý do** (kèm `note`).

## Phụ lục — Ví dụ body & response (số liệu minh hoạ)

> Shape lấy đúng theo `PackingPlanResponse` trong `packing-plan.controller.ts`. ID/số liệu là giả. `…` = đã rút gọn cho dễ đọc (field đó vẫn có trong response thật).

### A. `GET /order-groups/:groupId/packing-plan` — kế hoạch `ready`

```json
{
  "plan": {
    "id": "6ad0f1c2a1b2c3d4e5f60001",
    "orderGroupId": "6ad0e9aa11b2c3d4e5f60abc",
    "revision": 1,
    "version": 1,
    "status": "ready",
    "failureReason": null,
    "proof": "optimal_global",
    "cpSatPending": false,
    "source": "solver",
    "orders": [
      {
        "orderId": "6ad0e9aa11b2c3d4e5f60a01",
        "platformOrderId": "710000123",
        "status": "ok",
        "unplaced": [],
        "proof": "optimal_global",
        "lowerBoundParcels": 1,
        "explanation": ["Đã đạt số kiện tối thiểu (1) và không có thùng rẻ hơn khả thi."],
        "strategy": "brkga-ems-v2",
        "cpSat": "skipped",
        "overParcelLimit": false,
        "stockSuggestion": null
      }
    ],
    "parcels": [
      {
        "parcelNo": 1,
        "orderId": "6ad0e9aa11b2c3d4e5f60a01",
        "platformOrderId": "710000123",
        "status": "pending",
        "box": {
          "code": "BOX-M",
          "name": "Thùng M 30×25×15",
          "innerMm": { "lengthMm": 300, "widthMm": 250, "heightMm": 150 },
          "outerMm": { "lengthMm": 306, "widthMm": 256, "heightMm": 156 },
          "tareG": 180,
          "maxLoadG": 8000,
          "priceVnd": 4500
        },
        "placements": [
          { "itemKey": "TEE-M-WHITE#1", "sku": "TEE-M-WHITE", "step": 1,
            "x": 0, "y": 0, "z": 0, "dx": 280, "dy": 200, "dz": 20,
            "orientation": "LWH", "folded": false },
          { "itemKey": "TEE-M-WHITE#2", "sku": "TEE-M-WHITE", "step": 2,
            "x": 0, "y": 0, "z": 20, "dx": 280, "dy": 200, "dz": 20,
            "orientation": "LWH", "folded": false }
        ],
        "fillRatio": 0.37,
        "manualLayout": false,
        "itemsWeightG": 500,
        "estimatedWeightG": 760,
        "volumetricWeightG": 1873,
        "materials": [
          { "type": "air_pillow", "code": "GOI-HOI", "name": "Gối hơi", "unit": "cái",
            "quantity": 2, "weightG": 10, "costVnd": 600 }
        ],
        "materialsWeightG": 10,
        "materialsCostVnd": 600,
        "shippingCostVnd": null,
        "guide": null,
        "actualWeightKg": null,
        "isAbnormal": false,
        "materialsShortfall": [],
        "hasFragile": false,
        "boxConsumed": false,
        "scannedCount": 0,
        "itemCount": 2,
        "scans": [], "sealedBy": null, "sealedAt": null,
        "weighings": [], "reviews": [], "unpack": null
      }
    ],
    "itemProfiles": [
      { "sku": "TEE-M-WHITE", "productCategory": "t_shirt", "zipBagCode": "ZIP-M", "zipBagFolded": true }
    ],
    "adjustments": [],
    "issues": [],
    "activity": [],
    "session": {
      "assignedPackerId": "6a9fa00000000000000000aa",
      "assignedPackerAt": "2026-10-08T03:10:00.000Z",
      "startedBy": null, "startedAt": null, "packMode": null,
      "approveOverrideReason": null,
      "parcelCounts": { "pending": 1 }
    },
    "solver": {
      "engineVersion": "brkga-ems-v2",
      "computationMs": 142,
      "options": { "excludeBoxCodes": [], "prefer": "fewest_parcels", "fragileCushionMm": 5 }
    },
    "totals": { "parcels": 1, "packagingCostVnd": 5100, "estimatedWeightG": 760, "avgFill": 0.37 },
    "approvedAt": null, "rejectedAt": null, "rejectionReason": null,
    "rejection": null,
    "packedAt": null,
    "createdAt": "2026-10-08T03:09:58.000Z",
    "updatedAt": "2026-10-08T03:10:00.000Z"
  }
}
```

Chưa có kế hoạch (nhóm vừa `picked`, cron chưa tính): `{ "plan": null }`.

### B. Duyệt

```http
POST /order-groups/6ad0e9aa11b2c3d4e5f60abc/packing-plan/approve
{ "expected_version": 1 }
```

Response: `{ "plan": { …như A, "status": "packing", "version": 2, "approvedAt": "2026-10-18T14:00:00.000Z", "session": { …như A.session, "startedBy": "6a9fa00000000000000000aa", "startedAt": "2026-10-18T14:00:00.000Z" } } }`. Mở quét/cân ngay từ kế hoạch trả về, không gọi thêm `/start`.

Lỗi khi còn đơn chưa xếp hết (`409`):

```json
{
  "success": false,
  "error_code": "PACKING_HAS_UNPLACED",
  "message": "Còn 1 đơn chưa xếp hết món — chỉnh tay hoặc tính lại trước khi duyệt.",
  "details": { "groupId": "6ad0e9aa11b2c3d4e5f60abc", "orderIds": ["6ad0e9aa11b2c3d4e5f60a02"] },
  "timestamp": "2026-10-08T03:15:00.000Z",
  "path": "/order-groups/6ad0e9aa11b2c3d4e5f60abc/packing-plan/approve"
}
```

### C. Từ chối → response có khối `rejection`

```http
POST …/packing-plan/reject
{ "expected_version": 1, "reason": "SPECIAL_PACKING_NEEDED", "note": "Khách yêu cầu thùng gỗ" }
```

```json
{
  "plan": {
    "status": "rejected",
    "version": 2,
    "rejectedAt": "2026-10-08T03:20:00.000Z",
    "rejectionReason": "SPECIAL_PACKING_NEEDED: Khách yêu cầu thùng gỗ",
    "rejection": {
      "reasonCode": "SPECIAL_PACKING_NEEDED",
      "ownerId": null,
      "dueAt": "2026-10-08T05:20:00.000Z",
      "overdue": false,
      "resolution": null,
      "resolvedAt": null
    }
  }
}
```

### D. Đóng gói thủ công (sau khi từ chối)

```http
POST …/packing-plan/manual
{
  "expected_version": 2,
  "note": "Khách yêu cầu gói chung 1 thùng",
  "parcels": [
    { "order_id": "6ad0e9aa11b2c3d4e5f60a01", "box_code": "BOX-L",
      "item_keys": ["TEE-M-WHITE#1", "TEE-M-WHITE#2"] }
  ]
}
```

Response: `{ "plan": { "source": "manual", "status": "ready", "revision": 2, "version": 1, "proof": "heuristic", "parcels": [ { "box": { "code": "BOX-L", … }, "manualLayout": false, … } ], "adjustments": [ { "kind": "manual_pack", "reason": "OTHER", "note": "Khách yêu cầu gói chung 1 thùng", "boxCodes": ["BOX-L"], … } ] } }`

Lỗi thiếu món (`422`): `error_code: "PACKING_MANUAL_PACK_INVALID"`, `message: "Còn 1 món chưa nằm trong kiện nào."`, `details: { "missing": ["TEE-M-WHITE#2"] }`.

### E. Đổi thùng lúc đang đóng

```http
POST …/packing-plan/parcels/1/change-box-in-session
{ "expected_version": 4, "box_code": "BOX-L", "reason": "BOX_TOO_TIGHT", "old_box_outcome": "damaged" }
```

Response: `plan.parcels[0].box.code = "BOX-L"` (các lần quét giữ nguyên), `plan.version = 5`, và `plan.adjustments` có thêm:

```json
{ "kind": "change_box_in_session",
  "detail": "Kiện 1: BOX-M → BOX-L (thùng cũ: đã hỏng, ghi hao hụt)",
  "reason": "BOX_TOO_TIGHT", "note": null, "at": "2026-10-08T03:40:00.000Z",
  "skus": ["TEE-M-WHITE"], "boxCodes": ["BOX-M", "BOX-L"],
  "oldBoxOutcome": "damaged", "wasteCostVnd": 4500 }
```

### F. Quét món

```http
POST …/packing-plan/parcels/1/scan
{ "code": "tee-m-white", "scan_method": "barcode", "client_event_id": "dev1-1759894800123" }
```

```json
{
  "plan": { "status": "packing", "version": 4, "parcels": [ { "parcelNo": 1, "scannedCount": 1, "itemCount": 2,
      "scans": [ { "itemKey": "TEE-M-WHITE#1", "sku": "TEE-M-WHITE", "method": "barcode",
                   "by": "6a9fa00000000000000000aa", "at": "2026-10-08T03:30:00.000Z" } ], "…": "…" } ], "…": "…" },
  "scan": { "parcelNo": 1, "sku": "TEE-M-WHITE", "itemKeys": ["TEE-M-WHITE#1"], "remainingInParcel": 1, "duplicate": false }
}
```

Quét sai kiện (`409`):

```json
{ "success": false, "error_code": "PACKING_SCAN_WRONG_PARCEL",
  "message": "Món \"SHOE\" không thuộc kiện 1 — món này của kiện 2.",
  "details": { "parcelNo": 1, "sku": "SHOE", "belongsToParcels": [2] }, "timestamp": "…", "path": "…" }
```

### G. Niêm phong + cân

```http
POST …/packing-plan/parcels/1/seal
{ "expected_version": 6, "weight_kg": 0.76 }
```

Kiện cuối, trong ngưỡng:

```json
{
  "plan": { "status": "packed", "version": 7, "packedAt": "2026-10-08T03:50:00.000Z",
            "parcels": [ { "parcelNo": 1, "status": "sealed", "actualWeightKg": 0.76, "isAbnormal": false,
                           "boxConsumed": true, "sealedAt": "2026-10-08T03:50:00.000Z",
                           "weighings": [ { "weightKg": 0.76, "kind": "seal", "isAbnormal": false, "by": "…", "at": "…" } ] } ] },
  "completed": true,
  "lazadaPackSync": { "status": "disabled" }
}
```

Lệch cân > 20%: `"parcels": [ { "status": "held", "isAbnormal": true, … } ]`, `"completed": false`, `"lazadaPackSync": null`.

### H. Xem lại kiện lệch cân

```http
POST …/packing-plan/parcels/1/review
{ "expected_version": 7, "action": "accept", "reason": "SCALE_ERROR" }
```

Response cùng dạng G (`plan`, `completed`, `lazadaPackSync`); `parcels[0].reviews` có `{ "action": "accept", "reason": "SCALE_ERROR", "note": null, "by": "…", "at": "…" }`. Người niêm phong tự chấp nhận → `403`:

```json
{ "success": false, "error_code": "PACKING_SELF_REVIEW_FORBIDDEN",
  "message": "Không tự chấp nhận kiện chính mình vừa niêm phong — nhờ Packaging Staff khác hoặc Admin xem lại.",
  "details": { "parcelNo": 1 }, "timestamp": "…", "path": "…" }
```

### I. Hoàn tác niêm phong

```http
POST …/packing-plan/parcels/1/unseal
{ "expected_version": 8, "reason": "BOX_TOO_TIGHT", "box_condition": "reusable" }
```

```json
{
  "plan": { "status": "packing", "version": 9, "packedAt": null,
            "parcels": [ { "parcelNo": 1, "status": "pending", "boxConsumed": true, "actualWeightKg": null, "…": "…" } ] },
  "wasPacked": true,
  "warnings": ["Nếu đơn đã được báo \"Đã đóng gói\" lên Lazada, Lazada không hỗ trợ hoàn tác — trạng thái trên sàn giữ nguyên."]
}
```

### J. Báo cáo phản hồi (`GET /packing/reports/feedback`) và K. Hàng chờ (`GET /packing-plans/summary`)

Xem mẫu đầy đủ ở mục 6.2 và mục 1.2 phía trên.
