import { Body, Controller, Delete, Get, Header, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { SaveAdminProductDto } from './dto/storefront-admin.dto';
import { StorefrontAdminGuard, StorefrontAdminOriginGuard } from './storefront-admin.guard';
import { StorefrontAdminService } from './storefront-admin.service';
import type { AdminCatalogProduct, SkuOptions } from './storefront-admin.service';
import { NoFeatureGate } from '../role-permissions/feature-scope';
import { StoreCode } from './store-context';

@ApiTags('Storefront Admin')
@NoFeatureGate('Admin website AURELLE, đăng nhập riêng')
@Controller('storefront/admin/products')
@UseGuards(StorefrontAdminOriginGuard, StorefrontAdminGuard)
export class StorefrontAdminController {
  constructor(private readonly products: StorefrontAdminService) {}
  @Get() @Header('Cache-Control', 'no-store')
  list(@StoreCode() store: string): Promise<AdminCatalogProduct[]> { return this.products.list(store); }
  /** 22/10/2026 — danh mục cấp 2 (kèm thang size) + màu của OptiPack để ghép SKU theo quy tắc. Khai TRƯỚC ':id'. */
  @Get('sku-options') @Header('Cache-Control', 'no-store')
  skuOptions(): Promise<SkuOptions> { return this.products.skuOptions(); }
  @Get(':id') @Header('Cache-Control', 'no-store')
  findOne(@StoreCode() store: string, @Param('id') id: string): Promise<AdminCatalogProduct> { return this.products.findOne(store, id); }
  @Post() @Header('Cache-Control', 'no-store')
  create(@StoreCode() store: string, @Body() dto: SaveAdminProductDto): Promise<AdminCatalogProduct> { return this.products.save(store, dto); }
  @Patch(':id') @Header('Cache-Control', 'no-store')
  update(@StoreCode() store: string, @Param('id') id: string, @Body() dto: SaveAdminProductDto): Promise<AdminCatalogProduct> { return this.products.save(store, dto, id); }
  @Delete(':id') @Header('Cache-Control', 'no-store')
  remove(@StoreCode() store: string, @Param('id') id: string): Promise<{ message: string }> { return this.products.remove(store, id); }
}
