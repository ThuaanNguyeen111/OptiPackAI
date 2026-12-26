import type { BoxSpec, Orientation, PackingUnit, Placement } from './types';
import { LONG_THIN_RATIO } from './units';
import {
  PRODUCT_CATEGORY_LABELS,
  ProductCategory,
} from '../../../common/enums/product-category.enum';

/**
 * ===================================================================
 * Hướng dẫn đóng gói từng bước — phần DỮ KIỆN (21/09/2026)
 * ===================================================================
 * Hàm thuần, không gọi DB/mạng. Engine đã quyết định món nào, ở đâu,
 * xoay ra sao, theo thứ tự nào (`placement.step`). File này chỉ đổi toạ
 * độ thành dữ kiện dễ hiểu cho người đóng hàng (góc nào, đặt lên món
 * nào, xoay thế nào) và dựng câu hướng dẫn mẫu.
 *
 * Mô hình ngôn ngữ (packing-guide-ai.service.ts) CHỈ được viết lại lời
 * từ các dữ kiện này — không được đổi vị trí/thứ tự. Khi không có API
 * key hoặc AI trả sai, dùng thẳng câu mẫu ở đây.
 *
 * Quy ước nhìn thùng: người đóng hàng đứng trước thùng. Trục x (chiều
 * dài thùng) chạy trái → phải, trục y (chiều rộng) chạy phía trước
 * (sát người) → phía sau, trục z hướng lên.
 * ===================================================================
 */

export interface GuideZipBag {
  code: string;
  name: string;
  /** true = gập đôi túi sau khi cho hàng vào. */
  folded: boolean;
}

/** Hồ sơ chụp từ SKU (loại sản phẩm + túi zip) — không ảnh hưởng hình học. */
export interface GuideItemProfile {
  product_category: string | null;
  zip_bag: GuideZipBag | null;
  /** AOFP-763 — hàng có hộp hãng. */
  brand_box?: boolean;
  /** AOFP-763 — % ép của hàng mềm; null/thiếu = không ép. */
  compressed_pct?: number | null;
  /** AOFP-763 — có cạnh sắc / nhô góc. */
  sharp_edges?: boolean;
}

export interface GuideStepFacts {
  step: number;
  item_key: string;
  sku: string;
  /** Tên loại sản phẩm tiếng Việt, VD "áo thun"; null nếu chưa phân loại. */
  product_type: string | null;
  /** Túi zip phải cho món này vào TRƯỚC khi xếp; null = không dùng túi. */
  zip_bag: GuideZipBag | null;
  /** (22/09/2026) Engine gập đôi món này (theo chiều dài) để vừa thùng nhỏ hơn. */
  folded_in_half: boolean;
  /** (AOFP-345) Gập tư: gập đôi thêm lần nữa (khi đó folded_in_half cũng true). */
  folded_in_quarter: boolean;
  is_fragile: boolean;
  /** AOFP-763 — hàng có hộp hãng: giữ nguyên hộp hãng, chèn 4 góc xốp, thùng ngoài dán băng keo chống bóc. Chỉ có khi true. */
  brand_box?: true;
  /** AOFP-763 — hàng mềm phải ép cho xẹp bớt ngần này % trước khi đóng. Chỉ có khi có ép. */
  compressed_pct?: number;
  /** AOFP-763 — có cạnh sắc / nhô góc: bọc xốp hơi quanh cạnh sắc. Chỉ có khi true. */
  sharp_edges?: true;
  /** AOFP-763 — món dài, mảnh (cạnh dài nhất ≥ 3 lần cạnh kế): đặt nằm dọc theo cạnh dài của thùng. Chỉ có khi true. */
  long_thin?: true;
  /** true = hồ sơ kho cấm đặt vật khác lên trên món này. */
  no_stack_on_top: boolean;
  /** Vị trí theo mặt bằng thùng, VD "góc trái – phía trước". */
  position: string;
  /** Mô tả cách xoay món hàng. */
  orientation_hint: string;
  /** item_key các món nằm ngay bên dưới; rỗng = đặt sát đáy thùng. */
  rests_on: string[];
  /** (16/11/2026) Lớp xếp: sát đáy = 1, món khác = 1 + lớp cao nhất của món đỡ ngay dưới. */
  layer: number;
  size_mm: { dx: number; dy: number; dz: number };
}

