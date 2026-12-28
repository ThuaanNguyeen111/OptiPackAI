/**
 * AOFP-772 — thứ tự đặt món trong một kiện. Hàm thuần.
 *
 * Người đóng được chọn lại THỨ TỰ đặt, vị trí từng món giữ theo bộ giải. Luật duy nhất: món đỡ bên dưới phải
 * được đặt trước món nằm trên nó. Dùng khi nhận đề xuất, khi Admin duyệt, khi áp luật thứ tự cho kiện mới và
 * khi cấu hình lại kế hoạch. Web có bản chép (fe/src/utils/placement-order.ts) để báo ngay trên màn.
 */
export interface OrderedPlacement {
  item_key: string;
  step: number;
  x: number;
  y: number;
  z: number;
  dx: number;
  dy: number;
  dz: number;
}

function overlapsInPlan(a: OrderedPlacement, b: OrderedPlacement): boolean {
  return a.x < b.x + b.dx && b.x < a.x + a.dx && a.y < b.y + b.dy && b.y < a.y + a.dy;
}

/** Các món đỡ ngay bên dưới từng món, tính theo hình học (không phụ thuộc thứ tự đang lưu). */
export function supportsOf(placements: readonly OrderedPlacement[]): Map<string, string[]> {
  const supports = new Map<string, string[]>();
  for (const p of placements) {
    supports.set(
      p.item_key,
      placements.filter((q) => q.item_key !== p.item_key && p.z > 0 && q.z + q.dz === p.z && overlapsInPlan(p, q)).map((q) => q.item_key),
    );
  }
  return supports;
}

/** `order` có đúng là mọi món của kiện, mỗi món một lần không. */
export function isSameItems(placements: readonly OrderedPlacement[], order: readonly string[]): boolean {
  const keys = new Set(placements.map((p) => p.item_key));
  return order.length === keys.size && new Set(order).size === order.length && order.every((key) => keys.has(key));
}

export interface OrderViolation {
  /** Bước (1..n) trong thứ tự mới bị sai. */
  step: number;
  item_key: string;
  /** Món đỡ bên dưới chưa được đặt ở bước này. */
  missing: string[];
}

/** Bước đầu tiên đặt một món khi món đỡ bên dưới chưa có; null = thứ tự hợp lệ. */
export function firstOrderViolation(placements: readonly OrderedPlacement[], order: readonly string[]): OrderViolation | null {
  const supports = supportsOf(placements);
  const placed = new Set<string>();
  for (const [index, key] of order.entries()) {
    const missing = (supports.get(key) ?? []).filter((below) => !placed.has(below));
    if (missing.length > 0) return { step: index + 1, item_key: key, missing };
    placed.add(key);
  }
  return null;
}

/**
 * Tên món dùng trong câu báo thứ tự đặt: mã SKU. Kiện có nhiều cái cùng SKU thì ghi thêm "· món n" (cùng cách màn hình
 * gọi tên món), nếu không câu báo thành "KHOAC nằm trên KHOAC, phải đặt KHOAC trước" và không ai hiểu là cái nào.
 */
export function unitNamer(units: readonly { item_key: string; sku: string }[]): (itemKey: string) => string {
  const counts = new Map<string, number>();
  for (const unit of units) counts.set(unit.sku, (counts.get(unit.sku) ?? 0) + 1);
  const skuOf = new Map(units.map((unit) => [unit.item_key, unit.sku]));
  return (itemKey) => {
    const sku = skuOf.get(itemKey) ?? itemKey;
    const unitNo = /#(\d+)$/.exec(itemKey)?.[1];
    return (counts.get(sku) ?? 0) > 1 && unitNo ? `${sku} · món ${unitNo}` : sku;
  };
}

/** VD "Bước 2: áo thun ATHUN-021 nằm trên hộp kính KINH-001, phải đặt hộp kính KINH-001 trước." */
export function describeOrderViolation(violation: OrderViolation, nameOf: (itemKey: string) => string, advice = false): string {
  const below = violation.missing.map(nameOf).join(', ');
  // `advice`: câu nhắc (người đóng vẫn được giữ thứ tự của mình) thay cho câu chặn.
  return `Bước ${String(violation.step)}: ${nameOf(violation.item_key)} nằm trên ${below}, ${advice ? 'nên' : 'phải'} đặt ${below} trước.`;
}

/** Đánh lại `step` theo thứ tự mới (giữ nguyên vị trí), trả mảng đã xếp theo bước. */
export function reorderSteps<T extends { item_key: string; step: number }>(placements: readonly T[], order: readonly string[]): T[] {
  const rank = new Map(order.map((key, index) => [key, index + 1]));
  return placements.map((p) => ({ ...p, step: rank.get(p.item_key) ?? p.step })).sort((a, b) => a.step - b.step);
}

/**
 * Luật thứ tự theo loại sản phẩm (VD đặt "accessory" trước "tshirt"): xếp các món theo thứ hạng loại trong luật,
 * cùng loại thì giữ thứ tự bộ giải. Loại không có trong luật đứng sau cùng, giữ thứ tự cũ.
 */
export function orderByTypes(
  placements: readonly { item_key: string; step: number }[],
  typeOf: (itemKey: string) => string | null,
  typeOrder: readonly string[],
): string[] {
  const rank = (key: string): number => {
    const at = typeOrder.indexOf(typeOf(key) ?? '');
    return at === -1 ? typeOrder.length : at;
  };
  return [...placements]
    .sort((a, b) => a.step - b.step)
    .map((p, index) => ({ key: p.item_key, index }))
    .sort((a, b) => rank(a.key) - rank(b.key) || a.index - b.index)
    .map((p) => p.key);
}

/** Dãy loại sản phẩm theo thứ tự đặt, bỏ lặp (lần xuất hiện đầu). Có món chưa rõ loại → [] (không thành luật được). */
export function typeSequenceOf(order: readonly string[], typeOf: (itemKey: string) => string | null): string[] {
  const sequence: string[] = [];
  for (const key of order) {
    const type = typeOf(key);
    if (!type) return [];
    if (!sequence.includes(type)) sequence.push(type);
  }
  return sequence;
}
