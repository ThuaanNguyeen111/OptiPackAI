import { ProductCategory } from '../../../common/enums/product-category.enum';
import type { PackableItem } from '../../../common/interfaces/packaging.interface';
import { expandToUnits, validateCandidate, type BoxSpec } from '../../packaging/engine';
import { solveOrder } from './solve-order';
import type { SolveResult } from './types';

/** Đơn thật NG-261220-BACB85CD2C: 3 hộp kính dễ vỡ + 1 đầm, 2 cỡ thùng ứng viên. */
const box = (code: string, [l, w, h]: [number, number, number]): BoxSpec => ({
  code,
  name: code,
  inner: { length_mm: l, width_mm: w, height_mm: h },
  outer: { length_mm: l + 6, width_mm: w + 6, height_mm: h + 6 },
  tare_g: 80,
  max_load_g: 5000,
  price_vnd: 2400,
});
const boxes = [box('CTN-023', [250, 180, 80]), box('CTN-071', [280, 240, 80])];

function solve(glassesLoadKg: number | null): SolveResult {
  const items: PackableItem[] = [
    { sku: 'KINH', quantity: 3, length_cm: 16, width_cm: 7, height_cm: 6, weight_kg: 0.15, is_fragile: true, orientation_rule: 'upright_only', max_stack_load_kg: glassesLoadKg, product_category: ProductCategory.ACCESSORY },
    { sku: 'DAM', quantity: 1, length_cm: 30, width_cm: 22, height_cm: 0.3, weight_kg: 0.3, is_fragile: false, can_fold_in_half: true, product_category: ProductCategory.DRESS },
  ];
  return solveOrder(expandToUnits(items, { fragileCushionMm: 5 }), boxes, { prefer: 'fullest' });
}

describe('Quần áo nằm trên hàng dễ vỡ có khai sức chịu đè (22/12/2026)', () => {
  it('chưa khai: đầm phải nằm cạnh hộp kính, thùng to đầy 57%', () => {
    const r = solve(null);
    expect(r.parcels.map((p) => p.box.code)).toEqual(['CTN-071']);
    expect(r.parcels[0]?.fill_ratio).toBeCloseTo(0.568, 2);
  });

  it('khai 0,5 kg: đầm nằm trên hộp kính, thùng nhỏ đầy 85%, qua bộ kiểm độc lập', () => {
    const [p, ...rest] = solve(0.5).parcels;
    expect(rest).toEqual([]);
    if (!p) throw new Error('thiếu kiện');
    expect(p.box.code).toBe('CTN-023');
    expect(p.fill_ratio).toBeCloseTo(0.848, 2);
    expect(p.placements.find((q) => q.sku === 'DAM')?.z).toBe(70);
    expect(validateCandidate(p.units, p.box, p.placements)).toEqual([]);
  });
});
