import { apiRequest, apiRequestBlob } from '../lib/api'
import { mapUnitCost } from '../lib/unit-cost'
import { sendToApp } from '../lib/embed-session'
import { newClientEventId } from '../utils/client-event-id'
import type {
  AssignSkuInput,
  BinDesignation,
  BinLocationRecord,
  BinOccupancy,
  CategoryRecord,
  CreateRackInput,
  CreateWarehouseInput,
  CreateZoneInput,
  InventoryMovementRecord,
  MoveAssignmentInput,
  OldestLot,
  OtherBin,
  PurgeRackQuery,
  PurgeResult,
  SkuBinAssignmentRecord,
  LotCostChange,
  StockLotRecord,
  PutawaySuggestion,
  BinCostRecord,
  StockReceiptRecord,
  ReceiptActions,
  ReplenishmentReason,
  ReplenishmentResult,
  ReplenishmentSuggestion,
  ReserveStockRow,
  ReserveStockStatus,
  CreateStockReceiptInput,
  RejectStockReceiptInput,
  TransferStockInput,
  UnassignedSku,
  UpdateWarehouseInput,
  UpdateZoneInput,
  VnDistrictOption,
  VnProvinceOption,
  OrderAllocation,
  PickedBin,
  PickPlanStep,
  WarehousePickingListItem,
  WarehouseRecord,
  WarehouseZoneRecord,
} from '../types/warehouse-admin'
import { toOcrStatus, type OcrStatus } from './receipt-evidence.api'

function asRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  return value as Record<string, unknown>
}

function pickString(...values: unknown[]): string {
  for (const value of values) {
    if (typeof value === 'string' && value.length > 0) return value
    if (value != null && typeof value === 'object' && 'toString' in value) {
      const text = String(value)
      if (text && text !== '[object Object]') return text
    }
  }
  return ''
}

function mapUnassignedSku(raw: unknown): UnassignedSku | null {
  const row = asRecord(raw)
  if (!row) return null
  const shop_id = pickString(row.shop_id, row.shopId)
  const seller_sku = pickString(row.seller_sku, row.sellerSku)
  const platform = pickString(row.platform)
  if (!platform || !shop_id || !seller_sku) return null
  return {
    platform,
    shop_id,
    seller_sku,
  }
}

function pickNumber(...values: unknown[]): number {
  for (const value of values) {
    if (typeof value === 'number' && Number.isFinite(value)) return value
  }
  return 0
}

function mapWarehouse(raw: unknown): WarehouseRecord | null {
  const row = asRecord(raw)
  if (!row) return null
  const id = pickString(row.id, row._id)
  if (!id) return null
  return {
    id,
    warehouseCode: pickString(row.warehouseCode, row.warehouse_code),
    warehouseName: pickString(row.warehouseName, row.warehouse_name),
    address: pickString(row.address),
    isActive: row.isActive !== false && row.is_active !== false,
    provinceCode: pickString(row.provinceCode, row.province_code) || null,
    districtCode: pickString(row.districtCode, row.district_code) || null,
    streetAddress: pickString(row.streetAddress, row.street_address) || null,
  }
}

export async function listProvinces(): Promise<VnProvinceOption[]> {
  const res = await apiRequest<unknown>('/warehouse/warehouse-locations/provinces', { auth: true })
  if (!Array.isArray(res)) return []
  return res.flatMap((item) => {
    const row = asRecord(item)
    const code = pickString(row?.code)
    if (!row || !code) return []
    return [{ code, name: pickString(row.name), fullName: pickString(row.fullName), abbr: pickString(row.abbr) }]
  })
}

export async function listDistricts(provinceCode: string): Promise<VnDistrictOption[]> {
  const res = await apiRequest<unknown>(
    `/warehouse/warehouse-locations/provinces/${encodeURIComponent(provinceCode)}/districts`,
    { auth: true },
  )
  if (!Array.isArray(res)) return []
  return res.flatMap((item) => {
    const row = asRecord(item)
    const code = pickString(row?.code)
    return row && code ? [{ code, fullName: pickString(row.fullName) }] : []
  })
}

/** Mã kho sẽ cấp cho tỉnh này; chỉ để hiển thị, kho khác có thể lấy trước. */
export async function nextWarehouseCode(provinceCode: string): Promise<string> {
  const res = asRecord(
    await apiRequest<unknown>(
      `/warehouse/warehouse-locations/next-code?province_code=${encodeURIComponent(provinceCode)}`,
      { auth: true },
    ),
  )
  return pickString(res?.warehouseCode)
}

function mapZone(raw: unknown): WarehouseZoneRecord | null {
  const row = asRecord(raw)
  if (!row) return null
  const id = pickString(row.id, row._id)
  if (!id) return null
  return {
    id,
    warehouseId: pickString(row.warehouseId, row.warehouse_id),
    zoneCode: pickString(row.zoneCode, row.zone_code),
    zoneName: pickString(row.zoneName, row.zone_name),
    description: pickString(row.description),
    isActive: row.isActive !== false && row.is_active !== false,
    zoneType: (row.zoneType ?? row.zone_type) === 'reserve' ? 'reserve' : 'pick',
  }
}

function mapDesignated(raw: unknown): BinDesignation | null {
  const row = asRecord(raw)
  if (!row) return null
  return {
    categoryCode: pickString(row.categoryCode, row.category_code) || null,
    size: pickString(row.size) || null,
    colorCode: pickString(row.colorCode, row.color_code) || null,
  }
}

function mapBin(raw: unknown): BinLocationRecord | null {
  const row = asRecord(raw)
  if (!row) return null
  const id = pickString(row.id, row._id)
  if (!id) return null
  return {
    id,
    warehouseId: pickString(row.warehouseId, row.warehouse_id),
    zoneId: pickString(row.zoneId, row.zone_id),
    binCode: pickString(row.binCode, row.bin_code),
    aisle: pickString(row.aisle),
    rack: pickNumber(row.rack),
    level: pickNumber(row.level),
    isActive: row.isActive !== false && row.is_active !== false,
    layoutVersion: row.layoutVersion === 2 || row.layout_version === 2 ? 2 : 1,
    side: row.side === 'T' || row.side === 'P' ? row.side : null,
    cell: typeof row.cell === 'number' ? row.cell : null,
    capacity: typeof row.capacity === 'number' ? row.capacity : null,
    designated: mapDesignated(row.designated),
    pickSequence:
      typeof row.pickSequence === 'number'
        ? row.pickSequence
        : typeof row.pick_sequence === 'number'
          ? row.pick_sequence
          : null,
    assignedSkuCount: optionalCount(row.assignedSkuCount, row.assigned_sku_count),
    quantityOnHandTotal: optionalCount(row.quantityOnHandTotal, row.quantity_on_hand_total),
    occupancy: binOccupancy(row.occupancy),
  }
}

function optionalCount(...values: unknown[]): number | undefined {
  for (const value of values) {
    if (typeof value === 'number' && Number.isFinite(value)) return value
  }
  return undefined
}

function binOccupancy(value: unknown): BinOccupancy | undefined {
  return value === 'empty' || value === 'in_use' || value === 'full' ? value : undefined
}

