import type { BadgeTone } from '@/components/ui/Badge';
import { ApiError } from '@/lib/api/api-error';
import { isId, readCount as int, readRecord, readText as str } from '@/lib/api/response';

export type PickGroup = {
  id: string;
  code: string;
  platform: string;
  status: string;
  assignedTo: string | null;
  warehouseId: string | null;
  orderCount: number;
  express: boolean;
  overdue: boolean;
  deadline: string | null;
  version: number;
  round: number | null;
};

/** `primary`: ô chính của dòng (bin_location_id); còn lại là ô phụ (other_bins). */
export type PickBin = { id: string; code: string; primary: boolean };
export type PickLine = {
  sku: string;
  masterSku: string | null;
  quantity: number;
  picked: number;
  bins: PickBin[];
  allocations: { orderCode: string; quantity: number }[];
};

export type PickDetail = { group: PickGroup; warehouseId: string | null; lines: PickLine[] };
export type ScanMethod = 'barcode' | 'manual';
export type PickWrite = {
  groupId: string;
  body: {
    sku: string;
    warehouse_id: string;
    bin_location_id: string;
    scanned_quantity: number;
    scan_method: ScanMethod;
    expected_pick_round: number;
    client_event_id: string;
  };
};

const norm = (code: string) => code.trim().toUpperCase();

export function readGroup(value: unknown): PickGroup {
  const row = readRecord(value);
  const { id, fulfillmentStatus } = row;
  const version = int(row.version);
  const orderCount = int(row.activeOrderCount) ?? int(row.orderCount);
  if (!isId(id) || !str(fulfillmentStatus) || version === null || orderCount === null) {
    throw new ApiError('Máy chủ trả nhóm đơn không hợp lệ.', { status: 422 });
  }
  return {
    id,
    code: str(row.groupCode) || id.slice(-10),
    platform: str(row.platform),
    status: str(fulfillmentStatus),
    assignedTo: isId(row.assignedStaffId) ? row.assignedStaffId : null,
    warehouseId: isId(row.warehouseId) ? row.warehouseId : null,
    orderCount,
    express: row.orderPriority === 'express',
    overdue: row.isOverdue === true,
    deadline: str(row.packagingDeadline) || null,
    version,
    round: int(row.pickRound),
  };
}

export function readLine(value: unknown): PickLine {
  const row = readRecord(value);
  const sku = str(row.sku);
  const quantity = int(row.quantity);
  const picked = int(row.picked_quantity);
  if (!sku || quantity === null || picked === null) {
    throw new ApiError('Máy chủ trả dòng SKU không hợp lệ.', { status: 422 });
  }
  const bins = [row, ...(Array.isArray(row.other_bins) ? row.other_bins.map(readRecord) : [])].flatMap((bin) =>
    isId(bin.bin_location_id) && str(bin.bin_code)
      ? [{ id: bin.bin_location_id, code: str(bin.bin_code), primary: bin === row }]
      : [],
  );
  const allocations = Array.isArray(row.order_allocations)
    ? row.order_allocations.map(readRecord).flatMap((order) => {
        const orderCode = str(order.platform_order_id);
        const count = int(order.quantity);
        return orderCode && count ? [{ orderCode, quantity: count }] : [];
      })
    : [];
  return { sku, masterSku: str(row.master_sku) || null, quantity, picked, bins, allocations };
}

/** Nhãn như web: GROUP_FULFILLMENT_STATUS_LABELS ở fe/src/types/order-groups.ts. */
export const groupStatusLabels: Record<string, string> = {
  awaiting_packaging: 'Đơn mới — cần lấy',
  picking: 'Đang lấy hàng',
  partial_needs_review: 'Thiếu hàng — chờ quyết định',
  picked: 'Đã lấy xong — đang tính kế hoạch',
  pending_approval: 'Chờ chấp nhận kế hoạch',
  approved_for_packing: 'Đang đóng gói',
  packed: 'Đã đóng gói',
  shipped: 'Đã giao vận',
  delivered: 'Đã giao',
  returning: 'Đang chờ duyệt trả hàng',
  returned: 'Hoàn hàng',
  canceled: 'Đã huỷ',
};

/** Màu theo bước, chép từ GROUP_TONES của fe/src/lib/stage-colors.ts. */
export const groupStatusTones: Record<string, BadgeTone> = {
  awaiting_packaging: 'pick',
  picking: 'pick',
  partial_needs_review: 'warning',
  picked: 'pack',
  pending_approval: 'pack',
  approved_for_packing: 'pack',
  packed: 'ship',
  shipped: 'ship',
  delivered: 'success',
  returning: 'return',
  returned: 'return',
};

export function groupBucket(group: PickGroup): 'work' | 'review' | 'done' {
  if (group.status === 'partial_needs_review') return 'review';
  return group.orderCount > 0 && ['awaiting_packaging', 'picking'].includes(group.status) ? 'work' : 'done';
}

export function sortGroups(groups: PickGroup[]): PickGroup[] {
  return [...groups].sort((a, b) => Number(b.express) - Number(a.express)
    || Number(b.overdue) - Number(a.overdue)
    || (a.deadline ?? '\uffff').localeCompare(b.deadline ?? '\uffff'));
}

export function matchesGroup(group: PickGroup, query: string): boolean {
  return norm(`${group.code} ${group.id} ${group.platform}`).includes(norm(query));
}

export function remaining(line: PickLine): number {
  return Math.max(0, line.quantity - line.picked);
}

