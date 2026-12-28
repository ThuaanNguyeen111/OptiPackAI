import type { OcrStatus } from '../api/receipt-evidence.api'
import type { UnitCostView } from '../lib/unit-cost'
/** Khớp response camelCase từ `warehouse.controller.ts`. */

export type WarehouseRecord = {
  id: string
  warehouseCode: string
  warehouseName: string
  address: string
  isActive: boolean
  /** Kho tạo trước 09/12/2026 chưa có tỉnh/quận: null. */
  provinceCode: string | null
  districtCode: string | null
  /** Số nhà, đường, phường đã gõ; `address` là bản đầy đủ BE ghép thêm quận + tỉnh. */
  streetAddress: string | null
}

export type VnProvinceOption = { code: string; name: string; fullName: string; abbr: string }
export type VnDistrictOption = { code: string; fullName: string }

export type WarehouseZoneRecord = {
  id: string
  warehouseId: string
  zoneCode: string
  zoneName: string
  description: string
  isActive: boolean
  /** `reserve` = khu dự trữ; còn lại là khu lấy hàng. */
  zoneType?: ZoneType
}

export type ZoneType = 'pick' | 'reserve'

/** `below_min` = tồn ô ≤ mức tối thiểu; `short_for_orders` = kệ lấy hàng ít hơn số đang giữ cho đơn. */
export type ReplenishmentReason = 'below_min' | 'short_for_orders'

export type ReplenishmentSuggestion = {
  assignmentId: string
  binLocationId: string
  binCode: string
  masterSku: string | null
  sellerSku: string
  quantityOnHand: number
  /** null = ô chưa đặt mức, chỉ vào danh sách vì thiếu cho đơn. */
  minQuantity: number | null
  reasons: ReplenishmentReason[]
  reservedForOrders: number
  pickOnHand: number
  targetQuantity: number
  /** 0 = khu dự trữ hết mã này, phải nhập từ nhà cung cấp. */
  suggestedQuantity: number
  sources: { assignmentId: string; binCode: string; quantityOnHand: number; quantity: number }[]
}

export type ReplenishmentResult = {
  binCode: string
  moved: number
  quantityOnHand: number
  transfers: { fromBinCode: string; quantity: number }[]
}

/** `out` hết, `low` dưới 5, `full` đủ tối đa, `ok` còn hàng. */
export type ReserveStockStatus = 'out' | 'low' | 'full' | 'ok'

export type ReserveStockRow = {
  assignmentId: string
  binCode: string
  masterSku: string | null
  sellerSku: string
  quantityOnHand: number
  maxQuantity: number
  freeSpace: number
  status: ReserveStockStatus
}

export type BinDesignation = {
  categoryCode: string | null
  size: string | null
  colorCode: string | null
}

/** Tình trạng chứa hàng của một ô. BE tính trên tổng tồn mọi SKU trong ô. */
export type BinOccupancy = 'empty' | 'in_use' | 'full'

export type BinLocationRecord = {
  id: string
  warehouseId: string
  zoneId: string
  binCode: string
  aisle: string
  rack: number
  level: number
  isActive: boolean
  layoutVersion: 1 | 2
  side: 'T' | 'P' | null
  cell: number | null
  capacity: number | null
  designated: BinDesignation | null
  pickSequence: number | null
  /** Số SKU đang gán. Thiếu khi BE chưa trả field này. */
  assignedSkuCount?: number
  /** Tổng tồn mọi SKU trong ô. */
  quantityOnHandTotal?: number
  occupancy?: BinOccupancy
}

export type SkuBinAssignmentRecord = {
  /** Mức tối thiểu của ô lấy hàng; null = không theo dõi bổ sung. */
  minQuantity?: number | null
  id: string
  warehouseId: string
  platform: string
  shopId: string
  sellerSku: string
  binLocationId: string
  quantityOnHand: number
  masterSku: string | null
  binCode?: string
  productName?: string | null
}