function mapAssignment(raw: unknown): SkuBinAssignmentRecord | null {
  const row = asRecord(raw)
  if (!row) return null
  const id = pickString(row.id, row._id)
  if (!id) return null
  return {
    id,
    warehouseId: pickString(row.warehouseId, row.warehouse_id),
    platform: pickString(row.platform),
    shopId: pickString(row.shopId, row.shop_id),
    sellerSku: pickString(row.sellerSku, row.seller_sku),
    binLocationId: pickString(row.binLocationId, row.bin_location_id),
    quantityOnHand: pickNumber(row.quantityOnHand, row.quantity_on_hand),
    masterSku: pickString(row.masterSku, row.master_sku) || null,
    binCode: pickString(row.binCode, row.bin_code) || undefined,
    productName: pickString(row.productName, row.product_name) || null,
    minQuantity: typeof row.minQuantity === 'number' ? row.minQuantity : null,
  }
}

function inactiveQuery(includeInactive?: boolean): string {
  return includeInactive ? '?include_inactive=true' : ''
}

export async function getWarehouse(
  warehouseId: string,
): Promise<WarehouseRecord | null> {
  return mapWarehouse(
    await apiRequest<unknown>(`/warehouse/warehouses/${warehouseId}`, {
      auth: true,
    }),
  )
}

export type UpdateBinInput = {
  capacity?: number | null
  designated_category_code?: string
  designated_size?: string
  designated_color_code?: string | null
}

export async function updateBin(
  binId: string,
  input: UpdateBinInput,
): Promise<BinLocationRecord> {
  const saved = mapBin(
    await apiRequest<unknown>(`/warehouse/bin-locations/${binId}`, {
      method: 'PATCH',
      body: input,
      auth: true,
    }),
  )
  if (!saved) throw new Error('Sửa ô thành công nhưng server không trả mã ô.')
  return saved
}

export type BinSuggestion = {
  bin: BinLocationRecord
  matchLevel: 1 | 2 | 3
  usedUnits: number
  freeCapacity: number | null
}

export async function suggestBins(
  warehouseId: string,
  query: { category_code: string; size?: string; color_code?: string },
): Promise<BinSuggestion[]> {
  const qs = new URLSearchParams({ category_code: query.category_code })
  if (query.size) qs.set('size', query.size)
  if (query.color_code) qs.set('color_code', query.color_code)
  const res = await apiRequest<unknown>(
    `/warehouse/warehouses/${warehouseId}/bin-suggestions?${qs.toString()}`,
    { auth: true },
  )
  if (!Array.isArray(res)) return []
  return res.flatMap((item) => {
    const row = asRecord(item)
    if (!row) return []
    const bin = mapBin(row.bin)
    if (!bin) return []
    const level = row.matchLevel
    return [
      {
        bin,
        matchLevel: level === 1 || level === 2 || level === 3 ? level : 3,
        usedUnits: typeof row.usedUnits === 'number' ? row.usedUnits : 0,
        freeCapacity:
          typeof row.freeCapacity === 'number' ? row.freeCapacity : null,
      },
    ]
  })
}

export async function listWarehouses(options?: {
  includeInactive?: boolean
}): Promise<WarehouseRecord[]> {
  const res = await apiRequest<unknown>(
    `/warehouse/warehouses${inactiveQuery(options?.includeInactive)}`,
    { auth: true },
  )
  if (!Array.isArray(res)) return []
  return res.map(mapWarehouse).filter((row): row is WarehouseRecord => row !== null)
}

export async function createWarehouse(
  input: CreateWarehouseInput,
): Promise<WarehouseRecord> {
  const created = mapWarehouse(
    await apiRequest<unknown>('/warehouse/warehouses', {
      method: 'POST',
      body: input,
      auth: true,
    }),
  )
  if (!created) {
    throw new Error('Tạo kho thành công nhưng server không trả id.')
  }
  return created
}

export async function updateWarehouse(
  warehouseId: string,
  input: UpdateWarehouseInput,
): Promise<WarehouseRecord> {
  const updated = mapWarehouse(
    await apiRequest<unknown>(`/warehouse/warehouses/${warehouseId}`, {
      method: 'PATCH',
      body: input,
      auth: true,
    }),
  )
  if (!updated) throw new Error('Sửa kho thành công nhưng server không trả dữ liệu.')
  return updated
}

export async function deactivateWarehouse(
  warehouseId: string,
): Promise<WarehouseRecord> {
  const updated = mapWarehouse(
    await apiRequest<unknown>(`/warehouse/warehouses/${warehouseId}`, {
      method: 'DELETE',
      auth: true,
    }),
  )
  if (!updated) throw new Error('Tắt kho thành công nhưng server không trả dữ liệu.')
  return updated
}

function mapPurge(raw: unknown): PurgeResult {
  const row = asRecord(raw)
  const count = (key: string): number => {
    const value = row?.[key]
    return typeof value === 'number' && Number.isFinite(value) ? value : 0
  }
  return {
    warehouses: count('warehouses'),
    zones: count('zones'),
    bins: count('bins'),
    assignments: count('assignments'),
  }
}

export async function purgeWarehouse(warehouseId: string): Promise<PurgeResult> {
  return mapPurge(
    await apiRequest<unknown>(`/warehouse/warehouses/${warehouseId}/permanent`, {
      method: 'DELETE',
      auth: true,
    }),
  )
}

export async function purgeWarehouseZone(zoneId: string): Promise<PurgeResult> {
  return mapPurge(
    await apiRequest<unknown>(`/warehouse/zones/${zoneId}/permanent`, {
      method: 'DELETE',
      auth: true,
    }),
  )
}

export async function purgeBin(binId: string): Promise<PurgeResult> {
  return mapPurge(
    await apiRequest<unknown>(`/warehouse/bin-locations/${binId}/permanent`, {
      method: 'DELETE',
      auth: true,
    }),
  )
}

export async function purgeRack(
  zoneId: string,
  query: PurgeRackQuery,
): Promise<PurgeResult> {
  const params = new URLSearchParams({ aisle: query.aisle })
  if (query.side) params.set('side', query.side)
  if (query.bay != null) params.set('bay', String(query.bay))
  return mapPurge(
    await apiRequest<unknown>(
      `/warehouse/zones/${zoneId}/racks/permanent?${params.toString()}`,
      { method: 'DELETE', auth: true },
    ),
  )
}

export async function reactivateWarehouse(
  warehouseId: string,
): Promise<WarehouseRecord> {
  const updated = mapWarehouse(
    await apiRequest<unknown>(
      `/warehouse/warehouses/${warehouseId}/reactivate`,
      { method: 'POST', auth: true },
    ),
  )
  if (!updated) throw new Error('Bật kho thành công nhưng server không trả dữ liệu.')
  return updated
}

export async function listWarehouseZones(
  warehouseId: string,
  options?: { includeInactive?: boolean },
): Promise<WarehouseZoneRecord[]> {
  const res = await apiRequest<unknown>(
    `/warehouse/warehouses/${warehouseId}/zones${inactiveQuery(options?.includeInactive)}`,
    { auth: true },
  )
  if (!Array.isArray(res)) return []
  return res.map(mapZone).filter((row): row is WarehouseZoneRecord => row !== null)
}

export async function createWarehouseZone(
  warehouseId: string,
  input: CreateZoneInput,
): Promise<WarehouseZoneRecord> {
  const created = mapZone(
    await apiRequest<unknown>(
      `/warehouse/warehouses/${warehouseId}/zones`,
      { method: 'POST', body: input, auth: true },
    ),
  )
  if (!created) {
    throw new Error('Tạo khu thành công nhưng server không trả id.')
  }
  return created
}

