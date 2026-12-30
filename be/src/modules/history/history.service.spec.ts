import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { Types } from 'mongoose';
import { UserRole } from '../../common/enums/user-role.enum';
import { HistoryService } from './history.service';

/** Chuỗi query giả: find().select().sort().limit().lean() đều trả về `rows`. */
function chain(rows: unknown[]) {
  const self = {
    select: () => self,
    sort: () => self,
    limit: () => self,
    lean: () => Promise.resolve(rows),
  };
  return self;
}
/** countDocuments = số dòng giả; aggregate (đếm mốc nhiều dòng/document) trả `aggregated`. */
function model(rows: unknown[] = [], aggregated: unknown[] = []) {
  return {
    find: jest.fn(() => chain(rows)),
    countDocuments: jest.fn(() => ({ exec: () => Promise.resolve(rows.length) })),
    aggregate: jest.fn(() => ({ exec: () => Promise.resolve(aggregated) })),
  };
}

const user = (role: UserRole) => ({ userId: new Types.ObjectId().toHexString(), email: 'a@b.c', role, mustChangePassword: false });

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- bộ dựng test
function build(data: Partial<Record<'activity' | 'movement' | 'receipt' | 'bin' | 'shipEvent' | 'shipment' | 'returns' | 'plan' | 'packaging' | 'login' | 'user' | 'order', unknown[]>> = {}, groupId?: Types.ObjectId) {
  const m = (k: keyof typeof data) => model(data[k] ?? []);
  const models = {
    activity: m('activity'), movement: m('movement'), receipt: m('receipt'), bin: m('bin'), shipEvent: m('shipEvent'),
    shipment: m('shipment'), returns: m('returns'), plan: m('plan'), packaging: m('packaging'), login: m('login'),
    user: m('user'), order: m('order'),
    group: { findOne: jest.fn(() => ({ select: () => ({ lean: () => Promise.resolve(groupId ? { _id: groupId } : null) }) })) },
  };
  const service = new HistoryService(
    models.activity as never, models.movement as never, models.receipt as never, models.bin as never,
    models.shipEvent as never, models.shipment as never, models.returns as never, models.plan as never,
    models.packaging as never, models.login as never, models.user as never, models.order as never,
    models.group as never,
  );
  return { service, models };
}

