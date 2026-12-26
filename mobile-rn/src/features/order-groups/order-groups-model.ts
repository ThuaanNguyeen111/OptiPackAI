import { formatVnd } from '@/lib/format';
import { platformName } from '@/lib/platforms';
import type { Href } from 'expo-router';
import { UserRole } from '@/features/auth/auth-models';
import { GROUP_STAGES, type GroupStageId } from '@optipack/ops-core/group-stages';
import { canRegroup, type OrderGroup } from '@optipack/ops-core/order-groups';

export const STAGE_TABS = GROUP_STAGES.map((stage) => ({ value: stage.id, label: stage.label[0] }));

export function statusesOf(stage: GroupStageId): string[] {
  return GROUP_STAGES.find((item) => item.id === stage)?.statuses.map((item) => item.status) ?? [];
}

/** Đổi người lấy hàng: Admin, khi nhóm chưa lấy xong (khớp web `PICKER_REASSIGNABLE`). */
const REASSIGNABLE = ['awaiting_packaging', 'picking', 'partial_needs_review'];
export function canReassignPicker(group: Pick<OrderGroup, 'fulfillmentStatus'>, role: UserRole): boolean {
  return role === UserRole.ADMIN && REASSIGNABLE.includes(group.fulfillmentStatus);
}

/** Màn app làm bước kế tiếp của nhóm (thay `nextStepFor` của web, vốn trả đường dẫn web). */
export function nextStepRoute(group: Pick<OrderGroup, 'id' | 'fulfillmentStatus'>): { label: string; href: Href } | null {
  switch (group.fulfillmentStatus) {
    case 'awaiting_packaging':
    case 'picking':
    case 'picked':
      return { label: 'Mở lượt lấy hàng', href: { pathname: '/pick-group/[groupId]', params: { groupId: group.id } } };
    case 'partial_needs_review':
    case 'pending_approval':
    case 'approved_for_packing':
      return { label: 'Mở đóng gói', href: { pathname: '/packing-group/[id]', params: { id: group.id } } };
    case 'packed':
      return { label: 'Tạo vận đơn', href: { pathname: '/shipment-new/[groupId]', params: { groupId: group.id } } };
    case 'shipped':
    case 'delivered':
      return { label: 'Xem vận chuyển', href: '/shipping' };
    case 'returning':
    case 'returned':
      return { label: 'Mở trả hàng', href: '/returns' };
    default:
      return null;
  }
}

/** Nhân viên kho / đóng gói: chỉ nhóm được giao cho mình, chỉ xem. */
export function isOwnGroupsRole(role: UserRole | undefined): boolean {
  return role === UserRole.WAREHOUSE_STAFF || role === UserRole.PACKAGING_STAFF;
}

/** Nút mở trang làm việc của chính nhân viên tại nhóm này; null khi trang đó không còn việc với nhóm. */
export function ownWorkRoute(group: Pick<OrderGroup, 'id' | 'fulfillmentStatus'>, role: UserRole | undefined): { label: string; href: Href } | null {
  const status = group.fulfillmentStatus;
  if (role === UserRole.WAREHOUSE_STAFF && ['awaiting_packaging', 'picking', 'partial_needs_review', 'picked'].includes(status)) {
    return { label: 'Mở trang lấy hàng', href: { pathname: '/pick-group/[groupId]', params: { groupId: group.id } } };
  }
  if (role === UserRole.PACKAGING_STAFF && ['partial_needs_review', 'pending_approval', 'approved_for_packing', 'packed'].includes(status)) {
    return { label: 'Mở trạm đóng gói', href: { pathname: '/packing-group/[id]', params: { id: group.id } } };
  }
  return null;
}

