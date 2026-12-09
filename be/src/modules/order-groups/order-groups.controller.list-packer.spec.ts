import { UserRole } from '../../common/enums/user-role.enum';
import { OrderGroupsController } from './order-groups.controller';

describe('OrderGroupsController.list — nhân viên đóng gói chỉ thấy việc của mình', () => {
  function build() {
    const listOrderGroups = jest.fn().mockResolvedValue([]);
    const service = { listOrderGroups, getOrderCountsForGroups: jest.fn().mockResolvedValue(new Map()), getPackersForGroups: jest.fn().mockResolvedValue(new Map()) };
    const controller = new OrderGroupsController(service as never, {} as never, {} as never);
    return { controller, listOrderGroups };
  }
  const user = (role: UserRole, userId = 'u-1') => ({ userId, email: 'x@y.vn', role, mustChangePassword: false });

  it('Packaging Staff: ép assigned_packer_id = chính mình, bỏ qua giá trị gửi lên', async () => {
    const { controller, listOrderGroups } = build();
    await controller.list({ assigned_packer_id: 'nguoi-khac' } as never, user(UserRole.PACKAGING_STAFF, 'me'));
    expect(listOrderGroups).toHaveBeenCalledWith(expect.objectContaining({ assignedPackerId: 'me' }));
  });

  it('Packaging Staff không gửi bộ lọc vẫn bị ép theo mình', async () => {
    const { controller, listOrderGroups } = build();
    await controller.list({} as never, user(UserRole.PACKAGING_STAFF, 'me'));
    expect(listOrderGroups).toHaveBeenCalledWith(expect.objectContaining({ assignedPackerId: 'me' }));
  });

  it('Admin giữ nguyên bộ lọc đã chọn (hoặc không lọc)', async () => {
    const { controller, listOrderGroups } = build();
    await controller.list({ assigned_packer_id: 'p-9' } as never, user(UserRole.ADMIN));
    expect(listOrderGroups).toHaveBeenLastCalledWith(expect.objectContaining({ assignedPackerId: 'p-9' }));
    await controller.list({} as never, user(UserRole.ADMIN));
    expect(listOrderGroups).toHaveBeenLastCalledWith(expect.objectContaining({ assignedPackerId: undefined }));
  });
});
