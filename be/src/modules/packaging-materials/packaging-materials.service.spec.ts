import { Types } from 'mongoose';
import { PackagingMaterialsService } from './packaging-materials.service';
import { PACKAGING_MATERIAL_ERROR_CODES as E } from './packaging-materials.errors';

/** Query giả: vừa await được trực tiếp, vừa gọi được .session(). */
function q<T>(value: T): Promise<T> & { session: jest.Mock } {
  return Object.assign(Promise.resolve(value), { session: jest.fn().mockResolvedValue(value) });
}

//!=============================================
// Vật liệu đóng gói — quy tắc nghiệp vụ: ưu tiên hàng tái sử dụng (ghi tiết kiệm);
// hàng dễ vỡ chỉ dùng thùng mới; không chặn pack khi thiếu vật liệu; pack lại không
// trừ 2 lần; khai vật liệu thực tế thì trừ đúng ngăn đã khai và ghi nhận có theo gợi ý
// hay không; hạng A phải gỡ nhãn cũ; hạng B vào kho nội bộ; hạng C ghi nhận loại bỏ.
//!=============================================
describe('PackagingMaterialsService', () => {
  let materialModel: { findOne: jest.Mock; updateOne: jest.Mock; create: jest.Mock; findOneAndUpdate: jest.Mock };
  let movementModel: { exists: jest.Mock; create: jest.Mock; aggregate: jest.Mock; updateMany: jest.Mock };
  let startSession: jest.Mock;
  let service: PackagingMaterialsService;

  const boxM = { _id: new Types.ObjectId(), code: 'BOX-M', kind: 'box', reusable: true, unit_cost_vnd: 6500, max_reuse_cycles: 3, qty_new: 10, qty_reused: 2, qty_internal: 0, is_active: true };
  const bubble = { _id: new Types.ObjectId(), code: 'BUBBLE', kind: 'cushioning', reusable: true, unit_cost_vnd: 1500, max_reuse_cycles: 3, qty_new: 20, qty_reused: 0, qty_internal: 0, is_active: true };
  const moves = (): Record<string, unknown>[] => movementModel.create.mock.calls.map((c) => (c as [[Record<string, unknown>]])[0][0]);

  beforeEach(() => {
    materialModel = { findOne: jest.fn(), updateOne: jest.fn().mockResolvedValue({ modifiedCount: 1 }), create: jest.fn(), findOneAndUpdate: jest.fn() };
    movementModel = { exists: jest.fn().mockReturnValue(q(null)), create: jest.fn().mockResolvedValue([{}]), aggregate: jest.fn(), updateMany: jest.fn().mockResolvedValue({}) };
    const session = { withTransaction: jest.fn(async (fn: () => Promise<void>) => fn()), endSession: jest.fn() };
    startSession = jest.fn().mockResolvedValue(session);
    service = new PackagingMaterialsService(materialModel as never, movementModel as never, { startSession } as never);
  });

  // 08/11/2026 — sửa ngưỡng qua PATCH /packaging-materials/:code (túi niêm phong dùng route này).
  it('sửa ngưỡng: lưu reorder_level và báo khi tồn hiện có rơi vào mức cảnh báo', async () => {
    const mailer = { ...boxM, code: 'MAIL-M', name: 'Túi niêm phong M', kind: 'mailer', qty_new: 40, qty_reused: 0, reorder_level: 20 };
    materialModel.findOne.mockReturnValue(q(mailer));
    materialModel.findOneAndUpdate.mockResolvedValue({ ...mailer, reorder_level: 50 });
    const notifyIfWorse = jest.fn(() => Promise.resolve());
    const withAlerts = new PackagingMaterialsService(materialModel as never, movementModel as never, { startSession } as never, { notifyIfWorse } as never);
    const updated = await withAlerts.update('MAIL-M', { reorder_level: 50 });
    expect(updated.reorder_level).toBe(50);
    const set = (materialModel.findOneAndUpdate.mock.calls[0] as [unknown, { $set: Record<string, unknown> }])[1].$set;
    expect(set.reorder_level).toBe(50);
    expect(notifyIfWorse).toHaveBeenCalledWith(expect.objectContaining({ kind: 'material', code: 'MAIL-M', before: 40, after: 40, previousReorderLevel: 20, reorderLevel: 50 }));
  });

  it('AOFP-881 — vật liệu đệm sửa được kích thước (dài, rộng, độ dày); thùng thì không', async () => {
    const wrap = { ...boxM, code: 'BUBBLE-WRAP', name: 'Xốp hơi', kind: 'cushioning', length_cm: null, width_cm: null, height_cm: null };
    materialModel.findOne.mockReturnValue(q(wrap));
    materialModel.findOneAndUpdate.mockResolvedValue({ ...wrap, length_cm: 40, width_cm: 30, height_cm: 0.5 });
    const updated = await service.update('BUBBLE-WRAP', { length_cm: 40, width_cm: 30, height_cm: 0.5 });
    expect(updated.height_cm).toBe(0.5);
    const set = (materialModel.findOneAndUpdate.mock.calls[0] as [unknown, { $set: Record<string, unknown> }])[1].$set;
    expect(set).toEqual({ length_cm: 40, width_cm: 30, height_cm: 0.5 });

    materialModel.findOneAndUpdate.mockClear();
    materialModel.findOne.mockReturnValue(q(boxM));
    await expect(service.update('BOX-M', { height_cm: 12 })).rejects.toMatchObject({ errorCode: E.INVALID_DEFINITION });
    expect(materialModel.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('khai thùng thiếu kích thước -> 400 PKG_MATERIAL_INVALID_DEFINITION', async () => {
    await expect(service.create({ code: 'BOX-X', name: 'Thùng', kind: 'box', unit_cost_vnd: 1000 })).rejects.toMatchObject({ errorCode: E.INVALID_DEFINITION });
  });

  // Gộp main + thi_dev (04/10/2026): đóng gói trừ tồn theo KIỆN của kế hoạch đóng gói.
  describe('consumeForParcels — trừ tồn khi đóng gói theo kiện', () => {
    const planId = new Types.ObjectId();
    const gid = new Types.ObjectId();
    const session = {} as never;

    it('thùng: dùng hàng TÁI SỬ DỤNG trước (ghi tiết kiệm), thiếu mới lấy hàng mới; ghi kiện + kế hoạch vào sổ', async () => {
      materialModel.findOne.mockReturnValue(q({ ...boxM, qty_reused: 1 }));
      const r = await service.consumeForParcels(
        session,
        [{ code: 'BOX-M', quantity: 2, planId, parcelNo: 1 }],
        gid,
        'pk-1',
        { strict: true },
      );
      expect(moves().map((m) => [m.condition, m.delta, m.saving_vnd])).toEqual([['reused', -1, 6500], ['new', -1, 0]]);
      expect(moves()[0]).toMatchObject({ type: 'consume', parcel_no: 1, packing_plan_id: planId, ref_id: gid.toString() });
      expect(r.consumed[0]).toMatchObject({ code: 'BOX-M', before: 11, after: 9, savingVnd: 6500 });
      expect(r.shortfalls).toEqual([]);
    });

    it('thùng (strict) không đủ tồn -> gọi onShortage/ném lỗi, KHÔNG trừ gì', async () => {
      materialModel.findOne.mockReturnValue(q({ ...boxM, qty_new: 0, qty_reused: 0 }));
      await expect(
        service.consumeForParcels(session, [{ code: 'BOX-M', quantity: 1, planId, parcelNo: 2 }], gid, 'pk-1', { strict: true }),
      ).rejects.toMatchObject({ errorCode: E.INSUFFICIENT_STOCK });
      expect(materialModel.updateOne).not.toHaveBeenCalled();
    });

    it('vật tư chèn (không strict) thiếu -> trừ phần có, trả shortfall, KHÔNG chặn', async () => {
      materialModel.findOne.mockReturnValue(q({ ...bubble, reusable: false, qty_new: 3 }));
      const r = await service.consumeForParcels(
        session,
        [{ code: 'BUBBLE', quantity: 5, planId, parcelNo: 1 }],
        gid,
        'pk-1',
        { strict: false },
      );
      expect(moves().map((m) => [m.condition, m.delta])).toEqual([['new', -3]]);
      expect(r.shortfalls).toEqual([{ planId, parcelNo: 1, code: 'BUBBLE', missing: 2 }]);
    });

    // (21/10/2026) Nhân viên chọn nguồn thùng.
    it('source=new -> bỏ qua ngăn tái sử dụng dù còn, chỉ lấy hàng mới; ghi lý do vào sổ; trả nguồn theo kiện', async () => {
      materialModel.findOne.mockReturnValue(q(boxM));
      const r = await service.consumeForParcels(
        session,
        [{ code: 'BOX-M', quantity: 1, planId, parcelNo: 3, source: 'new', note: 'Kiện 3: chọn thùng mới — REUSED_BOX_WORN' }],
        gid,
        'pk-1',
        { strict: true },
      );
      expect(moves().map((m) => [m.condition, m.delta, m.saving_vnd, m.note])).toEqual([
        ['new', -1, 0, 'Kiện 3: chọn thùng mới — REUSED_BOX_WORN'],
      ]);
      expect(r.consumed[0]?.sources).toEqual([{ parcelNo: 3, source: 'new', quantity: 1 }]);
    });

    it('source=reused mà ngăn tái sử dụng hết -> strict báo thiếu, KHÔNG âm thầm lấy hàng mới', async () => {
      materialModel.findOne.mockReturnValue(q({ ...boxM, qty_reused: 0 }));
      await expect(
        service.consumeForParcels(session, [{ code: 'BOX-M', quantity: 1, planId, parcelNo: 1, source: 'reused' }], gid, 'pk-1', { strict: true }),
      ).rejects.toMatchObject({ errorCode: E.INSUFFICIENT_STOCK });
      expect(materialModel.updateOne).not.toHaveBeenCalled();
    });

    it('thùng không bật reusable -> không lấy từ ngăn tái sử dụng (dù số liệu cũ còn), lấy hàng mới', async () => {
      materialModel.findOne.mockReturnValue(q({ ...boxM, reusable: false, qty_reused: 4 }));
      const r = await service.consumeForParcels(session, [{ code: 'BOX-M', quantity: 1, planId, parcelNo: 1 }], gid, 'pk-1', { strict: true });
      expect(moves().map((m) => m.condition)).toEqual(['new']);
      expect(r.consumed[0]?.sources).toEqual([{ parcelNo: 1, source: 'new', quantity: 1 }]);
    });

    it('mã không có trong kho (không strict) -> toàn bộ là shortfall', async () => {
      materialModel.findOne.mockReturnValue(q(null));
      const r = await service.consumeForParcels(session, [{ code: 'X', quantity: 2, planId, parcelNo: 1 }], gid, 'pk-1', { strict: false });
      expect(r.shortfalls[0]).toMatchObject({ code: 'X', missing: 2 });
      expect(movementModel.create).not.toHaveBeenCalled();
    });
  });

  describe('thu hồi từ hàng hoàn', () => {
    beforeEach(() => materialModel.findOne.mockReturnValue(q(boxM)));
    const session = {} as never;

    it('hạng A chưa gỡ nhãn cũ -> 400 PKG_OLD_LABEL_NOT_REMOVED', async () => {
      await expect(service.recoverFromReturn([{ material_code: 'BOX-M', quantity: 1, grade: 'A' }], 'rma-1', 'wh-1', session))
        .rejects.toMatchObject({ errorCode: E.OLD_LABEL_NOT_REMOVED });
    });

    it('hạng A hợp lệ -> kho tái sử dụng; hạng B -> kho NỘI BỘ; hạng C -> ghi nhận loại bỏ', async () => {
      const r = await service.recoverFromReturn([
        { material_code: 'BOX-M', quantity: 1, grade: 'A', reuse_cycle_seen: 1, old_label_removed: true },
        { material_code: 'BOX-M', quantity: 2, grade: 'B' },
        { material_code: 'BOX-M', quantity: 1, grade: 'C' },
      ], 'rma-1', 'wh-1', session);
      expect(r.map((x) => x.outcome)).toEqual(['Dùng lại được — đã nhập vào tồn', 'Hạng B — vào kho vật liệu nội bộ', 'Không dùng lại được — loại bỏ']);
      expect(materialModel.updateOne).toHaveBeenCalledWith({ _id: boxM._id }, { $inc: { qty_reused: 1 } }, expect.anything());
      expect(materialModel.updateOne).toHaveBeenCalledWith({ _id: boxM._id }, { $inc: { qty_internal: 2 } }, expect.anything());
      expect(moves().map((m) => [m.type, m.condition])).toEqual([['recover', 'reused'], ['recover', 'internal'], ['discard', 'discarded']]);
    });

    it('hạng A đã dùng 3/3 lần -> tự hạ hạng C, ghi nhận loại bỏ', async () => {
      const r = await service.recoverFromReturn([{ material_code: 'BOX-M', quantity: 1, grade: 'A', reuse_cycle_seen: 3, old_label_removed: true }], 'rma-1', 'wh-1', session);
      expect(r[0]?.recoveredToReuse).toBe(false);
      expect(moves()[0]).toMatchObject({ type: 'discard' });
    });
  });

  it('xuất dùng nội bộ vượt tồn hạng B -> 409 PKG_INSUFFICIENT_INTERNAL', async () => {
    materialModel.findOne.mockReturnValue(q({ ...boxM, qty_internal: 1 }));
    materialModel.updateOne.mockResolvedValue({ modifiedCount: 0 }); // AOFP-373 — trừ có điều kiện qua updateOne
    await expect(service.internalUse('BOX-M', { quantity: 5, purpose: 'Chia khu' }, 'wh-1')).rejects.toMatchObject({ errorCode: E.INSUFFICIENT_INTERNAL });
  });

  it('savingsSummary: tiết kiệm, tỷ lệ dùng lại, tỷ lệ làm theo gợi ý', async () => {
    movementModel.aggregate
      .mockResolvedValueOnce([
        { _id: { type: 'consume', condition: 'new' }, units: 6, saving: 0 },
        { _id: { type: 'consume', condition: 'reused' }, units: 2, saving: 13000 },
        { _id: { type: 'recover', condition: 'internal' }, units: 4, saving: 0 },
      ])
      .mockResolvedValueOnce([{ _id: 'g1', followed: true }, { _id: 'g2', followed: true }, { _id: 'g3', followed: false }, { _id: 'g4', followed: true }]);
    await expect(service.savingsSummary()).resolves.toMatchObject({
      totalSavingVnd: 13000, reuseRate: 25, unitsRecoveredInternal: 4, groupsPacked: 4, groupsFollowedRecommendation: 3, recommendationFollowRate: 75,
    });
  });
});
