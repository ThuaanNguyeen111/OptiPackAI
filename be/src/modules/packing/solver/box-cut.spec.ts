import type { BoxSpec, PackingUnit, Placement } from '../../packaging/engine/types';
import { ALL_ORIENTATIONS, UPRIGHT_ORIENTATIONS } from '../../packaging/engine/types';
import { cutBoxNote } from '../../packaging/engine/packing-guide';
import { cutBoxToLoad, uncutBox } from './objective';
import { solveOrder, validatePlan } from './solve-order';

jest.setTimeout(60_000);

/** Luật 08/11/2026 (user chốt): cắt hạ thùng carton xuống sát chồng hàng khi bỏ được ≥ 5 cm. */
const BOX_L: BoxSpec = {
  code: 'BOX-L',
  name: 'Thùng carton L',
  inner: { length_mm: 500, width_mm: 400, height_mm: 350 },
  outer: { length_mm: 506, width_mm: 406, height_mm: 356 },
  tare_g: 380,
  max_load_g: 20000,
  price_vnd: 8000,
};

/** Món phủ kín đáy thùng L → cắt sát đỉnh luôn đầy 100% (đạt 80%). */
const at = (z: number, dz: number, dx = 500, dy = 400): Placement => ({
  item_key: 'A#1', sku: 'A', step: 1, x: 0, y: 0, z, dx, dy, dz, orientation: 'LWH',
});

const unit = (sku: string, l: number, w: number, h: number, g: number, category: string, soft: boolean): PackingUnit => ({
  item_key: `${sku}#1`,
  sku,
  length_mm: l,
  width_mm: w,
  height_mm: h,
  weight_g: g,
  is_fragile: false,
  orientations: soft ? UPRIGHT_ORIENTATIONS : ALL_ORIENTATIONS,
  max_stack_load_g: 5000,
  foldable: soft,
  product_category: category,
});

describe('Cắt hạ thùng', () => {
  // ADR 0002 (13/11/2026): không cắt thấp hơn thùng thấp nhất của danh mục.
  it('không cắt thấp hơn sàn min_cut_height_mm: hàng cao 8,5 cm trong thùng L chỉ cắt xuống 10 cm', () => {
    const cut = cutBoxToLoad({ ...BOX_L, min_cut_height_mm: 100 }, [at(0, 85)]);
    expect(cut.inner.height_mm).toBe(100);
    expect(cut.outer.height_mm).toBe(106);
    expect(cut.cut_from).toEqual({ inner_height_mm: 350, outer_height_mm: 356 });
  });

  it('sàn làm phần bỏ được < 5 cm thì không cắt (thùng M cao 20 cm, sàn 16 cm)', () => {
    const boxM: BoxSpec = { ...BOX_L, inner: { ...BOX_L.inner, height_mm: 200 }, outer: { ...BOX_L.outer, height_mm: 206 }, min_cut_height_mm: 160 };
    expect(cutBoxToLoad(boxM, [at(0, 150)]).cut_from).toBeUndefined();
  });

  it('cắt xuống đỉnh chồng hàng làm tròn lên cm, thành thùng giữ nguyên độ dày', () => {
    const cut = cutBoxToLoad(BOX_L, [at(0, 120), at(120, 105)]);
    expect(cut.inner.height_mm).toBe(230);
    expect(cut.outer.height_mm).toBe(236);
    expect(cut.cut_from).toEqual({ inner_height_mm: 350, outer_height_mm: 356 });
    expect(cut.code).toBe('BOX-L');
  });

  it('bỏ được dưới 5 cm thì không cắt; túi niêm phong không cắt', () => {
    expect(cutBoxToLoad(BOX_L, [at(0, 310)])).toEqual(BOX_L);
    expect(cutBoxToLoad(BOX_L, [at(0, 300)]).inner.height_mm).toBe(300);
    const mailer: BoxSpec = { ...BOX_L, kind: 'mailer' };
    expect(cutBoxToLoad(mailer, [at(0, 50)])).toEqual(mailer);
  });

  // (21/12/2026, user chốt) Cắt hạ là lựa chọn cuối: chỉ cắt khi cắt xong đạt 80%.
  it('cắt xong vẫn dưới 80% thì giữ thùng nguyên', () => {
    expect(cutBoxToLoad(BOX_L, [at(0, 100, 400, 400)]).inner.height_mm).toBe(100); // 80%
    expect(cutBoxToLoad(BOX_L, [at(0, 100, 390, 400)])).toEqual(BOX_L); // 78%
  });

  it('thùng nguyên đạt 80% thắng thùng cắt đầy hơn; thùng cắt đạt 80% thắng thùng nguyên dưới 80%', () => {
    const block = [unit('KHOI', 300, 200, 100, 500, 'other', false)];
    const box = (code: string, l: number, w: number, h: number): BoxSpec => ({
      ...BOX_L, code, inner: { length_mm: l, width_mm: w, height_mm: h }, outer: { length_mm: l + 6, width_mm: w + 6, height_mm: h + 6 },
    });
    const snug = box('VUA', 320, 210, 110); // nguyên, đầy 89%
    const tall = box('CAO', 300, 200, 200); // cắt còn 10 cm, đầy 100%
    const wide = box('RONG', 400, 300, 110); // nguyên, đầy 45%
    for (const prefer of ['fullest', 'fewest_parcels'] as const) {
      expect(solveOrder(block, [snug, tall], { seed: 1, prefer }).parcels[0]?.box.code).toBe('VUA');
      const cut = solveOrder(block, [wide, tall], { seed: 1, prefer }).parcels[0]?.box;
      expect(cut?.code).toBe('CAO');
      expect(cut?.cut_from).toBeDefined();
    }
  });

  it('cắt lại luôn tính từ thùng gốc, uncutBox trả đúng thùng danh mục', () => {
    const low = cutBoxToLoad(BOX_L, [at(0, 100)]);
    expect(cutBoxToLoad(low, [at(0, 250)]).inner.height_mm).toBe(250);
    expect(cutBoxToLoad(low, [at(0, 340)])).toEqual(BOX_L);
    expect(uncutBox(low)).toEqual(BOX_L);
  });

  it('câu dặn cắt chỉ có khi thùng được cắt', () => {
    expect(cutBoxNote(BOX_L)).toBe('');
    expect(cutBoxNote(cutBoxToLoad(BOX_L, [at(0, 245)]))).toContain('lên 25 cm (thùng gốc 35 cm)');
  });

  it('đơn 8 món: cắt sát chồng hàng vẫn dưới 80% → giữ thùng nguyên', () => {
    const order = [
      unit('AO-KHOAC', 350, 300, 60, 700, 'jacket', true),
      unit('AO-THUN', 360, 240, 40, 220, 't_shirt', true),
      unit('GIAY', 330, 210, 120, 900, 'shoes', false),
      unit('QUAN-DAI', 380, 300, 60, 650, 'trousers', true),
      unit('QUAN-SHORT', 300, 240, 40, 300, 'shorts', true),
      unit('SO-MI', 360, 260, 50, 300, 'shirt', true),
      unit('TUI-XACH', 300, 240, 120, 600, 'bag', false),
      unit('VAY', 320, 250, 30, 250, 'dress', true),
    ];
    const result = solveOrder(order, [BOX_L], { seed: 1 });
    const [parcel] = result.parcels;
    expect(result.parcels).toHaveLength(1);
    expect(parcel?.box.cut_from).toBeUndefined();
    expect(parcel?.fill_ratio).toBeLessThan(0.8);
    expect(validatePlan(result.parcels, order.map((u) => u.item_key))).toEqual([]);
  });
});