/** Dòng đã cộng số chờ gửi (`pendingOf`) vào số đã lấy: màn hình và lượt quét sau tính theo số này. */
export function withPending(lines: PickLine[], pendingOf: (sku: string) => number): PickLine[] {
  return lines.map((line) => ({ ...line, picked: Math.min(line.quantity, line.picked + pendingOf(line.sku)) }));
}

/** Dòng cần lấy bây giờ: dòng người dùng chọn nếu còn thiếu, không thì dòng đầu tiên còn thiếu theo lộ trình. */
export function activeLine(lines: PickLine[], chosenSku: string | null): PickLine | null {
  const open = lines.filter((line) => remaining(line) > 0);
  return open.find((line) => line.sku === chosenSku) ?? open[0] ?? null;
}

/** Hạn đóng gói so với bây giờ: «Còn 25 phút», «Trễ 2 giờ». Không có hạn → null. */
export function deadlineLabel(deadline: string | null, now: number): { text: string; late: boolean } | null {
  const at = deadline ? Date.parse(deadline) : NaN;
  if (Number.isNaN(at)) return null;
  const late = at < now;
  const minutes = Math.floor(Math.abs(at - now) / 60_000);
  const span = minutes < 60 ? `${minutes} phút` : minutes < 48 * 60 ? `${Math.floor(minutes / 60)} giờ` : `${Math.floor(minutes / 1440)} ngày`;
  return { text: `${late ? 'Trễ' : 'Còn'} ${span}`, late };
}

/**
 * AOFP-548 — một ô «Quét mã kệ/SKU» như web (fe/src/utils/pick-scan.ts): khớp SKU / SKU nội bộ → ô chính;
 * khớp mã ô chính hoặc «<ô> <SKU>» → ô chính; khớp ô phụ → trừ tồn ở ô phụ đó.
 */
export type PickScanMatch = { kind: 'sku' | 'bin' | 'other_bin'; code: string; bin: PickBin | null };

export function matchPickScan(line: PickLine, scanned: string): PickScanMatch | null {
  const needle = norm(scanned);
  if (!needle) return null;
  const primary = line.bins.find((bin) => bin.primary) ?? null;
  if (norm(line.sku) === needle) return { kind: 'sku', code: line.sku, bin: primary };
  if (line.masterSku && norm(line.masterSku) === needle) return { kind: 'sku', code: line.masterSku, bin: primary };
  if (primary && norm(primary.code) === needle) return { kind: 'bin', code: primary.code, bin: primary };
  const other = line.bins.find((bin) => !bin.primary && norm(bin.code) === needle);
  if (other) return { kind: 'other_bin', code: other.code, bin: other };
  if (primary && `${norm(primary.code)} ${norm(line.sku)}` === needle) return { kind: 'bin', code: primary.code, bin: primary };
  return null;
}

/** Quét lại món đã đủ: nhắc nhẹ, không phải quét sai. */
export class AlreadyPickedError extends Error {}

/**
 * Mã quét thuộc dòng nào: ưu tiên dòng đang chọn (như web); không khớp thì tìm đúng một dòng còn cần lấy
 * khớp mã (mã ô dùng chung nhiều SKU → bắt chọn SKU trước).
 */
export function resolvePickScan(
  lines: PickLine[],
  scanned: string,
  selectedSku: string | null,
): { line: PickLine; match: PickScanMatch } {
  const selected = lines.find((line) => line.sku === selectedSku);
  const own = selected ? matchPickScan(selected, scanned) : null;
  if (selected && own && remaining(selected) > 0) return { line: selected, match: own };
  const known = lines.flatMap((line) => {
    const match = matchPickScan(line, scanned);
    return match ? [{ line, match }] : [];
  });
  const hits = known.filter(({ line }) => remaining(line) > 0);
  if (known.length > 0 && hits.length === 0) throw new AlreadyPickedError(`${known[0].line.sku} đã lấy đủ.`);
  if (hits.length > 1) throw new Error('Mã kệ này có nhiều SKU. Chọn dòng SKU cần lấy rồi quét lại.');
  if (hits.length === 0) throw new Error(`Sai mã ${scanned.trim().slice(0, 24)}: không khớp ô kệ hay SKU nào cần lấy.`);
  return hits[0];
}

export function makePickWrite(
  detail: PickDetail,
  { line, match }: { line: PickLine; match: PickScanMatch },
  quantity: number,
  method: ScanMethod,
  clientEventId: string,
): PickWrite {
  const { group, warehouseId } = detail;
  if (group.status !== 'picking' || !warehouseId || group.round === null) {
    throw new Error('Nhóm chưa ở lượt lấy hàng hợp lệ. Hãy tải lại.');
  }
  const bin = match.bin;
  if (!bin) throw new Error(`SKU ${line.sku} chưa được gán ô kệ — liên hệ Admin.`);
  const available = remaining(line);
  if (available === 0) throw new Error(`SKU ${line.sku} đã lấy đủ hoặc đang chờ gửi.`);
  if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > available) {
    throw new Error(`Nhập số nguyên từ 1 đến ${available} cho SKU ${line.sku}.`);
  }
  return {
    groupId: group.id,
    body: {
      sku: line.sku,
      warehouse_id: warehouseId,
      bin_location_id: bin.id,
      scanned_quantity: quantity,
      scan_method: method,
      expected_pick_round: group.round,
      client_event_id: clientEventId,
    },
  };
}
