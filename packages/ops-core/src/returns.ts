import { asRecord, pickNumber, pickString, toIso } from './parse'

/** Khớp response camelCase từ `returns.controller.ts` (G3). */

export const RETURN_STATUSES = [
  'requested',
  'rejected',
  'awaiting_receipt',
  'received',
  'closed',
] as const

export type ReturnStatus = (typeof RETURN_STATUSES)[number]

export const RETURN_TYPES = [
  'failed_delivery',
  'return_refund',
  'refund_only',
  'exchange',
] as const

export type ReturnType = (typeof RETURN_TYPES)[number]

export type ReturnItem = {
  sellerSku: string
  quantity: number
  reasonCode: string
  reasonLabel: string
  /** 23/12/2026 — theo đơn gốc của khách; BE cũ / không tra được thì null. */
  name?: string | null
  variation?: string | null
  unitPrice?: number | null
  refundAmount?: number | null
  /** Lỗi của shop: hoàn đủ tiền dù hàng về bị hỏng. */
  shopFault?: boolean
}

export type ExchangeItem = {
  sellerSku: string
  quantity: number
}

export type ReturnInspectionLine = {
  sellerSku: string
  quantity: number
  result: string
  disposition: string | null
  note: string | null
  /** Mã ô nhập lại, chỉ có khi mở 1 phiếu. */
  binCode?: string | null
}

/** Nhóm việc của phiếu (BE tính): cần xử lý, kho đang xử lý, đã xong. */
export type ReturnTab = 'need_action' | 'warehouse' | 'done'

export type ReturnStep = 'created' | 'approved' | 'rejected' | 'canceled' | 'received' | 'inspected' | 'replacement_shipped'

export type ReturnTimelineEntry = {
  step: ReturnStep
  /** null = phiếu cũ không ghi giờ. */
  at: string | null
  byName: string | null
}

export type ReturnBoxState = 'own_reusable' | 'own_damaged' | 'other_packaging'

/** Nguồn của phí ship: hãng tính, nhập tay, bằng phí chuyến đi, mức tạm tính. */
export type ReturnShippingLine = { amountVnd: number | null; source: string | null; estimated: boolean }

export type ReturnFeeEdit = {
  fromVnd: number | null
  toVnd: number | null
  source: string
  note: string | null
  byName: string | null
  at: string | null
}

/** Chi phí shop mất cho 1 phiếu. BE chỉ gửi cho Admin và Chủ cửa hàng. */
export type ReturnCost = {
  status: 'ready' | 'pending' | 'missing_fee' | 'not_applicable' | 'no_cost'
  outboundShipping: ReturnShippingLine
  returnShipping: ReturnShippingLine & { edits: ReturnFeeEdit[] }
  exchangeShipping: ReturnShippingLine
  box: { state: string; costVnd: number; recoveredVnd: number }
  materials: { costVnd: number; recoveredVnd: number }
  exchangePackagingVnd: number | null
  /** null = chưa tính được, không hiện 0 ₫. */
  totalVnd: number | null
  estimated: boolean
}

export type ReturnRequest = {
  id: string
  rmaCode: string
  orderGroupId: string
  orderGroupCode?: string | null
  shipmentId: string | null
  type: ReturnType | string
  source: string
  /** Mã sàn của đơn bị trả. */
  platform: string
  /** Mã yêu cầu bên website khi khách tự tạo phiếu (source = 'marketplace'). */
  externalRef: string | null
  sourceOrderId: string | null
  status: ReturnStatus | string
  items: ReturnItem[]
  exchangeItems: ExchangeItem[]
  inspection: ReturnInspectionLine[]
  replacementStatus: string | null
  replacementGroupId: string | null
  replacementGroupCode?: string | null
  replacementError: string | null
  customerNote: string | null
  decisionNote: string | null
  createdBy: string | null
  decidedBy: string | null
  version: number
  closedAt: string | null
  createdAt: string | null
  updatedAt: string | null
  /** 23/12/2026 — tiền hoàn cho khách, không gồm phí vận chuyển; null = không hoàn hoặc không tính được. */
  refundAmount?: number | null
  refundState?: ReturnRefundState
  /** 25/12/2026 — mã đơn khách trả; phiếu không gắn 1 đơn thì là mọi đơn của nhóm. */
  orderCodes?: string[]
  tab?: ReturnTab | null
  boxState?: ReturnBoxState | null
  cost?: ReturnCost | null
  /** Chỉ có khi mở 1 phiếu; trong danh sách là mảng rỗng. */
  timeline?: ReturnTimelineEntry[]
}

