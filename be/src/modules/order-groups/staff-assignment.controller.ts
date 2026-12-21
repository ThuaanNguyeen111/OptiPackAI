import { NotifyGroupChangedInterceptor } from './notify-group-changed.interceptor';
import { Body, Controller, Get, Param, Post, Query, UseGuards, UseInterceptors } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { StaffAssignmentService } from './staff-assignment.service';
import { AssignStaffDto } from './dto/assign-staff.dto';
import { OrderGroupsService } from './order-groups.service';
import { buildOrderGroupResponse, type OrderGroupResponse } from './order-groups.controller';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../auth/interfaces/authenticated-request.interface';
import { UserRole } from '../../common/enums/user-role.enum';
import { Features } from '../role-permissions/feature-scope';

interface StaffWithWorkload {
  staffId: string;
  fullName: string;
  email: string;
  activeWorkload: number;
}

/**
 * ===================================================================
 * staff-assignment.controller.ts
 * ===================================================================
 * Đổi người chỉ Admin. Warehouse Staff gọi POST.../assign
 * để nhận việc cho chính mình khi nhóm chưa có người — không đổi tay.
 * ===================================================================
 */
@ApiTags('Staff Assignment')
@ApiBearerAuth('JWT-auth')
@Features('order_groups', 'picking', 'packing', 'shipping')
@Controller('order-groups')
@UseGuards(JwtAuthGuard, RolesGuard)
@UseInterceptors(NotifyGroupChangedInterceptor)
export class StaffAssignmentController {
  constructor(
    private readonly staffAssignmentService: StaffAssignmentService,
    private readonly orderGroupsService: OrderGroupsService,
  ) {}

  // Chức năng: API POST /order-groups/:id/assign: Admin giao / đổi người lấy hàng, Warehouse Staff tự nhận việc.
  @Post(':id/assign')
  @Roles(UserRole.ADMIN, UserRole.WAREHOUSE_STAFF)
  @ApiOperation({
    summary:
      'Phân công người lấy hàng. Admin: không staff_id = Least-Busy; có staff_id = gán tay / đổi người. Warehouse Staff: chỉ nhận việc cho chính mình khi nhóm chưa có người (403 ORD_GROUP_STAFF_REASSIGN_FORBIDDEN nếu đổi người khác).',
  })
  async assign(
    @Param('id') id: string,
    @Body() body: AssignStaffDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<OrderGroupResponse> {
    // Trả cùng hình dạng camelCase với mọi route nhóm đơn khác.
    const group = await this.staffAssignmentService.assignForCaller(id, user, body.staff_id);
    return buildOrderGroupResponse(this.orderGroupsService, group);
  }

  // Chức năng: API GET /order-groups/staff/search: danh sách Warehouse Staff kèm số việc đang giữ (menu đổi người).
  @Get('staff/search')
  @Roles(UserRole.ADMIN, UserRole.WAREHOUSE_STAFF, UserRole.PACKAGING_STAFF)
  @ApiQuery({ name: 'q', required: false, description: 'Tìm theo tên hoặc email' })
  @ApiOperation({
    summary:
      'Danh sách Warehouse Staff kèm số việc đang xử lý (workload real-time) — dropdown đổi người của Admin.',
  })
  async searchStaff(@Query('q') q?: string): Promise<StaffWithWorkload[]> {
    return this.staffAssignmentService.listStaffWithWorkload(UserRole.WAREHOUSE_STAFF, q);
  }
}