export async function updateWarehouseZone(
  zoneId: string,
  input: UpdateZoneInput,
): Promise<WarehouseZoneRecord> {
  const updated = mapZone(
    await apiRequest<unknown>(`/warehouse/zones/${zoneId}`, {
      method: 'PATCH',
      body: input,
      auth: true,
    }),
  )
  if (!updated) throw new Error('Sửa khu thành công nhưng server không trả dữ liệu.')
  return updated
}

export async function deactivateWarehouseZone(
  zoneId: string,
): Promise<WarehouseZoneRecord> {
  const updated = mapZone(
    await apiRequest<unknown>(`/warehouse/zones/${zoneId}`, {
      method: 'DELETE',
      auth: true,
    }),
  )
  if (!updated) throw new Error('Tắt khu thành công nhưng server không trả dữ liệu.')
  return updated
}

export async function reactivateWarehouseZone(
  zoneId: string,
): Promise<WarehouseZoneRecord> {
  const updated = mapZone(
    await apiRequest<unknown>(`/warehouse/zones/${zoneId}/reactivate`, {
      method: 'POST',
      auth: true,
    }),
  )
  if (!updated) throw new Error('Bật khu thành công nhưng server không trả dữ liệu.')
  return updated
}

export async function createRack(
  zoneId: string,
  input: CreateRackInput,
): Promise<BinLocationRecord[]> {
  const res = await apiRequest<unknown>(`/warehouse/zones/${zoneId}/racks`, {
    method: 'POST',
    body: input,
    auth: true,
  })
  if (!Array.isArray(res)) return []
  return res.map(mapBin).filter((row): row is BinLocationRecord => row !== null)
}

export async function deactivateBin(binId: string): Promise<BinLocationRecord> {
  const updated = mapBin(
    await apiRequest<unknown>(`/warehouse/bin-locations/${binId}`, {
      method: 'DELETE',
      auth: true,
    }),
  )
  if (!updated) throw new Error('Tắt kệ thành công nhưng server không trả dữ liệu.')
  return updated
}

export async function reactivateBin(binId: string): Promise<BinLocationRecord> {
  const updated = mapBin(
    await apiRequest<unknown>(`/warehouse/bin-locations/${binId}/reactivate`, {
      method: 'POST',
      auth: true,
    }),
  )
  if (!updated) throw new Error('Bật kệ thành công nhưng server không trả dữ liệu.')
  return updated
}

export type AddRackCellsInput = {
  aisle: string
  side: 'T' | 'P'
  bay: number
  tier: number
  category_code: string
  /** Mỗi phần tử là một ô mới, nối tiếp sau ô cuối của tầng. */
  cells: Array<{ size?: string; color_code?: string }>
  capacity_per_cell: number
}

/** Thêm ô vào một tầng của kệ đã có. Chỉ Admin. */
export async function addRackCells(zoneId: string, input: AddRackCellsInput): Promise<BinLocationRecord[]> {
  const res = await apiRequest<unknown>(`/warehouse/zones/${zoneId}/racks/cells`, {
    method: 'POST',
    body: input,
    auth: true,
  })
  if (!Array.isArray(res)) return []
  return res.map(mapBin).filter((row): row is BinLocationRecord => row !== null)
}

/** Nhân viên kho báo Admin khu hết ô. `false` = vừa báo trong 30 phút qua, không gửi lại. */
export async function requestRack(
  warehouseId: string,
  input: { zone_id: string; category_code: string },
): Promise<boolean> {
  const res = await apiRequest<{ sent?: boolean }>(`/warehouse/warehouses/${warehouseId}/rack-requests`, {
    method: 'POST',
    body: input,
    auth: true,
  })
  return res.sent === true
}

export async function listBinLocations(
  zoneId: string,
  options?: { includeInactive?: boolean },
): Promise<BinLocationRecord[]> {
  const res = await apiRequest<unknown>(
    `/warehouse/zones/${zoneId}/bin-locations${inactiveQuery(options?.includeInactive)}`,
    { auth: true },
  )
  if (!Array.isArray(res)) return []
  return res.map(mapBin).filter((row): row is BinLocationRecord => row !== null)
}

export async function listWarehouseBinLocations(
  warehouseId: string,
  options?: { includeInactive?: boolean; occupancy?: BinOccupancy },
): Promise<BinLocationRecord[]> {
  const params = new URLSearchParams()
  if (options?.includeInactive) params.set('include_inactive', 'true')
  if (options?.occupancy) params.set('occupancy', options.occupancy)
  const query = params.toString()
  const res = await apiRequest<unknown>(
    `/warehouse/warehouses/${warehouseId}/bin-locations${query ? `?${query}` : ''}`,
    { auth: true },
  )
  if (!Array.isArray(res)) return []
  return res.map(mapBin).filter((row): row is BinLocationRecord => row !== null)
}

function mergeBinLocations(
  ...lists: BinLocationRecord[][]
): BinLocationRecord[] {
  const byId = new Map<string, BinLocationRecord>()
  for (const list of lists) {
    for (const row of list) {
      if (row.id) byId.set(row.id, row)
    }
  }
  return [...byId.values()].sort((a, b) =>
    a.binCode.localeCompare(b.binCode, 'en'),
  )
}

/**
 * GET kệ theo kho + theo từng khu, rồi gộp theo id.
 * `generate` có thể không ghi `warehouse_id` nên GET theo kho trống,
 * trong khi GET theo khu (lọc `zone_id`) vẫn trả được.
 */
export async function listAllWarehouseBins(
  warehouseId: string,
  zoneIds: string[],
  options?: { includeInactive?: boolean },
): Promise<BinLocationRecord[]> {
  const results = await Promise.allSettled([
    listWarehouseBinLocations(warehouseId, options),
    ...zoneIds.map((zoneId) => listBinLocations(zoneId, options)),
  ])
  const lists: BinLocationRecord[][] = []
  const errors: unknown[] = []
  for (const result of results) {
    if (result.status === 'fulfilled') lists.push(result.value)
    else errors.push(result.reason)
  }
  const merged = mergeBinLocations(...lists)
  if (merged.length === 0 && errors.length > 0) {
    throw errors[0]
  }
  return merged
}

export async function assignSkuToBin(
  warehouseId: string,
  input: AssignSkuInput,
): Promise<SkuBinAssignmentRecord> {
  const created = mapAssignment(
    await apiRequest<unknown>(
      `/warehouse/warehouses/${warehouseId}/sku-bin-assignments`,
      {
        method: 'POST',
        body: input,
        auth: true,
      },
    ),
  )
  if (!created) {
    throw new Error('Gán SKU thành công nhưng server không trả id.')
  }
  return created
}

export async function listSkuBinAssignments(
  warehouseId: string,
): Promise<SkuBinAssignmentRecord[]> {
  const res = await apiRequest<unknown>(
    `/warehouse/warehouses/${warehouseId}/sku-bin-assignments`,
    { auth: true },
  )
  if (!Array.isArray(res)) return []
  return res
    .map(mapAssignment)
    .filter((row): row is SkuBinAssignmentRecord => row !== null)
}

