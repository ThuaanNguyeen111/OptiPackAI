import { Types } from 'mongoose';
import { checkAiExplanation, choiceFacts, numbersIn, withFixedPoints, type ChoiceFacts } from './choice-explanation';

const orderId = new Types.ObjectId();
const row = (code: string, extra: Record<string, unknown> = {}) => ({
  box_code: code,
  box_name: code,
  kind: 'box',
  is_chosen: false,
  eligible: true,
  parcels: 1,
  rank: null,
  score: 0,
  criteria: null,
  billable_weight_g: 1000,
  packaging_cost_vnd: 5000,
  fill_ratio: 0.5,
  folds: 0,
  estimated_weight_g: 900,
  available: 10,
  verdict: '',
  rank_reason: null,
  ...extra,
});

const baseOrder = {
  order_id: orderId,
  proof: 'optimal_global' as const,
  lower_bound_parcels: 1,
  strategy: 'exhaustive',
  search: { evaluations: 46, generations: 0, population_size: null, best_at: null, improvements: 0, by_parcels: [{ parcels: 1, count: 40 }], incomplete: 6, rejected_by_measure: 0, open_after_measure: 0, funnel: [] as { tier: string; best: number; kept: number }[] },
  cp_sat: 'skipped' as const,
  cp_sat_checks: [],
  cp_sat_checked: 0,
  explanation: [] as string[],
};

// Kế hoạch tối thiểu: 1 đơn vét cạn, túi MAILER-20X30 thắng 2 thùng ở bậc giá, chứng minh toàn cục.
const plan = {
  solver: { options: { prefer: 'fewest_parcels' as const } },
  orders: [
    baseOrder,
  ],
  parcels: [
    {
      parcel_no: 1,
      order_id: orderId,
      order_ids: [orderId],
      box: { code: 'MAILER-20X30', name: 'Túi niêm phong 20×30', kind: 'mailer' },
      box_comparison: {
        prefer: 'fewest_parcels',
        rows: [
          row('MAILER-20X30', { kind: 'mailer', is_chosen: true, packaging_cost_vnd: 600 }),
          row('CTN-015', { packaging_cost_vnd: 2000 }),
          row('CTN-001', { eligible: false, parcels: null }),
        ],
      },
    },
  ],
} as unknown as Parameters<typeof choiceFacts>[0];

function factsOf(p: typeof plan, parcelNo = 1): ChoiceFacts {
  const f = choiceFacts(p, parcelNo);
  if (!f) throw new Error('thiếu dữ kiện');
  return f;
}

