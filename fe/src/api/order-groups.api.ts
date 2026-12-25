import { apiRequest } from '../lib/api'
import type {
  DecidePartialInput,
  ListOrderGroupsParams,
  OrderGroup,
  PackableItem,
  PickItemInput,
  PickItemResult,
  ReportDamagedInput,
  ReportMissingInput,
  StockAvailability,
  StockReservationLine,
  TransitionOrderGroupInput,
} from '../types/order-groups'
import { WAREHOUSE_STAFF_QUEUE_STATUSES } from '../types/order-groups'
import {
  asRecord,
  extractPackableItems,
  mapOrderGroup,
  mapStaffSearchItem,
  pickNumber,
  pickString,
  requireOrderGroup,
} from '@optipack/ops-core/order-groups'

export { mapOrderGroup }
import type { StaffSearchItem } from '@optipack/ops-core/order-groups'
export type { StaffSearchItem }

function toQuery(params: Record<string, string | undefined>): string {
  const qs = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === '') continue
    qs.set(key, value)
  }
  const encoded = qs.toString()
  return encoded ? `?${encoded}` : ''
}

/** Số nhóm thiếu hàng cần xử lý, cho số đếm trên menu. `null` khi BE trả dữ liệu lạ. */
export async function getShortageCount(): Promise<number | null> {
  const raw = await apiRequest<unknown>('/order-groups/shortage-count', { auth: true })
  const count = asRecord(raw)?.count
  return typeof count === 'number' && Number.isInteger(count) && count >= 0 ? count : null
}

export type IncidentSummary = {
  /** Sự cố CHƯA giải quyết: thiếu hàng chờ quyết định + hàng hỏng chưa lấy xong món thay. */
  count: number
  openMissing: number
  openDamaged: number
  /** Nhóm có báo hỏng mà món thay chưa lấy xong. */
  openDamagedGroupIds: string[]
}

export async function getIncidentSummary(): Promise<IncidentSummary | null> {
  const raw = asRecord(await apiRequest<unknown>('/order-groups/incident-count', { auth: true }))
  const int = (v: unknown): number | null => (typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : null)
  const count = int(raw?.count)
  if (count === null) return null
  return {
    count,
    openMissing: int(raw?.openMissing) ?? 0,
    openDamaged: int(raw?.openDamaged) ?? 0,
    openDamagedGroupIds: Array.isArray(raw?.openDamagedGroupIds)
      ? raw.openDamagedGroupIds.filter((id): id is string => typeof id === 'string')
      : [],
  }
}

/** Một sự cố lấy hàng chưa giải quyết: bước gặp phải, người đang thực hiện, người báo, ảnh bằng chứng. */
export type OpenIncident = {
  groupId: string
  groupCode: string | null
  kind: 'missing' | 'damaged'
  step: string
  stepLabel: string
  assigneeId: string | null
  assigneeName: string | null
  /** Ai cần hành động tiếp: nhân viên đóng gói / Admin quyết định, hay nhân viên lấy hàng lấy món thay. */
  waitingOn: 'packaging_or_admin' | 'picker'
  detail: string
  note: string | null
  reporterName: string | null
  reportedAt: string | null
  /** Ảnh của mọi lần báo (tối đa 9). */
  photoUrls: string[]
  /** Hàng hỏng: từng lần báo trong sự cố — báo thêm món vẫn nằm chung một sự cố. */
  reports: IncidentReportEntry[]
  /** Thời điểm lần báo đầu tiên (mốc bắt đầu lịch sử xử lý). */
  startedAt: string | null
}

export type IncidentReportEntry = {
  detail: string
  reporterName: string | null
  at: string
  photoUrls: string[]
}

/** GET /order-groups/incidents/open — chỉ Admin và Chủ cửa hàng (vai trò khác bị 403). */
export async function listOpenIncidents(): Promise<OpenIncident[]> {
  const raw = asRecord(await apiRequest<unknown>('/order-groups/incidents/open', { auth: true }))
  const rows = Array.isArray(raw?.items) ? raw.items : []
  const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null)
  return rows.flatMap((row): OpenIncident[] => {
    const r = asRecord(row)
    const groupId = str(r?.groupId)
    const kind = r?.kind === 'missing' || r?.kind === 'damaged' ? r.kind : null
    if (!r || !groupId || !kind) return []
    return [
      {
        groupId,
        groupCode: str(r.groupCode),
        kind,
        step: str(r.step) ?? '',
        stepLabel: str(r.stepLabel) ?? str(r.step) ?? '',
        assigneeId: str(r.assigneeId),
        assigneeName: str(r.assigneeName),
        waitingOn: r.waitingOn === 'picker' ? 'picker' : 'packaging_or_admin',
        detail: str(r.detail) ?? '',
        note: str(r.note),
        reporterName: str(r.reporterName),
        reportedAt: str(r.reportedAt),
        photoUrls: Array.isArray(r.photoUrls) ? r.photoUrls.filter((u): u is string => typeof u === 'string') : [],
        reports: Array.isArray(r.reports)
          ? r.reports.flatMap((entry): IncidentReportEntry[] => {
              const e = asRecord(entry)
              const at = str(e?.at)
              if (!e || !at) return []
              return [
                {
                  detail: str(e.detail) ?? '',
                  reporterName: str(e.reporterName),
                  at,
                  photoUrls: Array.isArray(e.photoUrls) ? e.photoUrls.filter((u): u is string => typeof u === 'string') : [],
                },
              ]
            })
          : [],
        startedAt: str(r.startedAt),
      },
    ]
  })
}

