import { Types } from 'mongoose';
import { OrderGroupsService } from './order-groups.service';
import { GroupFulfillmentStatus } from './enums/group-fulfillment-status.enum';
import { OrderStatus } from '../orders/enums/order-status.enum';
import { OrderGroupRegroupService } from './order-group-regroup.service';
/** Liên kết/tách/gộp đã dời sang OrderGroupRegroupService; dựng nó từ đúng các mock của core. */
/* eslint-disable @typescript-eslint/dot-notation -- đọc field private của core (TS chỉ cho qua ngoặc vuông) */
function regroupFor(core: OrderGroupsService): OrderGroupRegroupService {
  return new OrderGroupRegroupService(
    core['orderGroupModel'],
    core['orderModel'],
    core['pickEventModel'],
    core['connection'],
    core,
    core['activityLogModel'],
  );
}
/* eslint-enable @typescript-eslint/dot-notation */


//!=============================================
// (1) getOrCreateGroupForOrder() phải set recipient_key khi tạo group mới;
// (2) cancelIfAllOrdersUnfulfillable() (N1) — tự động hủy nhóm khi mọi
//     đơn bên trong không còn fulfill được, nhả giữ chỗ đóng gói;
// (3) findLinkedGroups() — nhóm khác cùng recipient_key, chưa giao xong.
//!=============================================
describe('OrderGroupsService — recipient_key + N1 auto-cancel', () => {
  let service: OrderGroupsService;
  let outboxUpdate: jest.Mock;

  let orderGroupModel: {
    create: jest.Mock<Promise<unknown>, [{ recipient_key: string }]>;
    findById: jest.Mock;
    find: jest.Mock;
    findOneAndUpdate: jest.Mock;
    updateOne: jest.Mock;
    exists: jest.Mock;
  };
  let orderModel: { countDocuments: jest.Mock; updateOne: jest.Mock; find: jest.Mock; aggregate: jest.Mock };
  let pickEventModel: { find: jest.Mock };
  let staffAssignmentService: { autoAssign: jest.Mock };

  // truy vấn Mongoose giả: select/sort/limit/session trả lại chính nó,
  // lean() / await trả `value`, để các nhánh phụ (giữ chỗ, trả hàng dư về kệ, tự giao việc) chạy thật.
  function query(value: unknown): Record<string, unknown> {
    const q: Record<string, unknown> = {};
    for (const m of ['select', 'sort', 'limit', 'skip', 'session', 'populate']) q[m] = (): unknown => q;
    q.lean = (): Promise<unknown> => Promise.resolve(value);
    q.exec = q.lean;
    return q;
  }
  let packingPlanModel: { updateMany: jest.Mock; findOne: jest.Mock; updateOne: jest.Mock };
  let stockReservationService: { releaseGroup: jest.Mock; reconcile: jest.Mock };
  let notificationsService: {
    notify: jest.Mock;
    buildGroupAutoCanceledMessage: jest.Mock;
    buildPackagingPlanInvalidatedMessage: jest.Mock;
  };

  function makeOrder(
    overrides: Record<string, unknown> = {},
  ): Record<string, unknown> {
    return {
      _id: new Types.ObjectId(),
      platform: 'lazada',
      shop_id: 'shop-1',
      consolidated_group_id: null,
      recipient: {
        full_name: 'Nguyễn Văn A',
        phone: '0901234567',
        address_line1: '12 Đường 3/2',
        city: 'TP. Hồ Chí Minh',
      },
      ...overrides,
    };
  }

  beforeEach(() => {
    orderGroupModel = {
      create: jest.fn<Promise<unknown>, [{ recipient_key: string }]>(),
      findById: jest.fn(),
      find: jest.fn(),
      findOneAndUpdate: jest.fn(),
      updateOne: jest.fn().mockResolvedValue({}),
      exists: jest.fn().mockResolvedValue(null), // hàng chưa rời kho
    };
    orderModel = {
      countDocuments: jest.fn(),
      updateOne: jest.fn().mockResolvedValue({}),
      find: jest.fn(() => query([])),
      aggregate: jest.fn().mockResolvedValue([]),
    };
    pickEventModel = { find: jest.fn(() => query([])) };
    staffAssignmentService = { autoAssign: jest.fn().mockResolvedValue({}) };
    packingPlanModel = {
      updateMany: jest.fn().mockResolvedValue({}),
      // Chưa có phiên đóng gói (kế hoạch packing/packed) → luồng hủy như trước.
      findOne: jest.fn().mockReturnValue({ lean: jest.fn().mockResolvedValue(null) }),
      updateOne: jest.fn().mockResolvedValue({ matchedCount: 1 }),
    };
    notificationsService = {
      notify: jest.fn().mockResolvedValue({}),
      buildGroupAutoCanceledMessage: jest
        .fn()
        .mockReturnValue({ title: 't', message: 'm' }),
      buildPackagingPlanInvalidatedMessage: jest
        .fn()
        .mockReturnValue({ title: 't', message: 'm' }),
    };

    stockReservationService = { releaseGroup: jest.fn().mockResolvedValue(0), reconcile: jest.fn().mockResolvedValue([]) };
    outboxUpdate = jest.fn().mockResolvedValue({});
    service = new OrderGroupsService(
      orderGroupModel as never,
      orderModel as never,
      {} as never, // productMasterModel — không dùng trong đường code này
      {} as never, // skuBinAssignmentModel
      pickEventModel as never,
      {} as never, // userModel
      packingPlanModel as never,
      notificationsService as never,
      staffAssignmentService as never,
      {} as never, // connection
      {} as never, // inventoryMovementModel
      {} as never, // mappingModel
      stockReservationService as never,
      {} as never, // binLocationModel
      undefined, // stockLotModel
      { updateOne: outboxUpdate } as never,
    );
  });

  describe('getOrCreateGroupForOrder() — đơn gộp vào nhóm đang lấy hàng (AOFP-787)', () => {
    const joinGroup = async (platform: string, lastPickedAt: Date | null) => {
      const groupId = new Types.ObjectId();
      const order = { ...makeOrder(), _id: new Types.ObjectId(), platform, consolidated_group_id: groupId };
      orderGroupModel.findById.mockResolvedValue({ _id: groupId, order_count: 1, last_picked_at: lastPickedAt, save: jest.fn().mockResolvedValue({}) });
      orderModel.countDocuments.mockResolvedValue(2);
      await service.getOrCreateGroupForOrder(order as never);
      return { keys: (outboxUpdate.mock.calls as [{ idempotency_key: string }][]).map(([filter]) => filter.idempotency_key), order };
    };

    it('kho đã lấy món đầu: báo website cho đúng đơn vừa vào để khóa nút hủy', async () => {
      const { keys, order } = await joinGroup('chophien', new Date());
      expect(keys).toEqual([`ord:${String(order._id)}:processing:first_pick`]);
    });

    it('kho chưa lấy gì, hoặc đơn không phải của website: không báo', async () => {
      expect((await joinGroup('aurelle', null)).keys).toEqual([]);
      expect((await joinGroup('lazada', new Date())).keys).toEqual([]);
    });
  });

  describe('getOrCreateGroupForOrder() — set recipient_key khi tạo group mới', () => {
    it('đơn chưa có group -> recipient_key được tính từ recipient của đơn', async () => {
      const order = makeOrder();
      const createdGroup = { _id: new Types.ObjectId() };
      orderGroupModel.create.mockResolvedValue(createdGroup);
      // prepareForPicking() gọi autoAssign/findById nội bộ —
      // mock findById để nó không throw (best-effort, service tự bọc try/catch).
      orderGroupModel.findById.mockResolvedValue(null);

      await service.getOrCreateGroupForOrder(order as never);

      expect(orderGroupModel.create).toHaveBeenCalledWith(
        expect.objectContaining({
          recipient_key: expect.any(String) as string,
        }),
      );
      const [callArg] = orderGroupModel.create.mock.calls[0] ?? [];
      expect(callArg?.recipient_key).toHaveLength(64); // sha256 hex
      // Nhánh phụ chạy thật (không còn văng "is not a function"): tự giao việc lấy hàng + giữ chỗ.
      expect(staffAssignmentService.autoAssign).toHaveBeenCalledWith(createdGroup._id.toString());
    });

    it('AOFP-330 AC4: lượt khác vừa gán nhóm cho đơn → xoá nhóm vừa tạo, dùng nhóm kia, không để nhóm rỗng', async () => {
      const order = makeOrder();
      const createdGroup = { _id: new Types.ObjectId() };
      const otherGroup = { _id: new Types.ObjectId(), order_count: 2 };
      orderGroupModel.create.mockResolvedValue(createdGroup);
      Object.assign(orderGroupModel, { deleteOne: jest.fn().mockResolvedValue({}) });
      orderModel.updateOne.mockResolvedValueOnce({ matchedCount: 0 });
      Object.assign(orderModel, { findById: jest.fn().mockResolvedValue({ ...order, consolidated_group_id: otherGroup._id }) });
      orderGroupModel.findById.mockResolvedValue(otherGroup);
      orderModel.countDocuments.mockResolvedValue(2);

      const result = await service.getOrCreateGroupForOrder(order as never);

      expect(result._id).toBe(otherGroup._id);
      expect((orderGroupModel as unknown as { deleteOne: jest.Mock }).deleteOne).toHaveBeenCalledWith({ _id: createdGroup._id });
      expect((orderModel.updateOne.mock.calls[0] as unknown[] | undefined)?.[0]).toEqual({ _id: order._id, consolidated_group_id: null });
      expect(staffAssignmentService.autoAssign).not.toHaveBeenCalled();
    });
  });

  describe('cancelIfAllOrdersUnfulfillable() (N1)', () => {
    it('nhóm returning không tự hủy theo đồng bộ đơn trước khi kho kiểm hàng', async () => {
      const groupId = new Types.ObjectId();
      orderGroupModel.findById.mockResolvedValue({
        _id: groupId, fulfillment_status: GroupFulfillmentStatus.RETURNING, __v: 0,
      });
      await service.cancelIfAllOrdersUnfulfillable(groupId.toString());
      expect(orderModel.countDocuments).not.toHaveBeenCalled();
      expect(orderGroupModel.findOneAndUpdate).not.toHaveBeenCalled();
      expect(stockReservationService.releaseGroup).not.toHaveBeenCalled();
    });

    it('nhóm đang PICKING, còn 1 đơn fulfill được -> KHÔNG hủy, KHÔNG notify', async () => {
      const groupId = new Types.ObjectId().toString();
      orderGroupModel.findById.mockResolvedValue({
        _id: groupId,
        fulfillment_status: GroupFulfillmentStatus.PICKING,
        __v: 0,
      });
      orderModel.countDocuments.mockResolvedValue(1); // còn 1 đơn fulfill được

      await service.cancelIfAllOrdersUnfulfillable(groupId);

      expect(orderGroupModel.findOneAndUpdate).not.toHaveBeenCalled(); // transition không được gọi
      expect(notificationsService.notify).not.toHaveBeenCalled();
    });

    it('nhóm đã PACKED -> KHÔNG hủy dù mọi đơn đều canceled (hàng đã đóng vật lý, cần luồng return thủ công)', async () => {
      const groupId = new Types.ObjectId().toString();
      orderGroupModel.findById.mockResolvedValue({
        _id: groupId,
        fulfillment_status: GroupFulfillmentStatus.PACKED,
        __v: 0,
      });

      await service.cancelIfAllOrdersUnfulfillable(groupId);

      expect(orderModel.countDocuments).not.toHaveBeenCalled(); // trả sớm, không cần đếm
      expect(notificationsService.notify).not.toHaveBeenCalled();
    });

    it('nhóm đang PICKING, KHÔNG còn đơn nào fulfill được -> tự động CANCELED + nhả giữ chỗ + notify 2 role', async () => {
      const groupId = new Types.ObjectId().toString();
      orderGroupModel.findById.mockResolvedValue({
        _id: groupId,
        fulfillment_status: GroupFulfillmentStatus.PICKING,
        __v: 3,
        assigned_staff_id: null,
      });
      orderModel.countDocuments.mockResolvedValue(0); // hết đơn fulfill được
      // transitionFulfillmentStatus() bên trong gọi findOrderGroupById() (findById
      // — dùng lại mockResolvedValue chung ở trên) rồi findOneAndUpdate.
      orderGroupModel.findOneAndUpdate.mockResolvedValue({
        _id: groupId,
        fulfillment_status: GroupFulfillmentStatus.CANCELED,
        __v: 4,
      });

      await service.cancelIfAllOrdersUnfulfillable(groupId);

      // Kế hoạch đóng gói đang hoạt động (chưa đóng) → superseded, nhả giữ chỗ thùng.
      expect(packingPlanModel.updateMany).toHaveBeenCalledWith(
        { order_group_id: expect.anything() as unknown, is_active: true, status: { $ne: 'packed' } },
        { $set: { is_active: false, status: 'superseded' } },
      );
      // Nhả giữ chỗ tồn kho K5 ngay khi tự hủy.
      expect(stockReservationService.releaseGroup).toHaveBeenCalledWith(groupId);
      // Store Owner + Admin (broadcast theo role) — 2 lời gọi notify tối thiểu.
      expect(
        notificationsService.notify.mock.calls.length,
      ).toBeGreaterThanOrEqual(2);
    });
  });

  describe('handleOrderBecameUnfulfillable() — 1 đơn hủy, nhóm còn đơn khác', () => {
    it('nhóm APPROVED_FOR_PACKING còn đơn fulfill được -> vô hiệu phương án, quay về PICKED, báo Packaging Staff + Admin', async () => {
      const groupId = new Types.ObjectId().toString();
      orderGroupModel.findById.mockResolvedValue({
        _id: groupId,
        fulfillment_status: GroupFulfillmentStatus.APPROVED_FOR_PACKING,
        __v: 5,
      });
      orderModel.countDocuments.mockResolvedValue(1); // còn 1 đơn fulfill được -> KHÔNG hủy cả nhóm
      orderGroupModel.findOneAndUpdate.mockResolvedValue({
        _id: groupId,
        fulfillment_status: GroupFulfillmentStatus.PICKED,
        __v: 6,
      });
      await service.handleOrderBecameUnfulfillable(groupId);

      expect(orderGroupModel.findOneAndUpdate).toHaveBeenCalledTimes(1);
      const [, update] = orderGroupModel.findOneAndUpdate.mock.calls[0] as [
        unknown,
        { $set: { fulfillment_status: string } },
      ];
      expect(update.$set.fulfillment_status).toBe(
        GroupFulfillmentStatus.PICKED,
      );
      expect(packingPlanModel.updateMany).toHaveBeenCalledTimes(1);
      expect(notificationsService.notify).toHaveBeenCalledTimes(2);
    });

    it('nhóm đang PICKING (chưa có phương án) còn đơn khác -> không làm gì', async () => {
      const groupId = new Types.ObjectId().toString();
      orderGroupModel.findById.mockResolvedValue({
        _id: groupId,
        fulfillment_status: GroupFulfillmentStatus.PICKING,
        __v: 1,
      });
      orderModel.countDocuments.mockResolvedValue(1);

      await service.handleOrderBecameUnfulfillable(groupId);

      expect(orderGroupModel.findOneAndUpdate).not.toHaveBeenCalled();
      expect(packingPlanModel.updateMany).not.toHaveBeenCalled();
      // Đang lấy hàng → đã đọc lượt quét để tính phần dư trả về kệ (chưa quét gì → không trả).
      expect(pickEventModel.find).toHaveBeenCalled();
    });
  });

  describe('isGroupOpenForNewOrders()', () => {
    it.each([
      [GroupFulfillmentStatus.AWAITING_PACKAGING, true],
      [GroupFulfillmentStatus.PICKING, true],
      [GroupFulfillmentStatus.PICKED, false],
      [GroupFulfillmentStatus.PENDING_APPROVAL, false],
      [GroupFulfillmentStatus.APPROVED_FOR_PACKING, false],
      [GroupFulfillmentStatus.PACKED, false],
    ])('trạng thái %s -> %s', async (status, expected) => {
      orderGroupModel.findById.mockReturnValue({
        select: jest.fn().mockReturnValue({
          lean: jest.fn().mockResolvedValue({ fulfillment_status: status }),
        }),
      });
      expect(await service.isGroupOpenForNewOrders('g')).toBe(expected);
    });
  });

  describe('findLinkedGroups()', () => {
    it('group.recipient_key = null -> trả mảng rỗng ngay, không query DB', async () => {
      const groupId = new Types.ObjectId().toString();
      orderGroupModel.findById.mockResolvedValue({
        _id: groupId,
        recipient_key: null,
      });

      const result = await regroupFor(service).findLinkedGroups(groupId);

      expect(result).toEqual([]);
      expect(orderGroupModel.find).not.toHaveBeenCalled();
    });

    it('group.recipient_key khác null -> query loại trừ chính nó + DELIVERED/RETURNED/CANCELED', async () => {
      const groupId = new Types.ObjectId().toString();
      const recipientKey = 'abc123';
      orderGroupModel.findById.mockResolvedValue({
        _id: groupId,
        recipient_key: recipientKey,
      });
      orderGroupModel.find.mockReturnValue({
        lean: jest.fn().mockResolvedValue([{ _id: 'other-group' }]),
      });

      const result = await regroupFor(service).findLinkedGroups(groupId);

      expect(orderGroupModel.find).toHaveBeenCalledWith(
        expect.objectContaining({
          recipient_key: recipientKey,
          fulfillment_status: {
            $nin: [
              GroupFulfillmentStatus.DELIVERED,
              GroupFulfillmentStatus.RETURNING,
              GroupFulfillmentStatus.RETURNED,
              GroupFulfillmentStatus.CANCELED,
            ],
          },
        }),
      );
      expect(result).toEqual([{ _id: 'other-group' }]);
    });
  });

  it('chuyển trạng thái trong transaction đọc và ghi nhóm bằng cùng session', async () => {
    const groupId = new Types.ObjectId().toString();
    const session = {} as never;
    orderGroupModel.findById.mockResolvedValue({ _id: groupId, fulfillment_status: GroupFulfillmentStatus.RETURNED, __v: 6 });
    orderGroupModel.findOneAndUpdate.mockResolvedValue({ _id: groupId, fulfillment_status: GroupFulfillmentStatus.DELIVERED, __v: 7 });
    await service.transitionFulfillmentStatus(groupId, GroupFulfillmentStatus.DELIVERED, 6, session);
    expect(orderGroupModel.findById).toHaveBeenCalledWith(groupId, null, { session });
    expect(orderGroupModel.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: groupId, __v: 6 },
      { $set: { fulfillment_status: GroupFulfillmentStatus.DELIVERED }, $inc: { __v: 1 } },
      { returnDocument: 'after', session },
    );
  });

  it('OrderStatus.CANCELED được coi là không còn fulfill được (sanity check dùng chung enum)', () => {
    expect(OrderStatus.CANCELED).toBe('canceled');
  });
  describe('handleOrderBecameUnfulfillable() — đơn hủy SAU khi đã bắt đầu đóng (05/10/2026)', () => {
    const keepOrder = new Types.ObjectId();
    const deadOrder = new Types.ObjectId();

    function sessionPlan(status: 'packing' | 'packed'): Record<string, unknown> {
      const parcel = (no: number, orderId: Types.ObjectId, st: string): Record<string, unknown> => ({
        parcel_no: no,
        order_id: orderId,
        status: st,
        box_consumed: st === 'sealed',
        unpack: null,
      });
      return {
        _id: new Types.ObjectId(),
        order_group_id: new Types.ObjectId(),
        version: 7,
        status,
        assigned_packer_id: null,
        orders: [
          { order_id: keepOrder, status: 'ok', cp_sat: 'done', explanation: [] },
          { order_id: deadOrder, status: 'ok', cp_sat: 'pending', explanation: [] },
        ],
        parcels: [parcel(1, keepOrder, 'sealed'), parcel(2, deadOrder, 'sealed'), parcel(3, deadOrder, 'pending')],
      };
    }

    function mockDeadOrders(): void {
      orderModel.find = jest.fn().mockReturnValue({
        select: () => ({ lean: () => Promise.resolve([{ _id: deadOrder }]) }),
      });
    }

    it('kế hoạch đang đóng, còn đơn khác → chỉ kiện của đơn hủy thành "phải tháo", KHÔNG thay kế hoạch, nhóm giữ nguyên', async () => {
      const groupId = new Types.ObjectId().toString();
      packingPlanModel.findOne.mockReturnValue({ lean: jest.fn().mockResolvedValue(sessionPlan('packing')) });
      mockDeadOrders();
      orderGroupModel.findById.mockResolvedValue({
        _id: groupId,
        fulfillment_status: GroupFulfillmentStatus.APPROVED_FOR_PACKING,
        __v: 5,
      });
      orderModel.countDocuments.mockResolvedValue(1);

      await service.handleOrderBecameUnfulfillable(groupId);

      const [filter, update] = packingPlanModel.updateOne.mock.calls[0] as [
        { version: number },
        { $set: { parcels: { parcel_no: number; status: string }[]; orders: { status: string; cp_sat: string }[] } },
      ];
      expect(filter.version).toBe(7);
      expect(update.$set.parcels.map((p) => p.status)).toEqual(['sealed', 'to_unpack', 'to_unpack']);
      expect(update.$set.orders.map((o) => o.status)).toEqual(['ok', 'canceled']);
      expect(update.$set.orders[1]?.cp_sat).toBe('skipped');
      expect(orderGroupModel.findOneAndUpdate).not.toHaveBeenCalled(); // không quay về picked
      expect(packingPlanModel.updateMany).not.toHaveBeenCalled(); // không thay kế hoạch
      expect(notificationsService.notify).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'unpack_required' }),
      );
    });

    it('hàng đã rời kho (đang giao, đã giao, hãng làm mất) → không bắt kho tháo kiện, không đổi nhóm', async () => {
      orderGroupModel.exists.mockResolvedValue({ _id: 'g' });
      await service.handleOrderBecameUnfulfillable(new Types.ObjectId().toString());
      const [filter] = orderGroupModel.exists.mock.calls[0] as [{ $or: Record<string, unknown>[] }];
      expect(filter.$or).toEqual([{ fulfillment_status: { $in: ['shipped', 'delivered', 'returning', 'returned'] } }, { lost_in_transit: true }]);
      expect(packingPlanModel.updateOne).not.toHaveBeenCalled();
      expect(orderGroupModel.findOneAndUpdate).not.toHaveBeenCalled();
    });

    it('nhóm đã packed và mọi đơn đều hủy → nhóm CANCELED, giữ kế hoạch để tháo kiện', async () => {
      const groupId = new Types.ObjectId().toString();
      packingPlanModel.findOne.mockReturnValue({ lean: jest.fn().mockResolvedValue(sessionPlan('packed')) });
      mockDeadOrders();
      orderGroupModel.findById.mockResolvedValue({
        _id: groupId,
        fulfillment_status: GroupFulfillmentStatus.PACKED,
        __v: 9,
      });
      orderModel.countDocuments.mockResolvedValue(0);
      orderGroupModel.findOneAndUpdate.mockResolvedValue({
        _id: groupId,
        fulfillment_status: GroupFulfillmentStatus.CANCELED,
        __v: 10,
      });

      await service.handleOrderBecameUnfulfillable(groupId);

      const [, update] = orderGroupModel.findOneAndUpdate.mock.calls[0] as [
        unknown,
        { $set: { fulfillment_status: string } },
      ];
      expect(update.$set.fulfillment_status).toBe(GroupFulfillmentStatus.CANCELED);
      expect(packingPlanModel.updateMany).not.toHaveBeenCalled();
    });
  });
});
