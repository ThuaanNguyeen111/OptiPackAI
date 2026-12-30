import { UserRole } from '../../common/enums/user-role.enum';
import { OrderGroupsController } from './order-groups.controller';
import type { AuthenticatedUser } from '../auth/interfaces/authenticated-request.interface';

describe('OrderGroupsController.list — nhân viên đóng gói chỉ thấy việc của mình', () => {
  function build(): { controller: OrderGroupsController; listOrderGroups: jest.Mock } {
    const listOrderGroups = jest.fn().mockResolvedValue([]);
    const service = { listOrderGroups, getOrderCountsForGroups: jest.fn().mockResolvedValue(new Map()), getPackersForGroups: jest.fn().mockResolvedValue(new Map()) };
    const controller = new OrderGroupsController(service as never, {} as never, {} as never);
    return { controller, listOrderGroups };
  }
  const user = (role: UserRole, userId = 'u-1'): AuthenticatedUser => ({ userId, email: 'x@y.vn', role, mustChangePassword: false });

  it('Packaging Staff: ép assigned_packer_id = chính mình, bỏ qua giá trị gửi lên', async () => {
    const { controller, listOrderGroups } = build();
    await controller.list({ assigned_packer_id: 'nguoi-khac' }, user(UserRole.PACKAGING_STAFF, 'me'));
    expect(listOrderGroups).toHaveBeenCalledWith(expect.objectContaining({ assignedPackerId: 'me' }));
  });

  it('Packaging Staff không gửi bộ lọc vẫn bị ép theo mình', async () => {
    const { controller, listOrderGroups } = build();
    await controller.list({}, user(UserRole.PACKAGING_STAFF, 'me'));
    expect(listOrderGroups).toHaveBeenCalledWith(expect.objectContaining({ assignedPackerId: 'me' }));
  });

  it('Admin giữ nguyên bộ lọc đã chọn (hoặc không lọc)', async () => {
    const { controller, listOrderGroups } = build();
    await controller.list({ assigned_packer_id: 'p-9' }, user(UserRole.ADMIN));
    expect(listOrderGroups).toHaveBeenLastCalledWith(expect.objectContaining({ assignedPackerId: 'p-9' }));
    await controller.list({}, user(UserRole.ADMIN));
    expect(listOrderGroups).toHaveBeenLastCalledWith(expect.objectContaining({ assignedPackerId: undefined }));
  });
});

describe('OrderGroupsController — trang Nhóm đơn của nhân viên (mine=true)', () => {
  const ME = '64b000000000000000000001';
  const OTHER = '64b000000000000000000002';
  const user = (role: UserRole): AuthenticatedUser => ({ userId: ME, email: 'x@y.vn', role, mustChangePassword: false });

  it('nhân viên kho: mine ép theo chính mình; không có mine thì chỉ nhóm của mình + nhóm chưa có người; Admin không bị ép', async () => {
    const listOrderGroups = jest.fn().mockResolvedValue([]);
    const service = { listOrderGroups, getOrderCountsForGroups: jest.fn().mockResolvedValue(new Map()), getPackersForGroups: jest.fn().mockResolvedValue(new Map()) };
    const controller = new OrderGroupsController(service as never, {} as never, {} as never);
    await controller.list({ mine: 'true', assigned_staff_id: OTHER }, user(UserRole.WAREHOUSE_STAFF));
    expect(listOrderGroups).toHaveBeenLastCalledWith(expect.objectContaining({ assignedStaffId: ME }));
    await controller.list({}, user(UserRole.WAREHOUSE_STAFF));
    expect(listOrderGroups).toHaveBeenLastCalledWith(expect.objectContaining({ assignedStaffId: undefined, pickerView: ME }));
    await controller.list({ mine: 'true' }, user(UserRole.ADMIN));
    expect(listOrderGroups).toHaveBeenLastCalledWith(expect.objectContaining({ assignedStaffId: undefined, assignedPackerId: undefined, pickerView: undefined }));
  });

  it.each([
    [UserRole.WAREHOUSE_STAFF, OTHER, ME],
    [UserRole.PACKAGING_STAFF, ME, OTHER],
  ])('vai trò %s mở nhóm của người khác → 403', async (role, pickerId, packerId) => {
    const id = '64b0000000000000000000aa';
    const service = {
      findOrderGroupById: jest.fn().mockResolvedValue({ _id: id, assigned_staff_id: pickerId }),
      getPackersForGroups: jest.fn().mockResolvedValue(new Map([[id, { id: packerId, name: null }]])),
    };
    const controller = new OrderGroupsController(service as never, {} as never, {} as never);
    await expect(controller.findOne(id, { mine: 'true' }, user(role))).rejects.toMatchObject({ errorCode: 'ORD_GROUP_NOT_ASSIGNED_TO_YOU' });
  });
});