export type RestockExtra = {
  received_at?: string
  lot_code?: string
  /** Gửi lại cùng một lần nhập (sau khi hỏi xác nhận) thì giữ nguyên mã này. */
  client_event_id?: string
  no_photo_reason_code?: string
  no_photo_reason_note?: string
  /** Giá đúng dù khác lần nhập trước (sau lỗi 409 WH_UNIT_COST_CHANGED). */
  confirm_cost_change?: boolean
}

export async function restockSkuAssignment(
  warehouseId: string,
  assignmentId: string,
  quantity: number,
  /** Giá nhập 1 cái (đồng), BE bắt buộc. */
  unitCostVnd: number,
  force = false,
  // AOFP-328 — BE bắt ảnh phiếu; chỉ ADMIN nhập không ảnh và phải gửi no_photo_reason_code.
  extra?: RestockExtra,
): Promise<SkuBinAssignmentRecord> {
  const updated = mapAssignment(
    await apiRequest<unknown>(
      `/warehouse/warehouses/${warehouseId}/sku-bin-assignments/${assignmentId}/restock`,
      {
        method: 'POST',
        body: {
          quantity,
          unit_cost_vnd: unitCostVnd,
          force,
          ...(extra?.received_at ? { received_at: extra.received_at } : {}),
          ...(extra?.lot_code ? { lot_code: extra.lot_code } : {}),
          ...(extra?.no_photo_reason_code ? { no_photo_reason_code: extra.no_photo_reason_code } : {}),
          ...(extra?.no_photo_reason_note ? { no_photo_reason_note: extra.no_photo_reason_note } : {}),
          ...(extra?.confirm_cost_change ? { confirm_cost_change: true } : {}),
          client_event_id: extra?.client_event_id ?? newClientEventId('restock'),
        },
        auth: true,
      },
    ),
  )
  if (!updated) {
    throw new Error('Nhập hàng thành công nhưng server không trả dữ liệu.')
  }
  return updated
}

export async function listUnassignedSkus(): Promise<UnassignedSku[]> {
  const res = await apiRequest<unknown>(
    '/warehouse/sku-bin-assignments/unassigned',
    { auth: true },
  )
  if (!Array.isArray(res)) return []
  return res.map(mapUnassignedSku).filter((row): row is UnassignedSku => row !== null)
}

export async function transferStockAssignment(
  warehouseId: string,
  assignmentId: string,
  input: TransferStockInput,
): Promise<{ from: SkuBinAssignmentRecord; to: SkuBinAssignmentRecord }> {
  const res = asRecord(
    await apiRequest<unknown>(
      `/warehouse/warehouses/${warehouseId}/sku-bin-assignments/${assignmentId}/transfer`,
      {
        method: 'POST',
        body: { ...input, client_event_id: input.client_event_id ?? newClientEventId('transfer') },
        auth: true,
      },
    ),
  )
  const from = mapAssignment(res?.from)
  const to = mapAssignment(res?.to)
  if (!from || !to) throw new Error('Chuyển ô thành công nhưng server không trả đủ dữ liệu.')
  return { from, to }
}

export async function moveSkuAssignment(
  warehouseId: string,
  assignmentId: string,
  input: MoveAssignmentInput,
): Promise<SkuBinAssignmentRecord> {
  const updated = mapAssignment(
    await apiRequest<unknown>(
      `/warehouse/warehouses/${warehouseId}/sku-bin-assignments/${assignmentId}`,
      { method: 'PATCH', body: input, auth: true },
    ),
  )
  if (!updated) throw new Error('Sửa gán thành công nhưng server không trả dữ liệu.')
  return updated
}

export async function unassignSkuFromBin(
  warehouseId: string,
  assignmentId: string,
): Promise<void> {
  await apiRequest<unknown>(
    `/warehouse/warehouses/${warehouseId}/sku-bin-assignments/${assignmentId}`,
    { method: 'DELETE', auth: true },
  )
}

function mapMovement(raw: unknown): InventoryMovementRecord | null {
  const row = asRecord(raw)
  if (!row) return null
  const id = pickString(row.id, row._id)
  if (!id) return null
  return {
    id,
    type: pickString(row.type),
    masterSku: pickString(row.masterSku, row.master_sku) || null,
    delta: pickNumber(row.delta),
    quantityBefore: pickNumber(row.quantityBefore, row.quantity_before),
    quantityAfter: pickNumber(row.quantityAfter, row.quantity_after),
    reasonCode: pickString(row.reasonCode, row.reason_code) || null,
    note: pickString(row.note) || null,
    refType: pickString(row.refType, row.ref_type) || null,
    refId: pickString(row.refId, row.ref_id) || null,
    actorId: pickString(row.actorId, row.actor_id) || null,
    createdAt: pickString(row.createdAt, row.created_at),
    lots: Array.isArray(row.lots)
      ? row.lots.flatMap((item) => {
          const lot = asRecord(item)
          if (!lot) return []
          const lotId = pickString(lot.lotId, lot.lot_id)
          const lotCode = pickString(lot.lotCode, lot.lot_code)
          if (!lotId && !lotCode) return []
          return [
            {
              lotId,
              lotCode,
              receivedAt: pickString(lot.receivedAt, lot.received_at),
              quantity: pickNumber(lot.quantity),
              ...mapUnitCost(lot),
            },
          ]
        })
      : [],
  }
}

export async function listStockMovements(
  warehouseId: string,
  assignmentId: string,
): Promise<InventoryMovementRecord[]> {
  const res = await apiRequest<unknown>(
    `/warehouse/warehouses/${warehouseId}/sku-bin-assignments/${assignmentId}/movements`,
    { auth: true },
  )
  if (!Array.isArray(res)) return []
  return res
    .map(mapMovement)
    .filter((row): row is InventoryMovementRecord => row !== null)
}

function mapStockLot(raw: unknown): StockLotRecord | null {
  const row = asRecord(raw)
  if (!row) return null
  const id = pickString(row.id, row._id)
  if (!id) return null
  return {
    id,
    assignmentId: pickString(row.assignmentId, row.assignment_id),
    binLocationId: pickString(row.binLocationId, row.bin_location_id),
    platform: pickString(row.platform),
    shopId: pickString(row.shopId, row.shop_id),
    sellerSku: pickString(row.sellerSku, row.seller_sku),
    masterSku: pickString(row.masterSku, row.master_sku) || null,
    lotCode: pickString(row.lotCode, row.lot_code),
    receivedAt: pickString(row.receivedAt, row.received_at),
    quantityReceived: pickNumber(row.quantityReceived, row.quantity_received),
    quantityRemaining: pickNumber(row.quantityRemaining, row.quantity_remaining),
    source: pickString(row.source),
    receiptId: pickString(row.receiptId, row.receipt_id) || null,
    ...mapUnitCost(row),
    ...(Array.isArray(row.costHistory) ? { costHistory: row.costHistory.flatMap(mapCostChange) } : {}),
  }
}

function mapCostChange(raw: unknown): LotCostChange[] {
  const row = asRecord(raw)
  if (!row) return []
  const vnd = (value: unknown): number | null => (typeof value === 'number' ? value : null)
  return [{ fromVnd: vnd(row.fromVnd), toVnd: vnd(row.toVnd), reason: pickString(row.reason), followsSourceLot: row.followsSourceLot === true, at: pickString(row.at) }]
}

