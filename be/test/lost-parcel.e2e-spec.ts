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
import { DashboardService } from '../src/modules/dashboard/dashboard.service';
import { MoneyService, type MoneySummary } from '../src/modules/dashboard/money/money.service';
import { InspectionResult } from '../src/modules/shipments/enums/return.enums';
import { ReturnsController } from '../src/modules/shipments/returns.controller';
import { ShipmentsController } from '../src/modules/shipments/shipments.controller';
import { HistoryService } from '../src/modules/history/history.service';
import { LostParcelsService } from '../src/modules/shipments/lost-parcels.service';
import { ReturnsMarketplaceSyncService } from '../src/modules/shipments/returns-marketplace-sync.service';
import { RedeliveryService, type ReturnedParcelView } from '../src/modules/shipments/redelivery.service';
import { DeliveryFailureReason } from '../src/modules/shipments/enums/delivery-failure-reason.enum';
import { ReturnsService } from '../src/modules/shipments/returns.service';
import type { ShipmentDocument } from '../src/modules/shipments/schemas/shipment.schema';
import { ShipmentsService } from '../src/modules/shipments/shipments.service';
import { WarehouseController } from '../src/modules/warehouse/warehouse.controller';
import { WarehouseService } from '../src/modules/warehouse/warehouse.service';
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
  redelivery: { tripNo: number; extraFee: number; collectAmount: number | null } | null;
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
  let indexed = false;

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
    // Tạo index một lần, các ca sau chỉ xóa dữ liệu: dựng lại hơn 200 index mỗi ca là phần chậm nhất.
    if (indexed) await Promise.all((await db.db?.collections() ?? []).map((c) => c.deleteMany({})));
    else {
      await db.dropDatabase();
      await db.syncIndexes();
      indexed = true;
    }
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

  async function carrierSays(shipment: ShipmentDocument, parcelNo: number, status: string, reasonCode?: string): Promise<ShipmentDocument> {
    const parcel = must(shipment.carrier_parcels?.find((p) => p.parcel_no === parcelNo), `kiện ${String(parcelNo)}`);
    await shipments.processCarrierEvent(
      { OrderCode: parcel.carrier_order_code ?? '', Status: status, Type: 'switch_status', Time: new Date().toISOString(), ...(reasonCode ? { ReasonCode: reasonCode } : {}) }, 'carrier_webhook', COORDINATOR,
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

  /** Chủ shop chọn không giao lại: mọi kiện đang chờ chuyển cho kho kiểm. */
  async function restockWaiting(): Promise<void> {
    for (const row of await col('return_requests').find({ status: 'waiting_decision' }).toArray()) {
      await app.get(RedeliveryService).restock(String(row._id), Number(row.__v), COORDINATOR);
    }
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

  // ---------------------------------------------------------------- 31/12/2026 — giao thất bại: giao lại nguyên kiện hoặc nhập kho

  describe('kiện giao thất bại đã về kho', () => {
    const OWNER = { userId: new Types.ObjectId().toString(), role: UserRole.STORE_OWNER };
    const redelivery = (): RedeliveryService => app.get(RedeliveryService);
    const feeOf = (shipment: ShipmentDocument, no = 1): number => must(shipment.carrier_parcels?.find((p) => p.parcel_no === no)?.fee?.total, 'phí hãng');
    const parcelOf = (shipment: ShipmentDocument, no: number): NonNullable<ShipmentDocument['carrier_parcels']>[number] => must(shipment.carrier_parcels?.find((p) => p.parcel_no === no), 'kiện');
    const money = async (): Promise<MoneySummary['current']> => (await app.get(MoneyService).summary(undefined, new Date(Date.now() + 60_000).toISOString())).current;
    const groupStatus = async (id: string): Promise<string> => String((await col('order_groups').findOne({ _id: new Types.ObjectId(id) }))?.fulfillment_status);

    /** Như ngoài đời: báo website rồi cron kéo trạng thái đơn về. Trạng thái sàn không được làm sai tiền, nhãn. */
    async function syncBothWays(): Promise<void> {
      await pushToWebsite();
      await orders.syncShopOrders(PLATFORM, SHOP);
    }

    async function comesBack(shipment: ShipmentDocument, nos: number[], reasonCode = 'GHN-DFC1A4'): Promise<ShipmentDocument> {
      let current = shipment;
      for (const no of nos) {
        current = await carrierSays(current, no, 'delivery_fail', reasonCode);
        current = await carrierSays(current, no, 'returned');
      }
      await shipments.receiveReturn(current._id.toString(), current.__v, { userId: STAFF, role: UserRole.WAREHOUSE_STAFF });
      await syncBothWays();
      return shipments.getShipment(current._id.toString());
    }

    async function slipOf(no: number): Promise<{ id: string; version: number; parcel: ReturnedParcelView }> {
      const row = must(await col('return_requests').findOne({ parcel_no: no, status: 'waiting_decision' }), `phiếu chờ của kiện ${String(no)}`);
      const doc = await returns.get(String(row._id));
      return { id: String(row._id), version: doc.__v, parcel: must((await redelivery().parcelsOf([doc])).get(String(row._id)), 'kiện của phiếu') };
    }

    /** Khách trả phí thì cộng thêm phí giao lại vào số đang thu. */
    async function sendAgain(no: number, reason = DeliveryFailureReason.CUSTOMER_UNREACHABLE, before = 0): Promise<ShipmentDocument> {
      const { id, version, parcel } = await slipOf(no);
      const customer = [DeliveryFailureReason.CUSTOMER_UNREACHABLE, DeliveryFailureReason.CUSTOMER_RESCHEDULED, DeliveryFailureReason.CUSTOMER_REFUSED].includes(reason);
      const { rma, bookingError } = await redelivery().redeliver(id, {
        expectedVersion: version, reason, customerAgreed: true, expectedTotal: parcel.goodsVnd + parcel.shipVnd + before + (customer ? parcel.redeliverFeeVnd : 0),
      }, OWNER);
      expect(bookingError).toBeNull();
      expect(rma).toMatchObject({ status: 'closed', outcome: 'redelivered' });
      await syncBothWays();
      return shipments.getShipment(String(rma.shipment_id));
    }

    async function inspectAll(no: number): Promise<string> {
      await col('sku_bin_assignments').deleteMany({ seller_sku: TEE });
      const row = must(await col('return_requests').findOne({ parcel_no: no, status: 'received' }), 'phiếu chờ kiểm');
      await returns.inspect(String(row._id), {
        expected_version: Number(row.__v),
        lines: [{ seller_sku: SKU, quantity: 1, result: InspectionResult.RESTOCK, warehouse_id: warehouseId.toString(), bin_location_id: String((await col('bin_locations').findOne({}))?._id) }],
        box_state: 'own_reusable',
        packaging: [{ material_code: BOX, quantity: 1, grade: 'A', old_label_removed: true, warehouse_id: warehouseId.toString(), reuse_cycle_seen: 0 } as never],
      }, STAFF);
      return String(row._id);
    }

    it('khách không nghe máy: chờ quyết định, giao lại nguyên kiện, khách trả thêm một lượt phí', async () => {
      const { web, groupId } = await placeOrder(1);
      const ship0 = web.totalAmount - PRICE;
      let shipment = await ship(groupId, 1);
      const [fee1, code1] = [feeOf(shipment), parcelOf(shipment, 1).carrier_order_code];
      shipment = await comesBack(shipment, [1]);
      expect(shipment.status).toBe('returned_to_warehouse');
      expect(await groupStatus(groupId)).toBe('shipped'); // chưa kết thúc
      expect(await webOrder(web.id)).toMatchObject({ fulfillmentStatus: 'shipped_back', redelivery: null });
      expect((await money()).totals.remaining).toBe(0);

      const { id, version, parcel } = await slipOf(1);
      expect(parcel).toMatchObject({ code: code1, goodsVnd: PRICE, shipVnd: ship0, redeliverFeeVnd: ship0, phone: ADDRESS.phone, trips: [{ no: 1, code: 'customer_unreachable' }] });
      const base = { expectedVersion: version, reason: DeliveryFailureReason.CUSTOMER_UNREACHABLE, customerAgreed: false, expectedTotal: PRICE + 2 * ship0 };
      await expect(redelivery().redeliver(id, { ...base, expectedTotal: PRICE }, OWNER)).rejects.toMatchObject({ errorCode: 'RMA_REDELIVER_TOTAL_CHANGED' });
      await expect(redelivery().redeliver(id, base, OWNER)).rejects.toMatchObject({ errorCode: 'RMA_CUSTOMER_NOT_AGREED' });
      await expect(redelivery().redeliver(id, { ...base, reason: DeliveryFailureReason.WRONG_ADDRESS, customerAgreed: true }, OWNER)).rejects.toMatchObject({ errorCode: 'RMA_ADDRESS_REQUIRED' });

      shipment = await sendAgain(1);
      const fee2 = feeOf(shipment);
      expect(parcelOf(shipment, 1).carrier_order_code).not.toBe(code1);
      expect(shipment.status).toBe('awaiting_pickup');
      expect(codOf(shipment)).toEqual([PRICE + 2 * ship0]);
      expect(await webOrder(web.id)).toMatchObject({ fulfillmentStatus: 'shipped', redelivery: { tripNo: 2, extraFee: ship0, collectAmount: PRICE + 2 * ship0 } });
      expect((await col('sku_bin_assignments').findOne({ seller_sku: SKU }))?.quantity_on_hand).toBe(9); // không lấy hàng lần nữa

      shipment = await carrierSays(shipment, 1, 'delivered');
      await pushToWebsite();
      expect([shipment.status, await groupStatus(groupId)]).toEqual(['delivered', 'delivered']);
      expect(await webOrder(web.id)).toMatchObject({ status: 'completed', paymentStatus: 'paid', partialDeliveryReason: null, redelivery: { extraFee: ship0 } });
      const { totals } = await money();
      expect(totals).toMatchObject({ revenue: PRICE, shipping_difference: ship0 - fee2 + ship0 - fee1, return_shipping: -fee1, box_recovered: 0 });
      expect(totals.packaging).toBeGreaterThan(-10_000); // bao bì một lần
      expect((await app.get(MoneyService).group(groupId)).totals).toEqual(totals);
    });

    it('hỏng 2 lần do khách rồi nhập kho: cộng dồn 2 lượt phí, cuối cùng khách không trả gì, shop mất 4 chuyến xe', async () => {
      const { web, groupId } = await placeOrder(1);
      const ship0 = web.totalAmount - PRICE;
      let shipment = await comesBack(await ship(groupId, 1), [1]);
      const fee1 = feeOf(shipment);
      shipment = await comesBack(await sendAgain(1), [1], 'GHN-DFC1A0');
      expect((await slipOf(1)).parcel.trips).toHaveLength(2);
      shipment = await comesBack(await sendAgain(1, DeliveryFailureReason.CUSTOMER_RESCHEDULED, ship0), [1]);
      expect(codOf(shipment)).toEqual([PRICE + 3 * ship0]);
      expect((await webOrder(web.id)).redelivery).toMatchObject({ tripNo: 3, extraFee: 2 * ship0 });

      await restockWaiting();
      await pushToWebsite();
      expect(await groupStatus(groupId)).toBe('returned');
      expect(await webOrder(web.id)).toMatchObject({ fulfillmentStatus: 'returned', redelivery: null });
      await inspectAll(1);
      expect((await col('sku_bin_assignments').findOne({ seller_sku: SKU }))?.quantity_on_hand).toBe(10);
      const { totals } = await money();
      expect(totals.revenue).toBe(0);
      expect(totals.remaining).toBe(-6 * fee1); // 3 chuyến đi, 3 chuyến về, thùng dùng lại được
    });

    it('lỗi hãng: khách không trả thêm; hủy lần giao lại thì phiếu mở lại, website bỏ phí', async () => {
      const { web, groupId } = await placeOrder(1);
      const first = await comesBack(await ship(groupId, 1), [1], 'GHN-DFC2A0');
      const code1 = parcelOf(first, 1).carrier_order_code;
      const again = await sendAgain(1, DeliveryFailureReason.AREA_INACCESSIBLE);
      expect(codOf(again)).toEqual([web.totalAmount]);
      expect((await webOrder(web.id)).redelivery).toMatchObject({ tripNo: 2, extraFee: 0 });
      const undone = await shipments.cancelCarrier(again._id.toString(), COORDINATOR);
      await pushToWebsite();
      expect(undone.status).toBe('returned_to_warehouse');
      expect(parcelOf(undone, 1)).toMatchObject({ back_state: 'waiting', carrier_order_code: code1 });
      expect(await webOrder(web.id)).toMatchObject({ fulfillmentStatus: 'shipped_back', redelivery: null });
      expect((await slipOf(1)).parcel.trips).toHaveLength(1);
    });

    it.each([['nhập kho kiện 2 trước', true], ['giao lại kiện 1 trước', false]])('đơn 2 kiện đều về kho, một kiện giao lại, một kiện nhập kho (%s)', async (_name, restockFirst) => {
      const { web, groupId } = await placeOrder(2);
      await comesBack(await ship(groupId, 2), [1, 2]);
      const share = (await slipOf(1)).parcel;
      expect(share.goodsVnd).toBe(PRICE);
      expect((await slipOf(2)).parcel.goodsVnd).toBe(PRICE);
      const restock2 = async (): Promise<void> => {
        const { id, version } = await slipOf(2);
        await redelivery().restock(id, version, OWNER);
        await pushToWebsite();
      };
      if (restockFirst) await restock2();
      const shipment = await sendAgain(1);
      if (!restockFirst) await restock2();
      expect(await groupStatus(groupId)).toBe('shipped');
      await carrierSays(await shipments.getShipment(shipment._id.toString()), 1, 'delivered');
      await pushToWebsite();
      expect(await groupStatus(groupId)).toBe('delivered');
      const mine = await webOrder(web.id);
      expect(mine).toMatchObject({ status: 'completed', redelivery: { extraFee: share.redeliverFeeVnd } });
      expect(mine.partialDeliveryReason).toBeTruthy();
      const stored = must(await col('chophien_orders').findOne({ _id: new Types.ObjectId(web.id) }), 'đơn website');
      expect(stored.total_amount - (stored.short_refund_amount as number)).toBe(share.goodsVnd + share.shipVnd);
      await inspectAll(2);
      expect((await money()).totals.revenue).toBe(PRICE);
      expect((await money()).deliveredOrders).toBe(1);
    });

    it('một kiện đã giao, một kiện giao lại thành công: khách nhận đủ, không còn ghi nhận một phần', async () => {
      const { web, groupId } = await placeOrder(2);
      let shipment = await ship(groupId, 2);
      shipment = await carrierSays(shipment, 1, 'delivered');
      shipment = await comesBack(shipment, [2]);
      expect(await groupStatus(groupId)).toBe('shipped');
      expect((await money()).totals.revenue).toBe(PRICE); // mới có một kiện tới tay khách
      expect((await slipOf(2)).parcel.goodsVnd).toBe(PRICE);
      shipment = await carrierSays(await sendAgain(2), 2, 'delivered');
      await pushToWebsite();
      expect(shipment.status).toBe('delivered');
      expect(await webOrder(web.id)).toMatchObject({ status: 'completed', paymentStatus: 'paid', partialDeliveryReason: null });
      expect((await money()).totals.revenue).toBe(PRICE * 2);
    });

    it('nhập kho rồi khách muốn mua lại: đơn GL đi qua kho, mọi mốc báo về đúng đơn khách đang xem', async () => {
      const { web, orderId, groupId } = await placeOrder(1);
      const ship0 = web.totalAmount - PRICE;
      await comesBack(await ship(groupId, 1), [1]);
      await restockWaiting();
      const id = await inspectAll(1);
      await pushToWebsite();
      const slip = await returns.get(id);
      expect(await redelivery().newOrderOf(slip)).toEqual({ code: null, inStock: true });
      const input = { expectedVersion: slip.__v, customerAgreed: true, expectedTotal: PRICE + 2 * ship0 };
      const both = await Promise.allSettled([redelivery().renew(id, input, OWNER), redelivery().renew(id, input, OWNER)]);
      expect(both.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      await pushToWebsite();
      expect(await webOrder(web.id)).toMatchObject({ fulfillmentStatus: 'shipped', canCancel: false, redelivery: { tripNo: 2, extraFee: ship0 } });

      const renewed = await col('orders').find({ resend_root_order_id: orderId }).toArray();
      expect(renewed).toMatchObject([{ platform_order_id: `GL-${slip.rma_code}`, total_amount: PRICE + 2 * ship0 }]);
      const shipment = await ship(String(renewed[0]?.consolidated_group_id), 1);
      expect(codOf(shipment)).toEqual([PRICE + 2 * ship0]);
      await carrierSays(shipment, 1, 'delivered');
      await pushToWebsite();
      expect(await webOrder(web.id)).toMatchObject({ status: 'completed', paymentStatus: 'paid', partialDeliveryReason: null, redelivery: { extraFee: ship0 } });
      expect((await money()).totals.revenue).toBe(PRICE);
      expect((await col('sku_bin_assignments').findOne({ seller_sku: SKU }))?.quantity_on_hand).toBe(9);
    });

    it('2 đơn chung một kiện: phí giao lại tính một chuyến, cả hai đơn hoàn tất', async () => {
      const first = await placeOrder(1, teeId, 'Nguyễn Lan');
      const second = await placeOrder(1, teeId, 'nguyen lan');
      await comesBack(await ship(first.groupId, 2, TEE), [1]);
      const { parcel } = await slipOf(1);
      expect(parcel.redeliverFeeVnd).toBe(Math.max(first.web.totalAmount, second.web.totalAmount) - 100_000);
      const shipment = await sendAgain(1);
      expect(codOf(shipment)).toEqual([first.web.totalAmount + second.web.totalAmount + parcel.redeliverFeeVnd]);
      await carrierSays(shipment, 1, 'delivered');
      await pushToWebsite();
      for (const o of [first, second]) expect(await webOrder(o.web.id)).toMatchObject({ status: 'completed', partialDeliveryReason: null });
      const extra = [(await webOrder(first.web.id)).redelivery, (await webOrder(second.web.id)).redelivery].reduce((sum, r) => sum + (r?.extraFee ?? 0), 0);
      expect(extra).toBe(parcel.redeliverFeeVnd);
    });
  });

  // ---------------------------------------------------------------- 25/12/2026 — tiền của đơn

  describe('tiền của đơn: khung tiền, phiếu trả, kiện mất ra cùng một số', () => {
    /** Ship khách trả (GHN giả lập báo lúc đặt), phí hãng thu và bao bì lấy từ chính dữ liệu vừa chạy. */
    const owner = { userId: new Types.ObjectId().toString(), role: UserRole.STORE_OWNER, email: 'o@e2e.invalid' } as never;
    const warehouse = { userId: STAFF, role: UserRole.WAREHOUSE_STAFF, email: 'w@e2e.invalid' } as never;
    const money = (): MoneyService => app.get(MoneyService);
    const summary = (): Promise<MoneySummary> => money().summary(undefined, new Date(Date.now() + 60_000).toISOString());
    const feeOf = (shipment: ShipmentDocument): number => (shipment.carrier_parcels ?? []).reduce((total, p) => total + (p.fee?.total ?? 0), 0);

    /** Ô nhập lại: chỉ chứa giày (mỗi ô 1 mã SKU). */
    async function shoeBin(): Promise<string> {
      await col('sku_bin_assignments').deleteMany({ seller_sku: TEE });
      return String(must(await col('bin_locations').findOne({}), 'ô')._id);
    }

    /** Khách trả / đổi hàng, kho nhận và kiểm. */
    async function returnGoods(web: WebOrder, orderId: Types.ObjectId, reason: string, result: InspectionResult, boxBack: boolean, type = 'return_refund'): Promise<string> {
      await pushToWebsite();
      await http('post', `/storefront/orders/${web.id}/returns`)
        .send({ type, items: [{ sku: SKU, quantity: 1, reason_code: reason }] }).expect(201);
      await returnsSync.syncShop(PLATFORM, SHOP);
      const row = must(await col('return_requests').findOne({ source_order_id: orderId }), 'phiếu trả');
      let rma = await returns.approve(String(row._id), Number(row.__v), COORDINATOR.userId);
      rma = await returns.receive(rma._id.toString(), rma.__v, STAFF);
      const bin = await shoeBin();
      rma = await returns.inspect(rma._id.toString(), {
        expected_version: rma.__v,
        lines: [{ seller_sku: SKU, quantity: 1, result, ...(result === InspectionResult.RESTOCK ? { warehouse_id: warehouseId.toString(), bin_location_id: bin } : {}) }],
        box_state: boxBack ? 'own_reusable' : 'other_packaging',
        ...(boxBack ? { packaging: [{ material_code: BOX, quantity: 1, grade: 'A', old_label_removed: true, warehouse_id: warehouseId.toString(), reuse_cycle_seen: 0 } as never] } : {}),
      }, STAFF);
      return rma._id.toString();
    }

    it('giao thành công: khách trả đúng giá GHN báo; còn lại = tiền khách đưa − hãng thu − bao bì', async () => {
      const { web, groupId } = await placeOrder(1);
      const shipment = await carrierSays(await ship(groupId, 1), 1, 'delivered');
      const { current } = await summary();
      const packaging = -current.totals.packaging;
      expect(packaging).toBeGreaterThanOrEqual(5_000);
      expect(current.totals).toMatchObject({ revenue: PRICE, shipping_difference: web.totalAmount - PRICE - feeOf(shipment) });
      expect(current.totals.remaining).toBe(web.totalAmount - feeOf(shipment) - packaging);
      expect(current.deliveredOrders).toBe(1);
      // Chi tiết đơn cộng từ đúng các dòng đó.
      expect((await money().group(groupId)).totals).toEqual(current.totals);
      const byDay = await money().ordersByDay(undefined, new Date(Date.now() + 60_000).toISOString());
      expect(byDay.total).toMatchObject({ ordersReceived: 1, receivedVnd: PRICE, ordersDelivered: 1, revenueNetVnd: PRICE, whereNow: { delivered: 1 }, progress: { packed: 1, shipped: 1, delivered: 1 } });
    });

    it('đơn hủy: đếm riêng theo sàn, không tính vào tiền', async () => {
      const { orderId } = await placeOrder(1);
      await col('orders').updateOne({ _id: orderId }, { $set: { status: 'canceled' } });
      const { total, days } = await money().ordersByDay(undefined, new Date(Date.now() + 60_000).toISOString());
      expect(total).toMatchObject({ ordersReceived: 1, ordersCounted: 0, receivedVnd: 0, whereNow: { canceled: 1 } });
      expect(total.byPlatform).toEqual([{ platform: PLATFORM, ordersReceived: 1, ordersCanceled: 1, ordersCounted: 0, receivedVnd: 0, unitsSold: 0, ordersDelivered: 0, revenueNetVnd: 0 }]);
      expect(days.at(-1)?.byPlatform).toEqual(total.byPlatform);
    });

    it('AOFP-762: số món đã bán và sản phẩm bán chạy bỏ đơn hủy, chờ thanh toán; đơn của kỳ trước nằm ở kỳ trước', async () => {
      const { orderId } = await placeOrder(2);
      const template = must(await col('orders').findOne<{ items: Record<string, unknown>[] }>({ _id: orderId }), 'đơn');
      const DAY = 24 * 60 * 60 * 1000;
      const copy = (no: string, over: Record<string, unknown>): Record<string, unknown> => ({
        ...template, _id: new Types.ObjectId(), platform_order_id: `E2E-762-${no}`, consolidated_group_id: null, consolidation_key: `e2e-762-${no}`, ...over,
      });
      const item = (sku: string, quantity: number, unit_price: number): Record<string, unknown> => ({ ...template.items[0], sku, name: `Hàng ${sku}`, quantity, unit_price });
      await col('orders').insertMany([
        copy('1', { items: [item(TEE, 3, 100_000), item(SKU, 1, PRICE), item(SKU, 1, PRICE)] }),
        copy('2', { status: 'canceled', items: [item(TEE, 50, 100_000)] }),
        copy('3', { status: 'unpaid', items: [item(TEE, 50, 100_000)] }),
        copy('4', { platform: 'lazada', total_amount: 90_000, items: [item(TEE, 1, 80_000)] }),
        copy('5', { created_at: new Date(Date.now() - 10 * DAY), items: [item(TEE, 7, 100_000)] }),
      ]);
      const to = new Date(Date.now() + 60_000);
      const from = new Date(to.getTime() - 7 * DAY);
      const { total, previous, topProducts, returns: slips } = await money().ordersByDay(from.toISOString(), to.toISOString());
      expect(total).toMatchObject({ ordersReceived: 5, ordersCounted: 3, unitsSold: 8, receivedVnd: 2 * PRICE + 700_000 + 90_000, progress: { packed: 0, shipped: 0, delivered: 0 } });
      expect(previous).toMatchObject({ ordersReceived: 1, ordersCounted: 1, unitsSold: 7, receivedVnd: 700_000 });
      expect(topProducts.map((p) => [p.sku, p.quantity, p.revenueVnd, p.orders])).toEqual([[SKU, 4, 4 * PRICE, 2], [TEE, 4, 380_000, 2]]);
      expect(slips).toEqual({ closed: 0, rate: null, byType: [] });
      for (const key of ['ordersCounted', 'receivedVnd', 'unitsSold'] as const) {
        expect(total.byPlatform.reduce((sum, row) => sum + row[key], 0)).toBe(total[key]);
      }
      const summary762 = await app.get(DashboardService).summary(from.toISOString(), to.toISOString());
      expect(summary762.sales.topProducts).toEqual(topProducts);
      expect([summary762.sales.current.unitsSold, summary762.sales.previous.unitsSold]).toEqual([8, 7]);
      // Khoảng chưa trọn ngày (6 ngày 12 giờ): khoảng so sánh cùng khung giờ, đơn nằm giữa hai khoảng không tính vào bên nào.
      await col('orders').insertOne(copy('6', { created_at: new Date(to.getTime() - 6.7 * DAY), items: [item(TEE, 9, 100_000)] }));
      const partial = await money().ordersByDay(new Date(to.getTime() - 6.5 * DAY).toISOString(), to.toISOString());
      expect([partial.total.ordersReceived, partial.total.unitsSold]).toEqual([5, 8]);
      expect([partial.previous.ordersReceived, partial.previous.unitsSold]).toEqual([1, 7]);
      // Lọc theo ngày đi qua index created_at, không quét cả bảng.
      const plan = await col('orders').find({ created_at: { $gte: from, $lt: to }, origin: { $ne: 'replacement' }, is_demo: { $ne: true } }).explain('queryPlanner');
      expect(JSON.stringify(plan)).toContain('IXSCAN');
    });

    it('trả hoàn tiền, thùng còn tốt: lỗ = ship về (bằng ship đi) + vật tư; khung tiền ra đúng số lỗ', async () => {
      const { web, orderId, groupId } = await placeOrder(1);
      const shipment = await carrierSays(await ship(groupId, 1), 1, 'delivered');
      const rmaId = await returnGoods(web, orderId, 'defective', InspectionResult.RESTOCK, true);
      const slip = (await app.get(ReturnsController).get(rmaId, owner)) as { cost: { totalVnd: number; returnShipping: { amountVnd: number; source: string } } };
      expect(slip.cost.returnShipping).toMatchObject({ amountVnd: feeOf(shipment), source: 'outbound' });
      const { current } = await summary();
      expect(current.totals).toMatchObject({ revenue: 0, return_shipping: -feeOf(shipment), box_recovered: 5_000 });
      expect(current.totals.remaining).toBe(current.totals.shipping_difference - slip.cost.totalVnd);
      expect(current.returnLoss).toMatchObject({ totalVnd: slip.cost.totalVnd, count: 1, byReason: [{ reasonCode: 'defective' }] });
      const byDay = await money().ordersByDay(undefined, new Date(Date.now() + 60_000).toISOString());
      expect(byDay.returns).toEqual({ closed: 1, rate: 1, byType: [{ type: 'return_refund', count: 1 }] });
      expect(byDay.total.unitsSold).toBe(1); // khách trả vẫn tính là đã bán

      // Nhân viên kho không nhận được số tiền lỗ; danh sách của chủ shop có dòng tổng.
      expect(await app.get(ReturnsController).get(rmaId, warehouse)).not.toHaveProperty('cost');
      expect((await app.get(ReturnsController).list({}, owner)).totals).toMatchObject({ lossVnd: slip.cost.totalVnd, countedCount: 1, refundedVnd: PRICE });
      expect(await app.get(ReturnsController).list({}, warehouse)).not.toHaveProperty('totals');

      // Sửa phí thật → mọi nơi đổi theo; lịch sử chỉ chủ shop thấy.
      await app.get(ReturnsController).setReturnFee(rmaId, { amount_vnd: 11_000, note: 'Theo hóa đơn GHN' }, owner);
      expect((await summary()).current.totals.return_shipping).toBe(-11_000);
      const seen = async (user: never): Promise<string[]> => (await app.get(HistoryService).list(user, {})).items.filter((i) => i.action === 'return.shipping_fee_updated').map((i) => i.summary);
      expect(await seen(owner)).toEqual([expect.stringContaining('11.000 ₫')]);
      expect(await seen(warehouse)).toEqual([]);
    });

    it('khách đổi ý, kho kiểm không đạt: không hoàn, doanh thu giữ nguyên, vẫn mất ship về và thùng', async () => {
      const { web, orderId, groupId } = await placeOrder(1);
      const shipment = await carrierSays(await ship(groupId, 1), 1, 'delivered');
      await returnGoods(web, orderId, 'changed_mind', InspectionResult.DISCARD, false);
      const { current, notCounted } = await summary();
      expect(current.totals).toMatchObject({ revenue: PRICE, return_shipping: -feeOf(shipment), box_recovered: 0 });
      expect(notCounted.damagedUnits).toBe(1);
    });

    it('đổi hàng do shop giao sai: chưa gửi hàng đổi thì chưa tính; gửi xong cộng ship về, ship gửi đổi và bao bì mới', async () => {
      const { web, orderId, groupId } = await placeOrder(1);
      const shipment = await carrierSays(await ship(groupId, 1), 1, 'delivered');
      const normal = (await summary()).current.totals;
      const rmaId = await returnGoods(web, orderId, 'wrong_item', InspectionResult.RESTOCK, false, 'exchange');
      expect((await summary()).current.totals).toEqual(normal);
      const slip = must(await col('return_requests').findOne({ _id: new Types.ObjectId(rmaId) }), 'phiếu');
      const again = await carrierSays(await ship(String(slip.replacement_group_id), 1), 1, 'delivered');
      const { current } = await summary();
      expect(current.totals).toMatchObject({
        revenue: PRICE,
        shipping_difference: normal.shipping_difference, // ship gửi hàng đổi nằm ở dòng trả về và hàng đổi
        return_shipping: -(feeOf(shipment) + feeOf(again)),
        packaging: 2 * normal.packaging,
      });
      const cost = (await app.get(ReturnsController).get(rmaId, owner)) as { cost: { totalVnd: number } };
      expect(cost.cost.totalVnd).toBe(feeOf(shipment) + feeOf(again) - 2 * normal.packaging);
    });

    it('kiện mất: trừ bao bì ngay; bồi thường nhập sau vẫn vào ngày xác nhận mất', async () => {
      const { groupId } = await placeOrder(1);
      let shipment = await ship(groupId, 1);
      shipment = await carrierSays(shipment, 1, 'lost');
      const id = shipment._id.toString();
      await expect(lost.setCompensation(id, 1, 100_000, null, COORDINATOR)).rejects.toMatchObject({ errorCode: 'SHP_COMPENSATION_NOT_ALLOWED' });
      await lost.confirm(id, 1, 'GHN xác nhận mất', COORDINATOR);
      // Mất từ 3 ngày trước, hôm nay mới nhập tiền.
      const lostAt = new Date(Date.now() - 3 * 86_400_000);
      await col('shipments').updateOne({ _id: shipment._id }, { $set: { 'carrier_parcels.0.lost_confirmed_at': lostAt } });
      const before = await summary();
      expect(before.current.totals.remaining).toBe(before.current.totals.packaging);
      expect(before.current.totals.packaging).toBeLessThan(0);
      expect(before.notCounted.lostParcelsWithoutCompensation).toBe(1);

      await app.get(ShipmentsController).setCompensation(id, 1, { amount_vnd: 200_000 }, owner);
      const today = await money().summary(new Date(Date.now() - 86_400_000).toISOString(), new Date(Date.now() + 60_000).toISOString());
      expect(today.current.totals.remaining).toBe(0);
      const after = await summary();
      expect(after.current.totals.remaining).toBe(200_000 + before.current.totals.packaging);
      const list = (await app.get(ShipmentsController).lostList({})) as { items: { compensationHistory: unknown[]; losses: { state: string; items: { name: string }[] }[] }[]; totals: unknown };
      expect(list.totals).toEqual({ parcels: 1, compensatedVnd: 200_000, withoutCompensation: 0 });
      expect(list.items[0]).toMatchObject({ compensationVnd: 200_000, losses: [{ state: 'waiting', items: [{ name: 'Giày e2e' }] }] });
      expect(list.items[0]?.compensationHistory).toHaveLength(1);
      // Vận đơn trả cho Điều phối không có tiền bồi thường.
      expect(JSON.stringify(await app.get(ShipmentsController).get(id))).not.toContain('compensation');
    });

    it('giao thất bại, kho kiểm xong: shop chịu ship đi + ship về bằng nhau, tính vào ngày kho nhận lại', async () => {
      const { groupId } = await placeOrder(1);
      let shipment = await ship(groupId, 1);
      const fee = feeOf(shipment);
      shipment = await carrierSays(shipment, 1, 'returned');
      await shipments.receiveReturn(shipment._id.toString(), shipment.__v, { userId: STAFF, role: UserRole.WAREHOUSE_STAFF });
      await restockWaiting();
      expect((await summary()).current.totals.remaining).toBe(0); // chưa kiểm: chưa tính
      expect((await summary()).notCounted.returnsNotInspected).toBe(1);
      const row = must(await col('return_requests').findOne({ type: 'failed_delivery' }), 'phiếu hoàn');
      const bin = await shoeBin();
      await returns.inspect(String(row._id), {
        expected_version: Number(row.__v),
        lines: [{ seller_sku: SKU, quantity: 1, result: InspectionResult.RESTOCK, warehouse_id: warehouseId.toString(), bin_location_id: bin }],
        box_state: 'own_reusable',
        packaging: [{ material_code: BOX, quantity: 1, grade: 'A', old_label_removed: true, warehouse_id: warehouseId.toString(), reuse_cycle_seen: 0 } as never],
      }, STAFF);
      const { current } = await summary();
      expect(current.totals).toMatchObject({ revenue: 0, shipping_difference: -fee, return_shipping: -fee, box_recovered: -current.totals.packaging });
      expect(current.totals.remaining).toBe(-2 * fee); // thùng nhập lại, bịch do nhân viên mở: không lỗ bao bì
      expect(current.returnLoss.totalVnd).toBe(2 * fee);
    });

    describe('tiền lời', () => {
      const COST = 100_000;
      const admin = { userId: new Types.ObjectId().toString(), role: UserRole.ADMIN, email: 'a@e2e.invalid' } as never;
      const profitNow = async (): Promise<MoneySummary['current']['profit']> => (await summary()).current.profit;

      /** Hai lô giày 100.000 đ, lô cũ còn 1 cái. Áo để tồn không có lô nên chưa có giá. */
      async function priceShoes(first = COST, second = COST): Promise<Types.ObjectId[]> {
        const row = must(await col('sku_bin_assignments').findOne<{ _id: Types.ObjectId; bin_location_id: Types.ObjectId }>({ seller_sku: SKU }), 'dòng tồn');
        const lots = (await model('StockLot').create([
          { quantity: 1, vnd: first, code: 'LO-A', day: 1 },
          { quantity: 9, vnd: second, code: 'LO-B', day: 2 },
        ].map((l) => ({
          warehouse_id: warehouseId, assignment_id: row._id, bin_location_id: row.bin_location_id, platform: PLATFORM, shop_id: SHOP, seller_sku: SKU, master_sku: null,
          lot_code: l.code, received_at: new Date(Date.UTC(2026, 10, l.day)), quantity_received: l.quantity, quantity_remaining: l.quantity, source: 'receipt', receipt_id: new Types.ObjectId(),
          unit_cost_vnd: l.vnd, unit_cost_source: 'estimated',
        })))) as { _id: Types.ObjectId }[];
        return lots.map((l) => l._id);
      }
      interface LotRow { _id: Types.ObjectId; assignment_id: Types.ObjectId; root_lot_id?: Types.ObjectId | null; source: string; lot_code: string; unit_cost_vnd: number | null; unit_cost_source: string | null; cost_history?: object[] }
      const lotRows = (): Promise<LotRow[]> => col('stock_lots').find<LotRow>({ seller_sku: SKU }).sort({ _id: 1 }).toArray();

      it('2 món từ 2 lô khác giá: trừ đúng giá từng lô, "còn lại" không đổi, danh sách cộng lại bằng khối tiền lời', async () => {
        await priceShoes(90_000, 110_000);
        const { groupId } = await placeOrder(2);
        let shipment = await ship(groupId, 2);
        for (const no of [1, 2]) shipment = await carrierSays(shipment, no, 'delivered');
        const { current } = await summary();
        expect(current.profit).toEqual({
          goodsCostVnd: -200_000, goodsRestockedVnd: 0, warehouseLossVnd: 0, totalVnd: current.totals.remaining - 200_000, estimatedCostVnd: -200_000, unitsWithoutCost: 0, groupsWithoutGoodsCost: 0,
        });
        const list = await money().entries('goods_cost', {});
        expect([list.total, list.totalVnd]).toEqual([2, -200_000]);
        expect(list.items[0]).toMatchObject({ line: 'goods_cost', sku: SKU, quantity: 1, unitCostVnd: 100_000, lotCodes: expect.arrayContaining(['LO-A', 'LO-B']) as unknown, estimated: true, orders: [{}] });
        expect((await money().group(groupId)).profit).toEqual(current.profit);
      });

      it('đơn đã bán giữ nguyên giá vốn và tiền lời sau khi nhập lô giá khác; khách trả thì cộng lại giá của lô cũ', async () => {
        const [oldLot] = await priceShoes();
        await col('stock_lots').updateMany({ seller_sku: SKU }, { $set: { unit_cost_source: 'entered' } });
        const { web, orderId, groupId } = await placeOrder(1);
        await carrierSays(await ship(groupId, 1), 1, 'delivered');
        const sold = (await summary()).current;
        const soldGroup = await money().group(groupId);
        expect(sold.profit).toMatchObject({ goodsCostVnd: -COST, totalVnd: sold.totals.remaining - COST });

        await col('bin_locations').updateOne({ _id: new Types.ObjectId(await shoeBin()) }, { $set: { capacity: 30 } });
        const row = must(await col('sku_bin_assignments').findOne({ seller_sku: SKU }), 'dòng tồn');
        const restock = (vnd: number): Promise<unknown> => app.get(WarehouseController).restockSku(
          warehouseId.toString(), String(row._id), { quantity: 1, unit_cost_vnd: vnd, confirm_cost_change: true, no_photo_reason_code: 'opening_stock' } as never, admin,
        );
        await restock(3 * COST);
        await restock(COST / 2);
        expect((await lotRows()).map((l) => l.unit_cost_vnd)).toEqual([COST, COST, 3 * COST, COST / 2]);
        const after = (await summary()).current;
        expect([after.totals, after.profit]).toEqual([sold.totals, sold.profit]);
        expect(await money().group(groupId)).toEqual(soldGroup);
        expect((await col('stock_lots').findOne({ _id: oldLot }))?.quantity_remaining).toBe(0); // đơn lấy đúng lô cũ

        await returnGoods(web, orderId, 'defective', InspectionResult.RESTOCK, true);
        expect(await profitNow()).toMatchObject({ goodsCostVnd: -COST, goodsRestockedVnd: COST });
      });

      it('khách trả, nhập lại kho: cộng lại đúng giá vốn đã trừ', async () => {
        await priceShoes();
        const { web, orderId, groupId } = await placeOrder(1);
        await carrierSays(await ship(groupId, 1), 1, 'delivered');
        expect((await profitNow()).goodsCostVnd).toBe(-COST);
        await returnGoods(web, orderId, 'defective', InspectionResult.RESTOCK, true);
        expect(await profitNow()).toMatchObject({ goodsCostVnd: -COST, goodsRestockedVnd: COST, unitsWithoutCost: 0 });
      });

      it('đổi hàng: hàng cũ bỏ, hàng mới gửi xong → mất hai lần giá vốn', async () => {
        await priceShoes();
        const { web, orderId, groupId } = await placeOrder(1);
        await carrierSays(await ship(groupId, 1), 1, 'delivered');
        const rmaId = await returnGoods(web, orderId, 'wrong_item', InspectionResult.DISCARD, false, 'exchange');
        expect((await profitNow()).goodsCostVnd).toBe(-COST); // chưa gửi hàng mới
        const slip = must(await col('return_requests').findOne({ _id: new Types.ObjectId(rmaId) }), 'phiếu');
        await carrierSays(await ship(String(slip.replacement_group_id), 1), 1, 'delivered');
        expect(await profitNow()).toMatchObject({ goodsCostVnd: -2 * COST, goodsRestockedVnd: 0 });
      });

      it('đơn đổi giao thất bại, hàng nhập lại kho: giá vốn hàng đổi được cộng lại', async () => {
        await priceShoes();
        const { web, orderId, groupId } = await placeOrder(1);
        await carrierSays(await ship(groupId, 1), 1, 'delivered');
        const rmaId = await returnGoods(web, orderId, 'wrong_item', InspectionResult.DISCARD, false, 'exchange');
        const slip = must(await col('return_requests').findOne({ _id: new Types.ObjectId(rmaId) }), 'phiếu');
        const again = await carrierSays(await ship(String(slip.replacement_group_id), 1), 1, 'returned');
        await shipments.receiveReturn(again._id.toString(), again.__v, { userId: STAFF, role: UserRole.WAREHOUSE_STAFF });
        await restockWaiting();
        const row = must(await col('return_requests').findOne({ type: 'failed_delivery' }), 'phiếu hoàn');
        await returns.inspect(String(row._id), {
          expected_version: Number(row.__v),
          lines: [{ seller_sku: SKU, quantity: 1, result: InspectionResult.RESTOCK, warehouse_id: warehouseId.toString(), bin_location_id: await shoeBin() }],
          box_state: 'other_packaging',
        }, STAFF);
        expect(await profitNow()).toMatchObject({ goodsCostVnd: -2 * COST, goodsRestockedVnd: COST });
      });

      it('mất hàng: trừ giá vốn vào ngày xác nhận mất; món chưa có giá thì đếm riêng, không coi là 0 đồng', async () => {
        const { groupId } = await placeOrder(1); // không gắn giá
        let shipment = await ship(groupId, 1);
        shipment = await carrierSays(shipment, 1, 'lost');
        expect((await profitNow()).unitsWithoutCost).toBe(0);
        await lost.confirm(shipment._id.toString(), 1, 'GHN xác nhận mất', COORDINATOR);
        expect(await profitNow()).toMatchObject({ goodsCostVnd: 0, unitsWithoutCost: 1 });
        // Tồn đầu kỳ tự tạo không có giá; Admin nhập giá thật thì số cũ đổi theo.
        const opening = must((await lotRows())[0], 'lô');
        expect(opening).toMatchObject({ source: 'opening', unit_cost_vnd: null });
        await app.get(WarehouseController).updateLotCost(warehouseId.toString(), String(opening._id), { unit_cost_vnd: COST, reason: 'Tìm lại được hóa đơn' }, admin);
        expect(await profitNow()).toMatchObject({ goodsCostVnd: -COST, unitsWithoutCost: 0, estimatedCostVnd: 0 });
      });

      it('ba đường hỏng trong kho mỗi đường trừ đúng một lần; lượt lấy bị hủy không tính vào giá vốn', async () => {
        await priceShoes();
        const { groupId } = await placeOrder(1);
        const version = async (): Promise<number> => (await groups.findOrderGroupById(groupId)).__v;
        const pick = (): Promise<unknown> => picking.pickItem(groupId, warehouseId.toString(), SKU, 1, 'barcode', undefined, undefined, STAFF);
        const damage = async (alreadyScanned: boolean): Promise<void> => {
          await picking.reportDamaged(groupId, STAFF, {
            warehouseId: warehouseId.toString(), expectedVersion: await version(), items: [{ sku: SKU, quantity: 1, alreadyScanned, photoUrls: ['https://res.cloudinary.com/x/a.jpg'] }],
          });
        };
        await picking.startPicking(groupId, STAFF, await version());
        await damage(false); // hỏng trên kệ
        await pick();
        await damage(true); // hỏng sau khi quét
        expect(await profitNow()).toMatchObject({ goodsCostVnd: 0, warehouseLossVnd: -2 * COST });
        await pick();
        // Hủy lượt lấy, lấy lại từ đầu: món hỏng của lượt cũ vẫn là mất thật.
        await col('order_groups').updateOne({ _id: new Types.ObjectId(groupId) }, { $inc: { pick_round: 1 } });
        await col('pick_events').updateMany({ order_group_id: new Types.ObjectId(groupId) }, { $set: { restocked_at: new Date() } });
        await pick();
        await db.transaction((session) => groups.adjustPickedUnits(groupId, [{ sku: SKU, quantity: 1 }], { restock: false, kind: 'pack_issue', note: 'rách', actorId: STAFF, session })); // bị loại lúc đóng
        await pick();
        const loss = await money().entries('warehouse_loss', {});
        expect(loss.items.map((i) => i.reason).sort()).toEqual(['damaged_after_pick', 'damaged_on_shelf', 'rejected_at_packing']);
        expect(loss.totalVnd).toBe(-3 * COST);
        expect(loss.items[0]?.orders).toHaveLength(1);

        await picking.confirmPicked(groupId, await version());
        await col('order_groups').updateOne({ _id: new Types.ObjectId(groupId) }, { $set: { fulfillment_status: 'delivered' } });
        await col('shipments').insertOne({
          order_group_id: new Types.ObjectId(groupId), direction: 'forward', status: 'delivered', shipment_code: 'SHP-E2E', delivered_at: new Date(), attempt_count: 1, max_attempts: 2, __v: 0,
        });
        // 1 món tới khách; hai lượt lấy trước không cộng vào.
        expect(await profitNow()).toMatchObject({ goodsCostVnd: -COST, warehouseLossVnd: -3 * COST });
      });

      it('sửa giá lô đã bán một phần và đã chuyển ô: mọi bản sao, lô hàng hoàn và tiền lời đổi theo, có lịch sử', async () => {
        const [first, second] = await priceShoes();
        const { groupId } = await placeOrder(2);
        let shipment = await ship(groupId, 2); // 1 từ LO-A, 1 từ LO-B
        for (const no of [1, 2]) shipment = await carrierSays(shipment, no, 'delivered');
        // Chuyển ô hai lần: lô ở ô thứ ba vẫn trỏ về LO-B.
        const from = must(await col('sku_bin_assignments').findOne({ seller_sku: SKU }), 'dòng tồn');
        const zone = must(await col('warehouse_zones').findOne({}), 'khu');
        const bins = await model('BinLocation').create([2, 3].map((n) => ({
          warehouse_id: warehouseId, zone_id: zone._id, bin_code: `A-01-0${String(n)}`, aisle: 'A', rack: 1, level: n, is_active: true, capacity: 50,
        }))) as unknown as { _id: Types.ObjectId }[];
        const warehouseApi = app.get(WarehouseService);
        await warehouseApi.transferStock(warehouseId.toString(), String(from._id), { to_bin_location_id: String(bins[0]?._id), quantity: 4 }, STAFF);
        const mid = must(await col('sku_bin_assignments').findOne({ bin_location_id: bins[0]?._id }), 'ô giữa');
        await warehouseApi.transferStock(warehouseId.toString(), String(mid._id), { to_bin_location_id: String(bins[1]?._id), quantity: 2 }, STAFF);
        expect((await lotRows()).filter((l) => l.source === 'transfer').map((l) => String(l.root_lot_id))).toEqual([String(second), String(second)]);
        // Lô chuyển ô tạo trước khi có lô gốc: phải nhận ra được qua mã, ngày, SKU.
        await col('stock_lots').updateOne({ assignment_id: mid._id }, { $unset: { root_lot_id: '' } });
        const last = must((await lotRows()).at(-1), 'lô cuối');
        await col('stock_lots').updateOne({ _id: last._id }, { $set: { root_lot_id: must((await lotRows()).find((l) => l.assignment_id.equals(mid._id)), 'lô giữa')._id } });

        const { lots } = await app.get(WarehouseController).updateLotCost(warehouseId.toString(), String(last._id), { unit_cost_vnd: 130_000, reason: 'Gõ nhầm giá' }, admin);
        expect(lots).toHaveLength(3);
        const after = await lotRows();
        expect(after.filter((l) => l.lot_code === 'LO-B').map((l) => [l.unit_cost_vnd, l.unit_cost_source])).toEqual([1, 2, 3].map(() => [130_000, 'entered']));
        expect(after.find((l) => l._id.equals(first))).toMatchObject({ unit_cost_vnd: COST, unit_cost_source: 'estimated' });
        expect(after.at(-1)?.cost_history).toMatchObject([{ from_vnd: COST, to_vnd: 130_000, from_source: 'estimated', reason: 'Gõ nhầm giá', auto: false }]);
        expect(await profitNow()).toMatchObject({ goodsCostVnd: -230_000, estimatedCostVnd: -COST });

        // Lịch sử thao tác: Chủ cửa hàng thấy, nhân viên kho không thấy.
        const seen = async (user: never): Promise<string[]> => (await app.get(HistoryService).list(user, {})).items.filter((i) => i.action === 'stock_lot.unit_cost_updated').map((i) => i.summary);
        expect(await seen(owner)).toEqual([expect.stringContaining('130.000 ₫')]);
        expect(await seen(warehouse)).toEqual([]);
        expect(await app.get(HistoryService).exportCsv(owner, {})).toContain('130.000');
        expect(await app.get(HistoryService).exportCsv(warehouse, {})).not.toMatch(/unit_cost|130\.000/);
        // Nhân viên kho không nhận được giá ở danh sách lô, kể cả lịch sử sửa.
        const forStaff = JSON.stringify(await app.get(WarehouseController).listLots(warehouseId.toString(), {}, warehouse));
        expect(forStaff).not.toMatch(/cost/i);
        expect(await app.get(WarehouseController).listLots(warehouseId.toString(), {}, owner)).toEqual(expect.arrayContaining([expect.objectContaining({ unitCostVnd: 130_000, costHistory: [expect.objectContaining({ toVnd: 130_000 })] })]));
      });

      it('hàng hoàn lấy giá theo lô đã bán: sửa giá lô gốc thì lô hoàn đổi theo', async () => {
        const [first] = await priceShoes();
        const { web, orderId, groupId } = await placeOrder(1);
        await carrierSays(await ship(groupId, 1), 1, 'delivered');
        await returnGoods(web, orderId, 'defective', InspectionResult.RESTOCK, true);
        const back = must((await lotRows()).find((l) => l.source === 'return'), 'lô hoàn');
        expect(back).toMatchObject({ unit_cost_vnd: COST, origin_lots: [{ lot_id: first }] });
        await app.get(WarehouseController).updateLotCost(warehouseId.toString(), String(first), { unit_cost_vnd: 70_000, reason: 'Giá thật trên hóa đơn' }, admin);
        expect((await lotRows()).find((l) => l._id.equals(back._id))).toMatchObject({ unit_cost_vnd: 70_000, unit_cost_source: 'entered', cost_history: [{ auto: true }] });
        expect(await profitNow()).toMatchObject({ goodsCostVnd: -70_000, goodsRestockedVnd: 70_000 });
      });

      /** Kho nhận kiện giao thất bại rồi kiểm từng món. */
      async function inspectFailed(shipment: ShipmentDocument, result: InspectionResult): Promise<void> {
        await shipments.receiveReturn(shipment._id.toString(), shipment.__v, { userId: STAFF, role: UserRole.WAREHOUSE_STAFF });
        await restockWaiting();
        const row = must(await col('return_requests').findOne({ type: 'failed_delivery' }), 'phiếu hoàn');
        expect((await profitNow()).goodsRestockedVnd).toBe(0); // chưa kiểm: chưa tính
        await returns.inspect(String(row._id), {
          expected_version: Number(row.__v),
          lines: [{ seller_sku: SKU, quantity: 1, result, ...(result === InspectionResult.RESTOCK ? { warehouse_id: warehouseId.toString(), bin_location_id: await shoeBin() } : {}) }],
          box_state: 'other_packaging',
        }, STAFF);
      }

      it.each([
        ['hoàn tiền, hàng phải bỏ', 'defective', 0],
        ['khách làm hỏng nên không hoàn tiền', 'changed_mind', PRICE],
      ])('khách trả, %s: giá vốn trừ một lần, không trừ thêm khoản lỗ', async (_name, reason, revenue) => {
        await priceShoes();
        const { web, orderId, groupId } = await placeOrder(1);
        await carrierSays(await ship(groupId, 1), 1, 'delivered');
        await returnGoods(web, orderId, reason, InspectionResult.DISCARD, false);
        const { current } = await summary();
        expect(current.totals.revenue).toBe(revenue);
        expect(current.profit).toMatchObject({ goodsCostVnd: -COST, goodsRestockedVnd: 0, warehouseLossVnd: 0, totalVnd: current.totals.remaining - COST });
      });

      it('ô lỗ: từng khoản đúng nguồn, mở danh sách ra cộng lại bằng tổng, không làm đổi tiền lời', async () => {
        await priceShoes();
        const { web, orderId, groupId } = await placeOrder(2);
        let shipment = await ship(groupId, 2);
        shipment = await carrierSays(shipment, 1, 'delivered');
        shipment = await carrierSays(shipment, 2, 'lost');
        shipment = await lost.confirm(shipment._id.toString(), 2, 'GHN xác nhận mất', COORDINATOR);
        await lost.decide(must(lossesOf(shipment)[0], 'phần mất').loss_id, 'decline', COORDINATOR);
        await returnGoods(web, orderId, 'defective', InspectionResult.DISCARD, false);
        const { current } = await summary();
        const kind = (name: string): number => current.loss.byKind.find((k) => k.kind === name)?.lossVnd ?? -1;
        expect([kind('discarded_goods'), kind('lost_goods'), kind('warehouse_loss')]).toEqual([COST, COST, 0]);
        // Ship và bao bì của phiếu trả = "lỗ do trả hàng" đang có; phần bao bì còn lại là của kiện mất.
        const lostPacking = -(await money().entries('packaging', {})).items.filter((i) => i.reason === 'lost').reduce((sum, i) => sum + i.amountVnd, 0);
        expect(kind('return_shipping') + kind('failed_delivery') + kind('packaging')).toBe(current.returnLoss.totalVnd + lostPacking);
        const list = await money().lossList({ limit: 100 });
        expect(list.totalVnd).toBe(current.loss.totalVnd);
        expect((await money().lossList({ kind: 'lost_goods' })).items).toMatchObject([{ lossVnd: COST, reason: 'lost', orders: [{ id: String(orderId) }] }]);
        expect(current.profit).toMatchObject({ goodsCostVnd: -2 * COST, totalVnd: current.totals.remaining - 2 * COST });
      });

      it('khách làm hỏng nên không được hoàn tiền: hàng bỏ không phải khoản lỗ của shop', async () => {
        await priceShoes();
        const { web, orderId, groupId } = await placeOrder(1);
        await carrierSays(await ship(groupId, 1), 1, 'delivered');
        await returnGoods(web, orderId, 'changed_mind', InspectionResult.DISCARD, false);
        expect((await summary()).current.loss.byKind.find((k) => k.kind === 'discarded_goods')?.lossVnd).toBe(0);
      });

      it('ô dự kiến: đơn đã giao lấy số thật, đơn chưa giao lấy giá vốn của lô còn hàng', async () => {
        await priceShoes();
        const done = await placeOrder(1);
        await carrierSays(await ship(done.groupId, 1), 1, 'delivered');
        await placeOrder(1, variantId, 'Trần Mai');
        const { current, expected } = await summary();
        expect(expected).toMatchObject({
          ordersPlaced: 2, ordersDelivered: 1, ordersPending: 1,
          revenue: { doneVnd: PRICE, ifAllDeliveredVnd: 2 * PRICE },
          pending: { revenueVnd: PRICE, goodsCostVnd: -COST, packagingVnd: current.totals.packaging, shippingDifferenceVnd: 0 },
          estimate: { packagingPerOrderVnd: -current.totals.packaging, ordersWithoutPacking: 1, ordersWithEstimatedCost: 1, unitsWithoutCost: 0 },
        });
        expect(expected.profit.doneVnd).toBe(current.profit.totalVnd);
        expect(expected.profit.ifAllDeliveredVnd).toBe(current.profit.totalVnd + PRICE - COST + current.totals.packaging);
      });

      it('chỉ hoàn tiền, khách giữ hàng: mất doanh thu và mất giá vốn', async () => {
        await priceShoes();
        const { web, orderId, groupId } = await placeOrder(1);
        await carrierSays(await ship(groupId, 1), 1, 'delivered');
        const rmaId = await returnGoods(web, orderId, 'defective', InspectionResult.DISCARD, false);
        // Website không còn cho chọn loại này, chỉ phiếu cũ mới có.
        await col('return_requests').updateOne({ _id: new Types.ObjectId(rmaId) }, { $set: { type: 'refund_only', inspection: [] } });
        const { current } = await summary();
        expect(current.totals.revenue).toBe(0);
        expect(current.profit).toMatchObject({ goodsCostVnd: -COST, goodsRestockedVnd: 0 });
      });

      it('đổi hàng, hàng cũ nhập lại kho: trừ hai món, cộng lại một, đều vào ngày giao của đơn gốc', async () => {
        await priceShoes();
        const { web, orderId, groupId } = await placeOrder(1);
        await carrierSays(await ship(groupId, 1), 1, 'delivered');
        const rmaId = await returnGoods(web, orderId, 'wrong_item', InspectionResult.RESTOCK, false, 'exchange');
        const slip = must(await col('return_requests').findOne({ _id: new Types.ObjectId(rmaId) }), 'phiếu');
        await carrierSays(await ship(String(slip.replacement_group_id), 1), 1, 'delivered');
        const first = new Date(Date.now() - 3 * 86_400_000);
        await col('shipments').updateOne({ order_group_id: new Types.ObjectId(groupId) }, { $set: { delivered_at: first } });
        expect(await profitNow()).toMatchObject({ goodsCostVnd: -2 * COST, goodsRestockedVnd: COST });
        const list = await money().entries('goods_cost', {});
        expect(list.items.map((i) => [i.reason, i.date])).toEqual(expect.arrayContaining([['delivered', first], ['exchange', first]]));
      });

      it.each([
        ['nhập lại kho', InspectionResult.RESTOCK, 0],
        ['phải bỏ', InspectionResult.DISCARD, -COST],
      ])('giao thất bại, hàng %s: ghi vào ngày kho nhận lại', async (_name, result, net) => {
        await priceShoes();
        const { groupId } = await placeOrder(1);
        await inspectFailed(await carrierSays(await ship(groupId, 1), 1, 'returned'), result);
        const back = new Date(Date.now() - 2 * 86_400_000);
        await col('shipments').updateOne({ order_group_id: new Types.ObjectId(groupId) }, { $set: { returned_at: back } });
        await col('return_requests').updateOne({ order_group_id: new Types.ObjectId(groupId) }, { $set: { created_at: back } });
        const profit = await profitNow();
        expect([profit.goodsCostVnd, profit.goodsCostVnd + profit.goodsRestockedVnd]).toEqual([-COST, net]);
        expect((await money().entries('goods_cost', {})).items).toMatchObject([{ reason: 'failed_delivery', date: back }]);
      });

      it('mất hàng rồi gửi lại, khách nhận được: mỗi món rời kho trừ một lần', async () => {
        await priceShoes();
        const { groupId } = await placeOrder(1);
        let shipment = await carrierSays(await ship(groupId, 1), 1, 'lost');
        shipment = await lost.confirm(shipment._id.toString(), 1, 'GHN xác nhận mất', COORDINATOR);
        await lost.decide(must(lossesOf(shipment)[0], 'phần mất').loss_id, 'resend', COORDINATOR);
        expect((await profitNow()).goodsCostVnd).toBe(-COST);
        const resend = must(await col('orders').findOne({ resend_root_order_id: { $ne: null } }), 'đơn gửi lại');
        await carrierSays(await ship(String(resend.consolidated_group_id), 1), 1, 'delivered');
        const { current } = await summary();
        expect(current.totals.revenue).toBe(PRICE);
        expect(current.profit.goodsCostVnd).toBe(-2 * COST);
        expect((await money().entries('goods_cost', {})).items.map((i) => i.reason).sort()).toEqual(['delivered', 'lost']);
      });

      it('hai kiện, một tới khách một quay về: mỗi phần đúng ngày của nó', async () => {
        await priceShoes(90_000, 95_001);
        const { groupId } = await placeOrder(2);
        let shipment = await carrierSays(await ship(groupId, 2), 1, 'delivered');
        shipment = await carrierSays(shipment, 2, 'returned');
        await inspectFailed(shipment, InspectionResult.RESTOCK);
        const [delivered, back] = [6, 2].map((n) => new Date(Date.now() - n * 86_400_000));
        await col('shipments').updateOne({ _id: shipment._id }, { $set: { returned_at: back, 'carrier_parcels.0.carrier_status_at': delivered } });
        await col('return_requests').updateOne({ order_group_id: new Types.ObjectId(groupId) }, { $set: { created_at: back } });
        const cost = (await money().entries('goods_cost', {})).items;
        expect(cost.map((i) => [i.date, i.reason])).toEqual([[back, 'failed_delivery'], [delivered, 'delivered']]);
        const profit = await profitNow();
        expect(profit.goodsCostVnd).toBe(-185_001);
        expect(profit.goodsRestockedVnd).toBe(-(cost[0]?.amountVnd ?? 0));
        const recent = await money().summary(new Date(Date.now() - 4 * 86_400_000).toISOString(), new Date(Date.now() + 60_000).toISOString());
        expect(recent.current.profit.goodsCostVnd + recent.current.profit.goodsRestockedVnd).toBe(0);
      });

      it('nhóm gộp hai đơn: mỗi đơn một phần giá vốn, không nhân đôi', async () => {
        const row = must(await col('sku_bin_assignments').findOne<{ _id: Types.ObjectId; bin_location_id: Types.ObjectId }>({ seller_sku: TEE }), 'dòng tồn');
        await model('StockLot').create({
          warehouse_id: warehouseId, assignment_id: row._id, bin_location_id: row.bin_location_id, platform: PLATFORM, shop_id: SHOP, seller_sku: TEE, master_sku: null, lot_code: 'LO-T',
          received_at: new Date('2026-11-01'), quantity_received: 10, quantity_remaining: 10, source: 'receipt', unit_cost_vnd: 40_000, unit_cost_source: 'entered',
        });
        const first = await placeOrder(1, teeId, 'Nguyễn Lan');
        const second = await placeOrder(1, teeId, 'nguyen lan');
        expect(second.groupId).toBe(first.groupId);
        await carrierSays(await ship(first.groupId, 2, TEE), 1, 'delivered');
        expect((await profitNow()).goodsCostVnd).toBe(-80_000);
        const { items } = await money().entries('goods_cost', {});
        expect(items.map((i) => [i.amountVnd, i.orders.length])).toEqual([[-40_000, 1], [-40_000, 1]]);
      });

      it('khách trả 2 món, kho nhập lại được 1: chỉ cộng lại 1', async () => {
        await priceShoes();
        const { web, orderId, groupId } = await placeOrder(2);
        let shipment = await ship(groupId, 2);
        for (const no of [1, 2]) shipment = await carrierSays(shipment, no, 'delivered');
        await pushToWebsite();
        await http('post', `/storefront/orders/${web.id}/returns`).send({ type: 'return_refund', items: [{ sku: SKU, quantity: 2, reason_code: 'defective' }] }).expect(201);
        await returnsSync.syncShop(PLATFORM, SHOP);
        const row = must(await col('return_requests').findOne({ source_order_id: orderId }), 'phiếu trả');
        let rma = await returns.approve(String(row._id), Number(row.__v), COORDINATOR.userId);
        rma = await returns.receive(rma._id.toString(), rma.__v, STAFF);
        await returns.inspect(rma._id.toString(), {
          expected_version: rma.__v,
          lines: [
            { seller_sku: SKU, quantity: 1, result: InspectionResult.RESTOCK, warehouse_id: warehouseId.toString(), bin_location_id: await shoeBin() },
            { seller_sku: SKU, quantity: 1, result: InspectionResult.DISCARD },
          ],
          box_state: 'other_packaging',
        }, STAFF);
        expect(await profitNow()).toMatchObject({ goodsCostVnd: -2 * COST, goodsRestockedVnd: COST, groupsWithoutGoodsCost: 0 });
      });

      it('nhóm mẫu trình diễn không tính vào hàng hỏng', async () => {
        await priceShoes();
        const { groupId } = await placeOrder(1);
        const id = new Types.ObjectId(groupId);
        await col('pick_events').insertOne({ order_group_id: id, seller_sku: SKU, scanned_quantity: -1, kind: 'pack_issue', pick_round: 0, lot_allocations: [], created_at: new Date(), restocked_at: null });
        expect((await profitNow()).unitsWithoutCost).toBe(1);
        await col('order_groups').updateOne({ _id: id }, { $set: { is_demo: true } });
        expect((await profitNow()).unitsWithoutCost).toBe(0);
      });
    });

    it('2 đơn chung 1 thùng: khách trả ship 2 lần, hãng thu 1 lần → chênh lệch dương, bao bì tính 1 lần', async () => {
      const first = await placeOrder(1, teeId, 'Nguyễn Lan');
      const second = await placeOrder(1, teeId, 'nguyen lan');
      expect(second.groupId).toBe(first.groupId);
      const shipment = await carrierSays(await ship(first.groupId, 2, TEE), 1, 'delivered');
      expect(shipment.status).toBe('delivered');
      const paid = first.web.totalAmount + second.web.totalAmount;
      const { current } = await summary();
      expect(current.totals).toMatchObject({ revenue: 200_000, shipping_difference: paid - 200_000 - feeOf(shipment) });
      const { items } = await money().entries('shipping_difference', {});
      expect(items).toMatchObject([{ reason: 'merged', orders: [{}, {}] }]);
    });
  });
});
