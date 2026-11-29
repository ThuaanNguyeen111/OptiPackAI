import { Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { UserRole } from '../../common/enums/user-role.enum';
import { Features } from '../role-permissions/feature-scope';
import { MarketplaceWritebackService, type FailedWritebackRow } from './marketplace-writeback.service';
import { OrderGroupsService } from '../order-groups/order-groups.service';

/** AOFP-330 — Admin xem các dòng báo website đã dừng (failed) và gửi lại. */
@ApiTags('Marketplace Writeback')
@ApiBearerAuth('JWT-auth')
@UseGuards(JwtAuthGuard, RolesGuard)
@Features('order_sync')
@Controller('admin/writeback')
export class MarketplaceWritebackController {
  constructor(
    private readonly writeback: MarketplaceWritebackService,
    private readonly groups: OrderGroupsService,
  ) {}

  @Get('failed')
  @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: 'Các dòng báo trạng thái lên website đã dừng sau 8 lần lỗi (mới nhất trước, tối đa 100).' })
  async failed(): Promise<{ rows: (FailedWritebackRow & { orderGroupCode: string | null })[] }> {
    const rows = await this.writeback.listFailed();
    const codes = await this.groups.getGroupCodes(rows.map((row) => row.orderGroupId));
    return { rows: rows.map((row) => ({ ...row, orderGroupCode: codes.get(row.orderGroupId) ?? null })) };
  }

  @Post(':id/retry')
  @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: 'Gửi lại 1 dòng đã dừng: về pending, đếm lượt lại từ 0, cron gửi trong ≤ 1 phút. 404 nếu dòng không còn failed.' })
  retry(@Param('id') id: string): Promise<{ id: string; state: 'pending' }> {
    return this.writeback.retry(id);
  }
}
