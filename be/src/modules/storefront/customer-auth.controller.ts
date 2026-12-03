import { Body, Controller, Get, Post, Req, Res, UseGuards } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import type { Response } from 'express';
import { CustomerAuthService } from './customer-auth.service';
import { LoginCustomerDto, RegisterCustomerDto } from './dto/storefront.dto';
import { CustomerJwtGuard } from './customer-jwt.guard';
import { NoFeatureGate } from '../role-permissions/feature-scope';

import { customerCookieName, StoreCode } from './store-context';

type CustomerRequest = Request & { user: { customerId: string; storeCode: string } };

@ApiTags('Customer Auth')
@NoFeatureGate('Khách AURELLE, không dùng tài khoản nhân viên')
@Controller('customer-auth')
export class CustomerAuthController {
  constructor(private readonly auth: CustomerAuthService) {}
  @Post('register') async register(@StoreCode() store: string, @Body() dto: RegisterCustomerDto, @Res({ passthrough: true }) response: Response) { const result = await this.auth.register(store, dto); this.setCookie(response, store, result.access_token); return { customer: result.customer }; }
  @Post('login') async login(@StoreCode() store: string, @Body() dto: LoginCustomerDto, @Res({ passthrough: true }) response: Response) { const result = await this.auth.login(store, dto); this.setCookie(response, store, result.access_token); return { customer: result.customer }; }
  @Get('me') @UseGuards(CustomerJwtGuard) async me(@Req() request: CustomerRequest) { return { customer: await this.auth.profileById(request.user.storeCode, request.user.customerId) }; }
  @Post('logout') logout(@StoreCode() store: string, @Res({ passthrough: true }) response: Response) { response.clearCookie(customerCookieName(store), { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/' }); return { message: 'Đã đăng xuất' }; }
  private setCookie(response: Response, store: string, token: string) { response.cookie(customerCookieName(store), token, { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', maxAge: 7 * 24 * 60 * 60 * 1000, path: '/' }); }
}
