import { BinSuggestionsQueryDto } from './dto/bin-suggestions-query.dto';
import { PutawaySuggestionsQueryDto } from './dto/putaway-suggestions-query.dto';
import { MoveAssignmentDto, SetMinQuantityDto, TransferStockDto } from './dto/stock-operations.dto';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
  HttpCode,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { Types } from 'mongoose';
import { WarehouseService, PickingListItem, PurgeResult, type BinWithOccupancy, type PutawaySuggestion, type ReplenishmentSuggestion, type ReplenishmentResult, type ReserveStockRow } from './warehouse.service';
import { ListBinLocationsQueryDto } from './dto/list-bin-locations-query.dto';
import { CreateWarehouseDto } from './dto/create-warehouse.dto';
import { CreateZoneDto } from './dto/create-zone.dto';
import { AssignSkuBinDto } from './dto/assign-sku-bin.dto';
import { RestockSkuDto } from './dto/restock-sku.dto';
import { UpdateWarehouseDto } from './dto/update-warehouse.dto';
import { UpdateZoneDto } from './dto/update-zone.dto';
import { AddRackCellsDto, RackRequestDto } from './dto/add-rack-cells.dto';
import { CreateRackDto, PurgeRackQueryDto } from './dto/create-rack.dto';
import { UpdateBinDto } from './dto/update-bin.dto';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { OrderGroupsService } from '../order-groups/order-groups.service';
import type { AuthenticatedUser } from '../auth/interfaces/authenticated-request.interface';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { UserRole } from '../../common/enums/user-role.enum';
import { WarehouseDocument } from './schemas/warehouse.schema';
import { WarehouseZoneDocument } from './schemas/warehouse-zone.schema';
import { BinLocationDocument } from './schemas/bin-location.schema';
import { SkuBinAssignmentDocument } from './schemas/sku-bin-assignment.schema';
import { AppException } from '../../common/exceptions/app-exception';
import { WAREHOUSE_ERROR_CODES } from './warehouse.errors';
import { findProvince, listProvinces, type VnDistrict } from './vn-admin-units';
import { CreateStockReceiptDto, ListStockLotsQueryDto, ListStockReceiptsQueryDto } from './dto/stock-receipt.dto';
import type { OcrStatus } from '../receipt-ocr/schemas/receipt-ocr-scan.schema';
import { StockLotDocument, type LotUnitCost, type UnitCostSource } from './schemas/stock-lot.schema';
import { unitCostOf } from './stock-lot.ledger';
import { LotCostService, type BinCost } from './lot-cost.service';
import { UpdateLotCostDto } from './dto/update-lot-cost.dto';
import { MONEY_ROLES, canSeeMoney } from '../../common/utils/money-visibility.util';
import { StockReceiptDocument } from './schemas/stock-receipt.schema';
import { Features } from '../role-permissions/feature-scope';
import { BACKDATE_REASONS, NO_PHOTO_REASONS, reasonText } from '../../common/reasons/reason-codes';
import { ReviewReceiptsDto } from './dto/review-receipts.dto';
import { CancelReceiptDto, RejectStockReceiptDto, RequestReceiptRetakeDto, ResubmitReceiptPhotosDto } from './dto/receipt-actions.dto';

/** Giá nhập: chỉ có trong response của Admin và Chủ cửa hàng, vai trò khác không nhận field này. */
interface UnitCostView {
  /** null = lô chưa có giá nhập. */
  unitCostVnd?: number | null;
  /** `estimated` = giá bổ sung sau hoặc suy từ lô khác, màn hình phải ghi là ước tính. */
  unitCostSource?: UnitCostSource | null;
}
function unitCostView(x: Partial<LotUnitCost>, showCost: boolean): UnitCostView {
  if (!showCost) return {};
  const cost = unitCostOf(x);
  return { unitCostVnd: cost.unit_cost_vnd, unitCostSource: cost.unit_cost_source };
}

// 15/10/2026 — lô hàng + phiếu nhập (FIFO theo ngày nhập kho).
interface StockLotResponse extends UnitCostView {
  id: string;
  assignmentId: string;
  binLocationId: string;
  platform: string;
  shopId: string;
  sellerSku: string;
  masterSku: string | null;
  lotCode: string;
  receivedAt: Date;
  quantityReceived: number;
  quantityRemaining: number;
  source: string;
  receiptId: string | null;
  /** Các lần sửa giá, cũ trước. Chỉ có khi người xem được phép xem giá. */
  costHistory?: { fromVnd: number | null; toVnd: number | null; reason: string; followsSourceLot: boolean; by: string; at: Date }[];
}
function toLotResponse(doc: StockLotDocument, showCost: boolean): StockLotResponse {
  return {
    id: doc._id.toString(),
    assignmentId: doc.assignment_id.toString(),
    binLocationId: doc.bin_location_id.toString(),
    platform: doc.platform,
    shopId: doc.shop_id,
    sellerSku: doc.seller_sku,
    masterSku: doc.master_sku,
    lotCode: doc.lot_code,
    receivedAt: doc.received_at,
    quantityReceived: doc.quantity_received,
    quantityRemaining: doc.quantity_remaining,
    source: doc.source,
    receiptId: doc.receipt_id ? doc.receipt_id.toString() : null,
    ...unitCostView(doc, showCost),
    ...(showCost
      ? { costHistory: (doc.cost_history ?? []).map((h) => ({ fromVnd: h.from_vnd, toVnd: h.to_vnd, reason: h.reason, followsSourceLot: h.auto, by: h.by, at: h.at })) }
      : {}),
  };
}

