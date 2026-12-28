import { PAD_LAYER_MM, padLayerMm } from './bottom-pad.util';

describe('padLayerMm — độ dày một lớp lót đáy (AOFP-881)', () => {
  it('lấy độ dày khai ở danh mục; chưa khai (null / thiếu / 0) thì dùng mặc định theo loại', () => {
    expect(padLayerMm('bubble_wrap', { thickness_mm: 8 })).toBe(8);
    expect(padLayerMm('tissue_paper', { thickness_mm: 0.1 })).toBe(0.1);
    expect(padLayerMm('bubble_wrap', { thickness_mm: null })).toBe(PAD_LAYER_MM.bubble_wrap);
    expect(padLayerMm('air_pillow', {})).toBe(PAD_LAYER_MM.air_pillow);
    expect(padLayerMm('kraft_paper', { thickness_mm: 0 })).toBe(PAD_LAYER_MM.kraft_paper);
    expect(padLayerMm('kraft_paper', undefined)).toBe(PAD_LAYER_MM.kraft_paper);
  });
});
