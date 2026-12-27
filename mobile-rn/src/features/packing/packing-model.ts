import { ApiError } from '@/lib/api/api-error';
import { isLiveParcel, parseSealWeight } from '@optipack/ops-core/packing';
import type { OrderGroup } from '@optipack/ops-core/order-groups';

/**
 * Phần kế hoạch đóng gói app cần (BE `toPlanResponse`, camelCase). Kiểu đầy đủ của web kéo theo kiểu 3D
 * nên app chỉ đọc phần này.
 * shortcut: đọc hẹp + ép kiểu sau khi kiểm id/parcels; app cần thêm trường thì thêm ở đây.
 */
export type PlanParcel = {
  parcelNo: number;
  box: { code: string; name: string; kind?: 'box' | 'mailer' };
  status: string;
  estimatedWeightG: number;
  actualWeightKg: number | null;
  weighings?: { weightKg: number; kind: string; isAbnormal: boolean }[];
  placements?: { itemKey: string; sku: string; step?: number }[];
  materials: { name: string; quantity: number; code?: string | null }[];
  /** Hướng dẫn đã viết: app chỉ đọc các bước đặt món để đề xuất sửa (AOFP-772). */
  guide?: { steps?: { step: number; instruction: string; tip: string | null }[] } | null;
  slipPrintedAt?: string | null;
  recipientName?: string | null;
  platformOrderId?: string | null;
  sealPhotoUrls?: string[];
};

export type PackingPlan = {
  id: string;
  version: number;
  status: string;
  failureReason: string | null;
  orders: { overParcelLimit: boolean }[];
  parcels: PlanParcel[];
  totals: { parcels: number; estimatedWeightG: number };
  rejectionReason?: string | null;
  /** AOFP-772 — `edited` = người đóng đã cấu hình lại. */
  source?: 'solver' | 'manual' | 'edited';
};

const record = (value: unknown): Record<string, unknown> | null =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;

/** `GET/POST …/packing-plan…` → `{ plan }`; `plan: null` = nhóm chưa có kế hoạch. */
export function readPlan(raw: unknown): PackingPlan | null {
  const body = record(raw);
  if (!body || !('plan' in body)) throw new ApiError('Máy chủ trả kế hoạch đóng gói không đúng dạng.', { status: 0, errorCode: 'BAD_RESPONSE' });
  const plan = record(body.plan);
  if (!plan) return null;
  if (typeof plan.id !== 'string' || !Array.isArray(plan.parcels)) throw new ApiError('Máy chủ trả kế hoạch đóng gói không đúng dạng.', { status: 0, errorCode: 'BAD_RESPONSE' });
  return { ...(plan as PackingPlan), orders: Array.isArray(plan.orders) ? (plan.orders as PackingPlan['orders']) : [] };
}

export type PackTab = 'pending' | 'partial' | 'packing' | 'packed';

/** Tab hàng đợi đóng gói, theo trạng thái nhóm (khớp web PackagingWorkbench). */
export const PACK_TABS: { value: PackTab; label: string; statuses: string[] }[] = [
  { value: 'pending', label: 'Chờ chấp nhận', statuses: ['pending_approval', 'picked'] },
  { value: 'packing', label: 'Đang đóng gói', statuses: ['approved_for_packing'] },
  { value: 'partial', label: 'Thiếu hàng', statuses: ['partial_needs_review'] },
  { value: 'packed', label: 'Đã đóng gói', statuses: ['packed', 'shipped'] },
];

/** Bắt đầu đóng gói = chấp nhận kế hoạch: kế hoạch `ready` và nhóm `pending_approval`. */
export function canApprove(plan: PackingPlan | null, group: Pick<OrderGroup, 'fulfillmentStatus'>): boolean {
  return plan?.status === 'ready' && group.fulfillmentStatus === 'pending_approval';
}

/** AOFP-772 — cấu hình lại được khi kế hoạch chờ chấp nhận hoặc tính lỗi (`rejected` chỉ còn ở dữ liệu cũ). */
export function canReconfigure(plan: PackingPlan | null): boolean {
  return plan?.status === 'ready' || plan?.status === 'failed' || plan?.status === 'rejected';
}

