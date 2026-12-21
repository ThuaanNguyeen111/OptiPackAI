import { Injectable, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { DEFAULT_STORE_CODE } from './store-context';

// 21/12/2026 — Thuận chốt giữ đăng nhập Admin web bán hàng 30 ngày (trước 8 giờ).
export const ADMIN_SESSION_MS = 30 * 24 * 60 * 60 * 1000;

@Injectable()
export class StorefrontAdminAuthService {
  constructor(private readonly config: ConfigService, private readonly jwt: JwtService) {}

  /**
   * AURELLE: STOREFRONT_ADMIN_EMAIL / _PASSWORD_HASH / _JWT_SECRET (như cũ).
   * Shop khác (AOFP-392): cùng tên biến + hậu tố mã shop viết hoa, VD STOREFRONT_ADMIN_EMAIL_SHOP2.
   */
  private credentials(store: string): { email: string; hash: string; secret: string } {
    const env = (name: string) => this.config.get<string>(`${name}_${store.toUpperCase().replace(/-/g, '_')}`);
    const aurelle = store === DEFAULT_STORE_CODE;
    const email = (aurelle ? this.config.get<string>('storefront.admin.email') : env('STOREFRONT_ADMIN_EMAIL'))?.trim().toLowerCase();
    const hash = aurelle ? this.config.get<string>('storefront.admin.passwordHash') : env('STOREFRONT_ADMIN_PASSWORD_HASH');
    const secret = aurelle ? this.config.get<string>('storefront.admin.jwtSecret') : env('STOREFRONT_ADMIN_JWT_SECRET');
    if (!email || !hash || !secret || secret.length < 32) {
      throw new ServiceUnavailableException('Chưa cấu hình tài khoản quản trị storefront');
    }
    return { email, hash, secret };
  }

  async login(store: string, email: string, password: string): Promise<{ email: string; token: string }> {
    const credentials = this.credentials(store);
    const matches = await bcrypt.compare(password, credentials.hash);
    if (!matches || email.trim().toLowerCase() !== credentials.email) {
      throw new UnauthorizedException('Email hoặc mật khẩu không đúng');
    }
    return {
      email: credentials.email,
      token: this.jwt.sign(
        { sub: credentials.email, type: 'storefront-admin', store },
        { secret: credentials.secret, algorithm: 'HS256', expiresIn: '30d', audience: 'storefront-admin' },
      ),
    };
  }

  verify(store: string, token: string): { email: string; storeCode: string } {
    const credentials = this.credentials(store);
    try {
      const payload = this.jwt.verify<{ sub: string; type: string; store?: string }>(token, {
        secret: credentials.secret, algorithms: ['HS256'], audience: 'storefront-admin',
      });
      // Token cũ không có `store` = AURELLE.
      if (payload.type !== 'storefront-admin' || payload.sub !== credentials.email || (payload.store ?? DEFAULT_STORE_CODE) !== store) {
        throw new Error('Invalid admin session');
      }
      return { email: credentials.email, storeCode: store };
    } catch {
      throw new UnauthorizedException('Vui lòng đăng nhập quản trị');
    }
  }
}
