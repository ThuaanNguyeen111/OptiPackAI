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

export const groupStatusLabels: Record<string, string> = {
  awaiting_packaging: 'Chờ mở lượt lấy',
  picking: 'Đang lấy',
  partial_needs_review: 'Chờ xử lý thiếu hàng',
  picked: 'Đã lấy',
  pending_approval: 'Chờ duyệt đóng gói',
  approved_for_packing: 'Đang đóng gói',
  packed: 'Đã đóng gói',
  shipped: 'Đã giao vận',
  delivered: 'Đã giao',
  canceled: 'Đã hủy',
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

export function remaining(line: PickLine, pending: number = 0): number {
  return Math.max(0, line.quantity - line.picked - pending);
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

export function pickScanLabel(match: PickScanMatch): string {
  if (match.kind === 'sku') return `Khớp SKU ${match.code}`;
  return match.kind === 'bin' ? `Khớp ô ${match.code}` : `Khớp ô phụ ${match.code}`;
}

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
  if (selected && own) return { line: selected, match: own };
  const hits = lines.flatMap((line) => {
    const match = remaining(line) > 0 ? matchPickScan(line, scanned) : null;
    return match ? [{ line, match }] : [];
  });
  if (hits.length > 1) throw new Error('Mã kệ này có nhiều SKU. Chọn dòng SKU cần lấy rồi quét lại.');
  if (hits.length === 0) throw new Error('Mã không khớp mã kệ hay SKU nào còn cần lấy trong nhóm.');
  return hits[0];
}

export function makePickWrite(
  detail: PickDetail,
  { line, match }: { line: PickLine; match: PickScanMatch },
  quantity: number,
  method: ScanMethod,
  clientEventId: string,
  pending: number,
): PickWrite {
  const { group, warehouseId } = detail;
  if (group.status !== 'picking' || !warehouseId || group.round === null) {
    throw new Error('Nhóm chưa ở lượt lấy hàng hợp lệ. Hãy tải lại.');
  }
  const bin = match.bin;
  if (!bin) throw new Error(`SKU ${line.sku} chưa được gán ô kệ — liên hệ Admin.`);
  const available = remaining(line, pending);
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
