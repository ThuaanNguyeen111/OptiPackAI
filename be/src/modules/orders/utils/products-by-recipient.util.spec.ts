import { OrderStatus } from '../enums/order-status.enum';
import { productsByRecipient } from './products-by-recipient.util';

const item = (name: string, quantity = 1, status = OrderStatus.PENDING): { sku: string; name: string; variation: string; quantity: number; status: OrderStatus } => ({
  sku: `SKU-${name}`,
  name,
  variation: 'Đen / L',
  quantity,
  status,
});

describe('productsByRecipient', () => {
  it('khác tên người nhận → mỗi người một phần, đúng hàng và sàn của người đó', () => {
    expect(
      productsByRecipient([
        { name: 'Thuận Hân', platform: 'chophien', items: [item('Áo'), item('Áo')] },
        { name: 'Thuận Vy', platform: 'aurelle', items: [item('Kính')] },
      ]),
    ).toEqual([
      { name: 'Thuận Hân', platforms: ['chophien'], products: [{ name: 'Áo', variation: 'Đen / L', quantity: 2 }] },
      { name: 'Thuận Vy', platforms: ['aurelle'], products: [{ name: 'Kính', variation: 'Đen / L', quantity: 1 }] },
    ]);
  });

  it('cùng một người viết khác kiểu, đặt ở 2 sàn → một phần, ghi cả 2 sàn', () => {
    const rows = productsByRecipient([
      { name: 'Nguyễn Văn A', platform: 'aurelle', items: [item('Áo')] },
      { name: ' nguyen van a ', platform: 'chophien', items: [item('Quần')] },
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ name: 'Nguyễn Văn A', platforms: ['aurelle', 'chophien'] });
    expect(rows[0]?.products.map((p) => p.name)).toEqual(['Áo', 'Quần']);
  });

  it('bỏ món đã hủy; đơn không có tên → name null', () => {
    expect(productsByRecipient([{ name: null, platform: 'aurelle', items: [item('Áo'), item('Mũ', 1, OrderStatus.CANCELED)] }])).toEqual([
      { name: null, platforms: ['aurelle'], products: [{ name: 'Áo', variation: 'Đen / L', quantity: 1 }] },
    ]);
  });
});
