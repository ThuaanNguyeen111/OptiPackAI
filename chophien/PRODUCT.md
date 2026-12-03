# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Khách trẻ Việt Nam săn deal thời trang (sinh viên, người đi làm trẻ), chủ yếu lướt bằng điện thoại,
muốn tìm nhanh món vừa túi tiền và đặt ngay. Người thứ hai: người quản trị shop (Admin) sửa sản phẩm,
danh mục, vùng giao hỏa tốc trên máy tính.

## Product Purpose

Chợ Phiên là shop bán hàng thứ 2 của dự án OptiPackAI, chạy như một sàn riêng: đơn đổ vào OptiPack qua
Open API + webhook, cùng người nhận thì gộp chung kiện với đơn AURELLE. Thành công = khách mua được từ
đầu đến cuối (xem hàng → giỏ → thanh toán COD → theo dõi đơn → đổi/trả), đơn về OptiPack.

## Positioning

Cùng hàng (chung seller SKU) với AURELLE nhưng giá riêng thấp hơn, hiện giá gạch ngang. AURELLE là
storefront thời trang cao cấp tối giản; Chợ Phiên là chợ deal sôi động, dễ mua.

## Capabilities and Constraints

- Next.js 15 app riêng (`chophien/`, cổng 3002), logic dùng chung `@optipack/storefront-core`, gọi BE
  storefront với header `x-store-code: chophien`.
- Trang khách: trang chủ, shop, chi tiết sản phẩm, giỏ, checkout (COD, giao thường/hỏa tốc), đăng
  nhập/đăng ký, tài khoản, đơn, đổi/trả. Trang admin: đăng nhập riêng, sản phẩm, danh mục, hỏa tốc.
- Không có tính năng phiên sale/flash sale/đếm ngược: "phiên" chỉ là giọng thương hiệu.
- Ảnh lưu đường dẫn tương đối (`/storefront/images/...`).

## Brand Commitments

- Tên: Chợ Phiên. Giọng: chợ phiên Việt — rộn ràng, thân mật, nói thẳng giá.
- Không bịa đánh giá, lượt bán, đồng hồ đếm ngược hay khuyến mãi không có trong dữ liệu.

## Evidence on Hand

Dữ liệu thật từ BE: 11 sản phẩm / 37 biến thể / 6 danh mục chép từ AURELLE (seed-chophien-catalog.ts),
ảnh sản phẩm của AURELLE. Không có đánh giá, review, logo đối tác.

## Product Principles

1. Giá và hành động mua luôn thấy ngay, trên điện thoại trước.
2. Sôi động nhưng không lừa: mọi con số trên trang đến từ dữ liệu thật.
3. Mua nhanh: ít bước, trạng thái đơn rõ ràng.

## Accessibility & Inclusion

Tương phản đạt WCAG AA, điều khiển bằng bàn phím, nhãn form rõ ràng, responsive từ 360 px.
