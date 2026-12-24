import { packagingUsage, type UsageMovement, type UsageStock } from './packaging-usage.util';

type Parcel = Parameters<typeof packagingUsage>[0][number];
const parcel = (no: number, over: Partial<Parcel> = {}): Parcel => ({
  parcel_no: no,
  status: 'pending',
  box_consumed: false,
  box: { code: 'MAILER-20X30', name: 'Túi 20x30', kind: 'mailer' },
  materials: [],
  placements: [{ sku: 'A' }, { sku: 'A' }],
  ...over,
});
const stock = new Map<string, UsageStock>([
  ['MAILER-20X30', { name: 'Túi niêm phong 20x30', kind: 'mailer', usable: 178 }],
  ['ZIP-M', { name: 'Túi zip M', kind: 'bag', usable: 3 }],
]);
const move = (code: string, no: number, delta: number, balance: number | null): UsageMovement => ({
  material_code: code, parcel_no: no, delta, balance_after: balance,
});

describe('packagingUsage', () => {
  it('chưa niêm phong: tồn hiện tại → dự kiến còn, kiện sau trừ tiếp kiện trước', () => {
    const rows = packagingUsage([parcel(2), parcel(1)], new Map(), stock, []);
    expect(rows.map((r) => [r.parcelNo, r.before, r.after, r.consumed])).toEqual([[1, 178, 177, false], [2, 177, 176, false]]);
    expect(rows[0]).toMatchObject({ name: 'Túi niêm phong 20x30', kind: 'mailer', quantity: 1, missing: 0 });
  });

  it('túi zip đếm theo món, thiếu thì báo số thiếu', () => {
    const rows = packagingUsage([parcel(1), parcel(2)], new Map([['A', 'ZIP-M']]), stock, []).filter((r) => r.kind === 'bag');
    expect(rows.map((r) => [r.quantity, r.before, r.after, r.missing])).toEqual([[2, 3, 1, 0], [2, 1, 0, 1]]);
  });

  it('đã niêm phong: lấy số thật trong sổ, gồm cả lần trừ tách tái sử dụng + mới', () => {
    const p = parcel(1, { box_consumed: true, status: 'sealed', materials: [{ code: 'GOI', name: 'Gối hơi', quantity: 3 }] });
    const rows = packagingUsage([p], new Map(), stock, [move('MAILER-20X30', 1, -1, 199), move('GOI', 1, -1, 9), move('GOI', 1, -2, 7)]);
    expect(rows.map((r) => [r.code, r.before, r.after, r.consumed])).toEqual([['MAILER-20X30', 200, 199, true], ['GOI', 10, 7, true]]);
  });

  it('niêm phong lại sau khi hỏng: chỉ lấy lần trừ gần nhất', () => {
    const rows = packagingUsage([parcel(1, { box_consumed: true, status: 'sealed' })], new Map(), stock,
      [move('MAILER-20X30', 1, -1, 50), move('MAILER-20X30', 1, -1, 41)]);
    expect(rows[0]).toMatchObject({ before: 42, after: 41 });
  });

  it('đã niêm phong nhưng kho thiếu: số thiếu lấy từ kiện', () => {
    const p = parcel(1, { box_consumed: true, status: 'sealed', materials_shortfall: [{ code: 'ZIP-M', missing: 1 }] });
    const rows = packagingUsage([p], new Map([['A', 'ZIP-M']]), stock, [move('ZIP-M', 1, -1, 0)]);
    expect(rows.find((r) => r.code === 'ZIP-M')).toMatchObject({ quantity: 2, before: 1, after: 0, missing: 1 });
  });

  it('sổ cũ không ghi tồn → null; kiện đã hủy → bỏ qua; vật tư không có mã → bỏ qua', () => {
    const old = parcel(1, { box_consumed: true, status: 'sealed', materials: [{ code: null, name: 'Tem', quantity: 1 }] });
    const rows = packagingUsage([old, parcel(2, { status: 'voided' })], new Map(), stock, [move('MAILER-20X30', 1, -1, null)]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ before: null, after: null });
  });
});
