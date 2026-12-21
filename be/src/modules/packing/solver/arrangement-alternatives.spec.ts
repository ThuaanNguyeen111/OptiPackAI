import { ProductCategory } from '../../../common/enums/product-category.enum';
import { foldTimes } from '../../packaging/engine/units';
import type { BoxSpec, PackingUnit, Placement } from '../../packaging/engine/types';
import {
  arrangementAlternatives,
  greedyAlternative,
  hardChecks,
  itemRules,
  otherBoxAlternatives,
  smallerBoxes,
  type AlternativesInput,
} from './arrangement-alternatives';
import { solveOrder } from './solve-order';

// Kiện thật AOFP-699: 3 hộp kính (dễ vỡ) + 1 đầm gập tư trong CTN-005 cắt còn 70 mm.
const box: BoxSpec = {
  code: 'CTN-005',
  name: 'Thùng carton 0201 · 350×200×150 mm lọt lòng · 3 lớp',
  kind: 'box',
  inner: { length_mm: 350, width_mm: 200, height_mm: 150 },
  outer: { length_mm: 356, width_mm: 206, height_mm: 156 },
  tare_g: 160,
  max_load_g: 10000,
  price_vnd: 3600,
  min_cut_height_mm: 70,
};

const glasses = (n: number): PackingUnit => ({
  item_key: `720000074/MATKINH-010-DEN-48#${String(n)}`,
  sku: 'MATKINH-010-DEN-48',
  length_mm: 170,
  width_mm: 80,
  height_mm: 70,
  weight_g: 200,
  is_fragile: true,
  orientations: ['LWH', 'WLH'],
  max_stack_load_g: null,
  product_category: ProductCategory.ACCESSORY,
});

const dress: PackingUnit = {
  item_key: '820000030/DAM-004-DEN-M#1',
  sku: 'DAM-004-DEN-M',
  length_mm: 300,
  width_mm: 220,
  height_mm: 3,
  weight_g: 150,
  is_fragile: false,
  orientations: ['LWH', 'WLH'],
  max_stack_load_g: 5000,
  foldable: true,
  product_category: ProductCategory.DRESS,
};

const at = (u: PackingUnit, step: number, x: number, y: number, dx: number, dy: number, dz: number, extra: Partial<Placement> = {}): Placement => ({
  item_key: u.item_key,
  sku: u.sku,
  step,
  x,
  y,
  z: 0,
  dx,
  dy,
  dz,
  orientation: 'WLH',
  ...extra,
});

function input(): AlternativesInput {
  const units = [glasses(1), glasses(2), dress, glasses(3)];
  const shaped = [glasses(1), glasses(2), foldTimes(dress, 2), glasses(3)];
  return {
    box,
    units,
    shaped,
    placements: [
      at(glasses(1), 1, 80, 0, 80, 170, 70),
      at(glasses(2), 2, 160, 0, 80, 170, 70),
      at(dress, 3, 240, 0, 110, 150, 12, { folded: true, fold_count: 2 }),
      at(glasses(3), 4, 0, 2, 80, 170, 70),
    ],
    prefer: 'fullest',
    chosenMaterials: [
      { type: 'bubble_wrap', name: 'Xốp hơi bọc hàng', quantity: 3, unit: 'tấm' },
      { type: 'fragile_tape', name: 'Tem cảnh báo hàng dễ vỡ', quantity: 1, unit: 'cái' },
    ],
  };
}