/** `GET /warehouse/sku-bin-assignments/unassigned` — BE trả snake_case. */
export type UnassignedSku = {
  platform: string
  shop_id: string
  seller_sku: string
}

/** `GET /warehouse/:warehouseId/picking-list/:groupId` — giữ snake_case (PackableItem). */
export type OrderAllocation = {
  order_id: string
  platform_order_id: string
  recipient_name: string
  quantity: number
}

export type WarehousePickingListItem = {
  sku: string
  /** AOFP-848 — tên và phân loại hàng lấy từ đơn; BE cũ không trả. */
  name?: string | null
  variation?: string | null
  quantity: number
  /** AOFP-327 — số đã quét trong lượt lấy hiện tại (server); null = BE cũ chưa trả. */
  picked_quantity?: number | null
  /** AOFP-563 — số khách đã đồng ý thiếu trên dòng này. */
  short_allowed_quantity?: number | null
  length_cm: number
  width_cm: number
  height_cm: number
  weight_kg: number
  is_fragile: boolean
  zone_code: string
  bin_code: string
  pick_sequence: number | null
  master_sku: string | null
  bin_location_id: string | null
  other_bins: OtherBin[]
  oldest_lot: OldestLot | null
  order_allocations: OrderAllocation[]
  /** Chỉ có khi lấy chung nhiều nhóm (`?group_ids=`). */
  order_group_id?: string | null
  /** 21/12/2026 — số còn phải lấy chia theo ô, đúng thứ tự nên đi (khu lấy hàng trước, rồi dự trữ). */
  pick_plan: PickPlanStep[]
  /** 21/12/2026 — phần còn thiếu mà các ô trong kho không đủ. */
  pick_plan_shortfall: number
  /** 23/12/2026 — ô đã lấy trong lượt này: tồn ô trước và sau khi lấy. Rỗng khi chưa lấy / BE cũ. */
  picked_bins: PickedBin[]
}

export type PickedBin = {
  bin_location_id: string
  bin_code: string
  quantity: number
  stock_before: number
  stock_after: number
}

export type PickPlanStep = {
  bin_location_id: string
  bin_code: string
  zone_type: 'pick' | 'reserve'
  quantity: number
  quantity_on_hand: number
}

/** Lô cũ nhất còn hàng trên ô — picking list trừ lô này trước. */
export type OldestLot = {
  lot_code: string
  received_at: string
  quantity_remaining: number
}

export type OtherBin = {
  bin_location_id: string
  bin_code: string
  /** 23/12/2026 — BE cũ không trả. */
  zone_type?: 'pick' | 'reserve'
  quantity_on_hand: number
  oldest_lot: OldestLot | null
}

export type CreateWarehouseInput = {
  /** Mã đã xem trước; bỏ trống thì BE tự sinh. */
  warehouse_code?: string
  warehouse_name: string
  province_code: string
  district_code: string
  /** Số nhà, đường, phường. */
  address: string
}

export type CreateZoneInput = {
  zone_code: string
  zone_name: string
  description?: string
  zone_type?: ZoneType
}

export type AssignSkuInput = {
  platform: string
  shop_id: string
  seller_sku: string
  bin_location_id: string
  initial_quantity?: number
  /** Bắt buộc khi `initial_quantity` > 0. */
  unit_cost_vnd?: number
  force?: boolean
  /** Xác nhận SKU đã nằm ở ô khác trong cùng kho (WH_SKU_IN_OTHER_BIN). */
  confirm_other_bin?: boolean
}

export type UpdateWarehouseInput = {
  warehouse_name?: string
  address?: string
  /** Gửi cả tỉnh và quận cùng lúc. */
  province_code?: string
  district_code?: string
}

export type UpdateZoneInput = {
  zone_name?: string
  description?: string
  zone_type?: ZoneType
}

export type CreateRackInput = {
  aisle: string
  side: 'T' | 'P'
  bay: number
  category_code: string
  tiers: Array<{ tier: number; size: string }>
  cells_per_tier: number
  cell_colors?: string[]
  capacity_per_cell?: number
}