export type ReturnRefundState = 'expected' | 'refunded' | 'none'

export const RETURN_REFUND_LABELS: Record<ReturnRefundState, { vi: string; en: string }> = {
  expected: { vi: 'Dự kiến hoàn', en: 'Expected refund' },
  refunded: { vi: 'Đã hoàn', en: 'Refunded' },
  none: { vi: 'Không hoàn tiền', en: 'No refund' },
}

export type InspectReturnLineInput = {
  seller_sku: string
  quantity: number
  result: 'restock' | 'discard'
  warehouse_id?: string
  bin_location_id?: string
  note?: string
  /** Xác nhận nhập vào ô khi SKU đã nằm ở ô khác (WH_SKU_IN_OTHER_BIN). */
  confirm_other_bin?: boolean
}

export type ReturnListResult = {
  items: ReturnRequest[]
  total: number
  page: number
  limit: number
  /** Số phiếu từng tab theo bộ lọc và ô tìm, không đổi theo tab đang mở. */
  counts?: { all: number; byTab: Record<ReturnTab, number>; byStatus: Record<string, number> } | null
  /** Dòng tổng của mọi phiếu khớp bộ lọc; chỉ Admin và Chủ cửa hàng có. */
  totals?: { lossVnd: number; countedCount: number; notCountedCount: number; notApplicableCount: number; refundedVnd: number } | null
}

export type ReturnActionInput = {
  expected_version: number
  note?: string
}

export const RETURN_STATUS_LABELS: Record<string, { vi: string; en: string }> = {
  requested: { vi: 'Chờ duyệt', en: 'Pending approval' },
  rejected: { vi: 'Đã từ chối', en: 'Rejected' },
  awaiting_receipt: { vi: 'Chờ hàng về kho', en: 'Awaiting receipt' },
  received: { vi: 'Kho đã nhận', en: 'Received' },
  closed: { vi: 'Đã đóng', en: 'Closed' },
  canceled: { vi: 'Đã hủy phiếu', en: 'Canceled' },
}

export const RETURN_TYPE_LABELS: Record<string, { vi: string; en: string }> = {
  failed_delivery: { vi: 'Hoàn do giao thất bại', en: 'Failed delivery return' },
  return_refund: { vi: 'Trả hàng + hoàn tiền', en: 'Return & refund' },
  refund_only: { vi: 'Chỉ hoàn tiền', en: 'Refund only' },
  exchange: { vi: 'Đổi hàng', en: 'Exchange' },
}

export const RETURNS_ERROR_MESSAGES: Record<string, string> = {
  RMA_NOT_FOUND: 'Không tìm thấy phiếu trả hàng.',
  RMA_INVALID_ID: 'Mã phiếu trả không hợp lệ.',
  RMA_ORDER_NOT_DELIVERED: 'Chỉ tạo phiếu trả khi nhóm đơn đã giao thành công.',
  RMA_OPEN_EXISTS: 'Nhóm đơn đang có phiếu trả chưa đóng.',
  RMA_WINDOW_EXPIRED: 'Đã quá hạn trả hàng (15 ngày).',
  RMA_INVALID_ITEMS: 'SKU/số lượng trả không hợp lệ.',
  RMA_INVALID_STATUS: 'Không làm được bước này ở trạng thái hiện tại.',
  RMA_STATE_CONFLICT: 'Dữ liệu vừa đổi. Tải lại rồi thử lại.',
  RMA_SELF_APPROVAL: 'Người tạo phiếu không tự duyệt được, cần chủ shop khác duyệt.',
  RMA_NOTE_REQUIRED: 'Từ chối phải ghi lý do.',
  RMA_INSPECTION_MISMATCH: 'Số lượng kiểm không khớp số lượng trên phiếu.',
  RMA_BIN_REQUIRED: 'Nhập lại kho phải chọn kho và ô.',
  RMA_EXCHANGE_ITEMS_REQUIRED: 'Phiếu đổi hàng phải khai hàng muốn đổi sang.',
  RMA_INVALID_EXCHANGE_ITEMS: 'Hàng đổi sang không có trong danh mục sản phẩm của shop.',
  RMA_NOT_EXCHANGE: 'Chỉ tạo đơn thay thế cho phiếu đổi hàng đã kiểm xong.',
  RMA_REPLACEMENT_EXISTS: 'Phiếu này đã có đơn thay thế.',
}


