import { buildSkuMatcher, cleanLotCode, nameSimilarity, normalizeSkuCode, type SkuCandidate } from './receipt-sku-match.util';

const master = (code: string, name: string, color: string, size: string): SkuCandidate => ({
  kind: 'master',
  master_sku: code,
  seller_sku: null,
  platform: null,
  shop_id: null,
  code,
  name,
  match_text: `${name} ${color} ${size}`,
});
const seller = (code: string, name: string, masterSku: string | null = null): SkuCandidate => ({
  kind: 'seller',
  master_sku: masterSku,
  seller_sku: code,
  platform: 'lazada',
  shop_id: 's1',
  code,
  name,
  match_text: name,
});

const catalog: SkuCandidate[] = [
  master('ATHUN-021-TRANG-S', 'Áo thun basic', 'Trắng', 'S'),
  master('ATHUN-021-TRANG-M', 'Áo thun basic', 'Trắng', 'M'),
  master('ATHUN-021-TRANG-L', 'Áo thun basic', 'Trắng', 'L'),
  master('QJEAN-007-DEN-32', 'Quần jean ống đứng', 'Đen', '32'),
  seller('LZ-SOMI-XANH-L', 'Áo sơ mi xanh dương size L'),
];
const matcher = buildSkuMatcher(catalog);

describe('dò SKU cho dòng phiếu NCC', () => {
  it('chuẩn hoá mã: bỏ dấu, hoa thường, khoảng trắng, gạch', () => {
    expect(normalizeSkuCode(' athun 021_trang-m ')).toBe('ATHUN021TRANGM');
  });

  it('phiếu có mã → khớp đúng mã (khác hoa thường / gạch / khoảng trắng)', () => {
    expect(matcher.match({ text: 'Áo thun', code: 'athun 021 trang m' })).toMatchObject({ matched_by: 'code', score: 1, candidate: { master_sku: 'ATHUN-021-TRANG-M' } });
    expect(matcher.match({ text: 'Sơ mi', code: 'LZ-SOMI-XANH-L' })).toMatchObject({ matched_by: 'code', candidate: { kind: 'seller', seller_sku: 'LZ-SOMI-XANH-L' } });
  });

  it('NCC chỉ ghi tên, không có mã → dò tên, chọn đúng size', () => {
    expect(matcher.match({ text: 'Áo thun basic trắng size M', code: null })).toMatchObject({ matched_by: 'name', candidate: { master_sku: 'ATHUN-021-TRANG-M' } });
    expect(matcher.match({ text: 'Ao thun basic trang L', code: null })).toMatchObject({ candidate: { master_sku: 'ATHUN-021-TRANG-L' } });
    expect(matcher.match({ text: 'Quần jean ống đứng đen 32', code: null })).toMatchObject({ candidate: { master_sku: 'QJEAN-007-DEN-32' } });
    expect(matcher.match({ text: 'Áo sơ mi xanh dương L', code: '' })).toMatchObject({ candidate: { seller_sku: 'LZ-SOMI-XANH-L' } });
  });

  it('mã riêng của NCC không có trong hệ thống → thử tên', () => {
    expect(matcher.match({ text: 'Áo thun basic trắng S', code: 'NCC-998877' })).toMatchObject({ matched_by: 'name', candidate: { master_sku: 'ATHUN-021-TRANG-S' } });
  });

  it('không giống SKU nào → null', () => {
    expect(matcher.match({ text: 'Nón lưỡi trai', code: 'X-1' })).toBeNull();
    expect(nameSimilarity('Nón lưỡi trai', 'Áo thun basic Trắng M')).toBeLessThan(0.5);
  });

  it('SKU nội bộ trùng mã với SKU sàn → ưu tiên SKU nội bộ', () => {
    const m = buildSkuMatcher([seller('ATHUN-021-TRANG-M', 'Áo thun', 'ATHUN-021-TRANG-M'), master('ATHUN-021-TRANG-M', 'Áo thun basic', 'Trắng', 'M')]);
    expect(m.match({ text: 'x', code: 'ATHUN-021-TRANG-M' })?.candidate.kind).toBe('master');
  });

  it('mã lô: chuẩn khuôn ô mã lô, sai khuôn → null', () => {
    expect(cleanLotCode('lo-2611-a')).toBe('LO-2611-A');
    expect(cleanLotCode('LO 2611 A')).toBe('LO-2611-A');
    expect(cleanLotCode('Lô/26')).toBeNull();
    expect(cleanLotCode('ab')).toBeNull();
    expect(cleanLotCode(null)).toBeNull();
  });
});