/** Admin sửa giá nhập 1 cái; trả về mọi lô vừa đổi giá theo. */
export async function updateLotUnitCost(warehouseId: string, lotId: string, unitCostVnd: number, reason: string): Promise<StockLotRecord[]> {
  const res = asRecord(
    await apiRequest<unknown>(`/warehouse/warehouses/${warehouseId}/lots/${lotId}/unit-cost`, {
      method: 'PATCH',
      body: { unit_cost_vnd: unitCostVnd, reason },
      auth: true,
    }),
  )
  return Array.isArray(res?.lots) ? res.lots.map(mapStockLot).filter((row): row is StockLotRecord => row !== null) : []
}

export async function listAssignmentLots(
  warehouseId: string,
  assignmentId: string,
  includeEmpty = false,
): Promise<StockLotRecord[]> {
  const query = includeEmpty ? '?include_empty=true' : ''
  const res = await apiRequest<unknown>(
    `/warehouse/warehouses/${warehouseId}/sku-bin-assignments/${assignmentId}/lots${query}`,
    { auth: true },
  )
  if (!Array.isArray(res)) return []
  return res.map(mapStockLot).filter((row): row is StockLotRecord => row !== null)
}

export async function listStockLots(
  warehouseId: string,
  params: {
    master_sku?: string
    seller_sku?: string
    lot_code?: string
    include_empty?: boolean
  } = {},
): Promise<StockLotRecord[]> {
  const search = new URLSearchParams()
  if (params.master_sku) search.set('master_sku', params.master_sku)
  if (params.seller_sku) search.set('seller_sku', params.seller_sku)
  if (params.lot_code) search.set('lot_code', params.lot_code)
  if (params.include_empty) search.set('include_empty', 'true')
  const query = search.size > 0 ? `?${search.toString()}` : ''
  const res = await apiRequest<unknown>(
    `/warehouse/warehouses/${warehouseId}/lots${query}`,
    { auth: true },
  )
  if (!Array.isArray(res)) return []
  return res.map(mapStockLot).filter((row): row is StockLotRecord => row !== null)
}

/** Giá nhập gộp theo ô cho cả kho trong một lần gọi. Chỉ Admin và Chủ cửa hàng gọi được. */
export async function listBinCosts(warehouseId: string): Promise<BinCostRecord[]> {
  const res = await apiRequest<unknown>(`/warehouse/warehouses/${warehouseId}/bin-costs`, { auth: true })
  if (!Array.isArray(res)) return []
  return res.flatMap((item) => {
    const row = asRecord(item)
    if (!row) return []
    return [
      {
        assignmentId: pickString(row.assignmentId),
        binLocationId: pickString(row.binLocationId),
        lotCount: pickNumber(row.lotCount),
        totalValueVnd: pickNumber(row.totalValueVnd),
        missingCostQuantity: pickNumber(row.missingCostQuantity),
        levels: (Array.isArray(row.levels) ? row.levels : []).flatMap((entry) => {
          const level = asRecord(entry)
          if (!level) return []
          return [
            {
              unitCostVnd: typeof level.unitCostVnd === 'number' ? level.unitCostVnd : null,
              quantity: pickNumber(level.quantity),
              lotCount: pickNumber(level.lotCount),
              receivedFrom: pickString(level.receivedFrom),
              estimated: level.estimated === true,
              shipsNext: level.shipsNext === true,
            },
          ]
        }),
      },
    ]
  })
}

function mapStockReceipt(raw: unknown): StockReceiptRecord | null {
  const row = asRecord(raw)
  if (!row) return null
  const id = pickString(row.id, row._id)
  if (!id) return null
  const linesRaw = Array.isArray(row.lines) ? row.lines : []
  return {
    id,
    receiptCode: pickString(row.receiptCode, row.receipt_code),
    warehouseId: pickString(row.warehouseId, row.warehouse_id),
    lotCode: pickString(row.lotCode, row.lot_code),
    receivedAt: pickString(row.receivedAt, row.received_at),
    supplier: pickString(row.supplier) || null,
    note: pickString(row.note) || null,
    totalQuantity: pickNumber(row.totalQuantity, row.total_quantity),
    createdBy: pickString(row.createdBy, row.created_by),
    createdAt: pickString(row.createdAt, row.created_at),
    lines: linesRaw.flatMap((item) => {
      const line = asRecord(item)
      if (!line) return []
      return [
        {
          assignmentId: pickString(line.assignmentId, line.assignment_id),
          binLocationId: pickString(line.binLocationId, line.bin_location_id),
          lotId: pickString(line.lotId, line.lot_id),
          platform: pickString(line.platform),
          shopId: pickString(line.shopId, line.shop_id),
          sellerSku: pickString(line.sellerSku, line.seller_sku),
          masterSku: pickString(line.masterSku, line.master_sku) || null,
          quantity: pickNumber(line.quantity),
          ...mapUnitCost(line),
          ...(typeof line.previousUnitCostVnd === 'number' ? { previousUnitCostVnd: line.previousUnitCostVnd } : {}),
        },
      ]
    }),
    documentPhotoUrls: Array.isArray(row.documentPhotoUrls)
      ? row.documentPhotoUrls.filter((u): u is string => typeof u === 'string')
      : [],
    photoSuspect: row.photoSuspect === true,
    ocrStatus: toOcrStatus(row.ocrStatus) ?? 'not_checked',
    ocrChecks: (Array.isArray(row.ocrChecks) ? row.ocrChecks : []).flatMap((item) => {
      const c = asRecord(item)
      if (!c) return []
      return [
        {
          lineIndex: pickNumber(c.lineIndex),
          label: pickString(c.label),
          ocrText: pickString(c.ocrText),
          ocrQuantity: pickNumber(c.ocrQuantity),
          quantity: pickNumber(c.quantity),
          mismatchReason: pickString(c.mismatchReason) || null,
          codeMismatch: c.codeMismatch === true,
        },
      ]
    }),
    supplierDocumentNo: pickString(row.supplierDocumentNo) || null,
    ocrPartialReason: pickString(row.ocrPartialReason) || null,
    ocrExtraLines: extraSlipLines(row),
    noPhotoReason: pickString(row.noPhotoReason) || null,
    backdateReason: pickString(row.backdateReason) || null,
    warnings: Array.isArray(row.warnings) ? row.warnings.filter((w): w is string => typeof w === 'string') : [],
    overCapacityBins: Array.isArray(row.overCapacityBins) ? row.overCapacityBins.filter((w): w is string => typeof w === 'string') : [],
    aiUnverified: row.aiUnverified === true,
    documentNoMismatchReason: pickString(row.documentNoMismatchReason) || null,
    reviewedAt: pickString(row.reviewedAt) || null,
    status: row.status === 'cancelled' || row.status === 'rejected' ? row.status : 'active',
    cancelledAt: pickString(row.cancelledAt) || null,
    cancelReason: pickString(row.cancelReason) || null,
    retakeRequestedAt: pickString(row.retakeRequestedAt) || null,
    retakeNote: pickString(row.retakeNote) || null,
    retakeSubmittedAt: pickString(row.retakeSubmittedAt) || null,
    previousPhotoUrls: Array.isArray(row.previousPhotoUrls)
      ? row.previousPhotoUrls.filter((url): url is string => typeof url === 'string')
      : [],
  }
}

