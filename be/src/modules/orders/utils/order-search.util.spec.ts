import { Types } from 'mongoose';
import { MarketplacePlatform } from '../../marketplace-integration/enums/platform.enum';
import { accentInsensitivePattern, buildOrderSearchFilter, groupCodeFragment, platformsMatching } from './order-search.util';

describe('ô tìm thông minh trang Đơn hàng (22/12/2026)', () => {
  it('tên sàn gõ tắt, không dấu', () => {
    expect(platformsMatching('laz')).toEqual([MarketplacePlatform.LAZADA]);
    expect(platformsMatching('TIKI')).toEqual([MarketplacePlatform.TIKI]);
    expect(platformsMatching('chợ phiên')).toEqual([MarketplacePlatform.CHOPHIEN]);
    expect(platformsMatching('cho')).toEqual([MarketplacePlatform.CHOPHIEN]);
    expect(platformsMatching('l')).toEqual([]);
    expect(platformsMatching('thuan')).toEqual([]);
  });

  it('tên người nhận không dấu vẫn khớp tên có dấu', () => {
    const re = new RegExp(accentInsensitivePattern('thuan tram'), 'i');
    expect(re.test('Thuận Trâm')).toBe(true);
    expect(re.test('THUẬN  TRÂM')).toBe(true);
    expect(re.test('Thuận Trung')).toBe(false);
  });

  it('mã đơn chứa chuỗi (không chỉ từ đầu); số điện thoại khi gõ toàn số', () => {
    const filter = buildOrderSearchFilter('111245') as { $or: Record<string, unknown>[] };
    const id = filter.$or[0]?.platform_order_id as RegExp;
    expect(id.test('KA-111245X')).toBe(true);
    expect(filter.$or).toContainEqual({ 'recipient.phone': /111245/ });
    const name = buildOrderSearchFilter('Thuận') as { $or: Record<string, unknown>[] };
    expect(name.$or.some((b) => 'recipient.phone' in b)).toBe(false);
  });

  it('gõ tên sàn thêm điều kiện sàn; mã nhóm thêm id nhóm', () => {
    const g = new Types.ObjectId();
    const filter = buildOrderSearchFilter('lazada', [g]) as { $or: Record<string, unknown>[] };
    expect(filter.$or).toContainEqual({ platform: { $in: [MarketplacePlatform.LAZADA] } });
    expect(filter.$or).toContainEqual({ consolidated_group_id: { $in: [g] } });
    expect(groupCodeFragment(' ng-261221-7dee62aafa ')).toBe('NG-261221-7DEE62AAFA');
    expect(groupCodeFragment('Thuận Trâm')).toBeNull();
    expect(buildOrderSearchFilter('   ')).toBeNull();
  });
});
