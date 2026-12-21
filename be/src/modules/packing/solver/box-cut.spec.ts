import type { BoxSpec, PackingUnit } from '../../packaging/engine/types';
import { ALL_ORIENTATIONS } from '../../packaging/engine/types';
import { cutBoxNote } from '../../packaging/engine/packing-guide';
import { uncutBox } from './objective';
import { solveOrder } from './solve-order';

const box = (code: string, l: number, w: number, h: number): BoxSpec => ({
  code,
  name: code,
  inner: { length_mm: l, width_mm: w, height_mm: h },
  outer: { length_mm: l + 6, width_mm: w + 6, height_mm: h + 6 },
  tare_g: 380,
  max_load_g: 20000,
  price_vnd: 8000,
});

const BLOCK: PackingUnit = {
  item_key: 'KHOI#1',
  sku: 'KHOI',
  length_mm: 300,
  width_mm: 200,
  height_mm: 100,
  weight_g: 500,
  is_fragile: false,
  orientations: ALL_ORIENTATIONS,
  max_stack_load_g: 5000,
  foldable: false,
};

/** ADR 0005 (22/12/2026, user chốt): bộ giải không cắt hạ thùng, luôn dùng thùng nguyên trong danh mục. */
describe('Không cắt hạ thùng', () => {
  it.each(['fullest', 'fewest_parcels', 'cheapest', 'lowest_total_vnd'] as const)('%s: thùng cao gấp đôi hàng vẫn giữ nguyên cỡ', (prefer) => {
    // Trước đây CAO bị cắt còn 10 cm, đầy 100%.
    const tall = box('CAO', 300, 200, 200);
    const [parcel] = solveOrder([BLOCK], [tall], { seed: 1, prefer }).parcels;
    expect(parcel?.box).toEqual(tall);
    expect(parcel?.fill_ratio).toBeCloseTo(0.5, 5);
  });

  it('kế hoạch cũ đã cắt vẫn đọc được: uncutBox trả thùng gốc, câu dặn cắt còn nguyên', () => {
    const tall = box('CAO', 300, 200, 200);
    const stored: BoxSpec = {
      ...tall,
      inner: { ...tall.inner, height_mm: 100 },
      outer: { ...tall.outer, height_mm: 106 },
      cut_from: { inner_height_mm: 200, outer_height_mm: 206 },
    };
    expect(uncutBox(stored)).toEqual(tall);
    expect(cutBoxNote(stored)).toContain('lên 10 cm (thùng gốc 20 cm)');
    expect(cutBoxNote(tall)).toBe('');
  });
});