interface StockReceiptResponse {
  id: string;
  receiptCode: string;
  warehouseId: string;
  lotCode: string;
  receivedAt: Date;
  supplier: string | null;
  note: string | null;
  totalQuantity: number;
  createdBy: string;
  createdAt: Date | null;
  lines: {
    assignmentId: string;
    binLocationId: string;
    lotId: string;
    platform: string;
    shopId: string;
    sellerSku: string;
    masterSku: string | null;
    quantity: number;
    /** Giá nhập 1 cái ghi trên phiếu; chỉ Admin, Chủ cửa hàng nhận field này. Phiếu cũ: null. */
    unitCostVnd?: number | null;
    /** Giá của lần nhập trước khi khác giá lần này; null = không đổi. Cùng quyền xem với `unitCostVnd`. */
    previousUnitCostVnd?: number | null;
  }[];
  // 11/11/2026 — ảnh phiếu NCC + đối chiếu OCR
  documentPhotoUrls: string[];
  /** (AOFP-311) Ảnh phiếu rất giống ảnh đã dùng cho lần nhập trước (nghi dùng lại). */
  photoSuspect: boolean;
  ocrStatus: OcrStatus;
  ocr: { model: string; readAt: Date; supplier: string | null; documentDate: string | null; documentNo: string | null; lines: { index: number; text: string; code: string | null; quantity: number; unit: string | null }[] } | null;
  ocrChecks: { lineIndex: number; lineIndexes: number[]; label: string; ocrLineIndex: number; ocrText: string; ocrQuantity: number; quantity: number; mismatchReason: string | null; codeMismatch: boolean }[];
  ocrExtraLineIndexes: number[];
  ocrPartialReason: string | null;
  noPhotoReason: string | null;
  backdateReason: string | null; // 07/12/2026 (10.3)
  /** 06/12/2026 — số phiếu NCC (nhân viên nhập, bỏ trống thì số AI đọc). */
  supplierDocumentNo: string | null;
  /** Không có số phiếu NCC → phiếu cần Store Owner/Admin xem lại. */
  documentNoMissing: boolean;
  /** Số phiếu nhân viên nhập khác số AI đọc trên ảnh. */
  documentNoMismatch: boolean;
  /** Mã ô bị xếp vượt sức chứa (hàng mềm, đã xác nhận, tối đa +30%). */
  overCapacityBins: string[];
  /** 07/12/2026 (10.4) — AI không đọc được phiếu, nhập tay (cờ "Chưa đối chiếu AI"). */
  aiUnverified: boolean;
  /** 07/12/2026 (10.4 a) — lý do số phiếu gõ khác số AI đọc. */
  documentNoMismatchReason: string | null;
  /** 07/12/2026 (10.4) — Store Owner / Admin đã bấm "Đã kiểm" (null = chưa). */
  reviewedAt: Date | null;
  reviewedBy: string | null;
  /** 09/12/2026 — phiếu đã huỷ (tồn của phiếu đã trừ) / yêu cầu chụp lại ảnh. Phiếu cũ: active, null. */
  status: 'active' | 'cancelled' | 'rejected';
  /** 11/12/2026 — phiếu "Từ chối nhận" (không cộng tồn). Phiếu khác: null / []. */
  rejectedAt: Date | null;
  rejectedBy: string | null;
  rejectReason: string | null;
  rejectedLines: { label: string; quantity: number; ocrLineIndex: number | null; ocrQuantity: number | null }[];
  /** 11/12/2026 — nhận theo số đếm tay vì nhân viên báo AI đọc sai. */
  aiMisread: boolean;
  aiMisreadNote: string | null;
  /** 11/12/2026 — mã lô trùng phiếu đã "Từ chối nhận" (mã phiếu đó), null = không trùng. */
  rejectedLotReceiptCode: string | null;
  cancelledAt: Date | null;
  cancelledBy: string | null;
  cancelReason: string | null;
  retakeRequestedAt: Date | null;
  retakeNote: string | null;
  retakeSubmittedAt: Date | null;
  previousPhotoUrls: string[];
  /** Mã cảnh báo để FE hiện sau khi lưu: DOCUMENT_NO_MISSING | DOCUMENT_NO_MISMATCH | OVER_CAPACITY | AI_UNVERIFIED. */
  warnings: string[];
}
function receiptWarnings(doc: StockReceiptDocument): string[] {
  const warnings: string[] = [];
  if (doc.document_no_missing) warnings.push('DOCUMENT_NO_MISSING');
  if (doc.document_no_mismatch) warnings.push('DOCUMENT_NO_MISMATCH');
  if (doc.over_capacity_bins.length > 0) warnings.push('OVER_CAPACITY');
  if (doc.ai_unverified) warnings.push('AI_UNVERIFIED'); // 07/12/2026 (10.4)
  if (doc.retake_requested_at) warnings.push('RETAKE_REQUESTED'); // 09/12/2026
  if (doc.ai_misread) warnings.push('AI_MISREAD'); // 11/12/2026
  if (doc.rejected_lot_receipt_code) warnings.push('LOT_CODE_REJECTED_BEFORE'); // 11/12/2026
  if (doc.status === 'rejected') warnings.push('REJECTED'); // 11/12/2026
  return warnings;
}
function toReceiptResponse(doc: StockReceiptDocument, showCost: boolean): StockReceiptResponse {
  return {
    id: doc._id.toString(),
    receiptCode: doc.receipt_code,
    warehouseId: doc.warehouse_id.toString(),
    lotCode: doc.lot_code,
    receivedAt: doc.received_at,
    supplier: doc.supplier,
    note: doc.note,
    totalQuantity: doc.total_quantity,
    createdBy: doc.created_by,
    createdAt: doc.created_at ?? null,
    lines: doc.lines.map((l) => ({
      assignmentId: l.assignment_id.toString(),
      binLocationId: l.bin_location_id.toString(),
      lotId: l.lot_id.toString(),
      platform: l.platform,
      shopId: l.shop_id,
      sellerSku: l.seller_sku,
      masterSku: l.master_sku,
      quantity: l.quantity,
      ...(showCost ? { unitCostVnd: l.unit_cost_vnd ?? null, previousUnitCostVnd: l.previous_unit_cost_vnd ?? null } : {}),
    })),
    documentPhotoUrls: doc.document_photo_urls,
    photoSuspect: doc.photo_suspect,
    ocrStatus: doc.ocr_status,
    ocr: doc.ocr
      ? {
          model: doc.ocr.ai_model,
          readAt: doc.ocr.read_at,
          supplier: doc.ocr.supplier,
          documentDate: doc.ocr.document_date,
          documentNo: doc.ocr.document_no ?? null,
          lines: doc.ocr.lines.map((l, index) => ({ index, text: l.text, code: l.code, quantity: l.quantity, unit: l.unit })),
        }
      : null,
    ocrChecks: doc.ocr_checks.map((c) => ({
      lineIndex: c.line_index,
      lineIndexes: c.line_indexes ?? [c.line_index], // 07/12/2026 — 1 dòng phiếu chia nhiều ô
      label: c.label,
      ocrLineIndex: c.ocr_line_index,
      ocrText: c.ocr_text,
      ocrQuantity: c.ocr_quantity,
      quantity: c.quantity,
      mismatchReason: c.mismatch_reason,
      codeMismatch: c.code_mismatch, // AOFP-328 — schema default false cho phiếu cũ
    })),
    // AOFP-328 — khớp một phần + nhập không ảnh (chỉ Admin).
    ocrExtraLineIndexes: doc.ocr_extra_line_indexes,
    ocrPartialReason: doc.ocr_partial_reason,
    noPhotoReason: doc.no_photo_reason,
    backdateReason: doc.backdate_reason ?? null,
    // 06/12/2026 — phiếu cũ không có các field này: schema default (null / false / []) khi đọc ra.
    supplierDocumentNo: doc.supplier_document_no,
    documentNoMissing: doc.document_no_missing,
    documentNoMismatch: doc.document_no_mismatch,
    overCapacityBins: doc.over_capacity_bins,
    // 07/12/2026 (10.4) — phiếu cũ: schema default false / null.
    aiUnverified: doc.ai_unverified,
    documentNoMismatchReason: doc.document_no_mismatch_reason,
    reviewedAt: doc.reviewed_at,
    reviewedBy: doc.reviewed_by,
    status: doc.status,
    cancelledAt: doc.cancelled_at,
    cancelledBy: doc.cancelled_by,
    cancelReason: doc.cancel_reason,
    retakeRequestedAt: doc.retake_requested_at,
    retakeNote: doc.retake_note,
    retakeSubmittedAt: doc.retake_submitted_at,
    previousPhotoUrls: doc.previous_photo_urls,
    rejectedAt: doc.rejected_at ?? null,
    rejectedBy: doc.rejected_by ?? null,
    rejectReason: doc.reject_reason ?? null,
    rejectedLines: (doc.rejected_lines ?? []).map((l) => ({ label: l.label, quantity: l.quantity, ocrLineIndex: l.ocr_line_index, ocrQuantity: l.ocr_quantity })),
    aiMisread: doc.ai_misread,
    aiMisreadNote: doc.ai_misread_note ?? null,
    rejectedLotReceiptCode: doc.rejected_lot_receipt_code ?? null,
    warnings: receiptWarnings(doc),
  };
}

// BỔ SUNG (2026-09-10) — Điểm yếu #9: trước đây trả THẲNG Document
// (snake_case, `_id`/`__v` thô) — sửa cho nhất quán với
// `order-groups.controller.ts`. Chỉ map 3 entity THẬT SỰ là raw
// Mongoose document ở controller này (Warehouse/Zone/SkuBinAssignment)
// — KHÔNG đụng `PickingListItem`/`PackableItem` (interface hợp đồng
// ĐÃ bàn giao cho thành viên làm AI, đổi field name lúc này sẽ phá vỡ
// hợp đồng đang dùng, ngoài phạm vi Điểm yếu #9).

interface WarehouseResponse {
  id: string;
  warehouseCode: string;
  warehouseName: string;
  address: string;
  isActive: boolean;
  /** 09/12/2026 — mã GSO tỉnh/quận + phần số nhà/đường; kho tạo trước đó = null. */
  provinceCode: string | null;
  districtCode: string | null;
  streetAddress: string | null;
}
function toWarehouseResponse(doc: WarehouseDocument): WarehouseResponse {
  return {
    id: doc._id.toString(),
    warehouseCode: doc.warehouse_code,
    warehouseName: doc.warehouse_name,
    address: doc.address,
    isActive: doc.is_active,
    provinceCode: doc.province_code ?? null,
    districtCode: doc.district_code ?? null,
    streetAddress: doc.street_address ?? null,
  };
}

interface WarehouseZoneResponse {
  id: string;
  warehouseId: string;
  zoneCode: string;
  zoneName: string;
  description: string;
  isActive: boolean;
  /** 06/12/2026 — pick = khu lấy hàng; reserve = khu dự trữ. */
  zoneType: 'pick' | 'reserve';
}
function toZoneResponse(doc: WarehouseZoneDocument): WarehouseZoneResponse {
  return {
    id: doc._id.toString(),
    warehouseId: doc.warehouse_id.toString(),
    zoneCode: doc.zone_code,
    zoneName: doc.zone_name,
    description: doc.description,
    isActive: doc.is_active !== false, // document cũ (trước K1) không có field -> coi là hoạt động
    zoneType: doc.zone_type === 'reserve' ? 'reserve' : 'pick', // khu cũ không có field = khu lấy hàng
  };
}

interface BinLocationResponse {
  id: string;
  warehouseId: string;
  zoneId: string;
  binCode: string;
  aisle: string;
  rack: number;
  level: number;
  isActive: boolean;
  // K2 — layout v2 (kệ cũ: layoutVersion 1, các field dưới = null)
  layoutVersion: 1 | 2;
  side: 'T' | 'P' | null;
  cell: number | null;
  capacity: number | null;
  designated: {
    categoryCode: string | null;
    size: string | null;
    colorCode: string | null;
  } | null;
  pickSequence: number | null;
}
/** AOFP-359 — ô kệ trong danh sách theo kho / theo khu: thêm số SKU gán, tổng tồn, tình trạng chứa hàng. */
interface BinLocationWithOccupancyResponse extends BinLocationResponse {
  assignedSkuCount: number;
  quantityOnHandTotal: number;
  occupancy: 'empty' | 'in_use' | 'full';
}
function toBinLocationWithOccupancyResponse(row: BinWithOccupancy): BinLocationWithOccupancyResponse {
  return {
    ...toBinLocationResponse(row.bin),
    assignedSkuCount: row.assignedSkuCount,
    quantityOnHandTotal: row.quantityOnHandTotal,
    occupancy: row.occupancy,
  };
}
function toBinLocationResponse(doc: BinLocationDocument): BinLocationResponse {
  return {
    id: doc._id.toString(),
    warehouseId: doc.warehouse_id.toString(),
    zoneId: doc.zone_id.toString(),
    binCode: doc.bin_code,
    aisle: doc.aisle,
    rack: doc.rack,
    level: doc.level,
    isActive: doc.is_active !== false,
    layoutVersion: doc.layout_version === 2 ? 2 : 1,
    side: doc.side ?? null,
    cell: doc.cell ?? null,
    capacity: doc.capacity ?? null,
    designated: doc.designated
      ? {
          categoryCode: doc.designated.category_code ?? null,
          size: doc.designated.size ?? null,
          colorCode: doc.designated.color_code ?? null,
        }
      : null,
    pickSequence: doc.pick_sequence ?? null,
  };
}

