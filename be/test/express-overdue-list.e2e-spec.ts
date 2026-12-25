import mongoose, { Types } from 'mongoose';
import { DashboardService } from '../src/modules/dashboard/dashboard.service';
import { GroupFulfillmentStatus as G } from '../src/modules/order-groups/enums/group-fulfillment-status.enum';
import { OrderGroupsService } from '../src/modules/order-groups/order-groups.service';
import { OrderGroup, OrderGroupSchema } from '../src/modules/order-groups/schemas/order-group.schema';
import { Order, OrderSchema } from '../src/modules/orders/schemas/order.schema';

/** "Hỏa tốc quá hạn": số ở Tổng quan và danh sách nhóm đơn phải là cùng một tập nhóm (Mongo thật). */
describe('Danh sách hỏa tốc quá hạn khớp số ở Tổng quan (e2e)', () => {
  const conn = mongoose.createConnection(process.env.MONGODB_URI ?? '');
  const groupModel = conn.model(OrderGroup.name, OrderGroupSchema);
  const orderModel = conn.model(Order.name, OrderSchema);
  const x = {} as never;
  const none = { countDocuments: () => ({ exec: () => Promise.resolve(0) }) } as never;
  const groups = new OrderGroupsService(groupModel as never, orderModel as never, x, x, x, x, x, x, x, x, x, x, x, x);
  const dashboard = new DashboardService(none, groupModel as never, none, none, none, none, none, none, x, x);

  const HOUR = 3_600_000;
  const past = new Date(Date.now() - HOUR);
  const soon = new Date(Date.now() + 40 * 60_000);
  const future = new Date(Date.now() + 5 * HOUR);
  const ids = new Map<string, Types.ObjectId>();

  beforeAll(async () => {
    await conn.asPromise();
    await conn.dropDatabase();
    const rows: [string, Record<string, unknown>][] = [
      ['đang lấy, cờ bật', { fulfillment_status: G.PICKING, packaging_deadline: past, is_overdue: true }],
      ['vừa quá hạn, cron chưa chạy', { fulfillment_status: G.AWAITING_PACKAGING, packaging_deadline: past }],
      ['quá hạn, Lazada', { platform: 'lazada', fulfillment_status: G.PICKED, packaging_deadline: past, is_overdue: true }],
      ['quá hạn, nhóm mẫu', { fulfillment_status: G.PICKING, packaging_deadline: past, is_overdue: true, is_demo: true }],
      ['từng trễ, đã đóng', { fulfillment_status: G.PACKED, packaging_deadline: past, is_overdue: true }],
      ['từng trễ, đã giao', { fulfillment_status: G.DELIVERED, packaging_deadline: past, is_overdue: true }],
      ['từng trễ, đã hủy', { fulfillment_status: G.CANCELED, packaging_deadline: past, is_overdue: true }],
      ['đóng đúng hạn, giao trễ', { fulfillment_status: G.SHIPPED, packaging_deadline: future, is_overdue: true }],
      ['chưa tới hạn', { fulfillment_status: G.PICKING, packaging_deadline: future }],
      ['sắp hạn', { fulfillment_status: G.PICKING, packaging_deadline: soon }],
      ['sắp hạn, nhóm mẫu', { fulfillment_status: G.PICKING, packaging_deadline: soon, is_demo: true }],
      ['sắp hạn nhưng đã đóng', { fulfillment_status: G.PACKED, packaging_deadline: soon }],
      ['nhóm thường', { order_priority: 'normal', fulfillment_status: G.PICKING, packaging_deadline: null }],
    ];
    await conn.collection('order_groups').insertMany(rows.map(([name, over], i) => {
      const _id = new Types.ObjectId();
      ids.set(name, _id);
      return {
        _id, platform: 'aurelle', order_priority: 'express', is_overdue: false, group_code: `NG-261225-00000000A${String(i)}`,
        recipient_key: `e2e-${String(i)}`, created_at: new Date(Date.now() - i * 60_000), ...over,
      };
    }));
  });
  afterAll(async () => {
    await conn.close();
  });

  const names = async (filter: Parameters<OrderGroupsService['listOrderGroups']>[0]): Promise<string[]> => {
    const rows = await groups.listOrderGroups(filter);
    return rows.map((row) => [...ids].find(([, id]) => id.equals(row._id))?.[0] ?? '?').sort();
  };
  const OVERDUE = ['quá hạn, Lazada', 'quá hạn, nhóm mẫu', 'vừa quá hạn, cron chưa chạy', 'đang lấy, cờ bật'].sort();

  it('true: chỉ nhóm quá hạn đóng gói và chưa đóng xong, không cần đợi cron', async () => {
    expect(await names({ isOverdue: true })).toEqual(OVERDUE);
  });

  it('false: đúng phần còn lại, gồm nhóm thường và nhóm không có hạn', async () => {
    expect(await names({ isOverdue: false })).toEqual([...ids.keys()].filter((name) => !OVERDUE.includes(name)).sort());
  });

  it('sắp hạn: còn tối đa 60 phút và chưa đóng xong, không lẫn nhóm quá hạn', async () => {
    const list = ['sắp hạn', 'sắp hạn, nhóm mẫu'];
    expect(await names({ isDueSoon: true })).toEqual(list);
    expect(await names({ isDueSoon: false })).toEqual([...ids.keys()].filter((name) => !list.includes(name)).sort());
    expect(await names({ isDueSoon: true, isOverdue: true })).toEqual([]);
    expect(await names({ isDueSoon: true, isOverdue: false, orderPriority: 'express' })).toEqual(list);
  });

  it('kèm bộ lọc khác thì phải thỏa cả hai', async () => {
    expect(await names({ isOverdue: true, fulfillmentStatus: G.DELIVERED })).toEqual([]);
    expect(await names({ isOverdue: true, orderPriority: 'normal' })).toEqual([]);
    expect(await names({ isOverdue: true, orderPriority: 'express', fulfillmentStatus: G.PICKED })).toEqual(['quá hạn, Lazada']);
    expect(await names({ isOverdue: true, q: 'NG-261225-00000000A1' })).toEqual(['vừa quá hạn, cron chưa chạy']);
    expect(await names({ isOverdue: true, q: 'NG-261225-00000000A5' })).toEqual([]);
  });

  it('số nhóm bằng đúng số ở Tổng quan, cả khi lọc theo sàn', async () => {
    const count = async (platform: string | null, key: 'expressOverdue' | 'expressDueSoon' = 'expressOverdue'): Promise<number> => {
      const queue = await (dashboard as unknown as { actionQueue: (now: Date, p: string | null, scope: object) => Promise<{ expressOverdue: number; expressDueSoon: number }> })
        .actionQueue(new Date(), platform, { $nin: [] });
      return queue[key];
    };
    expect(await names({ isOverdue: true, hideDemo: true })).toHaveLength(await count(null));
    expect(await count(null)).toBe(3);
    expect(await names({ isOverdue: true, hideDemo: true, platform: 'aurelle' as never })).toHaveLength(await count('aurelle'));
    expect(await count('aurelle')).toBe(2);
    expect(await names({ isDueSoon: true, hideDemo: true })).toHaveLength(await count(null, 'expressDueSoon'));
    expect(await count(null, 'expressDueSoon')).toBe(1);
  });
});