/** Số sự cố chưa giải quyết, cho số đếm trên menu Sự cố. */
export async function getIncidentCount(): Promise<number | null> {
  return (await getIncidentSummary())?.count ?? null
}

/** `is_due_soon`: nhóm hỏa tốc chưa đóng xong, còn tối đa 60 phút tới hạn đóng gói. */
export type GroupListParams = ListOrderGroupsParams & { is_due_soon?: boolean }

export async function listOrderGroups(
  params: GroupListParams = {},
  /** (13/11/2026) Huỷ khi đổi bộ lọc. */
  opts: { signal?: AbortSignal } = {},
): Promise<OrderGroup[]> {
  const query = toQuery({
    fulfillment_status: params.fulfillment_status,
    platform: params.platform,
    order_priority: params.order_priority,
    assigned_staff_id: params.assigned_staff_id,
    assigned_packer_id: params.assigned_packer_id,
    mine: params.mine ? 'true' : undefined,
    before: params.before,
    limit: params.limit === undefined ? undefined : String(params.limit),
    stock_shortage:
      params.stock_shortage === undefined
        ? undefined
        : String(params.stock_shortage),
    is_overdue:
      params.is_overdue === undefined ? undefined : String(params.is_overdue),
    is_due_soon: params.is_due_soon ? 'true' : undefined,
    packing_blocked:
      params.packing_blocked === undefined
        ? undefined
        : String(params.packing_blocked),
    hide_demo: params.hide_demo ? "true" : undefined,
    q: params.q?.trim() || undefined,
  })
  const res = await apiRequest<unknown>(`/order-groups${query}`, {
    auth: true,
    signal: opts.signal,
  })
  if (!Array.isArray(res)) return []
  return res
    .map(mapOrderGroup)
    .filter((row): row is OrderGroup => row !== null)
}

/**
 * Hàng đợi Warehouse Staff: **1 request** `GET /order-groups` rồi lọc
 * status phía FE (đơn mới awaiting_packaging cũng vào hàng lấy hàng —
 * không đợi duyệt kế hoạch thùng). Không gọi song song theo từng status.
 */
export async function listWarehouseStaffQueue(): Promise<OrderGroup[]> {
  const rows = await listOrderGroups()
  const allowed = new Set<string>(WAREHOUSE_STAFF_QUEUE_STATUSES)
  return rows.filter((row) => allowed.has(row.fulfillmentStatus))
}

/** `mine`: nhân viên kho / đóng gói chỉ mở được nhóm giao cho mình (BE trả 403 nếu không phải). */
export async function getOrderGroupById(id: string, opts: { mine?: boolean } = {}): Promise<OrderGroup> {
  return requireOrderGroup(
    await apiRequest<unknown>(`/order-groups/${encodeURIComponent(id)}${opts.mine ? '?mine=true' : ''}`, {
      auth: true,
    }),
  )
}

export async function getOrderGroupPickingList(
  id: string,
): Promise<PackableItem[]> {
  const res = await apiRequest<unknown>(
    `/order-groups/${encodeURIComponent(id)}/picking-list`,
    { auth: true },
  )
  return extractPackableItems(res)
}

export async function getOrderGroupPickingItem(
  id: string,
  sku: string,
): Promise<PackableItem> {
  const res = await apiRequest<unknown>(
    `/order-groups/${encodeURIComponent(id)}/picking-list/${encodeURIComponent(sku)}`,
    { auth: true },
  )
  const [item] = extractPackableItems(
    Array.isArray(res) || (asRecord(res) && Array.isArray(asRecord(res)?.items))
      ? res
      : [res],
  )
  if (!item) {
    throw new Error('Server không trả chi tiết SKU.')
  }
  return item
}

