import { ProductCategory } from '../../common/enums/product-category.enum';
import { findUnusualMeasurement, unusualMeasurementMessage } from './unusual-measurement';

/** 07/12/2026 (rà nhập bậy 10.8) — ngưỡng bất thường theo loại hàng. */
describe('findUnusualMeasurement', () => {
  it('áo thun mẫu chuẩn 30×22×1 cm, 0,2 kg → bình thường', () => {
    expect(findUnusualMeasurement(ProductCategory.T_SHIRT, { lengthCm: 30, widthCm: 22, heightCm: 1, weightKg: 0.2 })).toBeNull();
  });

  it('áo thun gõ thừa số 0: 300 × 200 × 100 cm, 80 kg → vượt cả 4 ô, câu hỏi lại rõ ràng', () => {
    const u = findUnusualMeasurement(ProductCategory.T_SHIRT, { lengthCm: 300, widthCm: 200, heightCm: 100, weightKg: 80 });
    expect(u?.exceeded).toEqual(['length_cm', 'width_cm', 'height_cm', 'weight_kg']);
    if (!u) throw new Error('phải có kết quả');
    expect(unusualMeasurementMessage(u)).toBe(
      'Áo thun thường ≤ 50 cm mỗi chiều và ≤ 1 kg. Bạn nhập 300 × 200 × 100 cm, 80 kg — đúng không? Nếu đúng, gửi lại kèm confirm_unusual_size: true.',
    );
  });

  it('quần áo bỏ trống độ dày (tính từ GSM) → không xét chiều cao', () => {
    expect(findUnusualMeasurement(ProductCategory.SHIRT, { lengthCm: 30, widthCm: 22, heightCm: null, weightKg: 0.24 })).toBeNull();
  });

  it('hộp giày 33×22×12 cm, 1,2 kg → bình thường; giày 5 kg → vượt cân', () => {
    expect(findUnusualMeasurement(ProductCategory.SHOES, { lengthCm: 33, widthCm: 22, heightCm: 12, weightKg: 1.2 })).toBeNull();
    expect(findUnusualMeasurement(ProductCategory.SHOES, { lengthCm: 33, widthCm: 22, heightCm: 12, weightKg: 5 })?.exceeded).toEqual(['weight_kg']);
  });

  it('loại "khác" không có ngưỡng riêng', () => {
    expect(findUnusualMeasurement(ProductCategory.OTHER, { lengthCm: 300, widthCm: 200, heightCm: 100, weightKg: 80 })).toBeNull();
  });
});
