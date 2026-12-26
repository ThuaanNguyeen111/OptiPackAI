import {
  buildTemplateGuide,
  describeOrientation,
  describePackingSteps,
} from './packing-guide';
import {
  ALL_ORIENTATIONS,
  type BoxSpec,
  type PackingUnit,
  type Placement,
} from './types';

const box: BoxSpec = {
  code: 'BOX-M',
  name: 'Thùng M',
  inner: { length_mm: 600, width_mm: 300, height_mm: 300 },
  outer: { length_mm: 610, width_mm: 310, height_mm: 310 },
  tare_g: 200,
  max_load_g: 20000,
  price_vnd: null,
};

function placement(
  key: string,
  step: number,
  [x, y, z]: [number, number, number],
  [dx, dy, dz]: [number, number, number],
): Placement {
  return {
    item_key: key,
    sku: key.split('#')[0] ?? key,
    step,
    x,
    y,
    z,
    dx,
    dy,
    dz,
    orientation: 'LWH',
  };
}

function unit(
  key: string,
  opts: { fragile?: boolean; maxStack?: number | null } = {},
): PackingUnit {
  return {
    item_key: key,
    sku: key.split('#')[0] ?? key,
    length_mm: 100,
    width_mm: 100,
    height_mm: 100,
    weight_g: 500,
    is_fragile: opts.fragile ?? false,
    orientations: ALL_ORIENTATIONS,
    max_stack_load_g: opts.maxStack === undefined ? 5000 : opts.maxStack,
  };
}

describe('describePackingSteps', () => {
  // 2 hộp giày cạnh nhau ở đáy, 1 áo đặt lên hộp bên trái.
  const shoe1 = placement('GIAY#1', 1, [0, 0, 0], [300, 100, 120]);
  const shoe2 = placement('GIAY#2', 2, [300, 0, 0], [300, 100, 120]);
  const shirt = placement('AO#1', 3, [0, 0, 120], [250, 180, 40]);

  it('giữ đúng thứ tự step của engine, kể cả khi đầu vào bị xáo', () => {
    const facts = describePackingSteps([shirt, shoe2, shoe1], box);
    expect(facts.map((f) => f.item_key)).toEqual(['GIAY#1', 'GIAY#2', 'AO#1']);
    expect(facts.map((f) => f.step)).toEqual([1, 2, 3]);
  });

  it('món ở đáy không nằm trên món nào; món tầng trên biết đúng món bên dưới', () => {
    const facts = describePackingSteps([shoe1, shoe2, shirt], box);
    expect(facts[0]?.rests_on).toEqual([]);
    expect(facts[2]?.rests_on).toEqual(['GIAY#1']);
  });

  it('layer: sát đáy = 1, món khác = 1 + lớp cao nhất của món đỡ ngay dưới', () => {
    const shirt2 = placement('AO#2', 4, [0, 0, 160], [250, 180, 40]);
    const facts = describePackingSteps([shoe1, shoe2, shirt, shirt2], box);
    expect(facts.map((f) => f.layer)).toEqual([1, 1, 2, 3]);
  });

  it('mô tả vị trí theo mặt bằng thùng (trái/phải, trước/sau)', () => {
    const facts = describePackingSteps([shoe1, shoe2], box);
    expect(facts[0]?.position).toBe('góc trái – phía trước');
    expect(facts[1]?.position).toBe('góc phải – phía trước');
  });

  it('lấy cờ dễ vỡ / cấm chồng từ hồ sơ món; thiếu hồ sơ thì không cảnh báo', () => {
    const facts = describePackingSteps([shoe1, shoe2], box, [
      unit('GIAY#1', { fragile: true, maxStack: null }),
    ]);
    expect(facts[0]).toMatchObject({ is_fragile: true, no_stack_on_top: true });
    expect(facts[1]).toMatchObject({
      is_fragile: false,
      no_stack_on_top: false,
    });
  });
});

describe('describeOrientation', () => {
  it('phân biệt giữ nguyên, xoay ngang, nằm nghiêng và dựng đứng', () => {
    expect(describeOrientation('LWH')).toContain('mặt trên hướng lên');
    expect(describeOrientation('WLH')).toContain('xoay ngang 90°');
    expect(describeOrientation('LHW')).toContain('nằm nghiêng');
    expect(describeOrientation('HWL')).toContain('dựng đứng');
  });
});

