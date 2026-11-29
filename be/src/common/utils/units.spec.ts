import { cmToMm, cmToMmCeil, gToKg, kgToG, kgToGCeil, mmToCm, volumetricWeightG } from './units';

describe('units', () => {
  it('đổi cm/kg ↔ mm/g, làm tròn khi sang mm/g', () => {
    expect(cmToMm(30)).toBe(300);
    expect(cmToMm(12.35)).toBe(124);
    expect(cmToMm(0.05)).toBe(1);
    expect(kgToG(0.3)).toBe(300);
    expect(kgToG(0)).toBe(0);
    expect(mmToCm(356)).toBe(35.6);
    expect(gToKg(350)).toBe(0.35);
  });

  it('làm tròn lên cho món hàng, không vấp lỗi dấu phẩy động', () => {
    expect(cmToMmCeil(28.1)).toBe(281);
    expect(cmToMmCeil(28.13)).toBe(282);
    expect(kgToGCeil(0.3)).toBe(300);
    expect(kgToGCeil(1.2345)).toBe(1235);
  });

  it('cân quy đổi từ kích thước ngoài mm, làm tròn lên gram', () => {
    expect(volumetricWeightG({ length_mm: 356, width_mm: 256, height_mm: 206 }, 5000)).toBe(3755);
    expect(volumetricWeightG({ length_mm: 350, width_mm: 250, height_mm: 200 }, 5000)).toBe(3500);
    expect(volumetricWeightG({ length_mm: 350, width_mm: 250, height_mm: 200 }, 6000)).toBe(2917);
  });
});