describe('choiceFacts — AOFP-597 vì sao chọn thùng bằng lời', () => {
  it('dựng dữ kiện + bản viết sẵn đủ 3 phần, không lộ tên trường', () => {
    const f = factsOf(plan);
    expect(f.chosenCode).toBe('MAILER-20X30');
    expect(f.template.points.map((p) => p.title)).toEqual(['Bộ giải đã thử những gì', 'Vì sao là MAILER-20X30', 'Có phương án nào tốt hơn không', 'Chốt lại']);
    expect(f.lines.join('\n')).toContain(
      'Bước 1 — xét giá thùng + vật tư trong 2 loại còn lại: tốt nhất 600 đ; loại 1 loại kém hơn (vd CTN-015 2.000 đ); còn 1 loại cùng 600 đ là MAILER-20X30.',
    );
    expect(f.lines).toContain('Tiêu chí quyết định cuối cùng: giá thùng + vật tư.');
    expect(f.template.summary).toMatch(/^Túi MAILER-20X30 được chọn cho kiện 1 theo chế độ Ít kiện nhất: tốt nhất về giá thùng \+ vật tư 600 đ\./);
    expect(f.lines.join(' ')).toContain('1 loại không vừa hàng hoặc quá tải, còn 2 loại dùng được');
    expect(f.lines.join(' ')).not.toMatch(/\b0 loại/);
    expect(f.template.summary).toContain('tối ưu toàn cục');
    expect([...f.lines, f.template.summary].join(' ')).not.toMatch(/\b[a-z]+_[a-z_]+\b/);
  });

  it('kiện không có → null; chế độ không chứng minh → không có phần "tốt hơn không"', () => {
    expect(choiceFacts(plan, 9)).toBeNull();
    // Proven theo nhãn đơn: Đầy thùng nhất có nhãn chứng minh (1 túi, proveFullest) → vẫn có mục chứng minh + kết luận.
    const fullestProven = factsOf({ ...plan, solver: { options: { prefer: 'fullest' as const } } });
    expect(fullestProven.proven).toBe(true);
    expect(fullestProven.template.summary).toContain('tối ưu toàn cục');
    const fullest = { ...plan, solver: { options: { prefer: 'fullest' as const } }, orders: [{ ...baseOrder, proof: 'heuristic' }] } as unknown as typeof plan;
    const f = factsOf(fullest);
    expect(f.template.summary).not.toContain('Kết luận');
    const better = f.template.points.find((p) => p.title === 'Có phương án nào tốt hơn không')?.body ?? '';
    expect(better).toContain('Chứng minh: chưa chạy cho kế hoạch này (tính trước khi chế độ Đầy thùng nhất có phần chứng minh) — bấm Tính lại để chạy');
    expect(better).toContain('Về số kiện thì chắc chắn: 1 kiện bằng số kiện tối thiểu');
    expect(better).toContain('MAILER-20X30 là tốt nhất trong 46 cách xếp bộ giải đã thử; có thể còn cách xếp khác đầy hơn');
    const total = factsOf({ ...fullest, solver: { options: { prefer: 'lowest_total_vnd' as const } } });
    expect(total.lines.join(' ')).toContain('Chứng minh: chế độ Tổng tiền thấp nhất chưa có');
    expect(checkAiExplanation({ summary: 'MAILER-20X30 đầy nhất.', points: [{ title: 'a', body: 'b' }, { title: 'c', body: better }] }, f)).toHaveProperty('ok');
    const claim = { summary: 'Túi MAILER-20X30 là tối ưu toàn cục.', points: [{ title: 'a', body: 'b' }, { title: 'c', body: 'không có phương án nào tốt hơn.' }] };
    expect(checkAiExplanation(claim, f)).toHaveProperty('reason');
    expect(checkAiExplanation(claim, factsOf(plan))).toHaveProperty('ok');
    const hedged = { ...claim, summary: 'Túi MAILER-20X30 tốt nhất trong các cách đã thử. Chế độ này không chạy chứng minh nên không khẳng định được không có phương án tốt hơn.' };
    expect(checkAiExplanation({ ...hedged, points: [{ title: 'a', body: 'b' }, { title: 'c', body: 'd' }] }, f)).toHaveProperty('ok');
  });

  it('BRKGA: kể quần thể đầu, cách tốt nhất từ đâu, vì sao dừng — và lý do dừng đúng luật vòng lặp', () => {
    const withSearch = (search: Record<string, unknown>): typeof plan =>
      ({ ...plan, orders: [{ ...baseOrder, strategy: 'brkga', search: { ...baseOrder.search, incomplete: 0, ...search } }] });
    // Ca trong ảnh: 40 cách, 0 thế hệ, tốt nhất lần thứ 15 → dừng vì chạm cận dưới, không phải "không cải thiện".
    const early = factsOf(withSearch({ evaluations: 40, generations: 0, population_size: 40, best_at: 15, by_parcels: [{ parcels: 1, count: 40 }] }));
    const body = early.template.points[0]?.body ?? '';
    expect(body).toContain('Vì sao 40 cách: 10 cách cho mỗi món, ít nhất 40, nhiều nhất 120 — đơn ít món nên lấy mức tối thiểu.');
    expect(body).toContain('Thế hệ đầu: 7 cách mồi theo kinh nghiệm (1. thể tích lớn trước; 2. đáy rộng trước');
    expect(body).toContain('lần thử thứ 15 — một trong 33 cách ngẫu nhiên của thế hệ đầu');
    expect(body).toContain('bằng cận dưới');
    expect(body).toContain('Kết quả: cả 40 cách đều xếp đủ hàng và đều cần 1 kiện.');
    expect(body).not.toContain('không thế hệ sau nào cải thiện');
    // 60 cá thể, elite 9 → mỗi thế hệ chấm 51 cách; lần thử 60 + 51×4 = 264 thuộc thế hệ 4; 40 thế hệ → đứng yên 36 ≥ 30.
    const stalled = factsOf(withSearch({ evaluations: 60 + 51 * 40, generations: 40, population_size: 60, best_at: 264, improvements: 3, by_parcels: [{ parcels: 1, count: 2000 }, { parcels: 2, count: 100 }] }));
    const b2 = stalled.template.points[0]?.body ?? '';
    expect(b2).toContain('giữ nguyên 9 cách tốt nhất, thêm 9 cách ngẫu nhiên mới');
    expect(b2).toContain('sinh ra ở thế hệ thứ 4');
    expect(b2).toContain('Vì sao dừng: 30 thế hệ liên tiếp');
    expect(b2).toContain('2.000 cách cần 1 kiện, 100 cách cần 2 kiện');
    expect(stalled.lines.join(' ')).not.toMatch(/\b[a-z]+_[a-z_]+\b/);
  });

  it('từng bước: trước bao nhiêu → sau còn bao nhiêu tới 1 phương án; AI chỉ viết vì sao + tốt hơn, mục cố định được ghép lại', () => {
    const funnel = [
      { tier: 'parcels', best: 1, kept: 38 },
      { tier: 'billable_g', best: 2500, kept: 30 },
      { tier: 'packaging_cost_vnd', best: 5000, kept: 5 },
    ];
    const box = { code: 'CTN-007', name: 'Thùng', kind: 'box', inner_mm: { length_mm: 300, width_mm: 200, height_mm: 250 }, outer_mm: { length_mm: 306, width_mm: 206, height_mm: 256 } };
    const p = { ...plan, orders: [{ ...baseOrder, strategy: 'brkga', search: { ...baseOrder.search, evaluations: 40, population_size: 40, best_at: 1, incomplete: 0, funnel } }], parcels: [{ ...plan.parcels[0], box }] } as unknown as typeof plan;
    const f = factsOf(p);
    const titles = f.template.points.map((x) => x.title);
    // Chuỗi bước đã kể phần "thử gì" → mục "Bộ giải đã thử những gì" không lặp lại.
    expect(titles[0]).toBe('Từ 40 cách tới 1 phương án');
    expect(titles).not.toContain('Bộ giải đã thử những gì');
    const body = f.template.points[0]?.body ?? '';
    expect(body.split('\n').filter((l) => !l.startsWith('- '))).toEqual([
      'Bước 1 · Chọn để thử: 40 tổ hợp được thử bằng thuật toán di truyền BRKGA.',
      'Bước 2 · Xếp đủ hàng: 40 → 40 (cách nào cũng xếp đủ).',
      'Bước 3 · số kiện (tốt nhất 1 kiện): 40 → 38 — loại 2 cách kém hơn; cách hòa mới so tiếp tiêu chí sau.',
      'Bước 4 · cân tính cước (tốt nhất 2,5 kg): 38 → 30 — loại 8 cách kém hơn; cách hòa mới so tiếp tiêu chí sau.',
      'Bước 5 · giá thùng + vật tư (tốt nhất 5.000 đ): 30 → 5 — loại 25 cách kém hơn; cách hòa mới so tiếp tiêu chí sau.',
      'Bước 6 · Chọn 1: 5 → 1 — 5 cách giống hệt nhau ở mọi tiêu chí (cùng thùng, cùng số đo), giữ lần thử thứ 1: CTN-007.',
      'Bước 7 · Kiểm phần không thử: không bộ thùng nào có thể cho kết quả tốt hơn CTN-007, kể cả cắt hạ thấp nhất → không tổ hợp không thử nào thắng được.',
      'Kết quả: CTN-007 — trong mọi tổ hợp chắc chắn không có phương án tốt hơn.',
    ]);
    const ai = { summary: 'CTN-007 tốt nhất.', points: [{ title: 'Vì sao', body: 'x' }, { title: 'Tốt hơn?', body: 'y' }] };
    expect(body).toContain('- 7 cách mồi (lần thử 1–7): xếp theo kinh nghiệm — 1. thể tích lớn trước;');
    expect(withFixedPoints(ai, f).points.map((x) => x.title)).toEqual(['Từ 40 cách tới 1 phương án', 'Vì sao', 'Có phương án nào tốt hơn không', 'Chốt lại']);
  });

  it('từng bước có không gian tìm: 246.960 → 40 là chọn để thử, không phải loại; CP-SAT không chạy được thì nói rõ, không ghi "loại 0"', () => {
    const funnel = [
      { tier: 'parcels', best: 1, kept: 28 },
      { tier: 'billable_g', best: 3000, kept: 5 },
    ];
    const box = { code: 'CTN-006', name: 'Thùng', kind: 'box', inner_mm: { length_mm: 300, width_mm: 200, height_mm: 250 }, outer_mm: { length_mm: 306, width_mm: 206, height_mm: 256 } };
    const order = {
      ...baseOrder,
      strategy: 'brkga',
      proof: 'heuristic' as const,
      cp_sat: 'unavailable' as const,
      search: {
        ...baseOrder.search,
        evaluations: 40,
        population_size: 40,
        best_at: 15,
        incomplete: 0,
        funnel,
        rejected_by_measure: 11,
        open_after_measure: 1,
        space: {
          units: 3,
          variants: 14,
          boxes: 15,
          per_unit: [
            { sku: 'AO-001', plain: 6, half: 4, quarter: 4 },
            { sku: 'QUAN-002', plain: 6, half: 4, quarter: 0 },
            { sku: 'DEP-008', plain: 2, half: 0, quarter: 0 },
          ],
          box_codes: Array.from({ length: 15 }, (_, i) => `CTN-${String(i + 1).padStart(3, '0')}`),
        },
      },
    };
    const p = { ...plan, orders: [order], parcels: [{ ...plan.parcels[0], box }] } as unknown as typeof plan;
    const point = factsOf(p).template.points[0];
    expect(point?.title).toBe('Từ 246.960 tổ hợp tới 1 phương án');
    const body = point?.body ?? '';
    const lines = body.split('\n');
    expect(lines.slice(0, 8)).toEqual([
      'Bước 1 · Toàn bộ: 246.960 tổ hợp. Mỗi tổ hợp là một lựa chọn gồm: thứ tự đặt món + cách đặt từng món + loại thùng.',
      '- Thứ tự đặt: 3 món (A = AO-001, B = QUAN-002, C = DEP-008), món nào vào thùng trước → 3 × 2 × 1 = 6 thứ tự (A→B→C, A→C→B, B→A→C, B→C→A, C→A→B, C→B→A).',
      '- Cách đặt món A (AO-001): 6 hướng xoay khi để nguyên + 4 khi gập đôi + 4 khi gập tư = 14 cách.',
      '- Cách đặt món B (QUAN-002): 6 hướng xoay khi để nguyên + 4 khi gập đôi = 10 cách.',
      '- Cách đặt món C (DEP-008): 2 hướng xoay khi để nguyên = 2 cách (không gập được).',
      '- Cách đặt cả đơn: bộ giải dùng chung lưới 14 cách cho mỗi món (mức của món nhiều cách nhất) → 14 × 14 × 14 = 2.744.',
      expect.stringMatching(/^- Loại thùng: 15 loại trong danh mục \(CTN-001, .*CTN-015\)\.$/),
      '- Nhân lại: 6 × 2.744 × 15 = 246.960 tổ hợp.',
    ]);
    expect(body).toContain('Bước 2 · Chọn để thử: 246.960 → 40 tổ hợp được thử bằng thuật toán di truyền BRKGA.');
    expect(body).toContain('- Vì sao không thử hết: mỗi tổ hợp phải dựng cách xếp 3D thật rồi chấm điểm; thử hết chỉ làm khi tối đa 3 món và dưới 20.000 tổ hợp — đơn này 246.960 tổ hợp, gấp 12 lần mức đó.');
    expect(body).toContain('- Vì sao mỗi thế hệ 40 cách: 10 cách × 3 món = 30, dưới mức tối thiểu nên lấy 40.');
    expect(body).toContain('- 33 cách ngẫu nhiên (lần thử 8–40):');
    expect(body).toContain('- Lai tạo: không cần — lần thử thứ 15 đã xếp được 1 kiện');
    expect(body).toContain('- Không thử: 246.920 tổ hợp');
    expect(body).toContain('có 12 bộ như vậy; phép đo nhanh loại 11 → còn 1; CP-SAT không chạy được (máy chủ CP-SAT không phản hồi) → còn 1 bộ chưa kiểm (bật lại máy chủ CP-SAT rồi bấm Tính lại).');
    expect(body).not.toContain('CP-SAT loại 0');
    expect(body).toContain('Kết quả: CTN-006 là tốt nhất trong 40 cách đã thử; còn bộ thùng có thể tốt hơn chưa loại được nên chưa chắc là tối ưu.');
  });

  it('chứng minh: nói "có thể tốt hơn" là gì, ví dụ phép đo loại, CP-SAT kiểm bản cắt hạ, "trong mô hình" nghĩa là gì (đơn thật NG-261210-00A6902D68)', () => {
    const p = {
      ...plan,
      orders: [
        {
          ...baseOrder,
          proof: 'optimal_in_model',
          cp_sat: 'done',
          cp_sat_checks: [{ boxes: ['CTN-007'], status: 'infeasible', wall_ms: 249 }],
          cp_sat_checked: 1,
          search: { ...baseOrder.search, rejected_by_measure: 11, open_after_measure: 1 },
          explanation: [
            'Không thể dùng ít hơn 1 kiện (cận dưới theo thể tích, cân và diện tích sàn).',
            'CTN-015: không thể — món DEP-008-TRANG-28 không vừa thùng nào trong tổ hợp.',
            'CTN-013: không thể — món DEP-008-TRANG-28 không vừa thùng nào trong tổ hợp.',
            'CTN-003: không thể — tổng thể tích hàng vượt tổng lòng thùng.',
            '… và 5 tổ hợp khác cũng bị loại.',
          ],
        },
      ],
      parcels: [{ ...plan.parcels[0], box_comparison: { prefer: 'fewest_parcels', rows: [row('CTN-006', { is_chosen: true, billable_weight_g: 3000 })] } }],
    } as unknown as typeof plan;
    const body = factsOf(p).template.points.find((x) => x.title === 'Có phương án nào tốt hơn không')?.body ?? '';
    expect(body).toContain('hoặc cùng số kiện nhưng nếu cắt hạ thấp nhất thì cân tính cước có thể dưới 3 kg');
    expect(body).toContain('Có 12 tổ hợp như vậy.');
    expect(body).toContain('loại 11, còn 1 tổ hợp chưa loại được.\nVí dụ bị loại: CTN-015, CTN-013 — món DEP-008-TRANG-28 không vừa thùng nào trong tổ hợp; CTN-003 — tổng thể tích hàng vượt tổng lòng thùng.');
    expect(body).toContain('CTN-007 cắt hạ đủ thấp để cân tính cước dưới 3 kg: chứng minh không xếp vừa.');
    expect(body).toContain('"Trong mô hình" nghĩa là: mô hình CP-SAT cố ý chặt hơn luật xếp thật');
    // Câu AI thật đã sai: gộp phép đo + CP-SAT. Phải nêu đúng CTN-007, và gạch nối không ngắt vẫn nhận ra.
    const f = factsOf(p);
    expect(f.cpSatCodes).toEqual(['CTN-007']);
    // Mục cuối chốt lại: chọn gì, số theo thứ tự tiêu chí, chắc chắn tới đâu.
    const last = f.template.points.at(-1);
    expect(last?.title).toBe('Chốt lại');
    expect(last?.body).toContain('cho kiện 1: số kiện 1 kiện, cân tính cước 3 kg, giá thùng + vật tư');
    expect(last?.body).toContain('Đã chứng minh trong mô hình CP-SAT: không có phương án nào tốt hơn.');
    const ai = (body: string): unknown => ({ summary: `Chọn ${f.chosenCode}.`, points: [{ title: 'Vì sao', body: 'Ít kiện nhất.' }, { title: 'Tốt hơn?', body }] });
    const reason = (body: string): string => {
      const r = checkAiExplanation(ai(body), f);
      return 'reason' in r ? r.reason : '';
    };
    expect(reason('Các loại còn lại đều có giá cao hơn, và CP‑SAT chứng minh chúng không xếp được.')).toContain('gán nhầm cho CP-SAT');
    expect(reason('CP-SAT chứng minh CTN-015 và CTN-007 không xếp được.')).toContain('gán nhầm cho CP-SAT');
    expect(checkAiExplanation(ai(`Phép đo loại 11 tổ hợp. CP‑SAT chứng minh CTN‑007 không xếp được nên ${f.chosenCode} tối ưu trong mô hình.`), f)).toHaveProperty('ok');
    const pending = { ...p, orders: [{ ...p.orders[0], cp_sat: 'pending', proof: 'heuristic' }] } as unknown as typeof plan;
    expect(factsOf(pending).lines.join(' ')).toContain('đang chạy nền');
  });

  it('cắt hạ: vì sao (cân quy đổi + cước trước/sau theo luật kế hoạch), luật, cách cắt', () => {
    // CTN-007 lòng 300×200×250 cắt còn 190; ngoài 306×206×256 → 196. Chia 5000, bước 500 g, cân thật 1,31 kg.
    const box = { code: 'CTN-007', name: 'Thùng 0201', kind: 'box', inner_mm: { length_mm: 300, width_mm: 200, height_mm: 190 }, outer_mm: { length_mm: 306, width_mm: 206, height_mm: 196 }, cut_from_inner_height_mm: 250, cut_from_outer_height_mm: 256, min_cut_height_mm: 100 };
    const cutPlan = { ...plan, solver: { ...plan.solver, inputs: { volumetric_divisor: 5000, billing_step_g: 500 } }, parcels: [{ ...plan.parcels[0], box, estimated_weight_g: 1310, volumetric_weight_g: 2471 }] } as unknown as typeof plan;
    const point = factsOf(cutPlan).template.points.find((p) => p.title === 'Vì sao cắt hạ thùng, cắt thế nào')?.body ?? '';
    expect(point).toContain('cao lòng 25 cm nhưng chồng hàng cao không quá 19 cm, nên cắt bỏ 6 cm');
    expect(point).toContain('cân quy đổi giảm từ 3,23 kg xuống 2,47 kg, cân tính cước giảm từ 3,5 kg xuống 2,5 kg');
    expect(point).toContain('không thấp hơn 10 cm');
    expect(point).toContain('đo từ đáy lòng thùng lên 19 cm');
    expect(factsOf(plan).template.points.map((p) => p.title)).not.toContain('Vì sao cắt hạ thùng, cắt thế nào');
  });

  it('không gian tìm: ghi số thật của đơn — n! thứ tự × cách đặt^n × số thùng, dãy 2n+1 số, vì sao không vét cạn', () => {
    const withSpace = (space: { units: number; variants: number; boxes: number }, population: number): typeof plan =>
      ({ ...plan, orders: [{ ...baseOrder, strategy: 'brkga', search: { ...baseOrder.search, evaluations: population, population_size: population, best_at: 3, incomplete: 0, space } }] });
    // 5 món: 5! = 120 thứ tự × 6^5 = 7.776 cách đặt × 15 thùng = 13.996.800 tổ hợp, gấp ≈ 700 lần trần 20.000.
    const body = factsOf(withSpace({ units: 5, variants: 6, boxes: 15 }, 50)).template.points[0]?.body ?? '';
    expect(body).toContain('Không gian tìm: 5 món → 120 thứ tự đặt (5!) × 7.776 cách đặt (6 cách hướng/gập mỗi món, mũ 5) × 15 loại thùng = 13.996.800 tổ hợp.');
    expect(body).toContain('Vì sao không vét cạn: vét cạn là thử lần lượt từng tổ hợp');
    expect(body).toContain('đơn này có 5 món (quá 3) và 13.996.800 tổ hợp, gấp 700 lần trần');
    expect(body).toContain('Mỗi cách xếp: một dãy 11 số — 5 số quyết định thứ tự đặt, 5 số chọn hướng/gập cho từng món, 1 số chọn thùng');
    expect(body).toContain('Vì sao 50 cách: 10 cách × 5 món = 50.');
    expect(body).toContain('cách mồi số 3 (cạnh dài trước)');
    // 3 món: BRKGA chỉ vì vượt trần tổ hợp (3! × 8^3 × 15 = 46.080); 10 × 3 = 30 < 40 nên lấy mức tối thiểu.
    const small = factsOf(withSpace({ units: 3, variants: 8, boxes: 15 }, 40)).template.points[0]?.body ?? '';
    expect(small).toContain('đơn này 46.080 tổ hợp, gấp 2 lần trần');
    expect(small).toContain('Vì sao 40 cách: 10 cách × 3 món = 30, dưới mức tối thiểu nên lấy 40.');
    // 30 món: số quá lớn → dạng khoảng a × 10^k, không tràn số.
    const huge = factsOf(withSpace({ units: 30, variants: 6, boxes: 15 }, 120)).template.points[0]?.body ?? '';
    expect(huge).toMatch(/= khoảng [\d,]+ × 10\^\d+ tổ hợp\./);
    expect(huge).toContain('Vì sao 120 cách: 10 cách × 30 món = 300, vượt mức tối đa nên lấy 120.');
  });

  it('numbersIn chuẩn hoá dấu phân cách kiểu Việt', () => {
    expect(numbersIn('2.000 đ, 1,31 kg, 46 cách, 0,5')).toEqual(['2000', '1.31', '46', '0.5']);
  });
});

