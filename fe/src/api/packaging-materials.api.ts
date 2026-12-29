import { apiRequest } from '../lib/api'
import { mapIntakeEvidence, type IntakeEvidence, type ReceiptEvidencePayload } from './receipt-evidence.api'
import type { StockStatus } from './packaging-catalog.api'
import type { PackingItemModel } from '../types/packing-plan'

export type PackagingMaterialsSavings = {
  totalSavingVnd: number
  unitsConsumedNew: number
  unitsConsumedReused: number
  unitsRecovered: number
  reuseRate: number
  unitsRecoveredInternal: number
  unitsInternalUsed: number
  unitsDiscarded: number
  groupsPacked: number
  groupsFollowedRecommendation: number
  recommendationFollowRate: number
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null
  }
  return value as Record<string, unknown>
}

function pickNumber(...values: unknown[]): number {
  for (const value of values) {
    if (typeof value === 'number' && Number.isFinite(value)) return value
  }
  return 0
}

export type PackagingMaterialKind = 'box' | 'cushioning' | 'mailer'

export type PackagingMaterialStock = {
  code: string
  name: string
  kind: string
  lengthCm: number | null
  widthCm: number | null
  heightCm: number | null
  matchMaterialType: string | null
  unitCostVnd: number
  reusable: boolean
  maxReuseCycles: number
  qtyNew: number
  qtyReused: number
  qtyInternal: number
  /** Ngưỡng cảnh báo; null nếu BE bản cũ chưa trả. */
  reorderLevel: number | null
  /** BE tính trên tồn dùng được (mới + tái sử dụng); null nếu BE bản cũ chưa trả. */
  stockStatus: StockStatus | null
  isActive: boolean
}

export type PackagingMaterialMovement = {
  materialCode: string
  condition: string
  type: string
  delta: number
  savingVnd: number
  followedRecommendation: boolean | null
  refType: string | null
  refId: string | null
  note: string | null
  createdAt: string | null
} & IntakeEvidence

export type CreatePackagingMaterialInput = {
  code: string
  name: string
  kind: PackagingMaterialKind
  lengthCm?: number
  widthCm?: number
  heightCm?: number
  matchMaterialType?: string
  /** Túi niêm phong: khối lượng túi (g), bắt buộc. */
  tareG?: number
  /** Túi niêm phong: tải hàng tối đa (g). Trống = mặc định của BE. */
  maxLoadG?: number
  unitCostVnd: number
  reusable?: boolean
  maxReuseCycles?: number
}

export type UpdatePackagingMaterialInput = {
  name?: string
  unitCostVnd?: number
  reusable?: boolean
  maxReuseCycles?: number
  /** AOFP-881 — kích thước một đơn vị vật liệu đệm (cm); `heightCm` là độ dày một lớp. Chỉ vật liệu đệm sửa được. */
  lengthCm?: number
  widthCm?: number
  heightCm?: number
}

function pickNullableNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function pickStockStatus(value: unknown): StockStatus | null {
  return value === 'in_stock' || value === 'low_stock' || value === 'out_of_stock' ? value : null
}

function pickString(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null
}

function mapMaterial(raw: unknown): PackagingMaterialStock | null {
  const row = asRecord(raw)
  if (!row) return null
  const code = typeof row.code === 'string' ? row.code : ''
  if (!code) return null
  return {
    code,
    name: typeof row.name === 'string' ? row.name : code,
    kind: typeof row.kind === 'string' ? row.kind : '',
    lengthCm: pickNullableNumber(row.lengthCm ?? row.length_cm),
    widthCm: pickNullableNumber(row.widthCm ?? row.width_cm),
    heightCm: pickNullableNumber(row.heightCm ?? row.height_cm),
    matchMaterialType: pickString(row.matchMaterialType ?? row.match_material_type),
    unitCostVnd: pickNumber(row.unitCostVnd, row.unit_cost_vnd),
    reusable: row.reusable !== false,
    maxReuseCycles: pickNumber(row.maxReuseCycles, row.max_reuse_cycles) || 3,
    qtyNew: pickNumber(row.qtyNew, row.qty_new),
    qtyReused: pickNumber(row.qtyReused, row.qty_reused),
    qtyInternal: pickNumber(row.qtyInternal, row.qty_internal),
    reorderLevel: pickNullableNumber(row.reorderLevel ?? row.reorder_level),
    stockStatus: pickStockStatus(row.stockStatus ?? row.stock_status),
    isActive: row.isActive !== false && row.is_active !== false,
  }
}

