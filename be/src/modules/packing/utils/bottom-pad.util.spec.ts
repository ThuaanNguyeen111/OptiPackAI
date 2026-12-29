import { expandToUnits } from '../../packaging/engine/units';
import { customBox, item } from '../../packaging/engine/scenarios/order-scenarios';
import { solveOrder } from '../solver/solve-order';
import { PAD_LAYER_MM, allOnPad, canRestOnPad, easeOnPad, lowerBox, padCreditMm, padLayerMm } from './bottom-pad.util';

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

describe('lớp lót làm thay đệm phía dưới của món dễ vỡ đặt đứng (AOFP-881)', () => {
  // Ca thật NG-261221-E96EA10576: kính 16 × 7 × 6 cm, dễ vỡ, chỉ đặt đứng; đệm 5 mm mỗi phía → 170 × 80 × 70 mm.
  const glasses = expandToUnits([item('KINH', [16, 7, 6], 0.15, { qty: 2, fragile: true, upright: true, category: 'accessory' })], { fragileCushionMm: 5 });
  const shirt = expandToUnits([item('AO', [22, 15, 2], 0.2, { category: 'shirt' })]);
  const box = customBox('CTN-127', [300, 230, 70], 5000);

  it('phần lớp lót thay được: tối đa bằng đệm một phía; chỉ món dễ vỡ đặt đứng được bớt chiều cao', () => {
    expect(padCreditMm(5, 5)).toBe(5);
    expect(padCreditMm(1, 5)).toBe(1);
    expect(padCreditMm(20, 5)).toBe(5);
    expect(padCreditMm(5, 0)).toBe(0);
    expect(glasses.every(canRestOnPad)).toBe(true);
    expect(shirt.some(canRestOnPad)).toBe(false);
    // Món dễ vỡ xoay được mọi hướng thì không bớt (chiều cao có thể thành cạnh bên).
    const loose = expandToUnits([item('LY', [10, 10, 10], 0.2, { fragile: true })], { fragileCushionMm: 5 });
    expect(loose.some(canRestOnPad)).toBe(false);
    const eased = easeOnPad([...glasses, ...shirt], 5);
    expect(eased.map((u) => u.height_mm)).toEqual([65, 65, shirt[0]?.height_mm]);
    expect(easeOnPad(glasses, 0)).toBe(glasses);
  });

  it('thùng cao đúng bằng kính + đệm (70 mm): lót 5 mm vẫn vừa khi lớp lót thay đệm dưới, kính nằm ngay trên lớp lót', () => {
    const lowered = lowerBox(box, 5);
    // Không bớt đệm dưới: kính 70 mm không lọt lòng còn 65 mm.
    expect(solveOrder([...glasses, ...shirt], [lowered], { maxEvaluations: 600 }).status).not.toBe('ok');
    const eased = easeOnPad([...glasses, ...shirt], padCreditMm(5, 5));
    const solved = solveOrder(eased, [lowered], { maxEvaluations: 600 });
    expect(solved.status).toBe('ok');
    expect(solved.parcels).toHaveLength(1);
    expect(allOnPad(eased, solved.parcels[0]?.placements ?? [])).toBe(true);
    // Món đã bớt đệm mà bị đặt chồng lên món khác thì không hợp lệ → nơi gọi phải xếp lại không bớt.
    expect(allOnPad(eased, [{ item_key: 'KINH#1', z: 20 }])).toBe(false);
    // Lót dày 20 mm (gối hơi): chỉ thay được 5 mm đệm, kính 65 mm không lọt lòng còn 50 mm.
    expect(solveOrder(easeOnPad([...glasses, ...shirt], padCreditMm(20, 5)), [lowerBox(box, 20)], { maxEvaluations: 600 }).status).not.toBe('ok');
  });
});

