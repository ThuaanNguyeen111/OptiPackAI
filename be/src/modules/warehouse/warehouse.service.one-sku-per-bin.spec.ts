import { Types } from 'mongoose';
import { WarehouseService } from './warehouse.service';
import { WAREHOUSE_ERROR_CODES } from './warehouse.errors';

//!=============================================
// AOFP-368 — 1 ô chỉ chứa 1 mã SKU + giới hạn sức chứa CỨNG cho giày, dép, túi.
//  - Ô đang có hàng (tồn > 0) của mã khác → 409 WH_BIN_HAS_OTHER_SKU (không có force).
//  - Mã khác đã về 0 → ô coi như trống. Cùng SKU nội bộ trên nhiều sàn = 1 mã.
//  - Danh mục allow_over_capacity=false: vượt sức chứa → 409 WH_BIN_OVER_CAPACITY_HARD dù force.
//  - Danh mục mềm / SKU chưa nối: giữ như cũ (409 WH_BIN_OVER_CAPACITY, force=true cho qua).
//!=============================================
describe('WarehouseService — AOFP-368 1 ô 1 mã + sức chứa cứng', () => {
  const warehouseId = new Types.ObjectId();
  const binA = new Types.ObjectId();
  const binB = new Types.ObjectId();
  const ADMIN_NO_PHOTO = { isAdmin: true, noPhotoReason: 'test' };

  interface Row {
    _id: Types.ObjectId;
    warehouse_id: Types.ObjectId;
    bin_location_id: Types.ObjectId;
    platform: string;
    shop_id: string;
    seller_sku: string;
    master_sku: string | null;
    quantity_on_hand: number;
  }
  const row = (bin: Types.ObjectId, sku: string, qty: number, extra: Partial<Row> = {}): Row => ({
    _id: new Types.ObjectId(),
    warehouse_id: warehouseId,
    bin_location_id: bin,
    platform: 'lazada',
    shop_id: 's1',
    seller_sku: sku,
    master_sku: sku,
    quantity_on_hand: qty,
    ...extra,
  });
  const chain = <T>(value: T): Promise<T> & { lean: () => Promise<T> } => Object.assign(Promise.resolve(value), { lean: () => Promise.resolve(value) });

  // SKU nội bộ → danh mục cấp 2. GIAY là danh mục cứng (allow_over_capacity=false).
  const categoryOf: Record<string, string> = { 'GIAY-001-DEN-42': 'GIAY', 'GIAY-002-TRANG-40': 'GIAY', 'ATHUN-005-DEN-M': 'ATHUN' };
  const HARD = new Set(['GIAY']);

  let rows: Row[];
  interface Bin { _id: Types.ObjectId; warehouse_id: Types.ObjectId; bin_code: string; capacity: number | null; is_active: boolean; is_system?: boolean; zone_id?: Types.ObjectId; designated?: { category_code: string } }
  let bins: Record<string, Bin>;
  const setCapacity = (bin: Types.ObjectId, capacity: number): void => {
    const b = bins[bin.toString()];
    if (b) b.capacity = capacity;
  };
  let assignmentModel: Record<'find' | 'findOne' | 'create' | 'findOneAndUpdate' | 'exists' | 'deleteOne' | 'aggregate', jest.Mock>;
  let categoriesService: { allowsOverCapacity: jest.Mock; describe: jest.Mock };
  let zoneType: string | null;
  let zoneCategories: string[];
  let service: WarehouseService;

  beforeEach(() => {
    rows = [];
    zoneType = null;
    zoneCategories = [];
    bins = {
      [binA.toString()]: { _id: binA, warehouse_id: warehouseId, bin_code: 'KA-D1-P01-T01-1', capacity: null, is_active: true },
      [binB.toString()]: { _id: binB, warehouse_id: warehouseId, bin_code: 'KA-D1-P01-T01-2', capacity: null, is_active: true },
    };
    const inBin = (bin: unknown): Row[] => rows.filter((r) => String(r.bin_location_id) === String(bin) && r.quantity_on_hand > 0);
    assignmentModel = {
      // "ô này đang chứa gì" (lọc quantity_on_hand) → dòng có hàng trong ô; "mã ở ô khác" → không có.
      find: jest.fn((f: Record<string, unknown>) => ({
        select: () => ({ session: () => ({ lean: () => Promise.resolve('quantity_on_hand' in f ? inBin(f.bin_location_id) : []) }) }),
      })),
      findOne: jest.fn((f: Record<string, unknown>) => chain(f._id ? (rows.find((r) => String(r._id) === String(f._id)) ?? null) : null)),
      create: jest.fn((docs: Row[]) => Promise.resolve(docs.map((d) => ({ ...d, _id: new Types.ObjectId() })))),
      findOneAndUpdate: jest.fn((f: Record<string, unknown>) => Promise.resolve({ ...(rows.find((r) => String(r._id) === String(f._id)) ?? row(binB, 'X', 0)) })),
      exists: jest.fn(() => ({ session: () => Promise.resolve(null) })),
      deleteOne: jest.fn().mockResolvedValue({ deletedCount: 1 }),
      aggregate: jest.fn((pipeline: { $match?: { bin_location_id?: unknown } }[]) => {
        const total = inBin(pipeline[0]?.$match?.bin_location_id).reduce((sum, r) => sum + r.quantity_on_hand, 0);
        return Promise.resolve(total > 0 ? [{ total }] : []);
      }),
    };
    categoriesService = { allowsOverCapacity: jest.fn((codes: string[]) => Promise.resolve(!codes.some((c) => HARD.has(c)))),
      describe: jest.fn(() => Promise.resolve(new Map([
        ['GIAY', { name: 'Giày', parentCode: 'GIAYDEP' }], ['ATHUN', { name: 'Áo thun', parentCode: 'AO' }], ['SOMI', { name: 'Áo sơ mi', parentCode: 'AO' }],
      ]))),
    };
    const masterSkuModel = {
      // masterByExactCode: mã sàn trùng đúng SKU nội bộ → coi là SKU nội bộ đó.
      findOne: jest.fn((f: { master_sku: string }) => ({ select: () => ({ lean: () => Promise.resolve(categoryOf[f.master_sku] ? { master_sku: f.master_sku } : null) }) })),
      find: jest.fn((f: { master_sku: { $in: string[] } }) => ({
        select: () => ({ lean: () => Promise.resolve(f.master_sku.$in.filter((m) => categoryOf[m]).map((m) => ({ master_sku: m, category_code: categoryOf[m] }))) }),
      })),
    };
    const binModel = { findById: jest.fn((id: unknown) => chain(bins[String(id)] ?? null)), distinct: jest.fn(() => Promise.resolve(zoneCategories)) };
    const session = { withTransaction: jest.fn(async (fn: () => Promise<void>) => fn()), endSession: jest.fn() };
    service = new WarehouseService(
      { findById: jest.fn().mockResolvedValue({ _id: warehouseId, warehouse_code: 'WH', is_active: true }) } as never,
      { find: () => ({ select: () => ({ lean: () => Promise.resolve([]) }) }), findById: () => ({ select: () => ({ lean: () => Promise.resolve({ zone_type: zoneType }) }) }) } as never /* 06/12/2026 — chưa có khu dự trữ */,
      binModel as never,
      assignmentModel as never,
      {} as never,
      { scheduleShortageRecheck: jest.fn() } as never,
      { startSession: jest.fn().mockResolvedValue(session) } as never,
      categoriesService as never,
      { create: jest.fn().mockResolvedValue([{}]), findOne: jest.fn().mockResolvedValue(null) } as never,
      { find: jest.fn().mockReturnValue({ select: jest.fn().mockReturnValue({ lean: jest.fn().mockResolvedValue([]) }) }) } as never, // chưa có liên kết sàn
      undefined,
      undefined,
      masterSkuModel as never,
    );
  });

  const assign = (sku: string, bin: Types.ObjectId, extra: Record<string, unknown> = {}): ReturnType<WarehouseService['assignSkuToBin']> =>
    service.assignSkuToBin(warehouseId.toString(), { platform: 'lazada', shop_id: 's1', seller_sku: sku, bin_location_id: bin.toString(), ...extra } as never, 'u1');

  describe('ô chỉ nhận đúng loại hàng', () => {
    const WRONG = { errorCode: WAREHOUSE_ERROR_CODES.BIN_WRONG_CATEGORY };
    const designate = (category: string | null): void => {
      const b = bins[binA.toString()];
      if (!b) return;
      b.zone_id = new Types.ObjectId();
      if (category) b.designated = { category_code: category };
    };

    it('ô khai Áo thun không nhận Giày, kể cả gửi force; thông báo nêu tên loại', async () => {
      designate('ATHUN');
      await expect(assign('GIAY-001-DEN-42', binA, { force: true })).rejects.toMatchObject({ ...WRONG, message: expect.stringContaining('chỉ để Áo thun, không để được Giày') as string });
      expect(assignmentModel.create).not.toHaveBeenCalled();
    });

    it('ô khai Áo thun nhận Áo thun', async () => {
      designate('ATHUN');
      await assign('ATHUN-005-DEN-M', binA);
      expect(assignmentModel.create).toHaveBeenCalled();
    });

    it('ô chưa khai loại: theo khu — khu Áo nhận Áo thun, không nhận Giày', async () => {
      designate(null);
      zoneCategories = ['SOMI'];
      await assign('ATHUN-005-DEN-M', binA);
      await expect(assign('GIAY-001-DEN-42', binA)).rejects.toMatchObject(WRONG);
    });

    it('khu dự trữ và Khu lưu trữ nhận mọi loại', async () => {
      designate('ATHUN');
      zoneType = 'reserve';
      await assign('GIAY-001-DEN-42', binA);
      zoneType = null;
      const b = bins[binA.toString()];
      if (b) b.is_system = true;
      await assign('GIAY-001-DEN-42', binA);
      expect(assignmentModel.create).toHaveBeenCalledTimes(2);
    });

    it('chuyển ô và nhập thêm vào ô sai loại đều bị chặn', async () => {
      designate('ATHUN');
      const shoes = row(binB, 'GIAY-001-DEN-42', 5);
      const wrong = row(binA, 'GIAY-002-TRANG-40', 0);
      rows.push(shoes, wrong);
      await expect(service.transferStock(warehouseId.toString(), shoes._id.toString(), { to_bin_location_id: binA.toString(), quantity: 1 }, 'u1')).rejects.toMatchObject(WRONG);
      await expect(service.restockSku(warehouseId.toString(), wrong._id.toString(), 1, true, 'u1', ADMIN_NO_PHOTO)).rejects.toMatchObject(WRONG);
    });
  });

  describe('1 ô chỉ chứa 1 mã SKU', () => {
    it('gán mã mới vào ô đang có hàng của mã khác → 409 WH_BIN_HAS_OTHER_SKU kèm mã đang nằm trong ô, không tạo dòng', async () => {
      rows.push(row(binA, 'GIAY-001-DEN-42', 3));
      await expect(assign('GIAY-002-TRANG-40', binA)).rejects.toMatchObject({
        errorCode: WAREHOUSE_ERROR_CODES.BIN_HAS_OTHER_SKU,
        details: { binCode: 'KA-D1-P01-T01-1', currentSkus: ['GIAY-001-DEN-42'], incomingSku: 'GIAY-002-TRANG-40' },
      });
      expect(assignmentModel.create).not.toHaveBeenCalled();
    });

    it('force / confirm_other_bin KHÔNG bỏ qua được luật 1 ô 1 mã', async () => {
      rows.push(row(binA, 'GIAY-001-DEN-42', 3));
      await expect(assign('GIAY-002-TRANG-40', binA, { force: true, confirm_other_bin: true })).rejects.toMatchObject({ errorCode: WAREHOUSE_ERROR_CODES.BIN_HAS_OTHER_SKU });
    });

    it('mã khác trong ô đã về 0 → ô coi như trống, gán được', async () => {
      rows.push(row(binA, 'GIAY-001-DEN-42', 0));
      await expect(assign('GIAY-002-TRANG-40', binA)).resolves.toBeDefined();
      expect(assignmentModel.create).toHaveBeenCalledTimes(1);
    });

    it('cùng SKU nội bộ nhưng khác sàn → là 1 mã, không chặn', async () => {
      rows.push(row(binA, 'GIAY-001-DEN-42', 3, { platform: 'aurelle', shop_id: 'aurelle-1' }));
      await expect(assign('GIAY-001-DEN-42', binA)).resolves.toBeDefined();
    });

    it('chuyển ô sang ô đang chứa mã khác → 409, không trừ ô nguồn', async () => {
      const src = row(binA, 'ATHUN-005-DEN-M', 5);
      rows.push(src, row(binB, 'GIAY-001-DEN-42', 2));
      await expect(
        service.transferStock(warehouseId.toString(), src._id.toString(), { to_bin_location_id: binB.toString(), quantity: 2 }, 'u1'),
      ).rejects.toMatchObject({ errorCode: WAREHOUSE_ERROR_CODES.BIN_HAS_OTHER_SKU });
      expect(assignmentModel.findOneAndUpdate).not.toHaveBeenCalled();
    });

    it('sửa gán nhầm (dòng đã hết hàng) sang ô đang chứa mã khác → 409', async () => {
      const src = row(binA, 'ATHUN-005-DEN-M', 0);
      rows.push(src, row(binB, 'GIAY-001-DEN-42', 2));
      await expect(
        service.moveAssignment(warehouseId.toString(), src._id.toString(), { to_bin_location_id: binB.toString() }, 'u1'),
      ).rejects.toMatchObject({ errorCode: WAREHOUSE_ERROR_CODES.BIN_HAS_OTHER_SKU });
      expect(assignmentModel.findOneAndUpdate).not.toHaveBeenCalled();
    });

    it('nhập thêm vào ô cũ đang lẫn mã khác → 409 (phải dọn ô trước)', async () => {
      const mine = row(binA, 'ATHUN-005-DEN-M', 0);
      rows.push(mine, row(binA, 'GIAY-001-DEN-42', 4));
      await expect(service.restockSku(warehouseId.toString(), mine._id.toString(), 1, false, 'u1', ADMIN_NO_PHOTO)).rejects.toMatchObject({
        errorCode: WAREHOUSE_ERROR_CODES.BIN_HAS_OTHER_SKU,
      });
    });

    it('nhập lại hàng hoàn vào ô đang chứa mã khác → 409, không cộng tồn', async () => {
      rows.push(row(binA, 'GIAY-001-DEN-42', 4));
      const params = { warehouseId: warehouseId.toString(), binLocationId: binA.toString(), platform: 'lazada', shopId: 's1', sellerSku: 'ATHUN-005-DEN-M', quantity: 1, returnRequestId: 'rma-1', actorId: 'u1' } as never;
      await expect(service.restockReturnedItem(params, {} as never)).rejects.toMatchObject({ errorCode: WAREHOUSE_ERROR_CODES.BIN_HAS_OTHER_SKU });
      expect(assignmentModel.findOneAndUpdate).not.toHaveBeenCalled();
    });
  });

  describe('sức chứa cứng cho giày, dép, túi', () => {
    beforeEach(() => {
      setCapacity(binA, 10);
    });

    it('giày: 8 + 3 > 10 → 409 WH_BIN_OVER_CAPACITY_HARD dù gửi force=true, báo còn chỗ cho 2', async () => {
      const shoes = row(binA, 'GIAY-001-DEN-42', 8);
      rows.push(shoes);
      await expect(service.restockSku(warehouseId.toString(), shoes._id.toString(), 3, true, 'u1', ADMIN_NO_PHOTO)).rejects.toMatchObject({
        errorCode: WAREHOUSE_ERROR_CODES.BIN_OVER_CAPACITY_HARD,
        details: { binCode: 'KA-D1-P01-T01-1', capacity: 10, current: 8, incoming: 3, remaining: 2 },
      });
      expect(assignmentModel.findOneAndUpdate).not.toHaveBeenCalled();
    });

    it('giày: vừa đủ (8 + 2 = 10) → cho nhập', async () => {
      const shoes = row(binA, 'GIAY-001-DEN-42', 8);
      rows.push(shoes);
      await expect(service.restockSku(warehouseId.toString(), shoes._id.toString(), 2, false, 'u1', ADMIN_NO_PHOTO)).resolves.toBeDefined();
    });

    it('quần áo (danh mục mềm): vượt → 409 WH_BIN_OVER_CAPACITY; force=true thì cho', async () => {
      const shirt = row(binA, 'ATHUN-005-DEN-M', 8);
      rows.push(shirt);
      await expect(service.restockSku(warehouseId.toString(), shirt._id.toString(), 3, false, 'u1', ADMIN_NO_PHOTO)).rejects.toMatchObject({
        errorCode: WAREHOUSE_ERROR_CODES.BIN_OVER_CAPACITY,
      });
      await expect(service.restockSku(warehouseId.toString(), shirt._id.toString(), 3, true, 'u1', ADMIN_NO_PHOTO)).resolves.toBeDefined();
    });

    it('SKU chưa nối SKU nội bộ (không rõ danh mục) → giới hạn mềm như cũ', async () => {
      const unknown = row(binA, 'LZ-RAW-01', 8, { master_sku: null });
      rows.push(unknown);
      await expect(service.restockSku(warehouseId.toString(), unknown._id.toString(), 3, true, 'u1', ADMIN_NO_PHOTO)).resolves.toBeDefined();
      expect(categoriesService.allowsOverCapacity).not.toHaveBeenCalled();
    });

    it('gán giày vào ô kèm tồn ban đầu vượt sức chứa → chặn cứng dù force', async () => {
      await expect(assign('GIAY-001-DEN-42', binA, { initial_quantity: 11, force: true, document_photo_urls: ['https://x/pn.jpg'] })).rejects.toMatchObject({
        errorCode: WAREHOUSE_ERROR_CODES.BIN_OVER_CAPACITY_HARD,
        details: { remaining: 10 },
      });
      expect(assignmentModel.create).not.toHaveBeenCalled();
    });

    it('chuyển giày sang ô gần đầy → chặn cứng dù force', async () => {
      setCapacity(binB, 4);
      const src = row(binA, 'GIAY-001-DEN-42', 5);
      rows.push(src, row(binB, 'GIAY-001-DEN-42', 3));
      await expect(
        service.transferStock(warehouseId.toString(), src._id.toString(), { to_bin_location_id: binB.toString(), quantity: 2, force: true }, 'u1'),
      ).rejects.toMatchObject({ errorCode: WAREHOUSE_ERROR_CODES.BIN_OVER_CAPACITY_HARD, details: { remaining: 1 } });
    });

    it('20/12 — hàng hoàn vào ô đã đầy → cả số hoàn sang Khu lưu trữ, không chặn (giày hay áo đều vậy)', async () => {
      const storageId = new Types.ObjectId();
      (service as unknown as { ensureStorageBin: () => Promise<unknown> }).ensureStorageBin = (): Promise<unknown> =>
        Promise.resolve({ _id: storageId, warehouse_id: warehouseId, bin_code: 'LUU-TRU', is_system: true });
      const params = (sku: string, quantity: number): never => ({ warehouseId: warehouseId.toString(), binLocationId: binA.toString(), platform: 'lazada', shopId: 's1', sellerSku: sku, quantity, returnRequestId: 'rma-1', actorId: 'u1' }) as never;
      const updateCalls = (): [{ bin_location_id: unknown }, { $inc: { quantity_on_hand: number } }][] =>
        assignmentModel.findOneAndUpdate.mock.calls as [{ bin_location_id: unknown }, { $inc: { quantity_on_hand: number } }][];
      const touchedBins = (): string[] => updateCalls().map((c) => String(c[0].bin_location_id));

      rows.push(row(binA, 'GIAY-001-DEN-42', 10));
      await expect(service.restockReturnedItem(params('GIAY-001-DEN-42', 1), {} as never)).resolves.toBeUndefined();
      expect(touchedBins()).toEqual([storageId.toString()]); // ô đầy → không cộng thêm vào ô

      assignmentModel.findOneAndUpdate.mockClear();
      rows.length = 0;
      rows.push(row(binA, 'ATHUN-005-DEN-M', 8));
      await expect(service.restockReturnedItem(params('ATHUN-005-DEN-M', 5), {} as never)).resolves.toBeUndefined();
      // ô sức chứa 10 đang có 8: nhận 2, 3 còn lại sang Khu lưu trữ
      expect(touchedBins()).toEqual([binA.toString(), storageId.toString()]);
      expect(updateCalls().map((c) => c[1].$inc.quantity_on_hand)).toEqual([2, 3]);
    });

    it('20/12 — ô còn chỗ → hàng hoàn vào ô như cũ, không đụng Khu lưu trữ', async () => {
      const ensureStorage = jest.fn();
      (service as unknown as { ensureStorageBin: jest.Mock }).ensureStorageBin = ensureStorage;
      rows.push(row(binA, 'ATHUN-005-DEN-M', 3));
      await service.restockReturnedItem(
        { warehouseId: warehouseId.toString(), binLocationId: binA.toString(), platform: 'lazada', shopId: 's1', sellerSku: 'ATHUN-005-DEN-M', quantity: 4, returnRequestId: 'rma-1', actorId: 'u1' } as never,
        {} as never,
      );
      expect(ensureStorage).not.toHaveBeenCalled();
      expect(assignmentModel.findOneAndUpdate).toHaveBeenCalledTimes(1);
    });
  });
});
