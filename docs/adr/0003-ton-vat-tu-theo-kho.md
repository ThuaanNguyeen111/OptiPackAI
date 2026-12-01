# Tồn vật tư tách theo kho, tổng trên danh mục vẫn giữ

Ngày 01/12/2026 (AOFP-373) chúng tôi tách tồn vật tư đóng gói (thùng, túi niêm phong, vật liệu chống sốc, túi zip) theo từng kho: số thật nằm ở `packaging_stocks` (vật tư × kho × ba ngăn mới / tái sử dụng / nội bộ). Trước đó tồn chỉ là một số chung trên `packaging_materials.qty_*`, nên khi có hai kho, engine có thể chọn một thùng còn ở kho B cho nhóm đơn đang đóng ở kho A. **Kho của thao tác** lấy từ nơi đã biết sẵn: đóng gói và tháo kiện dùng kho của nhóm đơn (`order_groups.warehouse_id`, gán lúc giữ chỗ/lấy hàng), hoàn hàng dùng kho nhận hàng hoàn, còn nhập NCC, dùng nội bộ và chuyển kho thì người dùng chọn. Nếu không chọn kho mà hệ thống chỉ có đúng một kho đang dùng thì lấy kho đó, để web/mobile cũ chưa gửi kho vẫn chạy.

`packaging_materials.qty_*` **vẫn được giữ** và là tổng mọi kho. `PackagingStockLedger` là chỗ duy nhất được đổi tồn, và mỗi lần đổi ghi cả dòng kho lẫn tổng trong cùng transaction.

## Các phương án đã cân nhắc

- **Bỏ hẳn `qty_*` trên danh mục.** Không chọn: dashboard, cảnh báo tồn, kiểm "còn tồn thì không vô hiệu hoá" và các màn danh mục đều đọc tổng. Bỏ thì phải sửa hết các chỗ đó cùng lúc, và chỉ cần deploy trước khi migrate là mọi chỗ đọc ra 0.
- **Thêm `warehouse_id` vào từng dòng `packaging_materials`.** Không chọn: mã vật tư đang là khoá duy nhất, được kế hoạch, sổ và hướng dẫn 3D tham chiếu. Nhân bản danh mục theo kho làm thông tin vật tư (kích thước, giá, mô hình 3D) lệch giữa các kho.
- **Ghi tồn tới khu/ô như hàng hoá.** Không chọn: vật tư không lấy theo FIFO và không cần lộ trình nhặt.

## Hệ quả

- Tổng và dòng kho phải luôn khớp. `take` ném lỗi (huỷ transaction) nếu tổng nhỏ hơn tồn một kho, và `scripts/migrate-packaging-stock-per-warehouse.ts` in ra mã nào bị lệch.
- Giữ chỗ thùng (`listAvailability`) chỉ đếm kế hoạch của nhóm cùng kho.
- Túi zip dùng chung `packaging_stocks` (chỉ ngăn mới), tổng nằm ở `packaging_bags.quantity_on_hand`; vì tồn khoá bằng mã nên mã túi không được trùng mã vật tư (script migrate chặn).
- Không ghi thẳng vào `qty_*` hay `packaging_stocks` ngoài ledger. Muốn đổi cách giữ tổng thì viết ADR mới thay ADR này.