describe('HistoryService (23/10/2026)', () => {
  it('vai trò chỉ xem loại được phép: đóng gói hỏi lịch sử vận chuyển → 403', async () => {
    const { service } = build();
    await expect(service.list(user(UserRole.PACKAGING_STAFF), { category: 'shipping' })).rejects.toBeInstanceOf(ForbiddenException);
    expect(service.allowedCategories(UserRole.SHIPPING_COORDINATOR)).toEqual(['orders', 'shipping', 'returns']);
    expect(service.allowedCategories(UserRole.STORE_OWNER)).not.toContain('auth');
  });

  it('gộp nhiều nguồn, mới → cũ, cắt theo limit, trả con trỏ trang sau và tên người làm', async () => {
    const packer = new Types.ObjectId();
    const bin = new Types.ObjectId();
    const now = Date.now();
    const { service } = build({
      movement: [
        { _id: new Types.ObjectId(), type: 'pick', delta: -2, quantity_before: 5, quantity_after: 3, seller_sku: 'AOPOLO-010-DEN-L', master_sku: null, bin_location_id: bin, assignment_id: new Types.ObjectId(), ref_type: 'order_group', ref_id: 'g1', actor_id: String(packer), created_at: new Date(now - 1000), reason_code: null, note: null },
      ],
      activity: [
        { _id: new Types.ObjectId(), occurred_at: new Date(now - 500), category: 'orders', action: 'order_group.status_changed', summary: 'Nhóm đơn …x: Đang lấy hàng → Đã lấy xong', actor_id: null, order_group_id: null, entity_type: 'order_group', entity_id: null, entity_code: null, from_status: 'picking', to_status: 'picked', skus: [], quantity: null, note: null },
        { _id: new Types.ObjectId(), occurred_at: new Date(now - 3000), category: 'orders', action: 'order.seller_canceled', summary: 'Người bán hủy đơn', actor_id: 'system', order_group_id: null, entity_type: 'order', entity_id: null, entity_code: null, from_status: null, to_status: null, skus: [], quantity: null, note: null },
      ],
      bin: [{ _id: bin, bin_code: 'KA-D1-T01-T01-1' }],
      user: [{ _id: packer, name: 'Hải Phượng', role: UserRole.WAREHOUSE_STAFF }],
    });
    const res = await service.list(user(UserRole.ADMIN), { limit: 2 });
    expect(res.items.map((i) => i.action)).toEqual(['order_group.status_changed', 'stock.pick']);
    expect(res.nextBefore).toBe(res.items[1]?.occurredAt.toISOString());
    expect(res.items[1]).toMatchObject({
      category: 'picking',
      summary: 'Lấy 2 AOPOLO-010-DEN-L từ ô KA-D1-T01-T01-1 cho nhóm đơn',
      actor: { name: 'Hải Phượng', role: 'Nhân viên kho' },
    });
  });

  it('phân trang theo số trang: trang 2 cắt đúng đoạn, total cộng countDocuments + aggregate mọi nguồn', async () => {
    const now = Date.now();
    const act = (i: number) => ({
      _id: new Types.ObjectId(), occurred_at: new Date(now - i * 1000), category: 'orders', action: `a${String(i)}`, summary: `s${String(i)}`,
      actor_id: null, order_group_id: null, entity_type: 'order_group', entity_id: null, entity_code: null, from_status: null, to_status: null, skus: [], quantity: null, note: null,
    });
    const { service, models } = build({ activity: [1, 2, 3, 4, 5].map(act) });
    models.plan.aggregate.mockReturnValue({ exec: () => Promise.resolve([{ n: 7 }]) });
    const res = await service.list(user(UserRole.ADMIN), { page: 2, limit: 2 });
    expect(res.items.map((i) => i.action)).toEqual(['a3', 'a4']);
    expect(res).toMatchObject({ page: 2, limit: 2, total: 12 });
    // Đếm dùng đúng bộ lọc của truy vấn lấy dòng.
    expect(models.activity.countDocuments.mock.calls[0]).toEqual(models.activity.find.mock.calls[0]);
    const filter = (models.activity.countDocuments.mock.calls[0] as unknown[] | undefined)?.[0];
    expect(filter).toMatchObject({ category: { $in: expect.arrayContaining(['orders', 'auth']) as unknown } });
  });

  it('trang quá sâu (page × limit > 5.000) → 400, không chạy truy vấn', async () => {
    const { service, models } = build();
    await expect(service.list(user(UserRole.ADMIN), { page: 51, limit: 100 })).rejects.toBeInstanceOf(BadRequestException);
    expect(models.activity.find).not.toHaveBeenCalled();
  });

  it('nhân viên kho chỉ thấy thao tác của chính mình, dù gửi lên người khác; Admin vẫn xem được mọi người', async () => {
    const now = Date.now();
    const me = user(UserRole.WAREHOUSE_STAFF);
    const other = new Types.ObjectId().toHexString();
    const act = (actor: string, i: number) => ({
      _id: new Types.ObjectId(), occurred_at: new Date(now - i * 1000), category: 'picking', action: `a${String(i)}`, summary: 's', actor_id: actor,
      order_group_id: null, entity_type: 'order_group', entity_id: null, entity_code: null, from_status: null, to_status: null, skus: [], quantity: null, note: null,
    });
    const rows = { activity: [act(me.userId, 1), act(other, 2)] };
    for (const query of [{}, { actor_id: other }]) {
      const { service, models } = build(rows);
      expect((await service.list(me, query)).items.map((i) => i.action)).toEqual(['a1']);
      for (const source of [models.activity, models.movement, models.packaging]) {
        for (const read of [source.find, source.countDocuments]) {
          expect((read.mock.calls[0] as unknown[] | undefined)?.[0]).toMatchObject({ actor_id: me.userId });
        }
      }
    }
    const { service } = build(rows);
    expect((await service.list(user(UserRole.ADMIN), {})).items).toHaveLength(2);
  });

  it('nhân viên đóng gói: chỉ thao tác của mình; không mở được dòng thời gian nhóm giao cho người đóng khác', async () => {
    const me = user(UserRole.PACKAGING_STAFF);
    const other = new Types.ObjectId();
    const gid = new Types.ObjectId();
    const rows = { activity: [{ _id: new Types.ObjectId(), occurred_at: new Date(), category: 'packing', action: 'x', summary: 's', actor_id: String(other), order_group_id: gid, skus: [] }] };
    const listed = build(rows);
    expect((await listed.service.list(me, { actor_id: String(other) })).items).toEqual([]);
    const open = (packer: Types.ObjectId | null): Promise<unknown> => {
      const { service, models } = build(rows);
      Object.assign(models.plan, { findOne: () => ({ select: () => ({ lean: () => Promise.resolve({ assigned_packer_id: packer }) }) }) });
      return service.timeline(gid.toHexString(), me);
    };
    await expect(open(other)).rejects.toMatchObject({ errorCode: 'ORD_GROUP_NOT_ASSIGNED_TO_YOU' });
    await expect(open(new Types.ObjectId(me.userId))).resolves.toMatchObject({ orderGroupId: gid.toHexString() });
    await expect(open(null)).resolves.toMatchObject({ orderGroupId: gid.toHexString() });
  });

  it('dòng thời gian: nhân viên kho không mở được nhóm giao cho người khác', async () => {
    const gid = new Types.ObjectId();
    const me = user(UserRole.WAREHOUSE_STAFF);
    const open = (staff: string, role = me): Promise<unknown> => {
      const { service, models } = build({ activity: [{ _id: new Types.ObjectId(), occurred_at: new Date(), category: 'picking', action: 'x', summary: 's', actor_id: staff, order_group_id: gid, skus: [] }] });
      models.group.findOne.mockReturnValue({ select: () => ({ lean: () => Promise.resolve({ _id: gid, assigned_staff_id: new Types.ObjectId(staff), fulfillment_status: 'picking' } as never) }) });
      return service.timeline(gid.toHexString(), role);
    };
    const other = new Types.ObjectId().toHexString();
    await expect(open(other)).rejects.toMatchObject({ errorCode: 'ORD_GROUP_NOT_ASSIGNED_TO_YOU' });
    await expect(open(me.userId)).resolves.toMatchObject({ orderGroupId: gid.toHexString() });
    await expect(open(other, user(UserRole.ADMIN))).resolves.toMatchObject({ orderGroupId: gid.toHexString() });
  });

  it('vận chuyển: câu mô tả có hãng, dịch vụ, mã vận đơn và người nhận', async () => {
    const gid = new Types.ObjectId();
    const sid = new Types.ObjectId();
    const { service } = build({
      shipEvent: [{ _id: new Types.ObjectId(), shipment_id: sid, order_group_id: gid, event_type: 'start_delivery', status_from: null, status_to: 'awaiting_pickup', attempt_no: 1, actor_id: 'system', reason_code: null, note: null, occurred_at: new Date(), source: null, carrier_status: null }],
      shipment: [{ _id: sid, shipment_code: 'SHP-1', carrier_name: 'GHN', service_name: 'Hàng nhẹ', tracking_code: 'GHN123', trip_code: null, parcel_count: 1, estimated_cost_vnd: 22000 }],
      order: [{ consolidated_group_id: gid, recipient: { full_name: 'Nguyễn Văn A', phone: '0912345678', address_line1: '12 Lê Lợi', ward_name: 'Phường Bến Nghé', province_name: 'Hồ Chí Minh' } }],
    });
    const res = await service.list(user(UserRole.SHIPPING_COORDINATOR), { category: 'shipping' });
    expect(res.items[0]?.summary).toBe('Bắt đầu giao SHP-1 qua GHN · Hàng nhẹ → Nguyễn Văn A (12 Lê Lợi, Phường Bến Nghé, Hồ Chí Minh) — mã GHN123');
    expect(res.items[0]?.details).toMatchObject({ trackingCode: 'GHN123', recipientPhone: '0912345678', costVnd: 22000 });
    expect(res.items[0]?.actor).toEqual({ id: 'system', name: 'Hệ thống', role: null });
  });

  it('dòng thời gian 1 nhóm: cũ → mới, có đơn về + niêm phong kiện', async () => {
    const gid = new Types.ObjectId();
    const t0 = new Date('2026-10-22T01:00:00Z');
    const { service, models } = build({
      order: [{ _id: new Types.ObjectId(), platform: 'aurelle', platform_order_id: '720000001', items: [{ sku: 'AOPOLO-010-DEN-L', quantity: 1 }, { sku: 'SHORT-007-DEN-L', quantity: 1 }, { sku: 'AOPOLO-010-DEN-L', quantity: 1 }], created_at: t0, consolidated_group_id: gid, origin: 'marketplace' }],
      plan: [{
        _id: new Types.ObjectId(), order_group_id: gid, revision: 1, source: 'solver', item_profiles: [{ sku: 'AOPOLO-010-DEN-L' }], activity: [],
        parcels: [{ parcel_no: 1, platform_order_id: '720000001', box: { code: 'BOX-S' }, sealed_by: null, sealed_at: new Date('2026-10-22T03:00:00Z'), actual_weight_kg: 0.4, estimated_weight_g: 400 }],
        created_at: new Date('2026-10-22T02:00:00Z'),
      }],
    }, gid);
    const res = await service.timeline(gid.toHexString());
    expect(res.items.map((i) => i.action)).toEqual(['order.received', 'packing.plan_generated', 'packing.parcel_sealed']);
    // Đơn sàn lưu mỗi đơn vị 1 dòng → gộp mã trùng.
    expect(res.items[0]?.summary).toBe('Đơn 720000001 từ AURELLE về hệ thống: AOPOLO-010-DEN-L ×2, SHORT-007-DEN-L ×1');
    expect(res.items[0]?.headline).toBe('Đơn 720000001 từ AURELLE về hệ thống');
    expect(res.items[0]?.lines).toEqual([{ sku: 'AOPOLO-010-DEN-L', quantity: 2 }, { sku: 'SHORT-007-DEN-L', quantity: 1 }]);
    expect(res.items[2]?.summary).toBe('Niêm phong kiện 1: thùng BOX-S, 0,4 kg — đơn 720000001');
    await expect(service.timeline('ng-261022-a2b3c4d5e6')).resolves.toEqual(res);
    expect(models.group.findOne).toHaveBeenCalledWith({ group_code: 'NG-261022-A2B3C4D5E6' });
  });

  it('đăng nhập thất bại: lý do bằng tiếng Việt, IP và thiết bị tách riêng, không lộ mã lỗi hay User-Agent thô', async () => {
    const { service } = build({
      login: [{
        _id: new Types.ObjectId(), created_at: new Date(), success: false, failure_reason: 'invalid_credentials',
        email_attempted: 'warehouse@optipackai.com', ip_address: '172.68.211.154', user_id: null,
        user_agent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36 Edg/159.0.0.0',
      }],
    });
    const res = await service.list(user(UserRole.ADMIN), { category: 'auth' });
    const item = res.items[0];
    expect(item?.summary).toBe('Đăng nhập thất bại: sai email hoặc mật khẩu — warehouse@optipackai.com');
    expect(item?.summary).not.toContain('invalid_credentials');
    expect(item?.details).toEqual({ email: 'warehouse@optipackai.com', ip: '172.68.211.154', device: 'Edge trên Windows' });
  });
});
