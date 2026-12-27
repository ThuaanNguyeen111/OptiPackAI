import { BRAND_BOX_MATERIAL_RULES, DEFAULT_MATERIAL_RULES, selectMaterials, SHARP_EDGE_MATERIAL_RULES, withBrandBoxRules } from './material-selector';
import { packOrder } from './greedy-packer';
import { UPRIGHT_ORIENTATIONS } from './types';
import type {
  BoxSpec,
  MaterialPlanning,
  MaterialSpec,
  PackingUnit,
} from './types';

function unit(key: string, overrides: Partial<PackingUnit> = {}): PackingUnit {
  return {
    item_key: key,
    sku: key.split('#')[0] ?? key,
    length_mm: 300,
    width_mm: 200,
    height_mm: 100,
    weight_g: 500,
    is_fragile: false,
    orientations: UPRIGHT_ORIENTATIONS,
    max_stack_load_g: 5000,
    product_category: null,
    ...overrides,
  };
}

const shoe = (n: number): PackingUnit =>
  unit(`GIAY#${String(n)}`, { product_category: 'shoes' });
const shirt = (n: number): PackingUnit =>
  unit(`AO#${String(n)}`, {
    product_category: 't_shirt',
    height_mm: 30,
    weight_g: 200,
  });

const foam: MaterialSpec = {
  code: 'FOAM',
  name: 'Góc xốp',
  type: 'foam_corner',
  unit: 'cái',
  weight_g_per_unit: 5,
  price_vnd_per_unit: 300,
};
const catalog: MaterialSpec[] = [
  foam,
  {
    code: 'DIV',
    name: 'Tấm ngăn',
    type: 'corrugated_divider',
    unit: 'tấm',
    weight_g_per_unit: 40,
    price_vnd_per_unit: 1000,
  },
  {
    code: 'BUB',
    name: 'Xốp hơi',
    type: 'bubble_wrap',
    unit: 'tấm',
    weight_g_per_unit: 10,
    price_vnd_per_unit: 800,
  },
  {
    code: 'PILLOW',
    name: 'Gối hơi',
    type: 'air_pillow',
    unit: 'cái',
    weight_g_per_unit: 3,
    price_vnd_per_unit: 400,
  },
  {
    code: 'TAPE',
    name: 'Tem dễ vỡ',
    type: 'fragile_tape',
    unit: 'cái',
    weight_g_per_unit: 1,
    price_vnd_per_unit: 200,
  },
];
const planning: MaterialPlanning = { catalog, rules: DEFAULT_MATERIAL_RULES };

function qty(
  units: PackingUnit[],
  fill: number,
  p: MaterialPlanning = planning,
  innerVolumeMm3 = 0,
): Record<string, number> {
  return Object.fromEntries(
    selectMaterials(units, fill, p, innerVolumeMm3).map((l) => [l.code, l.quantity]),
  );
}

/** Lòng thùng 40×30×25 cm = 30 L. */
const BOX_30L = 400 * 300 * 250;

