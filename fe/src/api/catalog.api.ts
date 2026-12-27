import { apiRequest } from '../lib/api'

function asRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  return value as Record<string, unknown>
}

function pickString(...values: unknown[]): string {
  for (const value of values) {
    if (typeof value === 'string') return value
  }
  return ''
}

function pickNumber(...values: unknown[]): number | null {
  for (const value of values) {
    if (typeof value === 'number' && Number.isFinite(value)) return value
  }
  return null
}

function qs(params: Record<string, string | number | boolean | undefined>): string {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === '') continue
    search.set(key, String(value))
  }
  const text = search.toString()
  return text ? `?${text}` : ''
}

export type ColorRecord = {
  code: string
  name: string
  hex: string
  isActive: boolean
}

export type MasterSkuRecord = {
  masterSku: string
  categoryCode: string
  modelNo: number
  colorCode: string
  size: string
  name: string
  gender: 'nam' | 'nu' | 'unisex' | ''
  weightKg: number | null
  isFragile: boolean
  isActive: boolean
  replacedBy: string | null
  createdBy: string | null
}

export type SkuMappingRecord = {
  id: string
  platform: string
  shopId: string
  sellerSku: string
  masterSku: string
  createdBy: string | null
}

export type UnmappedSellerSku = {
  platform: string
  shop_id: string
  seller_sku: string
}

export type UnpooledStockRow = {
  assignmentId: string
  sellerSku: string
  shopId: string
  platform: string
  quantityOnHand: number
  binLocationId: string
}

export type ProductDimension = {
  lengthCm: number | null
  widthCm: number | null
  heightCm: number | null
  weightKg: number | null
}

export type ProductMasterRow = {
  id: string
  platform: string
  shopId: string
  sellerSku: string
  packagingProfileStatus: 'needs_measurement' | 'ready'
  lengthCm: number | null
  widthCm: number | null
  heightCm: number | null
  weightKg: number | null
  isFragile: boolean
  productCategory: string | null
  /** Loại hàng BE đoán từ tên / mã SKU; null = không đoán được (hoặc BE cũ). */
  detectedCategory: string | null
  /** AOFP-352 — mô hình 3D trong thư viện; null = chưa gắn (chưa đóng gói được). */
  modelId: string | null
  orientationRule: 'any' | 'upright_only' | null
  maxStackLoadKg: number | null
  zipBagCode: string | null
  zipBagFolded: boolean
  canFoldInHalf: boolean
  /** AOFP-763 — có hộp hãng: luôn đóng kiện riêng, bọc thùng ngoài. */
  hasBrandBox: boolean
  /** AOFP-763 — hàng mềm ép được % thể tích (null = không ép); có cạnh sắc / nhô góc. */
  compressiblePct: number | null
  hasSharpEdges: boolean
  /** AOFP-318 — GSM vải (quần áo). null = dùng GSM mặc định theo loại. */
  fabricGsm: number | null
  /** AOFP-318 — chỉ có ở response lưu hồ sơ: cảnh báo không chặn (vd độ dày lệch GSM). */
  warnings: string[]
  /** Kho đặt riêng cho SKU. null = theo loại hàng. */
  outerRequirement: OuterRequirement | null
  /** Giá trị đang áp sau khi xét loại hàng và cờ dễ vỡ. */
  effectiveOuterRequirement: OuterRequirement | null
  suggestedZipBagCode?: string | null
  marketplaceStatus: string | null
  retired: boolean
  /** Các sàn cùng bán hàng này (BE gộp 1 dòng / hàng). Rỗng với BE cũ. */
  platforms?: { id: string; platform: string; shopId?: string; sellerSku?: string }[]
  marketplaceDimension: ProductDimension | null
  profileConfirmedBy: string | null
  profileConfirmedAt: string | null
  lastSyncedAt: string | null
}

export type ConfirmPackagingProfileInput = {
  length_cm: number
  width_cm: number
  /** Quần áo được bỏ trống → BE tính từ GSM. Hàng khác bắt buộc. */
  height_cm?: number
  /** AOFP-318 — GSM vải (20–1500), chỉ quần áo. null = GSM mặc định theo loại. */
  fabric_gsm?: number | null
  weight_kg: number
  is_fragile: boolean
  orientation_rule: 'any' | 'upright_only'
  max_stack_load_kg?: number | null
  product_category: string
  zip_bag_code?: string | null
  zip_bag_folded?: boolean
  can_fold_in_half?: boolean
  outer_requirement?: OuterRequirement | null
  has_brand_box?: boolean
  compressible_pct?: number | null
  has_sharp_edges?: boolean
  /** AOFP-352 — bắt buộc. */
  model_id: string
  /** 07/12 — gửi true sau khi người dùng xác nhận số đo bất thường là đúng. */
  confirm_unusual_size?: boolean
}