describe('arrangementAlternatives (AOFP-699)', () => {
  const rows = arrangementAlternatives(input());
  const byKind = (k: string): typeof rows => rows.filter((r) => r.kind === k);

  it('đầm đè lên kính: sai luật không đè hàng dễ vỡ', () => {
    const [row] = byKind('stack_on_fragile');
    expect(row?.verdict).toBe('invalid');
    expect(row?.violation_codes).toContain('STACK_LOAD_EXCEEDED');
    expect(row?.title).toBe('Đặt DAM-004-DEN-M lên trên MATKINH-010-DEN-48 (hàng dễ vỡ)');
    expect(row?.reason).toBe('Sai luật: không được đặt lên hàng dễ vỡ.');
    // Đầm bị dời xuống bước cuối: sai đúng ở bước đặt đầm, cả đầm lẫn kính bên dưới bị đánh dấu.
    const last = row?.placements.at(-1);
    expect(last?.sku).toBe('DAM-004-DEN-M');
    expect(row?.failed_step).toBe(row?.placements.length);
    expect(row?.failed_item_keys).toContain(last?.item_key);
    expect(row?.failed_item_keys.length).toBeGreaterThan(1);
    expect(row?.placements.map((p) => p.step)).toEqual(row?.placements.map((_, i) => i + 1));
  });

  it('kính lên đầm: đáy hàng cứng không được đỡ đủ', () => {
    const [row] = byKind('hard_on_soft');
    expect(row?.verdict).toBe('invalid');
    expect(row?.violation_codes).toContain('NO_SUPPORT');
    expect(row?.reason).toBe('Sai luật: đáy hàng cứng phải được đỡ kín 100%.');
    expect(row?.placements.at(-1)?.sku).toBe('MATKINH-010-DEN-48');
    expect(row?.failed_step).toBe(row?.placements.length);
  });

  it('bớt gập đầm: không chen vừa chỗ cũ', () => {
    const rowsFold = byKind('less_fold');
    expect(rowsFold).toHaveLength(2);
    expect(rowsFold.map((r) => r.verdict)).toEqual(['invalid', 'invalid']);
    expect(rowsFold[0]?.title).toContain('gập đôi thay vì gập tư');
  });

  it('lật đối xứng: hợp lệ và ngang bằng — cách xếp không duy nhất', () => {
    const [row] = byKind('mirror');
    expect(row?.verdict).toBe('tie');
    // Lật gương giữ nguyên thể tích và thùng → độ đầy bằng đúng cách đang chọn (AOFP-718: thùng dưới 80% không cắt hạ).
    expect(row?.fill_ratio).toBeCloseTo(rows[0]?.fill_ratio ?? -1, 3);
    expect(row?.failed_step).toBeNull();
    expect(row?.box?.code).toBe('CTN-005');
  });

  it('cách đang chọn đứng đầu, đi hết bước', () => {
    expect(rows[0]?.kind).toBe('chosen');
    expect(rows[0]?.failed_step).toBeNull();
    expect(rows[0]?.placements).toHaveLength(4);
  });

  it('xoay kính tại chỗ: không có cách nào tốt hơn cách đang chọn', () => {
    const rotations = byKind('rotate');
    expect(rotations.length).toBeGreaterThan(0);
    expect(rotations.every((r) => r.verdict !== 'better')).toBe(true);
  });

  it('bỏ vật tư: sai quy chuẩn, nêu đúng luật', () => {
    const dropped = byKind('drop_material');
    expect(dropped.map((r) => r.verdict)).toEqual(['invalid', 'invalid']);
    expect(dropped[0]?.reason).toContain('bọc xốp hơi');
  });

  it('cách hợp lệ mà kém hơn: ghi bậc thua, không ép thành sai', () => {
    // 1 hộp kính được phép dựng nghiêng (cao 80 mm). AOFP-718: thùng dưới 80% không cắt hạ → cùng độ đầy, thua ở trọng tâm cao hơn.
    const g: PackingUnit = { ...glasses(1), orientations: ['LWH', 'LHW'] };
    const [row] = arrangementAlternatives({
      box,
      units: [g],
      shaped: [g],
      placements: [{ ...at(g, 1, 0, 0, 170, 80, 70), orientation: 'LWH' }],
      prefer: 'fullest',
      chosenMaterials: [],
    }).filter((r) => r.kind === 'rotate');
    expect(row?.verdict).toBe('worse');
    expect(row?.tier).toBe('cog');
    expect(row?.reason).toContain('trọng tâm');
  });

  it('kiện không có tọa độ: không dựng gì', () => {
    expect(arrangementAlternatives({ ...input(), placements: [] })).toEqual([]);
  });

  it('đổi thùng: lấy thùng xếp được từ bảng so sánh, ghi đúng luật nhưng kém hơn', () => {
    const base = { is_chosen: false, parcels: 1, fill_ratio: 0.5 };
    const rows = otherBoxAlternatives([
      { ...base, box_code: 'CTN-005', box_name: 'Thùng 5', is_chosen: true, rank: 1, verdict: 'Thùng đang chọn.' },
      { ...base, box_code: 'CTN-013', box_name: 'Thùng 13', rank: 3, parcels: 2, verdict: 'Cần 2 thùng. Thua thùng CTN-005: số kiện 2 so với 1.' },
      { ...base, box_code: 'CTN-014', box_name: 'Thùng 14', rank: 2, verdict: 'Thua thùng CTN-005: độ lấp đầy 57% so với 62%.' },
      { ...base, box_code: 'CTN-015', box_name: 'Thùng 15', rank: null, verdict: 'Không vừa.' },
    ]);
    expect(rows.map((r) => r.title)).toEqual(['Dùng Thùng 14', 'Dùng Thùng 13 (tách 2 kiện)']);
    expect(rows[0]?.reason).toBe('Đúng luật nhưng kém hơn: độ lấp đầy 57% so với 62%.');
    expect(rows[1]?.reason).toBe('Đúng luật nhưng kém hơn: số kiện 2 so với 1.');
    expect(rows.every((r) => r.verdict === 'worse')).toBe(true);
    expect(rows.every((r) => r.box === null && r.placements.length === 0)).toBe(true);
    const box = input().box;
    const withLayout = otherBoxAlternatives(
      [{ box_code: 'CTN-014', box_name: 'Thùng 14', is_chosen: false, rank: 2, fill_ratio: 0.57, verdict: 'x' }],
      () => ({ box, placements: input().placements }),
    );
    expect(withLayout[0]?.box?.code).toBe('CTN-005');
    expect(withLayout[0]?.placements.map((p) => p.step)).toEqual([1, 2, 3, 4]);
  });
});

