import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import { StorefrontAdminAuthService } from './storefront-admin-auth.service';
import { adminCookieName, readCookie, requireStoreCode } from './store-context';

export type AdminRequest = Request & { admin: { email: string; storeCode: string } };

@Injectable()
export class StorefrontAdminOriginGuard implements CanActivate {
  constructor(private readonly config: ConfigService) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();
    if (['GET', 'HEAD', 'OPTIONS'].includes(request.method)) return true;
    const origins = (this.config.get<string>('CORS_ORIGIN') ?? 'http://localhost:5173')
      .split(',').map((origin) => origin.trim()).filter(Boolean);
    if (this.config.get<string>('NODE_ENV') !== 'production') origins.push('http://localhost:3001', 'http://localhost:3002');
    if (!request.headers.origin || !origins.includes(request.headers.origin)) {
      throw new ForbiddenException('Nguồn yêu cầu không được phép');
    }
    return true;
  }
}

@Injectable()
export class StorefrontAdminGuard implements CanActivate {
  constructor(private readonly auth: StorefrontAdminAuthService) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<AdminRequest>();
    const store = requireStoreCode(request);
    const token = readCookie(request.headers.cookie, adminCookieName(store));
    if (!token) throw new UnauthorizedException('Vui lòng đăng nhập quản trị');
    request.admin = this.auth.verify(store, token);
    return true;
  }
}
