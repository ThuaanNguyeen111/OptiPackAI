import { adminCookieName, customerCookieName, readCookie, settingId, storeCodeOf, storeCodes } from './store-context';

describe('store-context (AOFP-392)', () => {
  const env = { STOREFRONT_STORE_CODES: ' Shop2, bad code!, shop2 ' } as NodeJS.ProcessEnv;

  it('AURELLE luôn có; mã sai định dạng bị bỏ; không trùng', () => {
    expect(storeCodes(env)).toEqual(['aurelle', 'shop2']);
    expect(storeCodes({} as NodeJS.ProcessEnv)).toEqual(['aurelle']);
  });

  it('thiếu/rỗng header = AURELLE; shop chưa cấu hình = null', () => {
    expect(storeCodeOf({ headers: {} }, env)).toBe('aurelle');
    expect(storeCodeOf({ headers: { 'x-store-code': '  ' } }, env)).toBe('aurelle');
    expect(storeCodeOf({ headers: { 'x-store-code': 'SHOP2' } }, env)).toBe('shop2');
    expect(storeCodeOf({ headers: { 'x-store-code': 'shop3' } }, env)).toBeNull();
  });

  it('AURELLE giữ tên cookie/khoá cũ; shop khác có hậu tố riêng', () => {
    expect(customerCookieName('aurelle')).toBe('storefront_access_token');
    expect(adminCookieName('shop2')).toBe('storefront_admin_access_token_shop2');
    expect(settingId('aurelle', 'express_delivery')).toBe('express_delivery');
    expect(settingId('shop2', 'express_delivery')).toBe('shop2:express_delivery');
  });

  it('đọc đúng cookie, không nhầm tên có hậu tố', () => {
    const header = 'storefront_access_token_shop2=b; storefront_access_token=a%20';
    expect(readCookie(header, 'storefront_access_token')).toBe('a ');
    expect(readCookie(header, 'storefront_access_token_shop2')).toBe('b');
    expect(readCookie(undefined, 'x')).toBeNull();
  });
});
