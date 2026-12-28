import type { Types } from 'mongoose';
import {
  INACTIVE_PARCEL_STATUSES,
  type PackingPlan,
  type ParcelStatus,
  type PlanParcel,
} from '../schemas/packing-plan.schema';

/** Kiểu "đối tượng thuần" của 1 class schema — để sao chép/ghi đè field mà không mang prototype class. */
export type Plain<T> = { [K in keyof T]: T[K] };

/**
 * HỢP ĐỒNG DUY NHẤT cho module khác (shipping, documents) đọc kiện của 1 nhóm.
 * Không tự đọc field bên trong `packing_plans` ở nơi khác — đổi mô hình chỉ
 * cần sửa ở đây.
 */
export interface ParcelView {
  parcelNo: number;
  orderId: string;
  /** AOFP-224 — mọi đơn có hàng trong kiện (gồm đơn chủ `orderId`). */
  orderIds: string[];
  platformOrderId: string | null;
  /** Thứ tự kiện trong CÙNG đơn (0, 1, …). */
  indexInOrder: number;
  boxCode: string;
  boxName: string;
  outerMm: { length_mm: number; width_mm: number; height_mm: number };
  estimatedWeightG: number;
  actualWeightKg: number | null;
  shippingCostVnd: number | null;
  /** Món thật trong kiện, theo từng đơn (kiện chung có nhiều đơn). Rỗng = kế hoạch cũ không ghi món. */
  contents: ParcelContent[];
}

export interface ParcelContent {
  orderId: string;
  sku: string;
  quantity: number;
}

/** Hồ sơ SKU của kế hoạch, phần cần để tính túi zip. */
export type ZipPricedProfile = Pick<PackingPlan['item_profiles'][number], 'sku' | 'zip_bag_code' | 'zip_bag_price_vnd'>;

/** Túi zip một kiện SẼ dùng: mỗi món có túi = 1 túi (đúng cách trừ kho lúc niêm phong), giá theo hồ sơ SKU của kế hoạch. */
export function expectedZipBags(
  placements: readonly { sku: string }[],
  profiles: readonly ZipPricedProfile[],
): { code: string; quantity: number; cost_vnd: number }[] {
  const bySku = new Map(profiles.map((p) => [p.sku, p]));
  const rows = new Map<string, { code: string; quantity: number; cost_vnd: number }>();
  for (const q of placements) {
    const profile = bySku.get(q.sku);
    if (!profile?.zip_bag_code) continue;
    const row = rows.get(profile.zip_bag_code) ?? { code: profile.zip_bag_code, quantity: 0, cost_vnd: 0 };
    row.quantity += 1;
    row.cost_vnd += Math.round(profile.zip_bag_price_vnd ?? 0);
    rows.set(profile.zip_bag_code, row);
  }
  return [...rows.values()];
}

/**
 * Tiền bao bì của 1 kiện: thùng (hoặc bịch) + vật tư + túi zip, theo giá chụp lại. Mọi màn dùng chung hàm này.
 * AOFP-763 — truyền `profiles` thì kiện CHƯA niêm phong cũng tính túi zip dự kiến (giá túi thật chỉ được chụp lúc niêm phong);
 * không truyền thì chỉ tính túi đã chụp, như trước.
 */
export function packagingCostOf(
  parcel: Pick<PlanParcel, 'box' | 'materials_cost_vnd' | 'zip_bags'> & { box_consumed?: boolean; placements?: readonly { sku: string }[] },
  profiles?: readonly ZipPricedProfile[],
): number {
  // Bản ghi cũ đọc thô từ DB có thể thiếu trường tiền.
  const vnd = (value: number | null | undefined): number => Math.round(value ?? 0);
  const sealedZip = (parcel.zip_bags ?? []).reduce((sum, bag) => sum + vnd(bag.cost_vnd), 0);
  const plannedZip =
    profiles && !parcel.box_consumed ? expectedZipBags(parcel.placements ?? [], profiles).reduce((sum, bag) => sum + bag.cost_vnd, 0) : 0;
  return vnd(parcel.box.price_vnd) + vnd(parcel.materials_cost_vnd) + sealedZip + plannedZip;
}

/** Phần của kế hoạch cần để tính tiền: không kéo theo tọa độ xếp, bảng so thùng, hướng dẫn của AI. */
export const PLAN_MONEY_FIELDS = [
  'order_group_id', 'status', 'parcels.parcel_no', 'parcels.status', 'parcels.order_id', 'parcels.order_ids', 'parcels.platform_order_id',
  'parcels.box.code', 'parcels.box.name', 'parcels.box.kind', 'parcels.box.price_vnd', 'parcels.box.outer_mm',
  'parcels.materials.code', 'parcels.materials.name', 'parcels.materials.quantity', 'parcels.materials.cost_vnd', 'parcels.materials_cost_vnd',
  'parcels.zip_bags', 'parcels.placements.sku', 'parcels.placements.order_id',
].join(' ');

