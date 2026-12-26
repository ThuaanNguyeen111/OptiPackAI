import { INestApplication, ValidationPipe } from '@nestjs/common';
import { getConnectionToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import * as bcrypt from 'bcrypt';
import { Connection, Types } from 'mongoose';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { storeDb } from '../src/modules/storefront/store-collections';
import { stopScheduledJobs } from './stop-scheduled-jobs';

/**
 * AOFP-392 — hai shop dùng chung module storefront và database nhưng mỗi shop một bộ collection:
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
    process.env.STOREFRONT_STORE_CODES = 'chophien';
    process.env.STOREFRONT_ADMIN_EMAIL_CHOPHIEN = 'admin@e2e.invalid';
    process.env.STOREFRONT_ADMIN_PASSWORD_HASH_CHOPHIEN = await bcrypt.hash('admin-password', 4);
    process.env.STOREFRONT_ADMIN_JWT_SECRET_CHOPHIEN = 'e2e-chophien-admin-secret-32-characters';
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();
    await stopScheduledJobs(app);
    db = app.get<Connection>(getConnectionToken());
    for (const store of ['aurelle', 'chophien']) {
      for (const name of ['storefront_products', 'storefront_product_variants', 'storefront_inventory_stocks', 'customers', 'storefront_orders', 'storefront_images']) {
        await storeDb(db, store).collection(name).deleteMany({});
      }
    }
    // Cùng seller SKU ở cả hai shop — đúng tình huống hai shop bán chung hàng kho OptiPack.
    for (const store of ['aurelle', 'chophien']) {
      const productId = new Types.ObjectId();
      const variantId = new Types.ObjectId();
      await storeDb(db, store).collection('storefront_products').insertOne({
        _id: productId, name: `Áo ${store}`, slug: 'ao-e2e', thumbnail_url: '/x.png', status: 'active', deleted_at: null, is_featured: false, created_at: new Date(),
      });
      await storeDb(db, store).collection('storefront_product_variants').insertOne({
        _id: variantId, product_id: productId, sku: SKU, variant_name: 'Đen / M', price: 200_000, is_active: true, is_default: true, stock_source: 'optipack',
      });
      await storeDb(db, store).collection('storefront_inventory_stocks').insertOne({ variant_id: variantId, warehouse_id: null, quantity_on_hand: 5, reserved_quantity: 0, reorder_level: 0 });
      variantOf[store] = variantId.toHexString();
    }
  });

  afterAll(async () => {
    delete process.env.STOREFRONT_STORE_CODES;
    await app.close();
  });

  it('danh mục sản phẩm chỉ của shop gọi; thiếu header = AURELLE; shop lạ = 400', async () => {
    const chophien = await http('chophien').get('/storefront/products').expect(200);
    expect((chophien.body as { name: string }[]).map((p) => p.name)).toEqual(['Áo chophien']);
    const aurelle = await http().get('/storefront/products/ao-e2e').expect(200);
    expect((aurelle.body as { name: string }).name).toBe('Áo aurelle');
    await http('khong-co').get('/storefront/products').expect(400);
  });

  it('cùng email đăng ký được ở hai shop; phiên shop này không dùng ở shop kia', async () => {
    const body = { name: 'Lan', email: EMAIL, password: 'mat-khau-123' };
    const aurelle = await http().post('/customer-auth/register').send(body).expect(201);
    const chophien = await http('chophien').post('/customer-auth/register').send(body).expect(201);
    const aurelleCookie = cookieOf(aurelle);
    const chophienCookie = cookieOf(chophien);
    expect(aurelleCookie.startsWith('storefront_access_token=')).toBe(true);
    expect(chophienCookie.startsWith('storefront_access_token_chophien=')).toBe(true);

    await http('chophien').get('/customer-auth/me').set('Cookie', chophienCookie).expect(200);
    await http('chophien').get('/customer-auth/me').set('Cookie', aurelleCookie).expect(401);
    // Token AURELLE đặt dưới tên cookie shop 2 vẫn bị từ chối (token mang shop).
    const forged = aurelleCookie.replace('storefront_access_token=', 'storefront_access_token_chophien=');
    await http('chophien').get('/customer-auth/me').set('Cookie', forged).expect(401);
    await http('chophien').post('/customer-auth/login').send({ email: EMAIL, password: 'mat-khau-123' }).expect(201);
  });

  it('khách shop 2 không thêm giỏ / đặt được biến thể của AURELLE; đơn ghi đúng shop', async () => {
    const login = await http('chophien').post('/customer-auth/login').send({ email: EMAIL, password: 'mat-khau-123' }).expect(201);
    const cookie = cookieOf(login);
    await http('chophien').post('/storefront/cart/items').set('Cookie', cookie).send({ variant_id: variantOf.aurelle, quantity: 1 }).expect(404);
    await http('chophien').post('/storefront/orders/checkout').set('Cookie', cookie)
      .send({ items: [{ variant_id: variantOf.aurelle, quantity: 1 }], shipping_address: ADDRESS, payment_method: 'cod' }).expect(400);

    await http('chophien').post('/storefront/orders/checkout').set('Cookie', cookie)
      .send({ items: [{ variant_id: variantOf.chophien, quantity: 1 }], shipping_address: ADDRESS, payment_method: 'cod' }).expect(201);
    expect(await db.collection('storefront_orders').countDocuments()).toBe(0);
    const orders = await db.collection('chophien_orders').find().toArray();
    expect(orders).toHaveLength(1);
    expect(orders[0]?.public_order_id).toBeGreaterThan(820_000_000); // khác dải mã đơn AURELLE (720 triệu)
    expect((await http('chophien').get('/storefront/orders').set('Cookie', cookie).expect(200)).body).toHaveLength(1);

    const aurelle = await http().post('/customer-auth/login').send({ email: EMAIL, password: 'mat-khau-123' }).expect(201);
    const mine = await http().get('/storefront/orders').set('Cookie', cookieOf(aurelle)).expect(200);
    expect(mine.body).toEqual([]);
  });

  it('ảnh của Chợ Phiên tải được khi không có header shop (thẻ <img>, OptiPack)', async () => {
    const _id = new Types.ObjectId();
    await db.collection('chophien_images').insertOne({ _id, data: Buffer.from('x'), content_type: 'image/png' });
    await http().get(`/storefront/images/${_id.toHexString()}`).expect(200);
    await http().get(`/storefront/images/${new Types.ObjectId().toHexString()}`).expect(404);
  });

  // Chạy cuối: gỡ sản phẩm. Transaction phải ghi vào collection của shop.
  it('gợi ý giá bán: giá nhập lô mới nhất cộng % lời; chỉ Admin thấy, giá bán không tự đổi, mỗi shop một mức', async () => {
    const login = await http('chophien').post('/storefront/admin/auth/login').set('Origin', 'http://localhost:3002').send({ email: 'admin@e2e.invalid', password: 'admin-password' });
    const cookie = cookieOf(login);
    const admin = (method: 'get' | 'put' | 'patch', url: string): request.Test =>
      request(app.getHttpServer())[method](url).set('x-store-code', 'chophien').set('Cookie', cookie).set('Origin', 'http://localhost:3002');
    const lot = { warehouse_id: new Types.ObjectId(), assignment_id: new Types.ObjectId(), bin_location_id: new Types.ObjectId(), platform: 'lazada', shop_id: 'e2e', seller_sku: 'KHO-01', master_sku: 'E2E-MASTER', quantity_received: 5, quantity_remaining: 0, unit_cost_source: 'receipt' };
    await storeDb(db, 'chophien').collection('storefront_settings').deleteMany({});
    await db.collection('stock_lots').deleteMany({ master_sku: 'E2E-MASTER' });
    await db.collection('stock_lots').insertMany([
      { ...lot, lot_code: 'CU', source: 'receipt', received_at: new Date('2026-11-01'), unit_cost_vnd: 90_000 },
      { ...lot, lot_code: 'MOI', source: 'receipt', received_at: new Date('2026-12-01'), unit_cost_vnd: 200_000 },
      { ...lot, lot_code: 'HOAN', source: 'return', received_at: new Date('2026-12-20'), unit_cost_vnd: 90_000 },
    ]);
    await db.collection('marketplace_sku_mappings').deleteMany({ seller_sku_normalized: SKU });
    await db.collection('marketplace_sku_mappings').insertOne({ platform: 'chophien', shop_id: 'e2e', seller_sku: SKU, seller_sku_normalized: SKU, master_sku: 'E2E-MASTER', created_by: 'e2e' });

    interface Row { id: string; name: string; description?: string; variants: { id: string; price: number; importCostVnd: number | null; suggestedPrice: number | null; quantityOnHand: number }[] }
    const first = async (): Promise<Row> => {
      const [row] = (await admin('get', '/storefront/admin/products').expect(200)).body as Row[];
      if (!row) throw new Error('thiếu sản phẩm');
      return row;
    };
    // Chưa đặt % thì chưa gợi ý, vẫn thấy giá nhập.
    expect((await first()).variants[0]).toMatchObject({ price: 200_000, importCostVnd: 200_000, suggestedPrice: null });
    await admin('put', '/storefront/admin/sale-price').send({ markupPercent: 50 }).expect(200);
    const product = await first();
    expect(product.variants[0]).toMatchObject({ price: 200_000, suggestedPrice: 300_000 });

    // % riêng của SKU thắng % chung; lưu % không đổi giá bán.
    const save = { name: product.name, description: '', thumbnailUrl: '/kaira-assets/images/a.jpg', galleryImages: [], status: 'active', isFeatured: false, variants: [{ id: product.variants[0]?.id, price: 200_000, quantityOnHand: 0, markupPercent: 15 }] };
    const saved = (await admin('patch', `/storefront/admin/products/${product.id}`).send(save).expect(200)).body as Row;
    expect(saved.variants[0]).toMatchObject({ price: 200_000, markupPercent: 15, suggestedPrice: 230_000 });
    await admin('put', '/storefront/admin/sale-price').send({ markupPercent: 5000 }).expect(400);

    // Khách xem hàng không thấy giá nhập, % lời; người chưa đăng nhập quản trị không gọi được.
    const customer = JSON.stringify((await http('chophien').get('/storefront/products').expect(200)).body);
    expect(customer).not.toMatch(/importCost|markup|suggestedPrice|cost_price/i);
    await http('chophien').get('/storefront/admin/sale-price').expect(401);
    expect(await db.collection('storefront_settings').findOne({ _id: 'sale_price' as never })).toBeNull(); // AURELLE chưa đặt
  });

  it('admin Chợ Phiên gỡ sản phẩm: chỉ dữ liệu Chợ Phiên đổi', async () => {
    const origin = 'http://localhost:3002';
    const login = await http('chophien').post('/storefront/admin/auth/login').set('Origin', origin)
      .send({ email: 'admin@e2e.invalid', password: 'admin-password' }).expect(200);
    const cookie = cookieOf(login);
    const list = await http('chophien').get('/storefront/admin/products').set('Cookie', cookie).expect(200);
    const [product] = list.body as { id: string; name: string }[];
    expect(product?.name).toBe('Áo chophien');
    await http().get('/storefront/admin/products').set('Cookie', cookie).expect(401);
    await request(app.getHttpServer()).delete(`/storefront/admin/products/${product?.id ?? ''}`)
      .set('x-store-code', 'chophien').set('Origin', origin).set('Cookie', cookie).expect(200);
    expect((await http('chophien').get('/storefront/products').expect(200)).body).toEqual([]);
    await http().get('/storefront/products/ao-e2e').expect(200);
  });
});
