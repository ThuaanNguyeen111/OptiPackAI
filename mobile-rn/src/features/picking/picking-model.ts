import { ApiError } from '@/lib/api/api-error';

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

export type PickBin = { id: string; code: string };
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

export const isId = (id: unknown): id is string => typeof id === 'string' && /^[a-f0-9]{24}$/i.test(id);
const str = (value: unknown) => typeof value === 'string' ? value.trim() : '';
const int = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;
const norm = (code: string) => code.trim().toUpperCase();

export function readRecord(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new ApiError('Máy chủ trả dữ liệu lấy hàng không hợp lệ.', { status: 422 });
  }
  return value as Record<string, unknown>;
}

export function readList(value: unknown): unknown[] {
  if (!Array.isArray(value)) throw new ApiError('Máy chủ trả danh sách lấy hàng không hợp lệ.', { status: 422 });
  return value;
}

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
      ? [{ id: bin.bin_location_id, code: str(bin.bin_code) }]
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

export function findPick(lines: PickLine[], binCode: string, skuCode: string): { line: PickLine; bin: PickBin } {
  const exact = lines.filter((line) => line.sku === skuCode.trim());
  const candidates = exact.length ? exact : lines.filter((line) =>
    norm(line.sku) === norm(skuCode) || (line.masterSku && norm(line.masterSku) === norm(skuCode)),
  );
  const matches = candidates.flatMap((line) => line.bins
    .filter((bin) => norm(bin.code) === norm(binCode))
    .map((bin) => ({ line, bin })),
  );
  if (matches.length > 1) throw new Error('Mã này khớp nhiều SKU ở ô đã chọn. Hãy nhập đúng mã SKU sàn.');
  if (matches.length === 0) throw new Error('SKU không thuộc ô đã nhập trong nhóm này.');
  return matches[0];
}

export function makePickWrite(
  detail: PickDetail,
  binCode: string,
  skuCode: string,
  quantity: number,
  method: ScanMethod,
  clientEventId: string,
  pending: number,
): PickWrite {
  const { group, warehouseId } = detail;
  if (group.status !== 'picking' || !warehouseId || group.round === null) {
    throw new Error('Nhóm chưa ở lượt lấy hàng hợp lệ. Hãy tải lại.');
  }
  const { line, bin } = findPick(detail.lines, binCode, skuCode);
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
