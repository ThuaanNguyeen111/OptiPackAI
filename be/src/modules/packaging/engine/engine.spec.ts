import { packOrder, packIntoBox, sortUnitsForPacking } from './greedy-packer';
import { validateCandidate } from './validator';
import { expandToUnits, cmToMmCeil, foldUnit } from './units';
import type { BoxSpec, Orientation, PackingUnit, Placement } from './types';
import { ALL_ORIENTATIONS, UPRIGHT_ORIENTATIONS } from './types';

function unit(
  key: string,
  [l, w, h]: [number, number, number],
  weight: number,
  opts: {
    orientations?: readonly Orientation[];
    maxStack?: number | null;
    fragile?: boolean;
  } = {},
): PackingUnit {
  return {
    item_key: key,
    sku: key.split('#')[0] ?? key,
    length_mm: l,
    width_mm: w,
    height_mm: h,
    weight_g: weight,
    is_fragile: opts.fragile ?? false,
    orientations: opts.orientations ?? ALL_ORIENTATIONS,
    max_stack_load_g: opts.maxStack ?? null,
  };
}

function box(
  code: string,
  inner: [number, number, number],
  outer?: [number, number, number],
): BoxSpec {
  const [l, w, h] = inner;
  const [ol, ow, oh] = outer ?? [l + 10, w + 10, h + 10];
  return {
    code,
    name: code,
    inner: { length_mm: l, width_mm: w, height_mm: h },
    outer: { length_mm: ol, width_mm: ow, height_mm: oh },
    tare_g: 180,
    max_load_g: 20000,
    price_vnd: null,
  };
}

function place(
  u: PackingUnit,
  step: number,
  [x, y, z]: [number, number, number],
  o: Orientation = 'LWH',
): Placement {
  return {
    item_key: u.item_key,
    sku: u.sku,
    step,
    x,
    y,
    z,
    dx: u.length_mm,
    dy: u.width_mm,
    dz: u.height_mm,
    orientation: o,
  };
}

describe('Engine đóng gói 3D — validator', () => {
  const a = unit('A#1', [100, 100, 100], 200);
  const b = unit('B#1', [100, 100, 100], 200);
  const cube = box('C', [300, 300, 300]);

  it('input rỗng → EMPTY_INPUT', () => {
    expect(validateCandidate([], cube, [])[0]?.code).toBe('EMPTY_INPUT');
  });

  it('chạm mặt là hợp lệ; lấn 1 mm là OVERLAP', () => {
    expect(
      validateCandidate([a, b], cube, [
        place(a, 1, [0, 0, 0]),
        place(b, 2, [100, 0, 0]),
      ]),
    ).toEqual([]);
    const v = validateCandidate([a, b], cube, [
      place(a, 1, [0, 0, 0]),
      place(b, 2, [99, 0, 0]),
    ]);
    expect(v.map((x) => x.code)).toContain('OVERLAP');
  });

  it('thiếu món / trùng món / vượt biên đều bị bắt', () => {
    expect(
      validateCandidate([a, b], cube, [place(a, 1, [0, 0, 0])]).map(
        (x) => x.code,
      ),
    ).toContain('MISSING_ITEM');
    expect(
      validateCandidate([a], cube, [
        place(a, 1, [0, 0, 0]),
        place(a, 2, [100, 0, 0]),
      ]).map((x) => x.code),
    ).toContain('DUPLICATE_ITEM');
    expect(
      validateCandidate([a], cube, [place(a, 1, [250, 0, 0])]).map(
        (x) => x.code,
      ),
    ).toContain('OUT_OF_BOUNDS');
  });

  it('lơ lửng không có vật đỡ → NO_SUPPORT', () => {
    expect(
      validateCandidate([a], cube, [place(a, 1, [0, 0, 50])]).map(
        (x) => x.code,
      ),
    ).toContain('NO_SUPPORT');
  });

  it('đặt vật lên món có max_stack_load null → STACK_LOAD_EXCEEDED', () => {
    const v = validateCandidate([a, b], cube, [
      place(a, 1, [0, 0, 0]),
      place(b, 2, [0, 0, 100]),
    ]);
    expect(v.map((x) => x.code)).toContain('STACK_LOAD_EXCEEDED');
  });

  it('upright_only không được lật (hướng LHW bị từ chối)', () => {
    const shoe = unit('SH#1', [300, 200, 120], 900, {
      orientations: ['LWH', 'WLH'],
    });
    const lying: Placement = {
      ...place(shoe, 1, [0, 0, 0]),
      dx: 300,
      dy: 120,
      dz: 200,
      orientation: 'LHW',
    };
    expect(
      validateCandidate([shoe], box('B', [400, 400, 400]), [lying]).map(
        (x) => x.code,
      ),
    ).toContain('ORIENTATION_NOT_ALLOWED');
  });
});