/** Gộp kết quả nhiều trạng thái của một chặng: bỏ trùng, mới nhất lên đầu, nhóm đã gộp vào nhóm khác thì ẩn. */
export function mergeStage(lists: OrderGroup[][]): OrderGroup[] {
  const byId = new Map<string, OrderGroup>();
  for (const group of lists.flat()) if (!group.mergedIntoGroupId) byId.set(group.id, group);
  return [...byId.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export type TimelineEntry = { id: string; at: string; summary: string; actor: string };

/** `GET /history/order-groups/:id/timeline` → các mốc (mới nhất trước). */
/** Trạng thái nhóm đã có kế hoạch đóng gói (trước đó chỉ ước tính được). */
const PLANNED_STATUSES = new Set(['pending_approval', 'approved_for_packing', 'packed', 'shipped', 'delivered', 'returning', 'returned']);
export const hasPackingPlan = (status: string): boolean => PLANNED_STATUSES.has(status);

/**
 * AOFP-763 — dòng bao bì của nhóm từ trả lời BE: `{ plan: { totals } }` (đã có kế hoạch) hoặc `{ estimate }` (chạy thử theo số đặt).
 * null = chưa có gì để hiện.
 */
export function packagingLine(raw: unknown, hasPlan: boolean): string | null {
  const body = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  const count = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? value : 0);
  if (hasPlan) {
    const plan = typeof body.plan === 'object' && body.plan !== null ? (body.plan as Record<string, unknown>) : {};
    const totals = typeof plan.totals === 'object' && plan.totals !== null ? (plan.totals as Record<string, unknown>) : {};
    const parcels = count(totals.parcels);
    return parcels > 0 ? `${parcels} kiện · ${formatVnd(count(totals.packagingCostVnd))}` : null;
  }
  const estimate = typeof body.estimate === 'object' && body.estimate !== null ? (body.estimate as Record<string, unknown>) : {};
  const notReady = Array.isArray(estimate.notReady) ? estimate.notReady.length : 0;
  if (notReady > 0) return `Chưa ước tính được: ${notReady} SKU chưa đo`;
  const parcels = count(estimate.parcelCount);
  return parcels > 0 ? `Ước tính ~${parcels} kiện · ${formatVnd(count(estimate.totalVnd))}` : null;
}

export function readTimeline(raw: unknown): TimelineEntry[] {
  const items = typeof raw === 'object' && raw !== null && Array.isArray((raw as { items?: unknown }).items) ? (raw as { items: unknown[] }).items : [];
  return items.flatMap((item, index) => {
    if (typeof item !== 'object' || item === null) return [];
    const row = item as Record<string, unknown>;
    const at = typeof row.occurredAt === 'string' ? row.occurredAt : typeof row.occurred_at === 'string' ? row.occurred_at : '';
    const summary = typeof row.summary === 'string' ? row.summary : '';
    if (!at || !summary) return [];
    const actor = typeof row.actor === 'object' && row.actor !== null && typeof (row.actor as { name?: unknown }).name === 'string' ? (row.actor as { name: string }).name : '';
    return [{ id: typeof row.id === 'string' ? row.id : String(index), at, summary, actor }];
  }).sort((a, b) => b.at.localeCompare(a.at));
}

/** Nhóm gộp đa sàn ghi "AURELLE + Chợ Phiên" (khớp web AOFP-665); BE cũ chưa trả `consolidation` thì lấy từ các đơn. */
export function groupPlatforms(group: Pick<OrderGroup, 'platform' | 'orders' | 'consolidation'>): string {
  const platforms = group.consolidation?.platforms.length
    ? group.consolidation.platforms
    : [group.platform, ...group.orders.map((order) => order.platform)];
  return [...new Set(platforms.filter(Boolean))].map(platformName).join(' + ');
}

/** Tách 1 đơn khỏi nhóm: khớp `@Roles` BE (`POST /order-groups/:id/orders/:orderId/split`) và web (nhóm chưa lấy xong, còn ≥ 2 đơn). */
const SPLIT_ROLES: UserRole[] = [UserRole.ADMIN, UserRole.SHIPPING_COORDINATOR, UserRole.STORE_OWNER];
export function canSplitOrder(group: Pick<OrderGroup, 'fulfillmentStatus' | 'orders'>, role: UserRole): boolean {
  return SPLIT_ROLES.includes(role) && canRegroup(group.fulfillmentStatus) && group.orders.length > 1;
}

/** Lý do tách 3–300 ký tự (khớp DTO BE); null = hợp lệ hoặc còn trống. */
export function splitNoteError(note: string): string | null {
  const length = note.trim().length;
  if (length > 0 && length < 3) return 'Cần ít nhất 3 ký tự.';
  if (length > 300) return 'Tối đa 300 ký tự.';
  return null;
}

/** Bộ lọc Tổng quan gửi sang, cùng tên tham số với web: `?status=picking`, `?express=1`, `?express=1&overdue=1`, `?express=1&due_soon=1`, `?shortage=1`. */
export type GroupsLink = { stage: GroupStageId } | { filter: GroupsFilter };
export type GroupsFilter = 'express' | 'overdue' | 'dueSoon' | 'shortage' | 'review';

export const GROUPS_FILTER_LABELS: Record<GroupsFilter, string> = {
  express: 'Đơn hỏa tốc',
  overdue: 'Hỏa tốc quá hạn',
  dueSoon: 'Hỏa tốc sắp hạn',
  shortage: 'Nhóm thiếu hàng',
  review: 'Thiếu hàng cần duyệt',
};

export function readGroupsLink(params: { status?: string | string[]; express?: string | string[]; overdue?: string | string[]; due_soon?: string | string[]; shortage?: string | string[] }): GroupsLink | null {
  const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);
  if (one(params.overdue) === '1') return { filter: 'overdue' };
  if (one(params.due_soon) === '1') return { filter: 'dueSoon' };
  if (one(params.express) === '1') return { filter: 'express' };
  if (one(params.shortage) === '1') return { filter: 'shortage' };
  const status = one(params.status);
  if (status === 'partial_needs_review') return { filter: 'review' };
  const stage = GROUP_STAGES.find((item) => item.statuses.some((row) => row.status === status));
  return stage ? { stage: stage.id } : null;
}
