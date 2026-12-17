import { Types } from 'mongoose';
import { checkAiExplanation, choiceFacts, numbersIn, type ChoiceFacts } from './choice-explanation';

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

// Kế hoạch tối thiểu: 1 đơn vét cạn, túi MAILER-20X30 thắng 2 thùng ở bậc giá, chứng minh toàn cục.
const plan = {
  solver: { options: { prefer: 'fewest_parcels' as const } },
  orders: [
    {
      order_id: orderId,
      proof: 'optimal_global' as const,
      lower_bound_parcels: 1,
      strategy: 'exhaustive',
      search: { evaluations: 46, generations: 0, population_size: null, best_at: null, improvements: 0, by_parcels: [{ parcels: 1, count: 40 }], incomplete: 6, rejected_by_measure: 0, open_after_measure: 0 },
      cp_sat: 'skipped' as const,
      cp_sat_checks: [],
      cp_sat_checked: 0,
    },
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
    expect(f.template.points.map((p) => p.title)).toEqual(['Bộ giải đã thử những gì', 'Vì sao là MAILER-20X30', 'Có phương án nào tốt hơn không']);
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
    const fullest = { ...plan, solver: { options: { prefer: 'fullest' as const } } } as typeof plan;
    const f = factsOf(fullest);
    expect(f.template.points.map((p) => p.title)).not.toContain('Có phương án nào tốt hơn không');
    expect(f.template.summary).not.toContain('Kết luận');
    expect(f.lines.join(' ')).toContain('không chạy phần chứng minh tối ưu');
    const claim = { summary: 'Túi MAILER-20X30 là tối ưu toàn cục.', points: [{ title: 'a', body: 'b' }, { title: 'c', body: 'không có phương án nào tốt hơn.' }] };
    expect(checkAiExplanation(claim, f)).toHaveProperty('reason');
    expect(checkAiExplanation(claim, factsOf(plan))).toHaveProperty('ok');
    const hedged = { ...claim, summary: 'Túi MAILER-20X30 tốt nhất trong các cách đã thử. Chế độ này không chạy chứng minh nên không khẳng định được không có phương án tốt hơn.' };
    expect(checkAiExplanation({ ...hedged, points: [{ title: 'a', body: 'b' }, { title: 'c', body: 'd' }] }, f)).toHaveProperty('ok');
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
    expect(checkAiExplanation({ summary: ok.summary, points: [ok.points[0]] }, f)).toHaveProperty('reason');
    expect(checkAiExplanation('chuỗi', f)).toHaveProperty('reason');
  });
});
