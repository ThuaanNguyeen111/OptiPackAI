import { Types } from 'mongoose';
import { ReconfigureLearningService, type LearnedChange } from './reconfigure-learning.service';

type Doc = Record<string, unknown> & { _id: Types.ObjectId };

/** Model giả trong bộ nhớ: đủ các toán tử service dùng ($inc, $addToSet, $set, $setOnInsert, $max; lọc bằng nhau, $in, $gt, $gte, $or). */
// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- kiểu mock suy ra
function fakeModel() {
  const docs: Doc[] = [];
  const same = (a: unknown, b: unknown): boolean => String(a) === String(b);
  const matches = (d: Doc, f: Record<string, unknown>): boolean =>
    Object.entries(f).every(([k, v]) => {
      if (k === '$or') return (v as Record<string, unknown>[]).some((sub) => matches(d, sub));
      if (v !== null && typeof v === 'object' && !(v instanceof Types.ObjectId) && !(v instanceof Date)) {
        const op = v as { $in?: unknown[]; $gt?: number; $gte?: Date };
        if (op.$in) return op.$in.some((x) => same(x, d[k]));
        if (op.$gt !== undefined) return (d[k] as number) > op.$gt;
        if (op.$gte !== undefined) return (d[k] as Date).getTime() >= op.$gte.getTime();
      }
      return same(d[k], v);
    });
  const apply = (d: Doc, u: Record<string, Record<string, unknown>>, inserted: boolean): void => {
    for (const [k, v] of Object.entries(u.$inc ?? {})) d[k] = ((d[k] as number | undefined) ?? 0) + (v as number);
    for (const [k, v] of Object.entries(u.$addToSet ?? {})) {
      const list = (d[k] as unknown[] | undefined) ?? [];
      if (!list.some((x) => same(x, v))) list.push(v);
      d[k] = list;
    }
    for (const [k, v] of Object.entries(u.$max ?? {})) d[k] = Math.max((d[k] as number | undefined) ?? 0, v as number);
    Object.assign(d, u.$set ?? {}, inserted ? (u.$setOnInsert ?? {}) : {});
  };
  const fresh = (key: unknown): Doc => ({
    _id: new Types.ObjectId(), key, count: 0, users: [], reverse_count: 0, reverse_users: [], status: 'pending', auto_enabled: false, enabled_at: null, last_reason_code: null, last_group_id: null,
  });
  const num = (v: unknown): number => (v instanceof Date ? v.getTime() : typeof v === 'number' ? v : 0);
  const sorted = (rows: Doc[], by: Record<string, number>): Doc[] =>
    [...rows].sort((a, b) => {
      for (const [k, dir] of Object.entries(by)) {
        const diff = num(a[k]) - num(b[k]);
        if (diff !== 0) return diff * dir;
      }
      return 0;
    });
  const model = {
    docs,
    findOneAndUpdate: (f: Record<string, unknown>, u: Record<string, Record<string, unknown>>, opts: { upsert?: boolean } = {}) => {
      let found = docs.find((d) => matches(d, f));
      const inserted = !found && opts.upsert === true;
      if (inserted) {
        found = fresh(f.key);
        docs.push(found);
      }
      if (found) apply(found, u, inserted);
      const result = found ?? null;
      const promise = Promise.resolve(result) as Promise<Doc | null> & { orFail: () => Promise<Doc> };
      promise.orFail = () => (result ? Promise.resolve(result) : Promise.reject(new Error('không có document')));
      return promise;
    },
    updateOne: (f: Record<string, unknown>, u: Record<string, Record<string, unknown>>) => {
      const found = docs.find((d) => matches(d, f));
      if (found) apply(found, u, false);
      return Promise.resolve({ matchedCount: found ? 1 : 0 });
    },
    exists: (f: Record<string, unknown>) => Promise.resolve(docs.find((d) => matches(d, f)) ? { _id: 1 } : null),
    findOne: (f: Record<string, unknown>) => ({ sort: (by: Record<string, number>) => ({ lean: () => Promise.resolve(sorted(docs.filter((d) => matches(d, f)), by)[0] ?? null) }) }),
    find: (f: Record<string, unknown>) => ({
      sort: (by: Record<string, number>) => ({ limit: () => ({ lean: () => Promise.resolve(sorted(docs.filter((d) => matches(d, f)), by)) }) }),
    }),
  };
  return model;
}