export type StockAvailability = {
  stockKey: string
  masterSku: string | null
  onHand: number
  reserved: number
  available: number
}

export type OuterRequirement = 'mailer_ok' | 'box_required'

function outerRequirementOf(value: unknown): OuterRequirement | null {
  return value === 'mailer_ok' || value === 'box_required' ? value : null
}

function mapColor(raw: unknown): ColorRecord | null {
  const row = asRecord(raw)
  if (!row) return null
  const code = pickString(row.code)
  if (!code) return null
  return {
    code,
    name: pickString(row.name),
    hex: pickString(row.hex),
    isActive: row.isActive !== false && row.is_active !== false,
  }
}

function mapMasterSku(raw: unknown): MasterSkuRecord | null {
  const row = asRecord(raw)
  if (!row) return null
  const masterSku = pickString(row.masterSku, row.master_sku)
  if (!masterSku) return null
  const gender = pickString(row.gender)
  return {
    masterSku,
    categoryCode: pickString(row.categoryCode, row.category_code),
    modelNo: pickNumber(row.modelNo, row.model_no) ?? 0,
    colorCode: pickString(row.colorCode, row.color_code),
    size: pickString(row.size),
    name: pickString(row.name),
    gender: gender === 'nam' || gender === 'nu' || gender === 'unisex' ? gender : '',
    weightKg: pickNumber(row.weightKg, row.weight_kg),
    isFragile: row.isFragile === true || row.is_fragile === true,
    isActive: row.isActive !== false && row.is_active !== false,
    replacedBy: pickString(row.replacedBy, row.replaced_by) || null,
    createdBy: pickString(row.createdBy, row.created_by) || null,
  }
}

export function autoActorChip(
  createdBy: string | null | undefined,
  vi: boolean,
): string | null {
  if (!createdBy) return null
  if (createdBy.startsWith('system:auto-create')) {
    return vi ? 'Tự tạo từ SKU website' : 'Auto-created from website SKU'
  }
  if (createdBy.startsWith('system:auto-map')) return vi ? 'Tự nối' : 'Auto-mapped'
  return null
}

function mapMapping(raw: unknown): SkuMappingRecord | null {
  const row = asRecord(raw)
  if (!row) return null
  const id = pickString(row.id, row._id)
  if (!id) return null
  return {
    id,
    platform: pickString(row.platform),
    shopId: pickString(row.shopId, row.shop_id),
    sellerSku: pickString(row.sellerSku, row.seller_sku),
    masterSku: pickString(row.masterSku, row.master_sku),
    createdBy: pickString(row.createdBy, row.created_by) || null,
  }
}

export function previewMasterSku(
  categoryCode: string,
  modelNo: number,
  colorCode: string,
  size: string,
): string {
  if (!categoryCode || !colorCode || !size || modelNo < 1 || modelNo > 999) return ''
  return `${categoryCode}-${String(modelNo).padStart(3, '0')}-${colorCode}-${size}`
}

export async function listColors(includeInactive = false): Promise<ColorRecord[]> {
  const res = await apiRequest<unknown>(
    `/colors${includeInactive ? '?include_inactive=true' : ''}`,
    { auth: true },
  )
  if (!Array.isArray(res)) return []
  return res.map(mapColor).filter((row): row is ColorRecord => row !== null)
}

export async function createColor(input: {
  code: string
  name: string
  hex?: string
}): Promise<ColorRecord> {
  const created = mapColor(
    await apiRequest<unknown>('/colors', { method: 'POST', body: input, auth: true }),
  )
  if (!created) throw new Error('Tạo màu thành công nhưng server không trả mã.')
  return created
}

export async function updateColor(
  code: string,
  input: { name?: string; hex?: string },
): Promise<ColorRecord> {
  const updated = mapColor(
    await apiRequest<unknown>(`/colors/${encodeURIComponent(code)}`, {
      method: 'PATCH',
      body: input,
      auth: true,
    }),
  )
  if (!updated) throw new Error('Sửa màu thành công nhưng server không trả dữ liệu.')
  return updated
}