/** GET /packaging-materials — Admin, Store Owner, Warehouse, Packaging. */
export async function listPackagingMaterials(
  includeInactive = false,
  /** AOFP-373 — tồn tại kho này; bỏ trống = tổng mọi kho. */
  warehouseId?: string,
): Promise<PackagingMaterialStock[]> {
  const query = `?include_inactive=${includeInactive ? 'true' : 'false'}${warehouseId ? `&warehouse_id=${encodeURIComponent(warehouseId)}` : ''}`
  const res = await apiRequest<unknown>(`/packaging-materials${query}`, {
    auth: true,
  })
  const rows = Array.isArray(res) ? res : []
  return rows.flatMap((raw) => {
    const item = mapMaterial(raw)
    return item ? [item] : []
  })
}

export async function getPackagingMaterial(
  code: string,
): Promise<PackagingMaterialStock> {
  const res = await apiRequest<unknown>(
    `/packaging-materials/${encodeURIComponent(code)}`,
    { auth: true },
  )
  const item = mapMaterial(res)
  if (!item) throw new Error('Không đọc được vật liệu.')
  return item
}

export async function listPackagingMaterialMovements(
  materialCode?: string,
  limit = 100,
): Promise<PackagingMaterialMovement[]> {
  const params = new URLSearchParams()
  if (materialCode) params.set('material_code', materialCode)
  params.set('limit', String(limit))
  const res = await apiRequest<unknown>(
    `/packaging-materials/movements?${params.toString()}`,
    { auth: true },
  )
  const rows = Array.isArray(res) ? res : []
  return rows.flatMap((raw) => {
    const row = asRecord(raw)
    if (!row) return []
    const followed = row.followedRecommendation ?? row.followed_recommendation
    return [
      {
        materialCode: pickString(row.materialCode ?? row.material_code) ?? '',
        condition: pickString(row.condition) ?? '',
        type: pickString(row.type) ?? '',
        delta: pickNumber(row.delta),
        savingVnd: pickNumber(row.savingVnd, row.saving_vnd),
        followedRecommendation: typeof followed === 'boolean' ? followed : null,
        refType: pickString(row.refType ?? row.ref_type),
        refId: pickString(row.refId ?? row.ref_id),
        note: pickString(row.note),
        createdAt: pickString(row.createdAt ?? row.created_at),
        ...mapIntakeEvidence(row),
      },
    ]
  })
}

export async function createPackagingMaterial(
  input: CreatePackagingMaterialInput,
): Promise<PackagingMaterialStock> {
  const body: Record<string, unknown> = {
    code: input.code.trim().toUpperCase(),
    name: input.name.trim(),
    kind: input.kind,
    unit_cost_vnd: input.unitCostVnd,
    reusable: input.reusable ?? true,
    max_reuse_cycles: input.maxReuseCycles ?? 3,
  }
  if (input.kind === 'box') {
    body.length_cm = input.lengthCm
    body.width_cm = input.widthCm
    body.height_cm = input.heightCm
  } else if (input.kind === 'mailer') {
    body.length_cm = input.lengthCm
    body.width_cm = input.widthCm
    body.tare_g = input.tareG
    if (input.maxLoadG !== undefined) body.max_load_g = input.maxLoadG
    body.reusable = false
  } else if (input.matchMaterialType) {
    body.match_material_type = input.matchMaterialType.trim()
  }
  const res = await apiRequest<unknown>('/packaging-materials', {
    method: 'POST',
    auth: true,
    body,
  })
  const item = mapMaterial(res)
  if (!item) throw new Error('Không đọc được vật liệu vừa tạo.')
  return item
}

