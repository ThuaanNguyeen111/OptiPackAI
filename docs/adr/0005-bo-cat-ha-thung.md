# Bỏ cắt hạ thùng, luôn dùng thùng nguyên

Thay [ADR 0002](0002-cat-ha-thung-co-san-chieu-cao.md) và phần cắt hạ của [ADR 0004](0004-cat-ha-la-lua-chon-cuoi.md) (22/12/2026, user chốt). Bậc "số kiện carton dưới 80%" của ADR 0004 giữ nguyên.

Danh mục đã có 125 cỡ thùng nên rất ít đơn còn cần cắt. Đổi lại, mỗi lần cắt là một việc thủ công (đo, rọc 4 góc, gấp vách) và thùng đã cắt không dùng lại được. Luật mới: bộ giải chỉ chọn thùng đúng cỡ trong danh mục, không đổi chiều cao.

Hệ quả:

- Bỏ `cutBoxToLoad`, bậc `cuts` và sàn `min_cut_height_mm` khi nạp danh mục. Phần chứng minh (`proof.ts`) chỉ xét thùng nguyên.
- Đơn trước đây nhờ cắt mới đạt 80% nay dùng thùng nguyên, có thể đầy dưới 80% hoặc lên bậc cước cao hơn. Muốn đầy hơn thì nhập thêm cỡ thùng.
- Kế hoạch lưu trước 22/12/2026 có thể còn thùng đã cắt (`box.cut_from_*`). Các trường này chỉ để đọc: màn hình đóng gói vẫn dặn cắt đúng như kế hoạch, và tháo kiện vẫn tính thùng đó là hỏng. Tính lại kế hoạch thì hết.
