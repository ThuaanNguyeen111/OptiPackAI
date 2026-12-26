import { apiRequest } from '../lib/api'

/** AOFP-763 — ước tính tiền bao bì bằng chạy thử bộ giải (BE: packing-estimate.service.ts). */
export type EstimateLineKind = 'box' | 'mailer' | 'material' | 'zip_bag'
export type EstimateReason = 'fragile' | 'box_required' | 'mailer' | 'zip_bag' | 'brand_box' | 'compressed' | 'sharp_edge'

export type EstimateLine = { kind: EstimateLineKind; code: string; name: string; quantity: number; costVnd: number }

export type EstimateParcel = {
  boxCode: string
  boxName: string
  boxKind: 'box' | 'mailer'
  items: { sku: string; quantity: number }[]
  lines: EstimateLine[]
  costVnd: number
  reasons: EstimateReason[]
}

export type PackingEstimate = {
  parcelCount: number
  totalVnd: number
  parcels: EstimateParcel[]
  /** SKU chưa có hồ sơ đóng gói được kho xác nhận: chưa ước tính được. */
  notReady: string[]
  /** Món không thùng / túi nào chứa vừa. */
  unplaced: { sku: string; reason: string }[]
}

export type SkuCostRow = {
  productId: string
  sku: string
  name: string | null
  category: string | null
  isFragile: boolean
  /** BE trước lát 4–5 không trả ba trường này. */
  hasBrandBox?: boolean
  compressiblePct?: number | null
  hasSharpEdges?: boolean
  outerRequirement: 'mailer_ok' | 'box_required' | null
  estimate: PackingEstimate | null
}

export type SkuCostPage = { items: SkuCostRow[]; total: number; page: number; limit: number }

export type SkuCostQuery = { page: number; limit: number; category: string; search: string }

/** Bảng "gửi lẻ 1 cái thì tốn bao nhiêu bao bì" cho các SKU đã đo. */
export async function listSkuCosts(query: SkuCostQuery): Promise<SkuCostPage> {
  const qs = new URLSearchParams({ page: String(query.page), limit: String(query.limit) })
  if (query.category) qs.set('category', query.category)
  if (query.search.trim()) qs.set('search', query.search.trim())
  return apiRequest<SkuCostPage>(`/packing/sku-costs?${qs.toString()}`, { auth: true })
}

/** Quy cách đang gõ dở trong hộp quy cách SKU (chưa lưu). */
export type EstimateDraftProfile = {
  length_cm: number
  width_cm: number
  height_cm: number
  weight_kg: number
  is_fragile: boolean
  product_category?: string
  outer_requirement?: 'mailer_ok' | 'box_required' | null
  orientation_rule?: 'any' | 'upright_only'
  max_stack_load_kg?: number | null
  zip_bag_code?: string | null
  zip_bag_folded?: boolean
  can_fold_in_half?: boolean
  has_brand_box?: boolean
  compressible_pct?: number | null
  has_sharp_edges?: boolean
}

/** Chạy thử bộ giải cho một đơn giả định; `profile` thay cho hồ sơ đã lưu của dòng đó. Không ghi gì. */
export async function estimatePacking(items: { product_id: string; quantity: number; profile?: EstimateDraftProfile }[]): Promise<PackingEstimate> {
  const res = await apiRequest<{ estimate: PackingEstimate }>('/packing/estimate', { method: 'POST', auth: true, body: { items } })
  return res.estimate
}

/** Nhóm đơn chưa có kế hoạch: ước theo số đặt. */
export async function getGroupPackingEstimate(groupId: string): Promise<PackingEstimate> {
  const res = await apiRequest<{ estimate: PackingEstimate }>(`/order-groups/${encodeURIComponent(groupId)}/packing-plan/estimate`, { auth: true })
  return res.estimate
}
