import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import mongoose, { Types } from 'mongoose';
import { ActivityLog, ActivityLogSchema } from '../src/modules/activity-log/schemas/activity-log.schema';
import { DashboardService } from '../src/modules/dashboard/dashboard.service';
import { GoodsCostService } from '../src/modules/dashboard/money/goods-cost.service';
import { MarketplaceSkuMapping, MarketplaceSkuMappingSchema } from '../src/modules/master-skus/schemas/marketplace-sku-mapping.schema';
import { PickEvent, PickEventSchema } from '../src/modules/order-groups/schemas/pick-event.schema';
import { StockLot, StockLotSchema } from '../src/modules/warehouse/schemas/stock-lot.schema';
import { MoneyService } from '../src/modules/dashboard/money/money.service';
import { OperationsService } from '../src/modules/dashboard/operations/operations.service';
import { ReportExportService } from '../src/modules/dashboard/report/report-export.service';
import { MarketplaceStatusOutbox, MarketplaceStatusOutboxSchema } from '../src/modules/marketplace-writeback/schemas/status-outbox.schema';
import { OrderGroup, OrderGroupSchema } from '../src/modules/order-groups/schemas/order-group.schema';
import { Order, OrderSchema } from '../src/modules/orders/schemas/order.schema';
import { PackagingBag, PackagingBagSchema } from '../src/modules/packaging/schemas/packaging-bag.schema';
import { PackagingMaterial, PackagingMaterialSchema } from '../src/modules/packaging-materials/schemas/packaging-material.schema';
import { PackagingMovement, PackagingMovementSchema } from '../src/modules/packaging-materials/schemas/packaging-movement.schema';
import { PackingFeedbackService } from '../src/modules/packing/packing-feedback.service';
import { PackingReportService } from '../src/modules/packing/packing-report.service';
import { PackingPlan, PackingPlanSchema } from '../src/modules/packing/schemas/packing-plan.schema';
import { ReturnCostService } from '../src/modules/shipments/return-cost.service';
import { ReturnRequest, ReturnRequestSchema } from '../src/modules/shipments/schemas/return-request.schema';
import { Shipment, ShipmentSchema } from '../src/modules/shipments/schemas/shipment.schema';
import { ShippingSettings, ShippingSettingsSchema } from '../src/modules/shipping/schemas/shipping-settings.schema';
import { StorefrontOrder, StorefrontOrderSchema } from '../src/modules/storefront/schemas/storefront.schema';
import { UserRole } from '../src/common/enums/user-role.enum';
import { User, UserSchema } from '../src/modules/users/schemas/user.schema';
import { InventoryMovement, InventoryMovementSchema } from '../src/modules/warehouse/schemas/inventory-movement.schema';
import { Warehouse, WarehouseSchema } from '../src/modules/warehouse/schemas/warehouse.schema';
import { SkuBinAssignment, SkuBinAssignmentSchema } from '../src/modules/warehouse/schemas/sku-bin-assignment.schema';

