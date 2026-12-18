import { platformName } from '@/lib/platforms';
import type { Href } from 'expo-router';
import { UserRole } from '@/features/auth/auth-models';
import { GROUP_STAGES, type GroupStageId } from '@optipack/ops-core/group-stages';
import type { OrderGroup } from '@optipack/ops-core/order-groups';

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

/** Gộp kết quả nhiều trạng thái của một chặng: bỏ trùng, mới nhất lên đầu, nhóm đã gộp vào nhóm khác thì ẩn. */
export function mergeStage(lists: OrderGroup[][]): OrderGroup[] {
  const byId = new Map<string, OrderGroup>();
  for (const group of lists.flat()) if (!group.mergedIntoGroupId) byId.set(group.id, group);
  return [...byId.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export type TimelineEntry = { id: string; at: string; summary: string; actor: string };

/** `GET /history/order-groups/:id/timeline` → các mốc (mới nhất trước). */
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

/** Nhóm gộp có thể chứa đơn nhiều sàn: liệt kê đủ, không chỉ sàn của đơn đầu. */
export function groupPlatforms(group: Pick<OrderGroup, 'platform' | 'orders'>): string {
  return [...new Set([group.platform, ...group.orders.map((order) => order.platform)].filter(Boolean))].map(platformName).join(', ');
}
