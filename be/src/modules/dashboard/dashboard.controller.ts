import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { UserRole } from '../../common/enums/user-role.enum';
import { MoneyEntriesQueryDto, MoneyLossesQueryDto } from './money/money-query.dto';
import { MoneyService, type MoneySummary } from './money/money.service';
import { DashboardService, type DashboardSummary } from './dashboard.service';
import { Features } from '../role-permissions/feature-scope';

/** 28/10/2026 — Số liệu Bảng điều khiển (chỉ đọc). FE tự chọn cách hiển thị. */
@ApiTags('Dashboard')
@ApiBearerAuth('JWT-auth')
@Features('dashboard')
@Controller('dashboard')
@UseGuards(JwtAuthGuard, RolesGuard)
export class DashboardController {
  constructor(
    private readonly dashboard: DashboardService,
    private readonly moneyService: MoneyService,
  ) {}

  @Get('summary')
  @Roles(UserRole.STORE_OWNER, UserRole.ADMIN)
  @ApiOperation({
    summary:
      'Bảng điều khiển: việc cần xử lý ngay, doanh thu (đặt hàng + đã giao, so kỳ trước, theo sàn, theo ngày giờ VN), số món đã bán, 10 sản phẩm bán chạy, giao hàng, chi phí ship + bao bì (kèm kỳ trước ở `costs.previous`), trả hàng của đơn giao trong kỳ, đơn hỏa tốc đúng hạn, kho thiếu/hết hàng, vật tư dưới mức đặt lại. ?from&to ISO (mặc định 30 ngày, tối đa 366), ?platform (lazada | aurelle | …). Kết quả được lưu tạm 5 giây theo bộ tham số (xem range.generatedAt).',
  })
  async summary(
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('platform') platform?: string,
  ): Promise<{ summary: DashboardSummary }> {
    return { summary: await this.dashboard.cachedSummary(from, to, platform) };
  }

  @Get('money')
  @Roles(UserRole.STORE_OWNER, UserRole.ADMIN)
  @ApiOperation({
    summary: 'Khung tiền trong kỳ của AURELLE và Chợ Phiên: doanh thu sau hoàn trả, chênh lệch ship (khách trả − hãng thu), ship hàng trả về và hàng đổi, thùng và vật tư, thùng thu hồi, hãng bồi thường, còn lại; kèm kỳ trước và lỗ do trả hàng. Chi phí mang dấu âm. Số "còn lại" chưa trừ giá nhập hàng; khối `profit` trừ thêm giá vốn, cộng hàng nhập lại kho được và trừ hàng hỏng trong kho để ra tiền lời; `loss` gom các khoản mất chỉ để xem; `expected` là doanh thu và tiền lời nếu mọi đơn đặt trong kỳ đều giao xong.',
  })
  async money(@Query('from') from?: string, @Query('to') to?: string, @Query('platform') platform?: string): Promise<{ money: MoneySummary }> {
    return { money: await this.moneyService.summary(from, to, platform) };
  }

  @Get('money/entries')
  @Roles(UserRole.STORE_OWNER, UserRole.ADMIN)
  @ApiOperation({ summary: 'Từng dòng làm nên 1 khoản của khung tiền hoặc của khối tiền lời (`line`), mới trước, có phân trang; `totalVnd` bằng đúng số của khoản đó.' })
  moneyEntries(@Query() q: MoneyEntriesQueryDto) {
    return this.moneyService.entries(q.line, q);
  }

  @Get('money/losses')
  @Roles(UserRole.STORE_OWNER, UserRole.ADMIN)
  @ApiOperation({ summary: 'Từng khoản làm nên ô lỗ, lọc được theo loại (`kind`), mới trước, có phân trang. Các khoản này đã nằm trong khung tiền và khối tiền lời.' })
  moneyLosses(@Query() q: MoneyLossesQueryDto) {
    return this.moneyService.lossList(q);
  }

  @Get('money/order-groups/:groupId')
  @Roles(UserRole.STORE_OWNER, UserRole.ADMIN)
  @ApiOperation({ summary: 'Tiền của 1 nhóm đơn cho màn chi tiết đơn, cùng cách tính với khung tiền. `applicable: false` với Lazada, Tiki.' })
  groupMoney(@Param('groupId') groupId: string) {
    return this.moneyService.group(groupId);
  }

  @Get('orders-by-day')
  @Roles(UserRole.STORE_OWNER, UserRole.ADMIN)
  @ApiOperation({ summary: 'Đơn nhận và đơn đã giao theo ngày (giờ VN) và cả kỳ: số đơn, tiền hàng, tiền hoàn, theo sàn, đơn đang ở đâu, đơn nhận từ mấy ngày trước, số món đã bán; `previous` là kỳ trước, `topProducts` là 10 sản phẩm bán chạy, `returns.rate` = số đơn có phiếu trả / đơn giao trong đúng kỳ (không vượt 100%).' })
  ordersByDay(@Query('from') from?: string, @Query('to') to?: string, @Query('platform') platform?: string) {
    return this.moneyService.ordersByDay(from, to, platform);
  }
}
