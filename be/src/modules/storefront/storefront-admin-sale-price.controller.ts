import { Body, Controller, Get, Header, Put, UseGuards } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { UpdateSalePriceDto } from './dto/storefront-admin.dto';
import { StorefrontAdminGuard, StorefrontAdminOriginGuard } from './storefront-admin.guard';
import { StorefrontSalePriceService, type SalePriceSettings } from './storefront-sale-price.service';
import { NoFeatureGate } from '../role-permissions/feature-scope';

/** % lời chung của shop, dùng để gợi ý giá bán ở form sản phẩm. Đổi % không làm đổi giá bán nào. */
@ApiTags('Storefront Admin')
@NoFeatureGate('Admin website bán hàng, đăng nhập riêng')
@Controller('storefront/admin/sale-price')
@UseGuards(StorefrontAdminOriginGuard, StorefrontAdminGuard)
export class StorefrontAdminSalePriceController {
  constructor(private readonly salePrice: StorefrontSalePriceService) {}

  @Get() @Header('Cache-Control', 'no-store')
  settings(): Promise<SalePriceSettings> { return this.salePrice.settings(); }

  @Put() @Header('Cache-Control', 'no-store')
  update(@Body() dto: UpdateSalePriceDto): Promise<SalePriceSettings> { return this.salePrice.update(dto.markupPercent); }
}
