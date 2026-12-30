import { Types } from 'mongoose';
import { UserRole } from '../../common/enums/user-role.enum';
import type { AuthenticatedUser } from '../auth/interfaces/authenticated-request.interface';
import { WarehouseController } from '../warehouse/warehouse.controller';
import { DocumentsController } from '../documents/documents.controller';
import { GroupFulfillmentStatus } from './enums/group-fulfillment-status.enum';
import { OrderGroupPickingService } from './order-group-picking.service';
import { OrderGroupsController } from './order-groups.controller';
import { OrderGroupsService } from './order-groups.service';

const ME = new Types.ObjectId();
const OTHER = new Types.ObjectId();
const GROUP = new Types.ObjectId();
const id = GROUP.toString();
const NOT_MINE = { errorCode: 'ORD_GROUP_NOT_ASSIGNED_TO_YOU' };
const CLAIM_FIRST = { errorCode: 'ORD_GROUP_CLAIM_REQUIRED' };

const user = (role: UserRole): AuthenticatedUser => ({ userId: ME.toString(), email: 'x@y.vn', role, mustChangePassword: false });
const picker = user(UserRole.WAREHOUSE_STAFF);
const admin = user(UserRole.ADMIN);

/** OrderGroupsService thật, chỉ thay model nhóm đơn. */
function core(staffId: Types.ObjectId | null, status = GroupFulfillmentStatus.PICKING) {
  const group = { _id: GROUP, assigned_staff_id: staffId, fulfillment_status: status, pick_round: 0 };
  const find = jest.fn<unknown, [Record<string, unknown>]>().mockReturnValue({ sort: () => ({ limit: () => ({ lean: () => Promise.resolve([]) }) }) });
  const model = { findById: jest.fn().mockResolvedValue(group), find };
  const rest = Array.from({ length: 13 }, () => ({})) as never[];
  const service = new (OrderGroupsService as unknown as new (...args: unknown[]) => OrderGroupsService)(model, ...rest);
  return { service, find };
}

describe('Nhân viên kho chỉ thấy và làm nhóm của mình; Admin thấy và làm hết', () => {
  it('danh sách: nhóm của mình, hoặc nhóm chưa có người còn ở bước lấy hàng; giữ nguyên khi tìm theo mã', async () => {
    const { service, find } = core(null);
    await service.listOrderGroups({ pickerView: ME.toString() });
    const mine = {
      $or: [
        { assigned_staff_id: ME },
        {
          assigned_staff_id: null,
          fulfillment_status: {
            $in: [GroupFulfillmentStatus.AWAITING_PACKAGING, GroupFulfillmentStatus.PICKING, GroupFulfillmentStatus.PARTIAL_NEEDS_REVIEW],
          },
        },
      ],
    };
    // Cả lượt đọc thường lẫn lượt ghim đơn hỏa tốc đều phải lọc theo người.
    expect(find).toHaveBeenCalledTimes(2);
    for (const [query] of find.mock.calls) expect(query.$and).toEqual([mine]);

    await service.listOrderGroups({ pickerView: ME.toString(), isOverdue: true });
    expect((find.mock.lastCall?.[0].$and as unknown[]).length).toBe(2);

    await service.listOrderGroups({});
    expect(find.mock.lastCall?.[0].$and).toBeUndefined();
  });

  it.each([
    ['nhóm của mình', ME, GroupFulfillmentStatus.PICKING, null, null],
    ['nhóm của mình đã lấy xong', ME, GroupFulfillmentStatus.PICKED, null, null],
    ['nhóm của người khác', OTHER, GroupFulfillmentStatus.PICKING, NOT_MINE, NOT_MINE],
    ['nhóm chưa có người', null, GroupFulfillmentStatus.AWAITING_PACKAGING, null, CLAIM_FIRST],
    ['nhóm chưa có người nhưng đã qua bước lấy', null, GroupFulfillmentStatus.PACKED, NOT_MINE, NOT_MINE],
  ])('%s', async (_name, staff, status, view, act) => {
    const { service } = core(staff, status);
    for (const [mode, error] of [['view', view], ['act', act]] as const) {
      const call = service.assertPickerAccess(id, picker, mode);
      if (error) await expect(call).rejects.toMatchObject(error);
      else await expect(call).resolves.toBeUndefined();
      await expect(service.assertPickerAccess(id, admin, mode)).resolves.toBeUndefined();
    }
  });

  it('mọi nút lấy hàng, chi tiết nhóm và danh sách lấy (màn + bản in) đều chặn nhóm người khác', async () => {
    const { service } = core(OTHER);
    const picking = {
      startPicking: jest.fn(), confirmPicked: jest.fn(), resumeAfterMissing: jest.fn(), reportMissing: jest.fn(),
      reportDamaged: jest.fn(), getPickableItemDetail: jest.fn(),
    };
    const groups = new (OrderGroupsController as unknown as new (...a: unknown[]) => OrderGroupsController)(service, { findLinkedGroups: jest.fn() }, picking);
    const warehouse = { getEnrichedPickingList: jest.fn(), getEnrichedPickingListForGroups: jest.fn() };
    const stock = new WarehouseController(warehouse as never, {} as never, service);
    const documents = { buildPickingList: jest.fn() };
    const print = new DocumentsController(documents as never, service);
    const body = { expected_version: 1 } as never;
    const calls: (() => Promise<unknown>)[] = [
      () => groups.findOne(id, {}, picker),
      () => groups.linked(id, picker),
      () => groups.pickingList(id, picker),
      () => groups.pickingListItemDetail(id, 'SKU', picker),
      () => groups.startPick(id, body, picker),
      () => groups.pick(id, body, picker),
      () => groups.resumeMissing(id, body, picker),
      () => groups.reportMissing(id, body, picker),
      () => groups.reportDamaged(id, { items: [], expected_version: 1 } as never, picker),
      () => stock.pickingList('w', id, picker),
      () => stock.pickingListForGroups('w', id, picker),
      () => print.pickingList('w', id, picker, {} as never),
    ];
    for (const call of calls) await expect(call()).rejects.toMatchObject(NOT_MINE);
    for (const mock of [...Object.values(picking), ...Object.values(warehouse), documents.buildPickingList]) expect(mock).not.toHaveBeenCalled();
  });

  it('quét món: chặn nhóm người khác và nhóm chưa nhận; lượt gửi lại đã ghi trước khi đổi người vẫn trả kết quả cũ', async () => {
    const build = (staff: Types.ObjectId | null) => {
      const picking = Object.create(OrderGroupPickingService.prototype) as OrderGroupPickingService;
      const { service } = core(staff);
      const already = jest.fn().mockResolvedValue(null);
      Object.assign(picking, { core: service, findPickEventByClientId: already });
      const scan = () => picking.pickItem(id, 'w', 'SKU', 1, 'barcode', 'event-1', undefined, ME.toString(), undefined, ME.toString());
      return { scan, already };
    };
    await expect(build(OTHER).scan()).rejects.toMatchObject(NOT_MINE);
    await expect(build(null).scan()).rejects.toMatchObject(CLAIM_FIRST);
    const replay = build(OTHER);
    const saved = { sku: 'SKU', pickedQuantity: 1 };
    replay.already.mockResolvedValue(saved);
    await expect(replay.scan()).resolves.toBe(saved);
  });
});