/** Vật tư chèn cần chuẩn bị cho kiện (đã tính theo luật). */
export interface GuideMaterial {
  name: string;
  quantity: number;
  unit: string;
}

export interface GuideStepText {
  step: number;
  instruction: string;
  tip: string | null;
}

export interface GuideText {
  summary: string;
  steps: GuideStepText[];
}

function third(
  start: number,
  size: number,
  total: number,
  labels: [string, string, string],
): string {
  const center = start + size / 2;
  if (center < total / 3) return labels[0];
  if (center > (total * 2) / 3) return labels[2];
  return labels[1];
}

export function describePosition(p: Placement, box: BoxSpec): string {
  const horizontal = third(p.x, p.dx, box.inner.length_mm, [
    'bên trái',
    'giữa',
    'bên phải',
  ]);
  const depth = third(p.y, p.dy, box.inner.width_mm, [
    'phía trước',
    'giữa',
    'phía sau',
  ]);
  if (horizontal === 'giữa' && depth === 'giữa') return 'chính giữa thùng';
  if (horizontal === 'giữa') return `${depth}, chính giữa theo chiều ngang`;
  if (depth === 'giữa') return `${horizontal}, giữa theo chiều sâu`;
  return `góc ${horizontal.replace('bên ', '')} – ${depth}`;
}

export function describeOrientation(orientation: Orientation): string {
  switch (orientation) {
    case 'LWH':
      return 'để nguyên chiều như trên kệ, mặt trên hướng lên';
    case 'WLH':
      return 'xoay ngang 90°, vẫn giữ mặt trên hướng lên';
    case 'LHW':
    case 'HLW':
      return 'đặt nằm nghiêng, mặt bên áp xuống dưới';
    case 'WHL':
    case 'HWL':
      return 'dựng đứng, cạnh dài nhất hướng lên';
  }
}

type PlacedBox = Pick<Placement, 'item_key' | 'step' | 'x' | 'y' | 'z' | 'dx' | 'dy' | 'dz'>;

function overlapsInPlan(a: PlacedBox, b: PlacedBox): boolean {
  return (
    a.x < b.x + b.dx && b.x < a.x + a.dx && a.y < b.y + b.dy && b.y < a.y + a.dy
  );
}

/** item_key các món đã đặt trước nằm ngay dưới `p`; rỗng = sát đáy thùng. */
function restsOn(p: PlacedBox, earlier: PlacedBox[]): string[] {
  return earlier.filter((q) => q.z + q.dz === p.z && p.z > 0 && overlapsInPlan(p, q)).map((q) => q.item_key);
}

/** (16/11/2026) Lớp xếp theo item_key: sát đáy = 1, món khác = 1 + lớp cao nhất của món đỡ ngay dưới. */
export function placementLayers(placements: PlacedBox[]): Map<string, number> {
  const ordered = [...placements].sort((a, b) => a.step - b.step);
  const layerOf = new Map<string, number>();
  ordered.forEach((p, index) => {
    const below = restsOn(p, ordered.slice(0, index));
    layerOf.set(p.item_key, 1 + Math.max(0, ...below.map((key) => layerOf.get(key) ?? 0)));
  });
  return layerOf;
}

function productTypeLabel(category: string | null | undefined): string | null {
  if (!category) return null;
  return (
    (PRODUCT_CATEGORY_LABELS as Record<string, string | undefined>)[category] ??
    null
  );
}

