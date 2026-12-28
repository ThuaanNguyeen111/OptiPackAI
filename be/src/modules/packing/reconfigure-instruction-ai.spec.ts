import { parseReconfigureInstruction } from './reconfigure-instruction-ai.service';

describe('parseReconfigureInstruction (AOFP-881)', () => {
  it('lót đáy: giữ loại vật tư, kéo số lớp về 1–3, kiện không tồn tại coi như mọi kiện', () => {
    expect(parseReconfigureInstruction({ action: 'set_bottom_pad', parcel_no: 0, material_type: 'bubble_wrap', layers: 1, unsupported: [] }, 2)).toEqual({
      action: 'set_bottom_pad',
      parcel_no: null,
      material_type: 'bubble_wrap',
      layers: 1,
      unsupported: [],
    });
    expect(parseReconfigureInstruction({ action: 'set_bottom_pad', parcel_no: 2, material_type: 'kraft_paper', layers: 9, unsupported: ['  chèn hông chưa làm được '] }, 2)).toEqual({
      action: 'set_bottom_pad',
      parcel_no: 2,
      material_type: 'kraft_paper',
      layers: 3,
      unsupported: ['chèn hông chưa làm được'],
    });
    expect(parseReconfigureInstruction({ action: 'set_bottom_pad', parcel_no: 7, material_type: 'air_pillow', layers: 0, unsupported: [] }, 2)).toMatchObject({ parcel_no: null, layers: 1 });
  });

  it('bỏ lớp lót / không có gì làm được: không mang vật tư; sai định dạng hoặc vật tư lạ → null', () => {
    expect(parseReconfigureInstruction({ action: 'remove_bottom_pad', parcel_no: 1, material_type: 'bubble_wrap', layers: 1, unsupported: [] }, 2)).toEqual({
      action: 'remove_bottom_pad',
      parcel_no: 1,
      material_type: null,
      layers: null,
      unsupported: [],
    });
    expect(parseReconfigureInstruction({ action: 'none', parcel_no: 0, material_type: 'bubble_wrap', layers: 1, unsupported: ['đổi thùng'] }, 1)).toMatchObject({ action: 'none', unsupported: ['đổi thùng'] });
    expect(parseReconfigureInstruction({ action: 'set_bottom_pad', parcel_no: 0, material_type: 'foam', layers: 1, unsupported: [] }, 1)).toBeNull();
    expect(parseReconfigureInstruction({ action: 'wrap_everything' }, 1)).toBeNull();
    expect(parseReconfigureInstruction('lót đáy', 1)).toBeNull();
  });
});