function mapExchangeItem(raw: unknown): ExchangeItem | null {
  const row = asRecord(raw)
  if (!row) return null
  const sellerSku = pickString(row.sellerSku, row.seller_sku)
  if (!sellerSku) return null
  return { sellerSku, quantity: pickNumber(row.quantity) || 1 }
}

function mapInspection(raw: unknown): ReturnInspectionLine | null {
  const row = asRecord(raw)
  if (!row) return null
  const sellerSku = pickString(row.sellerSku, row.seller_sku)
  if (!sellerSku) return null
  return {
    sellerSku,
    quantity: pickNumber(row.quantity) || 1,
    result: pickString(row.result),
    disposition: pickString(row.disposition) || null,
    binCode: pickString(row.binCode) || null,
    note: pickString(row.note) || null,
  }
}

function amountOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function mapItem(raw: unknown): ReturnItem | null {
  const row = asRecord(raw)
  if (!row) return null
  const sellerSku = pickString(row.sellerSku, row.seller_sku)
  if (!sellerSku) return null
  return {
    sellerSku,
    quantity: pickNumber(row.quantity) || 1,
    reasonCode: pickString(row.reasonCode, row.reason_code),
    reasonLabel: pickString(row.reasonLabel, row.reason_label),
    shopFault: row.shopFault === true,
    name: pickString(row.name) || null,
    variation: pickString(row.variation) || null,
    unitPrice: amountOrNull(row.unitPrice),
    refundAmount: amountOrNull(row.refundAmount),
  }
}


const RETURN_TABS: readonly string[] = ['need_action', 'warehouse', 'done']
const BOX_STATES: readonly string[] = ['own_reusable', 'own_damaged', 'other_packaging']
const COST_STATUSES: readonly string[] = ['ready', 'pending', 'missing_fee', 'not_applicable', 'no_cost']

function mapShippingLine(raw: unknown): ReturnShippingLine {
  const row = asRecord(raw)
  return { amountVnd: amountOrNull(row?.amountVnd), source: pickString(row?.source) || null, estimated: row?.estimated === true }
}

function mapCost(raw: unknown): ReturnCost | null {
  const row = asRecord(raw)
  if (!row || !COST_STATUSES.includes(pickString(row.status))) return null
  const box = asRecord(row.box)
  const materials = asRecord(row.materials)
  const edits = asRecord(row.returnShipping)?.edits
  return {
    status: pickString(row.status) as ReturnCost['status'],
    outboundShipping: mapShippingLine(row.outboundShipping),
    returnShipping: {
      ...mapShippingLine(row.returnShipping),
      edits: (Array.isArray(edits) ? edits : []).flatMap((entry: unknown) => {
        const edit = asRecord(entry)
        if (!edit) return []
        return [{
          fromVnd: amountOrNull(edit.fromVnd),
          toVnd: amountOrNull(edit.toVnd),
          source: pickString(edit.source),
          note: pickString(edit.note) || null,
          byName: pickString(edit.byName) || null,
          at: toIso(edit.at),
        }]
      }),
    },
    exchangeShipping: mapShippingLine(row.exchangeShipping),
    box: { state: pickString(box?.state), costVnd: pickNumber(box?.costVnd), recoveredVnd: pickNumber(box?.recoveredVnd) },
    materials: { costVnd: pickNumber(materials?.costVnd), recoveredVnd: pickNumber(materials?.recoveredVnd) },
    exchangePackagingVnd: amountOrNull(row.exchangePackagingVnd),
    totalVnd: amountOrNull(row.totalVnd),
    estimated: row.estimated === true,
  }
}

function mapTimeline(raw: unknown): ReturnTimelineEntry[] {
  return (Array.isArray(raw) ? raw : []).flatMap((entry: unknown) => {
    const row = asRecord(entry)
    const step = pickString(row?.step)
    return row && step ? [{ step: step as ReturnStep, at: toIso(row.at), byName: pickString(row.byName) || null }] : []
  })
}

