import { Types } from 'mongoose';
import { buildOrderGroupResponses } from './order-groups.controller';
import type { OrderGroupDocument } from './schemas/order-group.schema';

// 17/12/2026 — trang Nhóm đơn cần tên người lấy hàng (hệ thống tự giao lúc tạo nhóm), không chỉ id.
describe('buildOrderGroupResponses — assignedStaffName', () => {
  const staffA = new Types.ObjectId();
  const group = (assigned: Types.ObjectId | null): OrderGroupDocument =>
    ({
      _id: new Types.ObjectId(),
      platform: 'lazada',
      shop_id: 's1',
      order_count: 1,
      fulfillment_status: 'awaiting_packaging',
      assigned_staff_id: assigned,
      order_priority: 'normal',
      packaging_deadline: null,
      is_overdue: false,
      __v: 0,
    }) as unknown as OrderGroupDocument;

  function service(getStaffNames: jest.Mock): never {
    return {
      getOrderCountsForGroups: jest.fn().mockResolvedValue(new Map()),
      getPackersForGroups: jest.fn().mockResolvedValue(new Map()),
      getStaffNames,
    } as never;
  }

  it('trả tên người được giao, nhóm chưa giao thì null; tra 1 lần cho cả danh sách', async () => {
    const getStaffNames = jest.fn().mockResolvedValue(new Map([[staffA.toString(), 'An']]));
    const [a, b, c] = await buildOrderGroupResponses(service(getStaffNames), [group(staffA), group(staffA), group(null)]);
    expect(a?.assignedStaffName).toBe('An');
    expect(b?.assignedStaffName).toBe('An');
    expect(c?.assignedStaffName).toBeNull();
    expect(getStaffNames).toHaveBeenCalledTimes(1);
  });

  it('tra tên lỗi thì vẫn trả danh sách, tên để trống', async () => {
    const getStaffNames = jest.fn().mockRejectedValue(new Error('db down'));
    const [a] = await buildOrderGroupResponses(service(getStaffNames), [group(staffA)]);
    expect(a?.assignedStaffId).toBe(staffA.toString());
    expect(a?.assignedStaffName).toBeNull();
  });

  it('không nhóm nào có người thì không truy vấn tên', async () => {
    const getStaffNames = jest.fn();
    await buildOrderGroupResponses(service(getStaffNames), [group(null)]);
    expect(getStaffNames).not.toHaveBeenCalled();
  });
});
