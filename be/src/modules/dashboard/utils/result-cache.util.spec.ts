import { DASHBOARD_CACHE_TTL_MS, InFlight, ResultCache } from './result-cache.util';

describe('ResultCache', () => {
  const FROM = '2026-12-21T17:00:00.000Z';
  let nowMs = Date.parse('2026-12-28T02:00:00.000Z');
  const iso = (shift = 0): string => new Date(nowMs + shift).toISOString();
  beforeEach(() => jest.spyOn(Date, 'now').mockImplementation(() => nowMs));
  afterEach(() => jest.restoreAllMocks());

  it('mở lại sau vài giây: `to` là giờ mới nhưng vẫn dùng kết quả cũ, quá 30 giây thì tính lại', async () => {
    const cache = new ResultCache<number>();
    const load = jest.fn().mockResolvedValue(1);
    await cache.get({ from: FROM, to: iso() }, load);
    nowMs += 10_000;
    await cache.get({ from: FROM, to: iso(-37) }, load);
    expect(load).toHaveBeenCalledTimes(1);
    nowMs += DASHBOARD_CACHE_TTL_MS - 10_000;
    await cache.get({ from: FROM, to: iso() }, load);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('khoảng ngày đã qua hoặc khác `from` thì lưu riêng', async () => {
    const cache = new ResultCache<number>();
    const load = jest.fn().mockResolvedValue(1);
    await cache.get({ from: FROM, to: iso() }, load);
    await cache.get({ from: FROM, to: '2026-12-25T17:00:00.000Z' }, load);
    await cache.get({ from: FROM, to: '2026-12-26T17:00:00.000Z' }, load);
    await cache.get({ from: '2026-11-28T17:00:00.000Z', to: iso() }, load);
    expect(load).toHaveBeenCalledTimes(4);
  });
});

describe('InFlight', () => {
  it('đang chạy thì chờ chung, chạy xong hoặc lỗi thì lần sau chạy lại', async () => {
    const shared = new InFlight<number>();
    const run = jest.fn().mockResolvedValue(1);
    await Promise.all([shared.join('a', run), shared.join('a', run), shared.join('b', run)]);
    expect(run).toHaveBeenCalledTimes(2);
    await expect(shared.join('a', () => Promise.reject(new Error('x')))).rejects.toThrow('x');
    await shared.join('a', run);
    expect(run).toHaveBeenCalledTimes(3);
  });
});
