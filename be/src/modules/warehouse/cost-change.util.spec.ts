import { changeRate, costChangeNotice } from './cost-change.util';

describe('nội dung thông báo giá nhập đổi', () => {
  it('ghi tăng hoặc giảm kèm phần trăm; chênh quá nhỏ thì không ghi 0%', () => {
    expect(changeRate({ previousVnd: 40_000, unitCostVnd: 45_000 })).toBe('tăng 12,5%');
    expect(changeRate({ previousVnd: 45_000, unitCostVnd: 30_000 })).toBe('giảm 33,3%');
    expect(changeRate({ previousVnd: 400_000, unitCostVnd: 400_001 })).toBe('tăng');
  });

  it('nhiều mã: liệt kê 5 mã đầu, phần còn lại ghi số lượng', () => {
    const changes = Array.from({ length: 7 }, (_, i) => ({ sku: `SKU-${String(i)}`, previousVnd: 1000, unitCostVnd: 2000 }));
    const { title, message } = costChangeNotice('Phiếu PN-1', changes);
    expect(title).toBe('Phiếu PN-1: 7 mã đổi giá nhập');
    expect(message).toContain('SKU-4');
    expect(message).not.toContain('SKU-5');
    expect(message).toMatch(/Còn 2 mã khác, mở phiếu để xem đủ\.$/);
  });
});
