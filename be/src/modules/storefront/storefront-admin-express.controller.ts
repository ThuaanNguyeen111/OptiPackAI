import { Body, Controller, Delete, Get, Header, Put, Query, UseGuards } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { UpdateExpressWardsDto } from './dto/storefront.dto';
import { StorefrontAdminGuard, StorefrontAdminOriginGuard } from './storefront-admin.guard';
import { StorefrontExpressService, type ExpressOrderRow } from './storefront-express.service';
import { NoFeatureGate } from '../role-permissions/feature-scope';
import { StoreCode } from './store-context';

/** 29/10/2026 — Admin AURELLE: phường được giao hỏa tốc + theo dõi đơn hỏa tốc (nhãn "Trễ"). */
@ApiTags('Storefront Admin')
@NoFeatureGate('Admin website AURELLE, đăng nhập riêng')
@Controller('storefront/admin/express')
@UseGuards(StorefrontAdminOriginGuard, StorefrontAdminGuard)
export class StorefrontAdminExpressController {
  constructor(private readonly express: StorefrontExpressService) {}

  @Get('wards') @Header('Cache-Control', 'no-store')
  wards(@StoreCode() store: string): Promise<{ wards: string[]; isDefault: boolean }> { return this.express.wards(store); }

  @Put('wards') @Header('Cache-Control', 'no-store')
  updateWards(@StoreCode() store: string, @Body() dto: UpdateExpressWardsDto): Promise<{ wards: string[]; isDefault: boolean }> { return this.express.updateWards(store, dto.wards); }

  @Delete('wards') @Header('Cache-Control', 'no-store')
  resetWards(@StoreCode() store: string): Promise<{ wards: string[]; isDefault: boolean }> { return this.express.resetWards(store); }

  @Get('orders') @Header('Cache-Control', 'no-store')
  orders(@StoreCode() store: string, @Query('days') days?: string): Promise<ExpressOrderRow[]> { return this.express.listExpressOrders(store, Number(days) || 7); }
}
