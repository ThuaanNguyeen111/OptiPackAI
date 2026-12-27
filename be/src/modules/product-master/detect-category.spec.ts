import { ProductCategory } from '../../common/enums/product-category.enum';
import { detectCategory } from './detect-category';

describe('detectCategory', () => {
  it.each([
    ['DAM-004-XANHLA-S', ProductCategory.DRESS],
    ['MU-013-DEN-F', ProductCategory.ACCESSORY],
    ['POLO-014-TRANG-M', ProductCategory.SHIRT],
    ['SHORT-007-BE-L', ProductCategory.SHORTS],
    ['AOTHUN-001-DEN-S', ProductCategory.T_SHIRT],
    ['SOMI-002-TRANG-M', ProductCategory.SHIRT],
    ['KHOAC-003-DEN-XL', ProductCategory.JACKET],
    ['QUANDAI-006-DEN-M', ProductCategory.TROUSERS],
    ['DEP-008-NAU-27', ProductCategory.SANDALS],
    ['TUIXACH-009-KEM-18', ProductCategory.BAG],
    ['MATKINH-010-DEN-48', ProductCategory.ACCESSORY],
    ['XYZ-99', null],
  ])('mã %s → %s', (sku, expected) => {
    expect(detectCategory(null, sku)).toBe(expected);
  });

  it.each([
    ['Áo thun phối quần short', ProductCategory.T_SHIRT],
    ['Áo kiểu nữ màu xanh đậm', null],
    ['Quần jean short rách', ProductCategory.SHORTS],
    ['Mẫu đẹp: Đầm công sở', ProductCategory.DRESS],
    ['Ao khoac du nam', ProductCategory.JACKET],
  ])('tên "%s" → %s', (name, expected) => {
    expect(detectCategory(name, 'XYZ-99')).toBe(expected);
  });

  it('tên thắng mã SKU; tên không rõ thì dùng mã', () => {
    expect(detectCategory('Váy hoa nhí', 'SHORT-1')).toBe(ProductCategory.DRESS);
    expect(detectCategory('Mẫu mới 2026 đỏ', 'SHORT-1')).toBe(ProductCategory.SHORTS);
  });
});

describe('detectCategory — gấu bông (AOFP-763)', () => {
  it('nhận gấu bông, thú bông, gối ôm theo tên và theo mã', () => {
    expect(detectCategory('Gấu bông Teddy 60cm', 'X-1')).toBe(ProductCategory.PLUSH);
    expect(detectCategory('Gối ôm hình cá mập', 'X-2')).toBe(ProductCategory.PLUSH);
    expect(detectCategory(null, 'GAUBONG-60')).toBe(ProductCategory.PLUSH);
    expect(detectCategory('Túi xách da', 'X-3')).toBe(ProductCategory.BAG);
  });
});