function extraSlipLines(row: Record<string, unknown>): { text: string; quantity: number }[] {
  const indexes = Array.isArray(row.ocrExtraLineIndexes) ? row.ocrExtraLineIndexes : []
  const ocr = asRecord(row.ocr)
  const lines = Array.isArray(ocr?.lines) ? ocr.lines : []
  return indexes.flatMap((index) => {
    const line = typeof index === 'number' ? asRecord(lines[index]) : null
    return line ? [{ text: pickString(line.text), quantity: pickNumber(line.quantity) }] : []
  })
}

export async function listStockReceipts(
  warehouseId: string,
  limit = 50,
  ocrStatus?: OcrStatus,
  flagged = false,
): Promise<StockReceiptRecord[]> {
  const filter = `${ocrStatus ? `&ocr_status=${ocrStatus}` : ''}${flagged ? '&flagged=true' : ''}`
  const res = await apiRequest<unknown>(
    `/warehouse/warehouses/${warehouseId}/receipts?limit=${limit}${filter}`,
    { auth: true },
  )
  if (!Array.isArray(res)) return []
  return res
    .map(mapStockReceipt)
    .filter((row): row is StockReceiptRecord => row !== null)
}

export async function createStockReceipt(
  warehouseId: string,
  input: CreateStockReceiptInput,
): Promise<StockReceiptRecord> {
  const res = await apiRequest<unknown>(
    `/warehouse/warehouses/${warehouseId}/receipts`,
    { method: 'POST', auth: true, body: input },
  )
  const receipt = mapStockReceipt(res)
  if (!receipt) throw new Error('Phiếu nhập không đúng định dạng.')
  return receipt
}

/** Từ chối lô: lưu phiếu `rejected`, không cộng tồn, báo Admin + chủ shop. */
export async function rejectStockReceipt(
  warehouseId: string,
  input: RejectStockReceiptInput,
): Promise<StockReceiptRecord> {
  const res = await apiRequest<unknown>(`/warehouse/warehouses/${warehouseId}/receipts/reject`, {
    method: 'POST',
    auth: true,
    body: input,
  })
  const receipt = mapStockReceipt(res)
  if (!receipt) throw new Error('Phiếu từ chối không đúng định dạng.')
  return receipt
}

/** Gợi ý chia một mã (số lượng lớn) vào các ô còn chỗ. */
export async function getPutawaySuggestion(
  warehouseId: string,
  params: { platform: string; shopId: string; sellerSku: string; quantity: number },
): Promise<PutawaySuggestion> {
  const query = new URLSearchParams({
    platform: params.platform,
    shop_id: params.shopId,
    seller_sku: params.sellerSku,
    quantity: String(params.quantity),
  })
  const res = asRecord(
    await apiRequest<unknown>(`/warehouse/warehouses/${warehouseId}/putaway-suggestions?${query.toString()}`, { auth: true }),
  )
  const list = Array.isArray(res?.allocations) ? res.allocations : []
  return {
    shortfall: pickNumber(res?.shortfall),
    reserveCapped: pickNumber(res?.reserveCapped),
    reserveLimit: pickNumber(res?.reserveLimit),
    reserveHeld: pickNumber(res?.reserveHeld),
    allocations: list.flatMap((item) => {
      const row = asRecord(item)
      if (!row) return []
      return [
        {
          binLocationId: pickString(row.binLocationId),
          binCode: pickString(row.binCode),
          assignmentId: pickString(row.assignmentId) || null,
          currentQuantity: pickNumber(row.currentQuantity),
          capacity: typeof row.capacity === 'number' ? row.capacity : null,
          quantity: pickNumber(row.quantity),
          inReserve: row.inReserve === true,
        },
      ]
    }),
  }
}

export async function getStockReceipt(
  warehouseId: string,
  receiptId: string,
): Promise<StockReceiptRecord> {
  const receipt = mapStockReceipt(
    await apiRequest<unknown>(
      `/warehouse/warehouses/${warehouseId}/receipts/${receiptId}`,
      { auth: true },
    ),
  )
  if (!receipt) throw new Error('Phiếu nhập không đúng định dạng.')
  return receipt
}

export async function getReceiptActions(warehouseId: string, receiptId: string): Promise<ReceiptActions> {
  const row = asRecord(
    await apiRequest<unknown>(`/warehouse/warehouses/${warehouseId}/receipts/${receiptId}/actions`, { auth: true }),
  )
  return {
    canApprove: row?.canApprove === true,
    canRequestRetake: row?.canRequestRetake === true,
    canCancel: row?.canCancel === true,
    unitsOut: pickNumber(row?.unitsOut),
  }
}

async function receiptAction(
  warehouseId: string,
  receiptId: string,
  action: 'approve' | 'request-retake' | 'cancel' | 'photos',
  body?: Record<string, unknown>,
): Promise<StockReceiptRecord> {
  const receipt = mapStockReceipt(
    await apiRequest<unknown>(`/warehouse/warehouses/${warehouseId}/receipts/${receiptId}/${action}`, {
      method: 'POST',
      body,
      auth: true,
    }),
  )
  if (!receipt) throw new Error('Phiếu nhập không đúng định dạng.')
  return receipt
}

export const approveReceipt = (warehouseId: string, receiptId: string) =>
  receiptAction(warehouseId, receiptId, 'approve')

export const requestReceiptRetake = (warehouseId: string, receiptId: string, note?: string) =>
  receiptAction(warehouseId, receiptId, 'request-retake', note ? { note } : {})

export const cancelReceipt = (warehouseId: string, receiptId: string, reason: string) =>
  receiptAction(warehouseId, receiptId, 'cancel', { reason })

export const resubmitReceiptPhotos = (warehouseId: string, receiptId: string, photoUrls: string[]) =>
  receiptAction(warehouseId, receiptId, 'photos', { document_photo_urls: photoUrls })

function mapCategory(raw: unknown): CategoryRecord | null {
  const row = asRecord(raw)
  if (!row) return null
  const code = pickString(row.code)
  if (!code) return null
  const childrenRaw = row.children
  return {
    code,
    name: pickString(row.name),
    parentCode: pickString(row.parentCode, row.parent_code) || null,
    level: pickNumber(row.level),
    sizeScale: Array.isArray(row.sizeScale)
      ? row.sizeScale.filter((item): item is string => typeof item === 'string')
      : Array.isArray(row.size_scale)
        ? row.size_scale.filter((item): item is string => typeof item === 'string')
        : [],
    allowOverCapacity: row.allowOverCapacity !== false && row.allow_over_capacity !== false,
    isActive: row.isActive !== false && row.is_active !== false,
    children: Array.isArray(childrenRaw)
      ? childrenRaw
          .map(mapCategory)
          .filter((item): item is CategoryRecord => item !== null)
      : undefined,
  }
}

export async function listCategories(includeInactive = false): Promise<CategoryRecord[]> {
  const query = includeInactive ? '?include_inactive=true' : ''
  const res = await apiRequest<unknown>(`/categories${query}`, { auth: true })
  if (!Array.isArray(res)) return []
  return res.map(mapCategory).filter((row): row is CategoryRecord => row !== null)
}

export type CreateCategoryInput = {
  code: string
  name: string
  parent_code?: string
  size_scale?: string[]
  allow_over_capacity?: boolean
}

