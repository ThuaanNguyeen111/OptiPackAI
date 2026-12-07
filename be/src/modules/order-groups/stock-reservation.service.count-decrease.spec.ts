import { Types } from 'mongoose';
import { StockReservationService } from './stock-reservation.service';

//!=============================================
// 07/12/2026 (10.2) — kiểm kê GIẢM: tính lại giữ chỗ theo TỔNG kho của mã.
// Nhóm tạo trước giữ trước, nhóm tạo sau nhả trước; nhóm thiếu gắn cờ stock_shortage.
//!=============================================
describe('StockReservationService.rebalanceAfterDecrease (10.2)', () => {
  const wh = new Types.ObjectId();
  const g1 = new Types.ObjectId();
  const g2 = new Types.ObjectId();
  const item = { master: null, platform: 'lazada', shopId: 's1', sku: 'QUAN-32' };

  function build(onHand: number, rows: { group: Types.ObjectId; reserved: number; needed: number; picked?: number }[]) {
    const docs = rows.map((r, i) => ({
      _id: new Types.ObjectId(), order_group_id: r.group, stock_key: 'S:lazada|s1|QUAN-32', warehouse_id: wh, status: 'active',
      quantity_reserved: r.reserved, quantity_needed: r.needed, quantity_picked: r.picked ?? 0, seller_sku: 'QUAN-32', idx: i,
    }));
    const groups = [
      { _id: g1, created_at: new Date('2026-12-01T08:00:00Z'), group_code: 'G1', stock_shortage_items: [] },
      { _id: g2, created_at: new Date('2026-12-02T08:00:00Z'), group_code: 'G2', stock_shortage_items: [{ sku: 'AO-1', needed: 1, reserved: 0, shortage: 1 }] },
    ];
    const chain = (v: unknown): Record<string, unknown> => {
      const q: Record<string, unknown> = {};
      q.select = () => q; q.session = () => q; q.lean = () => Promise.resolve(v);
      return q;
    };
    const reservationModel = { find: jest.fn(() => ({ session: () => Promise.resolve(docs) })), updateOne: jest.fn().mockResolvedValue({}) };
    const totalModel = { updateOne: jest.fn().mockResolvedValue({}) };
    const groupModel = {
      find: jest.fn(() => chain(groups)),
      findById: jest.fn((id: Types.ObjectId | string) => chain(groups.find((g) => g._id.toString() === id.toString()) ?? null)),
      updateOne: jest.fn().mockResolvedValue({}),
    };
    const assignmentModel = { aggregate: jest.fn(() => Object.assign(Promise.resolve([{ total: onHand }]), { session: jest.fn() })) };
    const session = { withTransaction: jest.fn(async (fn: () => Promise<void>) => fn()), endSession: jest.fn() };
    const service = new StockReservationService(
      reservationModel as never, totalModel as never, groupModel as never, assignmentModel as never, {} as never,
      { startSession: jest.fn().mockResolvedValue(session) } as never, { notify: jest.fn() } as never,
    );
    return { service, reservationModel, totalModel, groupModel, docs };
  }

  it('kho 8 → 2, G1 (trước) giữ 3, G2 giữ 4 → G1 giữ 2 thiếu 1, G2 giữ 0 thiếu 4; cả 2 gắn cờ, tổng giữ −5', async () => {
    const { service, reservationModel, totalModel, groupModel, docs } = build(2, [{ group: g2, reserved: 4, needed: 4 }, { group: g1, reserved: 3, needed: 3 }]);
    const changed = await service.rebalanceAfterDecrease(wh, item);
    expect(changed).toEqual([
      { groupId: g1.toString(), groupCode: 'G1', sku: 'QUAN-32', needed: 3, reserved: 2, shortage: 1 },
      { groupId: g2.toString(), groupCode: 'G2', sku: 'QUAN-32', needed: 4, reserved: 0, shortage: 4 },
    ]);
    expect(reservationModel.updateOne).toHaveBeenCalledWith({ _id: docs[1]?._id }, { $set: { quantity_reserved: 2 } }, expect.anything());
    expect(reservationModel.updateOne).toHaveBeenCalledWith({ _id: docs[0]?._id }, { $set: { quantity_reserved: 0 } }, expect.anything());
    expect(totalModel.updateOne).toHaveBeenLastCalledWith({ _id: `${wh.toString()}|S:lazada|s1|QUAN-32` }, { $inc: { reserved: -5 } }, expect.anything());
    // G2 đang thiếu mã khác (AO-1) → giữ dòng đó, thêm dòng QUAN-32
    expect(groupModel.updateOne).toHaveBeenCalledWith(
      { _id: g2.toString() },
      { $set: { stock_shortage: true, stock_shortage_items: [{ sku: 'AO-1', needed: 1, reserved: 0, shortage: 1 }, { sku: 'QUAN-32', needed: 4, reserved: 0, shortage: 4 }] } },
    );
  });

  it('kho 8 → 7, đang giữ 7 → đủ, không đổi gì', async () => {
    const { service, reservationModel, groupModel } = build(7, [{ group: g1, reserved: 3, needed: 3 }, { group: g2, reserved: 4, needed: 4 }]);
    expect(await service.rebalanceAfterDecrease(wh, item)).toEqual([]);
    expect(reservationModel.updateOne).not.toHaveBeenCalled();
    expect(groupModel.updateOne).not.toHaveBeenCalled();
  });

  it('phần đã quét không đụng: G1 cần 3 đã quét 1 (còn giữ 2) → "cần" tính 2', async () => {
    const { service } = build(1, [{ group: g1, reserved: 2, needed: 3, picked: 1 }]);
    expect(await service.rebalanceAfterDecrease(wh, item)).toEqual([
      { groupId: g1.toString(), groupCode: 'G1', sku: 'QUAN-32', needed: 2, reserved: 1, shortage: 1 },
    ]);
  });
});