/**
 * Dựng dữ kiện cho từng bước theo đúng thứ tự `step` của engine.
 * `units` có thể thiếu (VD đơn đã đóng xong, không còn lượt lấy hàng) —
 * khi đó coi như không dễ vỡ và không có giới hạn chồng.
 */
export function describePackingSteps(
  placements: Placement[],
  box: BoxSpec,
  units: PackingUnit[] = [],
  profiles = new Map<string, GuideItemProfile>(),
): GuideStepFacts[] {
  const unitByKey = new Map(units.map((u) => [u.item_key, u]));
  const ordered = [...placements].sort((a, b) => a.step - b.step);
  const layerOf = placementLayers(ordered);
  return ordered.map((p, index) => {
    const unit = unitByKey.get(p.item_key);
    const below = restsOn(p, ordered.slice(0, index));
    const layer = layerOf.get(p.item_key) ?? 1;
    const profile = profiles.get(p.sku);
    return {
      step: index + 1,
      item_key: p.item_key,
      sku: p.sku,
      product_type:
        profile?.product_category === ProductCategory.OTHER
          ? null
          : productTypeLabel(profile?.product_category),
      zip_bag: profile?.zip_bag ?? null,
      folded_in_half: p.folded === true,
      folded_in_quarter: (p.fold_count ?? 0) > 1,
      is_fragile: unit?.is_fragile ?? false,
      ...(profile?.brand_box || unit?.brand_box ? { brand_box: true as const } : {}),
      ...((profile?.compressed_pct ?? unit?.compressed_pct ?? 0) > 0 ? { compressed_pct: profile?.compressed_pct ?? unit?.compressed_pct } : {}),
      ...(profile?.sharp_edges || unit?.sharp_edges ? { sharp_edges: true as const } : {}),
      ...(isLongThin(p) ? { long_thin: true as const } : {}),
      no_stack_on_top: unit ? unit.max_stack_load_g === null : false,
      position: describePosition(p, box),
      orientation_hint: describeOrientation(p.orientation),
      rests_on: below,
      layer,
      size_mm: { dx: p.dx, dy: p.dy, dz: p.dz },
    };
  });
}

/**
 * AOFP-224 — kiện túi niêm phong (PACKAGING_STANDARD §10): chồng phẳng các gói
 * zip, món lớn dưới cùng, rồi cho vào túi, ép khí, dán nắp, dán tem. Không có
 * vị trí trong lòng thùng nên không nói "góc/giữa thùng".
 */
/** AOFP-763 — món đã đặt có dài, mảnh không: cạnh dài nhất ≥ 3 lần cạnh kế (quần áo gập phẳng không tính). */
function isLongThin(p: Placement): boolean {
  if (p.folded === true) return false;
  const [a = 0, b = 0, c = 0] = [p.dx, p.dy, p.dz].sort((x, y) => y - x);
  // Món mỏng dẹt (áo, đầm trải phẳng) có cạnh thứ ba rất nhỏ nhưng hai cạnh lớn gần nhau: không phải dài mảnh.
  return a >= LONG_THIN_RATIO * b && c > 0;
}

/** AOFP-763 — việc phải làm trước khi đặt món (ép hàng mềm, bọc cạnh sắc) và mẹo đi kèm, dùng chung cho thùng và túi. */
function traitActions(f: GuideStepFacts, itemName: string, hasEarlier: boolean): { actions: string[]; tips: string[] } {
  const actions: string[] = [];
  const tips: string[] = [];
  const named = (verb: string): string => (hasEarlier || actions.length > 0 ? verb : `${verb[0]?.toUpperCase() ?? ''}${verb.slice(1)} ${itemName} (${f.item_key})`);
  if (f.compressed_pct) {
    actions.push(`${named('ép')} cho xẹp bớt khoảng ${String(f.compressed_pct)}%`);
    tips.push('Hàng mềm ép được: ép hết khí rồi đóng ngay để món không phồng lại.');
  }
  if (f.sharp_edges) {
    actions.push(hasEarlier || actions.length > 0 ? 'bọc xốp hơi quanh cạnh sắc' : `Bọc xốp hơi quanh cạnh sắc của ${itemName} (${f.item_key})`);
    tips.push('Có cạnh sắc: bọc kín để không làm rách món bên cạnh.');
  }
  if (f.long_thin) tips.push('Món dài: đặt nằm dọc theo cạnh dài của thùng.');
  return { actions, tips };
}

