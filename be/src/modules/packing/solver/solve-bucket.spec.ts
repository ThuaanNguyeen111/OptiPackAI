import { expandToUnits } from '../../packaging/engine/units';
import { sampleBoxes, shoebox, tee } from '../../packaging/engine/scenarios/order-scenarios';
import type { MailerSpec } from '../../packaging/engine/types';
import { compareBoxes } from './box-comparison';
import { solveBucket, type BucketInput } from './solve-bucket';
import { solveWithMailers } from './solve-with-mailers';

jest.setTimeout(60_000);

const MAILERS: MailerSpec[] = [
  { code: 'MAILER-25X35', name: '25×35', width_mm: 250, length_mm: 350, tare_g: 8, max_load_g: 3000, price_vnd: 800 },
];

function input(): BucketInput {
  const boxes = sampleBoxes();
  return {
    units: expandToUnits([tee(2), shoebox(1)]),
    boxes,
    solveOptions: { availability: new Map(boxes.map((b) => [b.code, 5])), prefer: 'fewest_parcels' },
    mailerOptions: { mailers: MAILERS },
    preference: null,
    compare: { prefer: 'fewest_parcels', mailers: MAILERS },
  };
}

/** AOFP-681 — phần giải của kế hoạch đóng gói chạy trong worker thread. */
describe('solveBucket', () => {
  it('cho cùng phương án và bảng so sánh thùng như gọi trực tiếp', () => {
    const i = input();
    const out = solveBucket(i);
    const direct = solveWithMailers(i.units, i.boxes, i.solveOptions, i.mailerOptions);
    expect(out.result.parcels.map((p) => p.box.code)).toEqual(direct.parcels.map((p) => p.box.code));
    expect(out.comparisons).toHaveLength(out.result.parcels.length);
    const [first] = out.result.parcels;
    expect(first).toBeDefined();
    if (!first) return;
    const units = first.placements.map((q) => i.units.find((u) => u.item_key === q.item_key)).filter((u) => u !== undefined);
    expect(out.comparisons[0]?.rows.map((r) => r.box_code)).toEqual(compareBoxes(units, i.boxes, first, i.compare).rows.map((r) => r.box_code));
  });

  it('đầu vào và kết quả qua structuredClone nguyên vẹn (cách worker_threads chuyển dữ liệu)', () => {
    const i = input();
    expect(structuredClone(i)).toEqual(i);
    const out = solveBucket(i);
    expect(structuredClone(out)).toEqual(out);
  });
});

/** AOFP-763 — hàng có hộp hãng luôn là kiện riêng, không đóng chung với đồ khác. */
describe('solveBucket — hàng có hộp hãng', () => {
  function branded(): BucketInput {
    const base = input();
    return { ...base, units: expandToUnits([tee(2), { ...shoebox(1), has_brand_box: true }]) };
  }

  it('món hộp hãng ra một kiện riêng, phần còn lại giải như thường', () => {
    const out = solveBucket(branded());
    const own = out.result.parcels.filter((p) => p.units.some((u) => u.brand_box));
    expect(own).toHaveLength(1);
    expect(own[0]?.units.map((u) => u.sku)).toEqual(['SHOE']);
    expect(own[0]?.box.kind ?? 'box').toBe('box');
    const others = out.result.parcels.filter((p) => !p.units.some((u) => u.brand_box));
    expect(others.flatMap((p) => p.units.map((u) => u.sku)).sort()).toEqual(['TEE', 'TEE']);
    expect(out.result.status).toBe('ok');
    expect(out.result.unplaced).toEqual([]);
  });

  it('kết quả ghép: số kiện tối thiểu cộng lại, không gửi CP-SAT (kẻo gộp lại), có câu giải thích, bảng so sánh đủ từng kiện', () => {
    const out = solveBucket(branded());
    expect(out.result.lower_bound_parcels).toBeGreaterThanOrEqual(2);
    expect(out.result.open_candidates).toEqual([]);
    expect(out.result.explanation.at(-1)).toContain('1 món có hộp hãng được đóng riêng');
    expect(out.result.objective.parcels).toBe(out.result.parcels.length);
    expect(out.comparisons).toHaveLength(out.result.parcels.length);
    expect(structuredClone(out)).toEqual(out);
  });

  it('chỉ có món hộp hãng: hai món hai kiện, mỗi kiện một thùng trong tồn', () => {
    const base = input();
    const out = solveBucket({ ...base, units: expandToUnits([{ ...shoebox(2), has_brand_box: true }]) });
    expect(out.result.parcels).toHaveLength(2);
    expect(out.result.parcels.every((p) => p.units.length === 1)).toBe(true);
    expect(out.suggestion).toBeNull();
  });

  it('không có món hộp hãng: kết quả y như trước', () => {
    const i = input();
    expect(solveBucket(i).result.parcels.map((p) => p.box.code)).toEqual(solveWithMailers(i.units, i.boxes, i.solveOptions, i.mailerOptions).parcels.map((p) => p.box.code));
  });
});
