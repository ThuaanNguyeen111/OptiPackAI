import { expandToUnits } from '../../packaging/engine/units';
import { customBox, item, sampleBoxes, shoebox, tee } from '../../packaging/engine/scenarios/order-scenarios';
import type { BoxSpec, MailerSpec } from '../../packaging/engine/types';
import { estimateFeeVnd, isFillNote, packIntoMailers, solveWithMailers, withFreshFillNotes } from './solve-with-mailers';
import { solveOrder } from './solve-order';
import type { PackableItem } from '../../../common/interfaces/packaging.interface';
import type { SolveResult } from './types';

jest.setTimeout(60_000);

const MAILERS: MailerSpec[] = [
  { code: 'MAILER-20X30', name: '20×30', width_mm: 200, length_mm: 300, tare_g: 6, max_load_g: 3000, price_vnd: 600 },
  { code: 'MAILER-25X35', name: '25×35', width_mm: 250, length_mm: 350, tare_g: 8, max_load_g: 3000, price_vnd: 800 },
  { code: 'MAILER-32X45', name: '32×45', width_mm: 320, length_mm: 450, tare_g: 13, max_load_g: 3000, price_vnd: 1200 },
  { code: 'MAILER-38X52', name: '38×52', width_mm: 380, length_mm: 520, tare_g: 18, max_load_g: 3000, price_vnd: 1600 },
];

const priced = (b: BoxSpec, price: number): BoxSpec => ({ ...b, price_vnd: price });

