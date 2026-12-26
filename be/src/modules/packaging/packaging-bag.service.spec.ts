import { Types } from 'mongoose';
import { PackagingBagService } from './packaging-bag.service';

/** Kho túi giả: mỗi lần đọc thấy số đã trừ ở các dòng trước (cùng giao dịch). */
function setup(stock: Record<string, number>): {
  service: PackagingBagService;
  movements: Record<string, unknown>[];
  stock: Record<string, number>;
} {
  const bags = new Map(
    Object.keys(stock).map((code) => [code, { _id: new Types.ObjectId(), code, name: `Túi ${code}`, reorder_level: 10 }]),
  );
  const movements: Record<string, unknown>[] = [];
  const bagModel = {
    findOne: jest.fn(({ code }: { code: string }) => {
      const bag = bags.get(code);
      return { session: () => Promise.resolve(bag ? { ...bag, quantity_on_hand: stock[code] } : null) };
    }),
    updateOne: jest.fn((filter: { _id: Types.ObjectId; quantity_on_hand: { $gte: number } }, update: { $inc: { quantity_on_hand: number } }) => {
      const code = [...bags.values()].find((b) => b._id.equals(filter._id))?.code;
      if (!code || (stock[code] ?? 0) < filter.quantity_on_hand.$gte) return Promise.resolve({ modifiedCount: 0 });
      stock[code] = (stock[code] ?? 0) + update.$inc.quantity_on_hand;
      return Promise.resolve({ modifiedCount: 1 });
    }),
  };
  const movementModel = {
    create: jest.fn((docs: Record<string, unknown>[]) => {
      movements.push(...docs);
      return Promise.resolve(docs);
    }),
  };
  return { service: new PackagingBagService(bagModel as never, movementModel as never), movements, stock };
}

describe('PackagingBagService.consumeForParcels', () => {
  const ref = { groupId: new Types.ObjectId(), planId: new Types.ObjectId() };

  it('trừ đủ: ghi sổ consume từng kiện, trả before/after để cảnh báo tồn thấp', async () => {
    const { service, movements, stock } = setup({ 'ZIP-M': 12 });
    const out = await service.consumeForParcels(
      {} as never,
      [
        { code: 'ZIP-M', quantity: 2, parcelNo: 1 },
        { code: 'ZIP-M', quantity: 1, parcelNo: 2 },
      ],
      ref,
      'u1',
    );
    expect(stock['ZIP-M']).toBe(9);
    expect(out.shortfalls).toEqual([]);
    expect(out.consumed).toEqual([{ code: 'ZIP-M', name: 'Túi ZIP-M', before: 12, after: 9, reorderLevel: 10 }]);
    expect(movements.map((m) => [m.parcel_no, m.delta, m.type])).toEqual([
      [1, -2, 'consume'],
      [2, -1, 'consume'],
    ]);
  });

  it('thiếu túi: KHÔNG chặn — trừ phần có, trả phần thiếu theo kiện', async () => {
    const { service, stock } = setup({ 'ZIP-M': 1 });
    const out = await service.consumeForParcels({} as never, [{ code: 'ZIP-M', quantity: 3, parcelNo: 1 }], ref, 'u1');
    expect(stock['ZIP-M']).toBe(0);
    expect(out.shortfalls).toEqual([{ parcelNo: 1, code: 'ZIP-M', missing: 2 }]);
    // Tiền túi tính theo số món cần, không theo tồn ghi trong máy; chưa có giá thì 0.
    expect(out.costs).toEqual([{ parcelNo: 1, code: 'ZIP-M', name: 'Túi ZIP-M', quantity: 3, costVnd: 0 }]);
  });

  it('mã túi không còn trong danh mục: ghi thiếu toàn bộ, không lỗi', async () => {
    const { service } = setup({});
    const out = await service.consumeForParcels({} as never, [{ code: 'ZIP-X', quantity: 2, parcelNo: 3 }], ref, 'u1');
    expect(out.shortfalls).toEqual([{ parcelNo: 3, code: 'ZIP-X', missing: 2 }]);
    expect(out.consumed).toEqual([]);
  });
});

// 11/11/2026 — nhập túi zip từ NCC phải kèm ảnh phiếu.
// AOFP-373 — túi zip trừ ở kho của nhóm đơn, không trừ tổng mọi kho.
describe('PackagingBagService.consumeForParcels — theo kho', () => {
  const ref = { groupId: new Types.ObjectId(), planId: new Types.ObjectId() };

  it('kho của nhóm hết túi (kho khác còn): trừ 0, báo thiếu; có túi thì trừ qua ledger ở đúng kho', async () => {
    const whA = new Types.ObjectId();
    const atA: Record<string, number> = { 'ZIP-M': 0 };
    const ledger = {
      warehouseOfGroup: jest.fn(() => Promise.resolve(whA)),
      counts: jest.fn((_wh: Types.ObjectId, code: string) => Promise.resolve({ qty_new: atA[code] ?? 0, qty_reused: 0, qty_internal: 0 })),
      take: jest.fn((_s: unknown, _wh: Types.ObjectId, code: string, _pool: string, qty: number) => {
        if ((atA[code] ?? 0) < qty) return Promise.resolve(false);
        atA[code] = (atA[code] ?? 0) - qty;
        return Promise.resolve(true);
      }),
    };
    const { service: base, stock } = setup({ 'ZIP-M': 50 }); // tổng mọi kho còn 50
    const { bagModel, movementModel } = base as unknown as { bagModel: unknown; movementModel: unknown };
    const service = new PackagingBagService(bagModel as never, movementModel as never, undefined, undefined, ledger as never);

    const empty = await service.consumeForParcels({} as never, [{ code: 'ZIP-M', quantity: 2, parcelNo: 1 }], ref, 'u1');
    expect(empty.shortfalls).toEqual([{ parcelNo: 1, code: 'ZIP-M', missing: 2 }]);
    expect(ledger.take).not.toHaveBeenCalled();

    atA['ZIP-M'] = 5;
    const out = await service.consumeForParcels({} as never, [{ code: 'ZIP-M', quantity: 2, parcelNo: 1 }], ref, 'u1');
    expect(ledger.take).toHaveBeenCalledWith({}, whA, 'ZIP-M', 'qty_new', 2, 'bag');
    expect(out.consumed).toEqual([{ code: 'ZIP-M', name: 'Túi ZIP-M', before: 5, after: 3, reorderLevel: 10 }]);
    expect(stock['ZIP-M']).toBe(50); // tổng do ledger tự trừ, service không đụng thẳng
  });
});

describe('PackagingBagService.stockIn — ảnh phiếu NCC', () => {
  it('thiếu ảnh phiếu → PKG_PURCHASE_PHOTO_REQUIRED, không đụng tồn', async () => {
    const { service, movements } = setup({ 'ZIP-M': 5 });
    await expect(service.stockIn(new Types.ObjectId().toString(), { quantity: 10 }, 'u1')).rejects.toMatchObject({
      errorCode: 'PKG_PURCHASE_PHOTO_REQUIRED',
    });
    expect(movements).toHaveLength(0);
  });
});
