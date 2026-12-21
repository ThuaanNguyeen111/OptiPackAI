import { ProductCategory } from '../../../common/enums/product-category.enum';
import { packOrder } from './greedy-packer';
import { lowerBoundCartons } from './lower-bound';
import { expandToUnits } from './units';
import { validateCandidate } from './validator';
import type { BoxSpec, PackingUnit, Placement } from './types';
import { ALL_ORIENTATIONS } from './types';

/**
 * Luật xếp chồng. (16/11/2026) từng cấm hàng cứng nằm trên quần áo; AOFP-345
 * (26/11/2026, user chốt) bỏ luật đó để thùng đầy hơn: hàng cứng được nằm thẳng
 * trên quần áo, không lót gì. Hàng dễ vỡ không được đè gì lên, trừ quần áo khi
 * SKU có khai sức chịu đè (22/12/2026, user chốt).
 */
function unit(
  key: string,
  [l, w, h]: [number, number, number],
  weight: number,
  opts: { category?: string; fragile?: boolean; maxStack?: number | null } = {},
): PackingUnit {
  return {
    item_key: key,
    sku: key.split('#')[0] ?? key,
    length_mm: l,
    width_mm: w,
    height_mm: h,
    weight_g: weight,
    is_fragile: opts.fragile ?? false,
    orientations: ALL_ORIENTATIONS,
    max_stack_load_g: opts.maxStack === undefined ? 5000 : opts.maxStack,
    product_category: opts.category ?? null,
  };
}

const box: BoxSpec = {
  code: 'B',
  name: 'B',
  inner: { length_mm: 400, width_mm: 300, height_mm: 300 },
  outer: { length_mm: 410, width_mm: 310, height_mm: 310 },
  tare_g: 180,
  max_load_g: 20000,
  price_vnd: null,
};

function place(u: PackingUnit, step: number, [x, y, z]: [number, number, number]): Placement {
  return { item_key: u.item_key, sku: u.sku, step, x, y, z, dx: u.length_mm, dy: u.width_mm, dz: u.height_mm, orientation: 'LWH' };
}

const shirt = unit('AO#1', [300, 200, 40], 200, { category: ProductCategory.T_SHIRT });
const shoe = unit('GIAY#1', [300, 200, 120], 900, { category: ProductCategory.SHOES });
const glasses = unit('KINH#1', [160, 70, 50], 150, { category: ProductCategory.ACCESSORY, fragile: true, maxStack: null });

const codes = (placements: Placement[], units: PackingUnit[]): string[] =>
  validateCandidate(units, box, placements).map((v) => v.code);

describe('Luật xếp chồng — packOrder', () => {
  it('áo phủ kín đáy thùng: giày được đặt lên áo (AOFP-345)', () => {
    const smallShoe = unit('GIAY#9', [150, 100, 100], 100, { category: ProductCategory.SHOES });
    const tight: BoxSpec = { ...box, code: 'TIGHT', inner: { length_mm: 300, width_mm: 200, height_mm: 140 } };
    expect(packOrder([shirt, smallShoe], [tight]).status).toBe('ok');
  });
});

