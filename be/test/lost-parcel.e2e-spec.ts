import { INestApplication, ValidationPipe } from '@nestjs/common';
import { getConnectionToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import { Collection, Connection, Types } from 'mongoose';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { UserRole } from '../src/common/enums/user-role.enum';
import { encryptToken } from '../src/modules/marketplace-integration/common/utils/token-encryption.util';
import { MarketplacePlatform } from '../src/modules/marketplace-integration/enums/platform.enum';
import { MarketplaceWritebackService } from '../src/modules/marketplace-writeback/marketplace-writeback.service';
import { OrderGroupPickingService } from '../src/modules/order-groups/order-group-picking.service';
import { OrderGroupsService } from '../src/modules/order-groups/order-groups.service';
import { OrdersService } from '../src/modules/orders/orders.service';
import { PackingPlanService } from '../src/modules/packing/packing-plan.service';
import { PackingSessionService } from '../src/modules/packing/packing-session.service';
import { InspectionResult } from '../src/modules/shipments/enums/return.enums';
import { LostParcelsService } from '../src/modules/shipments/lost-parcels.service';
import { ReturnsMarketplaceSyncService } from '../src/modules/shipments/returns-marketplace-sync.service';
import { ReturnsService } from '../src/modules/shipments/returns.service';
import type { ShipmentDocument } from '../src/modules/shipments/schemas/shipment.schema';
import { ShipmentsService } from '../src/modules/shipments/shipments.service';
import { stopScheduledJobs } from './stop-scheduled-jobs';

/**
 * Hãng làm mất kiện, chạy đủ vòng trên MongoDB replica set thật: khách đặt trên website Chợ Phiên →
 * OptiPack kéo đơn qua Open API → lấy, đóng, giao → hãng báo mất → website hỏi khách → khách trả lời →
 * gửi lại hoặc khép đơn. Website giả lập (scripts/aurelle-mock-server.ts) chạy thật trong tiến trình
 * test, hai bên nói chuyện qua HTTP có chữ ký. Biến CHOPHIEN_* đặt ở e2e-env.ts.
 */
const PLATFORM = MarketplacePlatform.CHOPHIEN;
const SHOP = '200000000201';
const SKU = 'E2E-BOOTS';
const TEE = 'E2E-TEE';
const BOX = 'BOX-M';
const PRICE = 200_000;
const STAFF = new Types.ObjectId().toString();
const COORDINATOR = { userId: new Types.ObjectId().toString(), role: UserRole.SHIPPING_COORDINATOR };
const ADDRESS = { recipient_name: 'Lan', phone: '0901234567', province: 'Thành phố Hồ Chí Minh', ward: 'Phường Bến Thành', address_line: '12 Lê Lợi' };

interface WebOrder {
  id: string;
  publicOrderId: number;
  status: string;
  paymentStatus: string;
  fulfillmentStatus: string;
  totalAmount: number;
  refundedAmount: number;
  canCancel: boolean;
  cancelLockedByPicking: boolean;
  partialDeliveryReason: string | null;
  sharedDelivery: { orders: { number: string; shop: string }[]; collectAmount: number | null } | null;
  orderNumber: string;
  lostParcels: { id: string; items: { sku: string; quantity: number }[]; inStock: boolean; state: string }[];
}

function must<T>(value: T | null | undefined, what: string): T {
  if (value === null || value === undefined) throw new Error(`Thiếu ${what}`);
  return value;
}

describe('Giao hàng, kiện mất và trả hàng của đơn website (e2e, Mongo replica set + website giả lập)', () => {
  let app: INestApplication<App>;
  let db: Connection;
  let orders: OrdersService;
  let groups: OrderGroupsService;
  let picking: OrderGroupPickingService;
  let plans: PackingPlanService;
  let packing: PackingSessionService;
  let shipments: ShipmentsService;
  let lost: LostParcelsService;
  let writeback: MarketplaceWritebackService;
  let returns: ReturnsService;
  let returnsSync: ReturnsMarketplaceSyncService;
  let warehouseId: Types.ObjectId;
  let variantId: Types.ObjectId;
  let teeId: Types.ObjectId;
  let cookie = '';

  const col = (name: string): Collection => db.collection(name);
  // eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- model động theo tên
  const model = (name: string) => db.model(name);

  beforeAll(async () => {
    process.env.STOREFRONT_STORE_CODES = 'chophien';
    process.env.MOCK_STORE_CODE = 'chophien';
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();
    await stopScheduledJobs(app);
    db = app.get<Connection>(getConnectionToken());
    orders = app.get(OrdersService);
    groups = app.get(OrderGroupsService);
    picking = app.get(OrderGroupPickingService);
    plans = app.get(PackingPlanService);
    packing = app.get(PackingSessionService);
    shipments = app.get(ShipmentsService);
    lost = app.get(LostParcelsService);
    writeback = app.get(MarketplaceWritebackService);
    returns = app.get(ReturnsService);
    returnsSync = app.get(ReturnsMarketplaceSyncService);
    jest.requireActual('../scripts/aurelle-mock-server'); // nạp là tự mở cổng (đọc MOCK_STORE_CODE ở trên)
    const base = must(process.env.CHOPHIEN_API_BASE_URL, 'CHOPHIEN_API_BASE_URL');
    for (let i = 0; ; i += 1) {
      try {
        await fetch(base);
        break;
      } catch (error) {
        if (i > 50) throw error;
        await new Promise((resolve) => setTimeout(resolve, 200));
      }
    }
  });

  afterAll(async () => {
    delete process.env.STOREFRONT_STORE_CODES;
    delete process.env.MOCK_STORE_CODE;
    await db.dropDatabase();
    await app.close();
  });

  beforeEach(async () => {
    await db.dropDatabase();
    await db.syncIndexes();
    await seed();
  });

  async function seed(): Promise<void> {
    const modelId = new Types.ObjectId();
    await model('ProductModel').create({
      _id: modelId, name: 'Hộp', source: 'primitive', kind: 'rigid', primitive: { shape: 'box', corner_radius_pct: 0, body_color: '#94a3b8' },
    });
    // Mỗi thùng chỉ vừa 1 đôi → đơn 2 đôi thành 2 kiện.
    await model('ProductMaster').create({
      model_id: modelId, platform: PLATFORM, shop_id: SHOP, seller_sku: SKU, name: 'Giày e2e', packaging_profile_status: 'ready',
      is_fragile: false, orientation_rule: 'any',
      dimension: { package_length_cm: 28, package_width_cm: 23, package_height_cm: 18, package_weight_kg: 1 },
      last_synced_at: new Date(),
    });
    warehouseId = new Types.ObjectId();
    const zoneId = new Types.ObjectId();
    const binId = new Types.ObjectId();
    await model('Warehouse').create({ _id: warehouseId, warehouse_code: 'WH-E2E', warehouse_name: 'Kho e2e', address: 'HCM', is_active: true });
    await model('WarehouseZone').create({ _id: zoneId, warehouse_id: warehouseId, zone_code: 'A', zone_name: 'Khu A', is_active: true });
    await model('BinLocation').create({ _id: binId, warehouse_id: warehouseId, zone_id: zoneId, bin_code: 'A-01-01', aisle: 'A', rack: 1, level: 1, is_active: true });
    await model('SkuBinAssignment').create({
      warehouse_id: warehouseId, platform: PLATFORM, shop_id: SHOP, seller_sku: SKU, master_sku: null, bin_location_id: binId, quantity_on_hand: 10, quantity_allocated: 0,
    });
    // Áo mỏng: nhiều cái vừa chung một thùng.
    await model('ProductMaster').create({
      model_id: modelId, platform: PLATFORM, shop_id: SHOP, seller_sku: TEE, name: 'Áo e2e', product_category: 't_shirt', packaging_profile_status: 'ready',
      is_fragile: false, orientation_rule: 'any',
      dimension: { package_length_cm: 28, package_width_cm: 22, package_height_cm: 3, package_weight_kg: 0.2 },
      last_synced_at: new Date(),
    });
    await model('SkuBinAssignment').create({
      warehouse_id: warehouseId, platform: PLATFORM, shop_id: SHOP, seller_sku: TEE, master_sku: null, bin_location_id: binId, quantity_on_hand: 10, quantity_allocated: 0,
    });
    await model('PackagingMaterial').create({
      code: BOX, name: 'Thùng M', kind: 'box', length_cm: 30, width_cm: 25, height_cm: 20,
      inner: { length_mm: 300, width_mm: 250, height_mm: 200 }, outer: { length_mm: 306, width_mm: 256, height_mm: 206 },
      tare_g: 200, max_load_g: 20000, unit_cost_vnd: 5000, reusable: true, max_reuse_cycles: 3, qty_new: 9, qty_reused: 0, qty_internal: 0,
      reorder_level: 0, is_sample: false, is_active: true,
    });
    await model('PackagingStock').create({ material_code: BOX, warehouse_id: warehouseId, qty_new: 9, qty_reused: 0, qty_internal: 0 });
    await model('ShippingCarrier').create({
      code: 'GHN', name: 'Giao Hàng Nhanh (GHN)', kind: 'live', volumetric_divisor: 5000, weight_step_g: 500, is_sample: false, is_active: true,
      services: [{ code: 'LIGHT', name: 'GHN — Hàng nhẹ', eta_min_days: 1, eta_max_days: 3, bands: [], extra_price_vnd_per_500g: 0, carrier_service_type_id: 2 }],
    });
    const later = new Date(Date.now() + 86_400_000);
    await model('MarketplaceShop').create({
      platform: PLATFORM, shop_id: SHOP, shop_name: 'Chợ Phiên e2e', environment: 'sandbox', connected_by: new Types.ObjectId(), is_active: true,
      access_token_encrypted: encryptToken('mock-access-token'), refresh_token_encrypted: encryptToken('mock-refresh-token'),
      access_token_expires_at: later, refresh_token_expires_at: later,
    });
    const productId = new Types.ObjectId();
    variantId = new Types.ObjectId();
    await col('chophien_products').insertOne({
      _id: productId, name: 'Giày e2e', slug: 'giay-e2e', thumbnail_url: '/x.png', status: 'active', deleted_at: null, is_featured: false, created_at: new Date(),
    });
    await col('chophien_product_variants').insertOne({
      _id: variantId, product_id: productId, sku: SKU, variant_name: 'Đen / 40', price: PRICE, is_active: true, is_default: true, stock_source: 'optipack',
    });
    await col('chophien_inventory_stocks').insertOne({ variant_id: variantId, warehouse_id: null, quantity_on_hand: 10, reserved_quantity: 0, reorder_level: 0 });
    const teeProduct = new Types.ObjectId();
    teeId = new Types.ObjectId();
    await col('chophien_products').insertOne({
      _id: teeProduct, name: 'Áo e2e', slug: 'ao-e2e', thumbnail_url: '/x.png', status: 'active', deleted_at: null, is_featured: false, created_at: new Date(),
    });
    await col('chophien_product_variants').insertOne({
      _id: teeId, product_id: teeProduct, sku: TEE, variant_name: 'Đen / M', price: 100_000, is_active: true, is_default: true, stock_source: 'optipack',
    });
    await col('chophien_inventory_stocks').insertOne({ variant_id: teeId, warehouse_id: null, quantity_on_hand: 10, reserved_quantity: 0, reorder_level: 0 });
    const registered = await http('post', '/customer-auth/register').send({ name: 'Lan', email: 'khach@e2e.invalid', password: 'mat-khau-123' }).expect(201);
    cookie = ((registered.headers['set-cookie'] as unknown as string[])[0] ?? '').split(';')[0] ?? '';
  }

  const http = (method: 'get' | 'post', url: string): request.Test =>
    request(app.getHttpServer())[method](url).set('x-store-code', 'chophien').set('Cookie', cookie);

  const webOrder = async (id: string): Promise<WebOrder> => (await http('get', `/storefront/orders/${id}`).expect(200)).body as WebOrder;

  async function placeOrder(quantity: number, variant = variantId, recipientName = ADDRESS.recipient_name): Promise<{ web: WebOrder; orderId: Types.ObjectId; groupId: string }> {
    const response = await http('post', '/storefront/orders/checkout')
      .send({ items: [{ variant_id: variant.toHexString(), quantity }], shipping_address: { ...ADDRESS, recipient_name: recipientName }, payment_method: 'cod', client_order_id: new Types.ObjectId().toHexString() }).expect(201);
    const web = response.body as WebOrder;
    await orders.syncShopOrders(PLATFORM, SHOP);
    const order = must(await col('orders').findOne({ platform_order_id: String(web.publicOrderId) }), 'đơn đã đồng bộ');
    return { web, orderId: order._id, groupId: String(order.consolidated_group_id) };
  }

  /** Lấy hàng → kế hoạch → đóng gói → bàn giao GHN (adapter mô phỏng). */
  async function ship(groupId: string, quantity: number, sku = SKU): Promise<ShipmentDocument> {
    const version = async (): Promise<number> => (await groups.findOrderGroupById(groupId)).__v;
    await picking.startPicking(groupId, STAFF, await version());
    await picking.pickItem(groupId, warehouseId.toString(), sku, quantity, 'barcode', undefined, undefined, STAFF);
    await picking.confirmPicked(groupId, await version());
    await plans.compute(groupId);
    await plans.approve(groupId, (await plans.requireActivePlan(groupId)).version, STAFF);
    let plan = await packing.start(groupId, (await plans.requireActivePlan(groupId)).version, STAFF);
    for (const p of plan.parcels) {
      await packing.scan(groupId, p.parcel_no, { code: sku, quantity: p.placements.length, scan_method: 'barcode' }, STAFF);
    }
    plan = await packing.markSlipsPrinted(groupId, { expected_version: (await plans.requireActivePlan(groupId)).version }, STAFF);
    for (const p of plan.parcels) {
      ({ plan } = await packing.seal(groupId, p.parcel_no, { expected_version: plan.version, weight_kg: p.estimated_weight_g / 1000 }, STAFF));
    }
    return shipments.startDelivery(groupId, COORDINATOR, undefined, undefined, { carrierCode: 'GHN', serviceCode: 'LIGHT' });
  }

  async function carrierSays(shipment: ShipmentDocument, parcelNo: number, status: string): Promise<ShipmentDocument> {
    const parcel = must(shipment.carrier_parcels?.find((p) => p.parcel_no === parcelNo), `kiện ${String(parcelNo)}`);
    await shipments.processCarrierEvent(
      { OrderCode: parcel.carrier_order_code ?? '', Status: status, Type: 'switch_status', Time: new Date().toISOString() }, 'carrier_webhook', COORDINATOR,
    );
    return shipments.getShipment(shipment._id.toString());
  }

  /** Gửi hết hàng đợi báo website; có dòng lỗi thì hiện lỗi đó. */
  async function pushToWebsite(): Promise<void> {
    for (let i = 0; i < 10; i += 1) {
      const run = await writeback.processPending();
      if (run.processed === 0) break;
    }
    const stuck = await col('marketplace_status_outbox').find({ state: { $in: ['pending', 'failed'] } }).toArray();
    expect(stuck.map((r) => `${String(r.status)}: ${String(r.last_error)}`)).toEqual([]);
  }

  const codOf = (shipment: ShipmentDocument): number[] => (shipment.carrier_parcels ?? []).map((p) => p.cod_amount ?? 0);
  const lossesOf = (shipment: ShipmentDocument) => (shipment.carrier_parcels ?? []).flatMap((p) => p.losses ?? []); // eslint-disable-line @typescript-eslint/explicit-function-return-type

  it('mất 1 trong 2 kiện, khách chọn gửi lại: hỏi trên website, tạo đơn RES, thu đủ tiền đúng một lần', async () => {
    const { web, orderId, groupId } = await placeOrder(2);
    let shipment = await ship(groupId, 2);
    const cod = codOf(shipment);
    expect(cod).toHaveLength(2);
    expect(cod.reduce((a, b) => a + b, 0)).toBe(web.totalAmount);

    shipment = await carrierSays(shipment, 1, 'delivered');
    shipment = await carrierSays(shipment, 2, 'lost');
    await pushToWebsite();
    expect((await webOrder(web.id)).fulfillmentStatus).not.toBe('delivered');

    shipment = await lost.confirm(shipment._id.toString(), 2, 'GHN xác nhận thất lạc ở kho trung chuyển', COORDINATOR);
    expect(shipment.status).toBe('delivered');
    expect(lossesOf(shipment)).toMatchObject([{ state: 'waiting', in_stock: true, amount: cod[1], items: [{ sku: SKU, quantity: 1 }] }]);
    await pushToWebsite();
    let mine = await webOrder(web.id);
    expect(mine.lostParcels).toMatchObject([{ state: 'waiting', inStock: true, items: [{ sku: SKU, quantity: 1 }] }]);
    expect(mine.fulfillmentStatus).not.toBe('delivered');

    // Khách bấm trên website; bấm lần nữa không đổi được.
    const lossId = must(mine.lostParcels[0], 'phần mất').id;
    await http('post', `/storefront/orders/${web.id}/lost-parcels/${lossId}`).send({ decision: 'resend' }).expect(201);
    await http('post', `/storefront/orders/${web.id}/lost-parcels/${lossId}`).send({ decision: 'decline' }).expect(409);
    await orders.syncShopOrders(PLATFORM, SHOP);
    expect(await lost.processAnswers()).toBe(1);
    expect(await lost.processAnswers()).toBe(0);

    const resends = await col('orders').find({ resend_root_order_id: orderId }).toArray();
    expect(resends).toHaveLength(1);
    const resend = must(resends[0], 'đơn gửi lại');
    expect(resend).toMatchObject({ platform_order_id: `RES-${shipment.shipment_code}-2`, total_amount: cod[1], origin: 'replacement' });
    const resendGroup = String(resend.consolidated_group_id);
    expect(resendGroup).not.toBe(groupId);
    await pushToWebsite();

    let second = await ship(resendGroup, 1);
    expect(codOf(second)).toEqual([cod[1]]);
    await pushToWebsite();
    second = await carrierSays(second, 1, 'delivered');
    expect(second.status).toBe('delivered');
    await pushToWebsite();

    mine = await webOrder(web.id);
    expect(mine).toMatchObject({ status: 'completed', fulfillmentStatus: 'delivered', paymentStatus: 'paid', partialDeliveryReason: null });
    // 2 đôi khách đặt + 1 đôi gửi lại.
    expect((await col('sku_bin_assignments').findOne({ seller_sku: SKU }))?.quantity_on_hand).toBe(7);
  });

  it('mất 1 trong 2 kiện, khách không nhận nữa: website ghi đã nhận một phần, đúng số tiền đã trả', async () => {
    const { web, orderId, groupId } = await placeOrder(2);
    let shipment = await ship(groupId, 2);
    const cod = codOf(shipment);
    shipment = await carrierSays(shipment, 1, 'delivered');
    shipment = await carrierSays(shipment, 2, 'damage');
    shipment = await lost.confirm(shipment._id.toString(), 2, 'GHN báo hỏng', COORDINATOR);
    await pushToWebsite();
    // Điều phối ghi thay sau khi gọi điện.
    await lost.decide(must(lossesOf(shipment)[0], 'phần mất').loss_id, 'decline', COORDINATOR);
    await pushToWebsite();

    const mine = await webOrder(web.id);
    expect(mine.fulfillmentStatus).toBe('delivered');
    expect(mine.partialDeliveryReason).toBeTruthy();
    expect(mine.lostParcels).toMatchObject([{ state: 'decline' }]);
    const stored = must(await col('chophien_orders').findOne({ _id: new Types.ObjectId(web.id) }), 'đơn website');
    expect(stored.total_amount - (stored.short_refund_amount as number)).toBe(cod[0]);
    expect((await col('orders').findOne({ _id: orderId }))?.lost_amount).toBe(cod[1]);
    expect(await col('orders').countDocuments({ resend_root_order_id: orderId })).toBe(0);
  });

  it('mất hết đơn 1 kiện, khách không nhận nữa: vận đơn «mất», đơn website đã hủy, không thu tiền', async () => {
    const { web, groupId } = await placeOrder(1);
    let shipment = await ship(groupId, 1);
    shipment = await carrierSays(shipment, 1, 'lost');
    shipment = await lost.confirm(shipment._id.toString(), 1, 'GHN xác nhận mất', COORDINATOR);
    expect(shipment.status).toBe('lost');
    const group = must(await col('order_groups').findOne({ _id: new Types.ObjectId(groupId) }), 'nhóm');
    expect(group).toMatchObject({ fulfillment_status: 'canceled', lost_in_transit: true });
    await pushToWebsite();
    // Đồng bộ lại trong lúc chờ khách không được làm đơn quay về trạng thái cũ.
    await orders.syncShopOrders(PLATFORM, SHOP);

    await lost.decide(must(lossesOf(shipment)[0], 'phần mất').loss_id, 'decline', COORDINATOR);
    await pushToWebsite();
    const mine = await webOrder(web.id);
    expect(mine.status).toBe('cancelled');
    expect(mine.paymentStatus).not.toBe('paid');
  });

  it('khách và Điều phối trả lời cùng lúc: chỉ một câu được ghi, không tạo trùng đơn gửi lại', async () => {
    const { orderId, groupId } = await placeOrder(1);
    let shipment = await ship(groupId, 1);
    shipment = await carrierSays(shipment, 1, 'lost');
    shipment = await lost.confirm(shipment._id.toString(), 1, 'GHN xác nhận mất', COORDINATOR);
    const lossId = must(lossesOf(shipment)[0], 'phần mất').loss_id;

    const results = await Promise.allSettled([
      lost.decide(lossId, 'resend', COORDINATOR),
      lost.decide(lossId, 'resend', { userId: 'customer', role: null }),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.flatMap((r) => (r.status === 'rejected' ? [(r.reason as { errorCode?: string }).errorCode] : []))).toEqual(['SHP_LOST_ALREADY_ANSWERED']);
    expect(await col('orders').countDocuments({ resend_root_order_id: orderId })).toBe(1);
    expect((await col('orders').findOne({ _id: orderId }))?.lost_amount).toBe(codOf(shipment)[0]);
  });

  it('lỗi giữa chừng khi xác nhận mất: hủy toàn bộ, bấm lại được', async () => {
    const { groupId } = await placeOrder(1);
    let shipment = await ship(groupId, 1);
    shipment = await carrierSays(shipment, 1, 'lost');
    const outboxBefore = await col('marketplace_status_outbox').countDocuments();
    const spy = jest.spyOn(groups, 'transitionFulfillmentStatus').mockRejectedValueOnce(new Error('DB mất kết nối (giả lập)'));
    await expect(lost.confirm(shipment._id.toString(), 1, 'GHN xác nhận mất', COORDINATOR)).rejects.toThrow('DB mất kết nối');
    spy.mockRestore();
    const after = await shipments.getShipment(shipment._id.toString());
    expect(after.status).toBe(shipment.status);
    expect(after.carrier_parcels?.[0]?.lost_confirmed_at ?? null).toBeNull();
    expect(await col('marketplace_status_outbox').countDocuments()).toBe(outboxBefore);
    expect((await lost.confirm(shipment._id.toString(), 1, 'GHN xác nhận mất', COORDINATOR)).status).toBe('lost');
  });

  it('3 đơn cùng SĐT, địa chỉ: 2 đơn của Lan chung một kiện, đơn của Mai kiện riêng; website báo đúng ai đi chung', async () => {
    const first = await placeOrder(1, teeId, 'Nguyễn Lan');
    const second = await placeOrder(1, teeId, 'nguyen lan');
    const other = await placeOrder(1, teeId, 'Nguyễn Mai');
    expect([second.groupId, other.groupId]).toEqual([first.groupId, first.groupId]);

    const shipment = await ship(first.groupId, 3, TEE);
    const parcels = (shipment.carrier_parcels ?? []).map((p) => (p.order_ids ?? []).map(String).sort());
    expect(parcels).toHaveLength(2);
    expect(parcels).toContainEqual([String(first.orderId), String(second.orderId)].sort());
    expect(parcels).toContainEqual([String(other.orderId)]);
    await pushToWebsite();

    const [a, b, c] = [await webOrder(first.web.id), await webOrder(second.web.id), await webOrder(other.web.id)];
    const collectAmount = a.totalAmount + b.totalAmount;
    expect(a.sharedDelivery).toEqual({ orders: [{ number: b.orderNumber, shop: 'Chợ Phiên' }], collectAmount });
    expect(b.sharedDelivery).toEqual({ orders: [{ number: a.orderNumber, shop: 'Chợ Phiên' }], collectAmount });
    expect(c.sharedDelivery).toBeNull();
  });

  it('kho đã lấy món đầu tiên: khách không tự hủy được nữa', async () => {
    const { web, groupId } = await placeOrder(2);
    expect(await webOrder(web.id)).toMatchObject({ canCancel: true, cancelLockedByPicking: false });
    await picking.startPicking(groupId, STAFF, (await groups.findOrderGroupById(groupId)).__v);
    await pushToWebsite();
    expect((await webOrder(web.id)).canCancel).toBe(true); // mới bấm bắt đầu, chưa lấy món nào

    await picking.pickItem(groupId, warehouseId.toString(), SKU, 1, 'barcode', undefined, undefined, STAFF);
    await pushToWebsite();
    expect(await webOrder(web.id)).toMatchObject({ canCancel: false, cancelLockedByPicking: true });
    await http('post', `/storefront/orders/${web.id}/cancel`).send({}).expect(409);
    expect((await webOrder(web.id)).status).not.toBe('cancelled');
  });

  it.each([
    ['khách đổi ý', 'changed_mind', 0],
    ['hàng lỗi do shop', 'defective', PRICE],
  ])('hàng trả về bị hỏng, lý do %s: website hoàn đúng số tiền', async (_name, reason, refund) => {
    const { web, orderId, groupId } = await placeOrder(1);
    await carrierSays(await ship(groupId, 1), 1, 'delivered');
    await pushToWebsite();
    await http('post', `/storefront/orders/${web.id}/returns`)
      .send({ type: 'return_refund', items: [{ sku: SKU, quantity: 1, reason_code: reason }] }).expect(201);
    await returnsSync.syncShop(PLATFORM, SHOP);
    const row = must(await col('return_requests').findOne({ source_order_id: orderId }), 'phiếu trả');
    let rma = await returns.approve(String(row._id), Number(row.__v), COORDINATOR.userId);
    rma = await returns.receive(rma._id.toString(), rma.__v, STAFF);
    rma = await returns.inspect(
      rma._id.toString(),
      { expected_version: rma.__v, lines: [{ seller_sku: SKU, quantity: 1, result: InspectionResult.DISCARD }] },
      STAFF,
    );
    expect(rma.status).toBe('closed');
    await pushToWebsite();
    expect((await webOrder(web.id)).refundedAmount).toBe(refund);
    expect((await col('sku_bin_assignments').findOne({ seller_sku: SKU }))?.quantity_on_hand).toBe(9); // không nhập lại
  });
});