/** AOFP-224 — PACKAGING_STANDARD §4 + §6. */
describe('solveWithMailers — túi niêm phong trong bộ giải', () => {
  it('1 áo thun: túi niêm phong bậc 0,5 kg thắng thùng (áo mẫu 30×22 chỉ vừa thùng M, bậc 4 kg)', () => {
    const units = expandToUnits([tee(1)]);
    const r = solveWithMailers(units, sampleBoxes(), {}, { mailers: MAILERS });
    expect(r.unplaced).toEqual([]);
    expect(r.parcels).toHaveLength(1);
    const [p] = r.parcels;
    expect(p?.box.kind).toBe('mailer');
    expect(p?.billable_weight_g).toBe(500);
    // Áo 30×22×3 nguyên dạng cần túi 32×45; gập đôi (22×15×6) vừa 25×35 rẻ hơn, cùng bậc cước.
    expect(p?.box.code).toBe('MAILER-25X35');
    expect(p?.placements[0]?.folded).toBe(true);
    expect(p?.materials).toEqual([]);
    const boxOnly = solveOrder(units, sampleBoxes(), {});
    expect(boxOnly.parcels[0]?.box.code).toBe('BOX-M');
    // (21/12/2026) Cắt hạ sát áo vẫn dưới 80% → giữ thùng M nguyên (bậc 4 kg); túi vẫn rẻ hơn.
    expect(boxOnly.parcels[0]?.box.cut_from).toBeUndefined();
    expect(boxOnly.parcels[0]?.billable_weight_g).toBe(4000);
  });

  it('ưu tiên túi vừa hàng mềm khi số kiện bằng nhau, dù giá túi cao hơn', () => {
    const units = expandToUnits([tee(1)]);
    const boxes = [priced(customBox('TIGHT', [340, 260, 75]), 0)];
    const mailers = MAILERS.map((mailer) => ({ ...mailer, price_vnd: 10000 }));
    const result = solveWithMailers(units, boxes, {}, { mailers });
    expect(result.parcels.map((parcel) => parcel.box.kind)).toEqual(['mailer']);
    const cheapest = solveWithMailers(units, boxes, { prefer: 'lowest_total_vnd' }, { mailers });
    expect(cheapest.parcels.map((parcel) => parcel.box.code)).toEqual(['TIGHT']);
  });

  it('AOFP-540 fullest: tách thêm kiện chỉ khi vừa đầy hơn vừa rẻ hơn', () => {
    const units = expandToUnits([item('CUBE', [20, 20, 20], 1, { qty: 2, category: 'other', stackKg: 10 })]);
    // WIDE chứa cả 2 nhưng thừa nửa thùng; SNUG chỉ vừa 1 khối.
    const boxes = [priced(customBox('WIDE', [410, 410, 210]), 0), priced(customBox('SNUG', [210, 210, 210]), 0)];
    const steep = { firstStepVnd: 1000, perExtraStepVnd: 5000 };
    const split = solveWithMailers(units, boxes, { prefer: 'fullest' }, { mailers: [], fee: steep });
    expect(split.parcels.map((p) => p.box.code)).toEqual(['SNUG', 'SNUG']);
    expect(split.explanation.some((l) => l.startsWith('Chế độ đầy thùng nhất: tách 2 kiện'))).toBe(true);
    const fewest = solveWithMailers(units, boxes, {}, { mailers: [], fee: steep });
    expect(fewest.parcels.map((p) => p.box.code)).toEqual(['WIDE']);
    expect(split.objective.est_total_vnd).toBeLessThan(fewest.objective.est_total_vnd);
    // Biểu cước mặc định: 2 kiện SNUG đầy hơn nhưng đắt hơn → giữ 1 thùng.
    const kept = solveWithMailers(units, boxes, { prefer: 'fullest' }, { mailers: [] });
    expect(kept.parcels.map((p) => p.box.code)).toEqual(['WIDE']);
  });

  it('không có túi trong danh mục → đúng kết quả bộ giải thùng cũ', () => {
    const units = expandToUnits([tee(2)]);
    const r = solveWithMailers(units, sampleBoxes(), {}, { mailers: [] });
    const old = solveOrder(units, sampleBoxes(), {});
    // Chỉ khác câu cảnh báo lấp đầy thấp nối thêm cuối explanation.
    expect({ ...r, stats: null, explanation: null }).toEqual({ ...old, stats: null, explanation: null });
    expect(r.explanation.slice(0, old.explanation.length)).toEqual(old.explanation);
  });

  it('hàng dễ vỡ không bao giờ vào túi niêm phong', () => {
    const units = expandToUnits([item('GLASSES', [16, 7, 5], 0.1, { category: 'accessory', fragile: true })]);
    expect(units[0]?.mailer_ok).toBe(false);
    const r = solveWithMailers(units, sampleBoxes(), {}, { mailers: MAILERS });
    expect(r.parcels.every((p) => p.box.kind !== 'mailer')).toBe(true);
  });

  it('hết tồn túi → không dùng túi đó', () => {
    const units = expandToUnits([tee(1)]);
    const availability = new Map([
      ['MAILER-25X35', 0],
      ['MAILER-32X45', 5],
      ...sampleBoxes().map((b) => [b.code, 10] as [string, number]),
    ]);
    const r = solveWithMailers(units, sampleBoxes(), { availability }, { mailers: MAILERS });
    expect(r.parcels[0]?.box.code).toBe('MAILER-32X45');
  });

  it('nhiều hàng mềm quá dày cho 1 túi → chia nhiều túi; ít kiện vẫn ưu tiên thùng', () => {
    const units = expandToUnits([tee(6)]);
    const parcels = packIntoMailers(units, MAILERS);
    expect(parcels).not.toBeNull();
    expect(parcels?.length).toBeGreaterThanOrEqual(2);
    const r = solveWithMailers(units, sampleBoxes(), {}, { mailers: MAILERS });
    // fewest_parcels: 1 thùng thắng ≥ 2 túi.
    expect(r.parcels).toHaveLength(1);
    expect(r.parcels[0]?.box.kind).not.toBe('mailer');
  });

  it('đơn trộn áo + giày: mặc định giữ 1 thùng chung, giải thích vì sao không tách', () => {
    const units = expandToUnits([tee(1), shoebox(1)]);
    const r = solveWithMailers(units, sampleBoxes(), {}, { mailers: MAILERS });
    expect(r.parcels).toHaveLength(1);
    expect(r.parcels[0]?.box.kind).not.toBe('mailer');
    expect(r.explanation.some((e) => e.includes('§6'))).toBe(true);
  });

  it('đơn trộn: tách túi + thùng khi rẻ hơn đủ ngưỡng', () => {
    // Thùng vừa khít hộp giày không còn chỗ cho áo → gộp phải dùng thùng lớn (bậc cước cao).
    const tight = priced(customBox('TIGHT', [340, 220, 130]), 0);
    // Sàn rộng để kể cả khi cắt hạ, gộp chung vẫn ở bậc cước cao.
    const big = priced(customBox('BIG', [600, 500, 300]), 0);
    const units = expandToUnits([tee(1), shoebox(1)]);
    const together = solveOrder(units, [tight, big], {});
    expect(together.parcels.map((p) => p.box.code)).toEqual(['BIG']);

    const r = solveWithMailers(units, [tight, big], {}, { mailers: MAILERS, splitMinSavingVnd: 1000 });
    expect(r.parcels.map((p) => p.box.kind ?? 'box').sort()).toEqual(['box', 'mailer']);
    expect(r.parcels.find((p) => p.box.kind !== 'mailer')?.box.code).toBe('TIGHT');
    expect(r.proof).toBe('heuristic');
    expect(r.explanation).toContain('Tách/gộp theo quy chuẩn §6 — không thuộc phần chứng minh tối ưu.');

    const strict = solveWithMailers(units, [tight, big], {}, { mailers: MAILERS, splitMinSavingVnd: 1_000_000 });
    expect(strict.parcels.map((p) => p.box.code)).toEqual(['BIG']);
  });

  it('cước ước tính theo bậc', () => {
    const fee = { firstStepVnd: 22000, perExtraStepVnd: 2500 };
    expect(estimateFeeVnd(500, 500, fee)).toBe(22000);
    expect(estimateFeeVnd(1000, 500, fee)).toBe(24500);
    expect(estimateFeeVnd(0, 500, fee)).toBe(22000);
  });
});

