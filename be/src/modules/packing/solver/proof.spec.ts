import { expandToUnits } from '../../packaging/engine/units';
import { customBox } from '../../packaging/engine/scenarios/order-scenarios';
import { uncutBox } from './objective';
import { cheapReject, cheapestCanBeat, comboBound, fullestBound, proveCheapest, proveFullest } from './proof';
import { solveOrder, variantsOf } from './solve-order';

// 2 khối 10 cm, 200 g. Thùng lòng 40×30×30 cm, ngoài 41×31×31 cm: nguyên cao = 8000 g cước.
const units = expandToUnits([
  {
    sku: 'CUBE',
    quantity: 2,
    length_cm: 10,
    width_cm: 10,
    height_cm: 10,
    weight_kg: 0.2,
    is_fragile: false,
    orientation_rule: 'any',
    max_stack_load_kg: 5,
    product_category: null,
  },
]);
const bound = comboBound(units, units.map(variantsOf));
const box = { ...customBox('A', [400, 300, 300]), price_vnd: 0 };

describe('comboBound.beatHeights — tổ hợp nhiều thùng', () => {
  it('mỗi thùng chỉ được cao tới mức tổng cước còn có thể dưới mục tiêu', () => {
    // Mục tiêu 2 kiện / 8000 g, cùng giá → cần ≤ 7999 g. Thùng kia thấp nhất 3000 g (cắt còn 10 cm)
    // → thùng này ≤ 4999 g: lòng 16 cm (ngoài 17 cm = 4322 g → 4500 g); 17 cm đã thành 5000 g.
    expect(bound.beatHeights([box, box], { parcels: 2, billable_g: 8000, box_price_vnd: 0 })).toEqual([160, 160]);
  });

  it('chia ngân sách cước thành trần từng thùng: hạ lòng theo quy đổi, hạ tải theo cân thật', () => {
    // ≤ 7999 g → 7500 g; mỗi thùng thấp nhất 3000 g → (4500, 3000) hoặc (4000, 3500), bỏ hoán vị.
    // Trần 4500 → lòng 16 cm, 4000 → 14 cm, 3500 → 12 cm, 3000 → 10 cm; tải = trần − 100 g bì.
    const splits = bound.billSplits([box, box], { parcels: 2, billable_g: 8000, box_price_vnd: 0 });
    expect(splits?.map((c) => c.map((b) => [b.inner.height_mm, b.max_load_g]))).toEqual([
      [[160, 4400], [100, 2900]],
      [[140, 3900], [120, 3400]],
    ]);
    // Về lại thùng danh mục: lòng và tải gốc.
    const back = uncutBox(splits?.[0]?.[0] ?? box);
    expect([back.inner.height_mm, back.max_load_g, back.catalog_max_load_g]).toEqual([300, 20000, undefined]);
  });

  it('không chiều cao nào đủ thì trả null', () => {
    // 2 thùng thấp nhất đã 6000 g ≥ mục tiêu 3500 g.
    expect(bound.beatHeights([box, box], { parcels: 2, billable_g: 3500, box_price_vnd: 0 })).toEqual([null, null]);
  });
});

describe('cheapReject — chia món vào nhiều thùng', () => {
  const block = (quantity: number): ReturnType<typeof expandToUnits> =>
    expandToUnits([
      {
        sku: 'BLOCK',
        quantity,
        length_cm: 15,
        width_cm: 15,
        height_cm: 8,
        weight_kg: 0.3,
        is_fragile: false,
        orientation_rule: 'upright_only',
        max_stack_load_kg: 5,
        product_category: null,
      },
    ]);
  const small = customBox('S', [200, 200, 100]);

  it('thể tích đủ nhưng không 2 món nào chung thùng được → loại', () => {
    // 3 khối 15×15×8 vào 2 thùng 20×20×10: chồng 16 cm > 10, cạnh nhau 30 cm > 20.
    const units3 = block(3);
    expect(cheapReject(units3, units3.map(variantsOf), [small, small])).toMatch(/không có cách chia món/);
  });

  it('mỗi món một thùng được → chưa loại', () => {
    const units2 = block(2);
    expect(cheapReject(units2, units2.map(variantsOf), [small, small])).toBeNull();
  });
});

