import { ExecutionContext, ForbiddenException, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { StorefrontAdminAuthService } from './storefront-admin-auth.service';
import { StorefrontAdminGuard, StorefrontAdminOriginGuard } from './storefront-admin.guard';

const secret = 'test-admin-secret-at-least-32-characters';
const email = 'admin@example.com';

function context(request: object): ExecutionContext {
  return { switchToHttp: () => ({ getRequest: () => request }) } as ExecutionContext;
}

describe('storefront admin authentication', () => {
  const jwt = new JwtService();
  let auth: StorefrontAdminAuthService;

  beforeAll(async () => {
    auth = new StorefrontAdminAuthService(new ConfigService({ storefront: { admin: {
      email, passwordHash: await bcrypt.hash('admin-password', 4), jwtSecret: secret,
    } } }), jwt);
  });

  it('logs in with the configured account and verifies its session', async () => {
    const result = await auth.login('aurelle', ' ADMIN@example.com ', 'admin-password');
    expect(auth.verify('aurelle', result.token)).toEqual({ email, storeCode: 'aurelle' });
  });

  it('rejects incorrect passwords and emails', async () => {
    await expect(auth.login('aurelle', email, 'wrong')).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(auth.login('aurelle', 'customer@example.com', 'admin-password')).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('does not enable login without explicit configuration', async () => {
    const disabled = new StorefrontAdminAuthService(new ConfigService(), jwt);
    await expect(disabled.login('aurelle', email, 'anything')).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('rejects expired, tampered, customer, and internal user tokens', () => {
    for (const type of ['customer', 'user']) {
      const token = jwt.sign({ sub: email, type }, { secret, audience: 'storefront-admin' });
      expect(() => auth.verify('aurelle', token)).toThrow(UnauthorizedException);
    }
    const expired = jwt.sign({ sub: email, type: 'storefront-admin' }, { secret, audience: 'storefront-admin', expiresIn: -1 });
    const foreign = jwt.sign({ sub: email, type: 'storefront-admin' }, { secret: 'different-secret', audience: 'storefront-admin' });
    expect(() => auth.verify('aurelle', expired)).toThrow(UnauthorizedException);
    expect(() => auth.verify('aurelle', foreign)).toThrow(UnauthorizedException);
  });

  it('requires the dedicated admin cookie', async () => {
    const guard = new StorefrontAdminGuard(auth);
    const result = await auth.login('aurelle', email, 'admin-password');
    expect(() => guard.canActivate(context({ headers: {} }))).toThrow(UnauthorizedException);
    expect(() => guard.canActivate(context({ headers: { cookie: `storefront_access_token=${result.token}` } }))).toThrow(UnauthorizedException);
    expect(guard.canActivate(context({ headers: { cookie: `storefront_admin_access_token=${result.token}` } }))).toBe(true);
  });

  // AOFP-392 — mỗi shop một tài khoản và một cookie; phiên shop này không dùng được ở shop kia.
  it('scopes admin accounts and cookies per store', async () => {
    const env = { STOREFRONT_ADMIN_EMAIL_SHOP2: 'boss@shop2.vn', STOREFRONT_ADMIN_PASSWORD_HASH_SHOP2: await bcrypt.hash('shop2-password', 4), STOREFRONT_ADMIN_JWT_SECRET_SHOP2: 'shop2-secret-at-least-32-characters-long' };
    const multi = new StorefrontAdminAuthService(new ConfigService({ ...env, storefront: { admin: { email, passwordHash: await bcrypt.hash('admin-password', 4), jwtSecret: secret } } }), jwt);
    const shop2 = await multi.login('shop2', 'boss@shop2.vn', 'shop2-password');
    expect(multi.verify('shop2', shop2.token)).toEqual({ email: 'boss@shop2.vn', storeCode: 'shop2' });
    await expect(multi.login('shop2', email, 'admin-password')).rejects.toBeInstanceOf(UnauthorizedException);
    const aurelle = await multi.login('aurelle', email, 'admin-password');
    expect(() => multi.verify('shop2', aurelle.token)).toThrow(UnauthorizedException);
    // Token AURELLE ký đúng secret shop 2 nhưng mang store khác vẫn bị từ chối.
    const forged = jwt.sign({ sub: 'boss@shop2.vn', type: 'storefront-admin', store: 'aurelle' }, { secret: env.STOREFRONT_ADMIN_JWT_SECRET_SHOP2, audience: 'storefront-admin' });
    expect(() => multi.verify('shop2', forged)).toThrow(UnauthorizedException);

    process.env.STOREFRONT_STORE_CODES = 'shop2';
    try {
      const guard = new StorefrontAdminGuard(multi);
      const headers = (cookie: string) => ({ headers: { 'x-store-code': 'shop2', cookie } });
      expect(guard.canActivate(context(headers(`storefront_admin_access_token_shop2=${shop2.token}`)))).toBe(true);
      expect(() => guard.canActivate(context(headers(`storefront_admin_access_token=${shop2.token}`)))).toThrow(UnauthorizedException);
    } finally {
      delete process.env.STOREFRONT_STORE_CODES;
    }
  });

  it('allows trusted origins and rejects missing or hostile origins for writes', () => {
    const guard = new StorefrontAdminOriginGuard(new ConfigService({ NODE_ENV: 'production', CORS_ORIGIN: 'https://shop.example.com' }));
    expect(guard.canActivate(context({ method: 'GET', headers: {} }))).toBe(true);
    expect(guard.canActivate(context({ method: 'POST', headers: { origin: 'https://shop.example.com' } }))).toBe(true);
    expect(() => guard.canActivate(context({ method: 'POST', headers: {} }))).toThrow(ForbiddenException);
    expect(() => guard.canActivate(context({ method: 'DELETE', headers: { origin: 'https://evil.example.com' } }))).toThrow(ForbiddenException);
    expect(() => guard.canActivate(context({ method: 'POST', headers: { origin: 'http://localhost:3001' } }))).toThrow(ForbiddenException);
  });
});
