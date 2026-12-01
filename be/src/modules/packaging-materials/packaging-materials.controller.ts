import { Body, Controller, Delete, Get, HttpStatus, Param, Patch, Post, Put, Query, UseGuards } from '@nestjs/common';
import { AppException } from '../../common/exceptions/app-exception';
import { OCR_STATUSES } from '../receipt-ocr/schemas/receipt-ocr-scan.schema';
import { PACKAGING_MATERIAL_ERROR_CODES } from './packaging-materials.errors';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { PackagingMaterialsService } from './packaging-materials.service';
import { PackagingMaterial, usableStock } from './schemas/packaging-material.schema';
import { CreatePackagingMaterialDto, InternalUseDto, PurchasePackagingDto, SetMaterialLookDto, SetMaterialModelDto, TransferPackagingDto, UpdatePackagingMaterialDto } from './dto/packaging-material.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../auth/interfaces/authenticated-request.interface';
import { UserRole } from '../../common/enums/user-role.enum';
import { toIntakeEvidenceResponse } from '../receipt-ocr/receipt-ocr.util';
import { Features } from '../role-permissions/feature-scope';

function toResponse(m: PackagingMaterial): Record<string, unknown> {
  return {
    code: m.code, name: m.name, kind: m.kind,
    lengthCm: m.length_cm, widthCm: m.width_cm, heightCm: m.height_cm, matchMaterialType: m.match_material_type,
    unitCostVnd: m.unit_cost_vnd, reusable: m.reusable, maxReuseCycles: m.max_reuse_cycles,
    qtyNew: m.qty_new, qtyReused: m.qty_reused, qtyInternal: m.qty_internal, isActive: m.is_active,
    // 08/11/2026 — ngưỡng + trạng thái tồn (tồn dùng được = mới + tái sử dụng), cùng cách ghi với /packaging/boxes.
    reorderLevel: m.reorder_level,
    modelId: m.model_id ? m.model_id.toString() : null,
    stockStatus: stockStatusOf(usableStock(m), m.reorder_level),
  };
}

function stockStatusOf(stock: number, reorderLevel: number): 'in_stock' | 'low_stock' | 'out_of_stock' {
  if (stock <= 0) return 'out_of_stock';
  return stock <= reorderLevel ? 'low_stock' : 'in_stock';
}

const READERS = [UserRole.ADMIN, UserRole.STORE_OWNER, UserRole.WAREHOUSE_STAFF, UserRole.PACKAGING_STAFF];

/** G4 (27/09/2026) — vật liệu đóng gói + tái sử dụng. */
@ApiTags('Packaging Materials')
@ApiBearerAuth('JWT-auth')
@UseGuards(JwtAuthGuard, RolesGuard)
@Features('packaging_materials', 'packaging_rules', 'packing', 'picking', 'inventory')
@Controller('packaging-materials')
export class PackagingMaterialsController {
  constructor(private readonly service: PackagingMaterialsService) {}

  @Get()
  @Roles(...READERS)
  @ApiOperation({
    summary: 'Danh mục vật liệu kèm tồn MỚI / TÁI SỬ DỤNG. ?include_inactive=true',
    description: 'AOFP-373: ?warehouse_id= → tồn tại kho đó; không gửi → tổng mọi kho.',
  })
  async list(@Query('include_inactive') inc?: string, @Query('warehouse_id') warehouseId?: string): Promise<Record<string, unknown>[]> {
    const rows = warehouseId ? await this.service.listAt(warehouseId, inc === 'true') : await this.service.list(inc === 'true');
    return rows.map(toResponse);
  }

  @Get('models')
  @Roles(...READERS)
  @ApiOperation({ summary: 'Mã vật tư → mô hình 3D đang gắn (chỉ vật tư có gắn). Màn hướng dẫn đóng gói dùng để vẽ thùng / túi / vật liệu chống sốc.' })
  modelMap(): ReturnType<PackagingMaterialsService['modelMap']> {
    return this.service.modelMap();
  }

  @Get('looks')
  @Roles(...READERS)
  @ApiOperation({ summary: 'Cấu hình hình 3D đã lưu theo mã vật tư (màu, gập, chuyển động, tốc độ). Mã không có = mặc định.' })
  looks(): ReturnType<PackagingMaterialsService['looks']> {
    return this.service.looks();
  }