export async function pickOrderGroupItem(
  id: string,
  input: PickItemInput,
): Promise<PickItemResult> {
  const res = await apiRequest<unknown>(
    `/order-groups/${encodeURIComponent(id)}/fulfillment/pick-item`,
    {
      method: 'POST',
      body: {
        sku: input.sku,
        scanned_quantity: input.scanned_quantity,
        scan_method: input.scan_method,
        warehouse_id: input.warehouse_id,
        ...(input.bin_location_id
          ? { bin_location_id: input.bin_location_id }
          : {}),
        ...(input.client_event_id
          ? { client_event_id: input.client_event_id }
          : {}),
      },
      auth: true,
    },
  )
  const row = asRecord(res)
  const sku = pickString(row?.sku, input.sku)
  return {
    sku,
    decrementedBy: pickNumber(row?.decrementedBy, row?.decremented_by),
    remainingStock: pickNumber(row?.remainingStock, row?.remaining_stock),
    // 21/12/2026 — BE cũ / lần gửi lại không có 2 field này: coi như trừ đủ.
    requestedQuantity: pickNumber(row?.requestedQuantity, input.scanned_quantity),
    shortBy: pickNumber(row?.shortBy, 0),
  }
}

export async function reportMissingOrderGroupItem(
  id: string,
  input: ReportMissingInput,
): Promise<OrderGroup> {
  return requireOrderGroup(
    await apiRequest<unknown>(
      `/order-groups/${encodeURIComponent(id)}/fulfillment/report-missing`,
      {
        method: 'POST',
        body: {
          sku: input.sku,
          missing_quantity: input.missing_quantity,
          warehouse_id: input.warehouse_id,
          expected_version: input.expected_version,
          ...(input.note ? { note: input.note } : {}),
        },
        auth: true,
      },
    ),
  )
}

export async function reportDamagedOrderGroupItem(
  id: string,
  input: ReportDamagedInput,
): Promise<OrderGroup> {
  return requireOrderGroup(
    await apiRequest<unknown>(
      `/order-groups/${encodeURIComponent(id)}/fulfillment/report-damaged`,
      {
        method: 'POST',
        body: {
          items: input.items.map((item) => ({
            sku: item.sku,
            quantity: item.quantity,
            already_scanned: item.already_scanned,
            photo_urls: item.photo_urls,
            ...(item.bin_location_id ? { bin_location_id: item.bin_location_id } : {}),
          })),
          warehouse_id: input.warehouse_id,
          expected_version: input.expected_version,
          ...(input.note ? { note: input.note } : {}),
        },
        auth: true,
      },
    ),
  )
}

async function postFulfillmentTransition(
  id: string,
  action: 'pick' | 'return',
  input: TransitionOrderGroupInput,
): Promise<OrderGroup> {
  return requireOrderGroup(
    await apiRequest<unknown>(
      `/order-groups/${encodeURIComponent(id)}/fulfillment/${action}`,
      {
        method: 'POST',
        body: { expected_version: input.expected_version },
        auth: true,
      },
    ),
  )
}

export async function completeOrderGroupPick(
  id: string,
  input: TransitionOrderGroupInput,
): Promise<OrderGroup> {
  return postFulfillmentTransition(id, 'pick', input)
}

export async function returnOrderGroup(
  id: string,
  input: TransitionOrderGroupInput,
): Promise<OrderGroup> {
  return postFulfillmentTransition(id, 'return', input)
}

export async function decidePartialOrderGroup(
  id: string,
  input: DecidePartialInput,
): Promise<OrderGroup> {
  return requireOrderGroup(
    await apiRequest<unknown>(
      `/order-groups/${encodeURIComponent(id)}/fulfillment/decide-partial`,
      {
        method: 'POST',
        body: {
          approve: input.approve,
          expected_version: input.expected_version,
        },
        auth: true,
      },
    ),
  )
}

/** AOFP-520 — nhân viên xác nhận «Bắt đầu lấy hàng»: chờ xử lý → đang lấy hàng (từ đó mới quét được). */
export async function startPickingOrderGroup(id: string, expectedVersion: number): Promise<OrderGroup> {
  return requireOrderGroup(
    await apiRequest<unknown>(`/order-groups/${encodeURIComponent(id)}/fulfillment/start-pick`, {
      method: 'POST',
      body: { expected_version: expectedVersion },
      auth: true,
    }),
  )
}