describe('selectMaterials (28/09/2026)', () => {
  it('1 hộp giày: 4 góc xốp + tem cảnh báo, không có tấm ngăn', () => {
    expect(qty([shoe(1)], 0.9)).toEqual({ FOAM: 4, TAPE: 1 });
  });

  it('≥ 2 hộp giày chung thùng: thêm tấm ngăn = số hộp − 1, góc xốp theo từng hộp', () => {
    expect(qty([shoe(1), shoe(2), shoe(3)], 0.9)).toEqual({
      FOAM: 12,
      DIV: 2,
      TAPE: 1,
    });
  });

  it('hàng dễ vỡ: bọc xốp mỗi món + tem', () => {
    const fragileShirts = [shirt(1), shirt(2)].map((u) => ({
      ...u,
      is_fragile: true,
    }));
    expect(qty(fragileShirts, 0.9)).toEqual({ BUB: 2, TAPE: 1 });
  });

  it('chỉ quần áo thường, thùng vừa vặn: không cần vật tư nào', () => {
    expect(qty([shirt(1), shirt(2)], 0.8)).toEqual({});
  });

  describe('gối hơi lấp đến độ kín 90% ở kiện có hàng dễ vỡ (AOFP-344, AOFP-345)', () => {
    const glass = unit('KINH#1', { product_category: 'accessory', is_fragile: true, height_mm: 60, weight_g: 150 });
    const shirts = [shirt(1), glass];

    it('kiện không có hàng dễ vỡ → không chèn gối', () => {
      expect(qty([shirt(1)], 0.2, planning, BOX_30L)).toEqual({});
    });

    it('số gối = phần còn thiếu tới 90% lòng thùng ÷ 800 ml, làm tròn lên', () => {
      expect(qty(shirts, 0.6, planning, BOX_30L)).toMatchObject({ PILLOW: 12 }); // thiếu 9 L → 11,25
      expect(qty(shirts, 0.2, planning, BOX_30L)).toMatchObject({ PILLOW: 27 }); // thiếu 21 L → 26,25
    });

    it('hàng đã kín ≥ 90% → không chèn', () => {
      expect(qty(shirts, 0.9, planning, BOX_30L).PILLOW).toBeUndefined();
      expect(qty(shirts, 0.95, planning, BOX_30L).PILLOW).toBeUndefined();
    });

    it('thiếu đúng bằng 1 gối thì chỉ 1 gối (không làm tròn lên do sai số)', () => {
      expect(qty(shirts, 0.8, planning, 8_000_000)).toMatchObject({ PILLOW: 1 }); // thiếu 0,8 L
    });

    it('không biết lòng thùng (túi niêm phong) → không chèn gối', () => {
      expect(qty(shirts, 0.2, planning).PILLOW).toBeUndefined();
    });
  });

  describe('giấy kraft / giấy pelure (AOFP-224, PACKAGING_STANDARD §7)', () => {
    const paper: MaterialPlanning = {
      catalog: [
        ...catalog,
        { code: 'KRAFT', name: 'Giấy kraft', type: 'kraft_paper', unit: 'tờ', weight_g_per_unit: 15, price_vnd_per_unit: 300 },
        { code: 'TISSUE', name: 'Giấy pelure', type: 'tissue_paper', unit: 'tờ', weight_g_per_unit: 5, price_vnd_per_unit: 200 },
      ],
      rules: DEFAULT_MATERIAL_RULES,
    };
    const dress = unit('DAM#1', { product_category: 'dress', height_mm: 30, weight_g: 300 });
    const bag = unit('TUI#1', { product_category: 'bag', weight_g: 600 });

    it('giấy kraft không lấp trống nữa (AOFP-344)', () => {
      expect(qty([shirt(1)], 0.6, paper, BOX_30L).KRAFT).toBeUndefined();
    });

    it('đầm được lót giấy pelure; túi xách thêm giấy kraft nhồi giữ form', () => {
      expect(qty([dress], 0.9, paper)).toEqual({ TISSUE: 1 });
      expect(qty([bag], 0.9, paper)).toEqual({ KRAFT: 1, TISSUE: 1 });
    });
  });

  it('danh mục thiếu loại vật tư mà luật cần → bỏ qua luật đó, không lỗi', () => {
    const noFoam: MaterialPlanning = {
      catalog: catalog.filter((c) => c.type !== 'foam_corner'),
      rules: DEFAULT_MATERIAL_RULES,
    };
    expect(qty([shoe(1)], 0.9, noFoam)).toEqual({ TAPE: 1 });
  });

  it('nhiều vật tư cùng loại: lấy mã nhỏ nhất theo chữ cái (xác định)', () => {
    const twoFoams: MaterialPlanning = {
      catalog: [
        { ...foam, code: 'FOAM-Z', price_vnd_per_unit: 1 },
        { ...foam, code: 'FOAM-A', price_vnd_per_unit: 999 },
      ],
      rules: DEFAULT_MATERIAL_RULES,
    };
    const lines = selectMaterials([shoe(1)], 0.9, twoFoams);
    expect(lines.map((l) => l.code)).toEqual(['FOAM-A']);
  });

  it('cộng dồn khi 2 luật cùng sinh 1 loại vật tư; tính khối lượng + giá', () => {
    const rules: MaterialPlanning = {
      catalog,
      rules: [
        {
          material_type: 'foam_corner',
          applies_to: 'shoes',
          basis: 'per_unit',
          quantity: 4,
        },
        {
          material_type: 'foam_corner',
          applies_to: 'fragile',
          basis: 'per_unit',
          quantity: 1,
        },
      ],
    };
    const units = [shoe(1), { ...shirt(1), is_fragile: true }];
    const [line] = selectMaterials(units, 0.9, rules);
    expect(line).toMatchObject({
      code: 'FOAM',
      quantity: 5,
      weight_g: 25,
      cost_vnd: 1500,
    });
  });

  it('không có món nào thuộc nhóm → luật không sinh vật tư (kể cả per_carton)', () => {
    expect(qty([], 0.5)).toEqual({});
  });
});