describe('Engine đóng gói 3D — greedy + chọn thùng', () => {
  it('món 100×1×1 cm không vừa thùng 20×15×10 cm (fallback cũ chọn nhầm Small)', () => {
    const stick = unit('STICK#1', [1000, 10, 10], 100);
    const result = packOrder([stick], [box('SMALL', [200, 150, 100])]);
    expect(result.status).toBe('no_fit');
  });

  it('món cạnh 200 cm → no_fit, KHÔNG trả thùng lớn nhất', () => {
    const huge = unit('HUGE#1', [2000, 2000, 2000], 1000);
    const result = packOrder(
      [huge],
      [box('S', [200, 150, 100]), box('L', [500, 400, 350])],
    );
    expect(result.status).toBe('no_fit');
  });

  it('hai khối 60 mm trong thùng 100 mm → no_fit dù tổng thể tích nhỏ hơn (docs §5.1)', () => {
    const c1 = unit('C#1', [60, 60, 60], 100, { maxStack: 10000 });
    const c2 = unit('C#2', [60, 60, 60], 100, { maxStack: 10000 });
    expect(packOrder([c1, c2], [box('B100', [100, 100, 100])]).status).toBe(
      'no_fit',
    );
  });

  it('fixture docs §7 (A1/A2/B1, chỉ hướng LWH) → chọn M, tọa độ đúng như tính tay, 53,03%', () => {
    const lwh: readonly Orientation[] = ['LWH'];
    const units = [
      unit('A#1', [200, 100, 80], 250, { orientations: lwh }),
      unit('A#2', [200, 100, 80], 250, { orientations: lwh }),
      unit('B#1', [100, 100, 100], 200, { orientations: lwh }),
    ];
    const boxes = [
      box('S', [220, 120, 100], [230, 130, 110]),
      box('M', [300, 220, 120], [310, 230, 130]),
      box('L', [400, 300, 200], [410, 310, 210]),
    ];
    const result = packOrder(units, boxes);
    if (result.status !== 'ok') throw new Error('phải tìm được phương án');
    expect(result.box.code).toBe('M');
    expect(result.placements.map((p) => [p.item_key, p.x, p.y, p.z])).toEqual([
      ['A#1', 0, 0, 0],
      ['A#2', 0, 100, 0],
      ['B#1', 200, 0, 0],
    ]);
    expect(result.fill_ratio).toBeCloseTo(0.5303, 3);
    expect(result.estimated_package_weight_g).toBe(700 + 180);
  });

  it('fixture docs §7.5 (giày SH1 đỡ áo T1, tải 300 g) → áo nằm trên hộp giày tại z = 120', () => {
    const lwh: readonly Orientation[] = ['LWH'];
    const sh1 = unit('SH1#1', [330, 220, 120], 1000, {
      orientations: lwh,
      maxStack: 300,
    });
    const t1 = unit('T1#1', [280, 200, 40], 250, { orientations: lwh });
    const result = packOrder([sh1, t1], [box('OUT', [350, 240, 180])]);
    if (result.status !== 'ok') throw new Error('phải tìm được phương án');
    const shirt = result.placements.find((p) => p.item_key === 'T1#1');
    expect([shirt?.x, shirt?.y, shirt?.z]).toEqual([0, 0, 120]);
  });

  it('§7.5 nhưng hộp giày KHÔNG cho chồng (null) → no_fit', () => {
    const lwh: readonly Orientation[] = ['LWH'];
    const sh1 = unit('SH1#1', [330, 220, 120], 1000, {
      orientations: lwh,
      maxStack: null,
    });
    const t1 = unit('T1#1', [280, 200, 40], 250, { orientations: lwh });
    expect(packOrder([sh1, t1], [box('OUT', [350, 240, 180])]).status).toBe(
      'no_fit',
    );
  });

  it('mọi phương án greedy trả về đều qua validator (nhiều tổ hợp ngẫu nhiên có seed)', () => {
    let seed = 42;
    const rand = (): number => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    const boxes = [
      box('S', [250, 200, 120]),
      box('M', [350, 250, 200]),
      box('L', [500, 400, 350]),
    ];
    for (let round = 0; round < 40; round += 1) {
      const count = 1 + Math.floor(rand() * 6);
      const units = Array.from({ length: count }, (_, i) =>
        unit(
          `U${String(round)}#${String(i + 1)}`,
          [
            40 + Math.floor(rand() * 200),
            30 + Math.floor(rand() * 150),
            10 + Math.floor(rand() * 100),
          ],
          100 + Math.floor(rand() * 900),
          { maxStack: rand() > 0.3 ? 5000 : null },
        ),
      );
      const result = packOrder(units, boxes);
      if (result.status === 'ok') {
        expect(validateCandidate(units, result.box, result.placements)).toEqual(
          [],
        );
        expect(result.placements.map((p) => p.step)).toEqual(
          units.map((_, i) => i + 1),
        );
      }
    }
  });

  it('hết thời gian → no_fit kèm lý do timeout, không trả phương án dở', () => {
    let t = 0;
    const units = [
      unit('A#1', [100, 100, 100], 100),
      unit('A#2', [100, 100, 100], 100),
    ];
    const result = packOrder(units, [box('M', [300, 300, 300])], {
      timeBudgetMs: 5,
      now: () => (t += 10),
    });
    expect(result.status).toBe('no_fit');
    if (result.status === 'no_fit')
      expect(result.reasons[0]?.reason).toContain('Hết thời gian');
  });

  it('packIntoBox trả null thay vì phương án thiếu món', () => {
    const units = [
      unit('A#1', [100, 100, 100], 100),
      unit('A#2', [100, 100, 100], 100),
    ];
    expect(packIntoBox(units, box('ONE', [100, 100, 100]))).toBeNull();
  });
});