/**
 * (13/11/2026, user chốt) Luật chọn bao bì theo tổ hợp hàng — bảng 4 thùng thật
 * của kho (S/M/LT/L) + 4 cỡ túi niêm phong mẫu, giới hạn dày túi 8 cm mặc định,
 * ưu tiên ít kiện. Số đo hàng lấy từ hồ sơ SKU DEMO trong DB.
 */
describe('solveWithMailers — luật chọn bao bì theo tổ hợp hàng', () => {
  const WAREHOUSE_BOXES = [
    priced(customBox('BOX-S', [200, 150, 100], 5000), 2500),
    priced(customBox('BOX-M', [350, 250, 200], 10000), 4500),
    priced(customBox('BOX-LT', [500, 400, 200], 15000), 6000),
    priced(customBox('BOX-L', [500, 400, 350], 15000), 8000),
  ];
  const ao = (qty: number): PackableItem =>
    item('AO', [36, 24, 4], 0.22, { qty, category: 't_shirt', fold: true });
  const polo = (qty: number): PackableItem => item('POLO', [20, 20, 5], 0.1, { qty, category: 't_shirt', fold: true });
  const quan = (qty: number): PackableItem => item('QUAN', [38, 30, 6], 0.65, { qty, category: 'trousers', fold: true, stackKg: 5 });
  const giay = (qty: number): PackableItem => item('GIAY', [33, 21, 12], 0.9, { qty, category: 'shoes', stackKg: 5 });
  const kinh = (qty: number): PackableItem => item('KINH', [16, 7, 5], 0.15, { qty, category: 'accessory', fragile: true });
  const solve = (items: PackableItem[], mailers: MailerSpec[] = []): SolveResult =>
    solveWithMailers(expandToUnits(items, { fragileCushionMm: 5 }), WAREHOUSE_BOXES, {}, { mailers });
  const codes = (r: SolveResult): string[] => r.parcels.map((p) => p.box.code);

  it('quần áo để trống sức chịu đè vẫn được chồng lên nhau, không phải gập', () => {
    const r = solve([polo(2)]);
    expect(codes(r)).toEqual(['BOX-M']);
    const [p] = r.parcels;
    expect(p?.placements.some((q) => q.z > 0)).toBe(true);
    expect(p?.placements.every((q) => q.folded !== true)).toBe(true);
  });
  it('1–2 áo đi túi niêm phong khi kho có túi; không có túi thì vào thùng M', () => {
    expect(codes(solve([ao(1)], MAILERS))).toEqual(['MAILER-32X45']);
    expect(codes(solve([ao(2)], MAILERS))).toEqual(['MAILER-38X52']);
    expect(codes(solve([ao(1)]))).toEqual(['BOX-M']);
  });

  it('3 áo chồng dày 12 cm vượt giới hạn túi 8 cm → 1 thùng (không tách 2 túi)', () => {
    // Không xét giá bao bì: BOX-L xếp phẳng + cắt hạ cho cân quy đổi thấp hơn BOX-M.
    const r = solve([ao(3)], MAILERS);
    expect(r.parcels).toHaveLength(1);
    expect(r.parcels[0]?.box.kind).not.toBe('mailer');
  });

  it('2 áo + 2 quần → 1 thùng LT (ưu tiên ít kiện thắng 2 túi)', () => {
    expect(codes(solve([ao(2), quan(2)], MAILERS))).toEqual(['BOX-LT']);
  });

  it('giày bắt buộc thùng kể cả khi có túi; áo đi kèm giày vào chung thùng M', () => {
    expect(codes(solve([giay(1)], MAILERS))).toEqual(['BOX-M']);
    expect(codes(solve([ao(1), giay(1)], MAILERS))).toEqual(['BOX-M']);
    expect(codes(solve([giay(2)], MAILERS))).toEqual(['BOX-LT']);
  });

  it('thùng S dành cho phụ kiện nhỏ dễ vỡ và 1 áo nhỏ khi kho không có túi', () => {
    expect(codes(solve([kinh(2)], MAILERS))).toEqual(['BOX-S']);
    expect(codes(solve([polo(1)]))).toEqual(['BOX-S']);
    expect(codes(solve([polo(1)], MAILERS))[0]).toMatch(/^MAILER-/);
  });
  it('kiện lấp đầy < 80% ghi lý do: hàng mềm thiếu túi niêm phong', () => {
    const notes = solve([polo(2)]).explanation.filter((e) => e.includes('< 80%'));
    // (21/12/2026) Cắt hạ cũng không lên 80% → không cắt, thùng M nguyên đầy 23%.
    expect(notes).toEqual([expect.stringContaining('Kiện 1 (BOX-M) lấp đầy 23% < 80%')]);
    expect(notes[0]).toContain('kho chưa có túi niêm phong');
    // AC5 — lỗi do thiếu túi, không phải thiếu cỡ thùng → không gợi ý cỡ thùng.
    expect(solve([polo(2)]).parcels[0]?.fill_hint).toBeUndefined();
  });
  it('audit F1 — 2 áo: chọn 1 thùng cắt hạ 2,5 kg cước, không gập (thắng thùng M 4 kg cước)', () => {
    const r = solve([ao(2)]);
    expect(r.parcels).toHaveLength(1);
    expect(r.parcels[0]?.billable_weight_g).toBe(2500);
    expect(r.parcels[0]?.placements.every((q) => q.folded !== true)).toBe(true);
  });
  it('AOFP-310 AC3 — không cỡ nào nhỏ hơn xếp vừa → không gợi ý, báo đã là thùng sát nhất', () => {
    // Khối 10,1 cm trong lòng 11 cm: đầy 77%, nhưng làm tròn lên cm thì cỡ sát nhất vẫn là 11×11×11.
    const khoi = item('KHOI', [10.1, 10.1, 10.1], 0.5, { category: 'shoes' });
    const r = solveWithMailers(expandToUnits([khoi]), [customBox('BOX-11', [110, 110, 110])], {}, { mailers: MAILERS });
    expect(codes(r)).toEqual(['BOX-11']);
    expect(r.parcels[0]?.fill_hint).toBeUndefined();
    expect(r.explanation.filter(isFillNote)).toEqual([
      'Kiện 1 (BOX-11) lấp đầy 77% < 80%: không xếp được vào thùng nào nhỏ hơn — đây đã là thùng sát nhất có thể cho kiện này.',
    ]);
  });
  it('AOFP-310 — CP-SAT thay kiện: withFreshFillNotes bỏ câu cũ, tính lại theo kiện hiện tại', () => {
    const r = solve([kinh(1)], MAILERS);
    const stale: SolveResult = {
      ...r,
      parcels: r.parcels.map((p) => ({ ...p, fill_hint: undefined })),
      explanation: [...r.explanation, 'Kiện 2 (BOX-L) lấp đầy 12% < 80%: câu của kiện không còn tồn tại.'],
    };
    const fresh = withFreshFillNotes(stale, true, {});
    expect(fresh.explanation.filter(isFillNote)).toEqual(r.explanation.filter(isFillNote));
    expect(fresh.parcels[0]?.fill_hint).toEqual(r.parcels[0]?.fill_hint);
    expect(fresh.parcels[0]?.fill_hint).toBeDefined();
  });
  it('kiện lấp đầy < 80% vì thùng trong kho rộng hơn hàng → gợi ý cỡ thùng sát hàng', () => {
    // Kính 16×7×5 + đệm dễ vỡ 5 mm mỗi mặt = 17×8×6 cm, thùng S 20×15×10 chỉ đầy 27%.
    const notes = solve([kinh(1)], MAILERS).explanation.filter((e) => e.includes('< 80%'));
    expect(notes).toEqual([
      'Kiện 1 (BOX-S) lấp đầy 27% < 80%: danh mục không có thùng nhỏ hơn chứa vừa kiện. Thùng nhỏ nhất xếp vừa có lòng 17×8×6 cm (đầy 100%) — nên nhập thêm thùng cỡ này.',
    ]);
  });
  it('áo thun + kính: áo gập tư lọt thùng S, kính nằm trên (AOFP-345)', () => {
    // (17/11/2026) Ca thật: áo 36×24×0,5 gập 1 lần còn 18×24 — không vừa đáy S 20×15 nên phải lên M.
    // AOFP-345: gập tư còn 18×12×2 cm → thùng S, kính 17×8×6 nằm trên áo.
    const aoMong = item('AO-MONG', [36, 24, 0.5], 0.22, { category: 't_shirt', fold: true });
    const r = solve([aoMong, kinh(1)], MAILERS);
    expect(codes(r)).toEqual(['BOX-S']);
    const [ao, kinhP] = r.parcels[0]?.placements ?? [];
    expect(ao).toMatchObject({ sku: 'AO-MONG', folded: true, fold_count: 2, z: 0, dz: 20 });
    expect(kinhP).toMatchObject({ sku: 'KINH', z: 20 });
    expect(r.parcels[0]?.fill_hint?.suggest_inner_mm).toEqual({ length_mm: 180, width_mm: 120, height_mm: 80 });
  });

  it('kiện đã lấp đầy ≥ 80% không có cảnh báo', () => {
    expect(solve([ao(2)], MAILERS).explanation.some((e) => e.includes('< 80%'))).toBe(false);
  });
  it('gói đã cho vào túi zip và gập túi KHÔNG bị gập chồng thêm lần nữa', () => {
    // Số đo hồ sơ là gói SAU khi gập túi zip (20×20×5) — đã là dạng gọn nhất, engine không gập thêm.
    const bagged: PackableItem = { ...polo(1), zip_bag_code: 'ZIP-M', zip_bag_folded: true };
    const r = solve([bagged]);
    expect(codes(r)).toEqual(['BOX-M']);
    expect(r.parcels[0]?.placements[0]?.folded).not.toBe(true);
    // Có túi niêm phong: chọn túi đủ lớn cho gói 20×20×5 thay vì gập tiếp để nhét túi nhỏ.
    const m = solve([bagged], MAILERS);
    expect(codes(m)).toEqual(['MAILER-32X45']);
    expect(m.parcels[0]?.placements[0]?.folded).not.toBe(true);
  });
});