export async function setColorActive(code: string, active: boolean): Promise<void> {
  await apiRequest<unknown>(
    active
      ? `/colors/${encodeURIComponent(code)}/reactivate`
      : `/colors/${encodeURIComponent(code)}`,
    { method: active ? 'POST' : 'DELETE', auth: true },
  )
}

export async function listMasterSkus(query: {
  search?: string
  includeInactive?: boolean
  page?: number
  limit?: number
}): Promise<{ items: MasterSkuRecord[]; total: number }> {
  const res = await apiRequest<unknown>(
    `/master-skus${qs({
      search: query.search,
      include_inactive: query.includeInactive ? 'true' : undefined,
      page: query.page ?? 1,
      limit: query.limit ?? 50,
    })}`,
    { auth: true },
  )
  const row = asRecord(res)
  const items = Array.isArray(row?.items) ? row.items : []
  return {
    items: items.map(mapMasterSku).filter((item): item is MasterSkuRecord => item !== null),
    total: pickNumber(row?.total) ?? items.length,
  }
}

export async function createMasterSku(input: {
  category_code: string
  model_no: number
  color_code: string
  size: string
  name: string
  gender?: 'nam' | 'nu' | 'unisex'
  weight_kg?: number
  is_fragile?: boolean
}): Promise<MasterSkuRecord> {
  const created = mapMasterSku(
    await apiRequest<unknown>('/master-skus', { method: 'POST', body: input, auth: true }),
  )
  if (!created) throw new Error('Tạo SKU nội bộ thành công nhưng server không trả mã.')
  return created
}

export async function updateMasterSku(
  code: string,
  input: {
    name?: string
    gender?: 'nam' | 'nu' | 'unisex'
    length_cm?: number
    width_cm?: number
    height_cm?: number
    weight_kg?: number
    is_fragile?: boolean
  },
): Promise<MasterSkuRecord> {
  const saved = mapMasterSku(
    await apiRequest<unknown>(`/master-skus/${encodeURIComponent(code)}`, {
      method: 'PATCH',
      body: input,
      auth: true,
    }),
  )
  if (!saved) throw new Error('Sửa SKU nội bộ thành công nhưng server không trả mã.')
  return saved
}

export async function replaceMasterSku(
  code: string,
  // 20/12/2026 — chỉ đổi danh mục / số mẫu; màu, size và SKU đã nối sàn bị BE chặn.
  input: {
    category_code?: string
    model_no?: number
    reason: string
  },
): Promise<{ newSku: string; movedMappings: number }> {
  const res = asRecord(
    await apiRequest<unknown>(`/master-skus/${encodeURIComponent(code)}/replace`, {
      method: 'POST',
      body: input,
      auth: true,
    }),
  )
  const next = mapMasterSku(res?.newSku)
  return {
    newSku: next?.masterSku ?? '',
    movedMappings: pickNumber(res?.movedMappings) ?? 0,
  }
}

export type ReplaceCheck = {
  currentSku: string
  newSku: string
  allowed: boolean
  issues: { code: string; message: string }[]
  mappings: { platform: string; shopId: string; sellerSku: string }[]
}

/** GET replace-check — cùng luật với Thay thế SKU, trả mọi lý do chặn (không ném lỗi nghiệp vụ). */
export async function checkReplaceMasterSku(
  code: string,
  input: { category_code?: string; model_no?: number },
  signal?: AbortSignal,
): Promise<ReplaceCheck> {
  const res = asRecord(
    await apiRequest<unknown>(
      `/master-skus/${encodeURIComponent(code)}/replace-check${qs({ category_code: input.category_code, model_no: input.model_no })}`,
      { auth: true, signal },
    ),
  )
  const issues = Array.isArray(res?.issues) ? res.issues : []
  const mappings = Array.isArray(res?.mappings) ? res.mappings : []
  return {
    currentSku: pickString(res?.currentSku),
    newSku: pickString(res?.newSku),
    allowed: res?.allowed === true,
    issues: issues.map((row) => {
      const item = asRecord(row)
      return { code: pickString(item?.code), message: pickString(item?.message) }
    }),
    mappings: mappings.map((row) => {
      const item = asRecord(row)
      return { platform: pickString(item?.platform), shopId: pickString(item?.shopId), sellerSku: pickString(item?.sellerSku) }
    }),
  }
}

export async function purgeMasterSku(code: string): Promise<void> {
  await apiRequest<unknown>(`/master-skus/${encodeURIComponent(code)}/permanent`, {
    method: 'DELETE',
    auth: true,
  })
}