/** AOFP-772 — SKU của các kiện còn hiệu lực, gộp số lượng: danh sách chọn món phải lấy lại khi trả về lấy hàng. */
export function planItems(plan: PackingPlan): { sku: string; quantity: number }[] {
  const counts = new Map<string, number>();
  for (const parcel of plan.parcels.filter(isLiveParcel)) {
    for (const row of parcelItems(parcel)) counts.set(row.sku, (counts.get(row.sku) ?? 0) + row.quantity);
  }
  return [...counts].map(([sku, quantity]) => ({ sku, quantity }));
}

export type BackToPickingPick = { quantity: number; restock: boolean };

/** Thân `items` của `POST …/back-to-picking`: `restock` = lấy nhầm còn tốt (nhập lại kệ); không có = hàng hỏng, ghi huỷ. */
export function backToPickingItems(picks: Record<string, BackToPickingPick>): { sku: string; quantity: number; restock?: boolean }[] {
  return Object.entries(picks).map(([sku, pick]) => ({ sku, quantity: pick.quantity, ...(pick.restock ? { restock: true } : {}) }));
}

/** Có đơn vượt số kiện cho phép: BE bắt ghi lý do (≥3 ký tự) khi chấp nhận. */
export function needsOverrideReason(plan: PackingPlan): boolean {
  return plan.orders.some((order) => order.overParcelLimit);
}

export function isSealing(plan: PackingPlan | null): boolean {
  return plan?.status === 'approved' || plan?.status === 'packing';
}

/** Mọi kiện còn hiệu lực đã niêm phong mà kế hoạch vẫn `packing` → hiện «Hoàn tất đóng gói». */
export function canFinish(plan: PackingPlan): boolean {
  const live = plan.parcels.filter(isLiveParcel);
  return plan.status === 'packing' && live.length > 0 && live.every((parcel) => parcel.status === 'sealed');
}

/** Kiện đang làm: kiện chờ niêm phong đầu tiên. */
export function nextParcel(plan: PackingPlan): PlanParcel | null {
  return plan.parcels.find((parcel) => isLiveParcel(parcel) && parcel.status === 'pending') ?? null;
}

/** Quyết định thiếu hàng bị khoá khi đang chờ khách trả lời (giao thiếu cần khách đồng ý). */
export function canDecidePartial(group: Pick<OrderGroup, 'fulfillmentStatus' | 'customerConfirmation'>): boolean {
  return group.fulfillmentStatus === 'partial_needs_review' && !group.customerConfirmation;
}

export type SealDraft = { weight: string; slipPrinted: boolean; photos: number; requirePhoto: boolean };

/** Lý do chưa niêm phong được (theo thứ tự làm); null = được bấm. BE vẫn kiểm lại. */
export function sealBlocker(draft: SealDraft): string | null {
  if (!draft.slipPrinted) return 'In phiếu đơn hàng trước khi niêm phong.';
  if (parseSealWeight(draft.weight) === null) return draft.weight.trim() ? 'Cân phải là số từ 0,001 đến 100 kg.' : 'Nhập cân của kiện.';
  if (draft.requirePhoto && draft.photos === 0) return 'Chụp ít nhất 1 ảnh kiện đã đóng.';
  return null;
}

/** Món trong kiện, gộp theo SKU (vị trí xếp có 1 dòng mỗi món). */
export function parcelItems(parcel: PlanParcel): { sku: string; quantity: number }[] {
  const counts = new Map<string, number>();
  for (const placement of parcel.placements ?? []) counts.set(placement.sku, (counts.get(placement.sku) ?? 0) + 1);
  return [...counts].map(([sku, quantity]) => ({ sku, quantity }));
}

/** Kiện có vị trí xếp mà chưa có hướng dẫn: phải nhờ BE viết trước khi mở trang hướng dẫn nhúng. */
export function needsGuide(plan: PackingPlan, parcel: PlanParcel): boolean {
  return (plan.status === 'ready' || isSealing(plan)) && (parcel.placements?.length ?? 0) > 0 && !parcel.guide;
}
