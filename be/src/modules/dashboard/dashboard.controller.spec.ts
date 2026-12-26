import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { DEFAULT_ROLE_FEATURES, type Feature } from '../../common/enums/feature.enum';
import { UserRole } from '../../common/enums/user-role.enum';
import { RolesGuard } from '../auth/guards/roles.guard';
import type { RolePermissionsService } from '../role-permissions/role-permissions.service';
import { DashboardController } from './dashboard.controller';

describe('quyền của /dashboard', () => {
  const allowed = async (method: string, role: UserRole, features: readonly Feature[]): Promise<boolean> => {
    const guard = new RolesGuard(new Reflector(), { getFeatures: () => Promise.resolve([...features]) } as unknown as RolePermissionsService);
    const handler = Object.getOwnPropertyDescriptor(DashboardController.prototype, method)?.value as unknown;
    if (typeof handler !== 'function') throw new Error(`Không có route ${method}`);
    const context = { getHandler: () => handler, getClass: () => DashboardController, switchToHttp: () => ({ getRequest: () => ({ user: { role } }) }) };
    return guard.canActivate(context as unknown as ExecutionContext).catch(() => false);
  };

  it.each(['bounds', 'operations', 'summary', 'ordersByDay', 'exportReport'])('%s: chỉ có trang Báo cáo vẫn đọc được, nhân viên kho thì không', async (method) => {
    expect(await allowed(method, UserRole.STORE_OWNER, ['analytics'])).toBe(true);
    expect(await allowed(method, UserRole.STORE_OWNER, ['dashboard'])).toBe(true);
    expect(await allowed(method, UserRole.STORE_OWNER, ['history'])).toBe(false);
    expect(await allowed(method, UserRole.WAREHOUSE_STAFF, DEFAULT_ROLE_FEATURES[UserRole.WAREHOUSE_STAFF])).toBe(false);
  });
});
