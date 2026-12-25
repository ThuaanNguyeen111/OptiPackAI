import { Types } from 'mongoose';
import { MARKETPLACE_OVERRIDE_STATUSES, OrdersService } from './orders.service';
import { OrderStatus } from './enums/order-status.enum';

/** Mobile tìm đơn theo mã hoặc tên người nhận — BE lọc, không tải 100 đơn rồi lọc trên máy. */
describe('OrdersService.listOrders — tìm theo q', () => {
  let lastQuery: Record<string, unknown> = {};
  let service: OrdersService;

  beforeEach(() => {
    const find = (query: Record<string, unknown>): unknown => {
      lastQuery = query;
      return { sort: () => ({ limit: () => Promise.resolve([]) }) };
    };
    service = new OrdersService({ find } as never, {} as never, {}, {} as never, {} as never);
  });

  const queryOf = async (q: string): Promise<Record<string, unknown>> => {
    await service.listOrders({ q, limit: 20 });
    return lastQuery;
  };

  // Ô tìm thông minh: điều kiện tìm nằm trong $and (chi tiết ở utils/order-search.util.spec.ts).
  const searchOf = async (q: string): Promise<Record<string, RegExp>[] | undefined> => {
    const query = await queryOf(q);
    const and = query.$and as { $or: Record<string, RegExp>[] }[] | undefined;
    return and?.[0]?.$or;
  };

  it('khớp mã đơn sàn, số đơn (chứa chuỗi) hoặc tên người nhận (bỏ dấu, không phân biệt hoa thường)', async () => {
    const or = (await searchOf('  Nguyen An ')) ?? [];
    expect(or.slice(0, 3).map((c) => Object.keys(c)[0])).toEqual([
      'platform_order_id',
      'platform_order_number',
      'recipient.full_name',
    ]);
    expect(or[2]?.['recipient.full_name']?.test('ông NGUYỄN AN')).toBe(true);
    expect(or[0]?.platform_order_id?.test('xx-Nguyen An')).toBe(true);
  });

  it('ký tự đặc biệt trong q được hiểu nguyên văn, không thành regex', async () => {
    const or = (await searchOf('a.c(')) ?? [];
    expect(or[0]?.platform_order_id?.test('abc(')).toBe(false);
    expect(or[0]?.platform_order_id?.test('a.c(')).toBe(true);
  });

  it('q rỗng thì không lọc', async () => {
    expect((await queryOf('   ')).$and).toBeUndefined();
  });

  // Nhóm 1 đơn có consolidated_group_id nhưng is_consolidated=false — lọc thêm is_consolidated thì trả rỗng.
  it('lọc theo nhóm không thêm is_consolidated', async () => {
    const groupId = '665f1c2a9b1e8a0012345678';
    await service.listOrders({ consolidatedGroupId: groupId, limit: 20 });
    expect(String(lastQuery.consolidated_group_id)).toBe(groupId);
    expect(lastQuery).not.toHaveProperty('is_consolidated');
  });

  // Lọc theo bước kho, khớp cột Trạng thái.
  it('lọc theo bước kho: trạng thái sàn thường + nhóm đúng bước; giữ nguyên ô tìm q', async () => {
    const g = new Types.ObjectId();
    await service.listOrders({ q: 'An', limit: 20, progress: { groupIds: [g], includeUngrouped: false, marketplaceStatus: null } });
    const and = lastQuery.$and as { $or: Record<string, unknown>[] }[];
    expect(and).toHaveLength(2); // [ô tìm, bước kho]
    const cond = and[1];
    expect(cond?.$or).toEqual([{ status: { $nin: MARKETPLACE_OVERRIDE_STATUSES }, $or: [{ consolidated_group_id: { $in: [g] } }] }]);
  });

  it('«Chờ lấy hàng» gồm cả đơn chưa có nhóm; «Đã hủy» gồm cả đơn sàn đã hủy', async () => {
    await service.listOrders({ limit: 20, progress: { groupIds: [], includeUngrouped: true, marketplaceStatus: null } });
    const [waiting] = lastQuery.$and as { $or: { $or: Record<string, unknown>[] }[] }[];
    expect(waiting?.$or[0]?.$or).toContainEqual({ consolidated_group_id: null });
    await service.listOrders({ limit: 20, progress: { groupIds: [], includeUngrouped: false, marketplaceStatus: OrderStatus.CANCELED } });
    const [canceled] = lastQuery.$and as { $or: Record<string, unknown>[] }[];
    expect(canceled?.$or).toContainEqual({ status: OrderStatus.CANCELED });
  });

  it('AOFP-810: lọc đơn chờ xác nhận hủy, bỏ đơn mẫu; không lọc thì không thêm điều kiện', async () => {
    await service.listOrders({ needCancelConfirm: true, limit: 20 });
    expect(lastQuery).toMatchObject({ is_active: true, need_cancel_confirm: true, is_demo: { $ne: true } });
    await service.listOrders({ needCancelConfirm: false, limit: 20 });
    expect(lastQuery).toEqual({ is_active: true });
  });
});