export async function updatePackagingMaterial(
  code: string,
  input: UpdatePackagingMaterialInput,
): Promise<PackagingMaterialStock> {
  const body: Record<string, unknown> = {}
  if (input.name !== undefined) body.name = input.name.trim()
  if (input.unitCostVnd !== undefined) body.unit_cost_vnd = input.unitCostVnd
  if (input.reusable !== undefined) body.reusable = input.reusable
  if (input.maxReuseCycles !== undefined) {
    body.max_reuse_cycles = input.maxReuseCycles
  }
  if (input.lengthCm !== undefined) body.length_cm = input.lengthCm
  if (input.widthCm !== undefined) body.width_cm = input.widthCm
  if (input.heightCm !== undefined) body.height_cm = input.heightCm
  const res = await apiRequest<unknown>(
    `/packaging-materials/${encodeURIComponent(code)}`,
    { method: 'PATCH', auth: true, body },
  )
  const item = mapMaterial(res)
  if (!item) throw new Error('Không đọc được vật liệu vừa sửa.')
  return item
}

export async function deactivatePackagingMaterial(
  code: string,
): Promise<PackagingMaterialStock> {
  const res = await apiRequest<unknown>(
    `/packaging-materials/${encodeURIComponent(code)}`,
    { method: 'DELETE', auth: true },
  )
  const item = mapMaterial(res)
  if (!item) throw new Error('Không đọc được vật liệu.')
  return item
}

export async function reactivatePackagingMaterial(
  code: string,
): Promise<PackagingMaterialStock> {
  const res = await apiRequest<unknown>(
    `/packaging-materials/${encodeURIComponent(code)}/reactivate`,
    { method: 'POST', auth: true },
  )
  const item = mapMaterial(res)
  if (!item) throw new Error('Không đọc được vật liệu.')
  return item
}

export async function purchasePackagingMaterial(
  code: string,
  quantity: number,
  note: string | undefined,
  evidence: ReceiptEvidencePayload,
  warehouseId?: string,
): Promise<PackagingMaterialStock> {
  const res = await apiRequest<unknown>(
    `/packaging-materials/${encodeURIComponent(code)}/purchase`,
    {
      method: 'POST',
      auth: true,
      body: { ...evidence, quantity, note: note?.trim() || undefined, warehouse_id: warehouseId },
    },
  )
  const item = mapMaterial(res)
  if (!item) throw new Error('Không đọc được tồn sau khi nhập.')
  return item
}

export async function internalUsePackagingMaterial(
  code: string,
  quantity: number,
  purpose: string,
  warehouseId?: string,
): Promise<PackagingMaterialStock> {
  const res = await apiRequest<unknown>(
    `/packaging-materials/${encodeURIComponent(code)}/internal-use`,
    {
      method: 'POST',
      auth: true,
      body: { quantity, purpose: purpose.trim(), warehouse_id: warehouseId },
    },
  )
  const item = mapMaterial(res)
  if (!item) throw new Error('Không đọc được tồn sau khi xuất nội bộ.')
  return item
}

/** GET /packaging-materials/savings — Admin + Store Owner. */
export async function getPackagingMaterialsSavings(): Promise<PackagingMaterialsSavings> {
  const res = await apiRequest<unknown>('/packaging-materials/savings', {
    auth: true,
  })
  const row = asRecord(res) ?? {}
  return {
    totalSavingVnd: pickNumber(row.totalSavingVnd, row.total_saving_vnd),
    unitsConsumedNew: pickNumber(row.unitsConsumedNew, row.units_consumed_new),
    unitsConsumedReused: pickNumber(
      row.unitsConsumedReused,
      row.units_consumed_reused,
    ),
    unitsRecovered: pickNumber(row.unitsRecovered, row.units_recovered),
    reuseRate: pickNumber(row.reuseRate, row.reuse_rate),
    unitsRecoveredInternal: pickNumber(
      row.unitsRecoveredInternal,
      row.units_recovered_internal,
    ),
    unitsInternalUsed: pickNumber(
      row.unitsInternalUsed,
      row.units_internal_used,
    ),
    unitsDiscarded: pickNumber(row.unitsDiscarded, row.units_discarded),
    groupsPacked: pickNumber(row.groupsPacked, row.groups_packed),
    groupsFollowedRecommendation: pickNumber(
      row.groupsFollowedRecommendation,
      row.groups_followed_recommendation,
    ),
    recommendationFollowRate: pickNumber(
      row.recommendationFollowRate,
      row.recommendation_follow_rate,
    ),
  }
}

