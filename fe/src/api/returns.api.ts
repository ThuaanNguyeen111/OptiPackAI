import { apiRequest, CARRIER_REQUEST_TIMEOUT_MS } from '../lib/api'
import { listShipments } from './shipments.api'
import type {
  InspectReturnLineInput,
  RedeliverInput,
  ReturnActionInput,
  ReturnBoxState,
  ReturnListResult,
  ReturnRequest,
  ReturnTab,
} from '../types/returns'
import { mapReturnListExtras, mapReturnRequest } from '@optipack/ops-core/returns'
import { asRecord, pickNumber, pickString } from '@optipack/ops-core/parse'

function toQuery(params: Record<string, string | undefined>): string {
  const qs = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === '') continue
    qs.set(key, value)
  }
  const encoded = qs.toString()
  return encoded ? `?${encoded}` : ''
}

function requireReturn(raw: unknown): ReturnRequest {
  const mapped = mapReturnRequest(raw)
  if (!mapped) throw new Error('Server không trả phiếu trả hàng hợp lệ.')
  return mapped
}

export type ReturnSort = 'newest' | 'work_first' | 'loss_desc' | 'loss_asc'

export type ListReturnsParams = {
  status?: string
  order_group_id?: string
  tab?: ReturnTab
  /** Mã phiếu, mã đơn, mã nhóm, SKU, tên hàng; không cần gõ dấu. */
  q?: string
  reason_code?: string
  /** Ngày tạo phiếu: từ `from`, tới trước `to` (ISO). */
  from?: string
  to?: string
  /** `loss_*` chỉ Admin và Chủ cửa hàng dùng được. */
  sort?: ReturnSort
  page?: number
  limit?: number
}

export async function listReturns(params: ListReturnsParams = {}, opts: { signal?: AbortSignal } = {}): Promise<ReturnListResult> {
  const query = toQuery({
    status: params.status,
    order_group_id: params.order_group_id,
    tab: params.tab,
    q: params.q,
    reason_code: params.reason_code,
    from: params.from,
    to: params.to,
    sort: params.sort,
    page: params.page != null ? String(params.page) : undefined,
    limit: params.limit != null ? String(params.limit) : undefined,
  })
  const res = await apiRequest<unknown>(`/returns${query}`, { auth: true, signal: opts.signal })
  const row = asRecord(res)
  const rawItems = Array.isArray(res)
    ? res
    : Array.isArray(row?.items)
      ? row.items
      : []
  const items = rawItems
    .map(mapReturnRequest)
    .filter((item): item is ReturnRequest => item !== null)
  return {
    items,
    total: pickNumber(row?.total) || items.length,
    page: pickNumber(row?.page) || 1,
    limit: pickNumber(row?.limit) || items.length,
    ...mapReturnListExtras(res),
  }
}

/** Số phiếu trả đang chờ duyệt. */
export async function getPendingReturnCount(): Promise<number> {
  return (await listReturns({ status: 'requested', limit: 1 })).total
}

/**
 * Số việc hoàn hàng cần theo dõi (số đếm menu Trả hàng): phiếu khách xin trả đang chờ duyệt, kiện giao thất bại
 * chờ quyết định, cộng vận đơn hãng đang hoàn về kho.
 */
export async function getReturnWorkCount(): Promise<number> {
  const [pending, waiting, carrier] = await Promise.all([
    getPendingReturnCount(),
    listReturns({ status: 'waiting_decision', limit: 1 }).then((res) => res.total),
    listShipments({ status: 'returning_to_warehouse', limit: 1 }).then((res) => res.total),
  ])
  return pending + waiting + carrier
}

export type ReturnReasonOption = { code: string; label: string }

export async function listReturnReasons(): Promise<ReturnReasonOption[]> {
  const res = await apiRequest<unknown>('/returns/reason-codes', { auth: true })
  return (Array.isArray(res) ? res : []).flatMap((entry: unknown) => {
    const row = asRecord(entry)
    const code = pickString(row?.code)
    return code ? [{ code, label: pickString(row?.label) || code }] : []
  })
}

/** `amount_vnd` null = bỏ số đã nhập, quay về số ước tính. */
export async function setReturnShippingFee(
  id: string,
  input: { amount_vnd: number | null; note?: string },
): Promise<ReturnRequest> {
  return requireReturn(
    await apiRequest<unknown>(`/returns/${encodeURIComponent(id)}/return-shipping-fee`, {
      method: 'PUT',
      body: { amount_vnd: input.amount_vnd, ...(input.note ? { note: input.note } : {}) },
      auth: true,
    }),
  )
}

export async function getReturn(id: string): Promise<ReturnRequest> {
  return requireReturn(
    await apiRequest<unknown>(`/returns/${encodeURIComponent(id)}`, {
      auth: true,
    }),
  )
}

