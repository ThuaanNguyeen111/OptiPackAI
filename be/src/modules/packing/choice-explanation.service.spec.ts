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

function setup(withKey = true) {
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
  const ai = { getProvider: jest.fn(() => Promise.resolve(withKey ? provider : null)) } as unknown as AiSettingsService;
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
    expect(keys[0]).toBe(`choice-explain:v4:${plan._id.toString()}:3:skipped.optimal_global:1`);
    await svc.explain(plan, 1);
    expect(post).toHaveBeenCalledTimes(1);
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
