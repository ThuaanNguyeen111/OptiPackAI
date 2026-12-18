import { apiRequest } from '../lib/api'
import { listShipments } from './shipments.api'
import type {
  InspectReturnLineInput,
  QuarantineLine,
  ReturnActionInput,
  ReturnListResult,
  ReturnRequest,
} from '../types/returns'
import { mapQuarantineLine, mapReturnRequest } from '@optipack/ops-core/returns'
import { asRecord, pickNumber } from '@optipack/ops-core/parse'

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

export async function listReturns(params: {
  status?: string
  order_group_id?: string
  page?: number
  limit?: number
} = {}, opts: { signal?: AbortSignal } = {}): Promise<ReturnListResult> {
  const query = toQuery({
    status: params.status,
    order_group_id: params.order_group_id,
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
  }
}

/** Số phiếu trả đang chờ duyệt. */
export async function getPendingReturnCount(): Promise<number> {
  return (await listReturns({ status: 'requested', limit: 1 })).total
}

/**
 * Số việc hoàn hàng cần theo dõi (số đếm menu Trả hàng): phiếu khách xin trả đang chờ duyệt
 * cộng vận đơn hãng đang hoàn về kho.
 */
export async function getReturnWorkCount(): Promise<number> {
  const [pending, carrier] = await Promise.all([
    getPendingReturnCount(),
    listShipments({ status: 'returning_to_warehouse', limit: 1 }).then((res) => res.total),
  ])
  return pending + carrier
}

export async function getReturn(id: string): Promise<ReturnRequest> {
  return requireReturn(
    await apiRequest<unknown>(`/returns/${encodeURIComponent(id)}`, {
      auth: true,
    }),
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

export async function listQuarantine(): Promise<QuarantineLine[]> {
  const res = await apiRequest<unknown>('/returns/quarantine', { auth: true })
  if (!Array.isArray(res)) return []
  return res.map(mapQuarantineLine).filter((line): line is QuarantineLine => line !== null)
}

export async function resolveQuarantine(
  id: string,
  lineIndex: number,
  input: {
    action: 'restock' | 'discard'
    warehouse_id?: string
    bin_location_id?: string
    note?: string
    confirm_other_bin?: boolean
  },
): Promise<ReturnRequest> {
  return requireReturn(
    await apiRequest<unknown>(
      `/returns/${encodeURIComponent(id)}/quarantine/${String(lineIndex)}/resolve`,
      { method: 'POST', body: input, auth: true },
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
