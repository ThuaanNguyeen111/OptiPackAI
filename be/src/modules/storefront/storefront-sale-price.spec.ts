import { suggestedPrice } from './storefront-sale-price.service';

describe('Gợi ý giá bán', () => {
  it.each([
    [200_000, 50, 300_000],
    [200_000, 15, 230_000], // không bị đẩy lên 231.000 vì sai số số thực
    [90_500, 50, 136_000], // 135.750 làm tròn lên bậc 1.000đ
    [180_000, 12.5, 203_000],
    [200_000, 0, 200_000],
  ])('giá nhập %d, lời %d%% → %d', (cost, percent, price) => {
    expect(suggestedPrice(cost, percent)).toBe(price);
  });

  it('thiếu giá nhập hoặc chưa đặt % thì không gợi ý', () => {
    expect(suggestedPrice(null, 50)).toBeNull();
    expect(suggestedPrice(200_000, null)).toBeNull();
  });
});
