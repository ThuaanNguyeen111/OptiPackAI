import { Types } from 'mongoose';
import { OrderGroupPickingService } from './order-group-picking.service';
import { GroupFulfillmentStatus } from './enums/group-fulfillment-status.enum';

/** Nhân viên lấy hàng xử lý sự cố thiếu hàng: nhóm về lại "đang lấy hàng", lần quét bổ sung mới trừ kho. */
describe('OrderGroupPickingService.resumeAfterMissing', () => {
  const groupId = new Types.ObjectId();
  const actor = new Types.ObjectId().toString();

  function build(group: Record<string, unknown>) {
    const core = {
      loadGroupOrThrow: jest.fn().mockResolvedValue(group),
      versionConflict: jest.fn().mockReturnValue(new Error('conflict')),
      transitionFulfillmentStatus: jest.fn().mockResolvedValue({ _id: groupId }),
      reconcileReservation: jest.fn().mockResolvedValue(undefined),
    };
    const updateOne = jest.fn().mockResolvedValue({});
    const create = jest.fn().mockResolvedValue({});
    const service = Object.create(OrderGroupPickingService.prototype) as Record<string, unknown>;
    service.core = core;
    service.orderGroupModel = { updateOne };
    service.activityLogModel = { create };
    return { service: service as unknown as OrderGroupPickingService, core, updateOne, create };
  }

  const base = { __v: 3, fulfillment_status: GroupFulfillmentStatus.PARTIAL_NEEDS_REVIEW, customer_confirmation: null, missing_report: { sku: 'AO-M' } };

  it('đưa nhóm về picking, xóa báo thiếu và ghi lịch sử', async () => {
    const { service, core, updateOne, create } = build(base);
    await service.resumeAfterMissing(groupId.toString(), actor, 3);

    expect(core.transitionFulfillmentStatus).toHaveBeenCalledWith(groupId.toString(), GroupFulfillmentStatus.PICKING, 3);
    expect(updateOne).toHaveBeenCalledWith({ _id: groupId }, { $set: { missing_report: null } });
    expect(core.reconcileReservation).toHaveBeenCalledWith(groupId.toString());
    const [entry] = create.mock.calls[0] as [Record<string, unknown>];
    expect(entry).toMatchObject({ action: 'order_group.missing_resumed', skus: ['AO-M'], actor_id: actor });
  });

  it('chỉ làm được khi nhóm đang thiếu hàng chờ quyết định', async () => {
    const { service, core } = build({ ...base, fulfillment_status: GroupFulfillmentStatus.PICKING });
    await expect(service.resumeAfterMissing(groupId.toString(), actor, 3)).rejects.toMatchObject({ message: expect.stringContaining('thiếu hàng') as string });
    expect(core.transitionFulfillmentStatus).not.toHaveBeenCalled();
  });

  it('đang chờ khách AURELLE xác nhận giao thiếu thì chưa lấy bổ sung được', async () => {
    const { service, core } = build({ ...base, customer_confirmation: { deadline_at: new Date() } });
    await expect(service.resumeAfterMissing(groupId.toString(), actor, 3)).rejects.toMatchObject({ message: expect.stringContaining('khách') as string });
    expect(core.transitionFulfillmentStatus).not.toHaveBeenCalled();
  });

  it('version cũ thì báo xung đột, không đổi gì', async () => {
    const { service, core } = build({ ...base, __v: 5 });
    await expect(service.resumeAfterMissing(groupId.toString(), actor, 3)).rejects.toThrow('conflict');
    expect(core.transitionFulfillmentStatus).not.toHaveBeenCalled();
  });
});