/** Câu gập món (gập đôi, hoặc gập tư khi AOFP-345 gập hai lần). */
function foldAction(f: GuideStepFacts, itemName: string): string {
  const how = f.folded_in_quarter ? 'gập tư' : 'gập đôi';
  return f.zip_bag ? `${how} cả gói theo chiều dài` : `${how[0]?.toUpperCase() ?? ''}${how.slice(1)} ${itemName} (${f.item_key}) theo chiều dài`;
}

function buildMailerGuide(facts: GuideStepFacts[], box: BoxSpec): GuideText {
  const steps = facts.map((f) => {
    const itemName = f.product_type ? `${f.product_type} ${f.sku}` : `món ${f.sku}`;
    const actions: string[] = [];
    if (f.zip_bag) {
      actions.push(
        `Cho ${itemName} (${f.item_key}) vào túi zip ${f.zip_bag.name}${f.zip_bag.folded ? ', gập đôi túi' : ''}`,
      );
    }
    if (f.folded_in_half) {
      actions.push(foldAction(f, itemName));
    }
    const traits = traitActions(f, itemName, actions.length > 0);
    actions.push(...traits.actions);
    if (actions.length === 0) actions.push(`Lấy ${itemName} (${f.item_key})`);
    const where =
      f.step === 1 ? 'nằm phẳng làm lớp dưới cùng' : `nằm phẳng chồng lên ${f.rests_on.join(', ') || 'gói trước'}`;
    // Túi niêm phong không có "cạnh dài của thùng": bỏ mẹo món dài.
    const tips = [...(f.zip_bag ? ['Vuốt hết không khí và kéo kín miệng túi zip trước khi chồng.'] : []), ...traits.tips.filter((t) => !t.startsWith('Món dài'))];
    return {
      step: f.step,
      instruction: `${actions.join(', ')}, đặt ${where}.`,
      tip: tips.length > 0 ? tips.join(' ') : null,
    };
  });
  return {
    summary:
      `Dùng túi niêm phong ${box.name} (${box.code}) cho ${String(facts.length)} món, không cần thùng. ` +
      'Xếp chồng phẳng theo thứ tự dưới đây (món lớn nằm dưới), cho cả chồng vào túi, đặt phiếu đóng gói lên trên, ' +
      'ép bớt không khí, bóc lớp giấy bảo vệ keo, gập nắp dán kín rồi dán tem mã nhóm lên mặt phẳng lớn của túi. ' +
      `Đếm lại đủ ${String(facts.length)} món trước khi dán túi.`,
    steps,
  };
}

