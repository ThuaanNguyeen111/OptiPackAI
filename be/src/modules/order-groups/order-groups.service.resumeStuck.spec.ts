import { Types } from 'mongoose';
import { OrderGroupsService } from './order-groups.service';
import { GroupFulfillmentStatus } from './enums/group-fulfillment-status.enum';

// AOFP-520 — nhóm mới nằm ở awaiting_packaging tới khi nhân viên bấm «Bắt đầu lấy hàng»;
// cron chỉ gán lại người cho nhóm gán lỗi lúc tạo, không tự chuyển sang picking.
describe('OrderGroupsService.assignUnassignedAwaitingGroups', () => {
  function build(groups: Record<string, unknown>[], activeOrders: number): {
    service: OrderGroupsService;
    autoAssign: jest.Mock;
    find: jest.Mock;
  } {
    const autoAssign = jest.fn().mockResolvedValue({});
    const find = jest.fn(() => ({ sort: () => ({ limit: () => Promise.resolve(groups) }) }));
    const orderGroupModel = {
      find,
      findById: jest.fn((id: Types.ObjectId) => Promise.resolve({ _id: id, assigned_staff_id: new Types.ObjectId() })),
    };
    const orderModel = { countDocuments: jest.fn().mockResolvedValue(activeOrders) };
    const service = new OrderGroupsService(
      orderGroupModel as never,
      orderModel as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      { autoAssign } as never,
      {} as never,
      {} as never,
      {} as never,
      { reconcile: jest.fn().mockResolvedValue([]) } as never,
      {} as never,
    );
    return { service, autoAssign, find };
  }

  it('chỉ quét nhóm chưa có người; còn đơn hợp lệ → gán người + giữ chỗ, KHÔNG sang picking', async () => {
    const group = { _id: new Types.ObjectId(), __v: 0, assigned_staff_id: null };
    const { service, autoAssign, find } = build([group], 2);
    const reconcile = jest.spyOn(service, 'reconcileReservation').mockResolvedValue(undefined);
    const transition = jest.spyOn(service, 'transitionFulfillmentStatus');
    expect(await service.assignUnassignedAwaitingGroups()).toBe(1);
    expect(find).toHaveBeenCalledWith(
      expect.objectContaining({ fulfillment_status: GroupFulfillmentStatus.AWAITING_PACKAGING, assigned_staff_id: null }),
    );
    expect(autoAssign).toHaveBeenCalledWith(group._id.toString());
    expect(reconcile).toHaveBeenCalledTimes(1);
    expect(transition).not.toHaveBeenCalled();
  });

  it('nhóm không còn đơn hợp lệ → đi đường hủy tự động', async () => {
    const group = { _id: new Types.ObjectId(), __v: 0, assigned_staff_id: null };
    const { service, autoAssign } = build([group], 0);
    const cancel = jest.spyOn(service, 'cancelIfAllOrdersUnfulfillable').mockResolvedValue();
    expect(await service.assignUnassignedAwaitingGroups()).toBe(0);
    expect(cancel).toHaveBeenCalledWith(group._id.toString());
    expect(autoAssign).not.toHaveBeenCalled();
  });
});

// (09/10/2026) Chi tiết nhóm đơn trả kèm các đơn bên trong cho staff vận hành.
describe('OrderGroupsService.listOrdersInGroup', () => {
  it('trả đơn kèm người nhận và món đã gộp theo SKU', async () => {
    const groupId = new Types.ObjectId();
    const order = {
      _id: new Types.ObjectId(),
      platform: 'lazada',
      platform_order_id: '123',
      status: 'pending',
      recipient: { full_name: 'A', phone: '090', address_line1: '1 Đường X', city: 'HCM' },
      items: [
        { platform_order_item_id: '1', sku: 'S1', name: 'Áo', quantity: 1, unit_price: 100, status: 'pending' },
        { platform_order_item_id: '2', sku: 'S1', name: 'Áo', quantity: 1, unit_price: 100, status: 'pending' },
      ],
      created_at: new Date(),
    };
    const service = new OrderGroupsService(
      { findById: jest.fn().mockResolvedValue({ _id: groupId }) } as never,
      { find: () => ({ select: () => ({ sort: () => ({ lean: () => Promise.resolve([order]) }) }) }) } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
    const [view] = await service.listOrdersInGroup(groupId.toString());
    expect(view?.platformOrderId).toBe('123');
    expect(view?.recipient.fullName).toBe('A');
    expect(view?.items).toHaveLength(1);
    expect(view?.items[0]?.quantity).toBe(2);
  });
});