describe('Engine đóng gói 3D — đổi đơn vị', () => {
  it('cm → mm làm tròn lên, tránh lỗi dấu phẩy động', () => {
    expect(cmToMmCeil(28.1)).toBe(281);
    expect(cmToMmCeil(28.12)).toBe(282);
  });

  it('expandToUnits nở số lượng thành item_key riêng, upright_only chỉ 2 hướng', () => {
    const units = expandToUnits([
      {
        sku: 'GIAY',
        quantity: 2,
        length_cm: 33,
        width_cm: 22,
        height_cm: 12,
        weight_kg: 1,
        is_fragile: false,
        orientation_rule: 'upright_only',
        max_stack_load_kg: 0.3,
      },
    ]);
    expect(units.map((u) => u.item_key)).toEqual(['GIAY#1', 'GIAY#2']);
    expect(units[0]?.orientations).toEqual(['LWH', 'WLH']);
    expect(units[0]?.max_stack_load_g).toBe(300);
    expect(units[0]?.weight_g).toBe(1000);
  });
});

describe('tồn kho thùng + multi-start (22/09/2026)', () => {
  const small = box('S', [300, 200, 100], [306, 206, 106]);
  const medium = box('M', [400, 300, 200], [406, 306, 206]);
  const large = box('L', [600, 400, 300], [606, 406, 306]);
  const stackable = { maxStack: 5000 };
  const items = [
    unit('AO#1', [280, 180, 40], 200, stackable),
    unit('AO#2', [280, 180, 40], 200, stackable),
  ];

  it('không truyền tồn -> chọn thùng nhỏ nhất xếp vừa, không ghi chú hết hàng', () => {
    const result = packOrder(items, [large, medium, small]);
    expect(result.status).toBe('ok');
    if (result.status !== 'ok') return;
    expect(result.box.code).toBe('S');
    expect(result.preferred_box_out_of_stock).toBeNull();
  });

  it('thùng nhỏ nhất hết hàng -> tự chọn thùng còn hàng kế tiếp và ghi lại thùng đã hết', () => {
    const availability = new Map([
      ['S', 0],
      ['M', 3],
      ['L', 5],
    ]);
    const result = packOrder(items, [small, medium, large], { availability });
    expect(result.status).toBe('ok');
    if (result.status !== 'ok') return;
    expect(result.box.code).toBe('M');
    expect(result.preferred_box_out_of_stock).toBe('S');
  });

  it('mọi thùng xếp vừa đều hết -> no_fit, lý do nói rõ hết hàng', () => {
    const result = packOrder(items, [small, medium], {
      availability: new Map([['S', 0]]),
    });
    expect(result.status).toBe('no_fit');
    if (result.status !== 'no_fit') return;
    expect(result.reasons.map((r) => r.reason).join(' ')).toContain(
      'kho đã hết',
    );
  });

  it('multi-start: thứ tự thể tích giảm dần không xếp vừa, nhưng engine vẫn tìm được cách xếp khác', () => {
    // Ca dò thật: thùng 40×40×50 mm, 4 món chỉ được đặt đứng.
    const tight = box('T', [40, 40, 50], [40, 40, 50]);
    const upright = { orientations: UPRIGHT_ORIENTATIONS, maxStack: 100000 };
    const units = [
      unit('U0#1', [20, 20, 40], 100, upright),
      unit('U1#1', [20, 20, 20], 100, upright),
      unit('U2#1', [20, 30, 10], 100, upright),
      unit('U3#1', [20, 20, 30], 100, upright),
    ];
    const singleOrder = packIntoBox(
      units,
      tight,
      undefined,
      sortUnitsForPacking(units),
    );
    expect(
      singleOrder === null ||
        validateCandidate(units, tight, singleOrder).length > 0,
    ).toBe(true);

    const result = packOrder(units, [tight]);
    expect(result.status).toBe('ok');
    if (result.status !== 'ok') return;
    expect(validateCandidate(units, tight, result.placements)).toEqual([]);
  });
});