/** 27/11/2026 — mô hình 3D gắn cho vật tư (thư viện /product-models). */
export type PackagingModelEntry = {
  code: string
  kind: 'box' | 'cushioning' | 'mailer'
  material_type: string | null
  model: PackingItemModel & { name: string }
}

export async function listPackagingModelMap(): Promise<PackagingModelEntry[]> {
  const res = await apiRequest<unknown>('/packaging-materials/models', { auth: true })
  const data = asRecord(res)?.data ?? res
  return Array.isArray(data) ? (data as PackagingModelEntry[]) : []
}

export async function setPackagingMaterialModel(code: string, modelId: string | null): Promise<void> {
  await apiRequest<unknown>(`/packaging-materials/${encodeURIComponent(code)}/model`, {
    method: 'PUT',
    body: { model_id: modelId },
    auth: true,
  })
}

/** 27/11/2026 — cấu hình hình 3D theo mã vật tư (thùng, túi niêm phong, chống sốc, túi zip). */
export type MaterialLook = {
  /** #rrggbb; null = màu gốc của khung. */
  color: string | null
  /** Độ đục nilon túi zip (0.1–1); null = mặc định. */
  opacity: number | null
  /** Diễn bước gập / đóng theo cách đóng thật của loại vật tư. */
  fold: boolean
  /** false = đứng yên ở trạng thái cuối. */
  animate: boolean
  /** Hệ số tốc độ 0.25–3. */
  speed: number
}

export type MaterialLookEntry = MaterialLook & {
  code: string
  kind: 'box' | 'mailer' | 'cushioning' | 'zip'
  material_type: string | null
}

export const DEFAULT_MATERIAL_LOOK: MaterialLook = { color: null, opacity: null, fold: true, animate: true, speed: 1 }

export async function listMaterialLooks(): Promise<MaterialLookEntry[]> {
  const res = await apiRequest<unknown>('/packaging-materials/looks', { auth: true })
  const data = asRecord(res)?.data ?? res
  return Array.isArray(data) ? (data as MaterialLookEntry[]) : []
}

export async function setMaterialLook(code: string, look: MaterialLook): Promise<void> {
  await apiRequest<unknown>(`/packaging-materials/${encodeURIComponent(code)}/look`, {
    method: 'PUT',
    body: { color: look.color, opacity: look.opacity, fold: look.fold, animate: look.animate, speed: look.speed },
    auth: true,
  })
}

/** AOFP-373 — ngăn tồn khi chuyển kho. */
export type StockPool = 'qty_new' | 'qty_reused' | 'qty_internal'

export type WarehouseStock = {
  warehouseId: string
  warehouseCode: string
  warehouseName: string
  qtyNew: number
  qtyReused: number
  qtyInternal: number
}

/** GET /packaging-materials/:code/stock — tồn 1 vật tư ở từng kho. */
export async function getPackagingMaterialStockByWarehouse(code: string): Promise<WarehouseStock[]> {
  const res = await apiRequest<unknown>(`/packaging-materials/${encodeURIComponent(code)}/stock`, { auth: true })
  const rows = Array.isArray(res) ? res : []
  return rows.flatMap((raw) => {
    const row = asRecord(raw)
    if (!row || typeof row.warehouseId !== 'string') return []
    return [{
      warehouseId: row.warehouseId,
      warehouseCode: typeof row.warehouseCode === 'string' ? row.warehouseCode : '',
      warehouseName: typeof row.warehouseName === 'string' ? row.warehouseName : '',
      qtyNew: pickNumber(row.qtyNew),
      qtyReused: pickNumber(row.qtyReused),
      qtyInternal: pickNumber(row.qtyInternal),
    }]
  })
}

/** POST /packaging-materials/:code/transfer — chuyển vật tư giữa 2 kho. */
export async function transferPackagingMaterial(
  code: string,
  input: { fromWarehouseId: string; toWarehouseId: string; pool: StockPool; quantity: number; note?: string },
): Promise<void> {
  await apiRequest<unknown>(`/packaging-materials/${encodeURIComponent(code)}/transfer`, {
    method: 'POST',
    auth: true,
    body: {
      from_warehouse_id: input.fromWarehouseId,
      to_warehouse_id: input.toWarehouseId,
      pool: input.pool,
      quantity: input.quantity,
      note: input.note?.trim() || undefined,
    },
  })
}
