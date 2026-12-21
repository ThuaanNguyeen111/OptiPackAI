import type { BoxSpec, PackingUnit } from '../../packaging/engine/types';
import { ALL_ORIENTATIONS } from '../../packaging/engine/types';
import { compareObjective, objectiveOf } from './objective';
import { mulberry32 } from './prng';
import { proveFullest, proveOptimality } from './proof';
import { solveOrder, variantsOf } from './solve-order';

jest.setTimeout(120_000);

/**
 * (21/12/2026) Bậc số kiện dưới 80% / số thùng cắt hạ đứng ngay sau số kiện: nhãn optimal_global vẫn phải đúng.
 * Đơn 1–2 món: lấy phương án của TỪNG thùng (cả thùng kém) làm "đang chọn" rồi chứng minh; nhãn optimal_global
 * thì không thùng nào giải riêng (vét cạn) được tốt hơn nó.
 */
const box = (code: string, l: number, w: number, h: number): BoxSpec => ({
  code,
  name: code,
  inner: { length_mm: l, width_mm: w, height_mm: h },
  outer: { length_mm: l + 6, width_mm: w + 6, height_mm: h + 6 },
  tare_g: Math.round((l * w + l * h + w * h) / 2000),
  max_load_g: 20000,
  price_vnd: 2000,
  min_cut_height_mm: 50,
});

const CATALOG = [
  box('A', 200, 150, 100),
  box('B', 300, 200, 200),
  box('C', 300, 250, 120),
  box('D', 400, 300, 300),
  box('E', 220, 160, 60),
  box('F', 350, 250, 150),
];

describe('Chứng minh tối ưu với bậc dưới 80% + cắt hạ', () => {
  it.each(['fullest', 'fewest_parcels'] as const)('%s: optimal_global không bị thùng nào giải riêng vượt', (prefer) => {
    const rand = mulberry32(20261221);
    const dim = (lo: number, hi: number): number => Math.round((lo + rand() * (hi - lo)) / 10) * 10;
    let proved = 0;
    for (let i = 0; i < 40; i += 1) {
      const units: PackingUnit[] = Array.from({ length: 1 + Math.floor(rand() * 2) }, (_, j) => ({
        item_key: `K${String(i)}#${String(j)}`,
        sku: `K${String(i)}-${String(j)}`,
        length_mm: dim(80, 280),
        width_mm: dim(60, 190),
        height_mm: dim(30, 140),
        weight_g: 300,
        is_fragile: false,
        orientations: ALL_ORIENTATIONS,
        max_stack_load_g: 5000,
        foldable: false,
      }));
      const variants = units.map(variantsOf);
      const alone = CATALOG.map((b) => solveOrder(units, [b], { seed: 1, prefer })).filter((a) => a.unplaced.length === 0 && a.parcels.length === 1);
      for (const chosen of alone) {
        const prove = prefer === 'fullest' ? proveFullest : proveOptimality;
        if (prove(units, variants, CATALOG, undefined, chosen.parcels, 1).label !== 'optimal_global') continue;
        proved += 1;
        const target = objectiveOf(chosen.parcels, 0);
        for (const other of alone)
          expect({ chosen: chosen.parcels[0]?.box.code, other: other.parcels[0]?.box.code, better: compareObjective(other.objective, target, prefer) < 0 })
            .toMatchObject({ better: false });
      }
    }
    expect(proved).toBeGreaterThan(5);
  });
});
