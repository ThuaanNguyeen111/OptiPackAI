import type { ReturnRefundQuote } from './return-refund.util';
import { ReturnStatus, ReturnType } from './enums/return.enums';
import type { ReturnRequest } from './schemas/return-request.schema';

/** 3 nhóm việc của trang Trả hàng; mỗi phiếu nằm đúng 1 nhóm. */
export const RETURN_TABS = ['need_action', 'warehouse', 'done'] as const;
export type ReturnTab = (typeof RETURN_TABS)[number];

export interface ReturnCounts {
  all: number;
  byTab: Record<ReturnTab, number>;
  byStatus: Record<ReturnStatus, number>;
}

type Row = Pick<ReturnRequest, 'status' | 'type' | 'replacement_status'>;

/** Cần xử lý = chờ quyết định, chờ duyệt, hoặc đổi hàng mà chưa tạo được đơn thay thế. */
export function returnTabOf(row: Row): ReturnTab {
  const replacementFailed = row.type === ReturnType.EXCHANGE && row.status === ReturnStatus.CLOSED && row.replacement_status === 'failed';
  if (row.status === ReturnStatus.WAITING_DECISION || row.status === ReturnStatus.REQUESTED || replacementFailed) return 'need_action';
  return row.status === ReturnStatus.AWAITING_RECEIPT || row.status === ReturnStatus.RECEIVED ? 'warehouse' : 'done';
}

export function countReturns(rows: readonly Row[]): ReturnCounts {
  const byStatus = Object.fromEntries(Object.values(ReturnStatus).map((s) => [s, 0])) as Record<ReturnStatus, number>;
  const byTab: Record<ReturnTab, number> = { need_action: 0, warehouse: 0, done: 0 };
  for (const row of rows) {
    byStatus[row.status] += 1;
    byTab[returnTabOf(row)] += 1;
  }
  return { all: rows.length, byTab, byStatus };
}

/** Bỏ dấu tiếng Việt và hoa thường để tìm "ao thun" ra "Áo thun". */
export function foldText(text: string): string {
  return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase().trim();
}

/** Tìm trong mã phiếu, mã đơn, mã nhóm, SKU và tên hàng của phiếu. */
export function returnMatches(
  row: Pick<ReturnRequest, 'rma_code' | 'items'>,
  search: string,
  extra: { orderCodes: readonly string[]; groupCode: string | null; refund?: Pick<ReturnRefundQuote, 'lines'> },
): boolean {
  const text = [
    row.rma_code,
    ...extra.orderCodes,
    extra.groupCode ?? '',
    ...row.items.map((i) => i.seller_sku),
    ...(extra.refund?.lines ?? []).map((l) => `${l.name ?? ''} ${l.variation ?? ''}`),
  ].join('\n');
  return foldText(text).includes(foldText(search));
}

const TAB_ORDER: Record<ReturnTab, number> = { need_action: 0, warehouse: 1, done: 2 };

/** `newest` = mới tạo trước; `work_first` = Cần xử lý, Kho đang xử lý, Đã xong, trong mỗi nhóm mới tạo trước. */
export function sortReturns<T extends Row & { created_at?: Date }>(rows: T[], sort: 'newest' | 'work_first'): T[] {
  const time = (row: T): number => row.created_at?.getTime() ?? 0;
  return rows.sort((a, b) => (sort === 'work_first' ? TAB_ORDER[returnTabOf(a)] - TAB_ORDER[returnTabOf(b)] : 0) || time(b) - time(a));
}
