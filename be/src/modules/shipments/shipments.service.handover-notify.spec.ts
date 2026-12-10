import { Types } from 'mongoose';
import { ShipmentsService } from './shipments.service';
import { NotificationType } from '../notifications/enums/notification-type.enum';
import { UserRole } from '../../common/enums/user-role.enum';

// AOFP-518 — Đóng gói tự tạo vận đơn thì Điều phối nhận thông báo "chờ bàn giao".
describe('ShipmentsService — báo Điều phối khi Đóng gói tạo vận đơn', () => {
  const shipment = { _id: new Types.ObjectId(), shipment_code: 'SHP-1', carrier_name: 'GHN', carrier_parcels: [{}, {}], carrier_booking_error: null };

  function build() {
    const notificationsService = { notify: jest.fn().mockResolvedValue({}) };
    const service = new ShipmentsService(
      {} as never, {} as never, {} as never, {} as never, {} as never, {} as never, {} as never,
    );
    (service as unknown as { notificationsService: unknown }).notificationsService = notificationsService;
    const announce = (role: number, s: Record<string, unknown> = shipment) =>
      (service as unknown as { announceHandover: (a: unknown, c: string, s: unknown) => Promise<void> })
        .announceHandover({ userId: 'u', role }, 'NG-1', s);
    return { notificationsService, announce };
  }

  it('Đóng gói tạo → báo Điều phối, có mã vận đơn, hãng và số kiện', async () => {
    const { notificationsService, announce } = build();
    await announce(UserRole.PACKAGING_STAFF);
    expect(notificationsService.notify).toHaveBeenCalledTimes(1);
    const arg = notificationsService.notify.mock.calls[0][0] as Record<string, string>;
    expect(arg.type).toBe(NotificationType.SHIPMENT_HANDED_TO_SHIPPING);
    expect(arg.recipientRole).toBe(UserRole.SHIPPING_COORDINATOR);
    expect(arg.title).toContain('NG-1');
    expect(arg.message).toContain('SHP-1');
    expect(arg.message).toContain('GHN');
    expect(arg.message).toContain('2 kiện');
  });

  it('Điều phối tự tạo, hoặc hãng từ chối → không báo', async () => {
    const { notificationsService, announce } = build();
    await announce(UserRole.SHIPPING_COORDINATOR);
    await announce(UserRole.PACKAGING_STAFF, { ...shipment, carrier_booking_error: 'Sai địa chỉ' });
    expect(notificationsService.notify).not.toHaveBeenCalled();
  });
});