/** Nhân viên lấy hàng xử lý sự cố thiếu hàng: nhóm về lại "đang lấy hàng" để lấy bổ sung (mỗi lần quét bổ sung trừ thêm tồn kho). */
export async function resumeMissingOrderGroup(id: string, expectedVersion: number): Promise<OrderGroup> {
  return requireOrderGroup(
    await apiRequest<unknown>(`/order-groups/${encodeURIComponent(id)}/fulfillment/resume-missing`, {
      method: 'POST',
      body: { expected_version: expectedVersion },
      auth: true,
    }),
  )
}

export async function assignOrderGroup(
  id: string,
  staffId?: string,
): Promise<OrderGroup> {
  return requireOrderGroup(
    await apiRequest<unknown>(
      `/order-groups/${encodeURIComponent(id)}/assign`,
      {
        method: 'POST',
        body: staffId ? { staff_id: staffId } : {},
        auth: true,
      },
    ),
  )
}

export async function searchOrderGroupStaff(
  q: string,
): Promise<StaffSearchItem[]> {
  const query = toQuery({ q: q.trim() || undefined })
  const res = await apiRequest<unknown>(
    `/order-groups/staff/search${query}`,
    { auth: true },
  )
  if (!Array.isArray(res)) return []
  return res
    .map(mapStaffSearchItem)
    .filter((row): row is StaffSearchItem => row !== null)
}

export async function splitOrderFromGroup(
  groupId: string,
  orderId: string,
  input: { expected_version: number; note: string },
): Promise<{ sourceGroup: OrderGroup; newGroup: OrderGroup }> {
  const res = await apiRequest<unknown>(
    `/order-groups/${encodeURIComponent(groupId)}/orders/${encodeURIComponent(orderId)}/split`,
    { method: 'POST', auth: true, body: { expected_version: input.expected_version, note: input.note.trim() } },
  )
  const row = asRecord(res)
  return {
    sourceGroup: requireOrderGroup(row?.sourceGroup ?? row?.source_group),
    newGroup: requireOrderGroup(row?.newGroup ?? row?.new_group),
  }
}

export async function sellerCancelOrder(orderId: string, reason: string): Promise<void> {
  await apiRequest(`/order-groups/orders/${encodeURIComponent(orderId)}/seller-cancel`, {
    method: 'POST',
    auth: true,
    body: { reason: reason.trim() },
  })
}

/** Hủy mọi đơn còn xử lý của nhóm. `orderIds` = các đơn đang hiện trên màn hình; nhóm đã đổi thì BE trả 409. */
export async function sellerCancelGroup(groupId: string, orderIds: string[], reason: string): Promise<void> {
  await apiRequest(`/order-groups/${encodeURIComponent(groupId)}/seller-cancel`, {
    method: 'POST',
    auth: true,
    body: { reason: reason.trim(), order_ids: orderIds },
  })
}

export async function listStockReservation(
  id: string,
): Promise<StockReservationLine[]> {
  const res = await apiRequest<unknown>(
    `/order-groups/${encodeURIComponent(id)}/stock-reservation`,
    { auth: true },
  )
  if (!Array.isArray(res)) return []
  return res.flatMap((item) => {
    const row = asRecord(item)
    if (!row) return []
    const sellerSku = pickString(row.sellerSku, row.seller_sku)
    if (!sellerSku) return []
    return [
      {
        sellerSku,
        masterSku: pickString(row.masterSku, row.master_sku) || null,
        stockKey: pickString(row.stockKey, row.stock_key),
        status: pickString(row.status),
        quantityNeeded: pickNumber(row.quantityNeeded, row.quantity_needed),
        quantityPicked: pickNumber(row.quantityPicked, row.quantity_picked),
        quantityReserved: pickNumber(
          row.quantityReserved,
          row.quantity_reserved,
        ),
        shortage: pickNumber(row.shortage),
      },
    ]
  })
}

export async function recheckStockReservation(id: string): Promise<{
  stockShortage: boolean
}> {
  const res = await apiRequest<unknown>(
    `/order-groups/${encodeURIComponent(id)}/stock-reservation/recheck`,
    { method: 'POST', auth: true },
  )
  const row = asRecord(res)
  return {
    stockShortage:
      row?.stockShortage === true || row?.stock_shortage === true,
  }
}

export async function getStockAvailability(params: {
  platform: string
  shop_id: string
  seller_sku: string
}): Promise<StockAvailability> {
  const query = toQuery(params)
  const res = await apiRequest<unknown>(`/stock-availability${query}`, {
    auth: true,
  })
  const row = asRecord(res)
  return {
    stockKey: pickString(row?.stockKey, row?.stock_key),
    masterSku: pickString(row?.masterSku, row?.master_sku) || null,
    onHand: pickNumber(row?.onHand, row?.on_hand),
    reserved: pickNumber(row?.reserved),
    available: pickNumber(row?.available),
  }
}
