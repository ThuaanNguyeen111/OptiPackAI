import { Types } from 'mongoose';
import type { PickedLots } from '../warehouse/schemas/stock-lot.schema';
import { OrderGroupsService } from './order-groups.service';

/** Lô và giá nhập của hàng nhóm đã lấy: đọc giá đang ghi ở lô, không còn lô thì dùng giá chụp lúc lấy. */
describe('OrderGroupsService.getPickedLots', () => {
  const groupId = new Types.ObjectId();
  const oldLot = new Types.ObjectId();
  const alloc = (quantity: number, vnd: number | null, lot = new Types.ObjectId()): Record<string, unknown> => ({
    lot_id: lot, lot_code: 'L', received_at: new Date(0), quantity, unit_cost_vnd: vnd, unit_cost_source: vnd === null ? null : 'entered',
  });

  function costs(events: Record<string, unknown>[]): Promise<Map<string, PickedLots>> {
    const none = {} as never;
    const service = new OrderGroupsService(
      { findById: jest.fn().mockResolvedValue({ _id: groupId, pick_round: 1 }) } as never,
      none, none, none,
      { find: () => ({ lean: () => Promise.resolve(events) }) } as never,
      none, none, none, none, none, none, none, none, none,
      { find: () => ({ select: () => ({ session: () => ({ lean: () => Promise.resolve([{ _id: oldLot, unit_cost_vnd: 50_000, unit_cost_source: 'estimated' }]) }) }) }) } as never,
    );
    return service.getPickedLots(groupId.toString());
  }

  it('lấy từ 2 lô khác giá → bình quân theo số lượng; món đã trả kệ không tính', async () => {
    const cheap = alloc(3, 90_000);
    const result = await costs([
      { seller_sku: 'AO', scanned_quantity: 4, lot_allocations: [cheap, alloc(1, 120_000)] },
      { seller_sku: 'AO', scanned_quantity: -1, lot_allocations: [{ ...cheap, quantity: 1 }] },
    ]);
    expect(result.get('AO')?.cost).toEqual({ unit_cost_vnd: 100_000, unit_cost_source: 'entered' });
    expect(result.get('AO')?.lots.map((l) => [l.quantity, l.unit_cost_vnd])).toEqual([[2, 90_000], [1, 120_000]]);
  });

  it('giá ở lô đã sửa sau khi lấy → theo giá đang ghi ở lô', async () => {
    const result = await costs([{ seller_sku: 'AO', scanned_quantity: 2, lot_allocations: [alloc(2, 500_000, oldLot)] }]);
    expect(result.get('AO')?.cost).toEqual({ unit_cost_vnd: 50_000, unit_cost_source: 'estimated' });
  });

  it('có cái không rõ lô hoặc lô chưa có giá → giá để trống nhưng vẫn nhớ lô', async () => {
    const result = await costs([
      { seller_sku: 'AO', scanned_quantity: 3, lot_allocations: [alloc(2, 90_000)] },
      { seller_sku: 'QUAN', scanned_quantity: 1, lot_allocations: [alloc(1, null)] },
    ]);
    expect([...result.values()].map((x) => [x.cost.unit_cost_vnd, x.lots.length])).toEqual([[null, 1], [null, 1]]);
  });
});