describe('checkAiExplanation — AI không được bịa số', () => {
  const f = factsOf(plan);
  const ok = {
    summary: 'Túi MAILER-20X30 được chọn vì rẻ nhất (600 đ) trong khi cùng số kiện và cân tính cước.',
    points: [
      { title: 'Thử hết 46 cách xếp', body: 'Vét cạn: thử mọi cách, bỏ 6 cách sót món.' },
      { title: 'Rẻ hơn thùng', body: 'CTN-015 giá 2.000 đ nên thua ở tiêu chí giá.' },
    ],
  };

  it('bản đúng số → nhận', () => {
    expect(checkAiExplanation(ok, f)).toEqual({ ok });
  });

  it('có số không có trong dữ kiện → loại', () => {
    expect(checkAiExplanation({ ...ok, summary: 'Túi MAILER-20X30 tiết kiệm 1.400 đ, tức 70%.' }, f)).toHaveProperty('reason');
  });

  it('thiếu mã được chọn / lộ tên trường / sai khuôn → loại', () => {
    expect(checkAiExplanation({ ...ok, summary: 'Túi được chọn vì rẻ nhất.', points: ok.points.map((p) => ({ ...p, body: p.body.replace('CTN-015', 'thùng') })) }, f)).toHaveProperty('reason');
    expect(checkAiExplanation({ ...ok, summary: `${ok.summary} packaging_cost_vnd thấp.` }, f)).toHaveProperty('reason');
    expect(checkAiExplanation({ summary: ok.summary, points: [] }, f)).toHaveProperty('reason');
    expect(checkAiExplanation('chuỗi', f)).toHaveProperty('reason');
  });
});