describe('quần áo nằm phẳng + gập đôi khi cần (22/09/2026)', () => {
  const shirtItem = {
    sku: 'AO',
    quantity: 1,
    length_cm: 36,
    width_cm: 24,
    height_cm: 4,
    weight_kg: 0.2,
    is_fragile: false,
    orientation_rule: 'any' as const,
    max_stack_load_kg: 2,
  };

  it('quần áo luôn chỉ xoay ngang dù hồ sơ ghi "any"; hàng khác vẫn xoay tự do', () => {
    const [shirt] = expandToUnits([
      { ...shirtItem, product_category: 't_shirt' },
    ]);
    const [other] = expandToUnits([
      { ...shirtItem, product_category: 'accessory' },
    ]);
    expect(shirt?.orientations).toEqual(['LWH', 'WLH']);
    expect(other?.orientations).toEqual(ALL_ORIENTATIONS);
  });

  it('áo không bao giờ bị dựng đứng: mọi vị trí đặt giữ độ dày 40 mm theo trục đứng', () => {
    const units = expandToUnits([
      { ...shirtItem, quantity: 3, product_category: 't_shirt' },
    ]);
    const tall = box('T', [400, 300, 300], [410, 310, 310]);
    const result = packOrder(units, [tall]);
    expect(result.status).toBe('ok');
    if (result.status !== 'ok') return;
    expect(result.placements.every((p) => p.dz === 40)).toBe(true);
  });

  it('foldUnit: chia đôi cạnh dài, gấp đôi độ dày, cân giữ nguyên', () => {
    const [u] = expandToUnits([{ ...shirtItem, can_fold_in_half: true }]);
    if (!u) throw new Error('thiếu unit');
    expect(foldUnit(u)).toMatchObject({
      length_mm: 180,
      width_mm: 240,
      height_mm: 80,
      weight_g: 200,
      folded: true,
    });
  });

  it('túi zip đã gập theo quy cách SKU → engine không gập thêm lần nữa', () => {
    const units = expandToUnits([
      {
        ...shirtItem,
        can_fold_in_half: true,
        product_category: 't_shirt',
        zip_bag_code: 'ZIP-M',
        zip_bag_folded: true,
      },
    ]);
    expect(units[0]?.foldable).toBe(false);
    const small = box('S', [250, 250, 100], [260, 260, 110]);
    const large = box('L', [400, 300, 100], [410, 310, 110]);
    const result = packOrder(units, [small, large]);
    expect(result.status).toBe('ok');
    if (result.status !== 'ok') return;
    expect(result.box.code).toBe('L');
    expect(result.placements[0]?.folded).toBeUndefined();
  });

  it('không gập vẫn vừa thùng nhỏ nhất → KHÔNG gập', () => {
    const units = expandToUnits([
      { ...shirtItem, can_fold_in_half: true, product_category: 't_shirt' },
    ]);
    const result = packOrder(units, [box('M', [400, 300, 100])]);
    expect(result.status).toBe('ok');
    if (result.status !== 'ok') return;
    expect(result.placements[0]?.folded).toBeUndefined();
  });

  it('chỉ vừa thùng nhỏ khi gập → chọn thùng nhỏ và đánh dấu gập', () => {
    const units = expandToUnits([
      { ...shirtItem, can_fold_in_half: true, product_category: 't_shirt' },
    ]);
    const small = box('S', [250, 250, 100], [260, 260, 110]);
    const large = box('L', [400, 300, 100], [410, 310, 110]);
    const result = packOrder(units, [small, large]);
    expect(result.status).toBe('ok');
    if (result.status !== 'ok') return;
    expect(result.box.code).toBe('S');
    expect(result.placements[0]?.folded).toBe(true);
    expect(result.placements[0]?.dz).toBe(80);
  });

  it('món không được gập (giày) thì không bao giờ gập, dù thùng nhỏ hụt', () => {
    const units = expandToUnits([{ ...shirtItem, product_category: 'shoes' }]);
    const small = box('S', [250, 250, 100], [260, 260, 110]);
    const large = box('L', [400, 300, 100], [410, 310, 110]);
    const result = packOrder(units, [small, large]);
    expect(result.status).toBe('ok');
    if (result.status !== 'ok') return;
    expect(result.box.code).toBe('L');
  });
});

