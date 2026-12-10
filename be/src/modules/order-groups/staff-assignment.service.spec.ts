import { Types } from 'mongoose';
import { UserRole } from '../../common/enums/user-role.enum';
import { PICKING_WORKLOAD_STATUSES, StaffAssignmentService } from './staff-assignment.service';
import { GroupFulfillmentStatus } from './enums/group-fulfillment-status.enum';
import { STAFF_ASSIGNMENT_ERROR_CODES } from './staff-assignment.errors';

//!=============================================
// Tự phân công người lấy hàng (21/10/2026): "việc" = nhóm còn ở bước lấy hàng,
// ít việc nhất được chọn; bằng nhau → người được giao lâu nhất (tính trên mọi nhóm).
//!=============================================
describe('StaffAssignmentService — Least-Busy theo bước lấy hàng', () => {
  const an = new Types.ObjectId();
  const binh = new Types.ObjectId();
  const chi = new Types.ObjectId();
  let userModel: { find: jest.Mock };
  let orderGroupModel: { aggregate: jest.Mock; findByIdAndUpdate: jest.Mock; findById: jest.Mock };
  let notify: jest.Mock;
  let service: StaffAssignmentService;

  const chain = (value: unknown): { select: jest.Mock } => ({
    select: jest.fn().mockReturnValue({ lean: jest.fn().mockResolvedValue(value) }),
  });

  beforeEach(() => {
    userModel = {
      find: jest.fn().mockReturnValue(
        chain([
          { _id: an, name: 'An', email: 'an@x' },
          { _id: binh, name: 'Bình', email: 'binh@x' },
          { _id: chi, name: 'Chi', email: 'chi@x' },
        ]),
      ),
    };
    orderGroupModel = {
      aggregate: jest.fn(),
      findByIdAndUpdate: jest.fn((_id: string, update: { $set: { assigned_staff_id: Types.ObjectId } }) =>
        Promise.resolve({ _id: new Types.ObjectId(_id), assigned_staff_id: update.$set.assigned_staff_id, order_count: 2, order_priority: 'normal', packaging_deadline: null }),
      ),
      findById: jest.fn(() => chain(null)),
    };
    notify = jest.fn().mockResolvedValue({});
    service = new StaffAssignmentService(orderGroupModel as never, userModel as never, { notify } as never);
  });

  it('chỉ coi nhóm chờ xử lý / đang lấy / thiếu hàng chờ quyết định là việc của người lấy hàng', () => {
    expect([...PICKING_WORKLOAD_STATUSES].sort()).toEqual(
      [GroupFulfillmentStatus.AWAITING_PACKAGING, GroupFulfillmentStatus.PICKING, GroupFulfillmentStatus.PARTIAL_NEEDS_REVIEW].sort(),
    );
  });

  it('chọn người ít nhóm đang lấy nhất; nhóm đã lấy xong (đang đóng/giao) không còn tính', async () => {
    // An lấy xong nhiều nhóm (đều đã sang đóng gói) → count 0; Bình đang lấy 1; Chi đang lấy 2.
    orderGroupModel.aggregate.mockResolvedValue([
      { _id: an, count: 0, lastAssignedAt: new Date('2026-10-21T09:00:00Z') },
      { _id: binh, count: 1, lastAssignedAt: new Date('2026-10-21T08:00:00Z') },
      { _id: chi, count: 2, lastAssignedAt: new Date('2026-10-21T07:00:00Z') },
    ]);
    const group = await service.autoAssign(new Types.ObjectId().toString());
    expect(group.assigned_staff_id).toEqual(an);
    const [pipeline] = orderGroupModel.aggregate.mock.calls[0] as [Record<string, Record<string, unknown>>[]];
    expect(JSON.stringify(pipeline[1])).toContain('$cond');
    expect(JSON.stringify(pipeline[1])).toContain(GroupFulfillmentStatus.PICKING);
  });

  it('bằng số việc → người được giao lâu nhất trước; người chưa từng được giao ưu tiên nhất', async () => {
    orderGroupModel.aggregate.mockResolvedValue([
      { _id: an, count: 0, lastAssignedAt: new Date('2026-10-21T09:30:00Z') },
      { _id: binh, count: 0, lastAssignedAt: new Date('2026-10-21T08:45:00Z') },
    ]);
    expect((await service.autoAssign(new Types.ObjectId().toString())).assigned_staff_id).toEqual(chi);
    orderGroupModel.aggregate.mockResolvedValue([
      { _id: an, count: 0, lastAssignedAt: new Date('2026-10-21T09:30:00Z') },
      { _id: binh, count: 0, lastAssignedAt: new Date('2026-10-21T08:45:00Z') },
      { _id: chi, count: 0, lastAssignedAt: new Date('2026-10-21T09:00:00Z') },
    ]);
    expect((await service.autoAssign(new Types.ObjectId().toString())).assigned_staff_id).toEqual(binh);
  });

  it('danh sách nhân viên trả activeWorkload = số nhóm còn ở bước lấy hàng', async () => {
    orderGroupModel.aggregate.mockResolvedValue([{ _id: binh, count: 3 }]);
    const rows = await service.listStaffWithWorkload();
    expect(rows.find((r) => r.fullName === 'Bình')?.activeWorkload).toBe(3);
    expect(rows.find((r) => r.fullName === 'An')?.activeWorkload).toBe(0);
    const [pipeline] = orderGroupModel.aggregate.mock.calls[0] as [{ $match: { fulfillment_status: { $in: string[] } } }[]];
    expect(pipeline[0]?.$match.fulfillment_status.$in).toEqual(PICKING_WORKLOAD_STATUSES);
  });

  // 10/11/2026 — báo nhân viên kho khi được giao lấy hàng (push đích danh).
  it('giao việc → notify picking_assigned đích danh người nhận', async () => {
    orderGroupModel.aggregate.mockResolvedValue([]);
    const group = await service.autoAssign(new Types.ObjectId().toString());
    expect(notify).toHaveBeenCalledTimes(1);
    expect((notify.mock.calls as [Record<string, unknown>][])[0]?.[0]).toMatchObject({
      recipientUserId: String(group.assigned_staff_id),
      type: 'picking_assigned',
      severity: 'info',
      relatedEntityType: 'order_group',
    });
  });

  it('gán lại đúng người đang nhận việc → không báo lại', async () => {
    orderGroupModel.aggregate.mockResolvedValue([]);
    orderGroupModel.findById.mockReturnValue(chain({ assigned_staff_id: an }));
    await service.autoAssign(new Types.ObjectId().toString());
    expect(notify).not.toHaveBeenCalled();
  });

  it('gửi thông báo lỗi → việc gán vẫn thành công', async () => {
    orderGroupModel.aggregate.mockResolvedValue([]);
    notify.mockRejectedValue(new Error('db down'));
    await expect(service.autoAssign(new Types.ObjectId().toString())).resolves.toBeDefined();
  });

  describe('assignForCaller — đổi người chỉ Admin', () => {
    const picker = { userId: an.toString(), role: UserRole.WAREHOUSE_STAFF };

    it('Admin không staff_id → Least-Busy', async () => {
      orderGroupModel.aggregate.mockResolvedValue([]);
      const group = await service.assignForCaller(new Types.ObjectId().toString(), {
        userId: new Types.ObjectId().toString(),
        role: UserRole.ADMIN,
      });
      expect(group.assigned_staff_id).toEqual(an);
    });

    it('nhân viên kho nhận việc cho mình khi nhóm trống', async () => {
      orderGroupModel.findById.mockReturnValue(chain({ assigned_staff_id: null }));
      (userModel as { findById?: jest.Mock }).findById = jest.fn().mockResolvedValue({
        _id: an,
        name: 'An',
        is_active: true,
        role: UserRole.WAREHOUSE_STAFF,
      });
      const group = await service.assignForCaller(new Types.ObjectId().toString(), picker);
      expect(group.assigned_staff_id).toEqual(an);
    });

    it('nhân viên kho không chọn người khác', async () => {
      await expect(
        service.assignForCaller(new Types.ObjectId().toString(), picker, binh.toString()),
      ).rejects.toMatchObject({ errorCode: STAFF_ASSIGNMENT_ERROR_CODES.STAFF_REASSIGN_FORBIDDEN, status: 403 });
    });

    it('nhân viên kho không đổi nhóm đã có người', async () => {
      orderGroupModel.findById.mockReturnValue(chain({ assigned_staff_id: binh }));
      await expect(service.assignForCaller(new Types.ObjectId().toString(), picker)).rejects.toMatchObject({
        errorCode: STAFF_ASSIGNMENT_ERROR_CODES.STAFF_REASSIGN_FORBIDDEN,
        status: 403,
      });
    });
  });
});