export async function setMasterSkuActive(code: string, active: boolean): Promise<void> {
  await apiRequest<unknown>(
    active
      ? `/master-skus/${encodeURIComponent(code)}/reactivate`
      : `/master-skus/${encodeURIComponent(code)}`,
    { method: active ? 'POST' : 'DELETE', auth: true },
  )
}

export async function listSkuMappings(code: string): Promise<SkuMappingRecord[]> {
  const res = await apiRequest<unknown>(
    `/master-skus/${encodeURIComponent(code)}/mappings`,
    { auth: true },
  )
  if (!Array.isArray(res)) return []
  return res.map(mapMapping).filter((row): row is SkuMappingRecord => row !== null)
}

export async function createSkuMapping(
  code: string,
  input: { platform: string; shop_id: string; seller_sku: string },
): Promise<void> {
  await apiRequest<unknown>(`/master-skus/${encodeURIComponent(code)}/mappings`, {
    method: 'POST',
    body: input,
    auth: true,
  })
}

export async function deleteSkuMapping(id: string): Promise<void> {
  await apiRequest<unknown>(`/master-skus/mappings/${id}`, {
    method: 'DELETE',
    auth: true,
  })
}

export async function listUnmappedSellerSkus(): Promise<UnmappedSellerSku[]> {
  const res = await apiRequest<unknown>('/master-skus/unmapped-seller-skus', { auth: true })
  if (!Array.isArray(res)) return []
  return res.flatMap((raw) => {
    const row = asRecord(raw)
    if (!row) return []
    const seller_sku = pickString(row.seller_sku, row.sellerSku)
    const shop_id = pickString(row.shop_id, row.shopId)
    const platform = pickString(row.platform)
    if (!seller_sku || !shop_id || !platform) return []
    return [{ platform, shop_id, seller_sku }]
  })
}

export async function listUnpooledStock(): Promise<{
  notMapped: UnpooledStockRow[]
  mappedNotSynced: UnpooledStockRow[]
}> {
  const res = asRecord(await apiRequest<unknown>('/master-skus/unpooled-stock', { auth: true }))
  const mapRows = (value: unknown): UnpooledStockRow[] => {
    if (!Array.isArray(value)) return []
    return value.flatMap((raw) => {
      const row = asRecord(raw)
      if (!row) return []
      return [
        {
          assignmentId: pickString(row.assignmentId, row.assignment_id),
          sellerSku: pickString(row.sellerSku, row.seller_sku),
          shopId: pickString(row.shopId, row.shop_id),
          platform: pickString(row.platform),
          quantityOnHand: pickNumber(row.quantityOnHand, row.quantity_on_hand) ?? 0,
          binLocationId: pickString(row.binLocationId, row.bin_location_id),
        },
      ]
    })
  }
  return {
    notMapped: mapRows(res?.notMapped),
    mappedNotSynced: mapRows(res?.mappedNotSynced),
  }
}

export async function syncPooledStock(): Promise<{
  mappings: number
  tagged: number
  merged: number
}> {
  const res = asRecord(
    await apiRequest<unknown>('/master-skus/sync-stock', { method: 'POST', auth: true }),
  )
  return {
    mappings: pickNumber(res?.mappings) ?? 0,
    tagged: pickNumber(res?.tagged) ?? 0,
    merged: pickNumber(res?.merged) ?? 0,
  }
}

export async function syncProductCatalog(input: {
  shopId?: string
  platform?: string
  full?: boolean
} = {}): Promise<Array<{ ok: boolean; platform: string; shopId: string; synced: number; products: number; error: string }>> {
  const res = asRecord(
    await apiRequest<unknown>(
      `/product-master/sync${qs({
        shop_id: input.shopId,
        platform: input.shopId ? input.platform : undefined,
        full: input.full ? 'true' : undefined,
      })}`,
      { method: 'POST', auth: true, timeoutMs: 120_000 },
    ),
  )
  const results = Array.isArray(res?.results) ? res.results : []
  return results.flatMap((raw) => {
    const row = asRecord(raw)
    if (!row) return []
    return [
      {
        ok: row.ok === true,
        platform: pickString(row.platform),
        shopId: pickString(row.shopId, row.shop_id),
        synced: pickNumber(row.synced) ?? 0,
        products: pickNumber(row.products) ?? 0,
        error: pickString(row.error),
      },
    ]
  })
}

