import { parseModelPromptDraft, softGoodsFallback } from './model-prompt-ai.service';

describe('parseModelPromptDraft', () => {
  const base = { name: '', shape: 'box', params: {}, body_color: '#000000', cap_color: '#000000', reason: 'Dáng váy' };

  it('chọn khung thư viện theo số thứ tự 1-based', () => {
    expect(parseModelPromptDraft({ ...base, type: 'library', library_index: 2 }, 3, 'đầm suông')).toEqual({ type: 'library', index: 1, reason: 'Dáng váy' });
  });

  it('chỉ số ngoài thư viện → null', () => {
    expect(parseModelPromptDraft({ ...base, type: 'library', library_index: 4 }, 3, 'đầm')).toBeNull();
    expect(parseModelPromptDraft({ ...base, type: 'library', library_index: 0 }, 3, 'đầm')).toBeNull();
  });

  it('hình cơ bản: kẹp thông số vào khoảng, bỏ thông số của dáng khác, màu sai → mặc định', () => {
    const r = parseModelPromptDraft(
      { ...base, type: 'primitive', shape: 'tube', name: 'Tuýp kem', params: { cap_height_pct: 99, crimp_pct: 3.4, neck_height_pct: 30 }, body_color: 'đỏ' },
      3,
      'tuýp kem',
    );
    expect(r).toMatchObject({ type: 'primitive', shape: 'tube', name: 'Tuýp kem', params: { cap_height_pct: 25, crimp_pct: 5 }, body_color: '#e2e8f0' });
    expect(r && 'params' in r ? r.params : {}).not.toHaveProperty('neck_height_pct');
  });

  it('chất liệu + kiểu nắp: hợp dáng thì giữ, sai thì về mặc định', () => {
    const ok = parseModelPromptDraft({ ...base, type: 'primitive', shape: 'bottle', finish: 'glass', closure: 'dropper' }, 0, 'lọ serum');
    expect(ok).toMatchObject({ finish: 'glass', closure: 'dropper' });
    const bad = parseModelPromptDraft({ ...base, type: 'primitive', shape: 'tube', finish: 'velvet', closure: 'pump' }, 0, 'tuýp');
    expect(bad).toMatchObject({ finish: 'satin', closure: null });
  });

  it('dáng lạ hoặc thiếu reason → null', () => {
    expect(parseModelPromptDraft({ ...base, type: 'primitive', shape: 'cone' }, 3, 'x')).toBeNull();
    expect(parseModelPromptDraft({ type: 'library', library_index: 1 }, 3, 'x')).toBeNull();
  });
});

describe('softGoodsFallback', () => {
  const lib = [
    { name: 'Áo thun (theo loại)', kind: 'garment' as const, category_key: 't_shirt' },
    { name: 'Phụ kiện trong hộp (theo loại)', kind: 'rigid' as const, category_key: 'accessory' },
  ];

  it('hàng mềm (mũ lưỡi trai, dép, khăn) → khung phụ kiện', () => {
    expect(softGoodsFallback('mũ lưỡi trai', lib)).toBe(1);
    expect(softGoodsFallback('Dép quai ngang đen', lib)).toBe(1);
    expect(softGoodsFallback('khăn lụa', lib)).toBe(1);
    expect(softGoodsFallback('mũ bucket', lib)).toBe(1);
    expect(softGoodsFallback('ví da nam', lib)).toBe(1);
  });

  it('chai, lọ, hũ giữ hình cơ bản; thư viện thiếu khung phụ kiện thì không đổi', () => {
    expect(softGoodsFallback('lọ serum thuỷ tinh', lib)).toBeNull();
    expect(softGoodsFallback('hũ kem dưỡng', lib)).toBeNull();
    expect(softGoodsFallback('mũ lưỡi trai', lib.slice(0, 1))).toBeNull();
  });
});

describe('softGoodsFallback — khung phụ kiện cụ thể', () => {
  const lib = [
    { name: 'Áo thun (theo loại)', kind: 'garment' as const, category_key: 't_shirt' },
    { name: 'Phụ kiện trong hộp (theo loại)', kind: 'rigid' as const, category_key: 'accessory' },
    { name: 'Mũ lưỡi trai', kind: 'rigid' as const, category_key: null },
    { name: 'Mũ vành / bucket', kind: 'rigid' as const, category_key: null },
    { name: 'Dép / sandal', kind: 'rigid' as const, category_key: null },
  ];

  it('AI chọn hình cơ bản hoặc khung chung → khung cụ thể', () => {
    expect(softGoodsFallback('mũ lưỡi trai đẹp', lib, null)).toBe(2);
    expect(softGoodsFallback('mũ lưỡi trai đẹp', lib, 1)).toBe(2);
    expect(softGoodsFallback('mũ bucket kaki', lib, 1)).toBe(3);
    expect(softGoodsFallback('nón cói đi biển', lib, null)).toBe(3);
    expect(softGoodsFallback('Dép quai ngang', lib, 1)).toBe(4);
  });

  it('AI chọn khung khác hợp lý thì giữ; khung chưa có trong thư viện thì về khung chung', () => {
    expect(softGoodsFallback('áo thun in hình mũ', lib, 0)).toBeNull();
    expect(softGoodsFallback('ví da nam', lib, null)).toBe(1);
    expect(softGoodsFallback('ví da nam', lib, 1)).toBeNull();
  });
});