/** `counts` và `totals` của GET /returns. */
export function mapReturnListExtras(raw: unknown): Pick<ReturnListResult, 'counts' | 'totals'> {
  const row = asRecord(raw)
  const counts = asRecord(row?.counts)
  const byTab = asRecord(counts?.byTab)
  const byStatus = asRecord(counts?.byStatus)
  const totals = asRecord(row?.totals)
  return {
    counts: counts
      ? {
          all: pickNumber(counts.all),
          byTab: { need_action: pickNumber(byTab?.need_action), warehouse: pickNumber(byTab?.warehouse), done: pickNumber(byTab?.done) },
          byStatus: Object.fromEntries(Object.entries(byStatus ?? {}).map(([key, value]) => [key, pickNumber(value)])),
        }
      : null,
    totals: totals
      ? {
          lossVnd: pickNumber(totals.lossVnd),
          countedCount: pickNumber(totals.countedCount),
          notCountedCount: pickNumber(totals.notCountedCount),
          notApplicableCount: pickNumber(totals.notApplicableCount),
          refundedVnd: pickNumber(totals.refundedVnd),
        }
      : null,
  }
}

export function mapReturnRequest(raw: unknown): ReturnRequest | null {
  const row = asRecord(raw)
  if (!row) return null
  const id = pickString(row.id, row._id)
  if (!id) return null
  const rawItems = Array.isArray(row.items) ? row.items : []
  const rawExchange = Array.isArray(row.exchangeItems)
    ? row.exchangeItems
    : Array.isArray(row.exchange_items)
      ? row.exchange_items
      : []
  const rawInspection = Array.isArray(row.inspection) ? row.inspection : []
  return {
    id,
    rmaCode: pickString(row.rmaCode, row.rma_code),
    orderGroupId: pickString(row.orderGroupId, row.order_group_id),
    orderGroupCode: pickString(row.orderGroupCode, row.order_group_code) || null,
    shipmentId: pickString(row.shipmentId, row.shipment_id) || null,
    type: pickString(row.type) || 'return_refund',
    source: pickString(row.source),
    platform: pickString(row.platform),
    externalRef: pickString(row.externalRef, row.external_ref) || null,
    sourceOrderId: pickString(row.sourceOrderId, row.source_order_id) || null,
    status: pickString(row.status) || 'requested',
    items: rawItems
      .map(mapItem)
      .filter((item): item is ReturnItem => item !== null),
    exchangeItems: rawExchange
      .map(mapExchangeItem)
      .filter((item): item is ExchangeItem => item !== null),
    inspection: rawInspection
      .map(mapInspection)
      .filter((item): item is ReturnInspectionLine => item !== null),
    replacementStatus:
      pickString(row.replacementStatus, row.replacement_status) || null,
    replacementGroupId:
      pickString(row.replacementGroupId, row.replacement_group_id) || null,
    replacementGroupCode: pickString(row.replacementGroupCode, row.replacement_group_code) || null,
    replacementError:
      pickString(row.replacementError, row.replacement_error) || null,
    customerNote: pickString(row.customerNote, row.customer_note) || null,
    decisionNote: pickString(row.decisionNote, row.decision_note) || null,
    createdBy: pickString(row.createdBy, row.created_by) || null,
    decidedBy: pickString(row.decidedBy, row.decided_by) || null,
    version: pickNumber(row.version, row.__v),
    closedAt: toIso(row.closedAt) ?? toIso(row.closed_at),
    createdAt: toIso(row.createdAt) ?? toIso(row.created_at),
    updatedAt: toIso(row.updatedAt) ?? toIso(row.updated_at),
    refundAmount: amountOrNull(row.refundAmount),
    refundState: row.refundState === 'expected' || row.refundState === 'refunded' ? row.refundState : 'none',
    orderCodes: (Array.isArray(row.orderCodes) ? row.orderCodes : []).filter((code): code is string => typeof code === 'string'),
    tab: RETURN_TABS.includes(pickString(row.tab)) ? (pickString(row.tab) as ReturnTab) : null,
    boxState: BOX_STATES.includes(pickString(row.boxState)) ? (pickString(row.boxState) as ReturnBoxState) : null,
    cost: mapCost(row.cost),
    timeline: mapTimeline(row.timeline),
  }
}

/** Ô tìm của danh sách phiếu trả: khớp mã RMA, id, nhóm đơn, SKU, lý do. */
export function slipMatchesQuery(row: ReturnRequest, query: string): boolean {
  const q = query.trim().toLowerCase()
  if (!q) return true
  const parts = [
    row.rmaCode,
    row.id,
    row.orderGroupId,
    ...row.items.flatMap((item) => [item.sellerSku, item.reasonLabel]),
    ...row.exchangeItems.map((item) => item.sellerSku),
  ]
  return parts.some((part) => part.toLowerCase().includes(q))
}
