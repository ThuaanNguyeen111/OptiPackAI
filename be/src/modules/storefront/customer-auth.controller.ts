import { Body, Controller, Get, HttpCode, HttpStatus, Post, Req, Res, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import type { Response } from 'express';
import { CustomerAuthService } from './customer-auth.service';
import { CustomerChangePasswordDto, CustomerForgotPasswordDto, CustomerResetPasswordDto, LoginCustomerDto, RegisterCustomerDto } from './dto/storefront.dto';
import { CustomerJwtGuard } from './customer-jwt.guard';
import { NoFeatureGate } from '../role-permissions/feature-scope';

import { customerCookieName, StoreCode } from './store-context';

type CustomerRequest = Request & { user: { customerId: string } };

@ApiTags('Customer Auth')
@NoFeatureGate('Khách AURELLE, không dùng tài khoản nhân viên')
@Controller('customer-auth')
export class CustomerAuthController {
  constructor(private readonly auth: CustomerAuthService) {}
  @Post('register') async register(@StoreCode() store: string, @Body() dto: RegisterCustomerDto, @Res({ passthrough: true }) response: Response) { const result = await this.auth.register(dto); this.setCookie(response, store, result.access_token); return { customer: result.customer }; }
  @Post('login') async login(@StoreCode() store: string, @Body() dto: LoginCustomerDto, @Res({ passthrough: true }) response: Response) { const result = await this.auth.login(dto); this.setCookie(response, store, result.access_token); return { customer: result.customer }; }
  @Get('me') @UseGuards(CustomerJwtGuard) async me(@Req() request: CustomerRequest) { return { customer: await this.auth.profileById(request.user.customerId) }; }
  @Post('logout') logout(@StoreCode() store: string, @Res({ passthrough: true }) response: Response) { response.clearCookie(customerCookieName(store), { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/' }); return { message: 'Đã đăng xuất' }; }
  // 16/12/2026 — quên / đặt lại / đổi mật khẩu (như OptiPack: quên mật khẩu tối đa 3 lần/phút).
  @Post('forgot-password') @Throttle({ default: { limit: 3, ttl: 60000 } }) @HttpCode(HttpStatus.OK)
  async forgotPassword(@Body() dto: CustomerForgotPasswordDto) { return this.auth.forgotPassword(dto.email); }
  @Post('reset-password') @HttpCode(HttpStatus.OK)
  async resetPassword(@Body() dto: CustomerResetPasswordDto) { return this.auth.resetPassword(dto.token, dto.new_password); }
  @Post('change-password') @UseGuards(CustomerJwtGuard) @HttpCode(HttpStatus.OK)
  async changePassword(@StoreCode() store: string, @Req() request: CustomerRequest, @Body() dto: CustomerChangePasswordDto, @Res({ passthrough: true }) response: Response) {
    const result = await this.auth.changePassword(request.user.customerId, dto.current_password, dto.new_password);
    this.setCookie(response, store, result.access_token);
    return { message: 'Đổi mật khẩu thành công. Mọi phiên đăng nhập khác đã bị đăng xuất.' };
  }
  private setCookie(response: Response, store: string, token: string) { response.cookie(customerCookieName(store), token, { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', maxAge: 30 * 24 * 60 * 60 * 1000 /* 21/12/2026 — 30 ngày, khớp hạn token */, path: '/' }); }
}