  @Put(':code/look')
  @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: 'Admin lưu cấu hình hình 3D cho mã thùng / túi niêm phong / chống sốc / túi zip.' })
  setLook(@Param('code') code: string, @Body() dto: SetMaterialLookDto): ReturnType<PackagingMaterialsService['setLook']> {
    return this.service.setLook(code, dto);
  }

  @Put(':code/model')
  @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: 'Admin gắn mô hình 3D trong thư viện cho vật tư; model_id = null để về hình mặc định.' })
  async setModel(@Param('code') code: string, @Body() dto: SetMaterialModelDto): Promise<Record<string, unknown>> {
    return toResponse(await this.service.setModel(code, dto.model_id));
  }

  @Get('savings')
  @Roles(UserRole.ADMIN, UserRole.STORE_OWNER)
  @ApiOperation({ summary: 'Tổng tiền tiết kiệm nhờ tái sử dụng + tỷ lệ dùng lại (cho Dashboard).' })
  savings(): ReturnType<PackagingMaterialsService['savingsSummary']> {
    return this.service.savingsSummary();
  }

  @Get('movements')
  @Roles(...READERS)
  @ApiOperation({ summary: "Sổ cái vật liệu (mới -> cũ).", description: "?material_code=BOX-M&limit=100. ?ocr_status=mismatch = chỉ lần mua lệch số với phiếu NCC." })
  async movements(
    @Query('material_code') code?: string,
    @Query('limit') limit?: string,
    @Query('ocr_status') ocrStatus?: string,
  ): Promise<Record<string, unknown>[]> {
    const status = OCR_STATUSES.find((s) => s === ocrStatus);
    if (ocrStatus !== undefined && !status) {
      throw new AppException(PACKAGING_MATERIAL_ERROR_CODES.INVALID_QUERY, `ocr_status chỉ nhận ${OCR_STATUSES.join(' | ')}.`, HttpStatus.BAD_REQUEST);
    }
    return (await this.service.listMovements(code, Number(limit) || 100, status)).map((m) => ({
      materialCode: m.material_code, condition: m.condition, type: m.type, delta: m.delta, savingVnd: m.saving_vnd, followedRecommendation: m.followed_recommendation,
      refType: m.ref_type, refId: m.ref_id, note: m.note, actorId: m.actor_id, createdAt: m.created_at,
      warehouseId: m.warehouse_id ? String(m.warehouse_id) : null,
      ...toIntakeEvidenceResponse(m),
    }));
  }

  @Get(':code/stock')
  @Roles(...READERS)
  @ApiOperation({ summary: 'AOFP-373 — tồn 1 vật tư ở từng kho (mới / tái sử dụng / nội bộ).' })
  async stockByWarehouse(@Param('code') code: string): Promise<Record<string, unknown>[]> {
    return (await this.service.stockByWarehouse(code)).map((r) => ({
      warehouseId: r.warehouseId, warehouseCode: r.warehouseCode, warehouseName: r.warehouseName,
      qtyNew: r.counts.qty_new, qtyReused: r.counts.qty_reused, qtyInternal: r.counts.qty_internal,
    }));
  }

  @Post(':code/transfer')
  @Roles(UserRole.ADMIN, UserRole.WAREHOUSE_STAFF)
  @ApiOperation({ summary: 'AOFP-373 — chuyển vật tư giữa 2 kho (ghi 2 dòng sổ, tổng tồn không đổi).' })
  async transfer(@Param('code') code: string, @Body() dto: TransferPackagingDto, @CurrentUser() user: AuthenticatedUser): Promise<Record<string, unknown>> {
    const r = await this.service.transfer(code, dto, user.userId);
    return {
      from: { warehouseId: dto.from_warehouse_id, qtyNew: r.from.qty_new, qtyReused: r.from.qty_reused, qtyInternal: r.from.qty_internal },
      to: { warehouseId: dto.to_warehouse_id, qtyNew: r.to.qty_new, qtyReused: r.to.qty_reused, qtyInternal: r.to.qty_internal },
    };
  }

  @Get(':code')
  @Roles(...READERS)
  async get(@Param('code') code: string): Promise<Record<string, unknown>> {
    return toResponse(await this.service.get(code));
  }

  @Post()
  @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: 'Khai vật liệu. Thùng: đủ 3 cạnh (khớp gợi ý đóng gói). Đệm: match_material_type.' })
  async create(@Body() dto: CreatePackagingMaterialDto): Promise<Record<string, unknown>> {
    return toResponse(await this.service.create(dto));
  }

  @Patch(':code')
  @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: 'Sửa tên / đơn giá / tái sử dụng / số lần tối đa / ngưỡng cảnh báo. KHÔNG sửa mã, loại, kích thước.' })
  async update(@Param('code') code: string, @Body() dto: UpdatePackagingMaterialDto): Promise<Record<string, unknown>> {
    return toResponse(await this.service.update(code, dto));
  }

  @Delete(':code')
  @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: 'Vô hiệu hóa (chặn nếu còn tồn).' })
  async deactivate(@Param('code') code: string): Promise<Record<string, unknown>> {
    return toResponse(await this.service.setActive(code, false));
  }

  @Post(':code/reactivate')
  @Roles(UserRole.ADMIN)
  async reactivate(@Param('code') code: string): Promise<Record<string, unknown>> {
    return toResponse(await this.service.setActive(code, true));
  }

  @Post(':code/purchase')
  @Roles(UserRole.ADMIN, UserRole.WAREHOUSE_STAFF)
  @ApiOperation({ summary: 'Nhập vật liệu MỚI (ghi sổ cái).' })
  async purchase(@Param('code') code: string, @Body() dto: PurchasePackagingDto, @CurrentUser() user: AuthenticatedUser): Promise<Record<string, unknown>> {
    return toResponse(await this.service.purchase(code, dto, user.userId));
  }

  @Post(':code/internal-use')
  @Roles(UserRole.ADMIN, UserRole.WAREHOUSE_STAFF)
  @ApiOperation({ summary: 'Xuất vật liệu hạng B để dùng nội bộ (ghi sổ cái kèm mục đích).' })
  async internalUse(@Param('code') code: string, @Body() dto: InternalUseDto, @CurrentUser() user: AuthenticatedUser): Promise<Record<string, unknown>> {
    return toResponse(await this.service.internalUse(code, dto, user.userId));
  }
}