/** AOFP-772 — học từ các lần cấu hình lại: gom trùng, tự bật, tự tắt, hết hạn. */
describe('ReconfigureLearningService', () => {
  const groupId = new Types.ObjectId().toString();
  const [lan, hoa, minh] = [new Types.ObjectId().toString(), new Types.ObjectId().toString(), new Types.ObjectId().toString()];
  const box = (from: string, to: string): LearnedChange => ({ kind: 'box', productTypes: ['t_shirt', 'accessory'], from, to });
  let limits: { autoRuleMinCount: number; autoRuleMinUsers: number; autoRuleReverseToDisable: number; proposalExpireDays: number };
  let model: ReturnType<typeof fakeModel>;
  let notify: jest.Mock;
  let service: ReconfigureLearningService;
  const record = (userId: string, ...changes: LearnedChange[]): ReturnType<ReconfigureLearningService['record']> =>
    service.record(changes, { userId, groupId, reasonCode: 'BOX_TOO_TIGHT' });
  const times = async (n: number, userId: string, change: LearnedChange): Promise<void> => {
    for (let i = 0; i < n; i += 1) await record(userId, change);
  };

  beforeEach(() => {
    limits = { autoRuleMinCount: 5, autoRuleMinUsers: 2, autoRuleReverseToDisable: 3, proposalExpireDays: 30 };
    model = fakeModel();
    notify = jest.fn().mockResolvedValue({});
    service = new ReconfigureLearningService(model as never, { get: () => Promise.resolve(limits) } as never, { notify } as never);
  });

  it('cùng cách sửa → 1 đề xuất, đếm số lần và số người riêng; khác đích → đề xuất riêng', async () => {
    await record(lan, box('CTN-005', 'CTN-006'));
    await record(lan, box('CTN-005', 'CTN-006'));
    const [view] = await record(hoa, box('CTN-005', 'CTN-006'));
    await record(hoa, box('CTN-005', 'CTN-007'));
    expect(model.docs).toHaveLength(2);
    expect(view).toMatchObject({ typeKey: 'accessory+t_shirt', kind: 'box', from: 'CTN-005', to: 'CTN-006', count: 3, userCount: 2, status: 'pending', contested: false });
    expect(model.docs[0]?.key).toBe('accessory+t_shirt|box|CTN-005>CTN-006');
  });

  it('đủ 5 lần từ 2 người, không ai sửa ngược → tự thành luật, báo Admin, kiện cùng loại hàng sau đó áp luật', async () => {
    await times(3, lan, box('CTN-005', 'CTN-006'));
    await record(hoa, box('CTN-005', 'CTN-006'));
    expect(await service.boxRuleFor(['accessory', 't_shirt'])).toBeNull();
    const [view] = await record(hoa, box('CTN-005', 'CTN-006'));
    expect(view).toMatchObject({ count: 5, userCount: 2, status: 'active', autoEnabled: true });
    expect(notify).toHaveBeenCalledWith(expect.objectContaining({ title: 'Một cách sửa kế hoạch đã tự thành luật' }));
    expect(await service.boxRuleFor(['t_shirt', 'accessory'])).toMatchObject({ boxCode: 'CTN-006' });
    expect(await service.boxRuleFor(['t_shirt'])).toBeNull();
  });

  it('một người sửa 5 lần → chưa bật (cần ít nhất 2 người)', async () => {
    await times(5, lan, box('CTN-005', 'CTN-006'));
    expect(model.docs[0]).toMatchObject({ count: 5, status: 'pending' });
    expect(notify).not.toHaveBeenCalled();
  });

  it('có người sửa ngược → cả hai bên chưa thống nhất, đủ số lần cũng không tự bật', async () => {
    await times(3, lan, box('CTN-005', 'CTN-006'));
    const [reverse] = await record(minh, box('CTN-006', 'CTN-005'));
    expect(reverse).toMatchObject({ count: 1, contested: true });
    await times(2, hoa, box('CTN-005', 'CTN-006'));
    expect(model.docs.find((d) => d.to === 'CTN-006')).toMatchObject({ count: 5, reverse_count: 1, status: 'pending' });
  });

  it('luật đang bật bị sửa ngược 3 lần từ 2 người → tự tắt, về danh sách chờ, báo Admin', async () => {
    await times(4, lan, box('CTN-005', 'CTN-006'));
    await record(hoa, box('CTN-005', 'CTN-006'));
    expect(model.docs[0]?.status).toBe('active');
    await times(2, minh, box('CTN-006', 'CTN-005'));
    expect(model.docs[0]?.status).toBe('active'); // mới 1 người sửa ngược
    await record(lan, box('CTN-006', 'CTN-005'));
    expect(model.docs[0]).toMatchObject({ status: 'pending', reverse_count: 3 });
    expect(notify).toHaveBeenLastCalledWith(expect.objectContaining({ title: 'Một luật đóng gói đã tự tắt vì bị sửa ngược' }));
    expect(await service.boxRuleFor(['t_shirt', 'accessory'])).toBeNull();
  });

  it('luật Admin duyệt từ góp ý bị nhân viên sửa ra khỏi 3 lần từ 2 người → tự tắt và báo Admin; sửa không xuất phát từ luật thì không đụng', async () => {
    const setRuleActive = jest.fn().mockResolvedValue(true);
    const guideMemory = {
      boxPreferenceFor: () => Promise.resolve({ feedbackId: 'fb-1', boxCode: 'CTN-006', productTypes: ['accessory', 't_shirt'] }),
      orderRuleFor: () => Promise.resolve(null),
      setRuleActive,
    };
    service = new ReconfigureLearningService(model as never, { get: () => Promise.resolve(limits) } as never, { notify } as never, guideMemory as never);
    await times(3, lan, box('CTN-005', 'CTN-007')); // không xuất phát từ thùng của luật
    await record(hoa, box('CTN-005', 'CTN-007'));
    await times(2, lan, box('CTN-006', 'CTN-005'));
    expect(setRuleActive).not.toHaveBeenCalled(); // 2 lần, mới 1 người
    await record(hoa, box('CTN-006', 'CTN-005'));
    expect(setRuleActive).toHaveBeenCalledWith('fb-1', false);
    expect(notify).toHaveBeenLastCalledWith(expect.objectContaining({ title: 'Một luật đóng gói đã tự tắt vì bị sửa ngược' }));
  });

  it('đổi ngưỡng trong cài đặt có tác dụng ngay', async () => {
    limits = { ...limits, autoRuleMinCount: 2, autoRuleMinUsers: 1 };
    await times(2, lan, box('CTN-005', 'CTN-006'));
    expect(model.docs[0]?.status).toBe('active');
  });

  it('đổi thứ tự thành luật thứ tự theo loại hàng; chuyển món và số kiện chỉ là ví dụ, không bao giờ tự bật', async () => {
    limits = { ...limits, autoRuleMinCount: 2, autoRuleMinUsers: 1 };
    const order: LearnedChange = { kind: 'order', productTypes: ['t_shirt', 'accessory'], from: 'accessory>t_shirt', to: 't_shirt>accessory' };
    const move: LearnedChange = { kind: 'move', productTypes: ['t_shirt'], from: '', to: 'moved' };
    const count: LearnedChange = { kind: 'parcel_count', productTypes: ['t_shirt', 'accessory'], from: '1', to: '2' };
    await times(3, lan, order);
    await times(3, lan, move);
    const [view] = await record(lan, count);
    expect(await service.orderRuleFor(['accessory', 't_shirt'])).toMatchObject({ typeOrder: ['t_shirt', 'accessory'] });
    expect(model.docs.filter((d) => d.kind !== 'order').every((d) => d.status === 'pending')).toBe(true);
    expect(view?.canBecomeRule).toBe(false);
    expect(await service.decide(String(model.docs.find((d) => d.kind === 'move')?._id), 'approve', lan)).toBe('not_allowed');
  });

  it('danh sách chờ: nhiều lần nhất trước; đề xuất chỉ 1 lần quá 30 ngày không lặp lại thì không hiện (bản ghi vẫn còn)', async () => {
    await record(lan, box('CTN-001', 'CTN-002'));
    await times(3, lan, box('CTN-005', 'CTN-006'));
    await record(lan, box('CTN-003', 'CTN-004'));
    const old = model.docs.find((d) => d.to === 'CTN-004');
    if (old) old.last_seen_at = new Date(Date.now() - 31 * 24 * 60 * 60 * 1000);
    expect((await service.list('pending')).map((p) => [p.to, p.count])).toEqual([['CTN-006', 3], ['CTN-002', 1]]);
    expect(model.docs).toHaveLength(3);
  });

  it('Admin duyệt thành luật, tắt luật (về danh sách chờ), bỏ đề xuất; thao tác sai trạng thái thì báo', async () => {
    await record(lan, box('CTN-005', 'CTN-006'));
    const id = String(model.docs[0]?._id);
    expect(await service.decide(id, 'approve', hoa)).toBe('ok');
    expect(model.docs[0]).toMatchObject({ status: 'active', auto_enabled: false });
    expect((await service.list('rules')).map((p) => p.id)).toEqual([id]);
    expect(await service.decide(id, 'approve', hoa)).toBe('not_allowed');
    expect(await service.decide(id, 'disable', hoa)).toBe('ok');
    expect(await service.decide(id, 'reject', hoa)).toBe('ok');
    expect(model.docs[0]?.status).toBe('rejected');
    expect(await service.decide(new Types.ObjectId().toString(), 'reject', hoa)).toBe('missing');
  });
});
