# Luồng dữ liệu vào AI đóng gói — trả lời hội đồng (05/11/2026)

> Tài liệu chuẩn bị bảo vệ. Mô tả đúng hệ thống đang chạy trên nhánh `trunthi_dev`.
> Mã nguồn: `be/src/modules/packing/` (bộ giải, kế hoạch), `be/src/modules/packaging/packing-guide-ai.service.ts` (LLM).

## 0. "AI" trong hệ thống gồm 2 phần tách bạch

```
MongoDB ──(đọc trực tiếp mỗi lần tính)──► BỘ GIẢI TỐI ƯU ──► kế hoạch (thùng, vị trí, hướng, gập, vật tư)
  packaging_materials (thùng, túi, vật tư)      BRKGA (TypeScript)              │
  packaging_material_rules (luật vật tư)        + CP-SAT OR-Tools (Python)      │ dữ kiện từng bước (GuideStepFacts)
  product_master (số đo, cân, dễ vỡ, gập)       + validator độc lập             ▼
  shipping_carriers (luật cước)                                        MÔ HÌNH NGÔN NGỮ (Groq)
                                                                       chỉ diễn đạt thành câu tiếng Việt
                                                                                │
                                                       parseGuide(): đủ bước, đúng thứ tự, đúng SKU
                                                       sai → câu mẫu buildTemplateGuide()
```

| Phần | Bản chất | Quyết định gì |
|---|---|---|
| Bộ giải tối ưu | Thuật toán tối ưu tổ hợp (không phải học máy) | Chọn thùng, số kiện, vị trí, hướng xoay, gập, vật tư chèn; có nhãn chứng minh `optimal_global` / `optimal_in_model` / `heuristic` |
| Mô hình ngôn ngữ | LLM có sẵn (mặc định `openai/gpt-oss-120b` qua Groq), không fine-tune | Chỉ viết lời hướng dẫn từ dữ kiện đã tính |

**Lý do thiết kế:** LLM không đảm bảo đúng hình học (có thể "xếp" món to hơn thùng). Vì vậy phần tính toán giao cho thuật toán có kiểm chứng, còn LLM chỉ làm phần ngôn ngữ.

### Tham số gọi mô hình ngôn ngữ (22/12/2026, AOFP-765)

Admin chỉnh ở **Cài đặt đóng gói & AI → Tham số AI theo từng việc** (`ai_settings.tasks[]`). Chưa lưu thì dùng mặc định dưới đây (đúng số trước đây viết trong code).

| Việc | Service | `temperature` | `max_tokens` | Chỉnh được |
|---|---|---|---|---|
| Viết hướng dẫn đóng gói | `packaging/packing-guide-ai.service.ts` | 0,3 | không gửi | 0–1 |
| Giải thích "Vì sao chọn" | `packing/choice-explanation.service.ts` | 0,2 | không gửi | 0–1 |
| Dịch quy tắc gộp đơn | `orders/consolidation-rule-ai.service.ts` | 0 | không gửi | 0–1, nên để 0 |
| Dựng khung 3D | `product-models/model-prompt-ai.service.ts` | 0 | không gửi | 0–1, nên để 0 |
| Đọc ảnh phiếu NCC | `receipt-ocr/receipt-ocr.service.ts` | 0 | 950 với Groq | 0–1, nên để 0 |

- `max_tokens` chỉnh được ở mọi việc (để trống hoặc 200–8000); với Groq, đọc phiếu luôn ≤ 950 vì trần OTPM 1.000 token/phút.
- Việc trả dữ liệu cho máy xử lý mặc định `temperature = 0` để kết quả ổn định nhất. Đo 26/12/2026 với `gpt-oss-120b` trên Groq: câu hỏi ngắn ở 0 ra y hệt 5/5 lần, còn ca mẫu hướng dẫn đóng gói (trả lời dài, có bước suy luận) ra 3 bản khác vài chữ trong 3 lần ngay ở 0, nên 0 không cam kết giống hệt. Vì ca mẫu của các việc thật không cho thấy rõ tác dụng, thẻ Tham số AI có nút **Xem minh hoạ** (AOFP-837): hỏi một câu mở, trả lời rất ngắn (đặt tên cho robot đóng gói) 3 lần ở 0 và 3 lần ở 1 rồi đặt cạnh nhau. Từ 26/12/2026 (AOFP-791) không còn khoá cứng: Admin đặt 0–1 cho cả năm việc, kể cả đọc ảnh phiếu. Trên web, số 0 hiện ở dạng khoá (bấm ổ khoá mới kéo được) và việc loại này khác 0 thì có dòng cảnh báo; số đọc từ ảnh phiếu không có gì để đối chiếu tự động nên đặt khác 0 là Admin tự chịu. Mỗi lần lưu ghi số mới vào Lịch sử thao tác.
- `response_format` luôn là JSON schema (lỗi 400 thì lùi về `json_object`), không chỉnh được.
- `top_p`, `seed`, `penalty` không dùng: không phải nhà cung cấp nào cũng hỗ trợ, và `temperature` đã đủ.
- Đổi các tham số này **không đổi kết quả đóng gói**, vì bộ giải không dùng LLM.
- Nút **Chạy thử** (`POST /ai-settings/tasks/:task/try`) gửi đúng system prompt + khung JSON của việc thật với một ca dữ liệu mẫu cố định (mỗi service tự đăng ký ca mẫu qua `AiSettingsService.registerTry`); không lưu gì. Đọc phiếu không có Chạy thử vì cần ảnh thật.
- Số mới áp dụng từ lượt gọi kế tiếp. Hướng dẫn đã viết nằm trong kế hoạch, giữ nguyên tới khi tính lại; lời "Vì sao chọn" lưu Redis theo cả tham số nên đổi tham số là viết lại.

