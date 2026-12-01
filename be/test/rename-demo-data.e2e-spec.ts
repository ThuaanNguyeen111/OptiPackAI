import mongoose, { Types } from 'mongoose';
import { LEGACY_CHANNEL, runDemoCleanup, stockBalance } from '../scripts/rename-demo-data';
import { demoOrderCode } from '../scripts/demo-identifiers';

/**
 * AOFP-354 mục 4.5 — dọn dữ liệu mẫu trong transaction thật (Mongo replica set):
 * xoá kênh storefront-main + trả giữ chỗ, đổi mã DEMO-, tổng tồn không đổi, lỗi thì rollback.
 */
describe('Dọn dữ liệu mẫu (e2e, Mongo replica set)', () => {
  const client = new mongoose.mongo.MongoClient(process.env.MONGODB_URI ?? '');
  const db = (): mongoose.mongo.Db => client.db();
  const warehouse = new Types.ObjectId();
  const demoGroup = new Types.ObjectId();
  const legacyGroup = new Types.ObjectId();

  beforeAll(async () => {
    await client.connect();
  });
  afterAll(async () => {
    await client.close();
  });

  beforeEach(async () => {
    await db().dropDatabase();
    const ins = (name: string, docs: Record<string, unknown>[]): Promise<unknown> => db().collection(name).insertMany(docs);
    await ins('order_groups', [
      { _id: demoGroup, shop_id: 'DEMO-AI-GUIDE', platform: 'lazada', shop_name_snapshot: 'DEMO', packing_blocked_skus: ['DEMO-AO-THUN-M'] },
      { _id: legacyGroup, shop_id: LEGACY_CHANNEL, platform: 'aurelle', shop_name_snapshot: 'Web' },
    ]);
    await ins('orders', [
      { shop_id: 'DEMO-AI-GUIDE', platform_order_id: 'DEMO-AI-11', consolidated_group_id: demoGroup, items: [{ sku: 'DEMO-AO-THUN-M', name: '' }] },
      { shop_id: LEGACY_CHANNEL, platform_order_id: 'SF-1', consolidated_group_id: legacyGroup, items: [] },
    ]);
    await ins('product_master', [{ shop_id: 'DEMO-AI-GUIDE', seller_sku: 'DEMO-AO-THUN-M', platform: 'lazada' }]);
    await ins('sku_bin_assignments', [
      { seller_sku: 'DEMO-AO-THUN-M', quantity_on_hand: 5 },
      { seller_sku: 'REAL-1', quantity_on_hand: 7 },
      { shop_id: LEGACY_CHANNEL, seller_sku: 'OLD-1', quantity_on_hand: 0 },
    ]);
    await ins('product_master', [{ shop_id: LEGACY_CHANNEL, seller_sku: 'OLD-1', platform: 'storefront' }]);
    await ins('stock_reservations', [
      { order_group_id: demoGroup, stock_key: 'DEMO-AO-THUN-M', warehouse_id: warehouse, quantity_reserved: 2, status: 'active' },
      { order_group_id: legacyGroup, stock_key: 'REAL-1', warehouse_id: warehouse, quantity_reserved: 3, status: 'active' },
    ]);
    await db().collection<{ _id: string }>('stock_reservation_totals').insertMany([
      { _id: `${warehouse.toHexString()}|DEMO-AO-THUN-M`, reserved: 2, stock_key: 'DEMO-AO-THUN-M', warehouse_id: warehouse },
      { _id: `${warehouse.toHexString()}|REAL-1`, reserved: 4, stock_key: 'REAL-1', warehouse_id: warehouse },
    ] as never);
    await ins('notifications', [
      { title: 'Kiện DEMO-AI-11 lệch cân', related_entity_id: demoGroup },
      { title: 'Đơn web', related_entity_id: legacyGroup },
    ]);
  });

  it('xoá kênh cũ, trả giữ chỗ, đổi mã mẫu và giữ nguyên tổng tồn', async () => {
    const session = client.startSession();
    try {
      await session.withTransaction(() => runDemoCleanup(db(), session));
    } finally {
      await session.endSession();
    }
    const text = JSON.stringify(await Promise.all(
      ['orders', 'order_groups', 'product_master', 'sku_bin_assignments', 'stock_reservations', 'stock_reservation_totals', 'notifications']
        .map((name) => db().collection(name).find().toArray()),
    ));
    expect(text).not.toMatch(/DEMO-|storefront-main/);
    const order = await db().collection('orders').findOne({ consolidated_group_id: demoGroup });
    expect(order).toMatchObject({ is_demo: true, shop_id: '209900000101', platform_order_id: demoOrderCode('DEMO-AI-11') });
    expect(await db().collection('product_master').findOne({})).toMatchObject({ seller_sku: 'ATHUN-021-TRANG-M', is_demo: true });
    expect(await db().collection('order_groups').countDocuments({ _id: legacyGroup })).toBe(0);
    expect(await db().collection('notifications').countDocuments()).toBe(1);
    const totals = db().collection<{ _id: string }>('stock_reservation_totals');
    expect(await totals.findOne({ _id: `${warehouse.toHexString()}|REAL-1` })).toMatchObject({ reserved: 1 });
    expect(await totals.findOne({ _id: `${warehouse.toHexString()}|ATHUN-021-TRANG-M` })).toMatchObject({ reserved: 2 });
    const check = client.startSession();
    try {
      expect(await stockBalance(db(), check)).toEqual([12, 0, 2, 3]);
    } finally {
      await check.endSession();
    }
  });

  it('kênh cũ còn tồn trên kệ thì dừng, không xoá gì', async () => {
    await db().collection('sku_bin_assignments').updateOne({ seller_sku: 'OLD-1' }, { $set: { quantity_on_hand: 2 } });
    const session = client.startSession();
    try {
      await expect(session.withTransaction(() => runDemoCleanup(db(), session))).rejects.toThrow(/còn tồn/);
    } finally {
      await session.endSession();
    }
    expect(await db().collection('order_groups').countDocuments({ _id: legacyGroup })).toBe(1);
  });

  it('lỗi giữa chừng thì rollback toàn bộ', async () => {
    const session = client.startSession();
    try {
      await expect(session.withTransaction(async () => {
        await runDemoCleanup(db(), session);
        throw new Error('dừng');
      })).rejects.toThrow('dừng');
    } finally {
      await session.endSession();
    }
    expect(await db().collection('order_groups').countDocuments({ shop_id: { $in: ['DEMO-AI-GUIDE', LEGACY_CHANNEL] } })).toBe(2);
    expect(await db().collection('product_master').findOne({})).toMatchObject({ seller_sku: 'DEMO-AO-THUN-M' });
  });
});