describe('buildTemplateGuide', () => {
  it('mỗi bước có câu chứa SKU, nhắc bọc xốp hàng dễ vỡ, tóm tắt đúng thùng và độ lấp đầy', () => {
    const facts = describePackingSteps(
      [placement('GIAY#1', 1, [0, 0, 0], [300, 200, 120])],
      box,
      [unit('GIAY#1', { fragile: true })],
    );
    const guide = buildTemplateGuide(facts, box, 0.25, []);
    expect(guide.steps).toHaveLength(1);
    expect(guide.steps[0]?.instruction).toContain('GIAY');
    expect(guide.steps[0]?.instruction).toContain('Bọc xốp hơi');
    expect(guide.steps[0]?.tip).toContain('dễ vỡ');
    expect(guide.summary).toContain('BOX-M');
    expect(guide.summary).toContain('25%');
    expect(guide.summary).not.toContain('vật tư chèn');
  });

  it('tóm tắt liệt kê đúng tên + số lượng từng vật tư chèn (28/09/2026)', () => {
    const facts = describePackingSteps(
      [placement('GIAY#1', 1, [0, 0, 0], [300, 200, 120])],
      box,
    );
    const guide = buildTemplateGuide(facts, box, 0.4, [
      { name: 'Góc xốp', quantity: 4, unit: 'cái' },
      { name: 'Gối hơi', quantity: 2, unit: 'cái' },
    ]);
    expect(guide.summary).toContain(
      'vật tư chèn: 4 cái Góc xốp, 2 cái Gối hơi',
    );
  });
});

describe('túi zip và loại sản phẩm', () => {
  const shirt = placement('AO#1', 1, [0, 0, 0], [360, 240, 40]);
  const profiles = new Map([
    [
      'AO',
      {
        product_category: 't_shirt',
        zip_bag: { code: 'ZIP-M', name: 'Túi zip M', folded: true },
      },
    ],
  ]);

  it('dữ kiện mang tên loại sản phẩm tiếng Việt và thông tin túi zip', () => {
    const [fact] = describePackingSteps([shirt], box, [], profiles);
    expect(fact).toMatchObject({
      product_type: 'áo thun',
      zip_bag: { code: 'ZIP-M', name: 'Túi zip M', folded: true },
    });
  });

  it('câu mẫu bắt đầu bằng cho hàng vào túi zip + gập đôi, tóm tắt nhắc chuẩn bị túi', () => {
    const facts = describePackingSteps([shirt], box, [], profiles);
    const guide = buildTemplateGuide(facts, box, null, []);
    expect(
      guide.steps[0]?.instruction.startsWith(
        'Cho áo thun AO (AO#1) vào túi zip Túi zip M, gập đôi túi',
      ),
    ).toBe(true);
    expect(guide.steps[0]?.tip).toContain('kéo kín miệng túi');
    expect(guide.summary).toContain('1 túi zip Túi zip M');
  });

  it('loại "other" không gắn tên loại; thiếu hồ sơ thì không có túi', () => {
    const [other] = describePackingSteps(
      [shirt],
      box,
      [],
      new Map([['AO', { product_category: 'other', zip_bag: null }]]),
    );
    expect(other).toMatchObject({ product_type: null, zip_bag: null });
    const [missing] = describePackingSteps([shirt], box);
    expect(missing).toMatchObject({ product_type: null, zip_bag: null });
  });
});

