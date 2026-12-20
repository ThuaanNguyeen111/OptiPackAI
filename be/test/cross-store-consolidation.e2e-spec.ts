import { INestApplication } from '@nestjs/common';
import { getConnectionToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import { Connection, Types } from 'mongoose';
import { AppModule } from '../src/app.module';
import { MarketplacePlatform } from '../src/modules/marketplace-integration/enums/platform.enum';
import { OrderStatus } from '../src/modules/orders/enums/order-status.enum';
import type { MappedOrderFields } from '../src/modules/orders/mappers/lazada-order.mapper';
import { OrderGroupsService } from '../src/modules/order-groups/order-groups.service';
import { OrdersService } from '../src/modules/orders/orders.service';
import { stopScheduledJobs } from './stop-scheduled-jobs';

/**
 * AOFP-393 — kịch bản kiểm chứng: cùng người nhận đặt ở AURELLE và Chợ Phiên → hai đơn vào
 * CHUNG một nhóm gộp, khi SKU của hai shop nối về cùng SKU nội bộ. SKU chưa nối chung, hoặc
 * đơn Lazada cùng người nhận → không gộp.
 */
const AURELLE_SHOP = '200000000101';
const CHOPHIEN_SHOP = '200000000201';
const SKU = 'AOTHUN-001-BE-S';

describe('Gộp đơn AURELLE + Chợ Phiên (e2e, AOFP-393)', () => {
  let app: INestApplication;
  let db: Connection;
  let orders: OrdersService;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    await stopScheduledJobs(app);
    db = app.get<Connection>(getConnectionToken());
    orders = app.get(OrdersService);
  });

  afterAll(async () => {
    await db.dropDatabase();
    await app.close();
  });

  beforeEach(async () => {
    await db.dropDatabase();
    await db.syncIndexes();
  });

  async function mapSku(platform: MarketplacePlatform, shopId: string, sellerSku: string, masterSku: string): Promise<void> {
    await db.model('MarketplaceSkuMapping').create({
      platform,
      shop_id: shopId,
      seller_sku: sellerSku,
      seller_sku_normalized: sellerSku.toUpperCase(),
      master_sku: masterSku,
      created_by: 'e2e',
    });
  }

  function mappedOrder(id: string, sku: string): MappedOrderFields {
    return {
      platform_order_id: id,
      status: OrderStatus.PENDING,
      raw_statuses: ['pending'],
      need_cancel_confirm: false,
      is_cancel_pending: false,
      cancel_trigger_time: null,
      reverse_order_id: null,
      recipient: {
        full_name: 'Nguyễn Thị Lan',
        phone: '0901234567',
        address_line1: '47/88 Nguyễn Văn Đậu',
        city: 'Hồ Chí Minh',
        country: 'VN',
        province_name: 'Hồ Chí Minh',
        district_name: 'Bình Thạnh',
        ward_name: 'Bình Lợi Trung',
      },
      consolidation_key: '',
      items: [{ platform_order_item_id: `${id}-1`, sku, name: 'Áo thun', quantity: 1, unit_price: 100000, status: OrderStatus.PENDING }],
      total_amount: 100000,
      currency: 'VND',
      synced_at: new Date(),
      delivery_option: 'standard',
      promised_delivery_at: null,
    };
  }

  const groupOf = async (orderId: unknown): Promise<string> =>
    String((await db.collection('orders').findOne({ _id: orderId as Types.ObjectId }))?.consolidated_group_id);

  it('SKU nối chung SKU nội bộ → đơn hai website vào chung một nhóm', async () => {
    await mapSku(MarketplacePlatform.AURELLE, AURELLE_SHOP, SKU, 'AOTHUN-001-BE-S');
    await mapSku(MarketplacePlatform.CHOPHIEN, CHOPHIEN_SHOP, SKU, 'AOTHUN-001-BE-S');

    const a = await orders.ingestMappedOrder(MarketplacePlatform.AURELLE, AURELLE_SHOP, new Types.ObjectId(), mappedOrder('710000001', SKU));
    const b = await orders.ingestMappedOrder(MarketplacePlatform.CHOPHIEN, CHOPHIEN_SHOP, new Types.ObjectId(), mappedOrder('720000001', SKU));

    expect(b.consolidated).toBe(true);
    expect(await groupOf(b.order._id)).toBe(await groupOf(a.order._id));
    const group = await db.collection('order_groups').findOne({ _id: new Types.ObjectId(await groupOf(a.order._id)) });
    expect(group?.order_count).toBe(2);
  });

  it('người bán hủy cả nhóm: thiếu đơn chưa thấy thì từ chối, đủ thì hủy hết và báo từng website', async () => {
    await mapSku(MarketplacePlatform.AURELLE, AURELLE_SHOP, SKU, 'AOTHUN-001-BE-S');
    await mapSku(MarketplacePlatform.CHOPHIEN, CHOPHIEN_SHOP, SKU, 'AOTHUN-001-BE-S');
    const a = await orders.ingestMappedOrder(MarketplacePlatform.AURELLE, AURELLE_SHOP, new Types.ObjectId(), mappedOrder('710000004', SKU));
    const b = await orders.ingestMappedOrder(MarketplacePlatform.CHOPHIEN, CHOPHIEN_SHOP, new Types.ObjectId(), mappedOrder('720000004', SKU));
    const groupId = await groupOf(a.order._id);
    const ids = [String(a.order._id), String(b.order._id)];
    const groups = app.get(OrderGroupsService);
    const statuses = async (): Promise<unknown[]> =>
      (await db.collection('orders').find({ consolidated_group_id: new Types.ObjectId(groupId) }).toArray()).map((o) => o.status as unknown);

    // Người bán mới thấy 1 đơn, nhóm đã có 2 → không hủy đơn nào.
    await expect(groups.sellerCancelGroup(groupId, ids.slice(0, 1), 'Hết hàng')).rejects.toMatchObject({ status: 409 });
    expect(await statuses()).toEqual([OrderStatus.PENDING, OrderStatus.PENDING]);

    await groups.sellerCancelGroup(groupId, ids, 'Hết hàng');
    expect(await statuses()).toEqual([OrderStatus.CANCELED, OrderStatus.CANCELED]);
    const group = await db.collection('order_groups').findOne({ _id: new Types.ObjectId(groupId) });
    expect(group?.fulfillment_status).toBe('canceled');
    const pushed = await db.model('MarketplaceStatusOutbox').find({ status: 'canceled_by_seller', reason: 'Hết hàng' }).lean<{ order_id: unknown }[]>();
    expect(pushed.map((row) => String(row.order_id)).sort()).toEqual([...ids].sort());

    // Hủy rồi thì gọi lại bị từ chối, không báo website lần nữa.
    await expect(groups.sellerCancelGroup(groupId, ids, 'Hết hàng')).rejects.toMatchObject({ status: 409 });
  });

  it('SKU Chợ Phiên chưa nối SKU nội bộ → không gộp (tồn/hồ sơ sẽ tra sai shop)', async () => {
    await mapSku(MarketplacePlatform.AURELLE, AURELLE_SHOP, SKU, 'AOTHUN-001-BE-S');

    const a = await orders.ingestMappedOrder(MarketplacePlatform.AURELLE, AURELLE_SHOP, new Types.ObjectId(), mappedOrder('710000002', SKU));
    const b = await orders.ingestMappedOrder(MarketplacePlatform.CHOPHIEN, CHOPHIEN_SHOP, new Types.ObjectId(), mappedOrder('720000002', SKU));

    expect(b.consolidated).toBe(false);
    expect(await groupOf(b.order._id)).not.toBe(await groupOf(a.order._id));
  });

  it('đơn Lazada cùng người nhận vẫn không gộp với đơn website', async () => {
    await mapSku(MarketplacePlatform.AURELLE, AURELLE_SHOP, SKU, 'AOTHUN-001-BE-S');
    await mapSku(MarketplacePlatform.LAZADA, 'lazada-shop', SKU, 'AOTHUN-001-BE-S');

    await orders.ingestMappedOrder(MarketplacePlatform.AURELLE, AURELLE_SHOP, new Types.ObjectId(), mappedOrder('710000003', SKU));
    const lazada = await orders.ingestMappedOrder(MarketplacePlatform.LAZADA, 'lazada-shop', new Types.ObjectId(), mappedOrder('LZ-1', SKU));

    expect(lazada.consolidated).toBe(false);
  });
});
