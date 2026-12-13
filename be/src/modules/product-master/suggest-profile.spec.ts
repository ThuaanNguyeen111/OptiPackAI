import { ProductCategory } from '../../common/enums/product-category.enum';
import type { ProductMaster } from './schemas/product-master.schema';
import { suggestProfile } from './suggest-profile';

const measured = (sku: string, category: ProductCategory, dims: [number, number, number, number], extra: Partial<ProductMaster> = {}): ProductMaster =>
  ({
    seller_sku: sku,
    product_category: category,
    dimension: { package_length_cm: dims[0], package_width_cm: dims[1], package_height_cm: dims[2], package_weight_kg: dims[3] },
    ...extra,
  }) as ProductMaster;

const { DRESS, SHIRT, SHORTS, ACCESSORY, SHOES } = ProductCategory;
const catalog = [
  measured('DAM-004-DEN-L', DRESS, [30, 22, 0.3, 0.32], { can_fold_in_half: true, outer_requirement: 'mailer_ok' }),
  measured('DAM-004-DEN-M', DRESS, [30, 22, 0.3, 0.3], { can_fold_in_half: true, outer_requirement: 'mailer_ok' }),
  measured('VAY-005-HONG-S', DRESS, [28, 21, 0.3, 0.2]),
  measured('SHORT-012-XANHDUONG-L', SHORTS, [30, 20, 4, 0.5]),
  measured('SHORT-007-DEN-L', SHORTS, [22, 15, 0.4, 0.22]),
  measured('MU-011-DEN-54', ACCESSORY, [26, 19, 12, 0.12], { orientation_rule: 'upright_only', max_stack_load_kg: 0.5 }),
  measured('MATKINH-010-DEN-48', ACCESSORY, [16, 7, 6, 0.15], { is_fragile: true }),
  measured('SOMI-002-TRANG-M', SHIRT, [31, 24, 0.3, 0.22], { fabric_gsm: 130 }),
];

describe('suggestProfile', () => {
  it('cùng mẫu thắng cùng size ở mẫu khác, lấy size gần nhất; độ dày quần áo để trống cho GSM', () => {
    expect(suggestProfile('DAM-004-XANHLA-S', DRESS, catalog)).toEqual({
      fromSku: 'DAM-004-DEN-M',
      lengthCm: 30,
      widthCm: 22,
      heightCm: null,
      weightKg: 0.3,
      fabricGsm: null,
      isFragile: false,
      orientationRule: 'any',
      maxStackLoadKg: null,
      canFoldInHalf: true,
      outerRequirement: 'mailer_ok',
    });
  });

  it('số đo riêng của mẫu được giữ', () => {
    expect(suggestProfile('SHORT-012-XANHDUONG-M', SHORTS, catalog)).toMatchObject({ fromSku: 'SHORT-012-XANHDUONG-L', lengthCm: 30, widthCm: 20, weightKg: 0.5 });
  });

  it('quần áo mẫu mới: khuôn gấp chuẩn, cân theo SKU cùng loại', () => {
    expect(suggestProfile('POLO-001-DEN', SHIRT, catalog)).toMatchObject({ fromSku: 'SOMI-002-TRANG-M', lengthCm: 30, widthCm: 22, weightKg: 0.22, fabricGsm: null });
    expect(suggestProfile('POLO-001-DEN', SHIRT, [])).toMatchObject({ fromSku: null, lengthCm: 30, widthCm: 22, weightKg: null, canFoldInHalf: true });
  });

  it('phụ kiện chỉ lấy mẫu cùng loại mã (mũ không lấy theo kính)', () => {
    expect(suggestProfile('MU-013-BE-24', ACCESSORY, catalog)).toMatchObject({ fromSku: 'MU-011-DEN-54', heightCm: 12, orientationRule: 'upright_only', maxStackLoadKg: 0.5 });
    expect(suggestProfile('KHAN-001-DO-F', ACCESSORY, catalog)).toBeNull();
    expect(suggestProfile('GIAY-001-DEN-40', SHOES, catalog)).toBeNull();
  });
});