/** AOFP-763 — hàng mềm ép được, cạnh sắc, dài mảnh ở bước nở món. */
describe('expandToUnits — hàng ép được, cạnh sắc, dài mảnh', () => {
  const base = { sku: 'GAU', quantity: 1, length_cm: 40, width_cm: 30, height_cm: 20, weight_kg: 0.5, is_fragile: false };

  it('ép 30%: thể tích còn khoảng 70%, ba cạnh thu cùng một tỷ lệ; không khai thì giữ nguyên', () => {
    const [plain] = expandToUnits([base]);
    const [squeezed] = expandToUnits([{ ...base, compressible_pct: 30 }]);
    if (!plain || !squeezed) throw new Error('thiếu món');
    const volume = (u: PackingUnit): number => u.length_mm * u.width_mm * u.height_mm;
    expect(volume(squeezed) / volume(plain)).toBeGreaterThan(0.69);
    expect(volume(squeezed) / volume(plain)).toBeLessThan(0.72);
    expect(squeezed.length_mm / plain.length_mm).toBeCloseTo(squeezed.height_mm / plain.height_mm, 1);
    expect(squeezed.compressed_pct).toBe(30);
    expect(plain).not.toHaveProperty('compressed_pct');
    // Hàng mềm ép được chịu đè như quần áo dù để trống sức chịu đè.
    expect(squeezed.max_stack_load_g).toBeGreaterThan(0);
  });

  it('hàng dễ vỡ không ép; % ngoài khoảng bị chặn ở 60', () => {
    expect(expandToUnits([{ ...base, is_fragile: true, compressible_pct: 30 }])[0]).not.toHaveProperty('compressed_pct');
    expect(expandToUnits([{ ...base, compressible_pct: 95 }])[0]?.compressed_pct).toBe(60);
  });

  it('cạnh sắc gắn cờ; dài mảnh tự nhận khi cạnh dài nhất ≥ 3 lần cạnh kế, quần áo gập phẳng không tính', () => {
    expect(expandToUnits([{ ...base, has_sharp_edges: true }])[0]?.sharp_edges).toBe(true);
    expect(expandToUnits([{ ...base, length_cm: 100, width_cm: 8, height_cm: 6 }])[0]?.long_thin).toBe(true);
    expect(expandToUnits([base])[0]).not.toHaveProperty('long_thin');
    expect(expandToUnits([{ ...base, length_cm: 60, width_cm: 15, height_cm: 3, product_category: 'trousers' }])[0]).not.toHaveProperty('long_thin');
  });
});
