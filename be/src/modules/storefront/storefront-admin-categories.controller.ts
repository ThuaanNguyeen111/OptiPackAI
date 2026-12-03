import { Body, Controller, Delete, Get, Header, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { SaveAdminCategoryDto } from './dto/storefront-admin.dto';
import { StorefrontAdminGuard, StorefrontAdminOriginGuard } from './storefront-admin.guard';
import { StorefrontAdminService } from './storefront-admin.service';
import type { AdminCategory } from './storefront-admin.service';
import { NoFeatureGate } from '../role-permissions/feature-scope';
import { StoreCode } from './store-context';

/**
 * 22/10/2026 — CRUD danh mục hiển thị của website AURELLE. Mỗi danh mục có thể nối 1 danh mục
 * CẤP 2 của OptiPack (`skuCategoryCode`) — sản phẩm trong danh mục đó dùng đúng mã này làm phần
 * đầu SKU, nên cây danh mục website và mã kho OptiPack không lệch nhau. Xoá = ẩn (soft).
 */
@ApiTags('Storefront Admin')
@NoFeatureGate('Admin website AURELLE, đăng nhập riêng')
@Controller('storefront/admin/categories')
@UseGuards(StorefrontAdminOriginGuard, StorefrontAdminGuard)
export class StorefrontAdminCategoriesController {
  constructor(private readonly admin: StorefrontAdminService) {}
  @Get() @Header('Cache-Control', 'no-store')
  list(@StoreCode() store: string): Promise<AdminCategory[]> { return this.admin.listCategories(store); }
  @Post() @Header('Cache-Control', 'no-store')
  create(@StoreCode() store: string, @Body() dto: SaveAdminCategoryDto): Promise<AdminCategory> { return this.admin.saveCategory(store, dto); }
  @Patch(':id') @Header('Cache-Control', 'no-store')
  update(@StoreCode() store: string, @Param('id') id: string, @Body() dto: SaveAdminCategoryDto): Promise<AdminCategory> { return this.admin.saveCategory(store, dto, id); }
  @Delete(':id') @Header('Cache-Control', 'no-store')
  remove(@StoreCode() store: string, @Param('id') id: string): Promise<{ message: string }> { return this.admin.removeCategory(store, id); }
}
