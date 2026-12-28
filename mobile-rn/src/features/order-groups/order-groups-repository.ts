import { api } from '@/features/auth/auth-store';
import { ApiError } from '@/lib/api/api-error';
import type { GroupStageId } from '@optipack/ops-core/group-stages';
import { mapOrderGroup, mapStaffSearchItem, type OrderGroup, type StaffSearchItem } from '@optipack/ops-core/order-groups';
import { mergeStage, packagingLine, readTimeline, statusesOf, type GroupsFilter, type TimelineEntry } from './order-groups-model';

const path = (id: string, action = '') => `/order-groups/${encodeURIComponent(id)}${action}`;

function readGroups(raw: unknown): OrderGroup[] {
  return Array.isArray(raw) ? raw.map(mapOrderGroup).filter((row): row is OrderGroup => row !== null) : [];
}

function readGroup(raw: unknown): OrderGroup {
  const group = mapOrderGroup(raw);
  if (!group) throw new ApiError('Máy chủ trả dữ liệu nhóm đơn không đúng dạng.', { status: 0, errorCode: 'BAD_RESPONSE' });
  return group;
}

export const orderGroups = {
  /** Một chặng = vài trạng thái; BE lọc một trạng thái mỗi lần nên hỏi song song rồi gộp (giống web). */
  async list(stage: GroupStageId, q: string, mine = false): Promise<OrderGroup[]> {
    const lists = await Promise.all(
      statusesOf(stage).map(async (status) => readGroups(await api.get('/order-groups', { query: { fulfillment_status: status, q: q.trim() || undefined, mine: mine ? 'true' : undefined } }))),
    );
    return mergeStage(lists);
  },
  /** Thiếu hàng = thiếu tồn hoặc đang chờ duyệt vì báo thiếu lúc lấy (như web), BE không lọc được cả hai nên gọi 2 lần rồi gộp. */
  async filtered(filter: GroupsFilter, q: string): Promise<OrderGroup[]> {
    const ask = async (query: Record<string, string>) => readGroups(await api.get('/order-groups', { query: { ...query, q: q.trim() || undefined } }));
    if (filter === 'express') return ask({ order_priority: 'express' });
    // Bỏ nhóm mẫu để danh sách đúng bằng số ở Tổng quan.
    if (filter === 'overdue') return ask({ order_priority: 'express', is_overdue: 'true', hide_demo: 'true' });
    if (filter === 'dueSoon') return ask({ order_priority: 'express', is_due_soon: 'true', hide_demo: 'true' });
    const review = await ask({ fulfillment_status: 'partial_needs_review' });
    if (filter === 'review') return review;
    const seen = new Set(review.map((group) => group.id));
    return [...review, ...(await ask({ stock_shortage: 'true' })).filter((group) => !seen.has(group.id))];
  },
  /** `mine`: nhân viên chỉ mở được nhóm giao cho mình (BE trả 403 nếu không phải). */
  async get(id: string, mine = false): Promise<OrderGroup> {
    return readGroup(await api.get(path(id), mine ? { query: { mine: 'true' } } : undefined));
  },
  /** `staffId` null = BE tự chọn người ít việc nhất. */
  async assign(id: string, staffId: string | null): Promise<OrderGroup> {
    return readGroup(await api.post(path(id, '/assign'), staffId ? { staff_id: staffId } : {}));
  },
  async staff(q: string): Promise<StaffSearchItem[]> {
    const raw = await api.get('/order-groups/staff/search', { query: { q: q.trim() || undefined } });
    return Array.isArray(raw) ? raw.map(mapStaffSearchItem).filter((row): row is StaffSearchItem => row !== null) : [];
  },
  /** Tách 1 đơn thành nhóm riêng; trả nhóm mới. */
  async split(group: OrderGroup, orderId: string, note: string): Promise<{ sourceGroup: OrderGroup; newGroup: OrderGroup }> {
    const raw = await api.post(path(group.id, `/orders/${encodeURIComponent(orderId)}/split`), { expected_version: group.version, note: note.trim() });
    const row = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
    return { sourceGroup: readGroup(row.sourceGroup ?? row.source_group), newGroup: readGroup(row.newGroup ?? row.new_group) };
  },
  /**
   * AOFP-763 — dòng bao bì của nhóm: có kế hoạch thì số của kế hoạch, chưa có thì bộ giải chạy thử theo số đặt.
   * null = chưa có gì để hiện (kế hoạch rỗng, hoặc ước tính không ra kiện nào).
   */
  async packaging(id: string, hasPlan: boolean): Promise<string | null> {
    return packagingLine(hasPlan ? await api.get(path(id, '/packing-plan')) : await api.get(path(id, '/packing-plan/estimate')), hasPlan);
  },
  async timeline(id: string): Promise<TimelineEntry[]> {
    return readTimeline(await api.get(`/history/order-groups/${encodeURIComponent(id)}/timeline`));
  },
};
