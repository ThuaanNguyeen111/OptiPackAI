import { Types } from 'mongoose';
import { StockReservationService } from './stock-reservation.service';

// 09/12/2026 — "Cần bổ sung" lý do (b): đọc số đang giữ cho đơn (chưa lấy) của nhiều mã trong 1 kho.
describe('StockReservationService.reservedInWarehouse', () => {
  it('trả số giữ theo khóa tồn của đúng kho; khóa không có / giữ 0 thì bỏ', async () => {
    const wh = new Types.ObjectId();
    const find = jest.fn(() => ({
      select: () => ({
        lean: () => Promise.resolve([
          { _id: `${wh.toString()}|M:QUAN-32`, reserved: 45 },
          { _id: `${wh.toString()}|M:AO-1`, reserved: 0 },
        ]),
      }),
    }));
    const service = new StockReservationService({} as never, { find } as never, {} as never, {} as never, {} as never, {} as never, {} as never);
    const result = await service.reservedInWarehouse(wh, ['M:QUAN-32', 'M:AO-1', 'M:VAY-9']);
    expect(find).toHaveBeenCalledWith({ _id: { $in: [`${wh.toString()}|M:QUAN-32`, `${wh.toString()}|M:AO-1`, `${wh.toString()}|M:VAY-9`] } });
    expect([...result.entries()]).toEqual([['M:QUAN-32', 45]]);
    await expect(service.reservedInWarehouse(wh, [])).resolves.toEqual(new Map());
  });
});
