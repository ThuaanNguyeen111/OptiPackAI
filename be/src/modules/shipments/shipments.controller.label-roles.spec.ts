import 'reflect-metadata';
import { ShipmentsController } from './shipments.controller';
import { ShippingController } from '../shipping/shipping.controller';
import { DocumentsController } from '../documents/documents.controller';
import { ROLES_KEY } from '../auth/decorators/roles.decorator';
import { UserRole } from '../../common/enums/user-role.enum';

// AOFP-518 — Đóng gói in tem mã nhóm đơn; Điều phối quét tem, chọn hãng, tạo vận đơn rồi in nhãn.
describe('Quyền in tem mã nhóm + nhãn vận đơn', () => {
  const roles = (proto: object, method: string): UserRole[] =>
    Reflect.getMetadata(ROLES_KEY, Object.getOwnPropertyDescriptor(proto, method)?.value as object) as UserRole[];

  it('tem mã nhóm: Đóng gói in, Điều phối in lại được', () => {
    expect(roles(DocumentsController.prototype, 'groupLabel')).toEqual(
      expect.arrayContaining([UserRole.PACKAGING_STAFF, UserRole.SHIPPING_COORDINATOR]),
    );
  });

  it('nhãn vận đơn + nhãn hãng: Điều phối in ngay sau khi tạo vận đơn, Đóng gói vẫn in lại được', () => {
    for (const [proto, method] of [
      [DocumentsController.prototype, 'shippingLabel'],
      [DocumentsController.prototype, 'shippingLabelCodes'],
      [ShipmentsController.prototype, 'carrierLabel'],
    ] as const) {
      expect(roles(proto, method)).toEqual(expect.arrayContaining([UserRole.PACKAGING_STAFF, UserRole.SHIPPING_COORDINATOR]));
    }
  });

  it('chọn hãng + tạo vận đơn vẫn là việc Điều phối; Đóng gói chỉ xem vận đơn của nhóm', () => {
    expect(roles(ShippingController.prototype, 'quote')).not.toContain(UserRole.PACKAGING_STAFF);
    expect(roles(ShipmentsController.prototype, 'start')).not.toContain(UserRole.PACKAGING_STAFF);
    expect(roles(ShipmentsController.prototype, 'batch')).not.toContain(UserRole.PACKAGING_STAFF);
    expect(roles(ShipmentsController.prototype, 'byGroup')).toContain(UserRole.PACKAGING_STAFF);
  });
});
