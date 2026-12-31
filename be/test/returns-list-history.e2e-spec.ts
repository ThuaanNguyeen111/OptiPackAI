import mongoose, { Types } from 'mongoose';
import { UserRole } from '../src/common/enums/user-role.enum';
import { ActivityLog, ActivityLogSchema } from '../src/modules/activity-log/schemas/activity-log.schema';
import { HistoryService } from '../src/modules/history/history.service';
import { OrderGroup, OrderGroupSchema } from '../src/modules/order-groups/schemas/order-group.schema';
import { Order, OrderSchema } from '../src/modules/orders/schemas/order.schema';
import { ReturnDetailService } from '../src/modules/shipments/return-detail.service';
import { ReturnsController } from '../src/modules/shipments/returns.controller';
import { ReturnsService } from '../src/modules/shipments/returns.service';
import { ReturnRequest, ReturnRequestSchema } from '../src/modules/shipments/schemas/return-request.schema';
import { Shipment, ShipmentSchema } from '../src/modules/shipments/schemas/shipment.schema';
import { User, UserSchema } from '../src/modules/users/schemas/user.schema';
import { BinLocation, BinLocationSchema } from '../src/modules/warehouse/schemas/bin-location.schema';

/** Trang Trả hàng và Lịch sử: số từng tab, ô tìm, giờ và tên người làm (Mongo thật). */
describe('Danh sách phiếu trả và lịch sử (e2e)', () => {
  const conn = mongoose.createConnection(process.env.MONGODB_URI ?? '');
  const m = {
    order: conn.model(Order.name, OrderSchema), group: conn.model(OrderGroup.name, OrderGroupSchema),
    rma: conn.model(ReturnRequest.name, ReturnRequestSchema), activity: conn.model(ActivityLog.name, ActivityLogSchema),
    shipment: conn.model(Shipment.name, ShipmentSchema), bin: conn.model(BinLocation.name, BinLocationSchema), user: conn.model(User.name, UserSchema),
  };
  const x = {} as never;
  const groups = {
    getGroupCodes: async (ids: unknown[]) => new Map((await m.group.find({ _id: { $in: ids.filter(Boolean) } }).lean()).map((g) => [String(g._id), g.group_code ?? ''])),
    getStaffNames: async (ids: Types.ObjectId[]) => new Map((await m.user.find({ _id: { $in: ids } }).lean()).map((u) => [String(u._id), u.name])),
  };
  const returns = new ReturnsService(m.rma as never, m.shipment as never, groups as never, x, conn, x, x, m.order as never, m.group as never, x);
  const details = new ReturnDetailService(m.order as never, m.activity as never, m.shipment as never, m.bin as never, groups as never);
  const costs = { costsFor: () => Promise.resolve(new Map()) };
  const controller = new ReturnsController(returns, groups as never, costs as never, details, { parcelsOf: () => Promise.resolve(new Map()), newOrderOf: () => Promise.resolve(null) } as never);
  const empty = { find: () => { const q = { sort: () => q, limit: () => q, select: () => q, lean: () => Promise.resolve([]) }; return q; }, countDocuments: () => ({ exec: () => Promise.resolve(0) }), aggregate: () => ({ exec: () => Promise.resolve([]) }) } as never;
  const history = new HistoryService(m.activity as never, empty, empty, m.bin as never, empty, m.shipment as never, m.rma as never, empty, empty, empty, m.user as never, m.order as never, m.group as never);

  const as = (role: UserRole) => ({ userId: String(new Types.ObjectId()), email: 'a@b.c', role, mustChangePassword: false });
  const admin = as(UserRole.ADMIN);
  const kho = as(UserRole.WAREHOUSE_STAFF);
  const [chu, nv, order1, order2, group1, group2, group3, bin] = Array.from({ length: 8 }, () => new Types.ObjectId()) as [Types.ObjectId, Types.ObjectId, Types.ObjectId, Types.ObjectId, Types.ObjectId, Types.ObjectId, Types.ObjectId, Types.ObjectId];
  const ids = { mo: new Types.ObjectId(), dong: new Types.ObjectId(), doiLoi: new Types.ObjectId(), cu: new Types.ObjectId(), giaoHong: new Types.ObjectId(), doiXong: new Types.ObjectId() };
  const at = (h: number) => new Date(Date.now() - h * 3_600_000);

  beforeAll(async () => {
    await conn.asPromise();
    await conn.dropDatabase();
    const now = { created_at: at(100), updated_at: at(1) };
    const item = (sku: string, name: string) => ({ sku, name, variation: 'Đen, M', quantity: 1, unit_price: 200000, status: 'delivered' });
    await conn.collection('orders').insertMany([
      { _id: order1, platform: 'aurelle', platform_order_id: 'KA-1', consolidated_group_id: group1, items: [item('AO-1', 'Áo thun đen')] },
      { _id: order2, platform: 'chophien', platform_order_id: '991', platform_order_number: 'CP-2', consolidated_group_id: group2, items: [item('QUAN-2', 'Quần jean')] },
    ]);
    await conn.collection('order_groups').insertMany([[group1, 'NG-261225-AAAAAAAAAA'], [group2, 'NG-261225-BBBBBBBBBB'], [group3, 'NG-261225-CCCCCCCCCC']].map(([_id, group_code], i) => ({ _id: _id as Types.ObjectId, group_code, platform: 'aurelle', recipient_key: String(i) })));
    await conn.collection('users').insertMany([{ _id: chu, name: 'Mỹ Thuận', email: 'c@x', role: UserRole.STORE_OWNER }, { _id: nv, name: 'Văn Kho', email: 'k@x', role: UserRole.WAREHOUSE_STAFF }]);
    await conn.collection('bin_locations').insertOne({ _id: bin, bin_code: 'KA-01' });
    const base = { platform: 'aurelle', shop_id: 's', source: 'marketplace', exchange_items: [], replacement_status: 'none', inspection: [], packaging_inspection: [], created_by: 'aurelle:ret_1', decided_by: null, received_by: null, inspected_by: null, closed_at: null, __v: 0, ...now };
    const it = (seller_sku: string) => [{ seller_sku, quantity: 1, reason_code: 'defective' }];
    await conn.collection('return_requests').insertMany([
      { ...base, _id: ids.mo, rma_code: 'RMA-MO', order_group_id: group1, source_order_id: order1, type: 'return_refund', status: 'requested', items: it('AO-1'), created_at: at(50) },
      { ...base, _id: ids.dong, rma_code: 'RMA-DONG', order_group_id: group2, source_order_id: order2, platform: 'chophien', type: 'return_refund', status: 'closed', items: it('QUAN-2'), decided_by: String(chu), received_by: String(nv), inspected_by: String(nv), closed_at: at(2), box_state: 'own_damaged', inspection: [{ seller_sku: 'QUAN-2', quantity: 1, result: 'restock', bin_location_id: bin }], created_at: at(10) },
      { ...base, _id: ids.doiLoi, rma_code: 'RMA-DOILOI', order_group_id: group1, source_order_id: null, type: 'exchange', status: 'closed', replacement_status: 'failed', items: it('AO-1'), created_at: at(60) },
      // Phiếu có trước sổ hoạt động, và phiếu bị hủy sau khi đã duyệt.
      { ...base, _id: ids.cu, rma_code: 'RMA-CU', order_group_id: group1, source_order_id: null, source: 'simulated', type: 'return_refund', status: 'received', items: it('AO-1'), created_by: String(chu), decided_by: String(chu), received_by: String(nv), created_at: at(90) },
      { ...base, _id: ids.giaoHong, rma_code: 'RMA-GH', order_group_id: group1, source_order_id: null, source: 'failed_delivery', type: 'failed_delivery', status: 'received', items: it('AO-1'), created_by: String(nv), received_by: String(nv), created_at: at(5) },
      { ...base, _id: ids.doiXong, rma_code: 'RMA-DOI', order_group_id: group2, source_order_id: order2, type: 'exchange', status: 'closed', replacement_status: 'created', replacement_group_id: group3, items: it('QUAN-2'), decided_by: String(chu), received_by: String(nv), inspected_by: String(nv), closed_at: at(20), created_at: at(95) },
    ]);
    const log = (to_status: string, h: number, actor: Types.ObjectId) => ({ occurred_at: at(h), category: 'returns', action: `return.${to_status}`, summary: `Phiếu trả RMA-DONG: ${to_status}`, actor_id: String(actor), order_group_id: group2, entity_type: 'return_request', entity_id: ids.dong, entity_code: 'RMA-DONG', to_status, skus: ['QUAN-2'], quantity: 1, photo_urls: [] });
    await conn.collection('activity_logs').insertMany([
      log('awaiting_receipt', 8, chu), log('received', 4, nv), log('closed', 2, nv),
      { ...log('', 1, chu), action: 'return.shipping_fee_updated', summary: 'Phiếu trả RMA-DONG: cập nhật phí ship chuyến về', to_status: null, amounts: { from_vnd: null, to_vnd: 28000 } },
    ]);
    await conn.collection('shipments').insertOne({ order_group_id: group3, shipment_code: 'S3', direction: 'forward', status: 'in_transit', picked_up_at: at(12) });
  });
  afterAll(async () => { await conn.close(); });

  const list = async (q: object, user = admin): Promise<{ codes: string[]; res: Awaited<ReturnType<ReturnsController['list']>> }> => {
    const res = await controller.list(q, user);
    return { codes: res.items.map((i) => String(i.rmaCode)), res };
  };

  it('số từng tab: mỗi phiếu đúng 1 nhóm, không đổi theo tab đang mở', async () => {
    const { res } = await list({ tab: 'warehouse', sort: 'newest' });
    expect(res.items.map((i) => i.rmaCode)).toEqual(['RMA-GH', 'RMA-CU']);
    expect(res.total).toBe(2);
    expect(res.counts.all).toBe(6);
    expect(res.counts.byTab).toEqual({ need_action: 2, warehouse: 2, done: 2 });
    expect(res.counts.byStatus).toMatchObject({ requested: 1, received: 2, closed: 3, rejected: 0 });
  });

  it('xếp theo việc cần làm, phân trang không lặp không sót', async () => {
    const all = (await list({ sort: 'work_first' })).codes;
    expect(all).toEqual(['RMA-MO', 'RMA-DOILOI', 'RMA-GH', 'RMA-CU', 'RMA-DONG', 'RMA-DOI']);
    const pages = [await list({ sort: 'work_first', limit: 4 }), await list({ sort: 'work_first', limit: 4, page: 2 })];
    expect(pages.flatMap((p) => p.codes)).toEqual(all);
  });

  it('tìm theo tên không dấu, mã đơn, mã nhóm, mã phiếu; số tab theo kết quả tìm', async () => {
    const quan = await list({ q: 'quan jean', sort: 'newest' });
    expect(quan.codes).toEqual(['RMA-DONG', 'RMA-DOI']);
    expect(quan.res.counts.byTab).toEqual({ need_action: 0, warehouse: 0, done: 2 });
    expect((await list({ q: 'cp-2', sort: 'newest' })).codes).toEqual(['RMA-DONG', 'RMA-DOI']);
    expect((await list({ q: 'NG-261225-BBBBBBBBBB', status: 'closed', sort: 'newest' })).codes).toEqual(['RMA-DONG', 'RMA-DOI']);
    expect((await list({ q: 'rma-mo' })).codes).toEqual(['RMA-MO']);
    expect((await list({ q: 'không có' })).codes).toEqual([]);
  });

  it('nhân viên kho dùng được tab và tìm nhưng không thấy tiền lỗ', async () => {
    const { res } = await list({ q: 'ao thun', tab: 'warehouse' }, kho);
    expect(res.total).toBe(2);
    expect(res.totals).toBeUndefined();
    expect(res.items.some((i) => 'cost' in i)).toBe(false);
    await expect(controller.list({ sort: 'loss_desc' } as never, kho)).rejects.toThrow('Chỉ Admin');
  });

  const steps = (row: Record<string, unknown>) => (row.timeline as { step: string; at: Date | null; byName: string | null }[]).map((s) => [s.step, s.at !== null, s.byName]);

  it('mở phiếu: mã đơn, ai làm bước nào, tên người, mã ô', async () => {
    const row = await controller.get(String(ids.dong), kho);
    expect(row).toMatchObject({ orderCodes: ['CP-2'], tab: 'done', decidedByName: 'Mỹ Thuận', receivedByName: 'Văn Kho', inspectedByName: 'Văn Kho', createdByName: 'Khách' });
    expect((row.inspection as { binCode: string }[])[0]?.binCode).toBe('KA-01');
    expect(steps(row)).toEqual([['created', true, 'Khách'], ['approved', true, 'Mỹ Thuận'], ['received', true, 'Văn Kho'], ['inspected', true, 'Văn Kho']]);
  });

  it('phiếu cũ không có giờ thì để trống, không bịa; giao thất bại nhận lúc tạo; hàng đổi có giờ gửi', async () => {
    expect(steps(await controller.get(String(ids.cu), admin))).toEqual([['created', true, 'Mỹ Thuận'], ['approved', false, 'Mỹ Thuận'], ['received', false, 'Văn Kho']]);
    expect(steps(await controller.get(String(ids.giaoHong), admin))).toEqual([['created', true, 'Văn Kho'], ['received', true, 'Văn Kho']]);
    expect(steps(await controller.get(String(ids.doiXong), admin)).at(-1)).toEqual(['replacement_shipped', true, null]);
    expect(await controller.get(String(ids.cu), admin)).toMatchObject({ orderCodes: ['KA-1'] });
  });

  it('lịch sử: 1 ô tìm theo mã đơn, mã phiếu, mã nhóm hoặc SKU; có tên hàng và kết quả kiểm', async () => {
    const closed = (await history.list(admin, { q: 'CP-2', limit: 50 })).items.find((i) => i.action === 'return.closed');
    expect(closed).toMatchObject({
      orderGroupCode: 'NG-261225-BBBBBBBBBB',
      returnInfo: { rmaCode: 'RMA-DONG', orderCodes: ['CP-2'], boxState: 'own_damaged', items: [{ name: 'Quần jean', variation: 'Đen, M', quantity: 1 }], inspection: [{ sku: 'QUAN-2', quantity: 1, result: 'restock' }] },
    });
    const count = async (q: string, user = admin) => (await history.list(user, { q, limit: 50 })).total;
    const all = await count('CP-2');
    expect(await count('rma-dong')).toBe(all);
    expect(await count('ng-261225-bbbbbbbbbb')).toBe(all);
    expect(await count('quan-2')).toBe(all); // không khớp mã nào nên tìm theo SKU
    const dieuPhoi = as(UserRole.SHIPPING_COORDINATOR);
    expect(await count('CP-2', dieuPhoi)).toBe(all - 1); // không thấy dòng sửa tiền
    const approved = (await history.list(dieuPhoi, { q: 'CP-2', limit: 50 })).items.find((i) => i.action === 'return.awaiting_receipt');
    expect(approved?.returnInfo).toMatchObject({ inspection: null, boxState: null });
  });

  it('lịch sử: nhân viên kho chỉ thấy việc mình làm, dù lọc theo người khác', async () => {
    const vanKho = { ...kho, userId: String(nv) };
    for (const q of [{ q: 'CP-2' }, { q: 'CP-2', actor_id: String(chu) }]) {
      const res = await history.list(vanKho, { ...q, limit: 50 });
      expect(res.items.map((i) => i.action)).toEqual(['return.closed', 'return.received']);
      expect(res.total).toBe(2);
    }
    expect((await history.list(kho, { q: 'CP-2', limit: 50 })).total).toBe(0); // nhân viên kho khác
  });
});
