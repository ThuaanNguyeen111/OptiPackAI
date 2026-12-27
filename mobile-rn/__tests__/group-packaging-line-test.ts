import { hasPackingPlan, packagingLine } from '@/features/order-groups/order-groups-model';

/** AOFP-763 — dòng bao bì ở màn nhóm đơn. */
describe('packagingLine', () => {
  it('đã có kế hoạch: số kiện và tiền của kế hoạch', () => {
    expect(packagingLine({ plan: { totals: { parcels: 2, packagingCostVnd: 9300 } } }, true)).toBe('2 kiện · 9.300 ₫');
    expect(packagingLine({ plan: null }, true)).toBeNull();
  });

  it('chưa có kế hoạch: ghi rõ Ước tính; SKU chưa đo thì nói chưa ước tính được; không ra kiện nào thì không hiện', () => {
    expect(packagingLine({ estimate: { parcelCount: 2, totalVnd: 9300, notReady: [] } }, false)).toBe('Ước tính ~2 kiện · 9.300 ₫');
    expect(packagingLine({ estimate: { parcelCount: 0, totalVnd: 0, notReady: ['A', 'B'] } }, false)).toBe('Chưa ước tính được: 2 SKU chưa đo');
    expect(packagingLine({ estimate: { parcelCount: 0, totalVnd: 0, notReady: [] } }, false)).toBeNull();
    expect(packagingLine(undefined, false)).toBeNull();
  });

  it('nhóm đang lấy hàng chưa có kế hoạch; từ chờ chấp nhận trở đi thì có', () => {
    expect(hasPackingPlan('picking')).toBe(false);
    expect(hasPackingPlan('picked')).toBe(false);
    expect(hasPackingPlan('pending_approval')).toBe(true);
    expect(hasPackingPlan('packed')).toBe(true);
  });
});
