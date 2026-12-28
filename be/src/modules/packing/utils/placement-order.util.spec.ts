import {
  describeOrderViolation,
  unitNamer,
  firstOrderViolation,
  isSameItems,
  orderByTypes,
  reorderSteps,
  supportsOf,
  typeSequenceOf,
  type OrderedPlacement,
} from './placement-order.util';

/** AOFP-772 — món đỡ bên dưới phải được đặt trước món nằm trên nó. */
describe('thứ tự đặt món', () => {
  const at = (item_key: string, step: number, x: number, z: number, dz = 50): OrderedPlacement => ({ item_key, step, x, y: 0, z, dx: 100, dy: 100, dz });
  // Hộp kính sát đáy bên trái; áo A nằm trên hộp kính; áo B sát đáy bên phải; áo C nằm trên cả hộp kính lẫn áo B.
  const glasses = at('KINH#1', 1, 0, 0);
  const teeA = at('AO-A#1', 2, 0, 50);
  const teeB = at('AO-B#1', 3, 100, 0);
  const wide: OrderedPlacement = { item_key: 'AO-C#1', step: 4, x: 50, y: 0, z: 100, dx: 100, dy: 100, dz: 30 };
  const tallB = { ...teeB, dz: 100 };
  const stackA = { ...teeA };

  it('món đỡ tính theo hình học: sát đáy thì không cần ai đỡ', () => {
    const supports = supportsOf([glasses, teeA, teeB]);
    expect(supports.get('KINH#1')).toEqual([]);
    expect(supports.get('AO-A#1')).toEqual(['KINH#1']);
    expect(supports.get('AO-B#1')).toEqual([]);
  });

  it('thứ tự hợp lệ → null, kể cả khi đổi chỗ hai món cùng sát đáy', () => {
    expect(firstOrderViolation([glasses, teeA, teeB], ['KINH#1', 'AO-A#1', 'AO-B#1'])).toBeNull();
    expect(firstOrderViolation([glasses, teeA, teeB], ['AO-B#1', 'KINH#1', 'AO-A#1'])).toBeNull();
  });

  it('đặt món nằm trên trước món đỡ → báo đúng bước sai và món còn thiếu', () => {
    const violation = firstOrderViolation([glasses, teeA, teeB], ['AO-B#1', 'AO-A#1', 'KINH#1']);
    expect(violation).toEqual({ step: 2, item_key: 'AO-A#1', missing: ['KINH#1'] });
    const names: Record<string, string> = { 'AO-A#1': 'áo thun AO-A', 'KINH#1': 'hộp kính KINH' };
    expect(describeOrderViolation(violation as never, (key) => names[key] ?? key)).toBe(
      'Bước 2: áo thun AO-A nằm trên hộp kính KINH, phải đặt hộp kính KINH trước.',
    );
  });

  it('AOFP-848 — kiện có hai cái cùng SKU: câu báo ghi rõ "món n", không thành "X nằm trên X"', () => {
    const units = [
      { item_key: 'KHOAC#1', sku: 'KHOAC' },
      { item_key: '720000096/KHOAC#2', sku: 'KHOAC' },
      { item_key: 'KINH#1', sku: 'KINH' },
    ];
    const nameOf = unitNamer(units);
    expect([nameOf('KHOAC#1'), nameOf('720000096/KHOAC#2'), nameOf('KINH#1')]).toEqual(['KHOAC · món 1', 'KHOAC · món 2', 'KINH']);
    expect(describeOrderViolation({ step: 1, item_key: '720000096/KHOAC#2', missing: ['KHOAC#1'] }, nameOf)).toBe(
      'Bước 1: KHOAC · món 2 nằm trên KHOAC · món 1, phải đặt KHOAC · món 1 trước.',
    );
  });

  it('một món nằm trên nhiều món đỡ: phải đặt đủ mọi món đỡ trước', () => {
    const top = { ...wide, z: 100 };
    const layout = [{ ...glasses, dz: 100 }, tallB, top];
    expect(firstOrderViolation(layout, ['KINH#1', 'AO-C#1', 'AO-B#1'])).toEqual({ step: 2, item_key: 'AO-C#1', missing: ['AO-B#1'] });
    expect(firstOrderViolation(layout, ['AO-B#1', 'KINH#1', 'AO-C#1'])).toBeNull();
  });

  it('thứ tự phải gồm đúng mọi món của kiện, mỗi món một lần', () => {
    expect(isSameItems([glasses, stackA], ['AO-A#1', 'KINH#1'])).toBe(true);
    expect(isSameItems([glasses, stackA], ['KINH#1'])).toBe(false);
    expect(isSameItems([glasses, stackA], ['KINH#1', 'KINH#1'])).toBe(false);
    expect(isSameItems([glasses, stackA], ['KINH#1', 'LA#1'])).toBe(false);
  });

  it('đánh lại bước: giữ nguyên vị trí, chỉ đổi số bước', () => {
    const next = reorderSteps([glasses, teeA, teeB], ['AO-B#1', 'KINH#1', 'AO-A#1']);
    expect(next.map((p) => [p.item_key, p.step])).toEqual([['AO-B#1', 1], ['KINH#1', 2], ['AO-A#1', 3]]);
    expect(next.find((p) => p.item_key === 'AO-A#1')).toMatchObject({ x: 0, z: 50 });
    expect(glasses.step).toBe(1); // không sửa mảng gốc
  });

  it('luật theo loại sản phẩm: loại đứng trước trong luật đặt trước, cùng loại giữ thứ tự bộ giải, loại lạ đứng cuối', () => {
    const types: Record<string, string> = { 'KINH#1': 'accessory', 'AO-A#1': 'tshirt', 'AO-B#1': 'tshirt', 'MU#1': 'hat' };
    const typeOf = (key: string): string | null => types[key] ?? null;
    const layout = [glasses, teeA, teeB, at('MU#1', 4, 300, 0)];
    expect(orderByTypes(layout, typeOf, ['tshirt', 'accessory'])).toEqual(['AO-A#1', 'AO-B#1', 'KINH#1', 'MU#1']);
    expect(typeSequenceOf(['AO-B#1', 'KINH#1', 'AO-A#1'], typeOf)).toEqual(['tshirt', 'accessory']);
    expect(typeSequenceOf(['AO-B#1', 'LA#1'], typeOf)).toEqual([]);
  });
});
