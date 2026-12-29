import { expandToUnits } from '../packaging/engine/units';
import { customBox, item } from '../packaging/engine/scenarios/order-scenarios';
import { whyNotFit } from './packing-plan.service';

describe('whyNotFit — vì sao không xếp vừa dù thể tích còn trống (AOFP-881)', () => {
  // Ca thật NG-261221-E96EA10576: áo khoác gập hết mức còn 22 × 15 × 2 cm, kính 17 × 8 × 7 cm.
  const jacket = expandToUnits([item('KHOAC', [44, 30, 0.5], 0.6, { fold: true, category: 'jacket' })]);
  const glasses = expandToUnits([item('KINH', [17, 8, 7], 0.15, { category: 'accessory' })]);

  it('có món không lọt lòng thùng ở mọi hướng và mọi mức gập: nêu món đó và dáng gọn nhất của nó', () => {
    const text = whyNotFit(1, customBox('CTN-026', [200, 200, 100]), [...glasses, ...jacket]);
    expect(text).toBe(
      'Kiện 1 (CTN-026): KHOAC không lọt lòng thùng 20 × 20 × 10 cm dù đã thử mọi hướng và gập hết mức (gọn nhất còn 22 × 15 × 2 cm) — chọn thùng lớn hơn hoặc chuyển món này sang kiện khác.',
    );
  });

  it('món nào cũng lọt nhưng hàng chiếm gần hết thể tích: nói rõ là quá khít; còn rộng thì không có lý do riêng', () => {
    const many = expandToUnits([item('KINH', [17, 8, 7], 0.15, { qty: 4, category: 'accessory' })]);
    expect(whyNotFit(2, customBox('BOX-A', [200, 200, 100]), many)).toBe(
      'Kiện 2 (BOX-A): tổng thể tích hàng bằng khoảng 95% lòng thùng, tức thùng chỉ còn trống 5% (khoảng 192 cm³). Mỗi món là một khối có hình dạng riêng nên xếp cạnh nhau luôn còn khe hở, chừng đó chỗ trống không đủ — chọn thùng lớn hơn hoặc chuyển bớt món sang kiện khác.',
    );
    expect(whyNotFit(2, customBox('BOX-B', [400, 300, 200]), many)).toBeNull();
  });
});