describe('packOrder + vật tư (28/09/2026)', () => {
  const box: BoxSpec = {
    code: 'M',
    name: 'Thùng M',
    inner: { length_mm: 400, width_mm: 300, height_mm: 250 },
    outer: { length_mm: 406, width_mm: 306, height_mm: 256 },
    tare_g: 200,
    max_load_g: 10000,
    price_vnd: 4500,
  };

  it('không truyền materials → không có vật tư, cân = hàng + bì (test hình học thuần không đổi)', () => {
    const result = packOrder([shoe(1)], [box]);
    expect(result.status).toBe('ok');
    if (result.status !== 'ok') return;
    expect(result.materials).toEqual([]);
    expect(result.materials_weight_g).toBe(0);
    expect(result.estimated_package_weight_g).toBe(700);
  });

  it('có materials → vật tư vào kết quả và cộng vào cân ước tính, giá vật tư được tổng hợp', () => {
    const result = packOrder([shoe(1)], [box], { materials: planning });
    expect(result.status).toBe('ok');
    if (result.status !== 'ok') return;
    // Hộp giày không dễ vỡ nên không chèn gối (AOFP-345): 4 góc xốp (20 g, 1200đ) + 1 tem (1 g, 200đ).
    expect(result.materials_weight_g).toBe(21);
    expect(result.materials_cost_vnd).toBe(1400);
    expect(result.estimated_package_weight_g).toBe(500 + 200 + 21);
  });
});

/** AOFP-763 — hàng có hộp hãng: 4 góc xốp mỗi hộp + 1 băng keo chống bóc mỗi kiện. */
describe('luật vật tư cho hộp hãng', () => {
  const tape: MaterialSpec = { code: 'TAMPER', name: 'Băng keo chống bóc', type: 'tamper_tape', unit: 'đoạn', weight_g_per_unit: 2, price_vnd_per_unit: 500 };
  const planning: MaterialPlanning = { catalog: [...catalog, tape], rules: DEFAULT_MATERIAL_RULES };
  const brand = unit('TUI-HIEU#1', { brand_box: true, product_category: 'accessory' });

  it('món có hộp hãng → góc xốp ×4 và băng keo chống bóc ×1; món thường không có', () => {
    const lines = selectMaterials([brand], 0.9, planning);
    expect(lines.find((l) => l.type === 'foam_corner')?.quantity).toBe(4);
    expect(lines.find((l) => l.type === 'tamper_tape')?.quantity).toBe(1);
    expect(selectMaterials([unit('KHAC#1', { product_category: 'accessory' })], 0.9, planning).some((l) => l.type === 'tamper_tape')).toBe(false);
  });

  it('hộp giày có hộp hãng: theo luật hộp hãng, không cộng dồn thêm 4 góc xốp của luật giày', () => {
    const lines = selectMaterials([unit('GIAY#1', { brand_box: true, product_category: 'shoes' })], 0.9, planning);
    expect(lines.find((l) => l.type === 'foam_corner')?.quantity).toBe(4);
    expect(lines.find((l) => l.type === 'tamper_tape')?.quantity).toBe(1);
  });

  it('bộ luật Admin lưu trước khi có phạm vi hộp hãng được bù luật mặc định; đã có luật hộp hãng thì giữ nguyên', () => {
    const old = DEFAULT_MATERIAL_RULES.filter((r) => r.applies_to !== 'brand_box' && r.applies_to !== 'sharp_edge');
    expect(withBrandBoxRules(old).filter((r) => r.applies_to === 'brand_box')).toEqual(BRAND_BOX_MATERIAL_RULES);
    const custom = [...old, ...SHARP_EDGE_MATERIAL_RULES, { material_type: 'tamper_tape' as const, applies_to: 'brand_box' as const, basis: 'per_carton' as const, quantity: 2 }];
    expect(withBrandBoxRules(custom)).toBe(custom);
  });
});

/** AOFP-763 — món có cạnh sắc: bọc xốp hơi riêng. */
describe('luật vật tư cho hàng có cạnh sắc', () => {
  const planning: MaterialPlanning = { catalog, rules: DEFAULT_MATERIAL_RULES };

  it('món cạnh sắc → 1 xốp hơi mỗi món; hàng dễ vỡ có cạnh sắc không bị bọc hai lần', () => {
    const wrap = (units: PackingUnit[]): number | undefined => selectMaterials(units, 0.9, planning).find((l) => l.type === 'bubble_wrap')?.quantity;
    expect(wrap([unit('MOC#1', { sharp_edges: true }), unit('MOC#2', { sharp_edges: true })])).toBe(2);
    expect(wrap([unit('KINH#1', { sharp_edges: true, is_fragile: true })])).toBe(1);
    expect(wrap([unit('AO#1')])).toBeUndefined();
  });

  it('bộ luật cũ được bù cả luật hộp hãng lẫn luật cạnh sắc', () => {
    const old = DEFAULT_MATERIAL_RULES.filter((r) => r.applies_to !== 'brand_box' && r.applies_to !== 'sharp_edge');
    expect(withBrandBoxRules(old).filter((r) => r.applies_to === 'sharp_edge')).toEqual(SHARP_EDGE_MATERIAL_RULES);
    expect(withBrandBoxRules(DEFAULT_MATERIAL_RULES)).toBe(DEFAULT_MATERIAL_RULES);
  });
});