interface SkuBinAssignmentResponse {
  id: string;
  warehouseId: string;
  platform: string;
  shopId: string;
  sellerSku: string;
  binLocationId: string;
  quantityOnHand: number;
  masterSku: string | null; // K4b — có giá trị = dòng tồn gộp chung theo SKU nội bộ
  /** (14/10/2026) Mã ô, chỉ có ở danh sách tồn theo kho. */
  binCode?: string;
  /** 06/12/2026 — mức tối thiểu ở ô lấy hàng (null = không theo dõi bổ sung). */
  minQuantity: number | null;
  /** Tên trên hồ sơ sản phẩm — phiếu nhập khớp khi ảnh không in mã SKU. */
  productName?: string | null;
  /** AOFP-763 — chỉ có khi SKU có hộp hãng / khai ép được; app hiện nhãn ở tra cứu SKU. */
  hasBrandBox?: true;
  compressiblePct?: number;
}
function toAssignmentResponse(
  doc: SkuBinAssignmentDocument,
  binCode?: string,
  product?: { name: string | null; hasBrandBox: boolean; compressiblePct: number | null },
): SkuBinAssignmentResponse {
  const productName = product?.name;
  return {
    id: doc._id.toString(),
    warehouseId: doc.warehouse_id.toString(),
    platform: doc.platform,
    shopId: doc.shop_id,
    sellerSku: doc.seller_sku,
    binLocationId: doc.bin_location_id.toString(),
    quantityOnHand: doc.quantity_on_hand,
    masterSku: doc.master_sku ?? null, // K4b
    ...(binCode ? { binCode } : {}),
    minQuantity: doc.min_quantity ?? null, // 06/12/2026
    ...(productName ? { productName } : {}),
    ...(product?.hasBrandBox ? { hasBrandBox: true as const } : {}),
    ...(product?.compressiblePct ? { compressiblePct: product.compressiblePct } : {}),
  };
}

interface BinByCodeResponse {
  bin: BinLocationResponse;
  zoneCode: string | null;
  zoneName: string | null;
  assignments: SkuBinAssignmentResponse[];
}

/**
 * ===================================================================
 * warehouse.controller.ts — MỚI (2026-09-09)
 * ===================================================================
 * Đúng "Manage warehouse configuration" (Phieu_FA26SE036.docx, System
 * Administrator) — route CẤU HÌNH kho (tạo/sửa/xóa kho, khu, kệ, gán SKU)
 * chỉ ADMIN. Route VẬN HÀNH kho mở thêm WAREHOUSE_STAFF: xem kho/khu/kệ,
 * xem tồn theo ô, nhập hàng (restock), kiểm kê (adjust), chuyển ô
 * (transfer), gợi ý ô, lịch sử, picking-list.
 * ĐÃ THAY ĐỔI (01/10/2026): bin-locations, sku-bin-assignments (GET),
 * restock, zones (GET) trước đây chỉ ADMIN.
 * ===================================================================
 */
@ApiTags('Warehouse')
@ApiBearerAuth('JWT-auth')
@Features('picking', 'inventory', 'order_groups')
@Controller('warehouse')
@UseGuards(JwtAuthGuard, RolesGuard)
export class WarehouseController {
  constructor(
    private readonly warehouseService: WarehouseService,
    private readonly lotCosts: LotCostService,
    private readonly orderGroups: OrderGroupsService,
  ) {}

  @Post('warehouses')
  @Roles(UserRole.ADMIN)
  @ApiOperation({
    summary: "Tạo kho mới.",
    description:
      "06/12/2026 — mỗi lúc chỉ 1 kho hoạt động: đang có kho hoạt động thì kho mới tạo ở trạng thái tắt (`isActive: false`), vẫn cấu hình khu/ô được. 09/12/2026 — bắt buộc province_code + district_code (GET warehouse-locations/...), address = số nhà/đường; mã kho WH-{viết tắt}-{số} BE tự sinh.",
  })
  async createWarehouse(
    @Body() dto: CreateWarehouseDto,
  ): Promise<WarehouseResponse> {
    const doc = await this.warehouseService.createWarehouse(dto);
    return toWarehouseResponse(doc);
  }