/** Giao lại nguyên kiện. `bookingError` có chữ = đã lưu nhưng hãng chưa nhận vận đơn, Điều phối tạo lại ở Giao hàng. */
export async function redeliverReturn(id: string, input: RedeliverInput): Promise<{ slip: ReturnRequest; bookingError: string | null }> {
  // Máy chủ gọi hãng trong lúc lưu nên có thể lâu.
  const res = await apiRequest<unknown>(`/returns/${encodeURIComponent(id)}/redeliver`, { method: 'POST', body: input, auth: true, timeoutMs: CARRIER_REQUEST_TIMEOUT_MS })
  return { slip: requireReturn(res), bookingError: pickString(asRecord(res)?.bookingError) || null }
}

/** Nhập lại kho: phiếu sang Kho đã nhận, kho mở kiện kiểm hàng. */
export async function restockReturn(id: string, expectedVersion: number): Promise<ReturnRequest> {
  return requireReturn(
    await apiRequest<unknown>(`/returns/${encodeURIComponent(id)}/restock`, { method: 'POST', body: { expected_version: expectedVersion }, auth: true }),
  )
}

/** Khách đổi ý sau khi đã nhập kho: tạo đơn mới đúng các món của kiện. */
export async function renewReturnOrder(id: string, input: { expected_version: number; customer_agreed: boolean; expected_total: number }): Promise<ReturnRequest> {
  return requireReturn(await apiRequest<unknown>(`/returns/${encodeURIComponent(id)}/new-order`, { method: 'POST', body: input, auth: true }))
}

export async function declineReturnOrder(id: string, expectedVersion: number): Promise<ReturnRequest> {
  return requireReturn(
    await apiRequest<unknown>(`/returns/${encodeURIComponent(id)}/new-order/decline`, { method: 'POST', body: { expected_version: expectedVersion }, auth: true }),
  )
}

export async function approveReturn(
  id: string,
  input: ReturnActionInput,
): Promise<ReturnRequest> {
  return requireReturn(
    await apiRequest<unknown>(
      `/returns/${encodeURIComponent(id)}/approve`,
      {
        method: 'POST',
        body: {
          expected_version: input.expected_version,
          ...(input.note ? { note: input.note } : {}),
        },
        auth: true,
      },
    ),
  )
}

export async function receiveReturn(
  id: string,
  input: ReturnActionInput,
): Promise<ReturnRequest> {
  return requireReturn(
    await apiRequest<unknown>(`/returns/${encodeURIComponent(id)}/receive`, {
      method: 'POST',
      body: { expected_version: input.expected_version },
      auth: true,
    }),
  )
}

export type PackagingInspectInput = {
  material_code: string
  quantity: number
  grade: 'A' | 'B' | 'C'
  reuse_cycle_seen?: number
  old_label_removed?: boolean
  /** AOFP-373 — kho nhận hàng hoàn (vật tư thu hồi vào kho này). */
  warehouse_id?: string
}

export async function inspectReturn(
  id: string,
  input: {
    expected_version: number
    lines: InspectReturnLineInput[]
    packaging?: PackagingInspectInput[]
    /** Khách gửi về bằng gì; phải khớp dòng `packaging`. */
    box_state?: ReturnBoxState
    /** (13/11/2026) Ảnh tình trạng hàng từ POST /proof-photos, không bắt buộc. */
    photo_urls?: string[]
  },
): Promise<ReturnRequest> {
  return requireReturn(
    await apiRequest<unknown>(`/returns/${encodeURIComponent(id)}/inspect`, {
      method: 'POST',
      body: {
        expected_version: input.expected_version,
        lines: input.lines,
        ...(input.packaging && input.packaging.length > 0
          ? { packaging: input.packaging }
          : {}),
        ...(input.box_state ? { box_state: input.box_state } : {}),
        ...(input.photo_urls && input.photo_urls.length > 0 ? { photo_urls: input.photo_urls } : {}),
      },
      auth: true,
    }),
  )
}

export async function cancelReturn(
  id: string,
  input: ReturnActionInput,
): Promise<ReturnRequest> {
  return requireReturn(
    await apiRequest<unknown>(`/returns/${encodeURIComponent(id)}/cancel`, {
      method: 'POST',
      body: input,
      auth: true,
    }),
  )
}

export async function createReplacementReturn(
  id: string,
): Promise<ReturnRequest> {
  return requireReturn(
    await apiRequest<unknown>(
      `/returns/${encodeURIComponent(id)}/create-replacement`,
      { method: 'POST', auth: true },
    ),
  )
}

export async function rejectReturn(
  id: string,
  input: ReturnActionInput,
): Promise<ReturnRequest> {
  return requireReturn(
    await apiRequest<unknown>(`/returns/${encodeURIComponent(id)}/reject`, {
      method: 'POST',
      body: {
        expected_version: input.expected_version,
        note: input.note ?? '',
      },
      auth: true,
    }),
  )
}