/** Số vận hành của Tổng quan và trang Báo cáo, trên MongoDB thật. */
describe('GET /dashboard/operations và /dashboard/bounds (e2e)', () => {
  const conn = mongoose.createConnection(process.env.MONGODB_URI ?? '');
  const m = (name: string, schema: mongoose.Schema): never => conn.model(name, schema) as never;
  const order = m(Order.name, OrderSchema);
  const group = m(OrderGroup.name, OrderGroupSchema);
  const shipment = m(Shipment.name, ShipmentSchema);
  const rma = m(ReturnRequest.name, ReturnRequestSchema);
  const plan = m(PackingPlan.name, PackingPlanSchema);
  const material = m(PackagingMaterial.name, PackagingMaterialSchema);
  const user = m(User.name, UserSchema);
  const report = new PackingReportService(plan, user, group);
  const stockMovement = m(InventoryMovement.name, InventoryMovementSchema);
  const goods = new GoodsCostService(m(PickEvent.name, PickEventSchema), stockMovement, group, m(StockLot.name, StockLotSchema), m(MarketplaceSkuMapping.name, MarketplaceSkuMappingSchema));
  const money = new MoneyService(order, group, shipment, rma, plan, new ReturnCostService(rma, shipment, plan, order, {} as never), goods);
  const ops = new OperationsService(
    order, group, plan, material, m(PackagingBag.name, PackagingBagSchema), m(PackagingMovement.name, PackagingMovementSchema),
    stockMovement, m(ActivityLog.name, ActivityLogSchema), m(StorefrontOrder.name, StorefrontOrderSchema),
    user, report, new PackingFeedbackService(plan), money, shipment,
  );
  const dashboard = new DashboardService(
    order, group, shipment, rma, plan, m(MarketplaceStatusOutbox.name, MarketplaceStatusOutboxSchema),
    m(SkuBinAssignment.name, SkuBinAssignmentSchema), material, report, money,
  );

  const settings = m(ShippingSettings.name, ShippingSettingsSchema);
  const warehouse = m(Warehouse.name, WarehouseSchema);
  const files = new ReportExportService(dashboard, money, ops, settings, warehouse, user);

  const FROM = '2026-12-19T17:00:00.000Z'; // 20/12, 0 giờ VN
  const TO = '2026-12-26T17:00:00.000Z';
  const NOW = new Date(TO);
  const at = (day: number, time: string): Date => new Date(`2026-12-${String(day)}T${time}:00+07:00`);
  const SIZE = { length_mm: 300, width_mm: 200, height_mm: 100 };
  const [an, binh] = [new Types.ObjectId(), new Types.ObjectId()];

  interface Seed { platform: string; number: string; created: Date; packed?: Date; delivered?: Date; box?: number; reused?: boolean; demo?: boolean; rejected?: boolean }
  async function seed(s: Seed): Promise<{ groupId: Types.ObjectId; planId: Types.ObjectId }> {
    const [groupId, orderId, planId] = [new Types.ObjectId(), new Types.ObjectId(), new Types.ObjectId()];
    const demo = s.demo ? { is_demo: true } : {};
    await conn.collection('order_groups').insertOne({ _id: groupId, platform: s.platform, fulfillment_status: s.delivered ? 'delivered' : 'packed', group_code: `NG-${s.number}`, recipient_key: s.number, created_at: s.created, ...demo });
    await conn.collection('orders').insertOne({
      _id: orderId, platform: s.platform, shop_id: 's', platform_order_id: s.number, platform_order_number: s.number, status: 'pending', origin: 'marketplace', total_amount: 230_000,
      payment_method: 'COD', items: [{ sku: 'AO', name: 'Áo', quantity: 1, unit_price: 200_000, status: 'pending', platform_order_item_id: s.number }], consolidated_group_id: groupId, created_at: s.created, ...demo,
    });
    if (!s.packed) return { groupId, planId };
    await conn.collection('packing_plans').insertOne({
      _id: planId, order_group_id: groupId, is_active: true, version: 1, status: 'packed', created_at: s.created, packing_started_at: new Date(s.packed.getTime() - 10 * 60_000), packed_at: s.packed, packed_by: binh, pack_mode: 'scan',
      adjustments: [], issues: [], orders: [{ order_id: orderId, status: 'ok', lower_bound_parcels: 1 }], ...(s.rejected ? { rejected_at: s.packed } : {}),
      parcels: [{
        parcel_no: 1, order_id: orderId, order_ids: [orderId], status: 'sealed', sealed_by: binh, sealed_at: s.packed, box: { code: 'BOX-M', name: 'Thùng M', kind: 'box', price_vnd: s.box ?? 5_000, outer_mm: SIZE, inner_mm: SIZE, tare_g: 100, max_load_g: 5_000 },
        materials: [{ type: 'paper', code: 'GIAY', name: 'Giấy chèn', unit: 'm', quantity: 2, weight_g: 10, cost_vnd: 400.5 }], materials_cost_vnd: 400.5, placements: [{ item_key: 'AO#1', sku: 'AO' }], weighings: [], reviews: [], seal_photo_urls: ['x'],
        // Kiện Lazada giữ dạng cũ: niêm phong trước khi ghi giá túi zip.
        ...(s.platform === 'aurelle' ? { zip_bags: [{ code: 'ZIP-S', name: 'Túi zip S', quantity: 1, cost_vnd: 1_600 }] } : {}),
      }],
    });
    const move = { packing_plan_id: planId, parcel_no: 1, type: 'consume', ref_type: 'order_group', ref_id: String(groupId), actor_id: String(binh), created_at: s.packed };
    await conn.collection('packaging_movements').insertMany([
      { ...move, material_code: 'BOX-M', condition: s.reused ? 'reused' : 'new', delta: -1, saving_vnd: s.reused ? 5_000 : 0 },
      { ...move, material_code: 'GIAY', condition: 'new', delta: -2, saving_vnd: 0 },
      { ...move, material_code: 'ZIP-S', condition: 'new', delta: -1, saving_vnd: 0 },
    ]);
    if (s.delivered) {
      await conn.collection('shipments').insertOne({
        shipment_code: `GH-${s.number}`, order_group_id: groupId, direction: 'forward', status: 'delivered', attempt_count: s.reused ? 2 : 1, carrier_code: s.reused ? 'ahamove' : 'ghn', carrier_name: s.reused ? 'Ahamove' : 'GHN', created_at: new Date(s.packed.getTime() + 30 * 60_000), delivered_at: s.delivered, estimated_cost_vnd: 30_000, carrier_parcels: [],
      });
    }
    return { groupId, planId };
  }
  const picked = (groupId: Types.ObjectId, actor: string, units: number, when: Date, type = 'pick'): Promise<unknown> =>
    conn.collection('inventory_movements').insertOne({ type, ref_type: 'order_group', ref_id: String(groupId), actor_id: actor, delta: type === 'pick' ? -units : units, seller_sku: 'AO', created_at: when });
  const started = (groupId: Types.ObjectId, when: Date, action = 'order_group.picking_started'): Promise<unknown> =>
    conn.collection('activity_logs').insertOne({ action, category: 'picking', order_group_id: groupId, occurred_at: when, entity_type: 'order_group' });

  beforeAll(async () => {
    await conn.asPromise();
    // Mongoose tự tạo index lúc khai báo model; chờ xong rồi mới xóa, và tạo lại để lần chạy nào cũng có đủ index.
    await Promise.all(Object.values(conn.models).map((x) => x.init()));
    await conn.dropDatabase();
    await Promise.all(Object.values(conn.models).map((x) => x.createIndexes()));
  });
  afterAll(async () => {
    await conn.close();
  });

  it('chưa có đơn nào: không có ngày đầu, mọi số trung bình là null, không phải 0', async () => {
    expect(await ops.firstOrderDay()).toBeNull();
    const r = await ops.report(FROM, TO, undefined, NOW);
    expect(r).toMatchObject({ completion: null, materials: [], staff: [], pickMinutes: null, packMinutes: null });
    expect(r.packing).toMatchObject({ parcels: 0, scanRate: null, sealPhotoRate: null, plans: 0 });
    expect(r.trend).toHaveLength(7);
  });

  describe('có đơn', () => {
    beforeAll(async () => {
      await conn.collection('users').insertMany([{ _id: an, name: 'An', email: 'an@test.vn', role: UserRole.ADMIN }, { _id: binh, name: 'Bình', email: 'binh@test.vn', role: UserRole.PACKAGING_STAFF }]);
      await conn.collection('packaging_materials').insertMany([{ code: 'BOX-M', name: 'Thùng M', kind: 'box' }, { code: 'GIAY', name: 'Giấy chèn', kind: 'cushioning' }]);
      await conn.collection('packaging_bags').insertOne({ code: 'ZIP-S', name: 'Túi zip S' });
      // Đơn mẫu và đơn đổi hàng cũ hơn đơn thật
      await conn.collection('orders').insertMany([
        { platform: 'aurelle', shop_id: 's', platform_order_id: 'M', is_demo: true, created_at: new Date('2026-08-01T00:00:00Z') },
        { platform: 'aurelle', shop_id: 's', platform_order_id: 'EXC', origin: 'replacement', created_at: new Date('2026-08-02T00:00:00Z') },
        { platform: 'aurelle', shop_id: 's', platform_order_id: 'DAU', status: 'canceled', created_at: new Date('2026-08-31T18:00:00Z'), items: [] },
      ]);
      const web = await seed({ platform: 'aurelle', number: 'KA-1', created: at(21, '09:00'), packed: at(21, '12:00'), delivered: at(22, '12:30') });
      await conn.collection('storefront_orders').insertOne({ order_number: 'KA-1', placed_at: at(21, '08:00') });
      const laz = await seed({ platform: 'lazada', number: 'LZ-1', created: at(21, '10:00'), packed: at(22, '12:00'), delivered: at(23, '12:30'), reused: true });
      await seed({ platform: 'aurelle', number: 'KA-MAU', created: at(21, '09:00'), packed: at(21, '12:00'), delivered: at(22, '12:00'), demo: true });
      await seed({ platform: 'tiki', number: 'TK-1', created: at(23, '10:00'), packed: at(23, '15:00'), rejected: true });
      // Website: lượt đầu bị hủy, lấy lại lúc 10:00. Lazada: An và Bình lấy chung.
      await started(web.groupId, at(21, '09:00'));
      await picked(web.groupId, String(an), 3, at(21, '09:20'));
      await picked(web.groupId, String(an), 3, at(21, '09:59'), 'pick_cancel');
      await started(web.groupId, at(21, '10:00'), 'order_group.pick_round_restarted');
      await picked(web.groupId, String(an), 3, at(21, '10:05'));
      await started(laz.groupId, at(22, '09:00'));
      await picked(laz.groupId, String(an), 2, at(22, '09:04'));
      await picked(laz.groupId, String(binh), 1, at(22, '09:15'));
    });

    it('ngày đầu: bỏ đơn mẫu và đơn đổi hàng, theo giờ Việt Nam', async () => {
      expect(await ops.firstOrderDay()).toBe('2026-09-01');
    });

    it('thời gian hoàn thành: website dùng giờ khách đặt, Lazada dùng giờ đơn về, bỏ nhóm mẫu', async () => {
      const web = await ops.report(FROM, TO, 'aurelle', NOW);
      expect(web.completion).toEqual({ orders: 1, placedToPacked: 240, packedToShipped: 30, shippedToDelivered: 1440 });
      const all = await ops.report(FROM, TO, undefined, NOW);
      expect(all.completion).toEqual({ orders: 2, placedToPacked: (240 + 1560) / 2, packedToShipped: 30, shippedToDelivered: 1440 });
    });

    it('vận chuyển: cộng các hãng, các ngày ra đúng số của Tổng quan, cả khi lọc sàn', async () => {
      for (const platform of [undefined, 'aurelle', 'lazada', 'tiki']) {
        const [r, s] = await Promise.all([ops.report(FROM, TO, platform, NOW), dashboard.summary(FROM, TO, platform, NOW)]);
        const sum = <T>(rows: T[], pick: (row: T) => number): number => rows.reduce((total, row) => total + pick(row), 0);
        for (const rows of [r.shipping.byCarrier, r.shipping.trend]) {
          expect(sum<{ shipments: number }>(rows, (x) => x.shipments)).toBe(s.delivery.shipmentsCreated);
          expect(sum<{ delivered: number }>(rows, (x) => x.delivered)).toBe(s.delivery.shipmentsDelivered);
          expect(sum<{ feeVnd: number }>(rows, (x) => x.feeVnd)).toBe(s.costs.shippingCostVnd);
        }
        expect(sum(r.shipping.trend, (x) => x.orders)).toBe(s.costs.ordersShipped);
      }
      const { shipping } = await ops.report(FROM, TO, undefined, NOW);
      expect(shipping.byCarrier).toEqual([
        { code: 'ahamove', name: 'Ahamove', shipments: 1, feeVnd: 30_000, delivered: 1, firstAttempts: 0, avgDeliveryHours: 24 },
        { code: 'ghn', name: 'GHN', shipments: 1, feeVnd: 30_000, delivered: 1, firstAttempts: 1, avgDeliveryHours: 24 },
      ]);
    });

    it('bao bì theo loại hàng lọc được theo sàn, cộng lại bằng tiền bao bì của sàn đó', async () => {
      const of = async (platform?: string): Promise<{ total: number; parcels: number }> => {
        const [r, s] = await Promise.all([ops.report(FROM, TO, platform, NOW), dashboard.summary(FROM, TO, platform, NOW)]);
        const total = r.byCategory.reduce((sum, c) => sum + c.packagingCostVnd, 0);
        expect(Math.abs(total - s.costs.packagingCostVnd)).toBeLessThanOrEqual(r.byCategory.length);
        return { total, parcels: r.byCategory.reduce((sum, c) => sum + c.parcels, 0) };
      };
      const [all, ...each] = await Promise.all([of(), of('aurelle'), of('lazada'), of('tiki')]);
      expect(each.every((x) => x.total > 0 && x.parcels === 1)).toBe(true);
      expect(all.parcels).toBe(3);
    });

    it('đơn gửi đi theo ngày: một vận đơn của nhóm gộp đếm đủ đơn, bỏ đơn hủy, cộng lại bằng Tổng quan', async () => {
      const groupId = new Types.ObjectId();
      await conn.collection('order_groups').insertOne({ _id: groupId, platform: 'aurelle', fulfillment_status: 'shipped', group_code: 'NG-GOP', recipient_key: 'GOP', created_at: at(24, '08:00') });
      await conn.collection('orders').insertMany(['pending', 'pending', 'pending', 'canceled'].map((status, i) => ({
        platform: 'aurelle', shop_id: 's', platform_order_id: `GOP-${String(i)}`, status, consolidated_group_id: groupId, items: [], created_at: at(24, '08:00'),
      })));
      await conn.collection('shipments').insertOne({ shipment_code: 'GH-GOP', order_group_id: groupId, direction: 'forward', status: 'in_transit', attempt_count: 1, carrier_code: 'ghn', carrier_name: 'GHN', estimated_cost_vnd: 20_000, carrier_parcels: [], created_at: at(24, '10:00') });
      try {
        const [r, s] = await Promise.all([ops.report(FROM, TO, undefined, NOW), dashboard.summary(FROM, TO, undefined, NOW)]);
        expect(r.shipping.trend.find((d) => d.date === '2026-12-24')).toMatchObject({ shipments: 1, orders: 3 });
        expect(r.shipping.trend.reduce((sum, d) => sum + d.orders, 0)).toBe(s.costs.ordersShipped);
      } finally {
        await conn.collection('order_groups').deleteOne({ _id: groupId });
        await conn.collection('orders').deleteMany({ consolidated_group_id: groupId });
        await conn.collection('shipments').deleteMany({ order_group_id: groupId });
      }
    });

    it('bốn lệnh của Tổng quan gọi cùng lúc (đọc chung dữ liệu) ra đúng số như gọi từng lệnh', async () => {
      for (const from of [FROM, '2026-12-21T17:00:00.000Z']) {
        const calls: (() => Promise<unknown>)[] = [
          () => dashboard.summary(from, TO, undefined, NOW), () => money.summary(from, TO, undefined, NOW),
          () => money.ordersByDay(from, TO, undefined, NOW), () => ops.report(from, TO, undefined, NOW),
        ];
        const together = await Promise.all(calls.map((call) => call()));
        for (const [i, call] of calls.entries()) expect(together[i]).toEqual(await call());
      }
    });

    it('đơn đang nằm ở khâu nào: đi qua từng khâu đúng ngày, ngày cuối khớp chỗ hiện tại của đơn, cả khi lọc sàn', async () => {
      const groupIds: Types.ObjectId[] = [];
      const add = async (number: string, x: { order?: string; group: string; created: Date; shipment?: Record<string, unknown>; demo?: boolean }): Promise<void> => {
        const groupId = new Types.ObjectId();
        groupIds.push(groupId);
        await conn.collection('order_groups').insertOne({ _id: groupId, platform: 'lazada', fulfillment_status: x.group, group_code: `NG-${number}`, recipient_key: number, created_at: x.created });
        await conn.collection('orders').insertOne({ platform: 'lazada', shop_id: 's', platform_order_id: number, status: x.order ?? 'pending', origin: 'marketplace', consolidated_group_id: groupId, items: [], created_at: x.created });
        if (x.shipment) await conn.collection('shipments').insertOne({ shipment_code: `GH-${number}`, order_group_id: groupId, direction: 'forward', attempt_count: 1, carrier_parcels: [], ...x.shipment });
      };
      await add('T-CU', { group: 'pending', created: at(10, '09:00') }); // nhận trước khoảng đang xem, tới giờ chưa đóng
      await add('T-HUY', { order: 'canceled', group: 'canceled', created: at(21, '09:00') });
      await add('T-VE', { group: 'returned', created: at(20, '09:00'), shipment: { status: 'returned_to_warehouse', created_at: at(21, '09:00'), returned_at: at(24, '09:00') } });
      await add('T-SAN', { order: 'delivered', group: 'delivered', created: at(20, '09:00') }); // sàn báo đã giao, không có vận đơn
      try {
        const r = await ops.report(FROM, TO, undefined, NOW);
        expect(r.backlog.ordersWithoutTime).toBe(1);
        expect(r.backlog.days.map((d) => [d.date.slice(8), d.toPack, d.toShip, d.delivering])).toEqual([
          ['20', 2, 0, 0], ['21', 2, 0, 2], ['22', 1, 0, 2], ['23', 1, 1, 1], ['24', 1, 1, 0], ['25', 1, 1, 0], ['26', 1, 1, 0],
        ]);
        // Đơn nhận 10/12 chờ đóng 16 ngày, chưa lấy hàng. Xem khoảng đã qua thì vẫn biết chờ bao lâu, không biết vướng bước nào.
        expect(r.backlog.toPack).toEqual({ total: 1, stuckAfterDays: 3, stuck: 1, oldestDays: 16, steps: { pick: 1, shortage: 0, approve: 0, pack: 0 } });
        expect((await ops.report(FROM, at(22, '00:00').toISOString(), undefined, NOW)).backlog.toPack).toMatchObject({ total: 2, stuck: 1, oldestDays: 11, steps: null });
        const { total } = await money.ordersByDay('2026-12-01T00:00:00.000Z', TO, undefined, NOW);
        const last = r.backlog.days[6];
        expect([(last?.toPack ?? 0) + (last?.toShip ?? 0), last?.delivering]).toEqual([total.whereNow.preparing, total.whereNow.inTransit]);
        const parts = await Promise.all(['aurelle', 'lazada', 'tiki'].map((p) => ops.report(FROM, TO, p, NOW)));
        for (const [i, day] of r.backlog.days.entries()) {
          for (const key of ['toPack', 'toShip', 'delivering'] as const) expect(parts.reduce((sum, p) => sum + (p.backlog.days[i]?.[key] ?? 0), 0)).toBe(day[key]);
        }
      } finally {
        await conn.collection('order_groups').deleteMany({ _id: { $in: groupIds } });
        await conn.collection('orders').deleteMany({ consolidated_group_id: { $in: groupIds } });
        await conn.collection('shipments').deleteMany({ order_group_id: { $in: groupIds } });
      }
    });

    it('món và kiện theo ngày cộng lại bằng số của nhân viên và kết quả đóng gói', async () => {
      const r = await ops.report(FROM, TO, undefined, NOW);
      expect(r.trend.reduce((sum, d) => sum + d.units, 0)).toBe(r.staff.reduce((sum, p) => sum + p.units, 0));
      expect(r.trend.reduce((sum, d) => sum + d.parcels, 0)).toBe(r.packing.parcels);
      expect(r.trend.find((d) => d.date === '2026-12-21')).toMatchObject({ units: 3, parcels: 1 });
    });

    it('vật liệu và tiền theo ngày cộng lại bằng tiền bao bì của Tổng quan, cả khi lọc sàn', async () => {
      for (const platform of [undefined, 'aurelle', 'lazada']) {
        const [r, s] = await Promise.all([ops.report(FROM, TO, platform, NOW), dashboard.summary(FROM, TO, platform, NOW)]);
        const total = r.materials.reduce((sum, x) => sum + (x.costVnd ?? 0), 0);
        expect(total).toBe(s.costs.packagingCostVnd);
        expect(r.trend.reduce((sum, x) => sum + x.costVnd, 0)).toBe(s.costs.packagingCostVnd);
        expect(total).toBeGreaterThan(0);
      }
      const { materials } = await ops.report(FROM, TO, 'lazada', NOW);
      expect(materials.find((x) => x.code === 'BOX-M')).toEqual({ code: 'BOX-M', name: 'Thùng M', kind: 'box', used: 1, fresh: 0, reused: 1, costVnd: 5_000, savedVnd: 5_000 });
      expect(materials.find((x) => x.code === 'ZIP-S')).toMatchObject({ kind: 'bag', used: 1, costVnd: null });
      const web = await ops.report(FROM, TO, 'aurelle', NOW);
      expect(web.materials.find((x) => x.code === 'ZIP-S')).toMatchObject({ kind: 'bag', used: 1, costVnd: 1_600 });
    });

    it('năng suất: lượt bị hủy đếm một lần, thời gian từ lúc bấm bắt đầu, tổng kiện khớp', async () => {
      const r = await ops.report(FROM, TO, undefined, NOW);
      expect(r.staff.find((s) => s.name === 'An')).toMatchObject({ role: UserRole.ADMIN, units: 5, pickGroups: 2, pickMinutes: 5, pickDays: 2, parcels: 0 });
      expect(r.staff.find((s) => s.name === 'Bình')).toMatchObject({ role: UserRole.PACKAGING_STAFF, units: 1, pickGroups: 1, pickMinutes: 15, parcels: 3, packGroups: 3, packMinutes: 10, packDays: 3 });
      expect(r.pickMinutes).toBe(10);
      expect(r.staff.reduce((sum, s) => sum + s.parcels, 0)).toBe(r.packing.parcels);
      expect(r.packing.suggestionItems).toHaveLength(r.packing.suggestions.length);
      expect(r.packing).toMatchObject({ parcels: 3, groups: 3, orders: 3, plans: 3, followed: 2, adjusted: 0, rejected: 1 });
    });

    describe('xuất file', () => {
      const me = binh.toHexString();
      const sheetCells = async (body: Buffer, name: string): Promise<unknown[][]> => {
        const book = new ExcelJS.Workbook();
        await book.xlsx.load(body as never);
        const rows: unknown[][] = [];
        book.getWorksheet(name)?.eachRow((r) => rows.push((r.values as unknown[]).slice(1)));
        return rows;
      };

      it('Excel: đủ 5 trang tính, ô tiền là số và khớp số trên màn hình, kể cả khoảng trước', async () => {
        const s = await dashboard.summary(FROM, TO, undefined, NOW);
        const { previousFrom, previousTo } = money.range(FROM, TO, NOW);
        const [file, r, old] = await Promise.all([
          files.export({ from: FROM, to: TO, format: 'xlsx' }, me, NOW), ops.report(FROM, TO, undefined, NOW), dashboard.summary(previousFrom.toISOString(), previousTo.toISOString(), undefined, NOW),
        ]);
        expect(file.filename).toBe('bao-cao_2026-12-20_2026-12-26.xlsx');
        const book = new ExcelJS.Workbook();
        await book.xlsx.load(file.body as never);
        expect(book.worksheets.map((w) => w.name)).toEqual(['Tóm tắt', 'Xử lý đơn', 'Vận chuyển', 'Bao bì', 'Năng suất kho']);
        const ships = (await sheetCells(file.body, 'Vận chuyển')).find((x) => x[0] === 'Vận đơn đã tạo') ?? [];
        expect(ships.slice(1, 3)).toEqual([s.delivery.shipmentsCreated, old.delivery.shipmentsCreated]);
        const packs = await sheetCells(file.body, 'Bao bì');
        expect(packs.find((x) => x[0] === 'Tổng tiền bao bì (₫)')?.[1]).toBe(Math.round(s.costs.packagingCostVnd));
        expect(packs.find((x) => x[1] === 'ZIP-S')?.[6]).toBe(1_600);
        const lazada = await files.export({ from: FROM, to: TO, platform: 'lazada', sections: 'packaging', format: 'xlsx' }, me, NOW);
        expect((await sheetCells(lazada.body, 'Bao bì')).find((x) => x[1] === 'ZIP-S')?.[6]).toBe('Chưa tính');
        const people = await sheetCells(file.body, 'Năng suất kho');
        expect(people.find((x) => x[0] === 'Kiện đã đóng')?.find((x) => typeof x === 'number')).toBe(r.packing.parcels);
      });

      it('đầu file: tên người đang đăng nhập; tên cửa hàng lấy Cài đặt người gửi, thiếu thì lấy của kho; không có gì vẫn xuất', async () => {
        const top = async (): Promise<unknown[]> => (await sheetCells((await files.export({ from: FROM, to: TO, format: 'xlsx', sections: 'handling' }, me, NOW)).body, 'Tóm tắt')).slice(0, 5).map((x) => x[0]);
        expect(await top()).toEqual(['OptiPack AI', 'Báo cáo vận hành', 'Từ 20/12/2026 đến 26/12/2026, Tất cả sàn', 'So với 7 ngày trước: 13/12/2026 đến 19/12/2026', expect.stringMatching(/^Tạo lúc .+\. Người xuất: Bình$/)]);
        await conn.collection('warehouses').insertOne({ warehouse_code: 'K1', warehouse_name: 'Kho Gò Vấp', address: '5 Lê Lợi', is_active: true, created_at: NOW });
        expect((await top())[0]).toBe('Kho Gò Vấp\n5 Lê Lợi');
        await conn.collection('shipping_settings').insertOne({ key: 'default', sender_name: 'Shop Áo', sender_address: null });
        expect((await top())[0]).toBe('Shop Áo\n5 Lê Lợi');
        await Promise.all([conn.collection('warehouses').deleteMany({}), conn.collection('shipping_settings').deleteMany({})]);
      });

      it('compare=false (xem Tất cả): không có cột khoảng trước', async () => {
        const plain = await files.export({ from: FROM, to: TO, format: 'xlsx', compare: 'false' }, me, NOW);
        const cells = await sheetCells(plain.body, 'Xử lý đơn');
        expect(cells.find((x) => x[0] === 'Chỉ số')).toEqual(['Chỉ số', 'Đang xem']);
        expect(cells.some((x) => String(x[0]).startsWith('So với'))).toBe(false);
      });

      it('CSV: mỗi bảng một file có BOM trong zip; tên file có sàn khi lọc; mục Kênh bán của trang cũ bị bỏ qua', async () => {
        const one = await files.export({ from: FROM, to: TO, platform: 'aurelle', sections: 'handling', format: 'csv' }, me, NOW);
        expect(one.filename).toBe('bao-cao_2026-12-20_2026-12-26_aurelle.zip');
        const names = async (body: Buffer): Promise<string[]> => Object.keys((await JSZip.loadAsync(body)).files);
        const bytes = await (await JSZip.loadAsync(one.body)).file('02-xu-ly-don_thoi-gian-xu-ly.csv')?.async('nodebuffer');
        expect([...(bytes ?? Buffer.alloc(0)).subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
        const many = await files.export({ from: FROM, to: TO, sections: 'warehouse,channels', format: 'csv' }, me, NOW);
        expect(await names(many.body)).toEqual([
          '01-tom-tat_chi-so-chinh.csv', '01-tom-tat_don-dang-xu-ly.csv', '01-tom-tat_viec-can-xu-ly.csv',
          '05-nang-suat-kho_lay-hang.csv', '05-nang-suat-kho_dong-goi.csv', '05-nang-suat-kho_ket-qua-dong-goi.csv', '05-nang-suat-kho_lam-theo-goi-y.csv', '05-nang-suat-kho_ma-can-xem-lai.csv',
        ]);
      });

      it('PDF tải được; tham số lạ 400, khoảng không có đơn 409', async () => {
        const pdf = await files.export({ from: FROM, to: TO, format: 'pdf' }, me, NOW);
        expect(pdf.body.subarray(0, 5).toString()).toBe('%PDF-');
        const invalid = (query: Record<string, string>, details = {}): Promise<void> => expect(files.export({ from: FROM, to: TO, format: 'pdf', ...query }, me, NOW)).rejects.toMatchObject({ errorCode: 'DASH_INVALID_REPORT_OPTION', details });
        await invalid({ format: 'doc' });
        await invalid({ charts: 'co' }, { field: 'charts' });
        await invalid({ compare: 'co' }, { field: 'compare' });
        await invalid({ sections: 'handling,abc' });
        await expect(files.export({ from: '2026-10-01T00:00:00Z', to: '2026-10-05T00:00:00Z', format: 'pdf' }, me, NOW)).rejects.toMatchObject({ errorCode: 'DASH_REPORT_EMPTY' });
      });
    });

    it('khoảng dài hơn 366 ngày và hơn 5.000 kế hoạch vẫn đủ số', async () => {
      const many = Array.from({ length: 5_100 }, (_, i) => ({
        order_group_id: new Types.ObjectId(), is_active: true, version: 1, status: 'packed', created_at: at(24, '08:00'), packed_at: at(24, '09:00'), packed_by: binh, adjustments: [], issues: [], orders: [],
        parcels: [{ parcel_no: 1, order_id: new Types.ObjectId(), status: 'sealed', sealed_by: binh, sealed_at: at(24, '09:00'), box: { code: 'BOX-M', name: 'Thùng M', kind: 'box', price_vnd: 1_000 }, materials: [], materials_cost_vnd: 0, placements: [], weighings: [], reviews: [], note: i }],
      }));
      await conn.collection('packing_plans').insertMany(many);
      const r = await ops.report('2025-11-01T00:00:00.000Z', TO, undefined, NOW);
      expect(r.packing.parcels).toBe(5_103);
      expect(r.materials.find((x) => x.code === 'BOX-M')?.costVnd).toBe(5_100_000 + 15_000);
      await expect(ops.report('2020-01-01T00:00:00.000Z', TO, undefined, NOW)).rejects.toMatchObject({ errorCode: 'DASH_INVALID_DATE_RANGE' });
      await conn.collection('packing_plans').deleteMany({ created_at: at(24, '08:00') });
    });
  });
});