describe('gập đôi trong hướng dẫn (22/09/2026)', () => {
  it('món được engine gập → dữ kiện folded_in_half và câu mẫu nói gập đôi', () => {
    const folded = {
      ...placement('AO#1', 1, [0, 0, 0], [180, 240, 80]),
      folded: true,
    };
    const [fact] = describePackingSteps([folded], box);
    expect(fact?.folded_in_half).toBe(true);
    const guide = buildTemplateGuide(
      describePackingSteps([folded], box),
      box,
      null,
      [],
    );
    expect(guide.steps[0]?.instruction).toContain('Gập đôi');
  });
  it('gói đã gập túi zip được engine gập thêm → hướng dẫn gập túi rồi gập đôi cả gói', () => {
    const folded = { ...placement('AO#1', 1, [0, 0, 0], [180, 240, 80]), folded: true };
    const profiles = new Map([
      ['AO', { product_category: 't_shirt', zip_bag: { code: 'ZIP-M', name: 'Túi zip M', folded: true } }],
    ]);
    const guide = buildTemplateGuide(describePackingSteps([folded], box, [], profiles), box, null, []);
    expect(guide.steps[0]?.instruction).toContain(
      'Cho áo thun AO (AO#1) vào túi zip Túi zip M, gập đôi túi, gập đôi cả gói theo chiều dài',
    );
  });
});

/** AOFP-763 — hàng có hộp hãng. */
describe('hướng dẫn cho hàng có hộp hãng', () => {
  it('câu mẫu nhắc giữ hộp hãng + chèn góc xốp, mẹo nhắc băng keo chống bóc; món thường không có dữ kiện này', () => {
    const facts = describePackingSteps(
      [placement('TUI#1', 1, [0, 0, 0], [300, 200, 120])],
      box,
      [unit('TUI#1')],
      new Map([['TUI', { product_category: 'bag', zip_bag: null, brand_box: true }]]),
    );
    expect(facts[0]?.brand_box).toBe(true);
    const guide = buildTemplateGuide(facts, box, 0.5, []);
    expect(guide.steps[0]?.instruction).toContain('Giữ nguyên hộp hãng');
    expect(guide.steps[0]?.instruction).toContain('chèn 4 góc xốp');
    expect(guide.steps[0]?.tip).toContain('băng keo chống bóc');
    const plain = describePackingSteps([placement('TUI#1', 1, [0, 0, 0], [300, 200, 120])], box, [unit('TUI#1')]);
    expect(plain[0]).not.toHaveProperty('brand_box');
  });
});

/** AOFP-763 — hàng ép được, cạnh sắc, dài mảnh. */
describe('hướng dẫn cho hàng ép được, cạnh sắc, dài mảnh', () => {
  it('gấu bông ép 30%: câu nhắc ép cho xẹp, mẹo nhắc đóng ngay', () => {
    const facts = describePackingSteps(
      [placement('GAU#1', 1, [0, 0, 0], [300, 250, 200])],
      box,
      [unit('GAU#1')],
      new Map([['GAU', { product_category: 'plush', zip_bag: null, compressed_pct: 30 }]]),
    );
    expect(facts[0]?.compressed_pct).toBe(30);
    const guide = buildTemplateGuide(facts, box, 0.5, []);
    expect(guide.steps[0]?.instruction).toContain('Ép gấu bông GAU (GAU#1) cho xẹp bớt khoảng 30%');
    expect(guide.steps[0]?.tip).toContain('ép hết khí');
  });

  it('món cạnh sắc: câu nhắc bọc xốp hơi quanh cạnh sắc; món dài mảnh: mẹo đặt dọc theo cạnh dài của thùng', () => {
    const facts = describePackingSteps(
      [placement('MOC#1', 1, [0, 0, 0], [300, 40, 30])],
      box,
      [unit('MOC#1')],
      new Map([['MOC', { product_category: 'accessory', zip_bag: null, sharp_edges: true }]]),
    );
    expect(facts[0]).toMatchObject({ sharp_edges: true, long_thin: true });
    const guide = buildTemplateGuide(facts, box, 0.2, []);
    expect(guide.steps[0]?.instruction).toContain('Bọc xốp hơi quanh cạnh sắc của');
    expect(guide.steps[0]?.tip).toContain('đặt nằm dọc theo cạnh dài của thùng');
  });

  it('món thường (hộp giày 30×20×12) không có dữ kiện nào trong ba loại này', () => {
    const [plain] = describePackingSteps([placement('GIAY#1', 1, [0, 0, 0], [300, 200, 120])], box, [unit('GIAY#1')]);
    expect(plain).not.toHaveProperty('compressed_pct');
    expect(plain).not.toHaveProperty('sharp_edges');
    expect(plain).not.toHaveProperty('long_thin');
  });
});