## 1. Dữ liệu từ DB được đưa vào AI thế nào?

**Bộ giải: truy xuất trực tiếp DB** mỗi lần tính kế hoạch. Không qua prompt, không cache.

| Dữ liệu | Hàm đọc | Collection |
|---|---|---|
| Thùng đang dùng (lòng, ngoài, bì, tải, giá) | `PackagingBoxService.listActiveSpecs()` | `packaging_materials` (`kind: box`) |
| Túi niêm phong | `listActiveMailerSpecs()` | `packaging_materials` (`kind: mailer`) |
| Vật tư chèn + luật chọn vật tư | `PackagingMaterialService.planningData()` | `packaging_materials` (`kind: cushioning`), `packaging_material_rules` |
| Tồn thùng trống | `listAvailability()` | `packaging_materials` trừ giữ chỗ ở `packing_plans` |
| Số đo, cân, dễ vỡ, gập được của hàng | `allocatePickedItemsToOrders()` | `product_master` (hồ sơ đóng gói) |
| Luật cân tính cước | `resolveChargeRule()` | `shipping_carriers`, `shipping_settings` |

Service CP-SAT (Python) nhận dữ liệu này trong **thân request HTTP**.

**LLM: dữ liệu đi trong nội dung tin nhắn (Chat Completions)**, theo 3 lớp:
1. **System prompt** gồm 3 đoạn, không chứa dữ liệu đơn hàng:
   - **Phần lõi cố định trong code**: giữ đúng số bước và thứ tự, mỗi câu có SKU, không đổi vị trí. `parseGuide()` dựa vào các luật này để kiểm tra.
   - **Phần văn phong** (từ 09/11): Store Owner/Admin sửa ở `PUT /packing/settings` (`guide_style_prompt`), lưu ở `packing_settings` có version và lịch sử. `null` = bản mặc định `DEFAULT_GUIDE_STYLE_PROMPT` (cách nói hàng dễ vỡ, túi zip, gập, đơn vị cm/kg, tip, summary, giọng văn).
   - **Lưu ý đã duyệt** (AOFP-490): tối đa 3 câu từ góp ý của nhân viên mà Admin đã duyệt, cùng loại sản phẩm với kiện. Chỉ áp dụng cho cách diễn đạt.
   - **Khuôn JSON trả về**: cố định, đặt cuối cùng.
2. **Ví dụ mẫu (few-shot)**: tối đa 2 cặp *dữ kiện → hướng dẫn* đã được nhân viên chấm tốt (mục 3).
3. **User message**: JSON dữ kiện của kiện cần viết, gồm `box` (mã, tên, lòng thùng), `fill_ratio`, `materials` (tên + số lượng vật tư), `steps[]` (SKU, loại sản phẩm, túi zip, gập, dễ vỡ, vị trí dạng chữ, cách xoay, món đỡ bên dưới, kích thước).

LLM **không** truy vấn DB và **không** nhận thông tin khách hàng.

**Bằng chứng xem được:** `GET /order-groups/:groupId/packing-plan/parcels/:parcelNo/guide/trace` trả đúng system prompt, JSON dữ kiện đã gửi, phản hồi thô của model và các ví dụ mẫu đã dùng. Lưu ở collection `packing_guide_logs`, tự xoá sau 30 ngày.

**Giải thích "Vì sao chọn thùng" (AOFP-597):** `GET …/parcels/:parcelNo/explanation`. BE dựng các câu dữ kiện dạng chữ từ kế hoạch đã lưu (chế độ + thứ tự tiêu chí, số cách đã thử, từng bước lọc thùng với số loại còn lại, cận dưới / phép đo / CP-SAT / kết luận chứng minh), không có tên trường và không có thông tin khách. LLM chỉ viết lại cho dễ hiểu. `checkAiExplanation` loại bản AI nếu có số không có trong dữ kiện, không nhắc mã được chọn, lộ tên trường, hoặc tự khẳng định tối ưu khi kế hoạch chưa chứng minh; khi đó trả bản viết sẵn (`source: 'template'`).

