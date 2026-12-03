import { Body, Controller, Get, HttpCode, Post, Req, Res, UseGuards } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { CookieOptions, Response } from 'express';
import { LoginCustomerDto } from './dto/storefront.dto';
import { ADMIN_SESSION_MS, StorefrontAdminAuthService } from './storefront-admin-auth.service';
import { adminCookieName, StoreCode } from './store-context';
import { StorefrontAdminGuard, StorefrontAdminOriginGuard } from './storefront-admin.guard';
import type { AdminRequest } from './storefront-admin.guard';
import { NoFeatureGate } from '../role-permissions/feature-scope';

@ApiTags('Storefront Admin')
@NoFeatureGate('Admin website AURELLE, đăng nhập riêng')
@Controller('storefront/admin/auth')
@UseGuards(StorefrontAdminOriginGuard)
export class StorefrontAdminAuthController {
  constructor(private readonly auth: StorefrontAdminAuthService, private readonly config: ConfigService) {}

  private cookieOptions(): CookieOptions {
    return { httpOnly: true, secure: this.config.get<string>('NODE_ENV') === 'production', sameSite: 'lax', path: '/storefront/admin' };
  }

  @Post('login') @HttpCode(200) @Throttle({ default: { limit: 5, ttl: 60000 } })
  async login(@StoreCode() store: string, @Body() dto: LoginCustomerDto, @Res({ passthrough: true }) response: Response): Promise<{ email: string }> {
    const result = await this.auth.login(store, dto.email, dto.password);
    response.cookie(adminCookieName(store), result.token, { ...this.cookieOptions(), maxAge: ADMIN_SESSION_MS });
    response.setHeader('Cache-Control', 'no-store');
    return { email: result.email };
  }

  @Get('me') @UseGuards(StorefrontAdminGuard)
  me(@Req() request: AdminRequest, @Res({ passthrough: true }) response: Response): { email: string } {
    response.setHeader('Cache-Control', 'no-store');
    return { email: request.admin.email };
  }

  @Post('logout') @HttpCode(200)
  logout(@StoreCode() store: string, @Res({ passthrough: true }) response: Response): { message: string } {
    response.clearCookie(adminCookieName(store), this.cookieOptions());
    return { message: 'Đã đăng xuất' };
  }
}
