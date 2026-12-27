import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseEnumPipe, Post, Put, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { Features } from '../role-permissions/feature-scope';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../auth/interfaces/authenticated-request.interface';
import { UserRole } from '../../common/enums/user-role.enum';
import { RevertProcedureDto, SaveProcedureDto } from './dto/packing-procedure.dto';
import { PackingProcedureService, type ProcedureHistoryEntry, type ProcedureView } from './packing-procedure.service';
import { PROCEDURE_KINDS, type ProcedureKind } from './utils/procedure.util';

const KINDS = Object.fromEntries(PROCEDURE_KINDS.map((k) => [k, k])) as Record<ProcedureKind, ProcedureKind>;
const KindPipe = new ParseEnumPipe(KINDS);

/** AOFP-772 — quy trình mẫu (bước thao tác chung) của Thùng / Túi niêm phong. */
@ApiTags('Packing procedures')
@ApiBearerAuth('JWT-auth')
@Features('packing_procedure') // route chỉ Admin (lịch sử, hoàn tác) không qua cổng này: Admin luôn được
@Controller('packing/procedures')
@UseGuards(JwtAuthGuard, RolesGuard)
export class PackingProcedureController {
  constructor(private readonly procedures: PackingProcedureService) {}

  @Get()
  @Roles(UserRole.PACKAGING_STAFF, UserRole.ADMIN)
  @ApiOperation({ summary: 'AOFP-772 — hai quy trình mẫu đang dùng (thùng, túi niêm phong). version 0 = chưa ai sửa, đang dùng mặc định.' })
  async list(): Promise<{ procedures: Record<ProcedureKind, ProcedureView> }> {
    return { procedures: await this.procedures.getAll() };
  }

  @Put(':kind')
  @Roles(UserRole.PACKAGING_STAFF, UserRole.ADMIN)
  @ApiOperation({
    summary:
      'AOFP-772 — lưu quy trình mẫu: áp ngay cho các kiện viết hướng dẫn sau đó, kiện đang đóng giữ nguyên. Thiếu bước bắt buộc (đặt phiếu, đếm món, dán tem) → 400; bản đã bị người khác lưu trước → 409 kèm bản mới.',
  })
  async save(@Param('kind', KindPipe) kind: ProcedureKind, @Body() dto: SaveProcedureDto, @CurrentUser() user: AuthenticatedUser): Promise<{ procedure: ProcedureView }> {
    return {
      procedure: await this.procedures.save(kind, { expectedVersion: dto.expected_version, steps: dto.steps, reason: dto.reason, note: dto.note }, user.userId),
    };
  }

  @Get(':kind/history')
  @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: 'AOFP-772 — lịch sử sửa quy trình mẫu (mới nhất trước): ai sửa, lúc nào, lý do, các bước của từng bản.' })
  async history(@Param('kind', KindPipe) kind: ProcedureKind): Promise<{ items: ProcedureHistoryEntry[] }> {
    return { items: await this.procedures.history(kind) };
  }

  @Post(':kind/revert')
  @HttpCode(HttpStatus.OK)
  @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: 'AOFP-772 — hoàn tác quy trình về một bản cũ (to_version 0 = mặc định). Tạo phiên bản mới, lịch sử giữ nguyên.' })
  async revert(@Param('kind', KindPipe) kind: ProcedureKind, @Body() dto: RevertProcedureDto, @CurrentUser() user: AuthenticatedUser): Promise<{ procedure: ProcedureView }> {
    return { procedure: await this.procedures.revert(kind, dto.to_version, dto.expected_version, user.userId) };
  }
}