export type TransferStockInput = {
  to_bin_location_id: string
  quantity: number
  force?: boolean
  note?: string
  /** Mã thao tác chống ghi trùng khi gửi lại. */
  client_event_id?: string
}

/** PATCH gán nhầm — dời cả dòng, không nhập số lượng. */
export type MoveAssignmentInput = {
  to_bin_location_id: string
  force?: boolean
  note?: string
}

export type PurgeResult = {
  warehouses: number
  zones: number
  bins: number
  assignments: number
}

export type PurgeRackQuery = {
  aisle: string
  side?: 'T' | 'P'
  bay?: number
}

export type StockMovementLot = UnitCostView & {
  lotId: string
  lotCode: string
  receivedAt: string
  quantity: number
}

export type InventoryMovementRecord = {
  id: string
  type: string
  masterSku: string | null
  delta: number
  quantityBefore: number
  quantityAfter: number
  reasonCode: string | null
  note: string | null
  refType: string | null
  refId: string | null
  actorId: string | null
  createdAt: string
  lots: StockMovementLot[]
}

export type StockLotRecord = UnitCostView & {
  id: string
  assignmentId: string
  binLocationId: string
  platform: string
  shopId: string
  sellerSku: string
  masterSku: string | null
  lotCode: string
  receivedAt: string
  quantityReceived: number
  quantityRemaining: number
  source: string
  receiptId: string | null
  /** Chỉ Admin và Chủ cửa hàng nhận được. */
  costHistory?: LotCostChange[]
}

export type LotCostChange = {
  fromVnd: number | null
  toVnd: number | null
  reason: string
  /** Lô hàng hoàn đổi giá theo lô gốc, không ai sửa trực tiếp. */
  followsSourceLot: boolean
  at: string
}

export type StockReceiptLine = UnitCostView & {
  assignmentId: string
  binLocationId: string
  lotId: string
  platform: string
  shopId: string
  sellerSku: string
  masterSku: string | null
  quantity: number
  /** Giá của lần nhập trước, khi người lưu đã xác nhận giá khác. Chỉ Admin và Chủ cửa hàng nhận. */
  previousUnitCostVnd?: number | null
}

/** Một mức giá nhập trong ô; `unitCostVnd` null = các lô chưa có giá. */
export type BinCostLevel = {
  unitCostVnd: number | null
  quantity: number
  lotCount: number
  /** Ngày nhập sớm nhất của mức giá này. */
  receivedFrom: string
  estimated: boolean
  /** Có lô cũ nhất trong ô: đơn kế tiếp lấy ở đây. */
  shipsNext: boolean
}

/** Giá nhập gộp theo dòng tồn (một mã trong một ô), mức giá có lô cũ nhất đứng đầu. */
export type BinCostRecord = {
  assignmentId: string
  binLocationId: string
  lotCount: number
  totalValueVnd: number
  /** Số cái chưa có giá, không nằm trong `totalValueVnd`. */
  missingCostQuantity: number
  levels: BinCostLevel[]
}

export type StockReceiptRecord = {
  id: string
  receiptCode: string
  warehouseId: string
  lotCode: string
  receivedAt: string
  supplier: string | null
  note: string | null
  totalQuantity: number
  createdBy: string
  createdAt: string
  lines: StockReceiptLine[]
  // 11/11/2026 — ảnh phiếu NCC + đối chiếu số AI đọc trên phiếu
  documentPhotoUrls: string[]
  /** AOFP-311: ảnh phiếu rất giống ảnh đã dùng cho lần nhập trước. */
  photoSuspect: boolean
  ocrStatus: OcrStatus
  ocrChecks: {
    lineIndex: number
    label: string
    ocrText: string
    ocrQuantity: number
    quantity: number
    mismatchReason: string | null
    /** Mã in trên phiếu khác SKU đã nhập. */
    codeMismatch?: boolean
  }[]
  supplierDocumentNo?: string | null
  ocrPartialReason?: string | null
  /** Dòng trên phiếu NCC không gắn dòng nhập nào (đã kèm chữ đọc được). */
  ocrExtraLines?: { text: string; quantity: number }[]
  noPhotoReason?: string | null
  backdateReason?: string | null
  warnings?: string[]
  overCapacityBins?: string[]
  aiUnverified?: boolean
  documentNoMismatchReason?: string | null
  reviewedAt?: string | null
  /** Phiếu đã huỷ: tồn của phiếu đã trừ. */
  status?: 'active' | 'cancelled' | 'rejected'
  cancelledAt?: string | null
  cancelReason?: string | null
  /** Admin / Chủ cửa hàng yêu cầu chụp lại ảnh phiếu. */
  retakeRequestedAt?: string | null
  retakeNote?: string | null
  retakeSubmittedAt?: string | null
  previousPhotoUrls?: string[]
}

