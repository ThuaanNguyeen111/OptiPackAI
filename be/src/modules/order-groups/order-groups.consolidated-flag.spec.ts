import { Types } from 'mongoose';
import { OrderGroupsService } from './order-groups.service';

//!=============================================
// Đơn gom đến muộn vào nhóm ĐÃ CÓ: mọi đơn trong nhóm đều phải có is_consolidated=true
// (danh sách Đơn hàng và trang chi tiết cùng ghi "Đơn gộp").
//!=============================================
describe('OrderGroupsService — cờ is_consolidated theo số đơn trong nhóm (27/11/2026)', () => {
  const groupId = new Types.ObjectId();

  function build(total: number, extra: Record<string, unknown> = {}): { service: OrderGroupsService; updateMany: jest.Mock } {
    const updateMany = jest.fn().mockResolvedValue({ modifiedCount: 1 });
    const service = Object.create(OrderGroupsService.prototype) as OrderGroupsService;
    Object.assign(service, { orderModel: { countDocuments: jest.fn().mockResolvedValue(total), updateMany, ...extra } });
    return { service, updateMany };
  }

  it('nhóm 2 đơn → mọi đơn trong nhóm is_consolidated=true (kể cả đơn cũ)', async () => {
    const { service, updateMany } = build(2);
    await service.syncConsolidatedFlags(groupId);
    expect(updateMany).toHaveBeenCalledWith(
      { consolidated_group_id: groupId, is_consolidated: { $ne: true } },
      { $set: { is_consolidated: true } },
    );
  });

  it('nhóm còn 1 đơn (đã tách) → false', async () => {
    const { service, updateMany } = build(1);
    await service.syncConsolidatedFlags(groupId);
    expect(updateMany).toHaveBeenCalledWith(
      { consolidated_group_id: groupId, is_consolidated: { $ne: false } },
      { $set: { is_consolidated: false } },
    );
  });

  it('cron sửa dữ liệu cũ: chỉ đụng nhóm có cờ lệch', async () => {
    const skewed = new Types.ObjectId();
    const { service, updateMany } = build(2, { aggregate: jest.fn().mockResolvedValue([{ _id: skewed }]) });
    await expect(service.repairConsolidatedFlags()).resolves.toBe(1);
    expect(updateMany).toHaveBeenCalledTimes(1);
    expect((updateMany.mock.calls[0] as [{ consolidated_group_id: Types.ObjectId }])[0].consolidated_group_id).toBe(skewed);
  });
});