describe('proveFullest — AOFP-597 chứng minh chế độ Đầy thùng nhất', () => {
  // 2 khối 10 cm vừa khít thùng nhỏ 20×10×10 (đầy 100%); thùng A 40×30×30 chỉ đầy ~6%.
  const small = { ...customBox('S', [200, 100, 100]), price_vnd: 0 };
  const variants = units.map(variantsOf);

  it('đang ở thùng to: thùng nhỏ có thể đầy hơn và qua kiểm tra nhanh → để CP-SAT kiểm', () => {
    const chosen = solveOrder(units, [box], { prefer: 'fullest' }).parcels;
    const r = proveFullest(units, variants, [box, small], undefined, chosen, 1);
    expect(r.label).toBe('heuristic');
    expect(r.openCandidates.map((c) => c.map((b) => b.code))).toContainEqual(['S']);
  });

  it('đang ở thùng khít (nguyên, 100%): thùng to dưới 80%, cắt thì thua ở bậc cắt hạ → loại ngay, tối ưu toàn cục', () => {
    const chosen = solveOrder(units, [small], { prefer: 'fullest' }).parcels;
    const r = proveFullest(units, variants, [box, small], undefined, chosen, 1);
    // (21/12/2026) Bậc số kiện dưới 80% → số thùng cắt đứng trước độ lấp đầy: không tổ hợp nào còn có thể hơn.
    expect(r).toMatchObject({ label: 'optimal_global', openCandidates: [], rejected: 0 });
  });

  it('solveOrder: Đầy thùng nhất và Rẻ nhất gắn nhãn chứng minh; Tổng tiền thấp nhất vẫn chưa', () => {
    expect(solveOrder(units, [box, small], { prefer: 'fullest' })).toMatchObject({ proof: 'optimal_global' });
    expect(solveOrder(units, [box, small], { prefer: 'cheapest' })).toMatchObject({ proof: 'optimal_global' });
    expect(solveOrder(units, [box, small], { prefer: 'lowest_total_vnd' }).proof).toBe('heuristic');
  });

  it('fullestBound: cùng số kiện, độ đầy tối đa thấp hơn hiện tại thì không thể tốt hơn', () => {
    const b = fullestBound(units, variants);
    // Thùng S lòng thấp nhất 1 cm → đầy tối đa 2.000.000 / (200×100×10) = 10 → chắc chắn "có thể".
    expect(b.canBeat([small], { parcels: 1, billable_g: 1000, box_price_vnd: 0, fill: 0.5 })).toBe(true);
    // Ít kiện hơn luôn có thể; nhiều kiện hơn không bao giờ.
    expect(b.canBeat([box], { parcels: 2, billable_g: 1, box_price_vnd: 0, fill: 1 })).toBe(true);
    expect(b.canBeat([box, box], { parcels: 1, billable_g: 99999, box_price_vnd: 0, fill: 0 })).toBe(false);
  });
});

describe('proveCheapest — AOFP-597 chứng minh chế độ Rẻ nhất', () => {
  const small = { ...customBox('S', [200, 100, 100]), price_vnd: 0 };
  const variants = units.map(variantsOf);

  it('đang ở thùng to (cước cao): thùng nhỏ cước thấp hơn còn mở → CP-SAT kiểm', () => {
    const chosen = solveOrder(units, [box], { prefer: 'cheapest' }).parcels;
    const r = proveCheapest(units, variants, [box, small], undefined, chosen, 1);
    expect(r.label).toBe('heuristic');
    expect(r.openCandidates.map((c) => c.map((b) => b.code))).toContainEqual(['S']);
    // Cước thùng to 8 kg → xét tới tối đa số món (2) kiện, kể cả tổ hợp NHIỀU kiện hơn.
    expect(r.explanation[0]).toContain('tới 2 kiện');
  });

  it('đang ở thùng nhỏ: không tổ hợp nào cước thấp hơn hoặc cùng cước mà rẻ hơn → tối ưu toàn cục', () => {
    const chosen = solveOrder(units, [small], { prefer: 'cheapest' }).parcels;
    expect(proveCheapest(units, variants, [box, small], undefined, chosen, 1)).toMatchObject({ label: 'optimal_global', openCandidates: [] });
  });

  it('cheapestCanBeat: ít kiện hơn thì hòa cước + giá vẫn thắng; nhiều kiện hơn thì phải rẻ hơn hẳn', () => {
    const t = { parcels: 2, billable_g: 99_999, box_price_vnd: 0 };
    expect(cheapestCanBeat(bound, [box], t)).toBe(true);
    expect(cheapestCanBeat(bound, [box], { ...t, billable_g: bound.billableLb([box]) })).toBe(true);
    expect(cheapestCanBeat(bound, [box, box, box], { ...t, billable_g: bound.billableLb([box, box, box]) })).toBe(false);
  });
});
