import { INestApplication } from '@nestjs/common';
import { getConnectionToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import { Collection, Connection, Types } from 'mongoose';
import { AppModule } from '../src/app.module';
import { UserRole } from '../src/common/enums/user-role.enum';
import { WarehouseController } from '../src/modules/warehouse/warehouse.controller';
import { stopScheduledJobs } from './stop-scheduled-jobs';

/**
 * Hỏi lại khi giá nhập khác lần trước, chạy trên MongoDB replica set thật: truy vấn tìm giá lần
 * trước và việc bỏ qua phiếu đã hủy không kiểm được bằng model giả.
 */
const PHOTO = 'https://res.cloudinary.com/e2e/image/upload/v1/optipack/receipts/pn.jpg';
const day = (daysAgo: number): string => new Date(Date.now() - daysAgo * 86_400_000).toISOString().slice(0, 10);

describe('Giá nhập khác lần trước (e2e, Mongo replica set)', () => {
  let app: INestApplication;
  let db: Connection;
  let warehouse: WarehouseController;
  let warehouseId: string;
  const row: Record<'mug' | 'mugOtherStore' | 'cup', string> = { mug: '', mugOtherStore: '', cup: '' };
  const user = (role: UserRole): never => ({ userId: new Types.ObjectId().toString(), role, email: 'e2e@example.invalid' }) as never;
  const admin = user(UserRole.ADMIN);
  const staff = user(UserRole.WAREHOUSE_STAFF);
  const col = (name: string): Collection => db.collection(name);

  beforeAll(async () => {
    app = (await Test.createTestingModule({ imports: [AppModule] }).compile()).createNestApplication();
    await app.init();
    await stopScheduledJobs(app);
    db = app.get<Connection>(getConnectionToken());
    warehouse = app.get(WarehouseController);
  });

  afterAll(async () => {
    await db.dropDatabase();
    await app.close();
  });

  beforeEach(async () => {
    await db.dropDatabase();
    await db.syncIndexes();
    const wh = new Types.ObjectId();
    const zone = new Types.ObjectId();
    warehouseId = String(wh);
    await db.model('Warehouse').create({ _id: wh, warehouse_code: 'WH-E2E', warehouse_name: 'Kho e2e', address: '1 Đường Thử', is_active: true });
    await db.model('WarehouseZone').create({ _id: zone, warehouse_id: wh, zone_code: 'KA', zone_name: 'Khu A' });
    const stock = [
      { key: 'mug', platform: 'aurelle', seller_sku: 'MUG', master_sku: 'LY-001', capacity: 12 },
      { key: 'mugOtherStore', platform: 'chophien', seller_sku: 'MUG-CP', master_sku: 'LY-001', capacity: 30 },
      { key: 'cup', platform: 'aurelle', seller_sku: 'CUP', master_sku: null, capacity: 30 },
    ] as const;
    for (const [i, s] of stock.entries()) {
      const bin = { _id: new Types.ObjectId() };
      await db.model('BinLocation').create({
        _id: bin._id, warehouse_id: wh, zone_id: zone, bin_code: `KA-D1-P01-T01-${String(i + 1)}`, aisle: 'D1', rack: 1, level: 1, capacity: s.capacity, is_active: true, pick_sequence: i,
      });
      const assignment = { _id: new Types.ObjectId() };
      await db.model('SkuBinAssignment').create({
        _id: assignment._id, warehouse_id: wh, bin_location_id: bin._id, platform: s.platform, shop_id: 'shop', seller_sku: s.seller_sku, master_sku: s.master_sku, quantity_on_hand: 0,
      });
      row[s.key] = String(assignment._id);
    }
  });

  const restock = (key: keyof typeof row, vnd: number, extra: object = {}): Promise<unknown> =>
    warehouse.restockSku(warehouseId, row[key], { quantity: 2, unit_cost_vnd: vnd, no_photo_reason_code: 'opening_stock', ...extra } as never, admin);
  const receive = async (lines: { key: keyof typeof row; quantity: number; vnd: number }[], who: never, extra: object = {}): Promise<{ id: string; lines: Record<string, unknown>[] }> => {
    const photo = `${PHOTO}?${String(new Types.ObjectId())}`;
    const attempt = new Types.ObjectId();
    await db.model('ReceiptOcrAttempt').create({ _id: attempt, photo_urls: [photo], created_by: (who as { userId: string }).userId, error_code: 'WH_RECEIPT_OCR_FAILED', created_at: new Date() });
    return await warehouse.createReceipt(
      warehouseId,
      {
        document_photo_urls: [photo], ocr_attempt_id: String(attempt), supplier: 'Xưởng A', supplier_document_no: `PX-${String(attempt)}`,
        lines: lines.map((l) => ({ assignment_id: row[l.key], quantity: l.quantity, unit_cost_vnd: l.vnd })), ...extra,
      },
      who,
    );
  };
  const costChanged = { errorCode: 'WH_UNIT_COST_CHANGED' };

  it('lần đầu không hỏi; lần sau khác giá thì hỏi, xác nhận mới cộng tồn; mã đã nối thì so chung mọi sàn', async () => {
    await restock('mug', 40_000);
    await expect(restock('mug', 45_000)).rejects.toMatchObject({ ...costChanged, details: { changes: [{ sku: 'LY-001', lineIndexes: [0], previousUnitCostVnd: 40_000, unitCostVnd: 45_000 }] } });
    expect((await col('sku_bin_assignments').findOne({ _id: new Types.ObjectId(row.mug) }))?.quantity_on_hand).toBe(2);
    await restock('mug', 40_000);
    await expect(restock('mugOtherStore', 45_000)).rejects.toMatchObject(costChanged);
    await restock('mug', 45_000, { confirm_cost_change: true });
    await restock('mugOtherStore', 45_000); // lần gần nhất nay là 45.000
    await restock('cup', 99_000); // mã khác, chưa có giá để so
  });

  it('"lần trước" tính theo ngày nhập, không theo lúc bấm lưu', async () => {
    await restock('cup', 50_000, { received_at: day(1) });
    await restock('cup', 40_000, { received_at: day(9), confirm_cost_change: true }); // nhập bù phiếu cũ
    await restock('cup', 50_000);
  });

  it('không so với giá ước tính, lô hàng hoàn, lô chuyển ô và phiếu đã hủy', async () => {
    const receipt = await receive([{ key: 'cup', quantity: 2, vnd: 70_000 }], admin);
    await warehouse.cancelReceipt(warehouseId, receipt.id, { reason: 'Nhập nhầm phiếu' }, admin);
    const base = { warehouse_id: new Types.ObjectId(warehouseId), assignment_id: new Types.ObjectId(row.cup), bin_location_id: new Types.ObjectId(), platform: 'aurelle', shop_id: 'shop', seller_sku: 'CUP', master_sku: null, received_at: new Date(), quantity_received: 1, quantity_remaining: 0, receipt_id: null };
    await db.model('StockLot').create([
      { ...base, lot_code: 'UOC-TINH', source: 'receipt', unit_cost_vnd: 71_000, unit_cost_source: 'estimated' },
      { ...base, lot_code: 'HOAN', source: 'return', unit_cost_vnd: 72_000, unit_cost_source: 'entered' },
      { ...base, lot_code: 'CHUYEN', source: 'transfer', unit_cost_vnd: 73_000, unit_cost_source: 'entered' },
    ]);
    await restock('cup', 60_000);
  });

  it('phiếu nhiều mã: hỏi một lần đủ mã; Nhân viên kho không nhận giá cũ; xác nhận thì phiếu giữ giá trước, kể cả phần dư sang Khu lưu trữ', async () => {
    await restock('mug', 40_000);
    await restock('cup', 50_000);
    const lines = [{ key: 'mug' as const, quantity: 15, vnd: 45_000 }, { key: 'cup' as const, quantity: 1, vnd: 48_000 }];
    const error: { message: string; details: unknown } = await receive(lines, staff).then(() => { throw new Error('phải hỏi lại'); }, (e: unknown) => e as never);
    expect(error).toMatchObject({ ...costChanged, details: { changes: [{ sku: 'LY-001', lineIndexes: [0] }, { sku: 'CUP', lineIndexes: [1] }] } });
    expect(`${error.message}${JSON.stringify(error.details)}`).not.toMatch(/40.?000|50.?000/);
    expect(await col('stock_receipts').countDocuments({ total_quantity: 16 })).toBe(0);

    const saved = await receive(lines, staff, { confirm_cost_change: true });
    expect(JSON.stringify(saved)).not.toMatch(/40.?000|unitCost/i);
    const seen = (await warehouse.getReceipt(warehouseId, saved.id, admin)) as unknown as { lines: Record<string, unknown>[] };
    expect(seen.lines.map((l) => [l.masterSku ?? l.sellerSku, l.quantity, l.unitCostVnd, l.previousUnitCostVnd])).toEqual([
      ['LY-001', 10, 45_000, 40_000],
      ['CUP', 1, 48_000, 50_000],
      ['LY-001', 5, 45_000, 40_000], // phần dư sang Khu lưu trữ
    ]);
    const sent = await col('notifications').find({ type: 'unit_cost_changed' }).toArray();
    expect(sent.map((n) => [n.recipient_role as number, String(n.related_entity_id)]).sort()).toEqual([UserRole.ADMIN, UserRole.STORE_OWNER].sort().map((r) => [r, saved.id]));
    expect(sent[0]?.message).toBe('LY-001: 40.000 → 45.000 đ (tăng 12,5%). CUP: 50.000 → 48.000 đ (giảm 4%).');
  });

  it('giá gộp theo ô: khoảng giá, số lô, tổng tiền, lô xuất trước; bỏ lô hết hàng; lô thiếu giá đếm riêng; kho trên 500 lô vẫn đủ', async () => {
    const lot = (key: keyof typeof row, i: number, vnd: number | null, left: number, extra: object = {}): object => ({
      warehouse_id: new Types.ObjectId(warehouseId), assignment_id: new Types.ObjectId(row[key]), bin_location_id: new Types.ObjectId(), platform: 'aurelle', shop_id: 'shop', seller_sku: key,
      master_sku: null, lot_code: `L${String(i)}`, received_at: new Date(Date.UTC(2026, 9, 1 + i)), quantity_received: left, quantity_remaining: left, source: 'receipt', receipt_id: null,
      unit_cost_vnd: vnd, unit_cost_source: vnd === null ? null : 'entered', ...extra,
    });
    await db.model('StockLot').insertMany([
      ...[[40_000, 5], [40_000, 4], [42_000, 10], [40_000, 3], [42_000, 25], [47_000, 10]].map(([vnd, left], i) => lot('mug', i, vnd ?? null, left ?? 0)),
      lot('mug', 0, 1_000, 0), // đã bán hết
      lot('cup', 0, null, 6),
      lot('cup', 1, 30_000, 2, { unit_cost_source: 'estimated' }),
      ...Array.from({ length: 520 }, (_, i) => lot('mugOtherStore', i, 10_000 + (i % 2), 1)),
    ]);
    const costs = await warehouse.listBinCosts(warehouseId);
    const of = (key: keyof typeof row): (typeof costs)[number] | undefined => costs.find((c) => c.assignmentId === row[key]);
    expect(of('mug')).toMatchObject({ minUnitCostVnd: 40_000, maxUnitCostVnd: 47_000, lotCount: 6, missingCostQuantity: 0, totalValueVnd: 12 * 40_000 + 35 * 42_000 + 10 * 47_000 });
    expect(of('mug')?.levels.map((l) => [l.unitCostVnd, l.quantity, l.lotCount, l.shipsNext])).toEqual([[40_000, 12, 3, true], [42_000, 35, 2, false], [47_000, 10, 1, false]]);
    expect(of('cup')).toMatchObject({ minUnitCostVnd: 30_000, lotCount: 2, missingCostQuantity: 6, totalValueVnd: 60_000, levels: [{ unitCostVnd: null, shipsNext: true, estimated: false }, { unitCostVnd: 30_000, estimated: true, shipsNext: false }] });
    expect(of('mugOtherStore')).toMatchObject({ lotCount: 520, minUnitCostVnd: 10_000, maxUnitCostVnd: 10_001 });
  });
});
