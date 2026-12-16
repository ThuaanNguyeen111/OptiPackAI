import { Types } from 'mongoose';
import { UserRole } from '../../common/enums/user-role.enum';
import { NotificationDigestScheduler } from './notification-digest.scheduler';

describe('NotificationDigestScheduler (08:00)', () => {
  const u1 = { _id: new Types.ObjectId(), email: 'a@x.vn', name: 'A', role: UserRole.ADMIN };
  const u2 = { _id: new Types.ObjectId(), email: 'b@x.vn', name: 'B', role: UserRole.WAREHOUSE_STAFF };
  it('gửi 1 email cho người có thông báo chưa đọc, bỏ qua người không có', async () => {
    const userModel = { find: jest.fn().mockReturnValue({ select: jest.fn().mockReturnValue({ lean: jest.fn().mockResolvedValue([u1, u2]) }) }) };
    const notifications = {
      unreadDigestFor: jest.fn()
        .mockResolvedValueOnce([{ type: 'restock_needed', severity: 'warning', title: 'Hết hàng', created_at: new Date() }])
        .mockResolvedValueOnce([]),
    };
    const mail = { sendNotificationDigest: jest.fn().mockResolvedValue(undefined) };
    const s = new NotificationDigestScheduler(userModel as never, notifications as never, mail as never);
    await expect(s.run()).resolves.toBe(1);
    expect(mail.sendNotificationDigest).toHaveBeenCalledTimes(1);
    expect(mail.sendNotificationDigest).toHaveBeenCalledWith(expect.objectContaining({ to: 'a@x.vn', role: UserRole.ADMIN }));
  });
});