  @Get('warehouse-locations/provinces')
  @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: '09/12/2026 — 63 tỉnh/thành (kiểu cũ) cho dropdown tạo kho.', description: 'Mỗi dòng: code (GSO), name, fullName, abbr (viết tắt trong mã kho).' })
  provinces(): ReturnType<typeof listProvinces> {
    return listProvinces();
  }

  @Get('warehouse-locations/provinces/:provinceCode/districts')
  @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: '09/12/2026 — quận/huyện của 1 tỉnh (dropdown thứ 2).' })
  districts(@Param('provinceCode') provinceCode: string): VnDistrict[] {
    const province = findProvince(provinceCode);
    if (!province) {
      throw new AppException(WAREHOUSE_ERROR_CODES.INVALID_LOCATION, `Không có tỉnh/thành phố mã "${provinceCode}".`, HttpStatus.BAD_REQUEST, { provinceCode });
    }
    return province.districts;
  }

  @Get('warehouse-locations/next-code')
  @Roles(UserRole.ADMIN)
  @ApiOperation({
    summary: '09/12/2026 — mã kho sẽ được cấp khi chọn tỉnh (VD WH-HCM-001).',
    description: 'Chỉ để hiển thị trên form; tạo kho không gửi mã thì BE tự sinh lại. Gửi mã này mà kho khác vừa lấy → 409 WH_WAREHOUSE_CODE_IN_USE.',
  })
  async nextWarehouseCode(@Query('province_code') provinceCode: string): Promise<{ warehouseCode: string; abbr: string }> {
    return this.warehouseService.previewWarehouseCode(provinceCode);
  }

  @Get('warehouses')
  // 07/12/2026 — Store Owner chỉ XEM (để mở phiếu nhập / cần bổ sung / tồn theo lô của kho); kho đã tắt vẫn chỉ Admin thấy.
  @Roles(UserRole.ADMIN, UserRole.WAREHOUSE_STAFF, UserRole.STORE_OWNER)
  @ApiOperation({
    summary:
      "Liệt kê các kho.", description: "Admin, nhân viên kho và chủ cửa hàng (chỉ xem) xem được danh sách kho đang hoạt động; `include_inactive=true` chỉ có tác dụng với Admin.",
  })
  async listWarehouses(
    @CurrentUser() user: AuthenticatedUser,
    @Query('include_inactive') includeInactive?: string,
  ): Promise<WarehouseResponse[]> {
    // K1 — chỉ Admin được xem kho đã vô hiệu hóa; Warehouse Staff luôn chỉ thấy kho đang hoạt động.
    const showInactive =
      includeInactive === 'true' && user.role === UserRole.ADMIN;
    const docs = await this.warehouseService.listWarehouses(showInactive);
    return docs.map(toWarehouseResponse);
  }

  @Post('warehouses/:warehouseId/zones')
  @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: "Tạo khu trong 1 kho." })
  async createZone(
    @Param('warehouseId') warehouseId: string,
    @Body() dto: CreateZoneDto,
  ): Promise<WarehouseZoneResponse> {
    const doc = await this.warehouseService.createZone(warehouseId, dto);
    return toZoneResponse(doc);
  }

  @Get('warehouses/:warehouseId/zones')
  @Roles(UserRole.ADMIN, UserRole.WAREHOUSE_STAFF)
  @ApiOperation({ summary: 'Danh sách khu trong 1 kho' })
  async listZones(
    @Query('include_inactive') includeInactive: string | undefined,
    @Param('warehouseId') warehouseId: string,
  ): Promise<WarehouseZoneResponse[]> {
    const docs = await this.warehouseService.listZones(
      warehouseId,
      includeInactive === 'true',
    );
    return docs.map(toZoneResponse);
  }

  @Get('zones/:zoneId/bin-locations')
  @Roles(UserRole.ADMIN)
  @ApiOperation({
    summary:
      'Liệt kê các ô kệ trong khu. 🆕 AOFP-359: mỗi ô có assignedSkuCount, quantityOnHandTotal, occupancy (empty | in_use | full); lọc ?occupancy=.',
  })
  @ApiQuery({ name: 'occupancy', required: false, enum: ['empty', 'in_use', 'full'], description: 'empty = tổng tồn 0 (kể cả ô chưa gán SKU) · in_use = có hàng, chưa đầy · full = tổng ≥ sức chứa. Sai giá trị → 400 WH_INVALID_OCCUPANCY.' })
  @ApiQuery({ name: 'include_inactive', required: false, enum: ['true', 'false'] })
  @ApiQuery({ name: 'missing_capacity', required: false, enum: ['true', 'false'], description: '07/12/2026 (10.15) — true = chỉ ô chưa có sức chứa.' })
  async listBinLocationsByZone(
    @Query() query: ListBinLocationsQueryDto,
    @Param('zoneId') zoneId: string,
  ): Promise<BinLocationWithOccupancyResponse[]> {
    const rows = await this.warehouseService.listBinLocationsWithOccupancy(
      { zoneId },
      query.include_inactive === 'true',
      query.occupancy,
      query.missing_capacity === 'true', // 07/12/2026 (10.15)
    );
    return rows.map(toBinLocationWithOccupancyResponse);
  }

  @Get('warehouses/:warehouseId/bin-locations')
  @Roles(UserRole.ADMIN, UserRole.WAREHOUSE_STAFF)
  @ApiOperation({
    summary:
      'Danh sách TOÀN BỘ ô kệ trong 1 kho (mọi khu gộp lại). 🆕 AOFP-359: mỗi ô có assignedSkuCount, quantityOnHandTotal, occupancy (empty | in_use | full); lọc ?occupancy= (VD ?occupancy=empty = kệ trống, gồm cả ô chưa gán SKU).',
  })
  @ApiQuery({ name: 'occupancy', required: false, enum: ['empty', 'in_use', 'full'], description: 'empty = tổng tồn 0 (kể cả ô chưa gán SKU) · in_use = có hàng, chưa đầy · full = tổng ≥ sức chứa. Sai giá trị → 400 WH_INVALID_OCCUPANCY.' })
  @ApiQuery({ name: 'include_inactive', required: false, enum: ['true', 'false'] })
  @ApiQuery({ name: 'missing_capacity', required: false, enum: ['true', 'false'], description: '07/12/2026 (10.15) — true = chỉ ô chưa có sức chứa.' })
  async listBinLocationsByWarehouse(
    @Query() query: ListBinLocationsQueryDto,
    @Param('warehouseId') warehouseId: string,
  ): Promise<BinLocationWithOccupancyResponse[]> {
    const rows = await this.warehouseService.listBinLocationsWithOccupancy(
      { warehouseId },
      query.include_inactive === 'true',
      query.occupancy,
      query.missing_capacity === 'true', // 07/12/2026 (10.15)
    );
    return rows.map(toBinLocationWithOccupancyResponse);
  }

  @Get('warehouses/:warehouseId/sku-bin-assignments')
  @Roles(UserRole.ADMIN, UserRole.WAREHOUSE_STAFF)
  @ApiOperation({
    summary:
      "Liệt kê SKU đã gán vị trí trong kho.",
  })
  async listSkuBinAssignmentsByWarehouse(
    @Param('warehouseId') warehouseId: string,
  ): Promise<SkuBinAssignmentResponse[]> {
    const docs =
      await this.warehouseService.listSkuBinAssignmentsByWarehouse(warehouseId);
    const binCodes = await this.warehouseService.binCodesByIds(
      docs.map((d) => d.bin_location_id),
    );
    const names = await this.warehouseService.productInfoBySku(docs);
    return docs.map((d) =>
      toAssignmentResponse(
        d,
        binCodes.get(d.bin_location_id.toString()),
        names.get(`${d.platform}|${d.shop_id}|${d.seller_sku}`),
      ),
    );
  }

  @Post('zones/:zoneId/bin-locations/generate')
  @Roles(UserRole.ADMIN)
  @ApiOperation({
    deprecated: true,
    summary: 'ĐÃ KHOÁ (07/12/2026) — luôn trả 410 WH_LEGACY_BIN_GENERATE_RETIRED. Tạo ô bằng POST zones/:zoneId/racks.',
  })
  generateBinLocations(): never {
    return this.warehouseService.generateBinLocations();
  }

  @Post('warehouses/:warehouseId/sku-bin-assignments')
  @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: "Gán 1 SKU vào 1 kệ cụ thể." })
  async assignSkuToBin(
    @Param('warehouseId') warehouseId: string,
    @Body() dto: AssignSkuBinDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<SkuBinAssignmentResponse> {
    const doc = await this.warehouseService.assignSkuToBin(
      warehouseId,
      dto,
      user.userId,
      { showCost: canSeeMoney(user.role) },
    );
    // 22/10/2026 — gán kèm tồn ban đầu = có hàng mới → nhóm đang thiếu tự tính lại.
    if ((dto.initial_quantity ?? 0) > 0) this.warehouseService.notifyStockIn('gán SKU vào ô');
    return toAssignmentResponse(doc);
  }

  @Post('warehouses/:warehouseId/sku-bin-assignments/:assignmentId/restock')
  @Roles(UserRole.ADMIN, UserRole.WAREHOUSE_STAFF)
  @ApiOperation({
    summary:
      'Nhập thêm hàng vào 1 vị trí đã gán (cộng dồn quantity_on_hand, không reset về giá trị mới).',
  })
  async restockSku(
    @Param('warehouseId') warehouseId: string,
    @Param('assignmentId') assignmentId: string,
    @Body() dto: RestockSkuDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<SkuBinAssignmentResponse> {
    const doc = await this.warehouseService.restockSku(
      warehouseId,
      assignmentId,
      dto.quantity,
      dto.force === true, // K2 — vượt sức chứa chỉ cho qua khi FE xác nhận force
      user.userId, // K3 — sổ cái
      {
        receivedAt: dto.received_at, lotCode: dto.lot_code, clientEventId: dto.client_event_id, // 15/10/2026 — lô hàng; 08/11 — chống ghi trùng
        photoUrls: dto.document_photo_urls, noPhotoReason: reasonText(NO_PHOTO_REASONS, dto.no_photo_reason_code, dto.no_photo_reason_note) ?? undefined, isAdmin: user.role === UserRole.ADMIN, // AOFP-328
        backdateReason: reasonText(BACKDATE_REASONS, dto.backdate_reason_code, dto.backdate_reason_note) ?? undefined, // 07/12/2026 (10.3)
        supplier: dto.supplier, documentNo: dto.supplier_document_no, // 06/12/2026 — số phiếu NCC
        unitCostVnd: dto.unit_cost_vnd, confirmCostChange: dto.confirm_cost_change, showCost: canSeeMoney(user.role),
        confirmNewStock: dto.confirm_new_stock, // 06/12/2026 — khu dự trữ còn cùng mã
      },
    );
    this.warehouseService.notifyStockIn('nhập thêm hàng'); // 22/10/2026
    return toAssignmentResponse(doc);
  }

  @Get('warehouses/:warehouseId/bins/by-code/:binCode')
  @Roles(UserRole.ADMIN, UserRole.WAREHOUSE_STAFF)
  @ApiOperation({
    summary:
      "Tra 1 ô theo mã vừa quét: ô + khu + các SKU và tồn đang nằm trên ô.", description: "404 WH_BIN_NOT_FOUND nếu kho không có ô này.",
  })
  async findBinByCode(
    @Param('warehouseId') warehouseId: string,
    @Param('binCode') binCode: string,
  ): Promise<BinByCodeResponse> {
    const { bin, zone, assignments } = await this.warehouseService.findBinByCode(
      warehouseId,
      binCode,
    );
    return {
      bin: toBinLocationResponse(bin),
      zoneCode: zone?.zone_code ?? null,
      zoneName: zone?.zone_name ?? null,
      assignments: assignments.map((a) => toAssignmentResponse(a, bin.bin_code)),
    };
  }

  @Get('sku-bin-assignments/unassigned')
  @Roles(UserRole.ADMIN)
  @ApiOperation({
    summary:
      'Danh sách SKU đã có trong Product Master nhưng CHƯA được gán vị trí kệ — Admin chỉ cần mở đúng màn hình này mỗi khi có sản phẩm mới, không phải dò tay.',
  })
  async findUnassignedSkus(): Promise<
    { platform: string; shop_id: string; seller_sku: string }[]
  > {
    return this.warehouseService.findUnassignedSkus();
  }

  @Get(':warehouseId/picking-list')
  @Roles(UserRole.WAREHOUSE_STAFF, UserRole.ADMIN)
  @ApiQuery({
    name: 'group_ids',
    required: true,
    example: '66f0a1b2c3d4e5f678901234,66f0a1b2c3d4e5f678905678',
    description: 'Danh sách Order Group ID cách nhau bằng dấu phẩy.',
  })
  @ApiOperation({
    summary:
      'Picking List GỘP nhiều Order Group (có thể khác sàn, cùng người nhận — xem GET :id/linked) thành 1 lượt đi kệ. Mỗi dòng vẫn ghi rõ order_group_id (thùng nào) — quét hàng vẫn theo từng nhóm.',
  })
  async pickingListForGroups(
    @Param('warehouseId') warehouseId: string,
    @Query('group_ids') groupIdsCsv: string | undefined,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<PickingListItem[]> {
    const groupIds = (groupIdsCsv ?? '')
      .split(',')
      .map((id) => id.trim())
      .filter(Boolean);
    if (groupIds.length === 0 || groupIds.some((id) => !Types.ObjectId.isValid(id))) {
      throw new AppException(
        WAREHOUSE_ERROR_CODES.INVALID_GROUP_IDS,
        'Danh sách nhóm đơn không hợp lệ.',
        HttpStatus.BAD_REQUEST,
        { groupIdsCsv },
      );
    }
    for (const id of groupIds) await this.orderGroups.assertPickerAccess(id, user, 'view');
    return this.warehouseService.getEnrichedPickingListForGroups(warehouseId, groupIds);
  }

  @Get(':warehouseId/picking-list/:groupId')
  @Roles(UserRole.WAREHOUSE_STAFF, UserRole.ADMIN)
  @ApiOperation({
    summary:
      'Picking List CÓ vị trí kệ thật, đã sắp xếp theo lộ trình vật lý trong kho (wave picking) — dùng cho màn hình Warehouse Picking (Mobile App).',
  })
  async pickingList(
    @Param('warehouseId') warehouseId: string,
    @Param('groupId') groupId: string,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<PickingListItem[]> {
    await this.orderGroups.assertPickerAccess(groupId, user, 'view');
    return this.warehouseService.getEnrichedPickingList(warehouseId, groupId);
  }
  // ===================================================================
  // K1 (26/09/2026) — VÒNG ĐỜI KHO / KHU / KỆ. Toàn bộ chỉ Admin.
  // DELETE = VÔ HIỆU HÓA (xóa mềm), không xóa hẳn. Mã (warehouse_code,
  // zone_code, bin_code) KHÔNG sửa được — gửi lên sẽ bị 400.
  // ===================================================================

  @Get('warehouses/:warehouseId')
  @Roles(UserRole.ADMIN, UserRole.WAREHOUSE_STAFF, UserRole.STORE_OWNER) // 07/12/2026 — Store Owner chỉ xem
  @ApiOperation({ summary: "Chi tiết 1 kho (kể cả đã vô hiệu hóa)." })
  async getWarehouse(
    @Param('warehouseId') warehouseId: string,
  ): Promise<WarehouseResponse> {
    return toWarehouseResponse(
      await this.warehouseService.getWarehouse(warehouseId),
    );
  }

  @Patch('warehouses/:warehouseId')
  @Roles(UserRole.ADMIN)
  @ApiOperation({
    summary: "Sửa tên/địa chỉ kho.", description: "KHÔNG sửa được warehouse_code.",
  })
  async updateWarehouse(
    @Param('warehouseId') warehouseId: string,
    @Body() dto: UpdateWarehouseDto,
  ): Promise<WarehouseResponse> {
    return toWarehouseResponse(
      await this.warehouseService.updateWarehouse(warehouseId, dto),
    );
  }

  @Delete('warehouses/:warehouseId')
  @Roles(UserRole.ADMIN)
  @ApiOperation({
    summary:
      "Vô hiệu hóa kho (xóa mềm).", description: "Chặn 409 WH_HAS_STOCK nếu còn hàng; 06/12/2026: 409 WH_HAS_OPEN_GROUPS nếu còn nhóm đơn chưa xuất kho. Tự vô hiệu hóa toàn bộ khu + kệ bên trong.",
  })
  async deactivateWarehouse(
    @Param('warehouseId') warehouseId: string,
  ): Promise<WarehouseResponse> {
    return toWarehouseResponse(
      await this.warehouseService.deactivateWarehouse(warehouseId),
    );
  }

  @Delete('warehouses/:warehouseId/permanent')
  @Roles(UserRole.ADMIN)
  @ApiOperation({
    summary:
      "XOÁ HẲN kho tạo nhầm + toàn bộ khu/ô bên trong.", description: "Chỉ khi kho CHƯA TỪNG có hàng/nhập–xuất (409 WH_HAS_STOCK / WH_HAS_HISTORY nếu đã dùng → dùng DELETE thường để vô hiệu hoá).",
  })
  async purgeWarehouse(@Param('warehouseId') warehouseId: string): Promise<PurgeResult> {
    return this.warehouseService.purgeWarehouse(warehouseId);
  }

  @Post('warehouses/:warehouseId/reactivate')
  @Roles(UserRole.ADMIN)
  @ApiOperation({
    summary:
      "Kích hoạt lại kho.", description: "CHỈ kho — các khu vẫn tắt, Admin bật lại từng khu. 06/12/2026: kho khác đang hoạt động → 409 WH_ANOTHER_WAREHOUSE_ACTIVE (mỗi lúc chỉ 1 kho).",
  })
  async reactivateWarehouse(
    @Param('warehouseId') warehouseId: string,
  ): Promise<WarehouseResponse> {
    return toWarehouseResponse(
      await this.warehouseService.reactivateWarehouse(warehouseId),
    );
  }

  @Patch('zones/:zoneId')
  @Roles(UserRole.ADMIN)
  @ApiOperation({
    summary:
      "Sửa tên/mô tả/loại khu.", description: "KHÔNG sửa được zone_code (đã nằm trong mã kệ in trên nhãn). 06/12/2026: `zone_type` = pick (khu lấy hàng) | reserve (khu dự trữ).",
  })
  async updateZone(
    @Param('zoneId') zoneId: string,
    @Body() dto: UpdateZoneDto,
  ): Promise<WarehouseZoneResponse> {
    return toZoneResponse(await this.warehouseService.updateZone(zoneId, dto));
  }

  @Delete('zones/:zoneId')
  @Roles(UserRole.ADMIN)
  @ApiOperation({
    summary:
      "Vô hiệu hóa khu + toàn bộ kệ trong khu.", description: "Chặn 409 nếu còn hàng.",
  })
  async deactivateZone(
    @Param('zoneId') zoneId: string,
  ): Promise<WarehouseZoneResponse> {
    return toZoneResponse(await this.warehouseService.deactivateZone(zoneId));
  }

  @Delete('zones/:zoneId/permanent')
  @Roles(UserRole.ADMIN)
  @ApiOperation({
    summary:
      "XOÁ HẲN khu tạo nhầm + toàn bộ ô trong khu.", description: "Chỉ khi chưa từng có hàng/nhập–xuất (409 WH_HAS_STOCK / WH_HAS_HISTORY).",
  })
  async purgeZone(@Param('zoneId') zoneId: string): Promise<PurgeResult> {
    return this.warehouseService.purgeZone(zoneId);
  }

  @Post('zones/:zoneId/reactivate')
  @Roles(UserRole.ADMIN)
  @ApiOperation({
    summary:
      "Kích hoạt lại khu + toàn bộ kệ trong khu.", description: "Kho phải đang hoạt động.",
  })
  async reactivateZone(
    @Param('zoneId') zoneId: string,
  ): Promise<WarehouseZoneResponse> {
    return toZoneResponse(await this.warehouseService.reactivateZone(zoneId));
  }

  @Delete('bin-locations/:binId')
  @Roles(UserRole.ADMIN)
  @ApiOperation({
    summary: "Vô hiệu hóa 1 kệ.", description: "Chặn 409 nếu kệ còn hàng.",
  })
  async deactivateBin(
    @Param('binId') binId: string,
  ): Promise<BinLocationResponse> {
    return toBinLocationResponse(
      await this.warehouseService.deactivateBin(binId),
    );
  }

  @Delete('bin-locations/:binId/permanent')
  @Roles(UserRole.ADMIN)
  @ApiOperation({
    summary:
      "XOÁ HẲN 1 ô tạo nhầm (kèm dòng gán thử tồn 0).", description: "Chỉ khi chưa từng có hàng/nhập–xuất (409 WH_HAS_STOCK / WH_HAS_HISTORY).",
  })
  async purgeBin(@Param('binId') binId: string): Promise<PurgeResult> {
    return this.warehouseService.purgeBin(binId);
  }

  @Post('bin-locations/:binId/reactivate')
  @Roles(UserRole.ADMIN)
  @ApiOperation({
    summary: "Kích hoạt lại 1 kệ.", description: "Khu chứa kệ phải đang hoạt động.",
  })
  async reactivateBin(
    @Param('binId') binId: string,
  ): Promise<BinLocationResponse> {
    return toBinLocationResponse(
      await this.warehouseService.reactivateBin(binId),
    );
  }
  // ===================================================================
  // K2 (26/09/2026) — BỐ CỤC KHO MỚI. Toàn bộ chỉ Admin (trừ gợi ý ô).
  // ===================================================================

  @Post('zones/:zoneId/racks')
  @Roles(UserRole.ADMIN)
  @ApiOperation({
    summary:
      "Tạo 1 kệ chuẩn mới (mã KA-D1-P02-T03-1) + toàn bộ ô, mỗi tầng 1 size, mỗi ô 1 màu.", description: "Thay thế dần endpoint generate cũ.",
  })
  async createRack(
    @Param('zoneId') zoneId: string,
    @Body() dto: CreateRackDto,
  ): Promise<BinLocationResponse[]> {
    const docs = await this.warehouseService.createRack(zoneId, dto);
    return docs.map(toBinLocationResponse);
  }

  @Post('zones/:zoneId/racks/cells')
  @Roles(UserRole.ADMIN)
  @ApiOperation({
    summary: 'Thêm ô vào 1 tầng của kệ đã có (tầng cũ hoặc tầng mới).',
    description: 'Ô mới nối tiếp sau ô cuối của tầng, ô cũ không đổi. 404 WH_RACK_NOT_FOUND, 409 WH_TIER_FULL, 409 WH_BIN_WRONG_CATEGORY. Trả các ô vừa tạo.',
  })
  async addRackCells(@Param('zoneId') zoneId: string, @Body() dto: AddRackCellsDto): Promise<BinLocationResponse[]> {
    return (await this.warehouseService.addRackCells(zoneId, dto)).map(toBinLocationResponse);
  }

  @Post('warehouses/:warehouseId/rack-requests')
  @HttpCode(HttpStatus.OK)
  @Roles(UserRole.ADMIN, UserRole.WAREHOUSE_STAFF)
  @ApiOperation({
    summary: 'Báo Admin: khu hết ô cho 1 loại hàng, cần thêm ô hoặc thêm kệ.',
    description: 'Cùng khu + cùng loại chỉ gửi 1 lần trong 30 phút; trong lúc đó trả sent = false.',
  })
  async requestRack(
    @Param('warehouseId') warehouseId: string,
    @Body() dto: RackRequestDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<{ sent: boolean }> {
    this.assertObjectId(warehouseId, 'warehouseId');
    return this.warehouseService.requestRack(warehouseId, dto, user.email);
  }

  @Delete('zones/:zoneId/racks/permanent')
  @Roles(UserRole.ADMIN)
  @ApiOperation({
    summary:
      "XOÁ HẲN nguyên KỆ hoặc nguyên DÃY tạo nhầm trong 1 lần gọi.", description: "?aisle=D1 (cả dãy) | &side=P (1 bên) | &bay=2 (đúng 1 kệ). Tất cả hoặc không gì: có 1 ô đã có hàng/nhập–xuất → 409 WH_HAS_STOCK / WH_HAS_HISTORY, không xoá ô nào.",
  })
  async purgeRack(
    @Param('zoneId') zoneId: string,
    @Query() query: PurgeRackQueryDto,
  ): Promise<PurgeResult> {
    return this.warehouseService.purgeRack(zoneId, query);
  }

  @Patch('bin-locations/:binId')
  @Roles(UserRole.ADMIN)
  @ApiOperation({
    summary:
      "Sửa sức chứa + danh mục/size/màu đăng ký của 1 ô.", description: "KHÔNG sửa được mã ô.",
  })
  async updateBin(
    @Param('binId') binId: string,
    @Body() dto: UpdateBinDto,
  ): Promise<BinLocationResponse> {
    return toBinLocationResponse(
      await this.warehouseService.updateBin(binId, dto),
    );
  }

  @Get('warehouses/:warehouseId/putaway-suggestions')
  @Roles(UserRole.ADMIN, UserRole.WAREHOUSE_STAFF)
  @ApiOperation({
    summary: "06/12/2026 — Gợi ý chia 1 mã hàng (số lượng lớn) vào nhiều ô.",
    description:
      "Ô đang chứa đúng mã này còn chỗ → ô trống đúng danh mục → ô trống chưa đặt danh mục; không gợi ý ô chứa mã khác, không xếp vượt sức chứa. `shortfall` > 0 = kho không đủ chỗ. Dòng có `assignmentId` gửi phiếu nhập bằng `assignment_id`; dòng `assignmentId: null` gửi `bin_location_id` + sàn + shop + SKU + `assign_if_missing: true` + `confirm_other_bin: true`.",
  })
  async suggestPutaway(
    @Param('warehouseId') warehouseId: string,
    @Query() q: PutawaySuggestionsQueryDto,
  ): Promise<PutawaySuggestion> {
    this.assertObjectId(warehouseId, 'warehouseId');
    return this.warehouseService.suggestPutaway(warehouseId, q);
  }

  @Get('warehouses/:warehouseId/bin-suggestions')
  @Roles(UserRole.ADMIN, UserRole.WAREHOUSE_STAFF)
  @ApiOperation({
    summary:
      "Gợi ý ô xếp hàng theo danh mục (bắt buộc), size, màu.", description: "Chỉ gợi ý ô còn chỗ.",
  })
  async suggestBins(
    @Param('warehouseId') warehouseId: string,
    @Query() q: BinSuggestionsQueryDto,
  ): Promise<
    {
      bin: BinLocationResponse;
      matchLevel: 1 | 2 | 3;
      usedUnits: number;
      freeCapacity: number | null;
    }[]
  > {
    const rows = await this.warehouseService.suggestBins(warehouseId, {
      category_code: q.category_code,
      size: q.size,
      color_code: q.color_code,
    });
    return rows.map((r) => ({ ...r, bin: toBinLocationResponse(r.bin) }));
  }
  // ===================================================================
  // K3 (27/09/2026) — SỔ CÁI, CHUYỂN Ô, BỎ GÁN (09/12/2026 — bỏ kiểm kê)
  // ===================================================================

  @Post('warehouses/:warehouseId/sku-bin-assignments/:assignmentId/transfer')
  @Roles(UserRole.ADMIN, UserRole.WAREHOUSE_STAFF)
  @ApiOperation({
    summary:
      "Chuyển hàng sang ô khác cùng kho (trừ nguồn + cộng đích + 2 dòng sổ cái, 1 transaction).",
  })
  async transferStock(
    @Param('warehouseId') warehouseId: string,
    @Param('assignmentId') assignmentId: string,
    @Body() dto: TransferStockDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<{ from: SkuBinAssignmentResponse; to: SkuBinAssignmentResponse }> {
    const { from, to } = await this.warehouseService.transferStock(
      warehouseId,
      assignmentId,
      dto,
      user.userId,
    );
    return { from: toAssignmentResponse(from), to: toAssignmentResponse(to) };
  }

  @Patch('warehouses/:warehouseId/sku-bin-assignments/:assignmentId')
  @Roles(UserRole.ADMIN)
  @ApiOperation({
    summary:
      "SỬA GÁN NHẦM: dời SKU sang ô đúng (cùng kho).", description: "Ô hết hàng → chỉ đổi ô; ô còn hàng → chuyển toàn bộ (ghi sổ cái) rồi bỏ dòng cũ. Trả về dòng ở ô đích.",
  })
  async moveAssignment(
    @Param('warehouseId') warehouseId: string,
    @Param('assignmentId') assignmentId: string,
    @Body() dto: MoveAssignmentDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<SkuBinAssignmentResponse> {
    return toAssignmentResponse(
      await this.warehouseService.moveAssignment(warehouseId, assignmentId, dto, user.userId),
    );
  }

  @Patch('warehouses/:warehouseId/sku-bin-assignments/:assignmentId/min-quantity')
  @Roles(UserRole.ADMIN)
  @ApiOperation({
    summary: "06/12/2026 — Đặt mức tối thiểu của mã ở ô lấy hàng. 10/12/2026 — ĐÃ BỎ: luôn 400 WH_MIN_QUANTITY_FIXED.",
    description: "10/12/2026 (Thuận chốt) — ngưỡng bổ sung cố định: ô lấy hàng còn dưới 5 là vào GET .../replenishment-suggestions; khu dự trữ hết mã thì báo nhập lô mới. Route giữ lại để web / app cũ nhận câu báo rõ.",
  })
  async setMinQuantity(
    @Param('warehouseId') warehouseId: string,
    @Param('assignmentId') assignmentId: string,
    @Body() dto: SetMinQuantityDto,
  ): Promise<SkuBinAssignmentResponse> {
    return toAssignmentResponse(await this.warehouseService.setMinQuantity(warehouseId, assignmentId, dto.min_quantity));
  }

  @Get('warehouses/:warehouseId/replenishment-suggestions')
  @Roles(UserRole.ADMIN, UserRole.WAREHOUSE_STAFF, UserRole.STORE_OWNER)
  @ApiOperation({
    summary: "06/12/2026 — Danh sách ô lấy hàng cần bổ sung từ khu dự trữ.",
    description:
      "Ô khu lấy hàng có mức tối thiểu mà tồn ≤ mức đó, gấp nhất trước. `sources` = chuyển từ ô dự trữ nào bao nhiêu (lô cũ nhất trước) — thực hiện bằng POST .../sku-bin-assignments/{sources[].assignmentId}/transfer với `to_bin_location_id` = binLocationId. `suggestedQuantity` = 0: khu dự trữ hết mã này, cần nhập từ NCC.",
  })
  async replenishmentSuggestions(@Param('warehouseId') warehouseId: string): Promise<ReplenishmentSuggestion[]> {
    this.assertObjectId(warehouseId, 'warehouseId');
    return this.warehouseService.replenishmentSuggestions(warehouseId);
  }

  @Post('warehouses/:warehouseId/replenishment/:assignmentId/confirm')
  @Roles(UserRole.ADMIN, UserRole.WAREHOUSE_STAFF)
  @ApiOperation({
    summary: '09/12/2026 — Bấm "Bổ sung": chuyển từ khu dự trữ lên đầy ô lấy hàng.',
    description:
      'assignmentId = dòng tồn ở ô lấy hàng (replenishment-suggestions[].assignmentId). Chuyển trên sổ từ ô dự trữ cùng mã (lô cũ nhất trước) tới đầy sức chứa. 409 WH_NOTHING_TO_REPLENISH khi ô chưa dưới ngưỡng hoặc dự trữ đã hết mã này.',
  })
  async confirmReplenishment(
    @Param('warehouseId') warehouseId: string,
    @Param('assignmentId') assignmentId: string,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<ReplenishmentResult> {
    this.assertObjectId(warehouseId, 'warehouseId');
    this.assertObjectId(assignmentId, 'assignmentId');
    return this.warehouseService.confirmReplenishment(warehouseId, assignmentId, user.userId);
  }

  @Get('warehouses/:warehouseId/reserve-stock')
  @Roles(UserRole.ADMIN, UserRole.WAREHOUSE_STAFF, UserRole.STORE_OWNER)
  @ApiOperation({
    summary: '09/12/2026 — Bảng khu dự trữ: mỗi mã 1 dòng (ô dự trữ, tồn, tối đa 500, còn chỗ, trạng thái).',
    description: 'status: out = hết, low = sắp hết (< 5), full = đầy 500, ok = còn hàng. Kho chưa có khu dự trữ → [].',
  })
  async reserveStock(@Param('warehouseId') warehouseId: string): Promise<ReserveStockRow[]> {
    this.assertObjectId(warehouseId, 'warehouseId');
    return this.warehouseService.reserveStock(warehouseId);
  }

  @Delete('warehouses/:warehouseId/sku-bin-assignments/:assignmentId')
  @Roles(UserRole.ADMIN)
  @ApiOperation({
    summary:
      "Bỏ gán SKU khỏi ô (chỉ khi tồn = 0).", description: "Sổ cái cũ giữ nguyên.",
  })
  async unassign(
    @Param('warehouseId') warehouseId: string,
    @Param('assignmentId') assignmentId: string,
  ): Promise<{ success: true }> {
    await this.warehouseService.unassign(warehouseId, assignmentId);
    return { success: true };
  }

  @Get('warehouses/:warehouseId/sku-bin-assignments/:assignmentId/movements')
  @Roles(UserRole.ADMIN, UserRole.WAREHOUSE_STAFF, UserRole.STORE_OWNER)
  @ApiOperation({
    summary:
      "Sổ cái của 1 SKU trên 1 ô (mới -> cũ): nhập, lấy, kiểm kê, chuyển, hoàn.",
  })
  async listMovements(
    @Param('warehouseId') warehouseId: string,
    @Param('assignmentId') assignmentId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Query('limit') limit?: string,
  ): Promise<Record<string, unknown>[]> {
    const showCost = canSeeMoney(user.role);
    const docs = await this.warehouseService.listMovements(
      warehouseId,
      assignmentId,
      Number(limit) || 100,
    );
    return docs.map((m) => ({
      id: m._id.toString(),
      type: m.type,
      masterSku: m.master_sku, // K4b
      delta: m.delta,
      quantityBefore: m.quantity_before,
      quantityAfter: m.quantity_after,
      reasonCode: m.reason_code,
      note: m.note,
      refType: m.ref_type,
      refId: m.ref_id,
      // 15/10/2026 — lô bị ảnh hưởng (dòng cũ: rỗng)
      lots: m.lot_allocations.map((l) => ({
        lotId: l.lot_id.toString(),
        lotCode: l.lot_code,
        receivedAt: l.received_at,
        quantity: l.quantity,
        ...unitCostView(l, showCost),
      })),
      actorId: m.actor_id,
      createdAt: m.created_at,
    }));
  }

  // ===================================================================
  // 15/10/2026 — PHIẾU NHẬP THEO LÔ + TỒN THEO LÔ (FIFO theo ngày nhập)
  // ===================================================================

  @Post('warehouses/:warehouseId/receipts')
  @Roles(UserRole.ADMIN, UserRole.WAREHOUSE_STAFF)
  @ApiOperation({
    summary:
      "Phiếu nhập kho theo LÔ (nhiều SKU, cùng mã lô + ngày nhập).", description: "Lấy hàng/đóng gói trừ lô có ngày nhập CŨ NHẤT trước (FIFO). bắt buộc `document_photo_urls` (ảnh phiếu NCC); gửi `ocr_scan_id` + `lines[].ocr_line_index` để đối chiếu, dòng lệch phải có `mismatch_reason_code` (07/12: chọn từ danh sách, `other` kèm `mismatch_reason_note`). 06/12/2026: `supplier_document_no` (số phiếu NCC) trùng → 409 WH_RECEIPT_DOCUMENT_REUSED; bỏ trống → vẫn lưu, `warnings` có DOCUMENT_NO_MISSING. Hàng mềm xếp vượt sức chứa tối đa +30% (409 WH_BIN_OVER_CAPACITY_LIMIT). Giá khác lần nhập trước → 409 WH_UNIT_COST_CHANGED (`details.changes`), gửi `confirm_cost_change: true` để lưu.",
  })
  async createReceipt(
    @Param('warehouseId') warehouseId: string,
    @Body() dto: CreateStockReceiptDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<StockReceiptResponse> {
    this.assertObjectId(warehouseId, 'warehouseId');
    const receipt = await this.warehouseService.createReceipt(warehouseId, dto, user.userId, { isAdmin: user.role === UserRole.ADMIN, showCost: canSeeMoney(user.role) }); // 07/12/2026 (10.3)
    this.warehouseService.notifyStockIn('phiếu nhập kho'); // 22/10/2026
    return toReceiptResponse(receipt, canSeeMoney(user.role));
  }

  @Get('warehouses/:warehouseId/receipts')
  @Roles(UserRole.ADMIN, UserRole.WAREHOUSE_STAFF, UserRole.STORE_OWNER)
  @ApiOperation({ summary: "Danh sách phiếu nhập của kho (mới nhất trước).", description: "`?ocr_status=mismatch` = chỉ phiếu lệch số với phiếu NCC. `?flagged=true` = phiếu cần xem lại CHƯA bấm \"Đã kiểm\" (thiếu/khác số phiếu NCC, xếp vượt sức chứa, 07/12: chưa đối chiếu AI)." })
  async listReceipts(
    @Param('warehouseId') warehouseId: string,
    @Query() query: ListStockReceiptsQueryDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<StockReceiptResponse[]> {
    this.assertObjectId(warehouseId, 'warehouseId');
    const docs = await this.warehouseService.listReceipts(warehouseId, query.limit ?? 50, query.ocr_status, query.flagged === 'true');
    const showCost = canSeeMoney(user.role);
    return docs.map((doc) => toReceiptResponse(doc, showCost));
  }

  @Post('warehouses/:warehouseId/receipts/reject')
  @Roles(UserRole.ADMIN, UserRole.WAREHOUSE_STAFF)
  @ApiOperation({
    summary: '11/12/2026 — "Từ chối lô / Sai lô": hàng NCC giao không khớp phiếu → KHÔNG nhập kho.',
    description:
      'Lưu phiếu `status: rejected` (không cộng tồn) giữ ảnh, NCC, số phiếu, lý do (`reason_code`), số đếm được (`lines`). Số phiếu NCC bị khoá: NCC giao lại phải dùng phiếu mới. ' +
      'Báo Admin + Store Owner. Cần `ocr_scan_id` (hoặc `ocr_attempt_id` khi AI lỗi tạm thời) như phiếu nhập. Số phiếu đã dùng → 409 WH_RECEIPT_DOCUMENT_REUSED.',
  })
  async rejectReceipt(
    @Param('warehouseId') warehouseId: string,
    @Body() dto: RejectStockReceiptDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<StockReceiptResponse> {
    this.assertObjectId(warehouseId, 'warehouseId');
    return toReceiptResponse(await this.warehouseService.rejectReceipt(warehouseId, dto, user.userId), canSeeMoney(user.role));
  }

  @Post('warehouses/:warehouseId/receipts/review')
  @Roles(UserRole.STORE_OWNER, UserRole.ADMIN)
  @ApiOperation({
    summary: '07/12/2026 (10.4) — "Đã kiểm" (không bắt buộc): đánh dấu 1 hoặc nhiều phiếu nhập đã xem ảnh bằng mắt.',
    description: 'Body `{ receipt_ids: string[] }` (1–200). Phiếu đã kiểm ra khỏi `?flagged=true`. Phiếu đã kiểm rồi / không thuộc kho này thì bỏ qua. Trả `{ reviewed }` = số phiếu vừa đánh dấu.',
  })
  async reviewReceipts(
    @Param('warehouseId') warehouseId: string,
    @Body() dto: ReviewReceiptsDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<{ reviewed: number }> {
    this.assertObjectId(warehouseId, 'warehouseId');
    return { reviewed: await this.warehouseService.reviewReceipts(warehouseId, dto.receipt_ids, user.userId) };
  }

  @Get('warehouses/:warehouseId/receipts/:receiptId')
  @Roles(UserRole.ADMIN, UserRole.WAREHOUSE_STAFF, UserRole.STORE_OWNER)
  @ApiOperation({ summary: "Chi tiết 1 phiếu nhập." })
  async getReceipt(
    @Param('warehouseId') warehouseId: string,
    @Param('receiptId') receiptId: string,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<StockReceiptResponse> {
    this.assertObjectId(warehouseId, 'warehouseId');
    return toReceiptResponse(await this.warehouseService.getReceipt(warehouseId, receiptId), canSeeMoney(user.role));
  }

  // ===================================================================
  // 09/12/2026 — XỬ LÝ PHIẾU "CHƯA XÁC MINH ẢNH": Duyệt / Yêu cầu chụp lại ảnh / Huỷ phiếu
  // ===================================================================

  @Get('warehouses/:warehouseId/receipts/:receiptId/actions')
  @Roles(UserRole.ADMIN, UserRole.WAREHOUSE_STAFF, UserRole.STORE_OWNER)
  @ApiOperation({
    summary: '09/12/2026 — Nút nào hiện cho phiếu này (Duyệt / Yêu cầu chụp lại / Huỷ).',
    description: '`canCancel` = false khi đã có sản phẩm của phiếu rời ô (`unitsOut` > 0: lấy hàng, chuyển ô, xuất) — VD nhập 500 đã bán 10 → chỉ Duyệt / Yêu cầu chụp lại.',
  })
  async receiptActions(@Param('warehouseId') warehouseId: string, @Param('receiptId') receiptId: string): Promise<Awaited<ReturnType<WarehouseService['receiptActions']>>> {
    this.assertObjectId(warehouseId, 'warehouseId');
    return this.warehouseService.receiptActions(warehouseId, receiptId);
  }

  @Post('warehouses/:warehouseId/receipts/:receiptId/approve')
  @Roles(UserRole.ADMIN, UserRole.STORE_OWNER)
  @ApiOperation({ summary: '09/12/2026 — Duyệt phiếu: bỏ cờ cần xem lại (Chưa xác minh ảnh / chờ ảnh mới).' })
  async approveReceipt(@Param('warehouseId') warehouseId: string, @Param('receiptId') receiptId: string, @CurrentUser() user: AuthenticatedUser): Promise<StockReceiptResponse> {
    this.assertObjectId(warehouseId, 'warehouseId');
    return toReceiptResponse(await this.warehouseService.approveReceipt(warehouseId, receiptId, user.userId), canSeeMoney(user.role));
  }

  @Post('warehouses/:warehouseId/receipts/:receiptId/request-retake')
  @Roles(UserRole.ADMIN, UserRole.STORE_OWNER)
  @ApiOperation({ summary: '09/12/2026 — Yêu cầu nhân viên lập phiếu chụp lại ảnh (tồn không đổi, phiếu vẫn cần duyệt).' })
  async requestReceiptRetake(
    @Param('warehouseId') warehouseId: string,
    @Param('receiptId') receiptId: string,
    @Body() dto: RequestReceiptRetakeDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<StockReceiptResponse> {
    this.assertObjectId(warehouseId, 'warehouseId');
    return toReceiptResponse(await this.warehouseService.requestReceiptRetake(warehouseId, receiptId, dto.note, user.userId), canSeeMoney(user.role));
  }

  @Post('warehouses/:warehouseId/receipts/:receiptId/photos')
  @Roles(UserRole.ADMIN, UserRole.WAREHOUSE_STAFF)
  @ApiOperation({
    summary: '09/12/2026 — Gửi ảnh phiếu mới cho phiếu đã bị yêu cầu chụp lại.',
    description: 'Chưa ai yêu cầu → 409 WH_RECEIPT_RETAKE_NOT_REQUESTED. Ảnh cũ chuyển sang previousPhotoUrls; phiếu vẫn cần Admin / Store Owner duyệt.',
  })
  async resubmitReceiptPhotos(
    @Param('warehouseId') warehouseId: string,
    @Param('receiptId') receiptId: string,
    @Body() dto: ResubmitReceiptPhotosDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<StockReceiptResponse> {
    this.assertObjectId(warehouseId, 'warehouseId');
    return toReceiptResponse(await this.warehouseService.resubmitReceiptPhotos(warehouseId, receiptId, dto.document_photo_urls, user.userId), canSeeMoney(user.role));
  }

  @Post('warehouses/:warehouseId/receipts/:receiptId/cancel')
  @Roles(UserRole.ADMIN, UserRole.STORE_OWNER)
  @ApiOperation({
    summary: '09/12/2026 — Huỷ phiếu nhập (bắt buộc lý do): trừ đúng lô của phiếu, báo nhân viên lập lại phiếu.',
    description:
      'Chỉ khi chưa có sản phẩm nào của phiếu rời ô; có rồi → 409 WH_RECEIPT_STOCK_ALREADY_OUT. Đang giữ cho đơn mà chưa lấy vẫn huỷ được: giữ chỗ tính lại, nhóm thiếu hàng gắn cờ + báo Store Owner. Số phiếu NCC + ảnh được gỡ khoá để lập lại.',
  })
  async cancelReceipt(
    @Param('warehouseId') warehouseId: string,
    @Param('receiptId') receiptId: string,
    @Body() dto: CancelReceiptDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<StockReceiptResponse> {
    this.assertObjectId(warehouseId, 'warehouseId');
    return toReceiptResponse(await this.warehouseService.cancelReceipt(warehouseId, receiptId, dto.reason, user.userId), canSeeMoney(user.role));
  }

  @Get('warehouses/:warehouseId/lots')
  @Roles(UserRole.ADMIN, UserRole.WAREHOUSE_STAFF, UserRole.STORE_OWNER)
  @ApiOperation({ summary: "Tồn theo lô của kho, lô cũ nhất trước (lọc master_sku / seller_sku / lot_code)." })
  async listLots(
    @Param('warehouseId') warehouseId: string,
    @Query() query: ListStockLotsQueryDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<StockLotResponse[]> {
    this.assertObjectId(warehouseId, 'warehouseId');
    const docs = await this.warehouseService.listLots(warehouseId, query);
    const showCost = canSeeMoney(user.role);
    return docs.map((doc) => toLotResponse(doc, showCost));
  }

  @Get('warehouses/:warehouseId/bin-costs')
  @Roles(...MONEY_ROLES)
  @ApiOperation({
    summary: 'Giá nhập gộp theo từng ô và mã của cả kho: khoảng giá, số lô, tổng giá trị, các mức giá. Chỉ tính lô còn hàng.',
  })
  async listBinCosts(@Param('warehouseId') warehouseId: string): Promise<BinCost[]> {
    this.assertObjectId(warehouseId, 'warehouseId');
    return this.lotCosts.costsByBin(warehouseId);
  }

  @Patch('warehouses/:warehouseId/lots/:lotId/unit-cost')
  @Roles(UserRole.ADMIN)
  @ApiOperation({
    summary:
      'Sửa giá nhập 1 cái của lô, bắt buộc có lý do. Áp cho mọi bản ghi của cùng lần nhập (cất nhiều ô, đã chuyển ô) và lô hàng hoàn lấy giá từ đó. Tiền lời của ngày cũ đổi theo. Trả về các lô đã đổi.',
  })
  async updateLotCost(
    @Param('warehouseId') warehouseId: string,
    @Param('lotId') lotId: string,
    @Body() dto: UpdateLotCostDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<{ lots: StockLotResponse[] }> {
    const lots = await this.lotCosts.updateCost(warehouseId, lotId, dto.unit_cost_vnd, dto.reason, user.userId);
    return { lots: lots.map((lot) => toLotResponse(lot, canSeeMoney(user.role))) };
  }

  @Get('warehouses/:warehouseId/sku-bin-assignments/:assignmentId/lots')
  @Roles(UserRole.ADMIN, UserRole.WAREHOUSE_STAFF, UserRole.STORE_OWNER)
  @ApiOperation({ summary: "Các lô của 1 SKU trên 1 ô, theo đúng thứ tự sẽ xuất (cũ nhất trước)." })
  async listLotsForAssignment(
    @Param('warehouseId') warehouseId: string,
    @Param('assignmentId') assignmentId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Query('include_empty') includeEmpty?: string,
  ): Promise<StockLotResponse[]> {
    const docs = await this.warehouseService.listLotsForAssignment(warehouseId, assignmentId, includeEmpty === 'true');
    const showCost = canSeeMoney(user.role);
    return docs.map((doc) => toLotResponse(doc, showCost));
  }

  private assertObjectId(value: string, name: string): void {
    if (!Types.ObjectId.isValid(value)) {
      throw new AppException(WAREHOUSE_ERROR_CODES.WAREHOUSE_NOT_FOUND, 'Mã không hợp lệ.', HttpStatus.BAD_REQUEST, { [name]: value });
    }
  }
}
