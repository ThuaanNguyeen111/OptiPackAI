import { UserRole } from '@/features/auth/auth-models';
import { ApiError } from '@/lib/api/api-error';
import { mapReturnRequest, type ReturnRequest } from '@optipack/ops-core/returns';

/** Tab của danh sách phiếu trả (như web). `all` = không lọc. */
export const RETURN_TABS = [
  { value: 'requested', label: 'Chờ duyệt' },
  { value: 'waiting_decision', label: 'Chờ quyết định' },
  // Vận đơn giao thất bại hãng đang hoàn về (không phải phiếu RMA, không cần duyệt) — khớp web AOFP-674.
  { value: 'carrier_returning', label: 'Hãng đang hoàn về' },
  { value: 'awaiting_receipt', label: 'Chờ hàng về' },
  { value: 'received', label: 'Kho đã nhận' },
  { value: 'closed', label: 'Đã đóng' },
  { value: 'rejected', label: 'Từ chối' },
  { value: 'canceled', label: 'Đã hủy' },
  { value: 'all', label: 'Tất cả' },
] as const;
export type ReturnTab = (typeof RETURN_TABS)[number]['value'];

/** Tab của một trạng thái phiếu (phiếu vừa duyệt/từ chối/hủy thì danh sách sang tab đó); trạng thái lạ thì Tất cả. */
export function tabForStatus(status: string): ReturnTab {
  return RETURN_TABS.find((tab) => tab.value === status)?.value ?? 'all';
}

/** Màn chi tiết vừa đổi trạng thái phiếu: lần sau danh sách hiện, nhảy sang tab này (đọc một lần). */
let followTab: ReturnTab | null = null;
export const followReturnTab = {
  set(status: string): void { followTab = tabForStatus(status); },
  take(): ReturnTab | null { const tab = followTab; followTab = null; return tab; },
};

export type ReturnAction = 'approve' | 'reject' | 'cancel' | 'replacement' | 'warehouse';

/** Khớp `@Roles` của BE (`returns.controller.ts`): duyệt/từ chối/hủy/tạo đơn thay thế là việc của chủ shop + Admin. */
export function returnActions(slip: ReturnRequest, role: UserRole): ReturnAction[] {
  const decide = role === UserRole.ADMIN || role === UserRole.STORE_OWNER;
  const warehouse = role === UserRole.ADMIN || role === UserRole.WAREHOUSE_STAFF;
  const actions: ReturnAction[] = [];
  if (decide && slip.status === 'requested') actions.push('approve', 'reject');
  if (decide && slip.status === 'awaiting_receipt') actions.push('cancel');
  if (decide && slip.type === 'exchange' && slip.status === 'closed' && slip.replacementStatus === 'failed') actions.push('replacement');
  if (warehouse && (slip.status === 'awaiting_receipt' || slip.status === 'received')) actions.push('warehouse');
  return actions;
}

/** `GET /returns` trả mảng hoặc `{ items, total }`. */
export function readReturnList(value: unknown): { items: ReturnRequest[]; total: number } {
  const row = value as { items?: unknown; total?: unknown } | null;
  const items = Array.isArray(value) ? value : row?.items;
  if (!Array.isArray(items)) throw new ApiError('Máy chủ trả danh sách không hợp lệ.', { status: 422 });
  const list = items.map(mapReturnRequest).filter((item): item is ReturnRequest => item !== null);
  return { items: list, total: typeof row?.total === 'number' ? row.total : list.length };
}

export function readReturn(value: unknown): ReturnRequest {
  const slip = mapReturnRequest(value);
  if (!slip) throw new ApiError('Máy chủ không trả phiếu trả hàng hợp lệ.', { status: 422 });
  return slip;
}