describe('AOFP-699 — luật từng món, dấu ✓, cách thông thường, thùng nhỏ hơn', () => {
  it('luật từng mã: kính dễ vỡ không cho đè, đầm gập tư được gập, đỡ 80%', () => {
    const { units, shaped, placements } = input();
    const rules = itemRules(units, shaped, placements);
    const kinh = rules.find((r) => r.sku === 'MATKINH-010-DEN-48');
    const dam = rules.find((r) => r.sku === 'DAM-004-DEN-M');
    expect(kinh).toMatchObject({ quantity: 3, fragile: true, max_stack_load_g: null, upright_only: true, fold_count: 0, load_on_top_g: 0 });
    expect(dam).toMatchObject({ quantity: 1, foldable: true, fold_count: 2, min_support_pct: 80, on_floor: true });
  });

  it('dấu ✓ đều PASS cho cách đang chọn; lòi ra ngoài thì OUT_OF_BOUNDS FAIL', () => {
    const { shaped, placements } = input();
    expect(hardChecks(shaped, box, placements).every((c) => c.pass)).toBe(true);
    const out = placements.map((p, i) => (i === 0 ? { ...p, x: 320 } : p));
    const failed = hardChecks(shaped, box, out).filter((c) => !c.pass).map((c) => c.code);
    expect(failed).toContain('OUT_OF_BOUNDS');
  });

  it('cách thông thường giải mã đúng 1 lần, không tốt hơn cách bộ giải chọn', () => {
    const i = input();
    const greedy = solveOrder(i.units, [box], { prefer: i.prefer, greedyOnly: true });
    expect(greedy.search?.evaluations).toBe(1);
    const r = greedyAlternative(i, greedy);
    expect(r?.row.kind).toBe('greedy');
    expect(r?.compare.greedy.box_codes).toEqual(['CTN-005']);
    expect(r?.compare.verdict).not.toBe('better');
  });

  it('thùng nhỏ hơn: có số đo thể tích/cân/cạnh, kết luận lấy từ bảng so sánh', () => {
    const small: BoxSpec = { ...box, code: 'CTN-001', name: 'Thùng nhỏ', inner: { length_mm: 150, width_mm: 100, height_mm: 80 } };
    const rows = [
      { box_code: 'CTN-005', box_name: box.name, is_chosen: true, rank: 1, parcels: 1, fill_ratio: 0.5, verdict: 'Thùng đang chọn.' },
      { box_code: 'CTN-001', box_name: 'Thùng nhỏ', is_chosen: false, rank: null, parcels: null, fill_ratio: null, verdict: 'Không xếp vừa.' },
    ];
    const [only, ...rest] = smallerBoxes(input().units, box, rows, new Map([[box.code, box], [small.code, small]]));
    expect(rest).toHaveLength(0);
    expect(only).toMatchObject({ box_code: 'CTN-001', parcels: null, reason: 'Không xếp vừa.', inner_volume_mm3: 150 * 100 * 80, longest_inner_mm: 150 });
    expect(only?.items_volume_mm3).toBe(3 * 170 * 80 * 70 + 300 * 220 * 3);
    expect(only?.longest_item_mm).toBe(170);
  });
});
