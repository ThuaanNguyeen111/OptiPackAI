import { isAllowedProductImageUrl } from './storefront-admin.service';

// 10/12/2026 — sửa lỗi bấm "Lưu sản phẩm" trên trang quản trị AURELLE / Chợ Phiên không ăn (400 "Ảnh sản phẩm phải là
// đường dẫn ảnh hợp lệ"): ảnh tải lên được lưu dạng tương đối /storefront/images/<id> (AOFP-374) mà BE chưa chấp nhận.
describe('isAllowedProductImageUrl', () => {
  it('nhận ảnh tải lên dạng tương đối, ảnh mẫu kaira-assets và link http(s)', () => {
    expect(isAllowedProductImageUrl('/storefront/images/6b0846d09367be57fe065a1e')).toBe(true);
    expect(isAllowedProductImageUrl('/kaira-assets/images/product-item-1.jpg')).toBe(true);
    expect(isAllowedProductImageUrl('https://api.optipack.io.vn/storefront/images/6b0846d09367be57fe065a1e')).toBe(true);
  });

  it('chặn link nguy hiểm / sai dạng', () => {
    expect(isAllowedProductImageUrl('javascript:alert(1)')).toBe(false);
    expect(isAllowedProductImageUrl('/storefront/images/../admin')).toBe(false);
    expect(isAllowedProductImageUrl('/storefront/images/not-an-id')).toBe(false);
    expect(isAllowedProductImageUrl('/etc/passwd')).toBe(false);
    expect(isAllowedProductImageUrl('')).toBe(false);
  });
});
