import { ProductCategory } from '../../common/enums/product-category.enum';
import { styleCode } from '../product-master/product-master.service';
import { isFlatLayout, modelCategoryMismatch, modelSourceLabel } from './model-rules';

const garment = { source: 'category' as const, kind: 'garment' as const, has_fold_rig: true };
const placeholder = { source: 'primitive' as const, kind: 'rigid' as const, has_fold_rig: false };
const upload = { source: 'upload' as const, kind: 'rigid' as const, has_fold_rig: false };

describe('AOFP-352 — mô hình hợp loại SKU', () => {
  it('quần áo chỉ nhận mô hình quần áo có rig gập', () => {
    expect(modelCategoryMismatch(ProductCategory.T_SHIRT, garment)).toBeNull();
    expect(modelCategoryMismatch(ProductCategory.T_SHIRT, placeholder)).not.toBeNull();
    expect(modelCategoryMismatch(ProductCategory.DRESS, { ...garment, has_fold_rig: false })).not.toBeNull();
    expect(modelCategoryMismatch(ProductCategory.SHIRT, upload)).not.toBeNull();
  });

  it('túi xách không dùng hình đại diện; hàng khác nhận mọi mô hình cứng', () => {
    expect(modelCategoryMismatch(ProductCategory.BAG, placeholder)).not.toBeNull();
    expect(modelCategoryMismatch(ProductCategory.BAG, upload)).toBeNull();
    expect(modelCategoryMismatch(ProductCategory.OTHER, placeholder)).toBeNull();
    expect(modelCategoryMismatch(null, placeholder)).toBeNull();
    expect(modelCategoryMismatch(ProductCategory.OTHER, garment)).not.toBeNull();
  });

  it('mô hình vật tư (thùng, túi, chống sốc) không gắn cho SKU nào', () => {
    const carton = { ...upload, used_for: 'material' as const };
    expect(modelCategoryMismatch(ProductCategory.OTHER, carton)).not.toBeNull();
    expect(modelCategoryMismatch(null, carton)).not.toBeNull();
    expect(modelCategoryMismatch(ProductCategory.OTHER, { ...upload, used_for: 'product' as const })).toBeNull();
  });

  it('nhãn nguồn', () => {
    expect(modelSourceLabel(placeholder)).toBe('Hình đại diện — dựng từ kích thước');
    expect(modelSourceLabel(upload)).toBe('Mô hình riêng');
  });
});

describe('AOFP-352 — mã mẫu để gợi ý mô hình', () => {
  it('cắt đoạn size/màu cuối', () => {
    expect(styleCode('TS-BASIC-L')).toBe('TS-BASIC');
    expect(styleCode('SERUM_30ML')).toBe('SERUM');
    expect(styleCode('ABC')).toBeNull();
  });
});

describe('Đợt 2 — gập tự động cho file quần áo trải phẳng', () => {
  it('áo trải phẳng không có xương vẫn hợp với SKU quần áo, nhãn ghi bước gập tự tạo', () => {
    const flat = { source: 'upload' as const, kind: 'garment' as const, has_fold_rig: false, auto_fold: true };
    expect(modelCategoryMismatch(ProductCategory.T_SHIRT, flat)).toBeNull();
    expect(modelCategoryMismatch(ProductCategory.OTHER, flat)).not.toBeNull();
    expect(modelSourceLabel(flat)).toBe('Mô hình riêng — bước gập tự tạo');
  });

  it('isFlatLayout: mỏng theo trục Y so với cạnh ngắn của mặt sàn', () => {
    expect(isFlatLayout({ x: 0.6, y: 0.02, z: 0.7 })).toBe(true);
    expect(isFlatLayout({ x: 0.6, y: 0.13, z: 0.7 })).toBe(false); // > 20% của 0,6
    expect(isFlatLayout({ x: 0.3, y: 0.6, z: 0.05 })).toBe(false); // áo dựng đứng
    expect(isFlatLayout({ x: 0.3, y: 0, z: 0.3 })).toBe(false);
  });
});
