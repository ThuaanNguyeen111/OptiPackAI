import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { UserRole } from '../../common/enums/user-role.enum';
import { RolesGuard } from '../auth/guards/roles.guard';
import { DEFAULT_ROLE_FEATURES } from '../../common/enums/feature.enum';
import type { RolePermissionsService } from '../role-permissions/role-permissions.service';
import { PackingPlanController, toBoxComparisonResponse } from './packing-plan.controller';
import type { PlanBoxComparison } from './schemas/packing-plan.schema';

describe('PackingPlanController undo-approve permissions', () => {
  // Ma trận mặc định → quyền như @Roles cũ.
  const permissions = {
    getFeatures: (role: UserRole) => Promise.resolve(role === UserRole.ADMIN ? [] : [...DEFAULT_ROLE_FEATURES[role]]),
  } as unknown as RolePermissionsService;
  const guard = new RolesGuard(new Reflector(), permissions);
  const context = (role: UserRole): ExecutionContext => ({
    // eslint-disable-next-line @typescript-eslint/unbound-method -- Guard chỉ đọc metadata, không gọi method.
    getHandler: () => PackingPlanController.prototype.undoApprove,
    getClass: () => PackingPlanController,
    switchToHttp: () => ({ getRequest: () => ({ user: { role } }) }),
  }) as unknown as ExecutionContext;

  it.each([UserRole.PACKAGING_STAFF, UserRole.ADMIN])('cho phép %s', async (role) => {
    await expect(guard.canActivate(context(role))).resolves.toBe(true);
  });

  it.each([UserRole.WAREHOUSE_STAFF, UserRole.STORE_OWNER, UserRole.SHIPPING_COORDINATOR])('chặn %s', async (role) => {
    await expect(guard.canActivate(context(role))).rejects.toThrow(ForbiddenException);
  });
});

describe('toBoxComparisonResponse', () => {
  it('trả số kiện dưới 80% và số thùng cắt hạ; kế hoạch cũ thiếu thì null', () => {
    const base = { box_code: 'CTN-001', verdict: '', rank_reason: null, criteria: null };
    const response = toBoxComparisonResponse({
      prefer: 'fewest_parcels',
      weights: { billable: 0.4, packaging: 0.3, fill: 0.2, handling: 0.1 },
      rows: [{ ...base, low_fill: 1, cuts: 0 }, base],
      scores_consistent: true,
      summary: '',
      generated_at: new Date(0),
    } as unknown as PlanBoxComparison);
    expect(response?.rows.map((r) => [r.lowFill, r.cuts])).toEqual([
      [1, 0],
      [null, null],
    ]);
  });
});
