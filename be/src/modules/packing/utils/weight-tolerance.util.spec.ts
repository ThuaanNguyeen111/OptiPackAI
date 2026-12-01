import { allowedWeightRangeG, isWeightOutOfRange, type WeightTolerance } from './weight-tolerance.util';

const percentOnly: WeightTolerance = {
  abnormalWeightThreshold: 0.2,
  weightToleranceMinG: null,
  weightToleranceMaxG: null,
};
const bounded: WeightTolerance = {
  abnormalWeightThreshold: 0.1,
  weightToleranceMinG: 50,
  weightToleranceMaxG: 300,
};

describe('sai số cân cho phép', () => {
  it('chỉ có tỷ lệ: giữ nguyên luật cũ, đúng biên vẫn qua', () => {
    expect(allowedWeightRangeG(540, percentOnly)).toEqual({ min: 432, max: 648 });
    expect(isWeightOutOfRange(540, 0.648, percentOnly)).toBe(false);
    expect(isWeightOutOfRange(540, 0.432, percentOnly)).toBe(false);
    expect(isWeightOutOfRange(540, 0.649, percentOnly)).toBe(true);
    expect(isWeightOutOfRange(540, 0.431, percentOnly)).toBe(true);
  });

  it('mức sàn nới cho kiện nhẹ, mức trần siết kiện nặng', () => {
    expect(allowedWeightRangeG(200, bounded)).toEqual({ min: 150, max: 250 });
    expect(allowedWeightRangeG(540, bounded)).toEqual({ min: 486, max: 594 });
    expect(allowedWeightRangeG(10_000, bounded)).toEqual({ min: 9700, max: 10_300 });
    // Thiếu 0,35 kg trên kiện 10 kg: 3,5% — mức trần bắt được.
    expect(isWeightOutOfRange(10_000, 9.65, bounded)).toBe(true);
  });

  it('cận dưới không âm; không có cân ước tính thì luôn giữ', () => {
    expect(allowedWeightRangeG(30, bounded)).toEqual({ min: 0, max: 80 });
    expect(allowedWeightRangeG(0, bounded)).toBeNull();
    expect(isWeightOutOfRange(0, 1, bounded)).toBe(true);
  });
});
