import { Body, Controller, Delete, Get, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { CatalogService } from './catalog.service';
import { StorefrontOrdersService } from './storefront-orders.service';
import { AddCartItemDto, CancelOrderDto, CheckoutDto, CreateStorefrontReturnDto, DeliveryOptionsQueryDto, SyncCartDto } from './dto/storefront.dto';
import { StorefrontExpressService } from './storefront-express.service';
import { StorefrontReturnsService } from './storefront-returns.service';
import { CustomerJwtGuard } from './customer-jwt.guard';
import { StorefrontCartService } from './storefront-cart.service';
import { NoFeatureGate } from '../role-permissions/feature-scope';
import { StoreCode } from './store-context';

type CustomerRequest = Request & { user: { customerId: string; storeCode: string } };
@ApiTags('Storefront')
@NoFeatureGate('Khách AURELLE, không dùng tài khoản nhân viên')
@Controller('storefront')
export class StorefrontController {
  constructor(
    private readonly catalog: CatalogService,
    private readonly orders: StorefrontOrdersService,
    private readonly cart: StorefrontCartService,
    private readonly returns: StorefrontReturnsService,
    private readonly configService: ConfigService,
    private readonly express: StorefrontExpressService,
  ) {}
  @Get('settings') settings() {
    return {
      store_name: this.configService.get<string>('storefront.name', 'AURELLE'),
    };
  }
  @Get('categories') categories(@StoreCode() store: string) { return this.catalog.categories(store); }
  /** 29/10/2026 — các cách giao (tiêu chuẩn / hỏa tốc) + phí cho địa chỉ và giá trị giỏ; hỏa tốc kèm lý do nếu không chọn được. */
  @Get('delivery-options') deliveryOptions(@StoreCode() store: string, @Query() query: DeliveryOptionsQueryDto) { return this.express.options(store, query); }
  @Get('products') products(@StoreCode() store: string) { return this.catalog.list(store); }
  @Get('products/:slug') product(@StoreCode() store: string, @Param('slug') slug: string) { return this.catalog.findBySlug(store, slug); }
  @Get('cart') @UseGuards(CustomerJwtGuard) getCart(@Req() req: CustomerRequest) { return this.cart.get(req.user.customerId); }
  @Post('cart/items') @UseGuards(CustomerJwtGuard) addCartItem(@Req() req: CustomerRequest, @Body() dto: AddCartItemDto) { return this.cart.add(req.user.storeCode, req.user.customerId, dto); }
  @Patch('cart/items/:variantId') @UseGuards(CustomerJwtGuard) updateCartItem(@Req() req: CustomerRequest, @Param('variantId') variantId: string, @Body() dto: AddCartItemDto) { return this.cart.update(req.user.storeCode, req.user.customerId, variantId, dto.quantity); }
  @Delete('cart/items/:variantId') @UseGuards(CustomerJwtGuard) removeCartItem(@Req() req: CustomerRequest, @Param('variantId') variantId: string) { return this.cart.remove(req.user.customerId, variantId); }
  @Delete('cart') @UseGuards(CustomerJwtGuard) clearCart(@Req() req: CustomerRequest) { return this.cart.clear(req.user.customerId); }
  @Post('cart/sync') @UseGuards(CustomerJwtGuard) syncCart(@Req() req: CustomerRequest, @Body() dto: SyncCartDto) { return this.cart.sync(req.user.storeCode, req.user.customerId, dto); }
  @Post('orders/checkout') @UseGuards(CustomerJwtGuard) checkout(@Req() req: CustomerRequest, @Body() dto: CheckoutDto) { return this.orders.checkout(req.user.storeCode, req.user.customerId, dto); }
  @Get('orders') @UseGuards(CustomerJwtGuard) listOrders(@Req() req: CustomerRequest) { return this.orders.list(req.user.customerId); }
  // 27/11/2026 — khách đồng ý nhận phần có sẵn khi kho giao thiếu (không đồng ý thì dùng orders/:id/cancel).
  @Post('orders/:id/short-ship/accept') @UseGuards(CustomerJwtGuard) acceptShortShipment(@Req() req: CustomerRequest, @Param('id') id: string) { return this.orders.acceptShortShipment(req.user.customerId, id); }
  @Post('orders/:id/cancel') @UseGuards(CustomerJwtGuard) cancelOrder(@Req() req: CustomerRequest, @Param('id') id: string, @Body() dto: CancelOrderDto) { return this.orders.cancel(req.user.customerId, id, dto.reason); }
  @Post('orders/:id/returns') @UseGuards(CustomerJwtGuard) createReturn(@Req() req: CustomerRequest, @Param('id') id: string, @Body() dto: CreateStorefrontReturnDto) { return this.returns.create(req.user.customerId, id, dto); }
  @Get('returns') @UseGuards(CustomerJwtGuard) listReturns(@Req() req: CustomerRequest) { return this.returns.list(req.user.customerId); }
  @Post('returns/:id/cancel') @UseGuards(CustomerJwtGuard) cancelReturn(@Req() req: CustomerRequest, @Param('id') id: string) { return this.returns.cancel(req.user.customerId, id); }
  @Get('orders/:id/exchange-options') @UseGuards(CustomerJwtGuard) exchangeOptions(@Req() req: CustomerRequest, @Param('id') id: string) { return this.returns.exchangeOptions(req.user.customerId, id); }
  @Get('returns/:id') @UseGuards(CustomerJwtGuard) returnDetail(@Req() req: CustomerRequest, @Param('id') id: string) { return this.returns.findOne(req.user.customerId, id); }
  @Get('orders/:id') @UseGuards(CustomerJwtGuard) order(@Req() req: CustomerRequest, @Param('id') id: string) { return this.orders.findOne(req.user.customerId, id); }
}