/** `GET .../receipts/:id/actions`: nút nào được hiện cho phiếu. */
export type ReceiptActions = {
  canApprove: boolean
  canRequestRetake: boolean
  /** false khi đã có hàng của phiếu rời ô (`unitsOut` > 0). */
  canCancel: boolean
  unitsOut: number
}

export type CreateStockReceiptInput = ReceiptEvidenceHeader & {
  received_at?: string
  backdate_reason_code?: string
  backdate_reason_note?: string
  lot_code?: string
  supplier?: string
  supplier_document_no?: string
  document_no_mismatch_reason_code?: string
  document_no_mismatch_reason_note?: string
  ocr_attempt_id?: string
  confirm_new_stock?: boolean
  note?: string
  force?: boolean
  /** Giá đúng dù khác lần nhập trước (sau lỗi 409 WH_UNIT_COST_CHANGED). */
  confirm_cost_change?: boolean
  ai_misread?: boolean // 11/12: nhận theo số đếm tay khi lệch số AI đọc
  ai_misread_note?: string
  client_event_id?: string // AOFP-328 — gửi lại cùng mã → BE trả phiếu cũ
  lines: {
    assignment_id?: string
    bin_location_id?: string
    platform?: string
    shop_id?: string
    seller_sku?: string
    quantity: number
    /** Giá nhập 1 cái (đồng), BE bắt buộc. Cùng một mã trên phiếu chỉ có một giá. */
    unit_cost_vnd: number
    ocr_line_index?: number
    keep_extra_in_bin?: boolean
    assign_if_missing?: boolean
    confirm_other_bin?: boolean
  }[]
}

/** Body POST .../receipts/reject — từ chối cả lô, không cộng tồn. */
export type RejectStockReceiptInput = ReceiptEvidenceHeader & {
  ocr_attempt_id?: string
  supplier: string
  supplier_document_no: string
  lot_code?: string
  reason_code: string
  reason_note?: string
  /** Bằng chứng số đếm từng dòng — khớp RejectedReceiptLineDto (BE whitelist, gửi field khác sẽ bị 400). */
  lines?: { label: string; quantity: number; ocr_line_index?: number }[]
  client_event_id?: string
}

export type PutawayAllocation = {
  binLocationId: string
  binCode: string
  assignmentId: string | null
  currentQuantity: number
  capacity: number | null
  quantity: number
  inReserve: boolean
}

export type PutawaySuggestion = {
  shortfall: number
  allocations: PutawayAllocation[]
  /** Phần thiếu chỗ do Khu lưu trữ đã chạm giới hạn mỗi mã (không phải do hết ô). */
  reserveCapped: number
  reserveLimit: number
  reserveHeld: number
}

/** Phần phiếu NCC ở đầu body phiếu nhập (dòng phiếu mang `ocr_line_index` / `mismatch_reason_code`). */
type ReceiptEvidenceHeader = {
  document_photo_urls: string[]
  ocr_scan_id?: string
}

export type CategoryRecord = {
  code: string
  name: string
  parentCode: string | null
  level: number
  sizeScale: string[]
  /** false = hàng cứng, BE từ chối xếp vượt sức chứa dù gửi force. Thiếu field = được vượt. */
  allowOverCapacity: boolean
  isActive: boolean
  children?: CategoryRecord[]
}

