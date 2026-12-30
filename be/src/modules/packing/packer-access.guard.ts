import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { UserRole } from '../../common/enums/user-role.enum';
import type { AuthenticatedUser } from '../auth/interfaces/authenticated-request.interface';
import { OrderGroupsService } from '../order-groups/order-groups.service';

/**
 * Kế hoạch đóng gói đang giao cho ai thì chỉ người đó (và Admin) làm được. Đặt sau RolesGuard ở cả controller
 * để thao tác thêm sau này cũng được chặn. Nhân viên kho chỉ bị chặn thao tác ghi: họ còn đọc kế hoạch lúc kiểm hàng trả.
 */
@Injectable()
export class PackerAccessGuard implements CanActivate {
  constructor(private readonly orderGroups: OrderGroupsService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request<{ groupId: string }> & { user: AuthenticatedUser }>();
    const { user, method } = request;
    if (user.role === UserRole.PACKAGING_STAFF || (user.role === UserRole.WAREHOUSE_STAFF && method !== 'GET')) {
      await this.orderGroups.assertNotOthersPacking(request.params.groupId, user.userId);
    }
    return true;
  }
}
