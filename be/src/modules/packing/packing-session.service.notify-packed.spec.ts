import { Types } from 'mongoose';
import { PackingSessionService } from './packing-session.service';
import { NotificationType } from '../notifications/enums/notification-type.enum';
import { UserRole } from '../../common/enums/user-role.enum';

// AOFP-518 — nhóm đóng gói xong (đã dán tem mã nhóm) → báo Điều phối quét tem để tạo vận đơn + in nhãn.
describe('PackingSessionService — báo Điều phối khi nhóm đóng gói xong', () => {
  it('gửi cho Điều phối: mã nhóm + số kiện còn giao', async () => {
    const notify = jest.fn<Promise<unknown>, [Record<string, unknown>]>().mockResolvedValue({});
    const orderGroupsService = { findOrderGroupById: jest.fn().mockResolvedValue({ _id: new Types.ObjectId(), group_code: 'NG-1' }) };
    const service = new PackingSessionService(
      {} as never, {} as never, {} as never, {} as never, orderGroupsService as never,
      {} as never, {} as never, {} as never, {} as never, { notify } as never, {} as never, {} as never,
    );
    const plan = { parcels: [{ status: 'sealed' }, { status: 'sealed' }, { status: 'voided' }] };
    await (service as unknown as { notifyPacked: (g: string, p: unknown) => Promise<void> }).notifyPacked('g1', plan);
    expect(notify).toHaveBeenCalledTimes(1);
    const arg = notify.mock.calls[0]?.[0] ?? {};
    expect(arg.type).toBe(NotificationType.GROUP_READY_TO_SHIP);
    expect(arg.recipientRole).toBe(UserRole.SHIPPING_COORDINATOR);
    expect(arg.title).toContain('NG-1');
    expect(arg.message).toContain('2 kiện');
    expect(arg.relatedEntityId).toBe('g1');
  });
});
