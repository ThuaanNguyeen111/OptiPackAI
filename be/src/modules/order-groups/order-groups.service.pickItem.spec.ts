import { Types } from 'mongoose';
import { OrderGroupsService } from './order-groups.service';
import { ORD_GROUP_ERROR_CODES } from './order-groups.errors';
import { GroupFulfillmentStatus } from './enums/group-fulfillment-status.enum';
import { OrderGroupPickingService } from './order-group-picking.service';
import { HttpStatus } from '@nestjs/common';
import { AppException } from '../../common/exceptions/app-exception';

/** query giả cho findOne.sort.select.session.lean.exec (chọn dòng tồn để trừ). */
function binTarget(value: { _id: Types.ObjectId; quantity_on_hand: number } | null): Record<string, unknown> {
  const q: Record<string, unknown> = {};
  for (const k of ['sort', 'select', 'session', 'lean']) q[k] = () => q;
  q.exec = () => Promise.resolve(value);
  return q;
}

/** Lấy hàng đã dời sang OrderGroupPickingService; dựng nó từ đúng các mock của core. */
/* eslint-disable @typescript-eslint/dot-notation -- đọc field private của core (TS chỉ cho qua ngoặc vuông) */
function pickingFor(core: OrderGroupsService): OrderGroupPickingService {
  const picking = new OrderGroupPickingService(
    core['orderGroupModel'],
    core['orderModel'],
    core['skuBinAssignmentModel'],
    core['pickEventModel'],
    core['userModel'],
    core['notificationsService'],
    core['connection'],
    core['inventoryMovementModel'],
    core['mappingModel'],
    core['stockReservationService'],
    core,
    undefined,
    core['statusOutboxModel'],
    core['activityLogModel'],
  );
  // Sổ lô của core (nếu spec có bật) dùng chung cho picking.
  return Object.assign(picking, { lots: core['lots'] });
}
/* eslint-enable @typescript-eslint/dot-notation */


