import { INestApplication, ValidationPipe } from '@nestjs/common';
import { getConnectionToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import { Connection, Types } from 'mongoose';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AppModule } from '../src/app.module';

/**
 * AOFP-392 — hai shop dùng chung module storefront nhưng dữ liệu tách theo `store_code`:
 * shop này không đọc/ghi được sản phẩm, khách, giỏ, đơn của shop kia, kể cả khi trùng SKU/email.
 */
const SKU = 'E2E-TEE-M';
const EMAIL = 'khach@e2e.invalid';
const ADDRESS = { recipient_name: 'Lan', phone: '0901234567', province: 'Thành phố Hồ Chí Minh', ward: 'Phường Bến Thành', address_line: '12 Lê Lợi' };

describe('Storefront nhiều shop (e2e)', () => {
  let app: INestApplication<App>;
  let db: Connection;
  const variantOf: Record<string, string> = {};

  const http = (store?: string): { get: (url: string) => request.Test; post: (url: string) => request.Test } => {
    const agent = request(app.getHttpServer());
    const withStore = (test: request.Test): request.Test => (store ? test.set('x-store-code', store) : test);
    return {
      get: (url: string) => withStore(agent.get(url)),
      post: (url: string) => withStore(agent.post(url)),
    };
  };
  const cookieOf = (response: request.Response): string =>
    ((response.headers['set-cookie'] as unknown as string[] | undefined)?.[0] ?? '').split(';')[0] ?? '';

  beforeAll(async () => {
    process.env.STOREFRONT_STORE_CODES = 'shop2';
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();
    db = app.get<Connection>(getConnectionToken());
    for (const name of ['storefront_products', 'storefront_product_variants', 'storefront_inventory_stocks', 'customers', 'storefront_orders']) {
      await db.collection(name).deleteMany({});
    }
    // Cùng seller SKU ở cả hai shop — đúng tình huống hai shop bán chung hàng kho OptiPack.
    for (const store of ['aurelle', 'shop2']) {
      const productId = new Types.ObjectId();
      const variantId = new Types.ObjectId();
      await db.collection('storefront_products').insertOne({
        _id: productId, store_code: store, name: `Áo ${store}`, slug: 'ao-e2e', thumbnail_url: '/x.png', status: 'active', deleted_at: null, is_featured: false, created_at: new Date(),
      });
      await db.collection('storefront_product_variants').insertOne({
        _id: variantId, store_code: store, product_id: productId, sku: SKU, variant_name: 'Đen / M', price: 200_000, is_active: true, is_default: true, stock_source: 'optipack',
      });
      await db.collection('storefront_inventory_stocks').insertOne({ variant_id: variantId, warehouse_id: null, quantity_on_hand: 5, reserved_quantity: 0, reorder_level: 0 });
      variantOf[store] = variantId.toHexString();
    }
  });

  afterAll(async () => {
    delete process.env.STOREFRONT_STORE_CODES;
    await app.close();
  });

  it('danh mục sản phẩm chỉ của shop gọi; thiếu header = AURELLE; shop lạ = 400', async () => {
    const shop2 = await http('shop2').get('/storefront/products').expect(200);
    expect((shop2.body as { name: string }[]).map((p) => p.name)).toEqual(['Áo shop2']);
    const aurelle = await http().get('/storefront/products/ao-e2e').expect(200);
    expect((aurelle.body as { name: string }).name).toBe('Áo aurelle');
    await http('khong-co').get('/storefront/products').expect(400);
  });

  it('cùng email đăng ký được ở hai shop; phiên shop này không dùng ở shop kia', async () => {
    const body = { name: 'Lan', email: EMAIL, password: 'mat-khau-123' };
    const aurelle = await http().post('/customer-auth/register').send(body).expect(201);
    const shop2 = await http('shop2').post('/customer-auth/register').send(body).expect(201);
    const aurelleCookie = cookieOf(aurelle);
    const shop2Cookie = cookieOf(shop2);
    expect(aurelleCookie.startsWith('storefront_access_token=')).toBe(true);
    expect(shop2Cookie.startsWith('storefront_access_token_shop2=')).toBe(true);

    await http('shop2').get('/customer-auth/me').set('Cookie', shop2Cookie).expect(200);
    await http('shop2').get('/customer-auth/me').set('Cookie', aurelleCookie).expect(401);
    // Token AURELLE đặt dưới tên cookie shop 2 vẫn bị từ chối (token mang shop).
    const forged = aurelleCookie.replace('storefront_access_token=', 'storefront_access_token_shop2=');
    await http('shop2').get('/customer-auth/me').set('Cookie', forged).expect(401);
    await http('shop2').post('/customer-auth/login').send({ email: EMAIL, password: 'mat-khau-123' }).expect(201);
  });

  it('khách shop 2 không thêm giỏ / đặt được biến thể của AURELLE; đơn ghi đúng shop', async () => {
    const login = await http('shop2').post('/customer-auth/login').send({ email: EMAIL, password: 'mat-khau-123' }).expect(201);
    const cookie = cookieOf(login);
    await http('shop2').post('/storefront/cart/items').set('Cookie', cookie).send({ variant_id: variantOf.aurelle, quantity: 1 }).expect(404);
    await http('shop2').post('/storefront/orders/checkout').set('Cookie', cookie)
      .send({ items: [{ variant_id: variantOf.aurelle, quantity: 1 }], shipping_address: ADDRESS, payment_method: 'cod' }).expect(400);

    await http('shop2').post('/storefront/orders/checkout').set('Cookie', cookie)
      .send({ items: [{ variant_id: variantOf.shop2, quantity: 1 }], shipping_address: ADDRESS, payment_method: 'cod' }).expect(201);
    const orders = await db.collection('storefront_orders').find({}).toArray();
    expect(orders.map((o) => o.store_code as string)).toEqual(['shop2']);

    const aurelle = await http().post('/customer-auth/login').send({ email: EMAIL, password: 'mat-khau-123' }).expect(201);
    const mine = await http().get('/storefront/orders').set('Cookie', cookieOf(aurelle)).expect(200);
    expect(mine.body).toEqual([]);
  });
});
