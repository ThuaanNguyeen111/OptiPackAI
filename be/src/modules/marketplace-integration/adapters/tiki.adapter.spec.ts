import axios, { AxiosError, AxiosHeaders } from 'axios';
import { TikiAdapter, TikiApiError, TIKI_CLIENT_CREDENTIALS_MARKER } from './tiki.adapter';

//!=============================================
// 31/10/2026 — Tiki app Inhouse: token client_credentials (Basic AppID:Secret), Bearer cho mọi
// API, thử lại 429/5xx, lỗi 4xx đọc `errors` của Tiki, thiếu cấu hình không làm sập app.
//!=============================================
function config(values: Record<string, string | undefined>) {
  return { get: (k: string) => values[k] } as never;
}
const cfg = config({ 'marketplace.tiki.clientId': '7463062494373526', 'marketplace.tiki.clientSecret': 'SECRET' });

function httpError(status: number, data: unknown): AxiosError {
  return new AxiosError('fail', 'ERR', undefined, undefined, { status, data, statusText: '', headers: {}, config: { headers: new AxiosHeaders() } });
}

describe('TikiAdapter', () => {
  afterEach(() => jest.restoreAllMocks());

  it('kết nối thẳng: token client_credentials + đọc nhà bán → shop 365980, không có refresh token thật', async () => {
    const post = jest.spyOn(axios, 'post').mockResolvedValue({ status: 200, data: { access_token: 'AT', expires_in: 1295999, token_type: 'bearer', scope: '' } });
    const request = jest.spyOn(axios, 'request').mockResolvedValue({ data: { id: 365980, name: 'OptiPackAI Test Shop', active: 1 } });
    const result = await new TikiAdapter(cfg).connectDirect();
    const [url, body, options] = post.mock.calls[0] as [string, string, { headers: Record<string, string> }];
    expect(url).toBe('https://api.tiki.vn/sc/oauth2/token');
    expect(body).toBe('grant_type=client_credentials');
    expect(options.headers.Authorization).toBe(`Basic ${Buffer.from('7463062494373526:SECRET').toString('base64')}`);
    const call = request.mock.calls[0]?.[0] as { url: string; headers: Record<string, string> };
    expect(call.url).toBe('https://api.tiki.vn/integration/v2/sellers/me');
    expect(call.headers.Authorization).toBe('Bearer AT');
    expect(result).toMatchObject({ shopId: '365980', shopName: 'OptiPackAI Test Shop', accessToken: 'AT', refreshToken: TIKI_CLIENT_CREDENTIALS_MARKER });
    expect(result.accessTokenExpiresAt.getTime() - Date.now()).toBeGreaterThan(14 * 24 * 3600_000);
  });

  it('thiếu App ID/Secret → báo lỗi khi dùng, KHÔNG sập lúc khởi tạo', async () => {
    const adapter = new TikiAdapter(config({}));
    await expect(adapter.connectDirect()).rejects.toThrow('TIKI_CLIENT_ID');
  });

  it('429 → thử lại; 400 → ném ngay kèm errors của Tiki', async () => {
    jest.spyOn(global, 'setTimeout').mockImplementation(((fn: () => void) => { fn(); return 0; }) as never);
    const request = jest.spyOn(axios, 'request')
      .mockRejectedValueOnce(httpError(429, {}))
      .mockResolvedValueOnce({ data: { data: [], paging: { total: 0, current_page: 1, last_page: 0, per_page: 50 } } });
    const adapter = new TikiAdapter(cfg);
    await adapter.listOrders('AT', { createdFrom: '2026-10-01 00:00:00', page: 1, limit: 50, fulfillmentTypes: ['dropship'], excludeStatuses: ['processing'] });
    expect(request).toHaveBeenCalledTimes(2);
    const params = (request.mock.calls[1]?.[0] as { params: Record<string, string> }).params;
    expect(params).toMatchObject({ created_from_date: '2026-10-01 00:00:00', fulfillment_type: 'in|dropship', status: 'nin|processing' });

    request.mockRejectedValueOnce(httpError(400, { errors: ['Order is not queueing'] }));
    const err = await adapter.dropshipConfirmAvailable('AT', 'A1', 'seller_confirmed', 425011).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(TikiApiError);
    expect((err as TikiApiError).status).toBe(400);
    expect((err as TikiApiError).message).toContain('Order is not queueing');
  });

  //!=============================================
  // 09/12/2026 — đồng bộ catalog Tiki: GET /v2.1/products → dạng chung (SellerSku = original_sku).
  //!=============================================
  const product = (id: number, over: Record<string, unknown> = {}): Record<string, unknown> => ({
    product_id: id, sku: `TK${String(id)}`, original_sku: `DAM-004-${String(id)}`, name: `Đầm ${String(id)}`, type: 'simple', ...over,
  });

  it('catalog: original_sku làm SellerSku, thiếu thì SKU Tiki; active 1/0 → active/inactive; bỏ sản phẩm cha configurable', async () => {
    const request = jest.spyOn(axios, 'request').mockResolvedValue({
      data: {
        data: [product(1, { active: 1 }), product(2, { original_sku: '  ', active: 0 }), product(3, { type: 'configurable' }), product(4)],
        paging: { total: 4, current_page: 1, last_page: 1, per_page: 50 },
      },
    });
    const page = await new TikiAdapter(cfg).listProductsPage('AT', { updatedAfter: new Date(), offset: 0, limit: 50 });
    const call = request.mock.calls[0]?.[0] as { url: string; params: Record<string, string> };
    expect(call.url).toBe('https://api.tiki.vn/integration/v2.1/products');
    expect(call.params).toEqual({ page: '1', limit: '50' }); // luôn lấy toàn bộ, không gửi updated_from_date
    expect(page.total).toBe(4);
    expect(page.products).toEqual([
      { item_id: '1', skus: [{ SellerSku: 'DAM-004-1', ShopSku: 'TK1', Status: 'active' }], attributes: { name: 'Đầm 1' } },
      { item_id: '2', skus: [{ SellerSku: 'TK2', ShopSku: 'TK2', Status: 'inactive' }], attributes: { name: 'Đầm 2' } },
      { item_id: '4', skus: [{ SellerSku: 'DAM-004-4', ShopSku: 'TK4' }], attributes: { name: 'Đầm 4' } },
    ]);
  });

  it('catalog: xin 50/trang mà Tiki chỉ trả 20/trang → tự lấy thêm trang cho đủ 50 (không để vòng đồng bộ dừng sớm)', async () => {
    const all = Array.from({ length: 70 }, (_, i) => product(i + 1));
    const request = jest.spyOn(axios, 'request').mockImplementation(((cfgReq: { params: Record<string, string> }) => {
      const pageNo = Number(cfgReq.params.page);
      return Promise.resolve({ data: { data: all.slice((pageNo - 1) * 20, pageNo * 20), paging: { total: 70, current_page: pageNo, last_page: 4, per_page: 20 } } });
    }) as never);
    const adapter = new TikiAdapter(cfg);
    const p1 = await adapter.listProductsPage('AT', { updatedAfter: null, offset: 0, limit: 50 });
    expect(p1.products.map((x) => x.item_id)).toEqual(all.slice(0, 50).map((x) => String(x.product_id)));
    const p2 = await adapter.listProductsPage('AT', { updatedAfter: null, offset: 50, limit: 50 });
    expect(p2.products.map((x) => x.item_id)).toEqual(all.slice(50, 70).map((x) => String(x.product_id)));
    expect(request.mock.calls.map((c) => (c[0] as { params: Record<string, string> }).params)).toEqual([
      { page: '1', limit: '50' }, { page: '2', limit: '20' }, { page: '3', limit: '20' }, // lượt 1: trang 1 (20) + 2 + 3
      { page: '2', limit: '50' }, { page: '3', limit: '20' }, { page: '4', limit: '20' }, // lượt 2: offset 50 = trang 3 cỡ 20, lấy 3 + 4
    ]);
  });
});
