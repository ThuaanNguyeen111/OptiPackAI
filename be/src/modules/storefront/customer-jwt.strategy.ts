import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { requireEnv } from '../../common/utils/env.util';
import type { Request } from 'express';
import { CustomerAuthService } from './customer-auth.service';
import { customerCookieName, DEFAULT_STORE_CODE, readCookie, storeCodeOf } from './store-context';

/** Cookie của đúng shop đang gọi (mỗi shop một tên cookie — store-context.ts). */
function cookieExtractor(request: Request): string | null {
  const store = storeCodeOf(request);
  return store ? readCookie(request.headers.cookie, customerCookieName(store)) : null;
}

@Injectable()
export class CustomerJwtStrategy extends PassportStrategy(Strategy, 'customer-jwt') {
  constructor(config: ConfigService, private readonly auth: CustomerAuthService) { super({ jwtFromRequest: ExtractJwt.fromExtractors([cookieExtractor, ExtractJwt.fromAuthHeaderAsBearerToken()]), ignoreExpiration: false, secretOrKey: requireEnv(config.get<string>('jwt.accessSecret'), 'JWT_ACCESS_SECRET'), algorithms: ['HS256'] as const, passReqToCallback: true }); }
  async validate(request: Request, payload: { sub: string; email: string; type: string; store?: string }) {
    if (payload.type !== 'customer') throw new UnauthorizedException();
    // Token cũ (trước AOFP-392) không có `store` = AURELLE. Token shop này không dùng được ở shop khác.
    const store = storeCodeOf(request);
    if (!store || (payload.store ?? DEFAULT_STORE_CODE) !== store) throw new UnauthorizedException();
    const customer = await this.auth.findById(store, payload.sub);
    return { customerId: customer.id, email: customer.email, storeCode: store };
  }
}
