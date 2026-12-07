import 'reflect-metadata';
import { WarehouseController } from './warehouse.controller';
import { ROLES_KEY } from '../auth/decorators/roles.decorator';
import { UserRole } from '../../common/enums/user-role.enum';

//!=============================================
// 07/12/2026 — Chủ cửa hàng phải XEM được danh sách kho + chi tiết kho, nếu không web không có warehouseId
// để mở phiếu nhập / cần bổ sung / tồn theo lô (các route đó đã mở cho Store Owner). Sửa, tạo, tắt kho vẫn chỉ Admin.
//!=============================================
describe('WarehouseController — Store Owner chỉ xem kho', () => {
  const roles = (method: keyof WarehouseController): UserRole[] =>
    Reflect.getMetadata(ROLES_KEY, Object.getOwnPropertyDescriptor(WarehouseController.prototype, method)?.value as object) as UserRole[];

  it('danh sách kho + chi tiết kho có Store Owner', () => {
    expect(roles('listWarehouses')).toContain(UserRole.STORE_OWNER);
    expect(roles('getWarehouse')).toContain(UserRole.STORE_OWNER);
  });

  it('sửa / tạo kho vẫn chỉ Admin', () => {
    expect(roles('updateWarehouse')).toEqual([UserRole.ADMIN]);
    expect(roles('createWarehouse')).toEqual([UserRole.ADMIN]);
  });
});
