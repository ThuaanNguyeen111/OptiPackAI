import { accessoryFrameFor } from './accessory-frames';

describe('accessoryFrameFor', () => {
  it('mũ len / beanie khớp khung beanie, không rơi vào "mũ" chung của mũ lưỡi trai', () => {
    for (const text of ['Mũ len', 'mũ len nữ có quả bông', 'Nón len trơn', 'Beanie basic', 'MŨ LEN BE']) {
      expect(accessoryFrameFor(text)?.path).toBe('/models/accessories/beanie.glb');
    }
  });

  it('các mũ khác giữ khung cũ', () => {
    expect(accessoryFrameFor('Mũ lưỡi trai')?.name).toBe('Mũ lưỡi trai');
    expect(accessoryFrameFor('mũ')?.name).toBe('Mũ lưỡi trai');
    expect(accessoryFrameFor('mũ vành cói')?.name).toBe('Mũ vành / bucket');
    expect(accessoryFrameFor('áo len cổ lọ')).toBeNull();
  });
});
