import { ProductCategory } from '../../../common/enums/product-category.enum';
import { foldTimes } from '../../packaging/engine/units';
import type { BoxSpec, PackingUnit, Placement } from '../../packaging/engine/types';
import { arrangementAlternatives, otherBoxAlternatives, type AlternativesInput } from './arrangement-alternatives';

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
    expect(row?.fill_ratio).toBeCloseTo(0.6233, 3);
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
    // 1 hộp kính được phép dựng nghiêng (cao 80 mm): thùng phải cắt cao hơn → lấp đầy thấp hơn.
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
    expect(row?.tier).toBe('fill');
    expect(row?.reason).toContain('độ lấp đầy');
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
