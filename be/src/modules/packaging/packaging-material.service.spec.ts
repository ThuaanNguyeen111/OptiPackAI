import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import { Test, TestingModule } from '@nestjs/testing';
import type { ClientSession } from 'mongoose';
import { Types } from 'mongoose';
import { PackagingMaterialService } from './packaging-material.service';
import { PackagingMaterialRules } from './schemas/packaging-material-rules.schema';
import { PACKAGING_ERROR_CODES } from './packaging.errors';
import { DEFAULT_MATERIAL_RULES } from './engine';
// Kho vật tư CHUNG (gộp main + thi_dev 04/10/2026) — dùng service thật để
// kiểm cả luật trừ tồn (consumeForParcels) chứ không chỉ việc ủy quyền.
import { PackagingMaterial } from '../packaging-materials/schemas/packaging-material.schema';
import { PackagingMovement } from '../packaging-materials/schemas/packaging-movement.schema';
import { PackagingMaterialsService } from '../packaging-materials/packaging-materials.service';

describe('PackagingMaterialService (28/09/2026, kho chung từ 04/10/2026)', () => {
  let service: PackagingMaterialService;
  let materials: PackagingMaterialsService;
  let materialModel: {
    find: jest.Mock;
    findOne: jest.Mock;
    updateOne: jest.Mock;
    create: jest.Mock;
  };
  let movementModel: { create: jest.Mock };
  let rulesModel: { findOne: jest.Mock };

  const session = {} as ClientSession;
  const groupId = new Types.ObjectId();
  const userId = new Types.ObjectId().toString();
  const recA = new Types.ObjectId();
  const recB = new Types.ObjectId();

  function stockDoc(code: string, onHand: number, extra: Record<string, unknown> = {}): Record<string, unknown> {
    return {
      _id: new Types.ObjectId(),
      code,
      name: `Vật tư ${code}`,
      kind: 'cushioning',
      reusable: false,
      unit_cost_vnd: 300,
      qty_new: onHand,
      qty_reused: 0,
      reorder_level: 20,
      ...extra,
    };
  }

  /** findOne(...).session(...) → doc; updateOne trừ được khi đủ tồn. */
  function mockStock(doc: Record<string, unknown> | null): void {
    materialModel.findOne.mockReturnValue({ session: jest.fn().mockResolvedValue(doc) });
  }

  const rows = (): { delta: number; type: string; balance_after: number; condition: string }[] =>
    movementModel.create.mock.calls.map((c) => (c as [[{ delta: number; type: string; balance_after: number; condition: string }]])[0][0]);

  beforeEach(async () => {
    materialModel = {
      find: jest.fn(),
      findOne: jest.fn(),
      updateOne: jest.fn().mockResolvedValue({ modifiedCount: 1 }),
      create: jest.fn(),
    };
    movementModel = { create: jest.fn().mockResolvedValue([]) };
    rulesModel = { findOne: jest.fn() };
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PackagingMaterialService,
        PackagingMaterialsService,
        { provide: getModelToken(PackagingMaterial.name), useValue: materialModel },
        { provide: getModelToken(PackagingMovement.name), useValue: movementModel },
        { provide: getModelToken(PackagingMaterialRules.name), useValue: rulesModel },
        { provide: getConnectionToken(), useValue: { startSession: jest.fn() } },
      ],
    }).compile();
    service = module.get(PackagingMaterialService);
    materials = module.get(PackagingMaterialsService);
  });

  describe('consumeForPack', () => {
    it('đủ tồn → trừ đúng số lượng, ghi 1 dòng sổ, không thiếu', async () => {
      mockStock(stockDoc('FOAM', 100));

      const result = await service.consumeForPack(session, [{ code: 'FOAM', quantity: 4, planId: recA, parcelNo: 1 }], groupId, userId);

      expect(result.shortfalls).toEqual([]);
      expect(result.consumed).toEqual([expect.objectContaining({ code: 'FOAM', before: 100, after: 96, reorderLevel: 20 })]);
      expect(rows()).toHaveLength(1);
      expect(rows()[0]).toMatchObject({ delta: -4, type: 'consume', condition: 'new', balance_after: 96 });
    });

    it('tồn ít hơn cần → trừ phần có, ghi phần thiếu, KHÔNG ném lỗi', async () => {
      mockStock(stockDoc('FOAM', 3));

      const result = await service.consumeForPack(session, [{ code: 'FOAM', quantity: 4, planId: recA, parcelNo: 1 }], groupId, userId);

      expect(result.shortfalls).toEqual([{ planId: recA, parcelNo: 1, code: 'FOAM', missing: 1 }]);
      expect(rows()[0]).toMatchObject({ delta: -3, balance_after: 0 });
    });

    it('tồn = 0 → thiếu toàn bộ, không trừ, không ghi sổ', async () => {
      mockStock(stockDoc('FOAM', 0));

      const result = await service.consumeForPack(session, [{ code: 'FOAM', quantity: 4, planId: recA, parcelNo: 1 }], groupId, userId);

      expect(result.shortfalls).toEqual([{ planId: recA, parcelNo: 1, code: 'FOAM', missing: 4 }]);
      expect(materialModel.updateOne).not.toHaveBeenCalled();
      expect(movementModel.create).not.toHaveBeenCalled();
    });

    it('vật tư không còn trong danh mục → thiếu toàn bộ, không lỗi', async () => {
      mockStock(null);

      const result = await service.consumeForPack(session, [{ code: 'GONE', quantity: 2, planId: recA, parcelNo: 1 }], groupId, userId);

      expect(result.shortfalls).toEqual([{ planId: recA, parcelNo: 1, code: 'GONE', missing: 2 }]);
      expect(result.consumed).toEqual([]);
    });

    it('2 kiện cùng dùng 1 vật tư → before lấy lần trừ đầu, after lấy lần trừ cuối, mỗi kiện 1 dòng sổ', async () => {
      const doc = stockDoc('FOAM', 100);
      let balance = 100;
      materialModel.findOne.mockImplementation(() => ({
        session: jest.fn().mockImplementation(() => Promise.resolve({ ...doc, qty_new: balance })),
      }));
      materialModel.updateOne.mockImplementation((_f: unknown, update: { $inc: { qty_new: number } }) => {
        balance += update.$inc.qty_new;
        return Promise.resolve({ modifiedCount: 1 });
      });

      const result = await service.consumeForPack(
        session,
        [
          { code: 'FOAM', quantity: 4, planId: recA, parcelNo: 1 },
          { code: 'FOAM', quantity: 4, planId: recB, parcelNo: 1 },
        ],
        groupId,
        userId,
      );

      expect(result.consumed).toHaveLength(1);
      expect(result.consumed[0]).toMatchObject({ before: 100, after: 92 });
      expect(movementModel.create).toHaveBeenCalledTimes(2);
    });

    it('vật tư dùng lại được và có hàng tái sử dụng → trừ hàng tái sử dụng trước', async () => {
      mockStock(stockDoc('FOAM', 10, { reusable: true, qty_reused: 2 }));

      await service.consumeForPack(session, [{ code: 'FOAM', quantity: 3, planId: recA, parcelNo: 1 }], groupId, userId);

      expect(rows().map((r) => [r.condition, r.delta])).toEqual([['reused', -2], ['new', -1]]);
    });

    it('bỏ qua dòng cần 0 đơn vị', async () => {
      const result = await service.consumeForPack(session, [{ code: 'FOAM', quantity: 0, planId: recA, parcelNo: 1 }], groupId, userId);
      expect(result).toEqual({ consumed: [], shortfalls: [] });
      expect(materialModel.findOne).not.toHaveBeenCalled();
    });
  });

  describe('luật vật tư', () => {
    it('chưa lưu bộ luật nào → dùng luật mặc định trong code', async () => {
      rulesModel.findOne.mockReturnValue({ sort: () => ({ lean: () => Promise.resolve(null) }) });
      const active = await service.getActiveRules();
      expect(active).toEqual({ version: null, rules: DEFAULT_MATERIAL_RULES, isDefault: true });
    });

    it('có bộ luật trong DB → trả đúng version + luật (dải độ trống giữ nguyên)', async () => {
      rulesModel.findOne.mockReturnValue({
        sort: () => ({
          lean: () =>
            Promise.resolve({
              version: 3,
              rules: [
                { material_type: 'air_pillow', applies_to: 'any', min_units: 1, basis: 'void_band', quantity: 0, void_bands: [{ min_void_ratio: 0.6, quantity: 3 }] },
                { material_type: 'fragile_tape', applies_to: 'shoes', min_units: 1, basis: 'per_carton', quantity: 1, void_bands: [] },
              ],
            }),
        }),
      });
      const active = await service.getActiveRules();
      expect(active.version).toBe(3);
      expect(active.isDefault).toBe(false);
      expect(active.rules[0]?.void_bands).toEqual([{ min_void_ratio: 0.6, quantity: 3 }]);
      // luật không có dải → không mang field void_bands rỗng
      expect(active.rules[1]).not.toHaveProperty('void_bands');
    });

    it('planningData: danh mục đang dùng đổi sang kiểu lõi của engine', async () => {
      materialModel.find.mockReturnValue({
        lean: () =>
          Promise.resolve([
            { code: 'FOAM', name: 'Góc xốp', kind: 'cushioning', material_type: 'foam_corner', unit: 'cái', weight_g_per_unit: 5, unit_cost_vnd: 300, qty_new: 9, qty_reused: 0, is_active: true },
          ]),
      });
      rulesModel.findOne.mockReturnValue({ sort: () => ({ lean: () => Promise.resolve(null) }) });

      const planning = await service.planningData();

      expect(planning.catalog).toEqual([
        // Bản ghi cũ không có height_cm: độ dày là null (lớp lót đáy sẽ dùng mặc định theo loại), không phải NaN.
        { code: 'FOAM', name: 'Góc xốp', type: 'foam_corner', unit: 'cái', weight_g_per_unit: 5, price_vnd_per_unit: 300, thickness_mm: null },
      ]);
      expect(planning.rules).toBe(DEFAULT_MATERIAL_RULES);
    });
  });

  describe('create', () => {
    const dto = {
      code: 'FOAM',
      name: 'Góc xốp',
      type: 'foam_corner' as const,
      unit: 'cái',
      weight_g_per_unit: 5,
      price_vnd_per_unit: 300,
    };

    it('tồn ban đầu 0 và chưa đánh dấu mẫu', async () => {
      materialModel.create.mockResolvedValue({});
      await service.create(dto);
      expect(materialModel.create).toHaveBeenCalledWith(
        expect.objectContaining({ kind: 'cushioning', material_type: 'foam_corner', unit_cost_vnd: 300, qty_new: 0, reorder_level: 20, is_sample: false, is_active: true }),
      );
    });

    it('mặc định dùng 1 lần; gửi reusable: true → lưu tái sử dụng được (05/10/2026)', async () => {
      materialModel.create.mockResolvedValue({});
      await service.create(dto);
      await service.create({ ...dto, reusable: true });
      const calls = materialModel.create.mock.calls as [{ reusable: boolean }][];
      expect(calls.map(([c]) => c.reusable)).toEqual([false, true]);
    });

    it('trùng mã (E11000) → PKG_MATERIAL_CODE_IN_USE', async () => {
      materialModel.create.mockRejectedValue(Object.assign(new Error('dup'), { code: 11000 }));
      await expect(service.create(dto)).rejects.toMatchObject({ errorCode: PACKAGING_ERROR_CODES.MATERIAL_CODE_IN_USE });
    });
  });
  describe('luật dễ vỡ + thu hồi thùng khi tháo kiện (05/10/2026)', () => {
    it('allowReused = false → bỏ qua hàng tái sử dụng, chỉ trừ hàng MỚI', async () => {
      mockStock(stockDoc('BOX-M', 0, { kind: 'box', reusable: true, qty_new: 2, qty_reused: 5 }));

      const result = await materials.consumeForParcels(
        session,
        [{ code: 'BOX-M', quantity: 1, planId: recA, parcelNo: 1, allowReused: false }],
        groupId,
        userId,
        { strict: true },
      );

      expect(result.shortfalls).toEqual([]);
      expect(rows()).toHaveLength(1);
      expect(rows()[0]).toMatchObject({ condition: 'new', delta: -1 });
      const [, update] = materialModel.updateOne.mock.calls[0] as [unknown, { $inc: Record<string, number> }];
      expect(update.$inc).toEqual({ qty_new: -1 });
    });

    it('allowReused = false, chỉ còn thùng tái sử dụng → thiếu (strict ném lỗi)', async () => {
      mockStock(stockDoc('BOX-M', 0, { kind: 'box', reusable: true, qty_new: 0, qty_reused: 3 }));
      await expect(
        materials.consumeForParcels(
          session,
          [{ code: 'BOX-M', quantity: 1, planId: recA, parcelNo: 1, allowReused: false }],
          groupId,
          userId,
          { strict: true },
        ),
      ).rejects.toBeDefined();
      expect(materialModel.updateOne).not.toHaveBeenCalled();
    });

    it('không gửi allowReused → vẫn ưu tiên hàng tái sử dụng như trước', async () => {
      mockStock(stockDoc('BOX-M', 0, { kind: 'box', reusable: true, qty_new: 2, qty_reused: 5 }));
      await materials.consumeForParcels(session, [{ code: 'BOX-M', quantity: 1, planId: recB, parcelNo: 2 }], groupId, userId, {
        strict: true,
      });
      expect(rows()[0]).toMatchObject({ condition: 'reused', delta: -1 });
    });

    it('tháo kiện: thùng còn tốt → +1 tái sử dụng; thùng hỏng → ghi bỏ, không cộng tồn', async () => {
      mockStock(stockDoc('BOX-M', 0, { kind: 'box', reusable: true, qty_new: 2, qty_reused: 0 }));
      const ref = { groupId, planId: recA, parcelNo: 1 };
      expect(await materials.recoverFromUnpack([{ code: 'BOX-M', quantity: 1, condition: 'reusable' }], ref, userId, session)).toEqual([
        { code: 'BOX-M', quantity: 1, outcome: 'reused' },
      ]);
      const [, update] = materialModel.updateOne.mock.calls[0] as [unknown, { $inc: Record<string, number> }];
      expect(update.$inc).toEqual({ qty_reused: 1 });
      expect(rows()[0]).toMatchObject({ type: 'recover', condition: 'reused', delta: 1 });

      materialModel.updateOne.mockClear();
      expect(await materials.recoverFromUnpack([{ code: 'BOX-M', quantity: 1, condition: 'damaged' }], ref, userId, session)).toEqual([
        { code: 'BOX-M', quantity: 1, outcome: 'discarded' },
      ]);
      expect(materialModel.updateOne).not.toHaveBeenCalled();
      expect(rows()[1]).toMatchObject({ type: 'discard', condition: 'discarded' });
    });

    it('vật tư chèn tái sử dụng được: thu hồi đúng số lượng vào kho tái sử dụng', async () => {
      mockStock(stockDoc('FOAM', 10, { reusable: true }));
      const ref = { groupId, planId: recA, parcelNo: 1 };
      expect(
        await materials.recoverFromUnpack([{ code: 'FOAM', quantity: 4, condition: 'reusable', strict: true }], ref, userId, session),
      ).toEqual([{ code: 'FOAM', quantity: 4, outcome: 'reused' }]);
      const [, update] = materialModel.updateOne.mock.calls[0] as [unknown, { $inc: Record<string, number> }];
      expect(update.$inc).toEqual({ qty_reused: 4 });
      expect(rows()[0]).toMatchObject({ type: 'recover', delta: 4 });
    });

    it('vật tư chèn loại dùng 1 lần mà khai thu hồi → PKG_MATERIAL_NOT_REUSABLE', async () => {
      mockStock(stockDoc('AIR', 10, { reusable: false }));
      await expect(
        materials.recoverFromUnpack(
          [{ code: 'AIR', quantity: 1, condition: 'reusable', strict: true }],
          { groupId, planId: recA, parcelNo: 1 },
          userId,
          session,
        ),
      ).rejects.toMatchObject({ errorCode: 'PKG_MATERIAL_NOT_REUSABLE' });
    });
  });
});
