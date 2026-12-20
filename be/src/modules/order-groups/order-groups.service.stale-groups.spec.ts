import { Types } from 'mongoose';
import { GROUP_STATUSES_NEEDING_ACTIVE_ORDERS, OrderGroupsService } from './order-groups.service';
import { GroupFulfillmentStatus } from './enums/group-fulfillment-status.enum';

/** 20/12/2026 — nhóm "Đang lấy hàng" mà mọi đơn đã hủy / đã bị xoá phải được hủy đúng đường hủy đơn. */
describe('OrderGroupsService.cancelGroupsWithoutActiveOrders', () => {
  const a = new Types.ObjectId();
  const b = new Types.ObjectId();
  const c = new Types.ObjectId();

  function build(candidates: Types.ObjectId[], activeGroupIds: Types.ObjectId[], failId?: Types.ObjectId) {
    const findFilter: Record<string, unknown>[] = [];
    const distinctFilter: Record<string, unknown>[] = [];
    const handle = jest.fn((id: string) => (id === failId?.toString() ? Promise.reject(new Error('lỗi')) : Promise.resolve()));
    const fake = {
      orderGroupModel: {
        find: (filter: Record<string, unknown>) => {
          findFilter.push(filter);
          const chain = { select: () => chain, sort: () => chain, lean: () => Promise.resolve(candidates.map((_id) => ({ _id }))) };
          return chain;
        },
      },
      orderModel: {
        distinct: (_field: string, filter: Record<string, unknown>) => {
          distinctFilter.push(filter);
          return Promise.resolve(activeGroupIds);
        },
      },
      handleOrderBecameUnfulfillable: handle,
      logger: { error: jest.fn() },
    };
    const run = (limit?: number) =>
      OrderGroupsService.prototype.cancelGroupsWithoutActiveOrders.call(fake as unknown as OrderGroupsService, limit);
    return { run, handle, findFilter, distinctFilter };
  }

  it('chỉ hủy nhóm không còn đơn fulfill được (kể cả nhóm đã mất hết đơn)', async () => {
    const t = build([a, b, c], [b]);
    const res = await t.run();
    expect(res).toEqual({ groups: 2, failed: 0 });
    expect(t.handle.mock.calls.map((x) => x[0])).toEqual([a.toString(), c.toString()]);
  });

  it('chỉ xét các bước trước khi giao, bỏ nhóm mới tạo, đếm đơn ngoài trạng thái không đóng gói được', async () => {
    const t = build([a], [a]);
    await t.run();
    const f = t.findFilter[0] as { fulfillment_status: { $in: GroupFulfillmentStatus[] }; created_at: { $lt: Date } };
    expect(f.fulfillment_status.$in).toEqual(GROUP_STATUSES_NEEDING_ACTIVE_ORDERS);
    expect(f.fulfillment_status.$in).not.toContain(GroupFulfillmentStatus.SHIPPED);
    expect(f.fulfillment_status.$in).not.toContain(GroupFulfillmentStatus.CANCELED);
    expect(f.created_at.$lt.getTime()).toBeLessThan(Date.now() - 9 * 60 * 1000);
    expect(t.distinctFilter[0]).toHaveProperty('status.$nin');
    expect(t.handle).not.toHaveBeenCalled();
  });

  it('một nhóm lỗi không chặn nhóm khác, tôn trọng giới hạn', async () => {
    const t = build([a, b, c], [], a);
    expect(await t.run()).toEqual({ groups: 3, failed: 1 });
    const t2 = build([a, b, c], []);
    expect(await t2.run(1)).toEqual({ groups: 1, failed: 0 });
  });
});