export async function createCategory(input: CreateCategoryInput): Promise<CategoryRecord> {
  const created = mapCategory(
    await apiRequest<unknown>('/categories', { method: 'POST', body: input, auth: true }),
  )
  if (!created) throw new Error('Tạo danh mục thành công nhưng server không trả dữ liệu.')
  return created
}

export async function updateCategory(
  code: string,
  input: { name?: string; size_scale?: string[]; allow_over_capacity?: boolean },
): Promise<CategoryRecord> {
  const updated = mapCategory(
    await apiRequest<unknown>(`/categories/${encodeURIComponent(code)}`, {
      method: 'PATCH',
      body: input,
      auth: true,
    }),
  )
  if (!updated) throw new Error('Sửa danh mục thành công nhưng server không trả dữ liệu.')
  return updated
}

export async function deactivateCategory(code: string): Promise<CategoryRecord> {
  const updated = mapCategory(
    await apiRequest<unknown>(`/categories/${encodeURIComponent(code)}`, {
      method: 'DELETE',
      auth: true,
    }),
  )
  if (!updated) throw new Error('Tắt danh mục thành công nhưng server không trả dữ liệu.')
  return updated
}

export async function reactivateCategory(code: string): Promise<CategoryRecord> {
  const updated = mapCategory(
    await apiRequest<unknown>(`/categories/${encodeURIComponent(code)}/reactivate`, {
      method: 'POST',
      auth: true,
    }),
  )
  if (!updated) throw new Error('Bật danh mục thành công nhưng server không trả dữ liệu.')
  return updated
}

function mapOldestLot(raw: unknown): OldestLot | null {
  const row = asRecord(raw)
  if (!row) return null
  const lotCode = pickString(row.lot_code, row.lotCode)
  if (!lotCode) return null
  return {
    lot_code: lotCode,
    received_at: pickString(row.received_at, row.receivedAt),
    quantity_remaining: pickNumber(row.quantity_remaining, row.quantityRemaining),
  }
}

function mapOtherBins(raw: unknown): OtherBin[] {
  if (!Array.isArray(raw)) return []
  return raw.flatMap((item) => {
    const row = asRecord(item)
    if (!row) return []
    const binLocationId = pickString(row.bin_location_id, row.binLocationId)
    if (!binLocationId) return []
    return [
      {
        bin_location_id: binLocationId,
        bin_code: pickString(row.bin_code, row.binCode),
        ...(row.zone_type === 'reserve' || row.zone_type === 'pick' ? { zone_type: row.zone_type } : {}),
        quantity_on_hand: pickNumber(row.quantity_on_hand, row.quantityOnHand),
        oldest_lot: mapOldestLot(row.oldest_lot),
      },
    ]
  })
}

function mapPickPlan(raw: unknown): PickPlanStep[] {
  if (!Array.isArray(raw)) return []
  return raw.flatMap((item) => {
    const row = asRecord(item)
    if (!row) return []
    const binLocationId = pickString(row.bin_location_id, row.binLocationId)
    const quantity = pickNumber(row.quantity)
    if (!binLocationId || quantity <= 0) return []
    return [
      {
        bin_location_id: binLocationId,
        bin_code: pickString(row.bin_code, row.binCode),
        zone_type: pickString(row.zone_type, row.zoneType) === 'reserve' ? 'reserve' : 'pick',
        quantity,
        quantity_on_hand: pickNumber(row.quantity_on_hand, row.quantityOnHand),
      } satisfies PickPlanStep,
    ]
  })
}

function mapPickedBins(raw: unknown): PickedBin[] {
  if (!Array.isArray(raw)) return []
  return raw.flatMap((item) => {
    const row = asRecord(item)
    if (!row) return []
    const binLocationId = pickString(row.bin_location_id, row.binLocationId)
    if (!binLocationId) return []
    return [
      {
        bin_location_id: binLocationId,
        bin_code: pickString(row.bin_code, row.binCode),
        quantity: pickNumber(row.quantity),
        stock_before: pickNumber(row.stock_before, row.stockBefore),
        stock_after: pickNumber(row.stock_after, row.stockAfter),
      },
    ]
  })
}

function mapOrderAllocations(raw: unknown): OrderAllocation[] {
  if (!Array.isArray(raw)) return []
  return raw.flatMap((item) => {
    const row = asRecord(item)
    if (!row) return []
    const orderId = pickString(row.order_id, row.orderId)
    if (!orderId) return []
    return [
      {
        order_id: orderId,
        platform_order_id: pickString(row.platform_order_id, row.platformOrderId),
        recipient_name: pickString(row.recipient_name, row.recipientName),
        quantity: pickNumber(row.quantity),
      },
    ]
  })
}

function mapPickingListItem(raw: unknown): WarehousePickingListItem | null {
  const row = asRecord(raw)
  const sku = pickString(row?.sku)
  if (!row || !sku) return null
  return {
    sku,
    name: pickString(row.name) || null,
    variation: pickString(row.variation) || null,
    quantity: pickNumber(row.quantity),
    picked_quantity: typeof row.picked_quantity === 'number' ? row.picked_quantity : null,
    short_allowed_quantity:
      typeof row.short_allowed_quantity === 'number'
        ? row.short_allowed_quantity
        : typeof row.shortAllowedQuantity === 'number'
          ? row.shortAllowedQuantity
          : null,
    length_cm: pickNumber(row.length_cm),
    width_cm: pickNumber(row.width_cm),
    height_cm: pickNumber(row.height_cm),
    weight_kg: pickNumber(row.weight_kg),
    is_fragile: row.is_fragile === true,
    zone_code: pickString(row.zone_code),
    bin_code: pickString(row.bin_code),
    pick_sequence: typeof row.pick_sequence === 'number' ? row.pick_sequence : null,
    master_sku: pickString(row.master_sku) || null,
    bin_location_id: pickString(row.bin_location_id) || null,
    other_bins: mapOtherBins(row.other_bins),
    oldest_lot: mapOldestLot(row.oldest_lot),
    order_allocations: mapOrderAllocations(
      row.order_allocations ?? row.orderAllocations,
    ),
    order_group_id: pickString(row.order_group_id, row.orderGroupId) || null,
    pick_plan: mapPickPlan(row.pick_plan ?? row.pickPlan),
    pick_plan_shortfall: pickNumber(row.pick_plan_shortfall, row.pickPlanShortfall),
    picked_bins: mapPickedBins(row.picked_bins ?? row.pickedBins),
  }
}

export async function getWarehousePickingListForGroups(
  warehouseId: string,
  groupIds: string[],
): Promise<WarehousePickingListItem[]> {
  const qs = new URLSearchParams({ group_ids: groupIds.join(',') })
  const res = await apiRequest<unknown>(
    `/warehouse/${encodeURIComponent(warehouseId)}/picking-list?${qs.toString()}`,
    { auth: true },
  )
  if (!Array.isArray(res)) return []
  return res
    .map(mapPickingListItem)
    .filter((row): row is WarehousePickingListItem => row !== null)
}

export async function getWarehousePickingList(
  warehouseId: string,
  groupId: string,
): Promise<WarehousePickingListItem[]> {
  const res = await apiRequest<unknown>(
    `/warehouse/${encodeURIComponent(warehouseId)}/picking-list/${encodeURIComponent(groupId)}`,
    { auth: true },
  )
  if (!Array.isArray(res)) return []
  return res
    .map(mapPickingListItem)
    .filter((row): row is WarehousePickingListItem => row !== null)
}

