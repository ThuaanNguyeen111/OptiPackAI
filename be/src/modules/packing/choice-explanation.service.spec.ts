import axios from 'axios';
import { Types } from 'mongoose';
import type { RedisCacheService } from '../../common/redis/redis-cache.service';
import type { AiSettingsService } from '../ai-settings/ai-settings.service';
import { ChoiceExplanationService } from './choice-explanation.service';
import type { PackingPlanDocument } from './schemas/packing-plan.schema';

const orderId = new Types.ObjectId();
const plan = {
  _id: new Types.ObjectId(),
  version: 3,
  status: 'ready',
  source: 'solver',
  solver: { options: { prefer: 'fewest_parcels' } },
  orders: [
    {
      order_id: orderId,
      proof: 'optimal_global',
      lower_bound_parcels: 1,
      strategy: 'exhaustive',
      search: { evaluations: 46, generations: 0, population_size: null, best_at: null, improvements: 0, by_parcels: [{ parcels: 1, count: 40 }], incomplete: 6, rejected_by_measure: 0, open_after_measure: 0 },
      cp_sat: 'skipped',
    },
  ],
  parcels: [{ parcel_no: 1, order_id: orderId, order_ids: [orderId], box: { code: 'CTN-007', name: 'Thùng 30×20×25', kind: 'box' }, box_comparison: null }],
} as unknown as PackingPlanDocument;

const provider = { name: 'groq', model: 'llama', baseUrl: 'https://ai.test', apiKey: 'k', timeoutMs: 1000 };
const reply = (content: object) => ({ data: { choices: [{ message: { content: JSON.stringify(content) } }] } });

function setup(withKey = true, params = { temperature: 0, maxTokens: null as number | null }) {
  const store = new Map<string, string>();
  const keys: string[] = [];
  const cache = {
    getTemp: jest.fn((k: string) => Promise.resolve(store.get(k) ?? null)),
    setTemp: jest.fn((k: string, v: string) => {
      keys.push(k);
      store.set(k, v);
      return Promise.resolve();
    }),
  } as unknown as RedisCacheService;
  const ai = { getTaskParams: () => Promise.resolve(params), getProvider: jest.fn(() => Promise.resolve(withKey ? provider : null)) } as unknown as AiSettingsService;
  return { svc: new ChoiceExplanationService(ai, cache), keys };
}

describe('ChoiceExplanationService — AOFP-597', () => {
  afterEach(() => jest.restoreAllMocks());

  it('không có khoá AI → bản viết sẵn, không gọi mạng', async () => {
    const post = jest.spyOn(axios, 'post');
    const r = await setup(false).svc.explain(plan, 1);
    expect(r).toMatchObject({ source: 'template', fallback_reason: 'no_api_key' });
    expect(r?.summary).toContain('CTN-007');
    expect(post).not.toHaveBeenCalled();
  });

  it('AI đúng số → nhận và lưu đệm theo phiên bản kế hoạch; lần sau không gọi lại', async () => {
    const post = jest.spyOn(axios, 'post').mockResolvedValue(
      reply({
        summary: 'Thùng CTN-007 được chọn và đã chứng minh tối ưu toàn cục.',
        points: [
          { title: 'Thử hết mọi cách', body: 'Bộ giải vét cạn 46 cách xếp.' },
          { title: 'Không thể ít hơn', body: 'Đơn cần ít nhất 1 kiện.' },
        ],
      }),
    );
    const { svc, keys } = setup();
    const first = await svc.explain(plan, 1);
    expect(first).toMatchObject({ source: 'ai', model: 'groq/llama', fallback_reason: null });
    expect(keys[0]).toBe(`choice-explain:v8:${plan._id.toString()}:3:ready:r0:skipped.optimal_global:1:t0:m-`);
    await svc.explain(plan, 1);
    expect(post).toHaveBeenCalledTimes(1);
    // Khi canRecompute khác nhau → cache key khác nhau.
    await svc.explain(plan, 1, { canRecompute: true });
    expect(keys[1]).toBe(`choice-explain:v8:${plan._id.toString()}:3:ready:r1:skipped.optimal_global:1:t0:m-`);
  });

  it('AOFP-765 — Admin đổi tham số AI → khoá cache khác, lời giải thích được viết lại chứ không giữ bản cũ 7 ngày', async () => {
    const answer = reply({ summary: 'Thùng CTN-007 được chọn.', points: [{ title: 'Vì sao', body: 'Đơn cần ít nhất 1 kiện.' }] });
    const post = jest.spyOn(axios, 'post').mockResolvedValue(answer);
    const params = { temperature: 0.2, maxTokens: null as number | null };
    const { svc, keys } = setup(true, params);
    await svc.explain(plan, 1);
    params.temperature = 0.7;
    params.maxTokens = 800;
    await svc.explain(plan, 1);
    expect(post).toHaveBeenCalledTimes(2);
    expect(keys.map((k) => k.split(':').slice(-2).join(':'))).toEqual(['t0.2:m-', 't0.7:m800']);
  });

  it('kế hoạch đóng tay (source: manual) → trả thẳng bản mẫu, không gọi AI', async () => {
    const post = jest.spyOn(axios, 'post');
    const manualPlan = Object.assign({}, plan, { source: 'manual', status: 'packed' });
    const r = await setup(true).svc.explain(manualPlan, 1, { canRecompute: false });
    expect(r).toMatchObject({ source: 'template', model: null, fallback_reason: null });
    expect(r?.summary).toContain('đóng tay');
    expect(post).not.toHaveBeenCalled();
  });

  it('AI lộ số tiền VND hoặc gợi ý tính lại khi không được phép → bản viết sẵn (ai_invalid_output)', async () => {
    jest.spyOn(axios, 'post').mockResolvedValueOnce(
      reply({ summary: 'Thùng CTN-007 giá 5.000 đ.', points: [{ title: 'a', body: 'CTN-007' }] }),
    );
    expect(await setup().svc.explain(plan, 1, { canRecompute: false })).toMatchObject({
      source: 'template',
      fallback_reason: 'ai_invalid_output',
    });

    jest.spyOn(axios, 'post').mockResolvedValueOnce(
      reply({ summary: 'Thùng CTN-007 chưa chứng minh, hãy bấm Tính lại.', points: [{ title: 'a', body: 'CTN-007' }] }),
    );
    expect(await setup().svc.explain(plan, 1, { canRecompute: false })).toMatchObject({
      source: 'template',
      fallback_reason: 'ai_invalid_output',
    });
  });

  it('AI bịa số → bản viết sẵn (ai_invalid_output)', async () => {
    jest.spyOn(axios, 'post').mockResolvedValue(
      reply({ summary: 'Thùng CTN-007 tiết kiệm 37% chi phí.', points: [{ title: 'a', body: 'CTN-007' }, { title: 'b', body: 'c' }] }),
    );
    const r = await setup().svc.explain(plan, 1);
    expect(r).toMatchObject({ source: 'template', fallback_reason: 'ai_invalid_output' });
  });

  it('AI lỗi mạng → bản viết sẵn (ai_error)', async () => {
    jest.spyOn(axios, 'post').mockRejectedValue(new Error('timeout'));
    const r = await setup().svc.explain(plan, 1);
    expect(r).toMatchObject({ source: 'template', fallback_reason: 'ai_error' });
  });
});
