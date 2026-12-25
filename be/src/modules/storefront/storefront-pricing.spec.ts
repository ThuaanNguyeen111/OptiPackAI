import { calculateOrderTotal } from './storefront-pricing';

describe('storefront pricing', () => {
  it('cộng đúng giá ship hãng báo', () => {
    expect(calculateOrderTotal(690_000, 0, 28_000)).toEqual({ shippingFee: 28_000, total: 718_000 });
  });

  it('đơn từ 1 triệu vẫn trả ship', () => {
    expect(calculateOrderTotal(1_200_000, 0, 25_000)).toEqual({ shippingFee: 25_000, total: 1_225_000 });
  });

  it('trừ giảm giá trước khi cộng ship', () => {
    expect(calculateOrderTotal(1_050_000, 100_000, 30_000)).toEqual({ shippingFee: 30_000, total: 980_000 });
  });
});