export const WAREHOUSE_ERROR_MESSAGES: Record<string, string> = {
  WH_WAREHOUSE_NOT_FOUND: 'Không tìm thấy kho.',
  WH_ZONE_NOT_FOUND: 'Không tìm thấy khu trong kho.',
  WH_INVALID_BIN_RANGE: 'Khoảng kệ/tầng không hợp lệ (from phải ≤ to).',
  WH_WAREHOUSE_CODE_IN_USE: 'Mã kho đã tồn tại. Kho cũ vẫn còn trong hệ thống — tải lại trang nếu không thấy.',
  WH_ZONE_CODE_IN_USE: 'Mã khu đã tồn tại trong kho này.',
  WH_HAS_STOCK: 'Còn hàng — chuyển hết hàng đi trước khi tắt hoặc xoá hẳn.',
  WH_HAS_HISTORY: 'Đã có lịch sử nhập–xuất. Chỉ tắt được, không xoá hẳn.',
  WH_INVALID_RACK_LAYOUT: 'Dãy có cả hai bên — chọn bên (T/P) khi xoá một kệ.',
  WH_SAME_BIN: 'Ô đích trùng ô hiện tại.',
  WH_WAREHOUSE_INACTIVE: 'Kho đang tắt. Kích hoạt lại kho trước.',
  WH_ZONE_INACTIVE: 'Khu đang tắt. Kích hoạt lại khu trước.',
  WH_BIN_INACTIVE: 'Kệ đang tắt.',
  WH_BIN_NOT_FOUND: 'Không tìm thấy kệ.',
  WH_BIN_NOT_IN_WAREHOUSE: 'Kệ không thuộc kho đang thao tác.',
  WH_BIN_OVER_CAPACITY: 'Vượt sức chứa ô. Xác nhận để vẫn xếp.',
  WH_BIN_OVER_CAPACITY_HARD: 'Hàng cứng không xếp vượt sức chứa. Nhập phần còn chỗ, phần còn lại sang ô khác.',
  WH_BIN_HAS_OTHER_SKU: 'Ô này đang chứa mã khác. Mỗi ô chỉ chứa 1 mã — chọn ô trống.',
  WH_RESERVE_LIMIT: 'Khu lưu trữ mã này không còn đủ chỗ. Giảm phần dư trên ô lấy hàng rồi lưu.',
  WH_CLIENT_EVENT_REUSED:
    'Mã thao tác này đã dùng cho một thao tác khác. Hãy đóng form, mở lại rồi thực hiện lại.',
  WH_BIN_HAS_STOCK_DESIGNATION: 'Ô còn hàng — không đổi danh mục/size/màu.',
  WH_STOCK_CHANGED: 'Tồn vừa đổi. Tải lại rồi đếm lại.',
  WH_INSUFFICIENT_STOCK: 'Ô nguồn không đủ hàng để chuyển.',
  WH_ASSIGNMENT_HAS_STOCK: 'Còn hàng — không bỏ gán được.',
  WH_NOTE_REQUIRED: 'Lý do «Khác» bắt buộc ghi chú.',
  WH_NOTHING_TO_UPDATE: 'Chưa có gì để sửa.',
  WH_ZONE_LEGACY_FORMAT: 'Kệ chuẩn mới chỉ tạo trong khu KA–KZ.',
  WH_ZONE_V2_USE_RACKS: 'Khu chuẩn mới dùng «Tạo kệ», không dùng sinh kệ cũ.',
  CAT_NOT_FOUND: 'Không tìm thấy danh mục.',
  CAT_CODE_IN_USE: 'Mã danh mục đã tồn tại.',
  CAT_PARENT_NOT_FOUND: 'Không tìm thấy nhóm cha.',
  CAT_PARENT_NOT_LEVEL_1: 'Loại chỉ gắn vào nhóm cấp 1.',
  CAT_PARENT_INACTIVE: 'Nhóm cha đang tắt. Bật nhóm trước.',
  CAT_SIZE_SCALE_REQUIRED: 'Loại cấp 2 phải có thang size.',
  CAT_SIZE_SCALE_NOT_ALLOWED: 'Nhóm cấp 1 không có thang size.',
  CAT_SIZE_IN_USE: 'Size này đang được kệ dùng. Đổi đăng ký các ô trước khi bỏ size.',
  CAT_HAS_ACTIVE_CHILDREN: 'Còn loại đang bật trong nhóm này.',
  CAT_IN_USE: 'Kệ đang đăng ký danh mục này. Tắt kệ hoặc đổi đăng ký trước.',
  CAT_INACTIVE: 'Danh mục đang tắt.',
  CAT_NOT_LEVEL_2: 'Kệ chỉ gắn danh mục cấp 2.',
  CAT_NOTHING_TO_UPDATE: 'Chưa có gì để sửa.',
  MSKU_NOT_FOUND: 'Không tìm thấy SKU nội bộ.',
  MSKU_ALREADY_EXISTS: 'SKU nội bộ này đã tồn tại.',
  MSKU_INACTIVE: 'SKU nội bộ đang tắt.',
  MSKU_SIZE_NOT_IN_SCALE: 'Size không thuộc thang size của danh mục.',
  MSKU_NOTHING_TO_UPDATE: 'Chưa có gì để sửa trên SKU nội bộ.',
  MSKU_HAS_MAPPINGS: 'Còn SKU sàn đang nối — bỏ nối trước khi tắt hoặc xoá hẳn.',
  MSKU_HAS_STOCK: 'SKU còn nằm trên ô. Bỏ gán hoặc chuyển hết hàng trước khi xoá hẳn.',
  MSKU_HAS_HISTORY: 'SKU đã có nhập–xuất. Chỉ tắt hoặc thay thế được, không xoá hẳn.',
  MSKU_REPLACE_SAME: 'Thay thế phải đổi danh mục hoặc số mẫu.',
  MSKU_REPLACE_HAS_MAPPINGS: 'SKU đang nối SKU sàn — mã đã nối sàn không đổi được.',
  MSKU_REPLACE_COLOR_SIZE_LOCKED: 'Không đổi được màu/size khi thay thế — đổi màu hoặc size là món hàng khác, hãy tạo SKU mới.',
  COLOR_NOT_FOUND: 'Không tìm thấy màu.',
  COLOR_INACTIVE: 'Màu đang tắt.',
  COLOR_CODE_IN_USE: 'Mã màu đã tồn tại.',
  COLOR_IN_USE: 'Còn SKU nội bộ đang dùng màu này.',
  MAP_SELLER_SKU_UNKNOWN: 'SKU sàn chưa được đồng bộ về. Đồng bộ sản phẩm rồi nối lại.',
  MAP_ALREADY_MAPPED: 'SKU sàn đã nối với một SKU nội bộ khác.',
  MAP_NOT_FOUND: 'Không tìm thấy liên kết SKU sàn.',
  MAP_HAS_POOLED_STOCK: 'SKU nội bộ còn tồn gộp chung — đưa tồn về 0 trước khi bỏ nối.',
  WH_RECEIPT_DATE_IN_FUTURE: 'Ngày nhập không được ở tương lai.',
  WH_RECEIPT_LINE_INVALID: 'Mỗi dòng phiếu phải chọn một dòng tồn, hoặc đủ ô, sàn, shop và SKU.',
  WH_RECEIPT_LINE_NOT_ASSIGNED: 'SKU chưa được gán vào ô đó. Gán SKU trước khi lập phiếu nhập.',
  WH_RECEIPT_NOT_FOUND: 'Không tìm thấy phiếu nhập.',
  WH_RECEIPT_PHOTO_REUSED: 'Ảnh này đã dùng cho phiếu nhập khác. Chụp tờ phiếu của lần nhập này.',
  WH_RECEIPT_DOCUMENT_REUSED: 'Số phiếu này đã nhập. Mở phiếu cũ hoặc chụp tờ khác.',
}