function mapDimension(raw: unknown): ProductDimension | null {
  const row = asRecord(raw)
  if (!row) return null
  const lengthCm = pickNumber(row.lengthCm, row.package_length_cm)
  const widthCm = pickNumber(row.widthCm, row.package_width_cm)
  const heightCm = pickNumber(row.heightCm, row.package_height_cm)
  const weightKg = pickNumber(row.weightKg, row.package_weight_kg)
  if (lengthCm == null && widthCm == null && heightCm == null && weightKg == null) {
    return null
  }
  return { lengthCm, widthCm, heightCm, weightKg }
}

function mapProductMaster(raw: unknown): ProductMasterRow | null {
  const row = asRecord(raw)
  if (!row) return null
  const id = pickString(row.id)
  const sellerSku = pickString(row.sellerSku, row.seller_sku)
  if (!id || !sellerSku) return null
  const dimension = asRecord(row.dimension)
  const status = pickString(row.packagingProfileStatus, row.packaging_profile_status)
  const orientation = pickString(row.orientationRule, row.orientation_rule)
  return {
    id,
    platform: pickString(row.platform),
    shopId: pickString(row.shopId, row.shop_id),
    sellerSku,
    packagingProfileStatus: status === 'ready' ? 'ready' : 'needs_measurement',
    lengthCm: pickNumber(dimension?.lengthCm, dimension?.package_length_cm, row.lengthCm),
    widthCm: pickNumber(dimension?.widthCm, dimension?.package_width_cm, row.widthCm),
    heightCm: pickNumber(dimension?.heightCm, dimension?.package_height_cm, row.heightCm),
    weightKg: pickNumber(dimension?.weightKg, dimension?.package_weight_kg, row.weightKg),
    isFragile: row.isFragile === true || row.is_fragile === true,
    productCategory: pickString(row.productCategory, row.product_category) || null,
    detectedCategory: pickString(row.detectedCategory) || null,
    modelId: pickString(row.modelId, row.model_id) || null,
    orientationRule: orientation === 'upright_only' || orientation === 'any' ? orientation : null,
    maxStackLoadKg: pickNumber(row.maxStackLoadKg, row.max_stack_load_kg),
    zipBagCode: pickString(row.zipBagCode, row.zip_bag_code) || null,
    zipBagFolded: row.zipBagFolded === true || row.zip_bag_folded === true,
    canFoldInHalf: row.canFoldInHalf === true || row.can_fold_in_half === true,
    hasBrandBox: row.hasBrandBox === true || row.has_brand_box === true,
    compressiblePct: pickNumber(row.compressiblePct, row.compressible_pct),
    hasSharpEdges: row.hasSharpEdges === true || row.has_sharp_edges === true,
    fabricGsm: pickNumber(row.fabricGsm, row.fabric_gsm),
    warnings: Array.isArray(row.warnings)
      ? row.warnings.filter((w): w is string => typeof w === 'string')
      : [],
    outerRequirement: outerRequirementOf(row.outerRequirement ?? row.outer_requirement),
    effectiveOuterRequirement: outerRequirementOf(row.effectiveOuterRequirement),
    suggestedZipBagCode: pickString(row.suggestedZipBagCode, row.suggested_zip_bag_code) || null,
    marketplaceStatus:
      pickString(row.marketplaceStatus, row.marketplace_status) || null,
    retired: row.retired === true,
    platforms: Array.isArray(row.platforms)
      ? row.platforms.flatMap((entry) => {
          const item = asRecord(entry)
          const platformId = pickString(item?.id)
          const platform = pickString(item?.platform)
          const shopId = pickString(item?.shopId, item?.shop_id) || undefined
          const sellerSku = pickString(item?.sellerSku, item?.seller_sku) || undefined
          return platformId && platform ? [{ id: platformId, platform, shopId, sellerSku }] : []
        })
      : [],
    marketplaceDimension: mapDimension(
      row.marketplaceDimension ?? row.marketplace_dimension,
    ),
    profileConfirmedBy:
      pickString(row.profileConfirmedBy, row.profile_confirmed_by) || null,
    profileConfirmedAt:
      pickString(row.profileConfirmedAt, row.profile_confirmed_at) || null,
    lastSyncedAt: pickString(row.lastSyncedAt, row.last_synced_at) || null,
  }
}

function unwrapProductList(res: unknown): unknown[] {
  if (Array.isArray(res)) return res
  const row = asRecord(res)
  if (Array.isArray(row?.items)) return row.items
  return []
}

