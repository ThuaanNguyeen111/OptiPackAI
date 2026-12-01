import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { PackagingBagService } from './packaging-bag.service';
import { CreatePackagingBagDto, StockInBagDto, UpdatePackagingBagDto } from './dto/packaging-bag.dto';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../auth/interfaces/authenticated-request.interface';
import { PackagingBagDocument } from './schemas/packaging-bag.schema';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { UserRole } from '../../common/enums/user-role.enum';
import { Features } from '../role-permissions/feature-scope';

export interface PackagingBagResponse {
  id: string;
  code: string;
  name: string;
  widthMm: number;
  lengthMm: number;
  priceVnd: number | null;
  isSample: boolean;
  isActive: boolean;
  quantityOnHand: number;
  reorderLevel: number;
}

function toBagResponse(doc: PackagingBagDocument): PackagingBagResponse {
  return {
    id: doc._id.toString(),
    code: doc.code,
    name: doc.name,
    widthMm: doc.width_mm,
    lengthMm: doc.length_mm,
    priceVnd: doc.price_vnd,
    isSample: doc.is_sample,
    isActive: doc.is_active,
    quantityOnHand: doc.quantity_on_hand,
    reorderLevel: doc.reorder_level,
  };
}

@ApiTags('Packaging Bags')
@ApiBearerAuth('JWT-auth')
@Features('packaging_materials', 'packaging_rules', 'packing', 'picking', 'inventory')
@Controller('packaging/bags')
@UseGuards(JwtAuthGuard, RolesGuard)
export class PackagingBagController {
  constructor(private readonly bagService: PackagingBagService) {}

  @Get()
  @Roles(UserRole.PACKAGING_STAFF, UserRole.WAREHOUSE_STAFF, UserRole.STORE_OWNER, UserRole.ADMIN)
  @ApiQuery({ name: 'active', required: false, description: 'true (mặc định) = chỉ túi đang dùng' })
  @ApiOperation({ summary: 'Danh mục túi zip bọc hàng (kích thước trải phẳng, mm).' })
  @ApiQuery({ name: 'warehouse_id', required: false, description: 'AOFP-373 — tồn tại kho này; trống = tổng mọi kho' })
  async list(@Query('active') active?: string, @Query('warehouse_id') warehouseId?: string): Promise<PackagingBagResponse[]> {
    const docs = await this.bagService.list(active !== 'false', warehouseId);
    return docs.map(toBagResponse);
  }

  @Post()
  @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: 'Thêm túi zip vào danh mục (Admin).' })
  async create(@Body() dto: CreatePackagingBagDto): Promise<PackagingBagResponse> {
    return toBagResponse(await this.bagService.create(dto));
  }

  @Patch(':id')
  @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: 'Sửa túi zip hoặc ngừng dùng (is_active=false) — Admin.' })
  async update(@Param('id') id: string, @Body() dto: UpdatePackagingBagDto): Promise<PackagingBagResponse> {
    return toBagResponse(await this.bagService.update(id, dto));
  }

  @Post(':id/stock-in')
  @Roles(UserRole.WAREHOUSE_STAFF, UserRole.ADMIN)
  @ApiOperation({ summary: "Nhập thêm túi zip vào kho (tăng tồn, ghi sổ vật tư).", description: "Tồn bị trừ lúc niêm phong kiện. bắt buộc `document_photo_urls` + đối chiếu OCR như stock-in thùng." })
  async stockIn(
    @Param('id') id: string,
    @Body() dto: StockInBagDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<PackagingBagResponse> {
    return toBagResponse(await this.bagService.stockIn(id, dto, user.userId));
  }
}