const WAREHOUSE_ID_STORAGE_KEY = 'optipack.warehouseId'

export function readStoredWarehouseId(): string {
  try {
    return localStorage.getItem(WAREHOUSE_ID_STORAGE_KEY) ?? ''
  } catch {
    return ''
  }
}

export function writeStoredWarehouseId(id: string): void {
  try {
    if (id) localStorage.setItem(WAREHOUSE_ID_STORAGE_KEY, id)
    else localStorage.removeItem(WAREHOUSE_ID_STORAGE_KEY)
  } catch {
    // ignore quota / private mode
  }
}

/** Mở PDF kho (`GET /documents/bin-labels|sku-labels|picking-list|stock-receipt`) ở tab mới. */
export async function openWarehouseDocument(path: string): Promise<void> {
  if (sendToApp({ type: 'optipack:document', path })) return
  // Mở tab ngay trong lượt bấm: chờ tải PDF xong mới mở thì trình duyệt coi là popup tự bật và chặn.
  // Không truyền 'noopener' — khi có cờ đó window.open luôn trả null dù tab đã mở.
  const tab = window.open('', '_blank')
  if (!tab) throw new Error('Trình duyệt đang chặn cửa sổ mới. Cho phép popup rồi in lại.')
  tab.opener = null
  let blob: Blob
  try {
    blob = await apiRequestBlob(path)
  } catch (err) {
    tab.close()
    throw err
  }
  const url = URL.createObjectURL(blob)
  tab.location.href = url
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

export function binLabelsDocumentPath(
  warehouseId: string,
  opts: { zoneId?: string; binId?: string },
): string {
  const qs = new URLSearchParams()
  if (opts.zoneId) qs.set('zone_id', opts.zoneId)
  if (opts.binId) qs.set('bin_ids', opts.binId)
  const query = qs.toString()
  return `/documents/bin-labels/${encodeURIComponent(warehouseId)}${query ? `?${query}` : ''}`
}

export function skuLabelsDocumentPath(codes: string[], copies: number): string {
  const qs = new URLSearchParams()
  qs.set('codes', codes.join(','))
  if (copies > 1) qs.set('copies', String(copies))
  return `/documents/sku-labels?${qs.toString()}`
}

export function pickingListDocumentPath(warehouseId: string, groupId: string): string {
  return `/documents/picking-list/${encodeURIComponent(warehouseId)}/${encodeURIComponent(groupId)}`
}

export function stockReceiptDocumentPath(warehouseId: string, receiptId: string): string {
  return `/documents/stock-receipt/${encodeURIComponent(warehouseId)}/${encodeURIComponent(receiptId)}`
}

/** "Đã kiểm" nhiều phiếu một lần (Store Owner / Admin). */
export async function reviewStockReceipts(warehouseId: string, receiptIds: string[]): Promise<number> {
  const res = asRecord(
    await apiRequest<unknown>(`/warehouse/warehouses/${warehouseId}/receipts/review`, {
      method: 'POST',
      body: { receipt_ids: receiptIds },
      auth: true,
    }),
  )
  return pickNumber(res?.reviewed)
}

/** null = thôi theo dõi bổ sung. */
export async function setAssignmentMinQuantity(
  warehouseId: string,
  assignmentId: string,
  minQuantity: number | null,
): Promise<SkuBinAssignmentRecord> {
  const updated = mapAssignment(
    await apiRequest<unknown>(
      `/warehouse/warehouses/${warehouseId}/sku-bin-assignments/${assignmentId}/min-quantity`,
      { method: 'PATCH', body: { min_quantity: minQuantity }, auth: true },
    ),
  )
  if (!updated) throw new Error('Lưu mức tối thiểu thành công nhưng server không trả dữ liệu.')
  return updated
}

export async function listReplenishmentSuggestions(warehouseId: string): Promise<ReplenishmentSuggestion[]> {
  const res = await apiRequest<unknown>(`/warehouse/warehouses/${warehouseId}/replenishment-suggestions`, {
    auth: true,
  })
  return (Array.isArray(res) ? res : []).flatMap((item) => {
    const row = asRecord(item)
    if (!row) return []
    const reasons = (Array.isArray(row.reasons) ? row.reasons : []).filter(
      (reason): reason is ReplenishmentReason => reason === 'below_min' || reason === 'short_for_orders',
    )
    return [
      {
        assignmentId: pickString(row.assignmentId),
        binLocationId: pickString(row.binLocationId),
        binCode: pickString(row.binCode),
        masterSku: pickString(row.masterSku) || null,
        sellerSku: pickString(row.sellerSku),
        quantityOnHand: pickNumber(row.quantityOnHand),
        minQuantity: typeof row.minQuantity === 'number' ? row.minQuantity : null,
        reasons,
        reservedForOrders: pickNumber(row.reservedForOrders),
        pickOnHand: pickNumber(row.pickOnHand),
        targetQuantity: pickNumber(row.targetQuantity),
        suggestedQuantity: pickNumber(row.suggestedQuantity),
        sources: (Array.isArray(row.sources) ? row.sources : []).flatMap((s) => {
          const source = asRecord(s)
          return source
            ? [
                {
                  assignmentId: pickString(source.assignmentId),
                  binCode: pickString(source.binCode),
                  quantityOnHand: pickNumber(source.quantityOnHand),
                  quantity: pickNumber(source.quantity),
                },
              ]
            : []
        }),
      },
    ]
  })
}

/** Bấm "Bổ sung": BE chuyển từ khu dự trữ lên đầy ô lấy hàng (lô cũ nhất trước). */
export async function confirmReplenishment(warehouseId: string, assignmentId: string): Promise<ReplenishmentResult> {
  const row = asRecord(
    await apiRequest<unknown>(`/warehouse/warehouses/${warehouseId}/replenishment/${assignmentId}/confirm`, {
      method: 'POST',
      auth: true,
    }),
  )
  return {
    binCode: pickString(row?.binCode),
    moved: pickNumber(row?.moved),
    quantityOnHand: pickNumber(row?.quantityOnHand),
    transfers: (Array.isArray(row?.transfers) ? row.transfers : []).flatMap((item) => {
      const transfer = asRecord(item)
      return transfer ? [{ fromBinCode: pickString(transfer.fromBinCode), quantity: pickNumber(transfer.quantity) }] : []
    }),
  }
}

const RESERVE_STATUSES: ReadonlySet<string> = new Set(['out', 'low', 'full', 'ok'])

export async function listReserveStock(warehouseId: string): Promise<ReserveStockRow[]> {
  const res = await apiRequest<unknown>(`/warehouse/warehouses/${warehouseId}/reserve-stock`, { auth: true })
  return (Array.isArray(res) ? res : []).flatMap((item) => {
    const row = asRecord(item)
    if (!row) return []
    const status = pickString(row.status)
    return [
      {
        assignmentId: pickString(row.assignmentId),
        binCode: pickString(row.binCode),
        masterSku: pickString(row.masterSku) || null,
        sellerSku: pickString(row.sellerSku),
        quantityOnHand: pickNumber(row.quantityOnHand),
        maxQuantity: pickNumber(row.maxQuantity),
        freeSpace: pickNumber(row.freeSpace),
        status: RESERVE_STATUSES.has(status) ? (status as ReserveStockStatus) : 'ok',
      },
    ]
  })
}