/** Câu hướng dẫn mẫu — dùng khi không có AI hoặc AI trả sai. */
export function buildTemplateGuide(
  facts: GuideStepFacts[],
  box: BoxSpec,
  fillRatio: number | null,
  materials: GuideMaterial[] = [],
): GuideText {
  if (box.kind === 'mailer') return buildMailerGuide(facts, box);
  const steps = facts.map((f) => {
    const where =
      f.rests_on.length === 0
        ? 'sát đáy thùng'
        : `lên trên ${f.rests_on.join(', ')}`;
    const itemName = f.product_type
      ? `${f.product_type} ${f.sku}`
      : `món ${f.sku}`;
    const actions: string[] = [];
    if (f.zip_bag) {
      actions.push(
        `Cho ${itemName} (${f.item_key}) vào túi zip ${f.zip_bag.name}${f.zip_bag.folded ? ', gập đôi túi' : ''}`,
      );
    }
    if (f.folded_in_half) {
      actions.push(foldAction(f, itemName));
    }
    if (f.is_fragile) {
      actions.push(
        actions.length > 0
          ? 'bọc xốp hơi'
          : `Bọc xốp hơi ${itemName} (${f.item_key})`,
      );
    }
    if (f.brand_box) {
      actions.push(actions.length > 0 ? 'giữ nguyên hộp hãng, chèn 4 góc xốp' : `Giữ nguyên hộp hãng của ${itemName} (${f.item_key}), chèn 4 góc xốp`);
    }
    // Hàng dễ vỡ đã có câu bọc xốp hơi ở trên: không nhắc bọc cạnh sắc lần nữa.
    const traits = traitActions(f.is_fragile ? { ...f, sharp_edges: undefined } : f, itemName, actions.length > 0);
    actions.push(...traits.actions);
    if (actions.length === 0) actions.push(`Lấy ${itemName} (${f.item_key})`);
    const tips: string[] = [...traits.tips];
    if (f.brand_box) tips.push('Hàng có hộp hãng: không mở hộp, dán băng keo chống bóc kín miệng thùng ngoài.');
    if (f.is_fragile) tips.push('Hàng dễ vỡ, bọc kín trước khi đặt.');
    if (f.no_stack_on_top) tips.push('Không đặt món nào đè lên món này.');
    else if (f.is_fragile) tips.push('Chỉ quần áo được nằm lên trên món này.');
    if (f.zip_bag)
      tips.push('Vuốt hết không khí và kéo kín miệng túi trước khi xếp.');
    if (f.folded_in_half)
      tips.push(
        f.folded_in_quarter
          ? 'Gập tư để lấp khe cạnh món khác — ép phẳng nếp gập.'
          : 'Gập đôi giúp dùng được thùng nhỏ hơn — ép phẳng nếp gập.',
      );
    return {
      step: f.step,
      instruction: `${actions.join(', ')}, ${f.orientation_hint}, đặt ${where} ở ${f.position}.`,
      tip: tips.length > 0 ? tips.join(' ') : null,
    };
  });
  const bagCounts = new Map<string, number>();
  for (const f of facts) {
    if (f.zip_bag)
      bagCounts.set(f.zip_bag.name, (bagCounts.get(f.zip_bag.name) ?? 0) + 1);
  }
  const bags =
    bagCounts.size > 0
      ? ` Chuẩn bị ${[...bagCounts].map(([name, count]) => `${String(count)} túi zip ${name}`).join(', ')}.`
      : '';
  const fill =
    fillRatio === null
      ? ''
      : `, lấp đầy khoảng ${String(Math.round(fillRatio * 100))}% lòng thùng`;
  const wrap =
    materials.length > 0
      ? ` Chuẩn bị vật tư chèn: ${materials.map((m) => `${String(m.quantity)} ${m.unit} ${m.name}`).join(', ')}.`
      : '';
  return {
    summary: `Dùng thùng ${box.name} (${box.code}) cho ${String(facts.length)} món${fill}.${cutBoxNote(box)} Đặt theo đúng thứ tự dưới đây, món to và cứng nằm dưới.${bags}${wrap} Đếm lại đủ ${String(facts.length)} món trước khi dán thùng.`,
    steps,
  };
}

/** (08/11/2026) Câu dặn cắt hạ thùng — chèn cố định (không nhờ AI viết) để không bị bỏ sót. */
export function cutBoxNote(box: BoxSpec): string {
  if (!box.cut_from) return '';
  const cm = (mm: number): string => String(mm / 10).replace('.', ',');
  return ` Cắt hạ thùng: đo từ đáy lòng thùng lên ${cm(box.inner.height_mm)} cm (thùng gốc ${cm(box.cut_from.inner_height_mm)} cm), rọc 4 góc xuống tới vạch, gấp 4 nắp theo vạch rồi xếp hàng.`;
}
