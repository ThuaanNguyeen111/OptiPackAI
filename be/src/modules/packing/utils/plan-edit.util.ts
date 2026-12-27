import type { PlanParcel } from '../schemas/packing-plan.schema';
import { expectedZipBags, packagingCostOf, type ZipPricedProfile } from './parcels.util';

/**
 * AOFP-772 — cấu hình lại kế hoạch: so bản người đóng lưu với bản trước đó. Hàm thuần.
 * `box` đổi thùng / túi của một kiện giữ nguyên món · `move` món đổi kiện · `parcel_count` thêm / bớt kiện ·
 * `order` người đóng tự chọn thứ tự đặt món của một kiện.
 */
export type EditChangeKind = 'box' | 'move' | 'parcel_count' | 'order';

export interface EditChange {
  kind: EditChangeKind;
  /** box: mã thùng cũ → mới; parcel_count: số kiện cũ → mới; move: để trống. */
  from: string;
  to: string;
  skus: string[];
  detail: string;
}

type ParcelLike = Pick<PlanParcel, 'parcel_no' | 'box' | 'placements'>;

const signatureOf = (p: ParcelLike): string => p.placements.map((q) => q.item_key).sort().join('|');
const skusOf = (p: ParcelLike): string[] => [...new Set(p.placements.map((q) => q.sku))];

/** Mã SKU theo thứ tự đặt, bỏ lặp liền nhau: "KINH-001 > ATHUN-021". */
const skuOrderOf = (p: ParcelLike): string =>
  [...p.placements]
    .sort((a, b) => a.step - b.step)
    .map((q) => q.sku)
    .filter((sku, index, all) => sku !== all[index - 1])
    .join(' > ');

/** `orderedParcelNos`: các kiện (số kiện của bản mới) mà người đóng TỰ chọn thứ tự đặt. */
export function editChangesOf(before: readonly ParcelLike[], after: readonly ParcelLike[], orderedParcelNos: readonly number[] = []): EditChange[] {
  const changes: EditChange[] = [];
  const old = new Map(before.map((p) => [signatureOf(p), p]));
  const moved = new Set<string>();
  for (const p of after) {
    const same = old.get(signatureOf(p));
    if (!same) {
      // Tập món của kiện này không trùng kiện cũ nào: có món vừa đổi kiện.
      for (const sku of skusOf(p)) moved.add(sku);
    } else if (same.box.code !== p.box.code) {
      changes.push({
        kind: 'box',
        from: same.box.code,
        to: p.box.code,
        skus: skusOf(p),
        detail: `Kiện ${String(p.parcel_no)}: ${same.box.code} → ${p.box.code}`,
      });
    }
  }
  for (const p of after) {
    if (!orderedParcelNos.includes(p.parcel_no)) continue;
    const same = old.get(signatureOf(p));
    const [from, to] = [same ? skuOrderOf(same) : '', skuOrderOf(p)];
    if (from !== to) changes.push({ kind: 'order', from, to, skus: skusOf(p), detail: `Kiện ${String(p.parcel_no)}: thứ tự đặt ${to}` });
  }
  // Kế hoạch tính lỗi chưa có kiện nào: mọi thứ là mới, không gọi là "chuyển món".
  if (moved.size > 0 && before.length > 0) {
    changes.push({ kind: 'move', from: '', to: '', skus: [...moved], detail: `Chuyển món giữa các kiện: ${[...moved].join(', ')}` });
  }
  if (before.length !== after.length) {
    changes.push({
      kind: 'parcel_count',
      from: String(before.length),
      to: String(after.length),
      skus: [],
      detail: `Số kiện: ${String(before.length)} → ${String(after.length)}`,
    });
  }
  return changes;
}

/** Tổng vật tư của một bản kế hoạch — để ghi chênh lệch giữa bản bộ giải và bản đã cấu hình lại. */
export interface PlanTotals {
  parcels: number;
  /** Thùng / túi + vật tư chèn + túi zip dự kiến. */
  packaging_cost_vnd: number;
  box_cost_vnd: number;
  materials_cost_vnd: number;
  zip_bags: number;
  estimated_weight_g: number;
  /** Độ đầy trung bình các kiện; null khi không có kiện. */
  avg_fill_ratio: number | null;
}

type TotalsParcel = Pick<PlanParcel, 'box' | 'materials_cost_vnd' | 'zip_bags' | 'placements' | 'estimated_weight_g' | 'fill_ratio'>;

export function planTotalsOf(parcels: readonly TotalsParcel[], profiles: readonly ZipPricedProfile[]): PlanTotals {
  const sum = (pick: (p: TotalsParcel) => number): number => parcels.reduce((total, p) => total + pick(p), 0);
  const fills = parcels.map((p) => p.fill_ratio).filter((f): f is number => typeof f === 'number');
  return {
    parcels: parcels.length,
    // Bản so sánh là kế hoạch chưa niêm phong: túi zip tính theo dự kiến. Đọc từng trường, KHÔNG trải `...p`:
    // kiện đọc từ DB là bản ghi mongoose, trải ra sẽ mất các trường (nằm ở getter).
    packaging_cost_vnd: sum((p) =>
      packagingCostOf({ box: p.box, materials_cost_vnd: p.materials_cost_vnd, zip_bags: p.zip_bags, placements: p.placements, box_consumed: false }, profiles),
    ),
    box_cost_vnd: sum((p) => Math.round(p.box.price_vnd ?? 0)),
    materials_cost_vnd: sum((p) => Math.round(p.materials_cost_vnd)),
    zip_bags: sum((p) => expectedZipBags(p.placements, profiles).reduce((n, bag) => n + bag.quantity, 0)),
    estimated_weight_g: sum((p) => p.estimated_weight_g),
    avg_fill_ratio: fills.length > 0 ? Math.round((fills.reduce((a, b) => a + b, 0) / fills.length) * 1000) / 1000 : null,
  };
}
