import { Types } from 'mongoose';
import { OrderGroupPickingService } from './order-group-picking.service';
import { GroupFulfillmentStatus } from './enums/group-fulfillment-status.enum';
import { ORD_GROUP_ERROR_CODES } from './order-groups.errors';

//!=============================================
// 12/2026 — báo hàng hỏng khi lấy hàng: bỏ món hỏng, lấy món thay, mỗi món hỏng tốn 2 trong kho.
//!=============================================
describe('OrderGroupPickingService.reportDamaged', () => {
  const groupId = new Types.ObjectId();
  const reporterId = new Types.ObjectId().toString();
  const warehouseId = new Types.ObjectId().toString();
  const binId = new Types.ObjectId().toString();
  let status: GroupFulfillmentStatus;
  let core: Record<
    | 'loadGroupOrThrow'
    | 'getOrderedSkuQuantities'
    | 'getPickedSkuQuantities'
    | 'transitionFulfillmentStatus'
    | 'adjustPickedUnits'
    | 'writeOffDamagedUnits'
    | 'supersedePlansForRework'
    | 'reconcileReservation',
    jest.Mock
  >;
  let activityLogModel: { create: jest.Mock };
  let notify: jest.Mock;
  let service: OrderGroupPickingService;

  beforeEach(() => {
    status = GroupFulfillmentStatus.PICKING;
    core = {
      loadGroupOrThrow: jest.fn(() => Promise.resolve({ _id: groupId, group_code: 'NG-1', pick_round: 1, fulfillment_status: status })),
      getOrderedSkuQuantities: jest.fn().mockResolvedValue(new Map([['AO-M', 5]])),
      getPickedSkuQuantities: jest.fn().mockResolvedValue(new Map([['AO-M', 3]])),
      transitionFulfillmentStatus: jest.fn().mockResolvedValue({}),
      adjustPickedUnits: jest.fn().mockResolvedValue({ restocked: 0, withoutLocation: 0, returned: [] }),
      writeOffDamagedUnits: jest.fn().mockResolvedValue({ binLocationId: binId, remainingStock: 7 }),
      supersedePlansForRework: jest.fn().mockResolvedValue(undefined),
      reconcileReservation: jest.fn().mockResolvedValue(undefined),
    };
    activityLogModel = { create: jest.fn().mockResolvedValue([{}]) };
    notify = jest.fn().mockResolvedValue({});
    const session = { withTransaction: jest.fn(async (fn: () => Promise<unknown>) => fn()), endSession: jest.fn() };
    service = new OrderGroupPickingService(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      { findById: jest.fn(() => ({ select: () => ({ lean: () => Promise.resolve({ name: 'Minh' }) }) })) } as never,
      { notify } as never,
      { startSession: jest.fn().mockResolvedValue(session) } as never,
      {} as never,
      {} as never,
      {} as never,
      core as never,
      undefined,
      undefined,
      activityLogModel as never,
    );
  });

  type Item = Parameters<OrderGroupPickingService['reportDamaged']>[2]['items'][number];
  const photo = 'https://res.cloudinary.com/demo/image/upload/v1/optipack/proof/hong.jpg';
  const item = (over: Partial<Item> = {}): Item => ({ sku: 'AO-M', quantity: 1, binLocationId: binId, alreadyScanned: false, photoUrls: [photo], ...over });
  const input = (items: Item[] = [item()], over: { note?: string } = {}) => ({
    items,
    warehouseId,
    expectedVersion: 4,
    ...over,
  });

  it('món còn trên kệ: trừ 1 xuất hủy ngay (món thay trừ khi quét = 2), nhóm vẫn đang lấy hàng', async () => {
    await service.reportDamaged(groupId.toString(), reporterId, input());

    expect(core.writeOffDamagedUnits).toHaveBeenCalledWith(groupId.toString(), 'AO-M', 1, warehouseId, binId, reporterId, expect.stringContaining('Hàng hỏng'), expect.anything());
    expect(core.adjustPickedUnits).not.toHaveBeenCalled();
    expect(core.transitionFulfillmentStatus).not.toHaveBeenCalled();
    expect(core.supersedePlansForRework).not.toHaveBeenCalled();
    expect(core.reconcileReservation).toHaveBeenCalledWith(groupId.toString());
  });

  it('món đã quét: bỏ khỏi số đã lấy, KHÔNG cộng lại kệ và KHÔNG trừ thêm', async () => {
    await service.reportDamaged(groupId.toString(), reporterId, input([item({ alreadyScanned: true, quantity: 2 })]));

    expect(core.adjustPickedUnits).toHaveBeenCalledWith(
      groupId.toString(),
      [{ sku: 'AO-M', quantity: 2 }],
      expect.objectContaining({ restock: false, kind: 'pick_damage', actorId: reporterId }),
    );
    expect(core.writeOffDamagedUnits).not.toHaveBeenCalled();
  });

  it('báo Admin và Chủ cửa hàng, ghi nhật ký', async () => {
    await service.reportDamaged(groupId.toString(), reporterId, input([item()], { note: '  Rách vải ' }));

    expect(notify).toHaveBeenCalledTimes(2);
    const roles = notify.mock.calls.map(([arg]) => (arg as { recipientRole: number }).recipientRole);
    expect(new Set(roles).size).toBe(2);
    const [[first]] = notify.mock.calls as [[{ message: string; relatedEntityId: string }]];
    expect(first.message).toContain('Rách vải');
    expect(first.relatedEntityId).toBe(groupId.toString());
    const [[entry]] = activityLogModel.create.mock.calls[0] as [[Record<string, unknown>]];
    expect(entry).toMatchObject({ action: 'order_group.damage_reported', actor_id: reporterId });
  });

  it('mỗi sản phẩm hỏng một dòng sổ hoạt động, mang đúng ảnh riêng của sản phẩm đó', async () => {
    const urlB = 'https://res.cloudinary.com/demo/image/upload/v1/optipack/proof/hong-b.jpg';
    core.getOrderedSkuQuantities.mockResolvedValue(new Map([['AO-M', 5], ['QUAN-L', 3]]));
    await service.reportDamaged(groupId.toString(), reporterId, input([item({ sku: 'AO-M' }), item({ sku: 'QUAN-L', photoUrls: [urlB] })]));

    const entries = activityLogModel.create.mock.calls.map(([docs]) => (docs as Record<string, unknown>[])[0]);
    expect(entries).toHaveLength(2);
    expect(entries[0]).toMatchObject({ action: 'order_group.damage_reported', skus: ['AO-M'], photo_urls: [photo] });
    expect(entries[1]).toMatchObject({ action: 'order_group.damage_reported', skus: ['QUAN-L'], photo_urls: [urlB] });
  });

  it('nhóm đã lấy xong (picked): quay lại picking, kế hoạch đóng gói cũ bị vô hiệu', async () => {
    status = GroupFulfillmentStatus.PICKED;
    await service.reportDamaged(groupId.toString(), reporterId, input());

    expect(core.transitionFulfillmentStatus).toHaveBeenCalledWith(groupId.toString(), GroupFulfillmentStatus.PICKING, 4, expect.anything());
    expect(core.supersedePlansForRework).toHaveBeenCalledWith(groupId.toString());
  });

  it('nhóm ở bước khác (VD đã niêm phong): 409, không đổi gì', async () => {
    status = GroupFulfillmentStatus.APPROVED_FOR_PACKING;
    await expect(service.reportDamaged(groupId.toString(), reporterId, input())).rejects.toMatchObject({
      errorCode: ORD_GROUP_ERROR_CODES.DAMAGE_REPORT_NOT_ALLOWED,
      status: 409,
    });
    expect(core.writeOffDamagedUnits).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
  });

  it('nhiều sản phẩm: mỗi món xử lý theo trạng thái riêng, cùng một transaction và một thông báo', async () => {
    core.getOrderedSkuQuantities.mockResolvedValue(new Map([['AO-M', 5], ['MU-1', 2]]));
    core.getPickedSkuQuantities.mockResolvedValue(new Map([['AO-M', 3], ['MU-1', 0]]));
    await service.reportDamaged(groupId.toString(), reporterId, input([
      item({ sku: 'AO-M', alreadyScanned: true, quantity: 1 }),
      item({ sku: 'MU-1', alreadyScanned: false, quantity: 2 }),
    ]));

    expect(core.adjustPickedUnits).toHaveBeenCalledTimes(1);
    expect(core.writeOffDamagedUnits).toHaveBeenCalledTimes(1);
    expect(core.writeOffDamagedUnits).toHaveBeenCalledWith(groupId.toString(), 'MU-1', 2, warehouseId, binId, reporterId, expect.any(String), expect.anything());
    // Mỗi vai trò nhận đúng 1 thông báo, liệt kê cả hai món.
    expect(notify).toHaveBeenCalledTimes(2);
    const [[first]] = notify.mock.calls as [[{ message: string }]];
    expect(first.message).toContain('AO-M');
    expect(first.message).toContain('MU-1');
  });

  it('nhiều sản phẩm: một món sai thì không ghi gì cả', async () => {
    await expect(
      service.reportDamaged(groupId.toString(), reporterId, input([item(), item({ sku: 'LA' })])),
    ).rejects.toMatchObject({ errorCode: ORD_GROUP_ERROR_CODES.DAMAGE_REPORT_INVALID });
    expect(core.writeOffDamagedUnits).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
  });

  it('SKU ngoài nhóm → 400', async () => {
    await expect(service.reportDamaged(groupId.toString(), reporterId, input([item({ sku: 'LA' })]))).rejects.toMatchObject({
      errorCode: ORD_GROUP_ERROR_CODES.DAMAGE_REPORT_INVALID,
      status: 400,
    });
  });

  it('báo hỏng nhiều hơn số đã quét (đã quét 3, báo 4) → 400', async () => {
    await expect(service.reportDamaged(groupId.toString(), reporterId, input([item({ alreadyScanned: true, quantity: 4 })]))).rejects.toMatchObject({
      errorCode: ORD_GROUP_ERROR_CODES.DAMAGE_REPORT_INVALID,
      status: 400,
    });
    expect(core.adjustPickedUnits).not.toHaveBeenCalled();
  });
});
