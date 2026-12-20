import { Body, Controller, Delete, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { MasterSkusService } from './master-skus.service';
import { ColorDocument } from './schemas/color.schema';
import { MasterSkuDocument } from './schemas/master-sku.schema';
import { MarketplaceSkuMappingDocument } from './schemas/marketplace-sku-mapping.schema';
import {
  CreateColorDto, CreateMappingDto, CreateMasterSkuDto, ReplaceCheckQueryDto, ReplaceMasterSkuDto, UpdateColorDto, UpdateMasterSkuDto,
} from './dto/master-sku.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../auth/interfaces/authenticated-request.interface';
import { UserRole } from '../../common/enums/user-role.enum';
import { Features } from '../role-permissions/feature-scope';

const READERS = [UserRole.ADMIN, UserRole.STORE_OWNER, UserRole.WAREHOUSE_STAFF, UserRole.PACKAGING_STAFF];

const colorRes = (c: ColorDocument): Record<string, unknown> => ({ code: c.code, name: c.name, hex: c.hex, isActive: c.is_active });
const skuRes = (s: MasterSkuDocument): Record<string, unknown> => ({
  masterSku: s.master_sku, categoryCode: s.category_code, modelNo: s.model_no, colorCode: s.color_code, size: s.size,
  name: s.name, gender: s.gender, lengthCm: s.length_cm, widthCm: s.width_cm, heightCm: s.height_cm, weightKg: s.weight_kg,
  isFragile: s.is_fragile, isActive: s.is_active, replacedBy: s.replaced_by,
  createdBy: s.created_by, // 22/10/2026 — 'system:auto-create' = tự tạo từ SKU AURELLE đúng quy tắc
});
const mapRes = (m: MarketplaceSkuMappingDocument): Record<string, unknown> => ({
  id: m._id.toString(), platform: m.platform, shopId: m.shop_id, sellerSku: m.seller_sku, masterSku: m.master_sku, createdAt: m.created_at ?? null,
  createdBy: m.created_by, // 22/10/2026 — 'system:auto-map' = tự nối vì trùng mã
});

@ApiTags('Colors')
@ApiBearerAuth('JWT-auth')
@UseGuards(JwtAuthGuard, RolesGuard)
@Features('inventory', 'picking', 'packing', 'orders', 'order_groups', 'packaging_rules')
@Controller('colors')
export class ColorsController {
  constructor(private readonly service: MasterSkusService) {}

  @Get() @Roles(...READERS) @ApiOperation({ summary: "Danh mục màu chuẩn (dropdown).", description: "?include_inactive=true" })
  async list(@Query('include_inactive') inc?: string): Promise<Record<string, unknown>[]> {
    return (await this.service.listColors(inc === 'true')).map(colorRes);
  }

  @Post() @Roles(UserRole.ADMIN) @ApiOperation({ summary: "Khai màu (mã 2-10 chữ hoa, khóa sau khi tạo)." })
  async create(@Body() dto: CreateColorDto): Promise<Record<string, unknown>> { return colorRes(await this.service.createColor(dto)); }

  @Patch(':code') @Roles(UserRole.ADMIN)
  async update(@Param('code') code: string, @Body() dto: UpdateColorDto): Promise<Record<string, unknown>> { return colorRes(await this.service.updateColor(code, dto)); }

  @Delete(':code') @Roles(UserRole.ADMIN) @ApiOperation({ summary: 'Vô hiệu hóa (chặn nếu còn SKU nội bộ dùng).' })
  async deactivate(@Param('code') code: string): Promise<Record<string, unknown>> { return colorRes(await this.service.setColorActive(code, false)); }

  @Post(':code/reactivate') @Roles(UserRole.ADMIN)
  async reactivate(@Param('code') code: string): Promise<Record<string, unknown>> { return colorRes(await this.service.setColorActive(code, true)); }
}

@ApiTags('Master SKUs')
@ApiBearerAuth('JWT-auth')
@UseGuards(JwtAuthGuard, RolesGuard)
@Features('inventory', 'picking', 'packing', 'orders', 'order_groups', 'packaging_rules')
@Controller('master-skus')
export class MasterSkusController {
  constructor(private readonly service: MasterSkusService) {}

  @Get('unmapped-seller-skus') @Roles(UserRole.ADMIN, UserRole.STORE_OWNER)
  @ApiOperation({ summary: "SKU sàn đã đồng bộ về nhưng chưa nối SKU nội bộ (việc cần làm)." })
  unmapped(): ReturnType<MasterSkusService['listUnmappedSellerSkus']> { return this.service.listUnmappedSellerSkus(); }

  @Get('unpooled-stock') @Roles(UserRole.ADMIN, UserRole.STORE_OWNER)
  @ApiOperation({ summary: "Dòng tồn > 0 CHƯA tính theo SKU nội bộ: notMapped (cần nối) + mappedNotSynced (cần bấm đồng bộ)." })
  unpooled(): ReturnType<MasterSkusService['listUnpooledStock']> { return this.service.listUnpooledStock(); }

  @Post('sync-stock') @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: "Gắn nhãn/gộp tồn cho mọi liên kết SKU đã có.", description: "Chạy lại nhiều lần an toàn." })
  syncStock(@CurrentUser() user: AuthenticatedUser): ReturnType<MasterSkusService['syncStockForAllMappings']> { return this.service.syncStockForAllMappings(user.userId); }

  @Delete('mappings/:id') @Roles(UserRole.ADMIN) @ApiOperation({ summary: "Bỏ nối 1 SKU sàn.", description: "Bỏ liên kết CUỐI CÙNG của SKU nội bộ còn tồn gộp chung → 409 MAP_HAS_POOLED_STOCK. SKU nội bộ còn liên kết khác thì được bỏ (dòng tồn tự đổi sang mã sàn của liên kết còn lại), trừ khi SKU sàn này còn đơn chưa xử lý xong đang giữ hàng → 409 MAP_HAS_PENDING_ORDERS." })
  async deleteMapping(@Param('id') id: string): Promise<{ success: true }> { await this.service.deleteMapping(id); return { success: true }; }

  @Get() @Roles(...READERS)
  @ApiOperation({ summary: "Danh sách SKU nội bộ.", description: "?category_code&color_code&search&include_inactive&page&limit" })
  async list(
    @Query('category_code') categoryCode?: string, @Query('color_code') colorCode?: string, @Query('search') search?: string,
    @Query('include_inactive') inc?: string, @Query('page') page?: string, @Query('limit') limit?: string,
  ): Promise<{ items: Record<string, unknown>[]; total: number; page: number; limit: number }> {
    const p = Math.max(1, Number(page) || 1);
    const l = Math.min(100, Math.max(1, Number(limit) || 20));
    const { items, total } = await this.service.list({ categoryCode, colorCode, search, includeInactive: inc === 'true', page: p, limit: l });
    return { items: items.map(skuRes), total, page: p, limit: l };
  }

  @Get(':code') @Roles(...READERS)
  async get(@Param('code') code: string): Promise<Record<string, unknown>> { return skuRes(await this.service.get(code)); }

  @Post() @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: "Tạo SKU nội bộ: hệ thống tự ghép mã {danh mục}-{mẫu}-{màu}-{size}, VD ATHUN-005-DEN-M." })
  async create(@Body() dto: CreateMasterSkuDto, @CurrentUser() user: AuthenticatedUser): Promise<Record<string, unknown>> {
    return skuRes(await this.service.create(dto, user.userId));
  }

  @Patch(':code') @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: 'Sửa tên/giới tính/kích thước/dễ vỡ. KHÔNG sửa mã và danh mục-mẫu-màu-size (dùng Thay thế).' })
  async update(@Param('code') code: string, @Body() dto: UpdateMasterSkuDto): Promise<Record<string, unknown>> {
    return skuRes(await this.service.update(code, dto));
  }

  @Delete(':code') @Roles(UserRole.ADMIN) @ApiOperation({ summary: 'Vô hiệu hóa (chặn nếu còn SKU sàn nối vào).' })
  async deactivate(@Param('code') code: string): Promise<Record<string, unknown>> { return skuRes(await this.service.setActive(code, false)); }

  @Delete(':code/permanent') @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: "XOÁ HẲN SKU nội bộ tạo nhầm.", description: "Chỉ khi chưa từng dùng: không còn SKU sàn nối vào (MSKU_HAS_MAPPINGS), không nằm trên ô (MSKU_HAS_STOCK), chưa có nhập–xuất (MSKU_HAS_HISTORY)." })
  async purge(@Param('code') code: string): Promise<{ deleted: true; masterSku: string }> { return this.service.purge(code); }

  @Post(':code/reactivate') @Roles(UserRole.ADMIN)
  async reactivate(@Param('code') code: string): Promise<Record<string, unknown>> { return skuRes(await this.service.setActive(code, true)); }

  @Get(':code/replace-check') @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: 'Kiểm trước Thay thế SKU (cùng luật với POST replace): allowed + danh sách lý do chặn + SKU sàn đang nối.' })
  async replaceCheck(@Param('code') code: string, @Query() dto: ReplaceCheckQueryDto): Promise<Record<string, unknown>> {
    return { ...(await this.service.checkReplace(code, dto)) };
  }

  @Post(':code/replace') @Roles(UserRole.ADMIN)
  @ApiOperation({
    summary: 'THAY THẾ SKU đặt sai (chỉ khi CHƯA nối sàn): đổi danh mục / số mẫu, chuyển tồn + lô + giữ chỗ, khóa SKU cũ (replaced_by), 1 transaction.',
    description: 'Chặn: SKU đã tắt (MSKU_INACTIVE), đang nối sàn (MSKU_REPLACE_HAS_MAPPINGS), đổi màu/size (MSKU_REPLACE_COLOR_SIZE_LOCKED), không đổi gì (MSKU_REPLACE_SAME), size ngoài thang size (MSKU_SIZE_NOT_IN_SCALE), mã mới đã có (MSKU_ALREADY_EXISTS).',
  })
  async replace(@Param('code') code: string, @Body() dto: ReplaceMasterSkuDto, @CurrentUser() user: AuthenticatedUser): Promise<Record<string, unknown>> {
    const r = await this.service.replace(code, dto, user.userId);
    return { oldSku: skuRes(r.oldSku), newSku: skuRes(r.newSku), movedMappings: r.movedMappings };
  }

  @Get(':code/mappings') @Roles(...READERS)
  async listMappings(@Param('code') code: string): Promise<Record<string, unknown>[]> { return (await this.service.listMappings(code)).map(mapRes); }

  @Post(':code/mappings') @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: "Nối 1 SKU sàn (phải đã đồng bộ về) vào SKU nội bộ này." })
  async createMapping(@Param('code') code: string, @Body() dto: CreateMappingDto, @CurrentUser() user: AuthenticatedUser): Promise<Record<string, unknown>> {
    return mapRes(await this.service.createMapping(code, dto, user.userId));
  }
}
