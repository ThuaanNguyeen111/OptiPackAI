import { expandToUnits } from '../../packaging/engine/units';
import { customBox } from '../../packaging/engine/scenarios/order-scenarios';
import type { Placement } from '../../packaging/engine/types';
import { DEFAULT_CHARGE_RULE } from './objective';
import { verifyParcel, type ParcelToVerify } from './verify-plan';

// 2 khối 10 cm, 200 g. Thùng lòng 30×22×11 cm → ngoài 31×23×12 cm.
const units = expandToUnits([
  {
    sku: 'CUBE',
    quantity: 2,
    length_cm: 10,
    width_cm: 10,
    height_cm: 10,
    weight_kg: 0.2,
    is_fragile: false,
    orientation_rule: 'any',
    max_stack_load_kg: 5,
    product_category: null,
  },
]);
const box = customBox('S', [300, 220, 110]);
const at = (i: number, x: number): Placement => ({
  item_key: units[i]?.item_key ?? '',
  sku: 'CUBE',
  step: i + 1,
  x,
  y: 0,
  z: 0,
  dx: 100,
  dy: 100,
  dz: 100,
  orientation: 'LWH',
});
const parcel = (over: Partial<ParcelToVerify> = {}): ParcelToVerify => ({
  box,
  units,
  placements: [at(0, 0), at(1, 100)],
  weight_g: 1240,
  weight_source: 'estimated',
  stored_volumetric_g: 1712,
  rule_snapshot: true,
  ...over,
});

describe('verifyParcel (AOFP-575)', () => {
  it('công thức cước ra đúng số bấm tay được', () => {
    // 31×23×12 cm = 8556 cm³ ÷ 5000 = 1,7112 kg → làm tròn lên gam 1712; max(1240, 1712) → bậc 500 g = 2000.
    const { formula } = verifyParcel(parcel(), DEFAULT_CHARGE_RULE);
    expect(formula).toMatchObject({ divisor: 5000, volumetric_g: 1712, weight_g: 1240, step_g: 500, billable_g: 2000, matches: true });
  });

  it('kiện hợp lệ → không vi phạm', () => {
    expect(verifyParcel(parcel(), DEFAULT_CHARGE_RULE).violations).toEqual([]);
  });

  it('hai món chồng lên nhau → OVERLAP', () => {
    const codes = verifyParcel(parcel({ placements: [at(0, 0), at(1, 50)] }), DEFAULT_CHARGE_RULE).violations?.map((v) => v.code);
    expect(codes).toContain('OVERLAP');
  });

  it('cân quy đổi đã lưu lệch số tính lại → matches = false', () => {
    expect(verifyParcel(parcel({ stored_volumetric_g: 1500 }), DEFAULT_CHARGE_RULE).formula.matches).toBe(false);
  });

  it('không có tọa độ → không kiểm hình học, vẫn tính công thức', () => {
    const result = verifyParcel(parcel({ placements: [] }), DEFAULT_CHARGE_RULE);
    expect(result.violations).toBeNull();
    expect(result.formula.billable_g).toBe(2000);
  });
});