/** 17/12/2026 — phương án A: túi và thùng so theo cùng luật bậc; 1 túi được chứng minh như kiện thùng. */
describe('solveWithMailers — túi hay thùng theo luật bậc + chứng minh', () => {
  // Cỡ lòng + giá như danh mục thật (seed-packaging-boxes.ts): thùng rẻ nhất 2.000đ > túi đắt nhất 1.600đ.
  const CTN = [
    priced(customBox('CTN-015', [200, 100, 110], 5000), 2000),
    priced(customBox('CTN-013', [190, 170, 70], 5000), 2100),
    priced(customBox('CTN-012', [180, 180, 110], 5000), 2300),
    priced(customBox('CTN-001', [240, 230, 100], 5000), 2800),
    priced(customBox('CTN-003', [310, 230, 120], 5000), 3200),
  ];
  const polo = (qty = 1): PackableItem => item('POLO', [20, 20, 5], 0.1, { qty, category: 't_shirt', fold: true });
  const ao = (qty: number): PackableItem => item('AO', [36, 24, 4], 0.22, { qty, category: 't_shirt', fold: true });

  it('1 áo, giá thật: túi thắng thùng tốt nhất và được chứng minh tối ưu toàn cục', () => {
    const r = solveWithMailers(expandToUnits([polo()]), CTN, {}, { mailers: MAILERS });
    expect(r.parcels.map((p) => p.box.kind)).toEqual(['mailer']);
    expect(r.proof).toBe('optimal_global');
    expect(r.open_candidates).toEqual([]);
    expect(r.explanation[0]).toMatch(/^Túi niêm phong MAILER-\S+ tốt hơn phương án thùng tốt nhất CTN-\d+: /);
    // Vết bộ giải là của phép chứng minh túi: thùng nào cũng đắt hơn ở cùng bậc cước → không tổ hợp nào phải đo, CP-SAT không cần.
    expect(r.search).toMatchObject({ rejected_by_measure: 0, open_after_measure: 0 });
  });

  it('túi đắt hơn thùng mà cùng bậc cước: chế độ thường vẫn ưu tiên túi nhỏ (bỏ giá bao bì); cheapest legacy vẫn chọn thùng rẻ', () => {
    // Áo mỏng 2 cm: thùng sát hàng và túi cùng bậc cước 0,5 kg.
    const thin = item('THIN', [20, 20, 2], 0.1, { qty: 1, category: 't_shirt', fold: true });
    const snug = priced(customBox('SNUG', [205, 205, 25]), 100);
    const dear = MAILERS.map((m) => ({ ...m, price_vnd: 10_000 }));
    const active = solveWithMailers(expandToUnits([thin]), [snug], {}, { mailers: dear });
    expect(active.parcels.map((p) => p.box.code)).toEqual(['MAILER-20X30']);
    const legacy = solveWithMailers(expandToUnits([thin]), [snug], { prefer: 'cheapest' }, { mailers: dear });
    expect(legacy.parcels.map((p) => p.box.code)).toEqual(['SNUG']);
    expect(legacy.explanation).toContainEqual(expect.stringMatching(/^Thùng SNUG tốt hơn túi niêm phong MAILER-\S+: giá thùng \+ vật tư /));
  });

  it('phải chia nhiều túi → nhãn heuristic, ghi lý do chưa duyệt hết cách chia', () => {
    // Thùng chỉ vừa 1 áo nằm phẳng → 3 thùng; 2 túi (chồng ≤ 8 cm) ít kiện hơn.
    const flat = priced(customBox('FLAT', [370, 250, 45]), 2000);
    const r = solveWithMailers(expandToUnits([ao(3)]), [flat], {}, { mailers: MAILERS });
    expect(r.parcels.every((p) => p.box.kind === 'mailer')).toBe(true);
    expect(r.parcels.length).toBeGreaterThan(1);
    expect(r.proof).toBe('heuristic');
    expect(r.explanation.some((l) => l.includes('first-fit'))).toBe(true);
  });

  it('AOFP-597 chế độ đầy thùng nhất: 1 túi được chứng minh — mọi thùng chỉ đầy hơn khi cắt thấp hơn món', () => {
    const r = solveWithMailers(expandToUnits([ao(1)]), CTN, { prefer: 'fullest' }, { mailers: MAILERS });
    expect(r.parcels.map((p) => p.box.kind)).toEqual(['mailer']);
    expect(r.proof).toBe('optimal_global');
    expect(r.open_candidates).toEqual([]);
    expect(r.explanation).not.toContain('Chế độ đang chọn không chạy phần chứng minh tối ưu.');
    expect(r.explanation.at(-1)).toMatch(/tối ưu về số kiện và độ lấp đầy\.$/);
  });

  it('AOFP-597 chế độ đầy thùng nhất: áo polo gập vào CTN-015 đầy hơn túi → thùng thắng, vẫn có chứng minh', () => {
    const r = solveWithMailers(expandToUnits([polo()]), CTN, { prefer: 'fullest' }, { mailers: MAILERS });
    expect(r.parcels.map((p) => p.box.code)).toEqual(['CTN-015']);
    expect(r.proof).toBe('optimal_global');
  });

  it('AOFP-597 chế độ rẻ nhất: 1 túi cước 1 bậc được chứng minh (mọi cách ≥ 2 kiện tốn ≥ 2 bậc)', () => {
    const r = solveWithMailers(expandToUnits([polo()]), CTN, { prefer: 'cheapest' }, { mailers: MAILERS });
    expect(r.parcels.map((p) => p.box.kind)).toEqual(['mailer']);
    expect(r.proof).toBe('optimal_global');
    expect(r.explanation.at(-1)).toMatch(/tối ưu về cân tính cước, giá thùng và số kiện\.$/);
  });

  it('AOFP-597 chế độ rẻ nhất: cước từ 2 bậc → chia hàng mềm có thể rẻ hơn, chưa duyệt hết → chưa chứng minh', () => {
    const r = solveWithMailers(expandToUnits([ao(3)]), CTN, { prefer: 'cheapest' }, { mailers: MAILERS });
    expect(r.objective.billable_g).toBeGreaterThanOrEqual(1000);
    expect(r.proof).toBe('heuristic');
    expect(r.open_candidates).toEqual([]);
    expect(r.explanation.at(-1)).toContain('chưa duyệt hết cách chia');
  });

  it('chế độ tổng tiền thấp nhất: chưa có phần chứng minh', () => {
    const r = solveWithMailers(expandToUnits([polo()]), CTN, { prefer: 'lowest_total_vnd' }, { mailers: MAILERS });
    expect(r.proof).toBe('heuristic');
    expect(r.explanation).toContain('Chế độ đang chọn không chạy phần chứng minh tối ưu.');
  });
});
