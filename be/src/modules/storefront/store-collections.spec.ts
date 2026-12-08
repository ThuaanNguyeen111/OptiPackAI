import { createConnection, type Connection } from 'mongoose';
import { storeCollectionName, storeModel } from './store-collections';
import { Customer, StorefrontOrder, StorefrontProduct } from './schemas/storefront.schema';

describe('store-collections', () => {
  // Không mở kết nối: chỉ kiểm tra model trỏ vào collection nào.
  const connection: Connection = createConnection();
  connection.set('autoIndex', false);
  connection.set('autoCreate', false);

  it('AURELLE giữ tên cũ, shop khác mang tiền tố mã shop', () => {
    expect(storeCollectionName('aurelle', 'storefront_orders')).toBe('storefront_orders');
    expect(storeCollectionName('chophien', 'storefront_orders')).toBe('chophien_orders');
    expect(storeCollectionName('chophien', 'customers')).toBe('chophien_customers');
  });

  it.each([Customer.name, StorefrontOrder.name, StorefrontProduct.name])('%s: hai shop không dùng chung model, dù gọi theo thứ tự nào', (name) => {
    const chophien = storeModel(connection, 'chophien', name);
    const aurelle = storeModel(connection, 'aurelle', name);
    expect(chophien.collection.name).toMatch(/^chophien_/);
    expect(aurelle.collection.name).not.toMatch(/^chophien_/);
    expect(storeModel(connection, 'chophien', name)).toBe(chophien);
  });
});
