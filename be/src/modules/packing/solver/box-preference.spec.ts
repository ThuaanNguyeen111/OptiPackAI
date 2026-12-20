import type { BoxSpec, PackingUnit } from '../../packaging/engine/types';
import { UPRIGHT_ORIENTATIONS } from '../../packaging/engine/types';
import { applyBoxPreference } from './box-preference';
import { solveWithMailers, type MailerSolveOptions } from './solve-with-mailers';

jest.setTimeout(60_000);

const box = (code: string, l: number, w: number, h: number, price: number): BoxSpec => ({
  code,
  name: code,
  inner: { length_mm: l, width_mm: w, height_mm: h },
  outer: { length_mm: l + 6, width_mm: w + 6, height_mm: h + 6 },
  tare_g: 200,
  max_load_g: 20000,
  price_vnd: price,
});

const tee = (n: number): PackingUnit => ({
  item_key: `TEE#${String(n)}`,
  sku: 'TEE',
  length_mm: 280,
  width_mm: 200,
  height_mm: 30,
  weight_g: 250,
  is_fragile: false,
  orientations: UPRIGHT_ORIENTATIONS,
  max_stack_load_g: 5000,
  foldable: false,
  product_category: 't_shirt',
});

const SMALL = box('CTN-SMALL', 300, 220, 100, 3000);
const BIG = box('CTN-BIG', 450, 350, 250, 9000);
const BOXES = [SMALL, BIG];
const NO_MAILERS: MailerSolveOptions = { mailers: [] };
const rule = (boxCode: string): { boxCode: string; label: string } => ({ boxCode, label: 'áo thun' });

describe('AOFP-490 — luật ưu tiên thùng từ góp ý đã duyệt', () => {
  it('thùng đề xuất xếp đủ, không thêm kiện → dùng thùng đó và ghi lý do', () => {
    const units = [tee(1), tee(2)];
    const normal = solveWithMailers(units, BOXES, {}, NO_MAILERS);
    // Không xét giá bao bì: CTN-BIG xếp 2 áo phẳng rồi cắt hạ (cân quy đổi thấp hơn CTN-SMALL chưa cắt được).
    const other = normal.parcels[0]?.box.code === 'CTN-BIG' ? 'CTN-SMALL' : 'CTN-BIG';
    const out = applyBoxPreference(units, BOXES, {}, NO_MAILERS, normal, rule(other));
    expect(out.applied).toBe(true);
    expect(out.result.parcels.map((p) => p.box.code)).toEqual([other]);
    expect(out.result.explanation[0]).toContain('đã áp dụng');
  });

  it('thùng đề xuất cần thêm kiện → giữ phương án bộ giải, giải thích vì sao', () => {
    const units = [1, 2, 3, 4, 5].map(tee);
    const normal = solveWithMailers(units, BOXES, {}, NO_MAILERS);
    expect(normal.parcels.map((p) => p.box.code)).toEqual(['CTN-BIG']);
    const out = applyBoxPreference(units, BOXES, {}, NO_MAILERS, normal, rule('CTN-SMALL'));
    expect(out.applied).toBe(false);
    expect(out.result).toBe(normal);
    expect(out.note).toContain('chưa áp dụng: cần 2 kiện thay vì 1');
  });

  it('thùng hết hàng, bị loại hoặc không còn trong danh mục → không áp dụng', () => {
    const units = [tee(1)];
    const normal = solveWithMailers(units, BOXES, {}, NO_MAILERS);
    const empty = applyBoxPreference(units, BOXES, { availability: new Map([['CTN-BIG', 0], ['CTN-SMALL', 5]]) }, NO_MAILERS, normal, rule('CTN-BIG'));
    expect(empty).toMatchObject({ applied: false, result: normal });
    expect(empty.note).toContain('kho đã hết');
    expect(applyBoxPreference(units, BOXES, { excludeBoxCodes: ['CTN-BIG'] }, NO_MAILERS, normal, rule('CTN-BIG')).applied).toBe(false);
    expect(applyBoxPreference(units, BOXES, {}, NO_MAILERS, normal, rule('CTN-GONE')).note).toContain('không còn dùng');
  });

  it('thùng đề xuất quá nhỏ cho món → không áp dụng', () => {
    const tiny = box('CTN-TINY', 100, 100, 50, 1000);
    const units = [tee(1)];
    const normal = solveWithMailers(units, [...BOXES, tiny], {}, NO_MAILERS);
    const out = applyBoxPreference(units, [...BOXES, tiny], {}, NO_MAILERS, normal, rule('CTN-TINY'));
    expect(out.applied).toBe(false);
    expect(out.note).toContain('không chứa đủ');
  });
});