describe('Luật xếp chồng — validator', () => {
  it('hộp giày đặt lên áo là hợp lệ (AOFP-345)', () => {
    expect(codes([place(shirt, 1, [0, 0, 0]), place(shoe, 2, [0, 0, 40])], [shirt, shoe])).toEqual([]);
  });

  it('áo đặt lên hộp giày là hợp lệ', () => {
    expect(codes([place(shoe, 1, [0, 0, 0]), place(shirt, 2, [0, 0, 120])], [shirt, shoe])).toEqual([]);
  });

  it('hộp giày nửa trên hộp giày, nửa trên áo cao bằng nhau là hợp lệ (AOFP-345)', () => {
    const shoeBase = unit('GIAY#2', [150, 200, 40], 300, { category: ProductCategory.SHOES });
    const halfShirt = unit('AO#2', [150, 200, 40], 200, { category: ProductCategory.T_SHIRT });
    expect(
      codes(
        [place(shoeBase, 1, [0, 0, 0]), place(halfShirt, 2, [150, 0, 0]), place(shoe, 3, [0, 0, 40])],
        [shoeBase, halfShirt, shoe],
      ),
    ).toEqual([]);
  });

  it('vẫn không được đặt gì lên hàng dễ vỡ', () => {
    expect(codes([place(glasses, 1, [0, 0, 0]), place(shirt, 2, [0, 0, 50])], [glasses, shirt])).toContain(
      'STACK_LOAD_EXCEEDED',
    );
  });

  describe('hàng dễ vỡ có khai sức chịu đè', () => {
    const hardCase = unit('KINH#1', [300, 200, 50], 150, { category: ProductCategory.ACCESSORY, fragile: true, maxStack: 1000 });
    const small = unit('HOP#1', [100, 100, 50], 100, { category: ProductCategory.ACCESSORY });

    it('quần áo trong mức tải: hợp lệ; quá mức: chặn', () => {
      const layout = [place(hardCase, 1, [0, 0, 0]), place(shirt, 2, [0, 0, 50])];
      expect(codes(layout, [hardCase, shirt])).toEqual([]);
      expect(codes(layout, [{ ...hardCase, max_stack_load_g: 199 }, shirt])).toEqual(['STACK_LOAD_EXCEEDED']);
    });

    it('hàng cứng vẫn bị chặn, kể cả nằm lên qua một lớp áo', () => {
      expect(codes([place(hardCase, 1, [0, 0, 0]), place(small, 2, [0, 0, 50])], [hardCase, small])).toEqual(['STACK_LOAD_EXCEEDED']);
      expect(
        codes([place(hardCase, 1, [0, 0, 0]), place(shirt, 2, [0, 0, 50]), place(small, 3, [0, 0, 90])], [hardCase, shirt, small]),
      ).toEqual(['STACK_LOAD_EXCEEDED']);
    });

    it('cận dưới không còn đòi mọi món nằm sát sàn', () => {
      const floor: BoxSpec = { ...box, inner: { length_mm: 300, width_mm: 200, height_mm: 110 } };
      const flat = (u: PackingUnit): PackingUnit => ({ ...u, orientations: ['LWH'] });
      expect(lowerBoundCartons([hardCase, shirt].map(flat), [floor])).toBe(1);
      expect(lowerBoundCartons([hardCase, shirt].map((u) => flat({ ...u, max_stack_load_g: null })), [floor])).toBe(2);
      // Chỉ có hàng cứng để đặt lên → vẫn như không chịu đè.
      expect(lowerBoundCartons([hardCase, { ...hardCase, item_key: 'KINH#2' }].map(flat), [floor])).toBe(2);
    });
  });

  it('quần áo dễ vỡ để trống sức chịu đè: không nhận mức mặc định 5 kg', () => {
    const item = { sku: 'VAY', quantity: 1, length_cm: 30, width_cm: 22, height_cm: 1, weight_kg: 0.2, product_category: ProductCategory.DRESS };
    expect(expandToUnits([{ ...item, is_fragile: true }])[0]?.max_stack_load_g).toBeNull();
    expect(expandToUnits([{ ...item, is_fragile: false }])[0]?.max_stack_load_g).toBe(5000);
  });

  it('hàng dễ vỡ được nằm trên áo', () => {
    expect(codes([place(shirt, 1, [0, 0, 0]), place(glasses, 2, [0, 0, 40])], [shirt, glasses])).toEqual([]);
  });

  it('áo chồng lên áo là hợp lệ', () => {
    const shirt2 = unit('AO#2', [300, 200, 40], 200, { category: ProductCategory.T_SHIRT });
    expect(codes([place(shirt, 1, [0, 0, 0]), place(shirt2, 2, [0, 0, 40])], [shirt, shirt2])).toEqual([]);
  });
});