/** Trường phiên đóng gói của 1 kiện MỚI (chưa quét, chưa niêm phong). */
export function freshParcelSession(hasFragile: boolean): Pick<
  PlanParcel,
  | 'status'
  | 'has_fragile'
  | 'scans'
  | 'box_consumed'
  | 'box_source_used'
  | 'box_source_override'
  | 'sealed_by'
  | 'sealed_at'
  | 'slip_printed_at'
  | 'slip_printed_by'
  | 'weighings'
  | 'reviews'
  | 'unpack'
> {
  return {
    status: 'pending',
    has_fragile: hasFragile,
    scans: [],
    box_consumed: false,
    box_source_used: null,
    box_source_override: null,
    sealed_by: null,
    sealed_at: null,
    slip_printed_at: null,
    slip_printed_by: null,
    weighings: [],
    reviews: [],
    unpack: null,
  };
}

/**
 * Trạng thái THẬT của kiện. Kế hoạch đã `packed` trước 05/10/2026 không có
 * trường `status` (Mongoose điền mặc định `pending`) → coi là đã niêm phong.
 */
export function effectiveParcelStatus(planStatus: string, parcel: Pick<PlanParcel, 'status' | 'sealed_at'>): ParcelStatus {
  if (planStatus === 'packed' && parcel.status === 'pending' && parcel.sealed_at === null) return 'sealed';
  return parcel.status;
}

/** Kiện còn đi giao (không phải đang/đã tháo). */
export function isLiveParcel(parcel: Pick<PlanParcel, 'status'>): boolean {
  return !INACTIVE_PARCEL_STATUSES.includes(parcel.status);
}

function contentsOf(parcel: Pick<PlanParcel, 'order_id' | 'placements'>): ParcelContent[] {
  const out = new Map<string, ParcelContent>();
  for (const item of (parcel.placements as PlanParcel['placements'] | undefined) ?? []) {
    const orderId = (item.order_id ?? parcel.order_id).toString();
    const key = `${orderId}|${item.sku}`;
    const line = out.get(key) ?? { orderId, sku: item.sku, quantity: 0 };
    line.quantity += 1;
    out.set(key, line);
  }
  return [...out.values()];
}

export function parcelsOfPlan(plan: { parcels: PlanParcel[] }): ParcelView[] {
  const seenPerOrder = new Map<string, number>();
  // Kiện đang/đã tháo (đơn bị hủy sau khi đóng) không còn là kiện để giao/in nhãn.
  return [...plan.parcels]
    .filter(isLiveParcel)
    .sort((a, b) => a.parcel_no - b.parcel_no)
    .map((p) => {
      const orderId = p.order_id.toString();
      const indexInOrder = seenPerOrder.get(orderId) ?? 0;
      seenPerOrder.set(orderId, indexInOrder + 1);
      return {
        parcelNo: p.parcel_no,
        orderId,
        orderIds: (p.order_ids && p.order_ids.length > 0 ? p.order_ids : [p.order_id]).map((id) => id.toString()),
        platformOrderId: p.platform_order_id,
        indexInOrder,
        boxCode: p.box.code,
        boxName: p.box.name,
        outerMm: {
          length_mm: p.box.outer_mm.length_mm,
          width_mm: p.box.outer_mm.width_mm,
          height_mm: p.box.outer_mm.height_mm,
        },
        estimatedWeightG: p.estimated_weight_g,
        actualWeightKg: p.actual_weight_kg,
        shippingCostVnd: p.shipping_cost_vnd,
        contents: contentsOf(p),
      };
    });
}

/**
 * Hàng thật nằm trong các kiện `parcelNos`, gộp theo SKU. null khi kế hoạch thiếu một kiện
 * được hỏi hoặc kiện không ghi món nào (dữ liệu cũ) — nơi gọi tự chọn nguồn khác.
 */
export function itemsInParcels(
  plan: { parcels: { parcel_no: number; placements?: { sku: string }[] }[] },
  parcelNos: readonly number[],
): { sku: string; quantity: number }[] | null {
  const quantities = new Map<string, number>();
  for (const no of new Set(parcelNos)) {
    const placements = plan.parcels.find((p) => p.parcel_no === no)?.placements ?? []; // bản ghi cũ đọc bằng lean có thể thiếu mảng
    if (placements.length === 0) return null;
    for (const item of placements) quantities.set(item.sku, (quantities.get(item.sku) ?? 0) + 1);
  }
  return quantities.size === 0 ? null : [...quantities].map(([sku, quantity]) => ({ sku, quantity }));
}

/**
 * Đánh lại số kiện 1..N: theo thứ tự đơn (như `orderIds`), trong mỗi đơn giữ
 * thứ tự cũ. Gọi sau mọi thao tác thêm/bớt/đổi kiện.
 */
export function renumberParcels(parcels: PlanParcel[], orderIds: Types.ObjectId[]): PlanParcel[] {
  const rank = new Map(orderIds.map((id, i) => [id.toString(), i]));
  return [...parcels]
    .sort(
      (a, b) =>
        (rank.get(a.order_id.toString()) ?? 0) - (rank.get(b.order_id.toString()) ?? 0) ||
        a.parcel_no - b.parcel_no,
    )
    .map((p, i) => ({ ...(p as Plain<PlanParcel>), parcel_no: i + 1 }));
}
