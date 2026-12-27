import { BadRequestException, Body, ConflictException, Controller, Get, HttpCode, HttpStatus, NotFoundException, Param, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiProperty, ApiTags } from '@nestjs/swagger';
import { IsIn } from 'class-validator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { Features } from '../role-permissions/feature-scope';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../auth/interfaces/authenticated-request.interface';
import { UserRole } from '../../common/enums/user-role.enum';
import { ReconfigureLearningService, type ReconfigureProposalView } from './reconfigure-learning.service';

const ACTIONS = ['approve', 'reject', 'disable'] as const;

export class DecideReconfigureProposalDto {
  @ApiProperty({ enum: ACTIONS, description: 'approve = thành luật; reject = bỏ; disable = tắt luật đang bật (về danh sách chờ).' })
  @IsIn(ACTIONS, { message: 'action không hợp lệ' })
  action!: (typeof ACTIONS)[number];
}

/** AOFP-772 — cách sửa gom từ các lần cấu hình lại kế hoạch: Admin xem ca cần quyết và các luật đang bật. */
@ApiTags('Packing settings & reports')
@ApiBearerAuth('JWT-auth')
@Features('packaging_rules') // route chỉ Admin: Admin luôn qua cổng trang
@Controller('packing/reconfigure-proposals')
@UseGuards(JwtAuthGuard, RolesGuard)
export class PackingLearningController {
  constructor(private readonly learning: ReconfigureLearningService) {}

  @Get()
  @Roles(UserRole.ADMIN)
  @ApiOperation({
    summary:
      'AOFP-772 — ?view=pending: cách sửa chưa thống nhất hoặc chưa đủ ngưỡng, nhiều lần nhất trước (đề xuất lẻ quá hạn không hiện). ?view=rules: các luật đang bật (tự bật hoặc Admin duyệt).',
  })
  async list(@Query('view') view?: string): Promise<{ items: ReconfigureProposalView[] }> {
    if (view !== undefined && view !== 'pending' && view !== 'rules') throw new BadRequestException('view phải là pending hoặc rules.');
    return { items: await this.learning.list(view ?? 'pending') };
  }

  @Post(':id/decision')
  @HttpCode(HttpStatus.OK)
  @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: 'AOFP-772 — Admin duyệt một cách sửa thành luật (chỉ đổi thùng / đổi thứ tự), bỏ nó, hoặc tắt một luật đang bật.' })
  async decide(@Param('id') id: string, @Body() dto: DecideReconfigureProposalDto, @CurrentUser() user: AuthenticatedUser): Promise<{ ok: true }> {
    const result = await this.learning.decide(id, dto.action, user.userId);
    if (result === 'missing') throw new NotFoundException('Không tìm thấy đề xuất.');
    if (result === 'not_allowed') throw new ConflictException('Đề xuất này không còn ở trạng thái làm được việc đó — tải lại danh sách.');
    return { ok: true };
  }
}
