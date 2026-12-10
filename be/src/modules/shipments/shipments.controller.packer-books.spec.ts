import 'reflect-metadata';
import { ShipmentsController } from './shipments.controller';
import { ShippingController } from '../shipping/shipping.controller';
import { ROLES_KEY } from '../auth/decorators/roles.decorator';
import { UserRole } from '../../common/enums/user-role.enum';

// AOFP-518 — Đóng gói tự tạo vận đơn cho 1 nhóm vừa niêm phong rồi in nhãn; giao chung chuyến vẫn là việc Điều phối.
describe('Đóng gói tạo vận đơn ngay sau niêm phong', () => {
  const roles = (proto: object, method: string): UserRole[] =>
    Reflect.getMetadata(ROLES_KEY, Object.getOwnPropertyDescriptor(proto, method)?.value as object) as UserRole[];

  it('xem báo giá + tạo vận đơn 1 nhóm có Đóng gói', () => {
    expect(roles(ShippingController.prototype, 'quote')).toContain(UserRole.PACKAGING_STAFF);
    expect(roles(ShipmentsController.prototype, 'start')).toContain(UserRole.PACKAGING_STAFF);
    expect(roles(ShipmentsController.prototype, 'byGroup')).toContain(UserRole.PACKAGING_STAFF);
  });

  it('giao chung chuyến, huỷ ở hãng vẫn không có Đóng gói', () => {
    expect(roles(ShipmentsController.prototype, 'batch')).not.toContain(UserRole.PACKAGING_STAFF);
    expect(roles(ShipmentsController.prototype, 'carrierCancel')).not.toContain(UserRole.PACKAGING_STAFF);
  });
});