export async function listProductMaster(query: {
  shopId?: string
  search?: string
  status?: 'needs_measurement' | 'ready'
  includeRetired?: boolean
}): Promise<{ items: ProductMasterRow[]; total: number }> {
  const res = await apiRequest<unknown>(
    `/product-master${qs({
      shop_id: query.shopId,
      search: query.search,
      status: query.status,
      include_retired: query.includeRetired ? true : undefined,
    })}`,
    { auth: true },
  )
  const items = unwrapProductList(res).flatMap((raw) => {
    const row = mapProductMaster(raw)
    return row ? [row] : []
  })
  return { total: items.length, items }
}

export async function getProductMaster(id: string): Promise<ProductMasterRow> {
  const res = await apiRequest<unknown>(`/product-master/${encodeURIComponent(id)}`, {
    auth: true,
  })
  const row = mapProductMaster(asRecord(res)?.data ?? res)
  if (!row) throw new Error('SKU sàn không hợp lệ.')
  return row
}

export async function listAllProductMaster(): Promise<ProductMasterRow[]> {
  const listed = await listProductMaster({})
  return listed.items
}

export type PackageFit = {
  /** Độ dày hệ thống dùng; null = hàng này phải đo. */
  heightCm: number | null
  /** Khác null = số nhập là cỡ trải phẳng; lưu theo cỡ đã gấp này. */
  folded: { lengthCm: number; widthCm: number } | null
  /** Túi zip vừa gói, nhỏ nhất đứng đầu. */
  zipBags: { code: string; widthCm: number; lengthCm: number }[]
}

export type SuggestedProfile = {
  /** SKU đã đo được lấy làm mẫu; null = khuôn gấp chuẩn của loại. */
  fromSku: string | null
  lengthCm: number | null
  widthCm: number | null
  heightCm: number | null
  weightKg: number | null
  fabricGsm: number | null
  isFragile: boolean
  orientationRule: 'any' | 'upright_only'
  maxStackLoadKg: number | null
  canFoldInHalf: boolean
  outerRequirement: OuterRequirement | null
}

/** Hồ sơ điền sẵn cho SKU chưa đo, lấy từ SKU đã đo cùng mẫu — BE không lưu gì. */
export async function getProfileSuggestion(id: string, productCategory: string): Promise<SuggestedProfile | null> {
  const res = await apiRequest<{ suggestion: SuggestedProfile | null }>(
    `/product-master/${encodeURIComponent(id)}/profile-suggestion${qs({ product_category: productCategory })}`,
    { auth: true },
  )
  return res.suggestion
}

/** Độ dày và túi zip theo số đo đang gõ — BE tính, không lưu gì. */
export async function getPackageFit(query: {
  product_category: string
  length_cm: number
  width_cm: number
  height_cm?: number
  fabric_gsm?: number
}): Promise<PackageFit> {
  return apiRequest<PackageFit>(`/product-master/package-fit${qs(query)}`, { auth: true })
}

export async function confirmPackagingProfile(
  id: string,
  input: ConfirmPackagingProfileInput,
): Promise<ProductMasterRow> {
  const saved = mapProductMaster(
    await apiRequest<unknown>(`/product-master/${encodeURIComponent(id)}/packaging-profile`, {
      method: 'PUT',
      body: input,
      auth: true,
    }),
  )
  if (!saved) throw new Error('Đã lưu hồ sơ nhưng server không trả SKU.')
  return saved
}

export async function retireProductMaster(id: string, retired: boolean, onlyThis = false): Promise<void> {
  await apiRequest<unknown>(`/product-master/${encodeURIComponent(id)}/retire`, {
    method: 'PATCH',
    body: { retired, ...(onlyThis ? { only_this: true } : {}) },
    auth: true,
  })
}

export async function lookupStockAvailability(input: {
  platform: string
  shop_id: string
  seller_sku: string
}): Promise<StockAvailability> {
  const res = asRecord(
    await apiRequest<unknown>(
      `/stock-availability${qs({
        platform: input.platform,
        shop_id: input.shop_id,
        seller_sku: input.seller_sku,
      })}`,
      { auth: true },
    ),
  )
  return {
    stockKey: pickString(res?.stockKey, res?.stock_key),
    masterSku: pickString(res?.masterSku, res?.master_sku) || null,
    onHand: pickNumber(res?.onHand, res?.on_hand) ?? 0,
    reserved: pickNumber(res?.reserved) ?? 0,
    available: pickNumber(res?.available) ?? 0,
  }
}
