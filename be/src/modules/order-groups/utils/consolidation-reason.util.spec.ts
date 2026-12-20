import { buildConsolidationReason } from './consolidation-reason.util';

describe('buildConsolidationReason', () => {
  it('trả null khi < 2 đơn', () => {
    expect(buildConsolidationReason([{ platform: 'aurelle', phone: '0912345678' }])).toBeNull();
  });

  it('cùng SĐT (khác cách viết), cùng địa chỉ, khác tên, 2 sàn', () => {
    const r = buildConsolidationReason([
      { platform: 'aurelle', phone: '0912 345 678', address: 'Đường Nguyễn Văn Đậu 47', city: 'TP HCM', name: 'Thuận Lẩu Gà' },
      { platform: 'chophien', phone: '+84912345678', address: 'duong nguyen van dau 47', city: 'tp hcm', name: 'Thuận Nguyễn' },
    ]);
    expect(r).toEqual({
      platforms: ['aurelle', 'chophien'],
      sharedPhone: '0912 345 678',
      sharedAddress: 'Đường Nguyễn Văn Đậu 47',
      sharedCity: 'TP HCM',
      sameName: false,
    });
  });

  it('SĐT bị che không tính là trùng; cùng tên', () => {
    const r = buildConsolidationReason([
      { platform: 'lazada', phone: '8**5', address: 'A', city: 'HN', name: 'An' },
      { platform: 'lazada', phone: '8**5', address: 'B', city: 'HN', name: 'an' },
    ]);
    expect(r).toMatchObject({ platforms: ['lazada'], sharedPhone: null, sharedAddress: null, sharedCity: 'HN', sameName: true });
  });
});
