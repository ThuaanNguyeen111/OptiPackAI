import { parseModelPromptDraft } from './model-prompt-ai.service';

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