//!=============================================
// pickItem/confirmPicked/decidePartial — luồng lấy hàng.
// - validate SKU thuộc group TRƯỚC khi trừ tồn (quét nhầm mã không được chạm tồn kho).
// - chỉ quét khi group đang picking; không quét vượt
//   số đặt trong lượt hiện tại; trừ tồn + ghi event cùng transaction;
//   "đã lấy xong" phải đối soát đủ; hủy lượt mở lượt mới (pick_round+1).
//   Lấy hàng KHÔNG còn phụ thuộc hồ sơ đóng gói (Product Master).
//!=============================================
describe('OrderGroupsService — luồng lấy hàng', () => {
  let service: OrderGroupsService;

  const groupId = new Types.ObjectId().toString();
  const warehouseId = new Types.ObjectId().toString();

  let orderGroupModel: {
    findById: jest.Mock;
    updateOne: jest.Mock;
    findOneAndUpdate: jest.Mock;
  };
  let orderModel: { find: jest.Mock };
  let productMasterModel: { find: jest.Mock };
  let skuBinAssignmentModel: {
    findOne: jest.Mock;
    findOneAndUpdate: jest.Mock;
    updateOne: jest.Mock;
  };
  let pickEventModel: {
    findOne: jest.Mock;
    find: jest.Mock;
    create: jest.Mock;
    updateMany: jest.Mock;
  };
  let connection: { startSession: jest.Mock };
  let inventoryMovementModel: { create: jest.Mock };
  let stockReservation: Record<'reconcile' | 'consume' | 'unconsume' | 'assertNotReservedByOthers' | 'releaseGroup', jest.Mock>;

  function mockGroup(overrides: Record<string, unknown> = {}): void {
    orderGroupModel.findById.mockResolvedValue({
      _id: new Types.ObjectId(groupId),
      platform: 'lazada',
      shop_id: 'shop-1',
      fulfillment_status: GroupFulfillmentStatus.PICKING,
      pick_round: 0,
      __v: 3,
      ...overrides,
    });
  }

  function mockOrderedItems(items: { sku: string; quantity: number; variation?: string }[]): void {
    orderModel.find.mockReturnValue({
      select: jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue([
          {
            // picking list có thêm "chia theo đơn" → cần _id/mã đơn/người nhận.
            _id: new Types.ObjectId(),
            platform_order_id: 'LZ-1',
            recipient: { full_name: 'Nguyễn Văn A' },
            items: items.map((i) => ({
              ...i,
              name: 'SP',
              unit_price: 1,
              status: 'pending',
            })),
            platform: 'lazada',
            shop_id: 'shop-1',
          },
        ]),
      }),
    });
  }

  function mockPickedEvents(
    events: { seller_sku: string; scanned_quantity: number; [key: string]: unknown }[],
  ): void {
    const lean = jest.fn().mockResolvedValue(events);
    pickEventModel.find.mockReturnValue({
      select: jest.fn().mockReturnValue({
        lean,
        session: jest.fn().mockReturnValue({ lean }),
      }),
    });
  }

  beforeEach(() => {
    orderGroupModel = {
      findById: jest.fn(),
      updateOne: jest.fn().mockResolvedValue({ matchedCount: 1 }),
      findOneAndUpdate: jest.fn(),
    };
    orderModel = { find: jest.fn() };
    productMasterModel = { find: jest.fn() };
    skuBinAssignmentModel = {
      // Mặc định: dòng tồn đủ hàng (giữ _id nếu lọc theo _id — luồng FIFO).
      findOne: jest.fn((filter: { _id?: Types.ObjectId }) =>
        binTarget({ _id: filter._id ?? new Types.ObjectId(), quantity_on_hand: 999 }),
      ),
      findOneAndUpdate: jest.fn(),
      updateOne: jest.fn().mockResolvedValue({ matchedCount: 1 }),
    };
    pickEventModel = {
      findOne: jest.fn(),
      find: jest.fn(),
      create: jest.fn(),
      updateMany: jest.fn().mockResolvedValue({}),
    };
    const session = {
      withTransaction: jest.fn(async (fn: () => Promise<unknown>) => fn()),
      endSession: jest.fn(),
    };
    connection = { startSession: jest.fn().mockResolvedValue(session) };
    inventoryMovementModel = { create: jest.fn().mockResolvedValue([{}]) };
    stockReservation = {
      reconcile: jest.fn().mockResolvedValue([]),
      consume: jest.fn().mockResolvedValue(undefined),
      unconsume: jest.fn().mockResolvedValue(undefined),
      assertNotReservedByOthers: jest.fn().mockResolvedValue(undefined),
      releaseGroup: jest.fn().mockResolvedValue(0),
    };

    service = new OrderGroupsService(
      orderGroupModel as never,
      orderModel as never,
      productMasterModel as never,
      skuBinAssignmentModel as never,
      pickEventModel as never,
      {} as never, // userModel — không dùng trong đường code này
      {} as never, // packagingRecommendationModel — không dùng trong đường code này
      {} as never, // notificationsService
      {} as never, // staffAssignmentService — không dùng trong đường code này
      connection as never,
      inventoryMovementModel as never, // K3
      { find: jest.fn().mockReturnValue({ select: jest.fn().mockReturnValue({ lean: jest.fn().mockResolvedValue([]) }) }) } as never, // K4b mappingModel (chưa nối gì -> đường lùi)
      stockReservation as never, // K5 (+ gắn kho cho nhóm đơn)
      {} as never, // binLocationModel
    );
  });

  it('quét SKU KHÔNG thuộc group -> ORD_GROUP_ITEM_NOT_IN_GROUP, KHÔNG chạm tồn kho', async () => {
    mockGroup();
    mockOrderedItems([{ sku: 'SKU-THAT-CUA-DON', quantity: 1 }]);

    await expect(
      pickingFor(service).pickItem(groupId, warehouseId, 'SKU-QUET-NHAM', 1, 'barcode'),
    ).rejects.toMatchObject({
      errorCode: ORD_GROUP_ERROR_CODES.ITEM_NOT_IN_GROUP,
    });
    expect(skuBinAssignmentModel.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('AOFP-327 AC4 — hàng đang giữ cho nhóm khác → 409, KHÔNG trừ tồn, không ghi event', async () => {
    mockGroup();
    mockOrderedItems([{ sku: 'SKU-DUNG', quantity: 2 }]);
    mockPickedEvents([]);
    stockReservation.assertNotReservedByOthers.mockRejectedValue(
      new AppException('ORD_GROUP_STOCK_RESERVED_BY_OTHER', 'Hàng này đang giữ cho nhóm khác', HttpStatus.CONFLICT),
    );

    await expect(pickingFor(service).pickItem(groupId, warehouseId, 'SKU-DUNG', 1, 'barcode')).rejects.toMatchObject({
      errorCode: 'ORD_GROUP_STOCK_RESERVED_BY_OTHER',
    });
    const [gid, item, wh, qty] = stockReservation.assertNotReservedByOthers.mock.calls[0] as [Types.ObjectId, { sku: string }, Types.ObjectId, number];
    expect(gid).toBeInstanceOf(Types.ObjectId);
    expect(item.sku).toBe('SKU-DUNG');
    expect(wh).toBeInstanceOf(Types.ObjectId);
    expect(qty).toBe(1);
    expect(skuBinAssignmentModel.findOneAndUpdate).not.toHaveBeenCalled();
    expect(pickEventModel.create).not.toHaveBeenCalled();
  });

  it('quét ĐÚNG SKU -> trừ tồn + ghi event cùng transaction, gắn pick_round; KHÔNG cần hồ sơ đóng gói', async () => {
    mockGroup();
    mockOrderedItems([{ sku: 'SKU-DUNG', quantity: 2 }]);
    mockPickedEvents([]);
    skuBinAssignmentModel.findOneAndUpdate.mockResolvedValue({
      quantity_on_hand: 9,
    });
    pickEventModel.create.mockResolvedValue([{}]);

    const result = await pickingFor(service).pickItem(
      groupId,
      warehouseId,
      'SKU-DUNG',
      1,
      'barcode',
    );

    expect(result).toEqual({
      sku: 'SKU-DUNG',
      decrementedBy: 1,
      remainingStock: 9,
      requestedQuantity: 1,
      shortBy: 0,
    });
    const [docs, options] = pickEventModel.create.mock.calls[0] as [
      { pick_round: number }[],
      { session: unknown },
    ];
    expect(docs[0]?.pick_round).toBe(0);
    expect(options.session).toBeDefined();
    expect(productMasterModel.find).not.toHaveBeenCalled();
  });

  it('23/10/2026 — lần quét ĐẦU TIÊN của nhóm báo website "đang chuẩn bị hàng" (1 lần, cùng transaction)', async () => {
    const outbox = { updateOne: jest.fn().mockResolvedValue({}) };
    Object.assign(service, { statusOutboxModel: outbox });
    mockOrderedItems([{ sku: 'SKU-DUNG', quantity: 2 }]);
    mockPickedEvents([]);
    skuBinAssignmentModel.findOneAndUpdate.mockResolvedValue({ quantity_on_hand: 9 });
    pickEventModel.create.mockResolvedValue([{}]);

    mockGroup({ last_picked_at: null });
    await pickingFor(service).pickItem(groupId, warehouseId, 'SKU-DUNG', 1, 'barcode');
    expect(outbox.updateOne).toHaveBeenCalledTimes(1);
    const [filter, , options] = outbox.updateOne.mock.calls[0] as [{ idempotency_key: string }, unknown, { session: unknown }];
    expect(filter.idempotency_key).toBe(`grp:${groupId}:processing:first_pick`);
    expect(options.session).toBeDefined();

    mockGroup({ last_picked_at: new Date() });
    await pickingFor(service).pickItem(groupId, warehouseId, 'SKU-DUNG', 1, 'barcode');
    expect(outbox.updateOne).toHaveBeenCalledTimes(1); // đã quét trước đó → không báo lại
  });

  it('trừ tồn CHỈ trong đúng phạm vi platform + shop của group (2 shop trùng SKU không trừ nhầm nhau)', async () => {
    mockGroup();
    mockOrderedItems([{ sku: 'SKU-TRUNG', quantity: 1 }]);
    mockPickedEvents([]);
    skuBinAssignmentModel.findOneAndUpdate.mockResolvedValue({
      quantity_on_hand: 4,
    });
    pickEventModel.create.mockResolvedValue([{}]);

    await pickingFor(service).pickItem(groupId, warehouseId, 'SKU-TRUNG', 1, 'barcode');

    const [filter] = skuBinAssignmentModel.findOne.mock.calls[0] as [
      Record<string, unknown>,
    ];
    expect(filter).toMatchObject({
      warehouse_id: new Types.ObjectId(warehouseId),
      platform: 'lazada',
      shop_id: 'shop-1',
      seller_sku_normalized: 'SKU-TRUNG', // so mã chuẩn hoá có index
    });
  });

  it('15/10/2026 — không chỉ định ô: lấy ở ô có LÔ CŨ NHẤT, trừ lô theo FIFO, lưu lô vào pick_event', async () => {
    mockGroup();
    mockOrderedItems([{ sku: 'SKU-LO', quantity: 3 }]);
    mockPickedEvents([]);
    const binNew = { _id: new Types.ObjectId(), created_at: new Date('2026-10-01') };
    const binOld = { _id: new Types.ObjectId(), created_at: new Date('2026-10-01') };
    const lean = jest.fn().mockResolvedValue([binNew, binOld]);
    (skuBinAssignmentModel as unknown as { find: jest.Mock }).find = jest.fn().mockReturnValue({
      select: () => ({ session: () => ({ lean }) }),
    });
    const lot = { _id: new Types.ObjectId(), lot_code: 'LO-CU', received_at: new Date('2026-09-01'), quantity_remaining: 5 };
    const lotModel = {
      // oldestLots: ô binOld có lô ngày 01/09, ô binNew có lô 10/10.
      aggregate: jest.fn((pipeline: { $match: Record<string, unknown> }[]) => {
        const isSum = JSON.stringify(pipeline).includes('"total"');
        const rowsOut = isSum
          ? [{ total: 5 }]
          : [
              { _id: binNew._id, lot_code: 'LO-MOI', received_at: new Date('2026-10-10'), quantity_remaining: 5 },
              { _id: binOld._id, lot_code: 'LO-CU', received_at: new Date('2026-09-01'), quantity_remaining: 5 },
            ];
        return Object.assign(Promise.resolve(rowsOut), { session: () => Promise.resolve(rowsOut) });
      }),
      find: jest.fn().mockReturnValue({ sort: () => ({ session: () => ({ lean: () => Promise.resolve([lot]) }) }) }),
      updateOne: jest.fn().mockResolvedValue({ matchedCount: 1, modifiedCount: 1 }),
    };
    const fifoService = new OrderGroupsService(
      orderGroupModel as never,
      orderModel as never,
      productMasterModel as never,
      skuBinAssignmentModel as never,
      pickEventModel as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      connection as never,
      inventoryMovementModel as never,
      { find: jest.fn().mockReturnValue({ select: jest.fn().mockReturnValue({ lean: jest.fn().mockResolvedValue([]) }) }) } as never,
      { reconcile: jest.fn().mockResolvedValue([]), consume: jest.fn().mockResolvedValue(undefined), assertNotReservedByOthers: jest.fn().mockResolvedValue(undefined), releaseGroup: jest.fn().mockResolvedValue(0) } as never,
      {} as never,
      lotModel as never,
    );
    skuBinAssignmentModel.findOneAndUpdate.mockResolvedValue({ _id: binOld._id, quantity_on_hand: 3 });
    pickEventModel.create.mockResolvedValue([{}]);

    await pickingFor(fifoService).pickItem(groupId, warehouseId, 'SKU-LO', 2, 'barcode');

    const [filter] = skuBinAssignmentModel.findOne.mock.calls[0] as [Record<string, unknown>];
    expect(String(filter._id)).toBe(binOld._id.toString());
    expect(lotModel.updateOne).toHaveBeenCalledWith(
      { _id: lot._id, quantity_remaining: { $gte: 2 } },
      { $inc: { quantity_remaining: -2 } },
      expect.anything(),
    );
    const [events] = pickEventModel.create.mock.calls[0] as [{ lot_allocations: { lot_code: string; quantity: number }[] }[]];
    expect(events[0]?.lot_allocations).toEqual([expect.objectContaining({ lot_code: 'LO-CU', quantity: 2 })]);
  });

  it('confirmPicked khi group đang partial_needs_review -> bị chặn, KHÔNG được bỏ qua bước duyệt partial', async () => {
    mockGroup({
      fulfillment_status: GroupFulfillmentStatus.PARTIAL_NEEDS_REVIEW,
    });

    await expect(pickingFor(service).confirmPicked(groupId, 3)).rejects.toMatchObject({
      errorCode: ORD_GROUP_ERROR_CODES.INVALID_TRANSITION,
    });
    expect(orderGroupModel.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('quét vượt số đặt trong lượt -> ORD_GROUP_PICK_EXCEEDS_ORDERED, không trừ tồn', async () => {
    mockGroup();
    mockOrderedItems([{ sku: 'AO', quantity: 2 }]);
    mockPickedEvents([{ seller_sku: 'AO', scanned_quantity: 2 }]);

    await expect(
      pickingFor(service).pickItem(groupId, warehouseId, 'AO', 1, 'manual'),
    ).rejects.toMatchObject({
      errorCode: ORD_GROUP_ERROR_CODES.PICK_EXCEEDS_ORDERED,
    });
    expect(skuBinAssignmentModel.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('group không ở picking -> ORD_GROUP_PICK_NOT_ALLOWED', async () => {
    mockGroup({ fulfillment_status: GroupFulfillmentStatus.PICKED });

    await expect(
      pickingFor(service).pickItem(groupId, warehouseId, 'AO', 1, 'barcode'),
    ).rejects.toMatchObject({
      errorCode: ORD_GROUP_ERROR_CODES.PICK_NOT_ALLOWED,
    });
  });

  it('client_event_id đã xử lý -> trả kết quả cũ, không kiểm tra/trừ lại', async () => {
    pickEventModel.findOne.mockResolvedValue({
      seller_sku: 'AO',
      scanned_quantity: 1,
      remaining_stock_after: 5,
    });

    const result = await pickingFor(service).pickItem(
      groupId,
      warehouseId,
      'AO',
      1,
      'barcode',
      'evt-1',
      undefined,
      'system',
      0,
    );

    expect(result).toEqual({ sku: 'AO', decrementedBy: 1, remainingStock: 5 });
    expect(orderGroupModel.findById).not.toHaveBeenCalled();
    expect(skuBinAssignmentModel.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('quét gửi lại từ lượt cũ không ghi vào lượt mới', async () => {
    mockGroup({ pick_round: 1 });

    await expect(
      pickingFor(service).pickItem(groupId, warehouseId, 'AO', 1, 'barcode', 'evt-2', undefined, 'system', 0),
    ).rejects.toMatchObject({ errorCode: ORD_GROUP_ERROR_CODES.STATE_CONFLICT });
    expect(connection.startSession).not.toHaveBeenCalled();
    expect(pickEventModel.create).not.toHaveBeenCalled();
  });

  it('lượt lấy đổi trong lúc chọn kho thì không gán kho hoặc giữ chỗ cho lượt mới', async () => {
    mockGroup({ pick_round: 1 });
    mockOrderedItems([{ sku: 'AO', quantity: 1 }]);
    orderGroupModel.updateOne.mockResolvedValueOnce({ matchedCount: 0 });

    await expect(
      pickingFor(service).pickItem(groupId, warehouseId, 'AO', 1, 'barcode', 'evt-3', undefined, 'system', 1),
    ).rejects.toMatchObject({ errorCode: ORD_GROUP_ERROR_CODES.STATE_CONFLICT });
    expect(orderGroupModel.updateOne).toHaveBeenCalledWith(
      expect.objectContaining({ pick_round: 1, warehouse_id: null }),
      { $set: { warehouse_id: new Types.ObjectId(warehouseId) } },
    );
    expect(stockReservation.reconcile).not.toHaveBeenCalled();
    expect(connection.startSession).not.toHaveBeenCalled();
  });

  it('confirmPicked khi còn thiếu -> ORD_GROUP_PICK_INCOMPLETE kèm danh sách thiếu', async () => {
    mockGroup();
    mockOrderedItems([
      { sku: 'AO', quantity: 2 },
      { sku: 'QUAN', quantity: 1 },
    ]);
    mockPickedEvents([{ seller_sku: 'AO', scanned_quantity: 2 }]);

    await expect(pickingFor(service).confirmPicked(groupId, 3)).rejects.toMatchObject({
      errorCode: ORD_GROUP_ERROR_CODES.PICK_INCOMPLETE,
      details: {
        missing: [{ sku: 'QUAN', orderedQuantity: 1, pickedQuantity: 0 }],
      },
    });
  });

  it('confirmPicked truyền người bấm "lấy xong" vào lần đổi trạng thái (sổ hoạt động không còn "Hệ thống")', async () => {
    mockGroup();
    mockOrderedItems([{ sku: 'AO', quantity: 2 }]);
    mockPickedEvents([{ seller_sku: 'AO', scanned_quantity: 2 }]);
    const transition = jest.spyOn(service, 'transitionFulfillmentStatus').mockResolvedValue({} as never);

    await pickingFor(service).confirmPicked(groupId, 3, 'user-1');

    expect(transition).toHaveBeenCalledWith(groupId, GroupFulfillmentStatus.PICKED, 3, undefined, 'user-1');
  });

  it('23/12/2026 — picking-list trả tồn ô trước / sau khi lấy: gộp nhiều lượt quét cùng ô, bỏ lượt đã trả hàng', async () => {
    const binA = '6700000000000000000000a1';
    const binB = '6700000000000000000000b2';
    mockGroup();
    mockOrderedItems([{ sku: 'AO', quantity: 25 }]);
    mockPickedEvents([
      { seller_sku: 'AO', scanned_quantity: 5, remaining_stock_after: 195, bin_location_id: binB, kind: 'scan', created_at: new Date('2026-12-23T09:03:00Z') },
      { seller_sku: 'AO', scanned_quantity: 12, remaining_stock_after: 0, bin_location_id: binA, kind: 'scan', created_at: new Date('2026-12-23T09:02:00Z') },
      { seller_sku: 'AO', scanned_quantity: 8, remaining_stock_after: 12, bin_location_id: binA, created_at: new Date('2026-12-23T09:01:00Z') },
      { seller_sku: 'AO', scanned_quantity: 3, remaining_stock_after: 7, bin_location_id: binB, kind: 'scan', restocked_at: new Date(), created_at: new Date('2026-12-23T09:00:00Z') },
    ]);
    productMasterModel.find.mockReturnValue({ lean: jest.fn().mockResolvedValue([]) });

    const { items } = await service.getPickableItemsForGroup(groupId);

    expect(items[0]?.picked_bins).toEqual([
      { bin_location_id: binA, quantity: 20, stock_before: 20, stock_after: 0 },
      { bin_location_id: binB, quantity: 5, stock_before: 200, stock_after: 195 },
    ]);
  });

  it('picking-list KHÔNG chặn SKU chưa đo: trả số đặt + đã quét, số đo null, ready=false', async () => {
    mockGroup();
    mockOrderedItems([
      { sku: 'AO', quantity: 2, variation: 'Đen, M' },
      { sku: 'GIAY', quantity: 1 },
    ]);
    mockPickedEvents([{ seller_sku: 'AO', scanned_quantity: 1 }]);
    productMasterModel.find.mockReturnValue({
      lean: jest.fn().mockResolvedValue([
        {
          seller_sku: 'AO',
          packaging_profile_status: 'ready',
          is_fragile: false,
          dimension: {
            package_length_cm: 28,
            package_width_cm: 20,
            package_height_cm: 4,
            package_weight_kg: 0.25,
          },
        },
        { seller_sku: 'GIAY', packaging_profile_status: 'needs_measurement' },
      ]),
    });

    const { items } = await service.getPickableItemsForGroup(groupId);

    expect(items[0]?.order_allocations).toEqual([
      expect.objectContaining({ platform_order_id: 'LZ-1', recipient_name: 'Nguyễn Văn A', quantity: 2 }),
    ]);
    expect(items).toEqual([
      expect.objectContaining({
        sku: 'AO',
        name: 'SP',
        variation: 'Đen, M',
        quantity: 2,
        picked_quantity: 1,
        packaging_profile_ready: true,
        length_cm: 28,
      }),
      expect.objectContaining({
        sku: 'GIAY',
        name: 'SP',
        variation: null,
        quantity: 1,
        picked_quantity: 0,
        packaging_profile_ready: false,
        length_cm: null,
      }),
    ]);
  });

  function mockOldRoundEvents(events: Record<string, unknown>[]): void {
    pickEventModel.find.mockReturnValue({
      session: jest
        .fn()
        .mockReturnValue({ lean: jest.fn().mockResolvedValue(events) }),
    });
  }

  it('decidePartial(false) -> vào lại picking VÀ mở lượt mới (pick_round + 1)', async () => {
    mockGroup({
      fulfillment_status: GroupFulfillmentStatus.PARTIAL_NEEDS_REVIEW,
    });
    orderGroupModel.findOneAndUpdate.mockResolvedValue({ pick_round: 1 });
    mockOldRoundEvents([]);

    await pickingFor(service).decidePartial(groupId, false, 3);

    const [filter, update] = orderGroupModel.findOneAndUpdate.mock.calls[0] as [
      { __v: number },
      { $set: { fulfillment_status: string }; $inc: Record<string, number> },
    ];
    expect(filter.__v).toBe(3);
    expect(update.$set.fulfillment_status).toBe(GroupFulfillmentStatus.PICKING);
    expect(update.$inc).toEqual({ __v: 1, pick_round: 1 });
  });

  it('decidePartial(false) -> nhập lại tồn của lượt bị hủy, đúng kho + sàn + shop + SKU, đánh dấu đã nhập', async () => {
    mockGroup({
      fulfillment_status: GroupFulfillmentStatus.PARTIAL_NEEDS_REVIEW,
    });
    orderGroupModel.findOneAndUpdate.mockResolvedValue({ pick_round: 1 });
    const wh = new Types.ObjectId();
    const idA = new Types.ObjectId();
    const idB = new Types.ObjectId();
    skuBinAssignmentModel.findOneAndUpdate.mockResolvedValue({
      _id: new Types.ObjectId(),
      warehouse_id: wh,
      bin_location_id: new Types.ObjectId(),
      platform: 'lazada',
      shop_id: 'shop-1',
      seller_sku: 'AO',
      quantity_on_hand: 10,
    });
    mockOldRoundEvents([
      { _id: idA, seller_sku: 'AO', scanned_quantity: 2, warehouse_id: wh },
      { _id: idB, seller_sku: 'AO', scanned_quantity: 1, warehouse_id: wh },
    ]);

    await pickingFor(service).decidePartial(groupId, false, 3);

    expect(skuBinAssignmentModel.findOneAndUpdate).toHaveBeenCalledTimes(1);
    const [filter, update] = skuBinAssignmentModel.findOneAndUpdate.mock.calls[0] as [
      Record<string, unknown>,
      { $inc: { quantity_on_hand: number } },
    ];
    expect(filter).toMatchObject({
      warehouse_id: wh,
      platform: 'lazada',
      shop_id: 'shop-1',
      seller_sku_normalized: 'AO',
    });
    expect(update.$inc.quantity_on_hand).toBe(3); // 2 + 1 gộp theo SKU
    // Gộp main (K3): ghi sổ tồn loại pick_cancel cho phần trả về kệ.
    const [movements] = inventoryMovementModel.create.mock.calls[0] as [{ type: string; delta: number }[]];
    expect(movements[0]).toMatchObject({ type: 'pick_cancel', delta: 3 });
    const [markFilter] = pickEventModel.updateMany.mock.calls[0] as [
      { _id: { $in: Types.ObjectId[] } },
    ];
    expect(markFilter._id.$in).toEqual([idA, idB]);
    // Chỉ lấy event CHƯA nhập lại (idempotent) của đúng lượt cũ.
    const [findFilter] = pickEventModel.find.mock.calls[0] as [
      Record<string, unknown>,
    ];
    expect(findFilter.restocked_at).toBeNull();
  });

  // Lượt bị hủy phải trả bộ đếm "đã lấy" của giữ chỗ, không thì lượt mới giữ thiếu (bán lố).
  it('decidePartial(false) -> trả bộ đếm đã lấy của giữ chỗ theo SKU (ròng), cùng transaction', async () => {
    mockGroup({ fulfillment_status: GroupFulfillmentStatus.PARTIAL_NEEDS_REVIEW });
    orderGroupModel.findOneAndUpdate.mockResolvedValue({ pick_round: 1 });
    const wh = new Types.ObjectId();
    skuBinAssignmentModel.findOneAndUpdate.mockResolvedValue({
      _id: new Types.ObjectId(), warehouse_id: wh, bin_location_id: new Types.ObjectId(),
      platform: 'lazada', shop_id: 'shop-1', seller_sku: 'AO', quantity_on_hand: 10,
    });
    mockOldRoundEvents([
      { _id: new Types.ObjectId(), seller_sku: 'AO', scanned_quantity: 2, warehouse_id: wh },
      { _id: new Types.ObjectId(), seller_sku: 'AO', scanned_quantity: 1, warehouse_id: wh },
      // Event cũ không lưu kho: không nhập lại tồn được, nhưng lượt vẫn bị hủy → vẫn trả bộ đếm.
      { _id: new Types.ObjectId(), seller_sku: 'QUAN', scanned_quantity: 2, warehouse_id: null },
    ]);

    await pickingFor(service).decidePartial(groupId, false, 3);

    expect(stockReservation.unconsume).toHaveBeenCalledTimes(2);
    expect(stockReservation.unconsume).toHaveBeenCalledWith(groupId, 'S:lazada|shop-1|AO', 3, expect.anything());
    expect(stockReservation.unconsume).toHaveBeenCalledWith(groupId, 'S:lazada|shop-1|QUAN', 2, expect.anything());
    // Trả bộ đếm TRƯỚC khi tính lại giữ chỗ cho lượt mới.
    expect(stockReservation.unconsume.mock.invocationCallOrder[0]).toBeLessThan(stockReservation.reconcile.mock.invocationCallOrder[0] ?? Infinity);
  });

  it('decidePartial(false) -> lượt chỉ có event điều chỉnh làm ròng về 0 → không trả bộ đếm', async () => {
    mockGroup({ fulfillment_status: GroupFulfillmentStatus.PARTIAL_NEEDS_REVIEW });
    orderGroupModel.findOneAndUpdate.mockResolvedValue({ pick_round: 1 });
    const wh = new Types.ObjectId();
    mockOldRoundEvents([
      { _id: new Types.ObjectId(), seller_sku: 'AO', scanned_quantity: 1, warehouse_id: wh },
      { _id: new Types.ObjectId(), seller_sku: 'AO', scanned_quantity: -1, warehouse_id: wh },
    ]);
    await pickingFor(service).decidePartial(groupId, false, 3);
    expect(stockReservation.unconsume).not.toHaveBeenCalled();
  });

  it('decidePartial(false) -> event cũ chưa lưu kho KHÔNG nhập lại được (bỏ qua, không lỗi)', async () => {
    mockGroup({
      fulfillment_status: GroupFulfillmentStatus.PARTIAL_NEEDS_REVIEW,
    });
    orderGroupModel.findOneAndUpdate.mockResolvedValue({ pick_round: 1 });
    mockOldRoundEvents([
      {
        _id: new Types.ObjectId(),
        seller_sku: 'AO',
        scanned_quantity: 2,
        warehouse_id: null,
      },
    ]);

    await pickingFor(service).decidePartial(groupId, false, 3);

    expect(skuBinAssignmentModel.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('pickItem ghi kho đã trừ tồn vào event (để restock đúng kho về sau)', async () => {
    mockGroup();
    mockOrderedItems([{ sku: 'AO', quantity: 2 }]);
    mockPickedEvents([]);
    skuBinAssignmentModel.findOneAndUpdate.mockResolvedValue({
      quantity_on_hand: 5,
    });
    pickEventModel.create.mockResolvedValue([{}]);

    await pickingFor(service).pickItem(groupId, warehouseId, 'AO', 1, 'barcode');

    const [docs] = pickEventModel.create.mock.calls[0] as [
      { warehouse_id: Types.ObjectId }[],
    ];
    expect(docs[0]?.warehouse_id.toString()).toBe(warehouseId);
  });

  it('K4a — trừ tồn LỌC ĐÚNG sàn + shop của nhóm đơn (không trừ nhầm SKU trùng chuỗi của sàn/shop khác)', async () => {
    mockGroup();
    mockOrderedItems([{ sku: 'ABC-123', quantity: 5 }]);
    mockPickedEvents([]);
    skuBinAssignmentModel.findOneAndUpdate.mockResolvedValue({ _id: new Types.ObjectId(), quantity_on_hand: 4, warehouse_id: new Types.ObjectId(), bin_location_id: new Types.ObjectId(), platform: 'lazada', shop_id: 'shop-1', seller_sku: 'ABC-123' });
    pickEventModel.create.mockResolvedValue([{}]);

    await pickingFor(service).pickItem(groupId, new Types.ObjectId().toString(), 'ABC-123', 1, 'barcode');

    expect((skuBinAssignmentModel.findOne.mock.calls[0] as [Record<string, unknown>])[0]).toMatchObject({ platform: 'lazada', shop_id: 'shop-1' });
  });

  it('K4b — SKU đã nối: trừ vào tồn CHUNG theo SKU nội bộ (không lọc theo sàn/shop nữa)', async () => {
    mockGroup();
    mockOrderedItems([{ sku: 'ABC-123', quantity: 5 }]);
    mockPickedEvents([]);
    (service as unknown as { mappingModel: unknown }).mappingModel = {
      find: jest.fn().mockReturnValue({ select: jest.fn().mockReturnValue({ lean: jest.fn().mockResolvedValue([{ seller_sku_normalized: 'ABC-123', master_sku: 'ATHUN-005-DEN-M' }]) }) }),
    };
    skuBinAssignmentModel.findOneAndUpdate.mockResolvedValue({ _id: new Types.ObjectId(), quantity_on_hand: 9, warehouse_id: new Types.ObjectId(), bin_location_id: new Types.ObjectId(), platform: 'tiki', shop_id: 't1', seller_sku: 'X', master_sku: 'ATHUN-005-DEN-M' });
    pickEventModel.create.mockResolvedValue([{}]);

    await pickingFor(service).pickItem(groupId, new Types.ObjectId().toString(), 'ABC-123', 1, 'barcode');

    const filter = (skuBinAssignmentModel.findOne.mock.calls[0] as [Record<string, unknown>])[0];
    // Đã nối: $or [tồn gộp master_sku | unpooled đúng shop] — vẫn lấy được hàng Admin nhập trước sync-stock.
    expect(filter.$or).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ master_sku: 'ATHUN-005-DEN-M' }),
        expect.objectContaining({ platform: 'lazada', shop_id: 'shop-1', master_sku: null }),
      ]),
    );
  });
  //!=============================================
  // Lỗi ObjectId: schema cũ khai `type: Types.ObjectId` bị Mongoose hiểu là
  // Mixed (không tự ép kiểu). (1) lọc tồn bằng chuỗi id kho -> 0 dòng -> 409 dù còn hàng;
  // (2) pick_events lưu order_group_id dạng CHUỖI trong khi chỗ đọc dùng ObjectId.
  //!=============================================
  it('21/10/2026 — nhóm đơn đã gắn kho khác và lượt này đã quét → 409 ORD_GROUP_WRONG_WAREHOUSE, không trừ tồn', async () => {
    mockGroup({ warehouse_id: new Types.ObjectId() });
    mockOrderedItems([{ sku: 'ABC-123', quantity: 3 }]);
    (pickEventModel as unknown as { exists: jest.Mock }).exists = jest.fn().mockResolvedValue({ _id: new Types.ObjectId() });
    await expect(pickingFor(service).pickItem(groupId, warehouseId, 'ABC-123', 1, 'barcode')).rejects.toMatchObject({ errorCode: 'ORD_GROUP_WRONG_WAREHOUSE' });
    expect(skuBinAssignmentModel.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('ObjectId — lọc tồn bằng warehouse_id kiểu ObjectId và ghi pick_events.order_group_id kiểu ObjectId', async () => {
    mockGroup();
    mockOrderedItems([{ sku: 'ABC-123', quantity: 5 }]);
    mockPickedEvents([]);
    skuBinAssignmentModel.findOneAndUpdate.mockResolvedValue({ _id: new Types.ObjectId(), quantity_on_hand: 2, warehouse_id: new Types.ObjectId(warehouseId), bin_location_id: new Types.ObjectId(), platform: 'lazada', shop_id: 'shop-1', seller_sku: 'ABC-123' });
    pickEventModel.create.mockResolvedValue([{}]);

    await pickingFor(service).pickItem(groupId, warehouseId, 'ABC-123', 1, 'barcode');

    const filter = (skuBinAssignmentModel.findOne.mock.calls[0] as [Record<string, unknown>])[0];
    expect(filter.warehouse_id).toBeInstanceOf(Types.ObjectId);
    expect(String(filter.warehouse_id)).toBe(warehouseId);
    const [events] = pickEventModel.create.mock.calls[0] as [{ order_group_id: unknown }[]];
    expect(events[0]?.order_group_id).toBeInstanceOf(Types.ObjectId);
    expect(String(events[0]?.order_group_id)).toBe(groupId);
  });
  it('21/12/2026 — ô chỉ định còn ít hơn số cần: trừ HẾT ô (20), trả shortBy 5 để sang ô kế', async () => {
    mockGroup();
    mockOrderedItems([{ sku: 'QUAN', quantity: 25 }]);
    mockPickedEvents([]);
    const assignmentId = new Types.ObjectId();
    const binId = new Types.ObjectId();
    skuBinAssignmentModel.findOne.mockReturnValue(binTarget({ _id: assignmentId, quantity_on_hand: 20 }));
    skuBinAssignmentModel.findOneAndUpdate.mockResolvedValue({
      _id: assignmentId,
      quantity_on_hand: 0,
      warehouse_id: new Types.ObjectId(warehouseId),
      bin_location_id: binId,
      platform: 'lazada',
      shop_id: 'shop-1',
      seller_sku: 'QUAN',
    });
    pickEventModel.create.mockResolvedValue([{}]);

    const result = await pickingFor(service).pickItem(groupId, warehouseId, 'QUAN', 25, 'barcode', undefined, binId.toString());

    expect(result).toEqual({ sku: 'QUAN', decrementedBy: 20, remainingStock: 0, requestedQuantity: 25, shortBy: 5 });
    const [lookup] = skuBinAssignmentModel.findOne.mock.calls[0] as [Record<string, unknown>];
    expect(String(lookup.bin_location_id)).toBe(binId.toString());
    const [filter, update] = skuBinAssignmentModel.findOneAndUpdate.mock.calls[0] as [
      Record<string, unknown>,
      { $inc: { quantity_on_hand: number } },
    ];
    expect(filter).toEqual({ _id: assignmentId, quantity_on_hand: { $gte: 20 } });
    expect(update.$inc.quantity_on_hand).toBe(-20);
    const [events] = pickEventModel.create.mock.calls[0] as [{ scanned_quantity: number }[]];
    expect(events[0]?.scanned_quantity).toBe(20);
    const [movements] = inventoryMovementModel.create.mock.calls[0] as [{ delta: number }[]];
    expect(movements[0]?.delta).toBe(-20);
    expect(stockReservation.consume).toHaveBeenCalledWith(groupId, expect.anything(), 20, expect.anything());
    expect(stockReservation.assertNotReservedByOthers).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      expect.anything(),
      20,
      expect.anything(),
    );
  });

  it('21/12/2026 — ô chỉ định đã hết hàng → 409 INSUFFICIENT_STOCK, không trừ tồn', async () => {
    mockGroup();
    mockOrderedItems([{ sku: 'QUAN', quantity: 25 }]);
    mockPickedEvents([]);
    skuBinAssignmentModel.findOne.mockReturnValue(binTarget(null));

    await expect(
      pickingFor(service).pickItem(groupId, warehouseId, 'QUAN', 5, 'barcode', undefined, new Types.ObjectId().toString()),
    ).rejects.toMatchObject({ errorCode: ORD_GROUP_ERROR_CODES.INSUFFICIENT_STOCK });
    expect(skuBinAssignmentModel.findOneAndUpdate).not.toHaveBeenCalled();
    expect(pickEventModel.create).not.toHaveBeenCalled();
  });
});