## 2. Admin CRUD vật liệu mới thì AI cập nhật bằng cách nào?

**Không cần công cụ đồng bộ, không huấn luyện lại.** Mỗi lần tính kế hoạch, bộ giải đọc lại DB nên dữ liệu mới có hiệu lực ngay ở lần tính sau. Thùng hoặc vật tư mới chỉ được dùng khi **đang bật và đủ số đo** (thùng: lòng/ngoài/bì/tải; vật tư chèn: loại + cân mỗi đơn vị). Thiếu trường nào thì bộ giải bỏ qua.

**Kế hoạch đã tính là ảnh chụp tại thời điểm tính.** Từ 05/11:
- Mỗi kế hoạch lưu `solver.inputs`: danh sách mã thùng, túi, vật tư đã dùng, kèm dấu vân tay số đo/bì/tải/giá, phiên bản luật vật tư và luật cước.
- `GET .../packing-plan` so `solver.inputs` với danh mục hiện tại. Nếu có thay đổi thì trả `catalogStale: true` và `catalogChanges[]` nêu đích danh, VD *"Thùng M2 mới được thêm"*, *"Luật vật tư chèn: phiên bản 3 → 4"*.
- Người dùng bấm **Tính lại** (`POST .../recompute`) để áp dụng. Hệ thống không tự đổi kế hoạch người khác đang xem hoặc đang đóng.
- Tồn kho thay đổi không tính là danh mục đổi.

## 3. AI dựa trên Data Model / Dataset nào để sinh các bước?

**Thứ tự và nội dung các bước do bộ giải tính,** dựa trên mô hình dữ liệu nghiệp vụ:
- `PackingUnit`: món hàng (mm, g, dễ vỡ, giới hạn đè, hướng cho phép, gập được).
- `BoxSpec` / `MailerSpec`: thùng và túi.
- Luật vật tư, luật cước.

Kết quả là toạ độ từng món. Hàm `describePackingSteps()` chuyển toạ độ thành dữ kiện từng bước (`GuideStepFacts`).

**LLM là mô hình huấn luyện sẵn của nhà cung cấp,** không fine-tune và không RAG trên tài liệu. "Dataset" riêng của hệ thống là **bộ ví dụ mẫu do chính kho tạo ra** (từ 05/11):
- Nhân viên đóng gói chấm từng hướng dẫn: 👍 *Dễ làm theo* / 👎 *Khó hiểu* (`POST .../guide/rating`).
- Hướng dẫn do AI viết được chấm 👍 (≤ 8 bước) vào collection `packing_guide_examples`, kèm đúng JSON dữ kiện lúc viết. Chấm 👎 thì gỡ ra.
- Lần viết sau, BE chọn tối đa 2 ví dụ có **loại sản phẩm trùng nhiều nhất** rồi gửi kèm dạng few-shot. Model "học" văn phong kho chấp nhận mà không cần huấn luyện lại.

**Góp ý của nhân viên (AOFP-490), Admin duyệt rồi mới dùng:**
- Góp ý về câu chữ → thành *lưu ý* trong system prompt (xem mục 1).
- Góp ý "Có thùng hợp hơn" → thành *luật ưu tiên thùng* cho bộ giải: kiện gồm đúng các loại sản phẩm đó thì giải lại chỉ với thùng đề xuất, nhận khi vẫn xếp đủ món và không thêm kiện. Đây là luật cứng Admin kiểm soát (bật/tắt được), không phải mô hình tự học; lý do áp dụng hay không được ghi vào `explanation` của kế hoạch.

**Kiểm soát chất lượng:** mọi phản hồi của LLM phải qua `parseGuide()` (đủ số bước, đúng thứ tự, mỗi câu chứa đúng SKU, ≤ 400 ký tự). Sai một điều thì dùng câu mẫu. Thiếu API key hoặc gọi lỗi cũng dùng câu mẫu; màn hình đóng gói không bao giờ hỏng vì AI.

## 4. Kịch bản demo (≈ 3 phút)

1. Mở 1 nhóm đơn đã có kế hoạch → `GET .../packing-plan`: chỉ ra `solver.inputs` (danh mục đã đọc) và `parcels[].boxComparison` (vì sao chọn thùng này, điểm từng thùng).
2. Mở hướng dẫn 1 kiện → `GET .../parcels/1/guide/trace`: chỉ ra system prompt (luật), `userPayload` (dữ kiện từ DB đã tính), `rawResponse` (lời model).
3. Admin thêm 1 thùng mới ở danh mục vật tư → `GET .../packing-plan` lại: `catalogStale: true`, `catalogChanges` nêu tên thùng → bấm Tính lại → bảng so sánh có dòng thùng mới.
4. Chấm 👍 hướng dẫn → `savedAsExample: true` → viết hướng dẫn kiện khác cùng loại hàng → trace có `examplesUsed: 1`.
