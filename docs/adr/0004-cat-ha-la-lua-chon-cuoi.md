# Cắt hạ là lựa chọn cuối, bậc "dưới 80%" đứng ngay sau số kiện

Thay một phần [ADR 0002](0002-cat-ha-thung-co-san-chieu-cao.md) (21/12/2026, user chốt). Sàn `min_cut_height_mm` giữ nguyên.

Danh mục lên 128 thùng để gần như đơn nào cũng có thùng nguyên đầy ≥ 80%. Muốn vậy, bộ giải phải chọn thùng nguyên đó thay vì cắt hạ một thùng to hơn. Trước đây thùng cắt luôn thắng, vì cắt làm tăng độ lấp đầy và giảm cân quy đổi. Luật mới:

1. `cutBoxToLoad` chỉ cắt khi bỏ được ≥ 5 cm **và** cắt xong đạt `FILL_TARGET` (80%).
2. Ở chế độ `fewest_parcels` và `fullest`, ngay sau bậc số kiện có thêm 2 bậc: `low_fill` (số kiện carton dưới 80%, ít hơn thắng) rồi `cuts` (số thùng cắt hạ, ít hơn thắng). Sau đó mới tới các bậc cũ.

Hệ quả:

- Thùng nguyên ≥ 80% thắng thùng cắt. Thùng cắt (luôn ≥ 80%) thắng thùng nguyên dưới 80%. Không cách nào đạt 80% thì dùng thùng nguyên vừa nhất, không cắt.
- Đơn có thể đi bậc cước cao hơn trước, vì một thùng cắt dẹt hơn có thể nhẹ cước hơn thùng nguyên vừa khít. Đây là lựa chọn của user.
- Phần chứng minh (`proof.ts`) xét 2 bậc mới qua `headSign`/`headAt`. Với tổ hợp nhiều thùng, cận dưới số thùng cắt là 0, nên đơn nhiều kiện có thùng cắt hay kiện dưới 80% dễ chỉ đạt nhãn heuristic.
- Hai chế độ cũ `cheapest`, `lowest_total_vnd` không đổi.

**Hết hiệu lực phần cắt hạ từ 22/12/2026:** xem [ADR 0005](0005-bo-cat-ha-thung.md).
