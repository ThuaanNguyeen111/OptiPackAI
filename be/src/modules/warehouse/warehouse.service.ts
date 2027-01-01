import { MarketplaceSkuMapping, MarketplaceSkuMappingDocument } from '../master-skus/schemas/marketplace-sku-mapping.schema';
import { normalizeSellerSku } from '../master-skus/master-skus.service';
import { MasterSku, MasterSkuDocument } from '../master-skus/schemas/master-sku.schema';
import {
  resolveMasterSkus,
  stockAssignmentOrBranches,
  stockFilterFor,
  stockUpsertFilterFor,
} from '../master-skus/stock-key.util';
import { MarketplacePlatform } from '../marketplace-integration/enums/platform.enum';
import { HttpStatus, Injectable, Logger, Optional } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { ClientSession, Connection, Model, Types } from 'mongoose';
import { Warehouse, WarehouseDocument } from './schemas/warehouse.schema';
import {
  WarehouseZone,
  WarehouseZoneDocument,
} from './schemas/warehouse-zone.schema';
import {
  BinLocation,
  BinLocationDocument,
} from './schemas/bin-location.schema';
import {
  SkuBinAssignment,
  SkuBinAssignmentDocument,
} from './schemas/sku-bin-assignment.schema';
import {
  ACTIVE_SELLER_SKU_FILTER,
  ProductMaster,
  ProductMasterDocument,
} from '../product-master/schemas/product-master.schema';
import { CreateWarehouseDto } from './dto/create-warehouse.dto';
import { CreateZoneDto } from './dto/create-zone.dto';
import { AssignSkuBinDto } from './dto/assign-sku-bin.dto';
import { UpdateWarehouseDto } from './dto/update-warehouse.dto';
import { UpdateZoneDto } from './dto/update-zone.dto';
import { MoveAssignmentDto, TransferStockDto } from './dto/stock-operations.dto';
import { InventoryMovement, InventoryMovementDocument, MovementType, StockAdjustReason } from './schemas/inventory-movement.schema';
import { CreateRackDto, PurgeRackQueryDto } from './dto/create-rack.dto';
import { AddRackCellsDto, RackRequestDto } from './dto/add-rack-cells.dto';
import { UpdateBinDto } from './dto/update-bin.dto';
import { CategoriesService } from '../categories/categories.service';
import { LAYOUT_LIMITS, ZONE_CODE_V2_REGEX, buildBinCodeV2, computePickSequence } from './warehouse-layout';
import { LotAllocation, LotUnitCost, PickedLots, StockLot, StockLotDocument } from './schemas/stock-lot.schema';
import { RejectedReceiptLine, StockReceipt, StockReceiptDocument, StockReceiptLine } from './schemas/stock-receipt.schema';
import type { RejectStockReceiptDto } from './dto/receipt-actions.dto';
import { MONEY_ROLES } from '../../common/utils/money-visibility.util';
import { costChangeNotice, type CostChange } from './cost-change.util';
import { OldestLotInfo, StockLotLedger, fifoDateOf, generateLotCode, lotSkuKey, trimOrNull, unitCostOf, type LotSku } from './stock-lot.ledger';
import { CreateStockReceiptDto, ListStockLotsQueryDto } from './dto/stock-receipt.dto';
import { ReceiptOcrService, type ResolvedOcrChecks } from '../receipt-ocr/receipt-ocr.service';
import { RECEIPT_OCR_ERROR_CODES } from '../receipt-ocr/receipt-ocr.errors';
import type { OcrStatus } from '../receipt-ocr/schemas/receipt-ocr-scan.schema';
import { sellerSkuEqualsIgnoreCase, sellerSkuMatch, stockKeyOf } from '../master-skus/stock-key.util';
import { resolveSupplierDocument, type ResolvedSupplierDocument } from './supplier-document.util';
import { NotificationsService } from '../notifications/notifications.service';
import { NotificationType } from '../notifications/enums/notification-type.enum';
import { GroupFulfillmentStatus } from '../order-groups/enums/group-fulfillment-status.enum';
import { UserRole } from '../../common/enums/user-role.enum';

/** 06/12/2026 — nhóm đơn đã rời kho (hoặc kết thúc): không chặn tắt kho. */
const WAREHOUSE_CLOSED_GROUP_STATUSES: string[] = [
  GroupFulfillmentStatus.SHIPPED,
  GroupFulfillmentStatus.DELIVERED,
  GroupFulfillmentStatus.RETURNING,
  GroupFulfillmentStatus.RETURNED,
  GroupFulfillmentStatus.CANCELED,
];

/** 06/12/2026 — hàng mềm được xếp vượt sức chứa ô tối đa 30% (đã xác nhận force). */
export const SOFT_OVER_CAPACITY_RATIO = 0.3;
/** 09/12/2026 — khu dự trữ: mỗi mã (1 màu + 1 size) giữ tối đa 500 ở khu dự trữ; ô dự trữ lấy luôn sức chứa này. */
export const RESERVE_MAX_PER_SKU = 500;
/** 09/12/2026 — bảng khu dự trữ: dưới mức này là "Sắp hết". */
export const RESERVE_LOW_THRESHOLD = 5;
/**
 * 10/12/2026 (Thuận chốt) — sức chứa tối đa khi tạo / sửa ô: ô khu lấy hàng ≤ 30 (1 ô kệ tay không chứa tới 100.000),
 * ô khu dự trữ ≤ 500 (= RESERVE_MAX_PER_SKU, mỗi mã 1 ô dự trữ). Ô tạo trước 10/12 vượt mức giữ nguyên.
 */
export const PICK_BIN_MAX_CAPACITY = 30;
export const RESERVE_BIN_MAX_CAPACITY = RESERVE_MAX_PER_SKU;
/**
 * 10/12/2026 (Thuận chốt) — ngưỡng bổ sung CỐ ĐỊNH cho mọi ô lấy hàng, bỏ ngưỡng nhập tay (min_quantity):
 * tồn ô < 5 → bổ sung từ ô dự trữ của mã tới đầy ô; khu dự trữ hết mã → báo nhập lô mới.
 * Ô sức chứa ≤ 5 thì ngưỡng là sức chứa (VD ô chứa 3: còn 2 là cần bổ sung) để không báo mãi khi ô đã đầy.
 */
export const PICK_REFILL_BELOW = 5;
/**
 * 10/12/2026 (Thuận chốt) — KHU LƯU TRỮ NẰM NGOÀI KỆ: mỗi kho 1 khu hệ thống + 1 ô hệ thống (tự tạo khi phiếu nhập
 * đầu tiên tràn ô lấy hàng). Mỗi mã 1 dòng tồn ở ô này, tối đa RESERVE_MAX_PER_SKU; không có dãy / kệ / sức chứa ô.
 * Hiển thị như bảng Vật liệu đóng gói (GET .../reserve-stock), ẩn khỏi Cấu hình kho.
 */
export const STORAGE_ZONE_CODE = 'LUU-TRU';
export const STORAGE_BIN_CODE = 'LUU-TRU';

/** Ngày nhập được phép lệch lên tương lai tối đa (đồng hồ máy khách lệch). */
const RECEIVED_AT_FUTURE_TOLERANCE_MS = 5 * 60 * 1000;
// 07/12/2026 (10.3) — ngày nhập lùi tối đa 30 ngày (tính theo ngày lịch giờ VN, UTC+7); Admin kèm lý do được lùi hơn.
const RECEIVED_AT_MAX_AGE_DAYS = 30;
/** 02/01/2027 — cùng khu + cùng loại hàng chỉ báo Admin "hết ô" 1 lần trong khoảng này. */
const RACK_REQUEST_COOLDOWN_MS = 30 * 60 * 1000;
const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
/** 00:00 giờ VN của (hôm nay − 30 ngày). VD now = 07/12 12:00 VN → 07/11 00:00 VN. */
export function earliestReceivedAt(now: Date): Date {
  const vn = new Date(now.getTime() + VN_OFFSET_MS);
  return new Date(Date.UTC(vn.getUTCFullYear(), vn.getUTCMonth(), vn.getUTCDate() - RECEIVED_AT_MAX_AGE_DAYS) - VN_OFFSET_MS);
}
function formatVnDate(d: Date): string {
  const vn = new Date(d.getTime() + VN_OFFSET_MS);
  return `${String(vn.getUTCDate()).padStart(2, '0')}/${String(vn.getUTCMonth() + 1).padStart(2, '0')}/${String(vn.getUTCFullYear())}`;
}

export interface PickingLot {
  lot_code: string;
  received_at: Date;
  quantity_remaining: number;
}

// K1 (26/09/2026) — document khu/kệ tạo TRƯỚC K1 không có field is_active.
// Lọc bằng `$ne: false` (không phải `is_active: true`) để document cũ vẫn
// được coi là đang hoạt động — tương thích ngược, không cần migration.
const ACTIVE_ONLY = { is_active: { $ne: false } } as const;
import { WAREHOUSE_ERROR_CODES } from './warehouse.errors';
import { BIN_OCCUPANCY_VALUES, binOccupancy, isBinOccupancy, type BinOccupancy } from './bin-occupancy.util';
import { AppException } from '../../common/exceptions/app-exception';
import { findDistrict, findProvince, warehouseCodeFor, warehouseCodeSeq, type VnDistrict, type VnProvince } from './vn-admin-units';
import { OrderGroupsService } from '../order-groups/order-groups.service';
import { StockReservationService } from '../order-groups/stock-reservation.service';
import { PickableItem, PickedBinStock } from '../../common/interfaces/packaging.interface';
import { BACKDATE_REASONS, DOCUMENT_NO_MISMATCH_REASONS, MISMATCH_REASONS, PARTIAL_REASONS, REJECT_LOT_REASONS, reasonText } from '../../common/reasons/reason-codes';

/** 10/12/2026 — đủ thông tin để xác định 1 mã tồn (SKU nội bộ, hoặc SKU sàn + shop khi chưa nối). */
interface StockSkuRef {
  master_sku?: string | null;
  platform: string;
  shop_id: string;
  seller_sku: string;
}

/** 06/12/2026 — dòng tồn sẽ tạo mới khi lưu phiếu nhập (dòng `assign_if_missing`). */
interface NewReceiptAssignment {
  _id: Types.ObjectId;
  warehouse_id: Types.ObjectId;
  bin_location_id: Types.ObjectId;
  platform: MarketplacePlatform;
  shop_id: string;
  seller_sku: string;
  master_sku: string | null;
}

/** Phần hàng của phiếu nhập vào 1 dòng tồn (sau khi gộp dòng trùng ô và chia phần dư sang Khu lưu trữ). */
interface ReceiptEntry {
  doc: SkuBinAssignmentDocument | NewReceiptAssignment;
  quantity: number;
  isNew: boolean;
  keepExtra?: boolean;
  unitCostVnd?: number;
}

/** Phần của ô cần để biết ô có nhận một mã hàng hay không. */
interface BinForSku {
  _id: Types.ObjectId;
  bin_code: string;
  zone_id?: Types.ObjectId;
  is_system?: boolean | null;
  designated?: { category_code?: string };
}

/** Giá vừa gõ của một mã và các dòng phiếu mang giá đó. */
interface TypedCost {
  sku: LotSku;
  unitCostVnd: number;
  lineIndexes: number[];
}

/** Giá người nhập kho ghi trên phiếu. */
function enteredCost(unitCostVnd: number | undefined): LotUnitCost | undefined {
  return unitCostVnd === undefined ? undefined : { unit_cost_vnd: unitCostVnd, unit_cost_source: 'entered' };
}

/** 06/12/2026 — 1 ô trong gợi ý chia lô (GET .../putaway-suggestions). */
export interface PutawayAllocation {
  binLocationId: string;
  binCode: string;
  zoneId: string;
  /** Dòng tồn của mã này ở ô (null = ô trống, phiếu gửi bin_location_id + assign_if_missing). */
  assignmentId: string | null;
  currentQuantity: number;
  capacity: number | null;
  freeCapacity: number | null;
  quantity: number;
  matchesCategory: boolean;
  /** Ô thuộc khu dự trữ (10/12/2026: ô lấy hàng đầy rồi phần dư mới cất vào đây). */
  inReserve: boolean;
}

export interface PutawaySuggestion {
  masterSku: string | null;
  categoryCode: string | null;
  quantity: number;
  allocated: number;
  /** Số còn thiếu chỗ (kho không đủ ô trống / ô còn chỗ / khu dự trữ đã đủ RESERVE_MAX_PER_SKU). */
  shortfall: number;
  /** 10/12/2026 — khu dự trữ giữ tối đa bao nhiêu cho mỗi mã (RESERVE_MAX_PER_SKU = 500). */
  reserveLimit: number;
  /** 10/12/2026 — mã này đang có bao nhiêu ở khu dự trữ của kho. */
  reserveHeld: number;
  /** 10/12/2026 — phần của `shortfall` do khu dự trữ chạm giới hạn mỗi mã (0 = thiếu chỗ không do giới hạn). */
  reserveCapped: number;
  allocations: PutawayAllocation[];
}

/** 06/12/2026 — 1 ô lấy hàng cần bổ sung (GET .../replenishment-suggestions). */
export interface ReplenishmentSuggestion {
  assignmentId: string;
  binLocationId: string;
  binCode: string;
  masterSku: string | null;
  sellerSku: string;
  quantityOnHand: number;
  /** 10/12/2026 — ngưỡng cố định của ô: PICK_REFILL_BELOW (5), hoặc sức chứa nếu ô chứa ≤ 5 (tồn < số này là cần bổ sung). */
  minQuantity: number | null;
  /**
   * 09/12/2026 — vì sao cần bổ sung: `below_min` = tồn ô < ngưỡng cố định (10/12/2026, trước là ≤ ngưỡng nhập tay); `short_for_orders` = tổng tồn ở kệ lấy hàng
   * của mã ít hơn số đang giữ cho đơn (chưa lấy). Có thể có cả 2.
   */
  reasons: ('below_min' | 'short_for_orders')[];
  /** Số đang giữ cho đơn (chưa lấy) của mã trong kho; 0 = không có đơn giữ. */
  reservedForOrders: number;
  /** Tổng tồn của mã ở các ô khu lấy hàng (không tính khu dự trữ). */
  pickOnHand: number;
  /** Bổ sung tới mức này (sức chứa ô; ô không giới hạn = gấp đôi mức tối thiểu). */
  targetQuantity: number;
  /** Tổng số gợi ý chuyển (≤ hàng còn ở khu dự trữ). 0 = khu dự trữ hết mã này → cần nhập từ NCC. */
  suggestedQuantity: number;
  reserveAvailable: number;
  /** Chuyển từ đâu (lô cũ nhất trước): gọi POST .../sku-bin-assignments/{assignmentId}/transfer. */
  sources: { assignmentId: string; binLocationId: string; binCode: string; quantityOnHand: number; quantity: number }[];
}

/** 09/12/2026 — 1 dòng bảng khu dự trữ (GET .../reserve-stock): mỗi mã 1 ô dự trữ, tối đa RESERVE_MAX_PER_SKU. */
export interface ReserveStockRow {
  assignmentId: string;
  binLocationId: string;
  binCode: string;
  masterSku: string | null;
  sellerSku: string;
  quantityOnHand: number;
  maxQuantity: number;
  freeSpace: number;
  /** out = hết (0), low = sắp hết (< 5), full = đầy (= tối đa), ok = còn hàng. */
  status: 'out' | 'low' | 'full' | 'ok';
  /** 10/12/2026 — ngưỡng "Sắp hết" (dưới số này). */
  lowThreshold: number;
  /** 10/12/2026 — true = dòng ở Khu lưu trữ mới (ngoài kệ); false = ô của khu dự trữ cũ (chờ chuyển bằng script). */
  inStorage: boolean;
}

/** 09/12/2026 — kết quả bấm "Bổ sung" 1 ô lấy hàng từ khu dự trữ. */
export interface ReplenishmentResult {
  assignmentId: string;
  binCode: string;
  moved: number;
  quantityOnHand: number;
  transfers: { fromAssignmentId: string; fromBinCode: string; quantity: number }[];
}

/** 10/10/2026 — số bản ghi đã xoá hẳn (DELETE .../permanent). */
export interface PurgeResult {
  warehouses: number;
  zones: number;
  bins: number;
  assignments: number;
}

// 🔄 21/09/2026: dựa trên PickableItem (không bắt hồ sơ đóng gói).
/** AOFP-359 — 1 ô kệ kèm tình trạng chứa hàng (danh sách ô theo kho / theo khu). */
export interface BinWithOccupancy {
  bin: BinLocationDocument;
  assignedSkuCount: number;
  quantityOnHandTotal: number;
  occupancy: BinOccupancy;
}

export interface PickingListItem extends PickableItem {
  zone_code: string;
  bin_code: string;
  // MỚI (29/09/2026, Mục 9.5) — CHỈ có mặt khi trả về từ
  // getEnrichedPickingListForGroups() (nhiều nhóm gộp); route 1-nhóm cũ
  // (getEnrichedPickingList()) không set field này, giữ nguyên shape cũ.
  order_group_id?: string;
  pick_sequence: number | null; // K2 — null = kệ chuẩn cũ (v1) hoặc chưa gán vị trí
  master_sku: string | null; // K4b — SKU nội bộ nếu SKU sàn đã nối (tồn tính chung)
  bin_location_id: string | null; // K3 — ô CHÍNH nên lấy (gửi kèm khi quét pick-item)
  // K3 — 1 SKU nhiều ô. 23/12/2026: zone_type để web biết ô nào là khu lưu trữ.
  other_bins: { bin_location_id: string; bin_code: string; zone_type: 'pick' | 'reserve'; quantity_on_hand: number; oldest_lot: PickingLot | null }[];
  /** 15/10/2026 — lô cũ nhất còn hàng ở ô chính (FIFO theo ngày nhập); null = chưa có lô/chưa gán. */
  oldest_lot: PickingLot | null;
  /**
   * 21/12/2026 — số còn phải lấy chia theo ô, đúng thứ tự nên đi (khu lấy hàng trước, rồi khu dự trữ,
   * lô cũ trước). VD cần 25, ô chính có 20 → [{ô chính, 20}, {ô dự trữ, 5}]. Rỗng khi đã lấy đủ.
   */
  pick_plan: PickPlanStep[];
  /** 21/12/2026 — phần còn phải lấy mà các ô trong kho không đủ (0 = đủ). */
  pick_plan_shortfall: number;
  /** 23/12/2026 — ô đã lấy trong lượt này: tồn ô trước và sau khi lấy. */
  picked_bins: (PickedBinStock & { bin_code: string })[];
}

export interface PickPlanStep {
  bin_location_id: string;
  bin_code: string;
  zone_type: 'pick' | 'reserve';
  quantity: number;
  quantity_on_hand: number;
}

/**
 * ===================================================================
 * warehouse.service.ts — MỚI (2026-09-09)
 * ===================================================================
 * Toàn bộ mô hình 4 tầng (Warehouse -> Zone -> BinLocation ->
 * SkuBinAssignment) + Picking List sắp xếp theo lộ trình vật lý — ĐÚNG
 * thiết kế đã chốt sẵn trong CLAUDE.md, mục "Nghiên cứu Actor & Hệ
 * thống Kho vị trí" — implement không đổi ý giữa chừng.
 * ===================================================================
 */
@Injectable()
export class WarehouseService {
  private readonly logger = new Logger(WarehouseService.name);
  private readonly rackRequestedAt = new Map<string, number>();

  constructor(
    @InjectModel(Warehouse.name)
    private readonly warehouseModel: Model<WarehouseDocument>,
    @InjectModel(WarehouseZone.name)
    private readonly zoneModel: Model<WarehouseZoneDocument>,
    @InjectModel(BinLocation.name)
    private readonly binModel: Model<BinLocationDocument>,
    @InjectModel(SkuBinAssignment.name)
    private readonly assignmentModel: Model<SkuBinAssignmentDocument>,
    @InjectModel(ProductMaster.name)
    private readonly productMasterModel: Model<ProductMasterDocument>,
    private readonly orderGroupsService: OrderGroupsService,
    // K1 — transaction cho vô hiệu hóa dây chuyền kho -> khu -> kệ
    @InjectConnection() private readonly connection: Connection,
    // K2 — kiểm tra danh mục cấp 2 + thang size khi tạo kệ/đăng ký ô
    private readonly categoriesService: CategoriesService,
    // K3 — sổ cái biến động kho
    @InjectModel(InventoryMovement.name)
    private readonly movementModel: Model<InventoryMovementDocument>,
    // K4b — tra SKU sàn -> SKU nội bộ (đường lùi: chưa nối thì tính theo SKU sàn)
    @InjectModel(MarketplaceSkuMapping.name)
    private readonly mappingModel: Model<MarketplaceSkuMappingDocument>,
    // 15/10/2026 — lô hàng + phiếu nhập (FIFO theo ngày nhập). @Optional để unit
    // test cũ không đăng ký 2 model này vẫn chạy (sổ lô thành no-op).
    @Optional() @InjectModel(StockLot.name)
    private readonly lotModel?: Model<StockLotDocument>,
    @Optional() @InjectModel(StockReceipt.name)
    private readonly receiptModel?: Model<StockReceiptDocument>,
    // 22/10/2026 — gán kệ: SKU sàn trùng ĐÚNG mã 1 SKU nội bộ đang dùng → gộp tồn theo SKU nội bộ đó.
    @Optional() @InjectModel(MasterSku.name)
    private readonly masterSkuModel?: Model<MasterSkuDocument>,
    // 11/11/2026 — ảnh phiếu NCC + OCR đối chiếu số lượng. @Optional để spec cũ không vỡ.
    @Optional() private readonly receiptOcr?: ReceiptOcrService,
    // 06/12/2026 — báo Store Owner + Admin khi phiếu nhập xếp vượt sức chứa ô.
    @Optional() private readonly notificationsService?: NotificationsService,
    // 09/12/2026 — huỷ phiếu nhập: tính lại giữ chỗ đơn (StockReservationService không provide trong WarehouseModule
    // vì vòng phụ thuộc → lấy qua ModuleRef lúc chạy). @Optional để spec cũ không vỡ.
    @Optional() private readonly moduleRef?: ModuleRef,
  ) {
    this.lots = new StockLotLedger(lotModel);
  }

  private readonly lots: StockLotLedger;

  /**
   * 06/12/2026 — MỖI LÚC CHỈ 1 KHO HOẠT ĐỘNG: hãng vận chuyển lấy hàng ở 1 địa chỉ, nhóm đơn / giữ chỗ /
   * tồn đẩy lên sàn đều tính theo 1 kho. Đang có kho hoạt động thì kho mới tạo ở trạng thái TẮT
   * (vẫn cấu hình khu, ô được); khi kho cũ trống thì tắt kho cũ, bật kho mới.
   */
  async createWarehouse(dto: CreateWarehouseDto): Promise<WarehouseDocument> {
    // 09/12/2026 — Tỉnh/TP → Quận/Huyện; mã kho WH-{viết tắt}-{số} BE tự sinh (hoặc mã FE đã xem trước, phải còn trống).
    const { province, district } = this.resolveLocation(dto.province_code, dto.district_code);
    const code = dto.warehouse_code ?? (await this.nextWarehouseCode(province));
    if (warehouseCodeSeq(province.abbr, code) === null) {
      throw new AppException(
        WAREHOUSE_ERROR_CODES.WAREHOUSE_CODE_PROVINCE_MISMATCH,
        `Mã kho "${code}" không đúng tỉnh ${province.fullName} — mã kho tỉnh này phải dạng WH-${province.abbr}-001.`,
        HttpStatus.BAD_REQUEST,
        { warehouseCode: code, provinceCode: province.code, abbr: province.abbr },
      );
    }
    if (await this.warehouseModel.exists({ warehouse_code: code })) this.throwWarehouseCodeInUse(code);
    const active = await this.warehouseModel.exists({ is_active: { $ne: false } });
    try {
      return await this.warehouseModel.create({
        warehouse_code: code,
        warehouse_name: dto.warehouse_name,
        address: this.fullAddress(dto.address, district, province),
        street_address: dto.address,
        province_code: province.code,
        district_code: district.code,
        is_active: !active,
      });
    } catch (error: unknown) {
      // BỔ SUNG (16/09/2026) — báo cáo thật: trước đây lỗi trùng
      // warehouse_code rơi thẳng ra MongoServerError thô (E11000,
      // 500 Internal Server Error) — FE không bắt được rõ ràng. Bắt
      // đúng mã lỗi MongoDB (code 11000 = duplicate key) và dịch
      // sang AppException nghiệp vụ.
      if (this.isDuplicateKeyError(error)) this.throwWarehouseCodeInUse(code);
      throw error;
    }
  }

  /** 09/12/2026 — mã kho tiếp theo của tỉnh (FE xem trước trên form): WH-HCM-001 → có rồi thì WH-HCM-002… */
  async previewWarehouseCode(provinceCode: string): Promise<{ warehouseCode: string; abbr: string }> {
    const province = findProvince(provinceCode);
    if (!province) this.throwInvalidLocation(`Không có tỉnh/thành phố mã "${provinceCode}".`, { provinceCode });
    return { warehouseCode: await this.nextWarehouseCode(province), abbr: province.abbr };
  }

  private async nextWarehouseCode(province: VnProvince): Promise<string> {
    const rows = await this.warehouseModel
      .find({ warehouse_code: { $regex: `^WH-${province.abbr}-\\d{3}$` } })
      .select('warehouse_code')
      .lean();
    const max = rows.reduce((m, r) => Math.max(m, warehouseCodeSeq(province.abbr, r.warehouse_code) ?? 0), 0);
    return warehouseCodeFor(province.abbr, max + 1);
  }

  private resolveLocation(provinceCode: string, districtCode: string): { province: VnProvince; district: VnDistrict } {
    const province = findProvince(provinceCode);
    if (!province) this.throwInvalidLocation(`Không có tỉnh/thành phố mã "${provinceCode}".`, { provinceCode });
    const district = findDistrict(province, districtCode);
    if (!district) {
      this.throwInvalidLocation(`Quận/huyện mã "${districtCode}" không thuộc ${province.fullName}.`, { provinceCode, districtCode });
    }
    return { province, district };
  }

  /** "123 Nguyễn Thị Thập, Phường Tân Phú" + Quận 7 + TP HCM → địa chỉ đầy đủ in phiếu / gửi hãng vận chuyển. */
  private fullAddress(street: string, district: VnDistrict, province: VnProvince): string {
    return `${street}, ${district.fullName}, ${province.fullName}`;
  }

  private throwInvalidLocation(message: string, details: Record<string, unknown>): never {
    throw new AppException(WAREHOUSE_ERROR_CODES.INVALID_LOCATION, message, HttpStatus.BAD_REQUEST, details);
  }

  private throwWarehouseCodeInUse(code: string): never {
    throw new AppException(
      WAREHOUSE_ERROR_CODES.WAREHOUSE_CODE_IN_USE,
      `Mã kho "${code}" đã được dùng — tải lại để lấy mã mới.`,
      HttpStatus.CONFLICT,
      { warehouseCode: code },
    );
  }

  async listWarehouses(includeInactive = false): Promise<WarehouseDocument[]> {
    // K1 — Admin xem được cả kho đã vô hiệu hóa (để kích hoạt lại).
    return this.warehouseModel.find(includeInactive ? {} : { is_active: true }).lean();
  }

  async createZone(
    warehouseId: string,
    dto: CreateZoneDto,
  ): Promise<WarehouseZoneDocument> {
    // K1 — không cho thêm khu vào kho đã vô hiệu hóa.
    await this.assertWarehouseActive(warehouseId);
    this.assertNotReserveZoneType(dto.zone_type);
    try {
      return await this.zoneModel.create({
        warehouse_id: new Types.ObjectId(warehouseId),
        zone_code: dto.zone_code,
        zone_name: dto.zone_name,
        description: dto.description,
        zone_type: dto.zone_type ?? 'pick', // 06/12/2026 — khu dự trữ / khu lấy hàng
      });
    } catch (error: unknown) {
      if (this.isDuplicateKeyError(error)) {
        throw new AppException(
          WAREHOUSE_ERROR_CODES.ZONE_CODE_IN_USE,
          `Mã khu "${dto.zone_code}" đã tồn tại trong kho này — chọn mã khác.`,
          HttpStatus.CONFLICT,
          { warehouseId, zoneCode: dto.zone_code },
        );
      }
      throw error;
    }
  }

  // BỔ SUNG (16/09/2026) — kiểm tra 1 error object có phải lỗi trùng
  // khóa MongoDB (E11000) hay không, KHÔNG dùng `instanceof MongoServerError`
  // (tránh phải import thêm driver `mongodb` chỉ để check type) — driver
  // Mongo LUÔN gắn field `.code === 11000` cho lỗi loại này, kiểm tra
  // trực tiếp field đó đơn giản, đủ tin cậy.
  private isDuplicateKeyError(error: unknown): boolean {
    return (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      error.code === 11000
    );
  }

  async listZones(
    warehouseId: string,
    includeInactive = false,
  ): Promise<WarehouseZoneDocument[]> {
    // Ép kiểu tường minh sang ObjectId (thay vì để Mongoose tự cast
    // string trong filter) — theo báo cáo thật từ Hải Phượng (16/09):
    // GET không trả ra dữ liệu dù đã tạo thành công (xác nhận qua lỗi
    // "trùng" khi tạo lại) — về lý thuyết Mongoose tự cast string hợp
    // lệ sang ObjectId trong query filter, nhưng ép kiểu tường minh ở
    // đây loại bỏ HOÀN TOÀN nghi ngờ, không có hại gì nếu không phải
    // nguyên nhân thật (Types.ObjectId(x) idempotent nếu x đã đúng).
    if (!Types.ObjectId.isValid(warehouseId)) {
      throw new AppException(
        WAREHOUSE_ERROR_CODES.WAREHOUSE_NOT_FOUND,
        'Mã không hợp lệ.',
        HttpStatus.BAD_REQUEST,
        { warehouseId },
      );
    }
    return this.zoneModel
      .find({
        warehouse_id: new Types.ObjectId(warehouseId),
        is_system: { $ne: true }, // 10/12/2026 — Khu lưu trữ ẩn khỏi Cấu hình kho
        ...(includeInactive ? {} : ACTIVE_ONLY),
      })
      .lean();
  }

  /**
   * BỔ SUNG (16/09/2026) — báo cáo thật từ Hải Phượng: thiếu GET để
   * liệt kê lại bin-locations đã tạo (trước đây chỉ có POST .../generate
   * để TẠO, không có cách nào XEM LẠI danh sách qua API).
   */
  async listBinLocationsByZone(
    zoneId: string,
    includeInactive = false,
  ): Promise<BinLocationDocument[]> {
    if (!Types.ObjectId.isValid(zoneId)) {
      throw new AppException(
        WAREHOUSE_ERROR_CODES.ZONE_NOT_FOUND,
        'Mã không hợp lệ.',
        HttpStatus.BAD_REQUEST,
        { zoneId },
      );
    }
    return this.binModel
      .find({
        zone_id: new Types.ObjectId(zoneId),
        is_system: { $ne: true },
        ...(includeInactive ? {} : ACTIVE_ONLY),
      })
      .lean();
  }

  async listBinLocationsByWarehouse(
    warehouseId: string,
    includeInactive = false,
  ): Promise<BinLocationDocument[]> {
    if (!Types.ObjectId.isValid(warehouseId)) {
      throw new AppException(
        WAREHOUSE_ERROR_CODES.WAREHOUSE_NOT_FOUND,
        'Mã không hợp lệ.',
        HttpStatus.BAD_REQUEST,
        { warehouseId },
      );
    }
    return this.binModel
      .find({
        warehouse_id: new Types.ObjectId(warehouseId),
        is_system: { $ne: true }, // 10/12/2026 — ô Khu lưu trữ ẩn khỏi Cấu hình kho / chọn ô
        ...(includeInactive ? {} : ACTIVE_ONLY),
      })
      .lean();
  }

  /**
   * AOFP-359 — danh sách ô (theo kho hoặc theo khu) kèm số SKU đang gán, tổng tồn và tình trạng
   * chứa hàng; lọc được theo `occupancy`. 1 aggregate trên sku_bin_assignments (index
   * `{warehouse_id, bin_location_id}`), ghép trong bộ nhớ — không query trong vòng lặp.
   */
  async listBinLocationsWithOccupancy(
    scope: { warehouseId: string } | { zoneId: string },
    includeInactive = false,
    occupancy?: string,
    missingCapacity = false, // 07/12/2026 (10.15 d) — chỉ ô CHƯA có sức chứa (danh sách để Admin điền dần)
  ): Promise<BinWithOccupancy[]> {
    if (occupancy !== undefined && occupancy !== '' && !isBinOccupancy(occupancy)) {
      throw new AppException(
        WAREHOUSE_ERROR_CODES.INVALID_OCCUPANCY,
        `Tình trạng ô "${occupancy}" không hợp lệ — chỉ nhận ${BIN_OCCUPANCY_VALUES.join(', ')}.`,
        HttpStatus.BAD_REQUEST,
        { occupancy, allowed: BIN_OCCUPANCY_VALUES },
      );
    }
    const filter = isBinOccupancy(occupancy) ? occupancy : null;
    const bins = 'zoneId' in scope
      ? await this.listBinLocationsByZone(scope.zoneId, includeInactive)
      : await this.listBinLocationsByWarehouse(scope.warehouseId, includeInactive);
    if (bins.length === 0) return [];
    const warehouseIds = [...new Map(bins.map((b) => [b.warehouse_id.toString(), b.warehouse_id])).values()];
    const match: Record<string, unknown> = {
      warehouse_id: warehouseIds.length === 1 ? warehouseIds[0] : { $in: warehouseIds },
      ...('zoneId' in scope ? { bin_location_id: { $in: bins.map((b) => b._id) } } : {}),
    };
    const rows = await this.assignmentModel.aggregate<{ _id: Types.ObjectId | null; sku: number; qty: number }>([
      { $match: match },
      { $group: { _id: '$bin_location_id', sku: { $sum: 1 }, qty: { $sum: '$quantity_on_hand' } } },
    ]);
    const perBin = new Map(rows.filter((r) => r._id).map((r) => [String(r._id), r]));
    const result: BinWithOccupancy[] = [];
    for (const bin of bins) {
      const row = perBin.get(bin._id.toString());
      const quantityOnHandTotal = row?.qty ?? 0;
      const state = binOccupancy(quantityOnHandTotal, bin.capacity ?? null);
      if (filter && state !== filter) continue;
      if (missingCapacity && typeof bin.capacity === 'number') continue;
      result.push({ bin, assignedSkuCount: row?.sku ?? 0, quantityOnHandTotal, occupancy: state });
    }
    return result;
  }

  async listSkuBinAssignmentsByWarehouse(
    warehouseId: string,
  ): Promise<SkuBinAssignmentDocument[]> {
    if (!Types.ObjectId.isValid(warehouseId)) {
      throw new AppException(
        WAREHOUSE_ERROR_CODES.WAREHOUSE_NOT_FOUND,
        'Mã không hợp lệ.',
        HttpStatus.BAD_REQUEST,
        { warehouseId },
      );
    }
    return this.assignmentModel
      .find({ warehouse_id: new Types.ObjectId(warehouseId) })
      .lean();
  }

  /** Tên hồ sơ kho theo SKU sàn — phiếu nhập khớp dòng khi ảnh không in mã. */
  /** AOFP-763 — tên + tính chất đóng gói (hộp hãng, ép được) của SKU, cho danh sách tồn theo kho. */
  async productInfoBySku(
    rows: { platform: string; shop_id: string; seller_sku: string }[],
  ): Promise<Map<string, { name: string | null; hasBrandBox: boolean; compressiblePct: number | null }>> {
    const info = new Map<string, { name: string | null; hasBrandBox: boolean; compressiblePct: number | null }>();
    if (rows.length === 0) return info;
    const shopIds = [...new Set(rows.map((row) => row.shop_id))];
    const skus = [...new Set(rows.map((row) => row.seller_sku))];
    const products = await this.productMasterModel
      .find({ shop_id: { $in: shopIds }, seller_sku: { $in: skus } })
      .select('platform shop_id seller_sku product_name has_brand_box compressible_pct is_fragile')
      .lean();
    for (const product of products) {
      const name = product.product_name?.trim();
      info.set(`${product.platform}|${product.shop_id}|${product.seller_sku}`, {
        // Tên rỗng cũng coi như không có tên.
        name: name === undefined || name === '' ? null : name,
        hasBrandBox: product.has_brand_box === true,
        compressiblePct: product.is_fragile ? null : (product.compressible_pct ?? null),
      });
    }
    return info;
  }

  /**
   * 09/11/2026 (app mobile, BE_MOBILE_CHECKLIST mục 1) — tra 1 ô theo mã vừa
   * quét: trả ô + khu + các dòng tồn đang nằm trên ô. Màn nhập thêm / kiểm kê
   * / chuyển ô trên app bắt đầu bằng quét mã ô; trước đây chỉ có danh sách
   * tồn của cả kho nên app phải tải hết rồi tự lọc.
   * Mã quét được bỏ khoảng trắng 2 đầu; thử đúng mã trước, rồi bản viết hoa
   * (máy quét / bàn phím có thể gửi chữ thường). Ô đã ngừng dùng vẫn trả
   * (`isActive: false`) để app báo rõ thay vì "không tìm thấy".
   */
  async findBinByCode(
    warehouseId: string,
    rawBinCode: string,
  ): Promise<{
    bin: BinLocationDocument;
    zone: { zone_code: string; zone_name: string } | null;
    assignments: SkuBinAssignmentDocument[];
  }> {
    if (!Types.ObjectId.isValid(warehouseId)) {
      throw new AppException(
        WAREHOUSE_ERROR_CODES.WAREHOUSE_NOT_FOUND,
        'Mã không hợp lệ.',
        HttpStatus.BAD_REQUEST,
        { warehouseId },
      );
    }
    const binCode = rawBinCode.trim();
    if (binCode === '' || binCode.length > 64) {
      throw new AppException(
        WAREHOUSE_ERROR_CODES.BIN_NOT_FOUND,
        'Mã ô trống hoặc quá dài.',
        HttpStatus.BAD_REQUEST,
        { binCode: rawBinCode },
      );
    }
    const warehouseOid = new Types.ObjectId(warehouseId);
    const candidates = [...new Set([binCode, binCode.toUpperCase()])];
    const bins = await this.binModel
      .find({ warehouse_id: warehouseOid, bin_code: { $in: candidates } })
      .lean();
    const bin = bins.find((b) => b.bin_code === binCode) ?? bins[0];
    if (!bin) {
      throw new AppException(
        WAREHOUSE_ERROR_CODES.BIN_NOT_FOUND,
        `Không tìm thấy ô "${binCode}" trong kho này.`,
        HttpStatus.NOT_FOUND,
        { warehouseId, binCode },
      );
    }
    const [zone, assignments] = await Promise.all([
      this.zoneModel
        .findById(bin.zone_id)
        .select({ zone_code: 1, zone_name: 1 })
        .lean<{ zone_code: string; zone_name: string } | null>(),
      this.assignmentModel
        .find({ warehouse_id: warehouseOid, bin_location_id: bin._id })
        .sort({ seller_sku: 1 })
        .lean(),
    ]);
    return {
      bin,
      zone: zone ? { zone_code: zone.zone_code, zone_name: zone.zone_name } : null,
      assignments,
    };
  }

  /**
   * BỔ SUNG (14/10/2026) — mã ô (`bin_code`) theo id ô, để response danh sách
   * tồn theo ô trả thêm `binCode` (màn Kho FE đọc `binCode`, trước đây BE không
   * trả nên FE hiện 8 ký tự cuối của id). 1 truy vấn cho cả trang, chỉ lấy
   * `_id` + `bin_code`. Id không còn ô (đã xoá) thì không có trong Map.
   */
  async binCodesByIds(ids: Types.ObjectId[]): Promise<Map<string, string>> {
    const unique = [...new Set(ids.map((id) => id.toString()))];
    if (unique.length === 0) return new Map();
    const bins = await this.binModel
      .find({ _id: { $in: unique.map((id) => new Types.ObjectId(id)) } })
      .select({ _id: 1, bin_code: 1 })
      .lean<{ _id: Types.ObjectId; bin_code: string }[]>();
    return new Map(bins.map((b) => [b._id.toString(), b.bin_code]));
  }

  private async assertZoneExists(
    zoneId: string,
  ): Promise<WarehouseZoneDocument> {
    if (!Types.ObjectId.isValid(zoneId)) {
      throw new AppException(
        WAREHOUSE_ERROR_CODES.ZONE_NOT_FOUND,
        'Mã không hợp lệ.',
        HttpStatus.BAD_REQUEST,
        { zoneId },
      );
    }
    const zone = await this.zoneModel.findById(zoneId);
    if (!zone) {
      throw new AppException(
        WAREHOUSE_ERROR_CODES.ZONE_NOT_FOUND,
        `Không tìm thấy khu với id "${zoneId}".`,
        HttpStatus.NOT_FOUND,
        { zoneId },
      );
    }
    return zone;
  }

  /**
   * 07/12/2026 (10.14) — ĐÃ KHOÁ route tạo ô hàng loạt kiểu cũ (mã "A01-03-01-01"): 1 lần bấm
   * rack 1–10.000 × level 1–10.000 sinh 100 triệu ô, sập BE; ô sinh ra không có sức chứa. Mọi khu mã
   * cũ (A01–A04) đã tắt, ô mới tạo bằng POST /warehouse/zones/:zoneId/racks (khu KA–KZ). Ô đang có
   * KHÔNG bị đụng — hàm này không đọc/ghi DB. Thân hàm cũ xem ở commit trước AOFP-427.
   */
  generateBinLocations(): never {
    throw new AppException(
      WAREHOUSE_ERROR_CODES.LEGACY_BIN_GENERATE_RETIRED,
      'Đã ngừng tạo ô hàng loạt kiểu cũ — dùng "Tạo kệ" (POST /warehouse/zones/:zoneId/racks) trong khu chuẩn mới (KA, KB…).',
      HttpStatus.GONE,
    );
  }

  async findUnassignedSkus(): Promise<
    { platform: string; shop_id: string; seller_sku: string }[]
  > {
    // Product Master ĐÃ CÓ (không sửa) — join thủ công qua $nin danh
    // sách đã gán, KHÔNG dùng $lookup (Rule #21 — hạn chế $lookup ở
    // đường tần suất cao; đây là màn hình Admin, tần suất thấp, nhưng
    // vẫn tránh $lookup cho nhất quán, dùng 2 query + Set trong bộ nhớ).
    const assigned = await this.assignmentModel
      .find()
      .select('platform shop_id seller_sku')
      .lean();
    const assignedKeys = new Set(
      assigned.map((a) => `${a.platform}|${a.shop_id}|${a.seller_sku}`),
    );
    // 🔄 K4b — SKU sàn đã nối mà SKU nội bộ của nó đã có ô -> coi như đã gán.
    const pooledMasters = await this.assignmentModel.distinct('master_sku', { master_sku: { $type: 'string' } });
    const pooledMaps = await this.mappingModel.find({ master_sku: { $in: pooledMasters } }).select('platform shop_id seller_sku_normalized').lean();
    const pooledKeys = new Set(pooledMaps.map((m) => `${m.platform}|${m.shop_id}|${m.seller_sku_normalized}`));

    // 22/10/2026 — bỏ SKU sàn đã ngừng bán / Admin đánh dấu ngừng dùng.
    const allProducts = await this.productMasterModel
      .find(ACTIVE_SELLER_SKU_FILTER)
      .select('platform shop_id seller_sku')
      .lean();

    return allProducts
      .filter(
        (p) => !assignedKeys.has(`${p.platform}|${p.shop_id}|${p.seller_sku}`) && !pooledKeys.has(`${p.platform}|${p.shop_id}|${p.seller_sku.trim().toUpperCase()}`),
      )
      .map((p) => ({
        platform: p.platform,
        shop_id: p.shop_id,
        seller_sku: p.seller_sku,
      }));
  }

  /**
   * 22/10/2026 — SKU sàn chưa có liên kết (VD chọn nhầm dòng sàn khác cùng mã) nhưng trùng ĐÚNG mã
   * 1 SKU nội bộ đang dùng → coi là SKU nội bộ đó, để tồn của ô được tính chung cho mọi sàn
   * (website AURELLE đã nối mã này mới thấy số tồn). Không có model (test cũ) → undefined.
   */
  /**
   * 22/10/2026 — Mã (theo SKU nội bộ nếu đã nối, không thì theo SKU sàn) đã có dòng tồn ở Ô KHÁC
   * trong cùng kho → 409 WH_SKU_IN_OTHER_BIN kèm danh sách mã ô. `confirmed` = người dùng đã đồng ý
   * đặt thêm ô mới (1 SKU nhiều ô vẫn hợp lệ — chỉ không cho xảy ra "lỡ tay").
   */
  private async assertNotInOtherBin(
    warehouseId: Types.ObjectId,
    binId: Types.ObjectId,
    master: string | undefined,
    platform: string,
    shopId: string,
    sellerSku: string,
    confirmed: boolean,
    session?: ClientSession,
  ): Promise<void> {
    if (confirmed) return;
    const others = await this.assignmentModel
      .find({ warehouse_id: warehouseId, bin_location_id: { $ne: binId }, ...stockFilterFor(master, platform, shopId, sellerSku) })
      .select('bin_location_id')
      .session(session ?? null)
      .lean();
    if (others.length === 0) return;
    const bins = await this.binModel
      .find({ _id: { $in: others.map((o) => o.bin_location_id) } })
      .select('bin_code')
      .session(session ?? null)
      .lean();
    const binCodes = bins.map((b) => b.bin_code);
    throw new AppException(
      WAREHOUSE_ERROR_CODES.SKU_IN_OTHER_BIN,
      `Mã "${master ?? sellerSku}" đã được gán ở ô ${binCodes.join(', ')}. Muốn đặt thêm vào ô này thì bấm xác nhận.`,
      HttpStatus.CONFLICT,
      { sellerSku, masterSku: master ?? null, binCodes },
    );
  }

  private async masterByExactCode(sellerSku: string): Promise<string | undefined> {
    if (!this.masterSkuModel) return undefined;
    const code = normalizeSellerSku(sellerSku);
    const found = await this.masterSkuModel.findOne({ master_sku: code, is_active: true }).select('master_sku').lean();
    return found?.master_sku;
  }

  async assignSkuToBin(
    warehouseId: string,
    dto: AssignSkuBinDto,
    actorId = 'system',
    opts: { showCost?: boolean } = {},
  ): Promise<SkuBinAssignmentDocument> {
    await this.assertWarehouseActive(warehouseId);
    // SỬA LỖI (26/09/2026, K1) — trước đây KHÔNG kiểm tra bin_location_id:
    // gán được SKU vào kệ không tồn tại, kệ của KHO KHÁC, hoặc kệ đã tắt —
    // Picking List sau đó hiện vị trí sai/rỗng mà không ai biết vì sao.
    const bin = await this.assertBinExists(dto.bin_location_id);
    if (bin.warehouse_id.toString() !== warehouseId) {
      throw new AppException(
        WAREHOUSE_ERROR_CODES.BIN_NOT_IN_WAREHOUSE,
        `Kệ "${bin.bin_code}" không thuộc kho này.`,
        HttpStatus.BAD_REQUEST,
        { binId: bin._id.toString(), warehouseId },
      );
    }
    if (bin.is_active === false) {
      throw new AppException(
        WAREHOUSE_ERROR_CODES.BIN_INACTIVE,
        `Kệ "${bin.bin_code}" đã bị vô hiệu hóa.`,
        HttpStatus.CONFLICT,
        { binId: bin._id.toString() },
      );
    }
    // 🔄 K3 (27/09/2026) — 1 SKU nhiều ô: "gán" nghĩa là ĐƯA SKU VÀO THÊM 1 Ô.
    // Trước K3, gọi lại với ô khác = DỜI SKU sang ô mới (kèm toàn bộ tồn) mà
    // không ghi lịch sử. Nay: đã có (SKU, ô) -> trả về như cũ, không đổi gì
    // (idempotent); muốn dời hàng thì dùng thao tác CHUYỂN Ô (có sổ cái).
    const filter = {
      warehouse_id: new Types.ObjectId(warehouseId),
      platform: dto.platform,
      shop_id: dto.shop_id,
      seller_sku: dto.seller_sku,
      bin_location_id: bin._id,
    };
    // 🔄 K4b — SKU sàn đã nối: 1 dòng tồn cho SKU nội bộ trên mỗi ô (chung mọi sàn).
    const master = (await resolveMasterSkus(this.mappingModel, dto.platform, dto.shop_id, [dto.seller_sku])).get(dto.seller_sku)
      ?? (await this.masterByExactCode(dto.seller_sku));
    const lookup = master
      ? { warehouse_id: filter.warehouse_id, bin_location_id: bin._id, master_sku: master }
      : { ...filter, master_sku: null };
    const existing = await this.assignmentModel.findOne(lookup);
    if (existing) return existing;
    // 22/10/2026 — mã đã ở ô khác: báo để người dùng xác nhận (tránh gán nhầm 2 ô).
    // AOFP-368 — ô đang có hàng của mã khác → chặn (1 ô 1 mã).
    await this.assertBinHoldsOnlySku(bin, master, dto.platform, dto.shop_id, dto.seller_sku);
    await this.assertNotInOtherBin(filter.warehouse_id, bin._id, master, dto.platform, dto.shop_id, dto.seller_sku, dto.confirm_other_bin === true);
    await this.assertOneReserveBinPerSku(filter.warehouse_id, bin._id, { master_sku: master, platform: dto.platform, shop_id: dto.shop_id, seller_sku: dto.seller_sku });

    const initial = dto.initial_quantity ?? 0;
    // AOFP-328 — tồn ban đầu là cộng tồn: phải kèm ảnh phiếu như phiếu nhập.
    const photoUrls = dto.document_photo_urls ?? [];
    if (initial > 0) this.requireReceiptPhotos(photoUrls);
    const photoCheck = initial > 0 && this.receiptOcr ? await this.receiptOcr.checkPhotos(photoUrls) : { suspect: false };
    // K2 — sức chứa ô tính trên TỔNG hàng của mọi SKU đang nằm trong ô; AOFP-368 — giày/dép/túi chặn cứng.
    await this.assertBinCapacity(bin, initial, dto.force === true, [master], {
      sku: { master_sku: master, platform: dto.platform, shop_id: dto.shop_id, seller_sku: dto.seller_sku },
    });
    let costChanges = new Map<string, CostChange>();
    if (initial > 0 && dto.unit_cost_vnd !== undefined) {
      const sku = { master_sku: master, platform: dto.platform, shop_id: dto.shop_id, seller_sku: dto.seller_sku };
      costChanges = await this.changedCosts([{ sku, unitCostVnd: dto.unit_cost_vnd, lineIndexes: [0] }], { confirmed: dto.confirm_cost_change, showCost: opts.showCost });
    }
    try {
      const result = await this.runTx(async (session) => {
        const [created] = await this.assignmentModel.create([{ ...filter, master_sku: master ?? null, quantity_on_hand: initial }], { session });
        if (!created) throw new Error('Tạo assignment không trả về document');
        if (initial > 0) {
          const lotAllocations = await this.lots.add(created, { quantity: initial, receivedAt: new Date(), source: 'initial', cost: enteredCost(dto.unit_cost_vnd) }, 0, session);
          await this.recordMovement(created, 'assign_initial', initial, 0, actorId, session, { note: 'Tồn ban đầu khi gán SKU vào ô', lotAllocations });
          await this.receiptOcr?.markPhotosUsed(photoUrls, { kind: 'stock_receipt', ref: `assign:${created._id.toString()}` }, session);
        }
        return created;
      });
      if (photoCheck.suspect && this.receiptOcr) await this.receiptOcr.notifyPhotoSuspect('gán SKU vào ô kèm tồn ban đầu', 'sku_bin_assignment', result._id.toString());
      await this.notifyCostChanged(`Ô ${bin.bin_code}`, costChanges, { type: 'sku_bin_assignment', id: result._id.toString() });
      return result;
    } catch (error: unknown) {
      if (this.isDuplicateKeyError(error)) {
        const raced = await this.assignmentModel.findOne(lookup);
        if (raced) return raced; // 2 người gán cùng lúc -> trả bản đã có
      }
      throw error;
    }
  }

  /**
   * Nhập thêm hàng (restock) — nghiệp vụ KHÁC gán vị trí (assignSkuToBin):
   * gán vị trí làm 1 LẦN, nhập hàng lặp lại ĐỊNH KỲ. Cộng dồn bằng $inc
   * (Rule #7, atomic — không đọc-rồi-ghi).
   */
  async restockSku(
    warehouseId: string,
    assignmentId: string,
    quantity: number,
    force = false,
    actorId = 'system',
    lot: {
      receivedAt?: string;
      lotCode?: string;
      clientEventId?: string;
      photoUrls?: string[];
      noPhotoReason?: string;
      isAdmin?: boolean;
      backdateReason?: string; // 07/12/2026 (10.3) — Admin lùi ngày nhập > 30 ngày
      supplier?: string; // 06/12/2026
      documentNo?: string; // 06/12/2026 — số phiếu NCC
      confirmNewStock?: boolean; // 06/12/2026 — khu dự trữ còn cùng mã: xác nhận đúng là hàng mới
      unitCostVnd?: number; // giá nhập 1 cái (DTO bắt buộc)
      confirmCostChange?: boolean; // giá khác lần nhập trước: đã xác nhận
      showCost?: boolean; // người gọi được xem giá nhập
    } = {},
  ): Promise<SkuBinAssignmentDocument> {
    await this.assertWarehouseActive(warehouseId); // K1
    // 08/11/2026 — app gửi lại cùng mã thao tác → trả dòng tồn hiện tại, không cộng lần 2.
    const replay = await this.findReplayedMovement(lot.clientEventId, 'receive', assignmentId);
    if (replay) return this.replayAssignment(replay);
    // AOFP-328 (Q3) — nhập thêm phải kèm ảnh phiếu; chỉ ADMIN được nhập không ảnh và phải ghi lý do.
    const photoUrls = lot.photoUrls ?? [];
    const noPhotoReason = photoUrls.length > 0 ? null : trimOrNull(lot.noPhotoReason);
    if (photoUrls.length === 0) {
      if (lot.isAdmin !== true) this.requireReceiptPhotos(photoUrls);
      if (!noPhotoReason) {
        throw new AppException(WAREHOUSE_ERROR_CODES.NO_PHOTO_REASON_REQUIRED, 'Nhập không có ảnh phiếu NCC — chọn lý do (no_photo_reason_code).', HttpStatus.BAD_REQUEST);
      }
    }
    const photoCheck = photoUrls.length > 0 && this.receiptOcr ? await this.receiptOcr.checkPhotos(photoUrls) : { suspect: false };
    const { at: receivedAt, backdateReason } = this.parseReceivedAt(lot.receivedAt, { isAdmin: lot.isAdmin, reason: lot.backdateReason });
    // 06/12/2026 — số phiếu NCC (như phiếu nhập nhiều dòng).
    const supplier = trimOrNull(lot.supplier);
    const document = resolveSupplierDocument(lot.documentNo, null, supplier);
    await this.assertDocumentNoUnused(document);
    let overBinCode: string | null = null;
    let costChanges = new Map<string, CostChange>();
    // 🔄 07/10/2026 — SỬA LỖI: trước đây truy vấn `warehouse_id: warehouseId` (chuỗi) trong khi
    // DB lưu ObjectId và schema bị Mongoose hiểu là Mixed (không tự ép kiểu) -> không bao giờ tìm
    // thấy dòng tồn -> "Nhập thêm hàng" luôn 404. Schema nay đã khai đúng SchemaTypes.ObjectId
    // (Mongoose tự ép); vẫn ép tường minh ở đây để không phụ thuộc vào khai báo schema.
    const warehouseObjectId = new Types.ObjectId(warehouseId);
    // K2 — kiểm tra sức chứa ô trước khi cộng (không atomic tuyệt đối: 2 lần
    // nhập cùng lúc có thể cùng lọt — ghi nhận ở điểm yếu, xử lý ở K3 bằng sổ cái).
    if (Types.ObjectId.isValid(assignmentId)) {
      const current = await this.assignmentModel.findOne({ _id: assignmentId, warehouse_id: warehouseObjectId }).lean();
      if (current) {
        const bin = await this.binModel.findById(current.bin_location_id).lean();
        // AOFP-328 — không nhập vào ô đã tắt (chuyển ô / hàng hoàn đã chặn từ trước).
        if (bin?.is_active === false) {
          throw new AppException(WAREHOUSE_ERROR_CODES.BIN_INACTIVE, `Ô "${bin.bin_code}" đã bị vô hiệu hóa.`, HttpStatus.CONFLICT, { binId: bin._id.toString() });
        }
        if (bin) {
          // AOFP-368 — ô đã có hàng của mã khác (dữ liệu cũ, hoặc mã này về 0 rồi mã khác vào) → chặn.
          await this.assertBinHoldsOnlySku(bin, current.master_sku, current.platform, current.shop_id, current.seller_sku);
          if (await this.assertBinCapacity(bin, quantity, force, [current.master_sku], { sku: current })) overBinCode = bin.bin_code;
          await this.assertReserveNotHolding(warehouseObjectId, [current], lot.confirmNewStock === true);
        }
        if (lot.unitCostVnd !== undefined) {
          costChanges = await this.changedCosts([{ sku: current, unitCostVnd: lot.unitCostVnd, lineIndexes: [0] }], { confirmed: lot.confirmCostChange, showCost: lot.showCost });
        }
      }
    }
    if (!Types.ObjectId.isValid(assignmentId)) {
      throw new AppException(
        WAREHOUSE_ERROR_CODES.WAREHOUSE_NOT_FOUND, // dùng chung mã lỗi validate id, không cần thêm mã riêng
        'Mã không hợp lệ.',
        HttpStatus.BAD_REQUEST,
        { assignmentId },
      );
    }
    // 🔄 K3 — cộng tồn + ghi sổ cái trong CÙNG transaction.
    // 15/10/2026 — mỗi lần nhập là 1 phiếu nhập 1 dòng → 1 lô có ngày nhập (FIFO).
    const receiptId = new Types.ObjectId();
    const receiptCode = generateLotCode('PN');
    const lotCode = trimOrNull(lot.lotCode)?.toUpperCase() ?? receiptCode;
    let updated: SkuBinAssignmentDocument | null;
    try {
      updated = await this.runTx(async (session) => {
        const doc = await this.assignmentModel.findOneAndUpdate(
          { _id: assignmentId, warehouse_id: warehouseObjectId },
          { $inc: { quantity_on_hand: quantity } },
          { returnDocument: 'after', session },
        );
        if (doc) {
          const previousUnitCostVnd = costChanges.get(lotSkuKey(doc))?.previousVnd ?? null;
          const line = await this.receiveIntoLot(doc, quantity, { receivedAt, lotCode, receiptId, clientEventId: lot.clientEventId, unitCostVnd: lot.unitCostVnd, previousUnitCostVnd }, actorId, session);
          await this.receiptOcr?.markPhotosUsed(photoUrls, { kind: 'stock_receipt', ref: receiptId.toString() }, session);
          await this.saveReceipt(
            {
              _id: receiptId, receiptCode, warehouseId: doc.warehouse_id, lotCode, receivedAt, supplier, note: null, lines: [line], actorId,
              documentPhotoUrls: photoUrls, photoSuspect: photoCheck.suspect, noPhotoReason, backdateReason, document, overCapacityBins: overBinCode ? [overBinCode] : [],
            },
            session,
          );
        }
        return doc;
      });
    } catch (error: unknown) {
      // 2 lần gửi cùng mã chạy song song: lần thua đụng unique index → trả kết quả lần thắng.
      const raced = await this.replayAfterDuplicate(error, lot.clientEventId, 'receive', assignmentId);
      if (raced) return this.replayAssignment(raced);
      if (this.isDuplicateKeyError(error)) await this.assertDocumentNoUnused(document);
      throw error;
    }
    if (!updated) {
      throw new AppException(
        WAREHOUSE_ERROR_CODES.WAREHOUSE_NOT_FOUND,
        `Không tìm thấy sku_bin_assignment với id "${assignmentId}" trong kho "${warehouseId}".`,
        HttpStatus.NOT_FOUND,
        { assignmentId, warehouseId },
      );
    }
    if (photoCheck.suspect && this.receiptOcr) await this.receiptOcr.notifyPhotoSuspect(`phiếu nhập ${receiptCode}`, 'stock_receipt', receiptId.toString());
    if (overBinCode) await this.notifyOverCapacity(receiptCode, [overBinCode], receiptId.toString());
    await this.notifyCostChanged(`Phiếu ${receiptCode}`, costChanges, { type: 'stock_receipt', id: receiptId.toString() });
    return updated;
  }

  // Chức năng: Danh sách lấy hàng có vị trí kệ: ô khu lấy hàng trước khu dự trữ, lô cũ nhất trước, sắp theo lộ trình kệ; chia số cần lấy qua các ô.
  /**
   * Picking List có VỊ TRÍ KỆ thật — TÁI DÙNG getPackableItemsForGroup()
   * đã có (order-groups/), KHÔNG viết lại logic lấy item từ đầu. Sắp
   * xếp theo (zone_code, aisle, rack, level) — route optimization/wave
   * picking, đúng thiết kế đã chốt trong CLAUDE.md.
   */
  async getEnrichedPickingList(
    warehouseId: string,
    groupId: string,
  ): Promise<PickingListItem[]> {
    // Các lượt đọc không phụ thuộc nhau thì chạy cùng lúc: đổi nhóm ở trang Lấy hàng phải chờ hết các lượt nối đuôi.
    const reading = Promise.all([
      this.orderGroupsService.getPickableItemsForGroup(groupId),
      this.orderGroupsService.findOrderGroupById(groupId),
    ]);
    reading.catch(() => undefined); // lỗi vẫn ném ra ở `await reading`; kho đã tắt thì báo lỗi kho trước
    await this.assertWarehouseActive(warehouseId); // K1 — kho đã tắt thì không lấy hàng
    const [{ items }, group] = await reading;
    const skus = items.map((i) => i.sku);

    // 1 query $in duy nhất — Rule #16, tránh N+1.
    // Lọc đúng sàn/shop của nhóm đơn (không chỉ kho + seller_sku).
    // SKU đã nối lấy tồn theo SKU nội bộ (chung mọi sàn); chưa nối lấy theo SKU sàn.
    // Nhánh unpooled cho SKU đã nối + khớp seller_sku không phân biệt hoa/thường
    // (Admin nhập tồn trước sync-stock → trước đây Picking List hiện «CHƯA GÁN VỊ TRÍ»).
    const masters = await resolveMasterSkus(this.mappingModel, group.platform, group.shop_id, skus);
    const orBranches = stockAssignmentOrBranches(
      group.platform,
      group.shop_id,
      skus,
      masters,
    );
    const warehouseObjectId = Types.ObjectId.isValid(warehouseId)
      ? new Types.ObjectId(warehouseId)
      : warehouseId;
    const assignments =
      orBranches.length === 0
        ? []
        : await this.assignmentModel
            .find({
              warehouse_id: warehouseObjectId,
              $or: orBranches,
            })
            .lean();
    const rowKey = (a: { master_sku?: string | null; seller_sku: string }): string => (a.master_sku ? `M:${a.master_sku}` : `S:${normalizeSellerSku(a.seller_sku)}`);
    const binIds = assignments.map((a) => a.bin_location_id);
    const bins = await this.binModel.find({ _id: { $in: binIds } }).lean();
    const binMap = new Map(bins.map((b) => [b._id.toString(), b]));
    const zoneIds = bins.map((b) => b.zone_id);
    const [zones, oldest] = await Promise.all([
      this.zoneModel.find({ _id: { $in: zoneIds } }).lean(),
      this.lots.oldestLots(assignments.map((a) => a._id)),
    ]);
    const zoneMap = new Map(zones.map((z) => [z._id.toString(), z]));
    // 1 SKU có thể nằm nhiều ô: gom theo SKU, ô CHÍNH = ô còn hàng
    // đứng trước theo lộ trình; các ô còn hàng khác trả kèm để nhân viên biết.
    const seqOf = (a: (typeof assignments)[number]): number =>
      binMap.get(a.bin_location_id.toString())?.pick_sequence ?? Number.MAX_SAFE_INTEGER;
    const assignmentsBySku = new Map<string, typeof assignments>();
    for (const a of assignments) {
      const keys = new Set<string>([rowKey(a)]);
      // Unpooled row của SKU đã nối: index thêm dưới M:master để itemKey tìm thấy.
      if (!a.master_sku) {
        for (const [sellerSku, master] of masters) {
          if (normalizeSellerSku(sellerSku) === normalizeSellerSku(a.seller_sku)) {
            keys.add(`M:${master}`);
          }
        }
      }
      for (const key of keys) {
        const list = assignmentsBySku.get(key) ?? [];
        list.push(a);
        assignmentsBySku.set(key, list);
      }
    }
    // FIFO theo ngày nhập: ô CHÍNH = ô còn hàng có lô cũ nhất; hoà thì theo lộ trình.
    const fifoOf = (a: (typeof assignments)[number]): number => (this.lots.enabled ? fifoDateOf(a, oldest) : 0);
    // Ô ở KHU LẤY HÀNG trước ô khu dự trữ (khu dự trữ dùng để bổ sung, chỉ lấy thẳng khi khu lấy hàng hết).
    const inReserve = (a: (typeof assignments)[number]): number => {
      const zone = zoneMap.get(binMap.get(a.bin_location_id.toString())?.zone_id.toString() ?? '');
      return zone?.zone_type === 'reserve' ? 1 : 0;
    };
    for (const list of assignmentsBySku.values()) {
      list.sort(
        (x, y) =>
          Number(y.quantity_on_hand > 0) - Number(x.quantity_on_hand > 0) || inReserve(x) - inReserve(y) || fifoOf(x) - fifoOf(y) || seqOf(x) - seqOf(y),
      );
    }
    const lotOf = (a: (typeof assignments)[number] | undefined): PickingLot | null => {
      if (!a || a.quantity_on_hand <= 0 || !this.lots.enabled) return null;
      return this.toPickingLot(oldest.get(a._id.toString()), a);
    };

    const candidatesForSku = (sku: string): typeof assignments => {
      const master = masters.get(sku);
      if (master) {
        const pooled = assignmentsBySku.get(`M:${master}`);
        if (pooled && pooled.length > 0) return pooled;
      }
      return assignmentsBySku.get(`S:${normalizeSellerSku(sku)}`) ?? [];
    };

    // Ô đã lấy có thể không còn dòng tồn (lấy hết) → tra mã ô riêng.
    const pickedBinIds = [...new Set(items.flatMap((i) => (i.picked_bins ?? []).map((b) => b.bin_location_id)))];
    const missingBinIds = pickedBinIds.filter((id) => !binMap.has(id));
    const pickedBinCodes = new Map(
      missingBinIds.length === 0
        ? []
        : (await this.binModel.find({ _id: { $in: missingBinIds.map((id) => new Types.ObjectId(id)) } }).lean()).map((b) => [b._id.toString(), b.bin_code] as const),
    );

    const enriched: PickingListItem[] = items.map((item) => {
      const candidates = candidatesForSku(item.sku);
      const assignment = candidates[0];
      const bin = assignment
        ? binMap.get(assignment.bin_location_id.toString())
        : undefined;
      const zone = bin ? zoneMap.get(bin.zone_id.toString()) : undefined;
      // Chia số còn phải lấy theo thứ tự ô đã sắp (khu lấy hàng → dự trữ, lô cũ trước).
      let need = Math.max(0, item.quantity - item.picked_quantity);
      const pickPlan: PickPlanStep[] = [];
      for (const c of candidates) {
        if (need <= 0) break;
        if (c.quantity_on_hand <= 0) continue;
        const qty = Math.min(need, c.quantity_on_hand);
        pickPlan.push({
          bin_location_id: c.bin_location_id.toString(),
          bin_code: binMap.get(c.bin_location_id.toString())?.bin_code ?? '?',
          zone_type: inReserve(c) === 1 ? 'reserve' : 'pick',
          quantity: qty,
          quantity_on_hand: c.quantity_on_hand,
        });
        need -= qty;
      }
      return {
        ...item,
        pick_plan: pickPlan,
        pick_plan_shortfall: need,
        picked_bins: (item.picked_bins ?? []).map((b) => ({
          ...b,
          bin_code: binMap.get(b.bin_location_id)?.bin_code ?? pickedBinCodes.get(b.bin_location_id) ?? '?',
        })),
        zone_code: zone?.zone_code ?? 'ZZZ', // xếp cuối nếu chưa gán — 'ZZZ' sort sau mọi zone_code thật (thường 1-2 ký tự)
        bin_code: bin?.bin_code ?? 'CHƯA GÁN VỊ TRÍ',
        pick_sequence: bin?.pick_sequence ?? null,
        master_sku: masters.get(item.sku) ?? null,
        bin_location_id: bin ? bin._id.toString() : null,
        oldest_lot: lotOf(assignment),
        other_bins: candidates
          .slice(1)
          .filter((c) => c.quantity_on_hand > 0)
          .map((c) => ({
            bin_location_id: c.bin_location_id.toString(),
            bin_code: binMap.get(c.bin_location_id.toString())?.bin_code ?? '?',
            zone_type: inReserve(c) === 1 ? ('reserve' as const) : ('pick' as const),
            quantity_on_hand: c.quantity_on_hand,
            oldest_lot: lotOf(c),
          })),
      };
    });

    // SẮP XẾP theo lộ trình vật lý (zone -> aisle/rack/level qua bin_code
    // string vì đã zero-pad sẵn lúc generate) — đúng kỹ thuật WMS wave
    // picking đã note trong CLAUDE.md.
    // Kệ chuẩn mới (v2) sắp theo pick_sequence (lộ trình
    // hình rắn, tính sẵn lúc tạo kệ), đi TRƯỚC; kệ chuẩn cũ (v1) và dòng chưa
    // gán vị trí giữ cách sắp chuỗi như trước, đi SAU. Kho đang chuyển đổi
    // (có cả 2 loại) vẫn cho ra thứ tự ổn định, không vỡ luồng cũ.
    enriched.sort((a, b) => {
      if (a.pick_sequence !== null && b.pick_sequence !== null) return a.pick_sequence - b.pick_sequence;
      if (a.pick_sequence !== null) return -1;
      if (b.pick_sequence !== null) return 1;
      if (a.zone_code !== b.zone_code) return a.zone_code.localeCompare(b.zone_code);
      return a.bin_code.localeCompare(b.bin_code);
    });

    return enriched;
  }
// ===================================================================
  // K1 (26/09/2026) — VÒNG ĐỜI KHO / KHU / KỆ
  // Quy tắc (xem CLAUDE.md "Bảng vòng đời"):
  // - Xóa = VÔ HIỆU HÓA (is_active=false), không xóa hẳn khỏi DB — giữ
  //   lịch sử (pick_events, đơn đã lấy từ kho đó vẫn tra ra được).
  // - CHẶN vô hiệu hóa khi còn hàng tồn (tổng quantity_on_hand > 0) —
  //   phải chuyển hàng đi trước, nếu không hàng "biến mất" khỏi mọi màn hình.
  // - Vô hiệu hóa KHO -> dây chuyền khu + kệ (1 transaction).
  //   Vô hiệu hóa KHU -> dây chuyền kệ. Kích hoạt lại KHU -> kích hoạt lại
  //   toàn bộ kệ của khu. Kích hoạt lại KHO -> CHỈ kho (Admin tự bật từng khu).
  // - Thao tác lặp lại (tắt cái đã tắt) trả về trạng thái hiện tại, không lỗi.
  // ===================================================================

  async getWarehouse(warehouseId: string): Promise<WarehouseDocument> {
    if (!Types.ObjectId.isValid(warehouseId)) {
      throw new AppException(
        WAREHOUSE_ERROR_CODES.WAREHOUSE_NOT_FOUND,
        'Mã không hợp lệ.',
        HttpStatus.BAD_REQUEST,
        { warehouseId },
      );
    }
    const warehouse = await this.warehouseModel.findById(warehouseId);
    if (!warehouse) {
      throw new AppException(
        WAREHOUSE_ERROR_CODES.WAREHOUSE_NOT_FOUND,
        `Không tìm thấy kho với id "${warehouseId}".`,
        HttpStatus.NOT_FOUND,
        { warehouseId },
      );
    }
    return warehouse;
  }

  private async assertWarehouseActive(warehouseId: string): Promise<WarehouseDocument> {
    const warehouse = await this.getWarehouse(warehouseId);
    if (!warehouse.is_active) {
      throw new AppException(
        WAREHOUSE_ERROR_CODES.WAREHOUSE_INACTIVE,
        `Kho "${warehouse.warehouse_code}" đã bị vô hiệu hóa.`,
        HttpStatus.CONFLICT,
        { warehouseId },
      );
    }
    return warehouse;
  }

  private async assertBinExists(binId: string): Promise<BinLocationDocument> {
    if (!Types.ObjectId.isValid(binId)) {
      throw new AppException(
        WAREHOUSE_ERROR_CODES.BIN_NOT_FOUND,
        'Mã không hợp lệ.',
        HttpStatus.BAD_REQUEST,
        { binId },
      );
    }
    const bin = await this.binModel.findById(binId);
    if (!bin) {
      throw new AppException(
        WAREHOUSE_ERROR_CODES.BIN_NOT_FOUND,
        `Không tìm thấy kệ với id "${binId}".`,
        HttpStatus.NOT_FOUND,
        { binId },
      );
    }
    return bin;
  }

  /** Tổng số đơn vị hàng đang nằm trong phạm vi lọc (chỉ tính ô có hàng). */
  private async countStockUnits(match: Record<string, unknown>): Promise<number> {
    const [row] = await this.assignmentModel.aggregate<{ total: number }>([
      { $match: { ...match, quantity_on_hand: { $gt: 0 } } },
      { $group: { _id: null, total: { $sum: '$quantity_on_hand' } } },
    ]);
    return row?.total ?? 0;
  }

  private throwHasStock(scope: string, units: number, details: Record<string, unknown>): never {
    throw new AppException(
      WAREHOUSE_ERROR_CODES.HAS_STOCK,
      `${scope} còn ${String(units)} đơn vị hàng tồn — chuyển hết hàng đi trước khi vô hiệu hóa.`,
      HttpStatus.CONFLICT,
      { ...details, unitsInStock: units },
    );
  }

  private async runInTransaction(work: (session: ClientSession) => Promise<void>): Promise<void> {
    const session = await this.connection.startSession();
    try {
      await session.withTransaction(async () => {
        await work(session);
      });
    } finally {
      await session.endSession();
    }
  }

  async updateWarehouse(warehouseId: string, dto: UpdateWarehouseDto): Promise<WarehouseDocument> {
    const touchesLocation = dto.province_code !== undefined || dto.district_code !== undefined;
    if (dto.warehouse_name === undefined && dto.address === undefined && !touchesLocation) {
      throw new AppException(
        WAREHOUSE_ERROR_CODES.NOTHING_TO_UPDATE,
        'Không có trường nào để cập nhật (chỉ sửa được warehouse_name, address, province_code + district_code).',
        HttpStatus.BAD_REQUEST,
      );
    }
    const current = await this.getWarehouse(warehouseId);
    // 09/12/2026 — đổi tỉnh/quận phải gửi cả 2; kho có tỉnh/quận thì ghép lại địa chỉ đầy đủ. Kho cũ (chưa có
    // tỉnh/quận) chỉ sửa số nhà/đường thì lưu như gõ, như trước.
    if (touchesLocation && (dto.province_code === undefined || dto.district_code === undefined)) {
      this.throwInvalidLocation('Đổi địa điểm kho phải chọn cả tỉnh/thành phố và quận/huyện.', { provinceCode: dto.province_code, districtCode: dto.district_code });
    }
    const provinceCode = dto.province_code ?? current.province_code ?? null;
    const districtCode = dto.district_code ?? current.district_code ?? null;
    const street = dto.address ?? current.street_address ?? null;
    const addressSet: Record<string, unknown> = {};
    if (provinceCode && districtCode && street) {
      const { province, district } = this.resolveLocation(provinceCode, districtCode);
      Object.assign(addressSet, { address: this.fullAddress(street, district, province), street_address: street, province_code: province.code, district_code: district.code });
    } else if (touchesLocation) {
      this.throwInvalidLocation('Kho này chưa có số nhà/đường riêng — nhập lại địa chỉ (số nhà, đường) cùng tỉnh/quận.', { warehouseId });
    } else if (dto.address !== undefined) {
      addressSet.address = dto.address;
    }
    const updated = await this.warehouseModel.findByIdAndUpdate(
      warehouseId,
      {
        $set: {
          ...(dto.warehouse_name !== undefined && { warehouse_name: dto.warehouse_name }),
          ...addressSet,
        },
      },
      { returnDocument: 'after' },
    );
    return updated ?? this.getWarehouse(warehouseId);
  }

  async deactivateWarehouse(warehouseId: string): Promise<WarehouseDocument> {
    const warehouse = await this.getWarehouse(warehouseId);
    if (!warehouse.is_active) return warehouse;

    const whId = new Types.ObjectId(warehouseId);
    const units = await this.countStockUnits({ warehouse_id: whId });
    if (units > 0) this.throwHasStock(`Kho "${warehouse.warehouse_code}"`, units, { warehouseId });
    // 06/12/2026 — còn nhóm đơn chưa xuất kho (đang lấy / đóng gói ở kho này) → chặn.
    const openGroups = await this.connection
      .collection('order_groups')
      .countDocuments({ warehouse_id: whId, fulfillment_status: { $nin: WAREHOUSE_CLOSED_GROUP_STATUSES } });
    if (openGroups > 0) {
      throw new AppException(
        WAREHOUSE_ERROR_CODES.HAS_OPEN_GROUPS,
        `Kho "${warehouse.warehouse_code}" còn ${String(openGroups)} nhóm đơn chưa xuất kho — xử lý xong (giao hãng hoặc huỷ) rồi mới tắt kho.`,
        HttpStatus.CONFLICT,
        { warehouseId, openGroups },
      );
    }

    await this.runInTransaction(async (session) => {
      await this.warehouseModel.updateOne({ _id: whId }, { $set: { is_active: false } }, { session });
      await this.zoneModel.updateMany({ warehouse_id: whId }, { $set: { is_active: false } }, { session });
      await this.binModel.updateMany({ warehouse_id: whId }, { $set: { is_active: false } }, { session });
    });
    return this.getWarehouse(warehouseId);
  }

  async reactivateWarehouse(warehouseId: string): Promise<WarehouseDocument> {
    const warehouse = await this.getWarehouse(warehouseId);
    if (warehouse.is_active) return warehouse;
    // 06/12/2026 — mỗi lúc chỉ 1 kho hoạt động: tắt kho đang chạy trước rồi mới bật kho này.
    const other = await this.warehouseModel
      .findOne({ _id: { $ne: warehouse._id }, is_active: { $ne: false } })
      .select('warehouse_code warehouse_name')
      .lean();
    if (other) {
      throw new AppException(
        WAREHOUSE_ERROR_CODES.ANOTHER_WAREHOUSE_ACTIVE,
        `Kho "${other.warehouse_code}" đang hoạt động — mỗi lúc chỉ 1 kho hoạt động. Chuyển hết hàng, xử lý xong nhóm đơn và tắt kho "${other.warehouse_code}" trước.`,
        HttpStatus.CONFLICT,
        { activeWarehouseId: other._id.toString(), activeWarehouseCode: other.warehouse_code },
      );
    }
    await this.warehouseModel.updateOne({ _id: warehouseId }, { $set: { is_active: true } });
    return this.getWarehouse(warehouseId);
  }

  async updateZone(zoneId: string, dto: UpdateZoneDto): Promise<WarehouseZoneDocument> {
    if (dto.zone_name === undefined && dto.description === undefined && dto.zone_type === undefined) {
      throw new AppException(
        WAREHOUSE_ERROR_CODES.NOTHING_TO_UPDATE,
        'Không có trường nào để cập nhật (chỉ sửa được zone_name, description, zone_type).',
        HttpStatus.BAD_REQUEST,
      );
    }
    const zone = await this.assertZoneExists(zoneId);
    this.assertNotStorageZone(zone);
    this.assertNotReserveZoneType(dto.zone_type);
    if (dto.zone_type === 'pick' && zone.zone_type === 'reserve') await this.assertZoneBinsFitPickCap(zone);
    const updated = await this.zoneModel.findByIdAndUpdate(
      zoneId,
      {
        $set: {
          ...(dto.zone_name !== undefined && { zone_name: dto.zone_name }),
          ...(dto.description !== undefined && { description: dto.description }),
          ...(dto.zone_type !== undefined && { zone_type: dto.zone_type }), // 06/12/2026
        },
      },
      { returnDocument: 'after' },
    );
    return updated ?? this.assertZoneExists(zoneId);
  }

  async deactivateZone(zoneId: string): Promise<WarehouseZoneDocument> {
    const zone = await this.assertZoneExists(zoneId);
    this.assertNotStorageZone(zone);
    if (zone.is_active === false) return zone;

    const zId = new Types.ObjectId(zoneId);
    const binIds = (await this.binModel.find({ zone_id: zId }).select('_id').lean()).map((b) => b._id);
    const units = binIds.length > 0 ? await this.countStockUnits({ bin_location_id: { $in: binIds } }) : 0;
    if (units > 0) this.throwHasStock(`Khu "${zone.zone_code}"`, units, { zoneId });

    await this.runInTransaction(async (session) => {
      await this.zoneModel.updateOne({ _id: zId }, { $set: { is_active: false } }, { session });
      await this.binModel.updateMany({ zone_id: zId }, { $set: { is_active: false } }, { session });
    });
    return this.assertZoneExists(zoneId);
  }

  async reactivateZone(zoneId: string): Promise<WarehouseZoneDocument> {
    const zone = await this.assertZoneExists(zoneId);
    await this.assertWarehouseActive(zone.warehouse_id.toString()); // kho đang tắt thì không bật khu
    const zId = new Types.ObjectId(zoneId);
    await this.runInTransaction(async (session) => {
      await this.zoneModel.updateOne({ _id: zId }, { $set: { is_active: true } }, { session });
      await this.binModel.updateMany({ zone_id: zId }, { $set: { is_active: true } }, { session });
    });
    return this.assertZoneExists(zoneId);
  }

  async deactivateBin(binId: string): Promise<BinLocationDocument> {
    const bin = await this.assertBinExists(binId);
    this.assertNotStorageBin(bin);
    if (bin.is_active === false) return bin;
    const units = await this.countStockUnits({ bin_location_id: bin._id });
    if (units > 0) this.throwHasStock(`Kệ "${bin.bin_code}"`, units, { binId });
    await this.binModel.updateOne({ _id: bin._id }, { $set: { is_active: false } });
    return this.assertBinExists(binId);
  }

  async reactivateBin(binId: string): Promise<BinLocationDocument> {
    const bin = await this.assertBinExists(binId);
    const zone = await this.zoneModel.findById(bin.zone_id).lean();
    if (zone?.is_active === false) {
      throw new AppException(
        WAREHOUSE_ERROR_CODES.ZONE_INACTIVE,
        `Khu "${zone.zone_code}" đang bị vô hiệu hóa — kích hoạt lại khu trước.`,
        HttpStatus.CONFLICT,
        { binId, zoneId: bin.zone_id.toString() },
      );
    }
    await this.binModel.updateOne({ _id: bin._id }, { $set: { is_active: true } });
    return this.assertBinExists(binId);
  }
  // ===================================================================
  // 10/10/2026 — XOÁ HẲN mục tạo nhầm (báo cáo Hải Phượng: "nhiều mã quá,
  // chỉ ẩn được"). Quy tắc: CHƯA TỪNG DÙNG thì xoá hẳn; đã có nhập–xuất thì
  // chỉ vô hiệu hoá (DELETE cũ) — giữ toàn vẹn sổ cái inventory_movements.
  // "Đã dùng" = có ô còn hàng HOẶC có ≥ 1 dòng sổ cái trỏ tới ô (mọi luồng
  // làm đổi tồn — nhập, kiểm kê, chuyển ô, lấy hàng, nhập lại hàng hoàn — đều
  // ghi sổ cái, nên chỉ cần kiểm tra sổ cái). Dòng "SKU trên ô" tồn 0 chưa
  // từng nhập–xuất là gán thử → xoá luôn cùng ô.
  // ===================================================================

  /** Chặn xoá hẳn nếu phạm vi ô đã có hàng hoặc có lịch sử nhập–xuất. */
  private async assertBinsNeverUsed(
    warehouseId: Types.ObjectId,
    binIds: Types.ObjectId[],
    scope: string,
    details: Record<string, unknown>,
  ): Promise<void> {
    if (binIds.length === 0) return;
    const [units, movement] = await Promise.all([
      // warehouse_id đứng đầu → dùng được index unique của sku_bin_assignments
      this.countStockUnits({ warehouse_id: warehouseId, bin_location_id: { $in: binIds } }),
      this.movementModel.exists({ bin_location_id: { $in: binIds } }), // index bin_location_id
    ]);
    if (units > 0) this.throwHasStock(scope, units, details);
    if (movement) {
      throw new AppException(
        WAREHOUSE_ERROR_CODES.HAS_HISTORY,
        `${scope} đã có lịch sử nhập–xuất hàng — chỉ vô hiệu hoá được (DELETE thường), không xoá hẳn để giữ sổ cái.`,
        HttpStatus.CONFLICT,
        details,
      );
    }
  }

  /** Xoá hẳn 1 ô (kệ) chưa từng dùng + các dòng gán thử (tồn 0) trên ô. */
  async purgeBin(binId: string): Promise<PurgeResult> {
    const bin = await this.assertBinExists(binId);
    this.assertNotStorageBin(bin);
    await this.assertBinsNeverUsed(bin.warehouse_id, [bin._id], `Ô "${bin.bin_code}"`, { binId });
    const result: PurgeResult = { warehouses: 0, zones: 0, bins: 0, assignments: 0 };
    await this.runInTransaction(async (session) => {
      const a = await this.assignmentModel.deleteMany(
        { warehouse_id: bin.warehouse_id, bin_location_id: bin._id, quantity_on_hand: 0 },
        { session },
      );
      const b = await this.binModel.deleteOne({ _id: bin._id }, { session });
      result.assignments = a.deletedCount;
      result.bins = b.deletedCount;
    });
    return result;
  }

  /**
   * Xoá hẳn NGUYÊN KỆ / NGUYÊN DÃY chưa từng dùng (mọi ô + dòng gán thử tồn 0),
   * tất cả hoặc không gì cả — có 1 ô đã dùng thì 409, không xoá ô nào (tránh
   * kệ bị thủng lỗ trên sơ đồ). Lọc theo zone_id (index) + aisle/side/rack.
   */
  async purgeRack(zoneId: string, query: PurgeRackQueryDto): Promise<PurgeResult> {
    const zone = await this.assertZoneExists(zoneId);
    this.assertNotStorageZone(zone);
    const filter = {
      zone_id: zone._id,
      aisle: query.aisle,
      ...(query.side !== undefined && { side: query.side }),
      ...(query.bay !== undefined && { rack: query.bay }),
    };
    const rackBins = await this.binModel.find(filter).select('_id side').lean();
    const label = `${query.aisle}${query.side ?? ''}${query.bay !== undefined ? `-${String(query.bay).padStart(2, '0')}` : ''}`;
    const details = { zoneId, aisle: query.aisle, side: query.side ?? null, bay: query.bay ?? null };
    if (rackBins.length === 0) {
      throw new AppException(
        WAREHOUSE_ERROR_CODES.BIN_NOT_FOUND,
        `Không có ô nào thuộc ${query.bay !== undefined ? 'kệ' : 'dãy'} "${label}" trong khu "${zone.zone_code}".`,
        HttpStatus.NOT_FOUND,
        details,
      );
    }
    // Có số kệ mà không có bên, trong khi dãy có cả T và P → mơ hồ (2 kệ khác nhau) → bắt chọn bên.
    if (query.bay !== undefined && query.side === undefined && new Set(rackBins.map((b) => b.side ?? '')).size > 1) {
      this.layoutFail(
        WAREHOUSE_ERROR_CODES.INVALID_RACK_LAYOUT,
        `Dãy ${query.aisle} có kệ số ${String(query.bay)} ở cả bên T và bên P — truyền thêm side để chọn đúng 1 kệ.`,
        details,
      );
    }
    const binIds = rackBins.map((b) => b._id);
    const scope = `${query.bay !== undefined ? 'Kệ' : 'Dãy'} "${label}" (khu ${zone.zone_code})`;
    await this.assertBinsNeverUsed(zone.warehouse_id, binIds, scope, details);
    const result: PurgeResult = { warehouses: 0, zones: 0, bins: 0, assignments: 0 };
    await this.runInTransaction(async (session) => {
      const a = await this.assignmentModel.deleteMany(
        { warehouse_id: zone.warehouse_id, bin_location_id: { $in: binIds }, quantity_on_hand: 0 },
        { session },
      );
      const b = await this.binModel.deleteMany({ _id: { $in: binIds } }, { session });
      result.assignments = a.deletedCount;
      result.bins = b.deletedCount;
    });
    return result;
  }

  /** Xoá hẳn 1 khu chưa từng dùng + toàn bộ ô trong khu + dòng gán thử. */
  async purgeZone(zoneId: string): Promise<PurgeResult> {
    const zone = await this.assertZoneExists(zoneId);
    this.assertNotStorageZone(zone);
    const binIds = (await this.binModel.find({ zone_id: zone._id }).select('_id').lean()).map((b) => b._id);
    await this.assertBinsNeverUsed(zone.warehouse_id, binIds, `Khu "${zone.zone_code}"`, { zoneId });
    const result: PurgeResult = { warehouses: 0, zones: 0, bins: 0, assignments: 0 };
    await this.runInTransaction(async (session) => {
      if (binIds.length > 0) {
        const a = await this.assignmentModel.deleteMany(
          { warehouse_id: zone.warehouse_id, bin_location_id: { $in: binIds }, quantity_on_hand: 0 },
          { session },
        );
        const b = await this.binModel.deleteMany({ zone_id: zone._id }, { session });
        result.assignments = a.deletedCount;
        result.bins = b.deletedCount;
      }
      const z = await this.zoneModel.deleteOne({ _id: zone._id }, { session });
      result.zones = z.deletedCount;
    });
    return result;
  }

  /** Xoá hẳn 1 kho chưa từng dùng + toàn bộ khu, ô, dòng gán thử bên trong. */
  async purgeWarehouse(warehouseId: string): Promise<PurgeResult> {
    const warehouse = await this.getWarehouse(warehouseId);
    const whId = warehouse._id;
    const binIds = (await this.binModel.find({ warehouse_id: whId }).select('_id').lean()).map((b) => b._id);
    await this.assertBinsNeverUsed(whId, binIds, `Kho "${warehouse.warehouse_code}"`, { warehouseId });
    // Sổ cái theo kho (kể cả dòng trỏ tới ô đã bị xoá trước đây) — index warehouse_id đứng đầu.
    if (await this.movementModel.exists({ warehouse_id: whId })) {
      throw new AppException(
        WAREHOUSE_ERROR_CODES.HAS_HISTORY,
        `Kho "${warehouse.warehouse_code}" đã có lịch sử nhập–xuất hàng — chỉ vô hiệu hoá được, không xoá hẳn.`,
        HttpStatus.CONFLICT,
        { warehouseId },
      );
    }
    const result: PurgeResult = { warehouses: 0, zones: 0, bins: 0, assignments: 0 };
    await this.runInTransaction(async (session) => {
      const a = await this.assignmentModel.deleteMany({ warehouse_id: whId, quantity_on_hand: 0 }, { session });
      const b = await this.binModel.deleteMany({ warehouse_id: whId }, { session });
      const z = await this.zoneModel.deleteMany({ warehouse_id: whId }, { session });
      const w = await this.warehouseModel.deleteOne({ _id: whId }, { session });
      result.assignments = a.deletedCount;
      result.bins = b.deletedCount;
      result.zones = z.deletedCount;
      result.warehouses = w.deletedCount;
    });
    return result;
  }

  // ===================================================================
  // K2 (26/09/2026) — BỐ CỤC KHO MỚI: tạo kệ, sửa ô, gợi ý ô, sức chứa
  // ===================================================================

  private throwOverCapacity(binCode: string, capacity: number, current: number, incoming: number): never {
    const maxWithForce = this.maxWithForce(capacity);
    throw new AppException(
      WAREHOUSE_ERROR_CODES.BIN_OVER_CAPACITY,
      `Ô "${binCode}" chứa tối đa ${String(capacity)}, đang có ${String(current)} — thêm ${String(incoming)} sẽ vượt. Gửi force=true nếu vẫn muốn xếp (tối đa ${String(maxWithForce)}).`,
      HttpStatus.CONFLICT,
      { binCode, capacity, current, incoming, maxWithForce },
    );
  }

  /** 06/12/2026 — số hàng tối đa trong ô khi đã xác nhận xếp vượt (hàng mềm): sức chứa + 30%. */
  private maxWithForce(capacity: number): number {
    return Math.floor(capacity * (1 + SOFT_OVER_CAPACITY_RATIO));
  }

  /**
   * AOFP-368 — dòng tồn `row` có phải CÙNG mã với hàng đang đưa vào không.
   * Đã nối SKU nội bộ: cùng master_sku (dù khác sàn). Dòng cũ chưa gắn nhãn
   * (master_sku null) cùng shop + cùng SKU sàn cũng tính là cùng mã.
   */
  private isSameStockSku(
    row: { master_sku?: string | null; platform: string; shop_id: string; seller_sku: string },
    master: string | null | undefined,
    platform: string,
    shopId: string,
    sellerSku: string,
  ): boolean {
    if (master && row.master_sku === master) return true;
    if (row.master_sku) return false;
    return row.platform === platform && row.shop_id === shopId && row.seller_sku.trim().toUpperCase() === sellerSku.trim().toUpperCase();
  }

  /**
   * AOFP-368 — 1 ô chỉ chứa 1 mã SKU. Ô đang có hàng (tồn > 0) của mã KHÁC → 409
   * WH_BIN_HAS_OTHER_SKU, không có force. Dòng của mã khác đã về 0 thì không tính
   * (ô coi như trống). Cùng SKU nội bộ trên nhiều sàn = 1 mã.
   */
  private async assertBinHoldsOnlySku(
    bin: BinForSku,
    master: string | null | undefined,
    platform: string,
    shopId: string,
    sellerSku: string,
    session?: ClientSession,
  ): Promise<void> {
    if (bin.is_system === true) return; // 10/12/2026 — Khu lưu trữ chứa nhiều mã, mỗi mã 1 dòng
    await this.assertBinAcceptsCategory(bin, master);
    const rows = await this.assignmentModel
      .find({ bin_location_id: bin._id, quantity_on_hand: { $gt: 0 } })
      .select('master_sku platform shop_id seller_sku')
      .session(session ?? null)
      .lean();
    const others = rows.filter((r) => !this.isSameStockSku(r, master, platform, shopId, sellerSku));
    if (others.length === 0) return;
    const currentSkus = [...new Set(others.map((r) => r.master_sku ?? r.seller_sku))];
    const incomingSku = master ?? sellerSku;
    throw new AppException(
      WAREHOUSE_ERROR_CODES.BIN_HAS_OTHER_SKU,
      `Ô "${bin.bin_code}" đang chứa mã ${currentSkus.join(', ')} — mỗi ô chỉ chứa 1 mã SKU. Chọn ô trống hoặc ô đang chứa đúng mã "${incomingSku}".`,
      HttpStatus.CONFLICT,
      { binCode: bin.bin_code, currentSkus, incomingSku },
    );
  }

  /**
   * 02/01/2027 (Thuận chốt) — không để hàng vào ô sai loại, không có nút bỏ qua.
   *  - Ô đã khai loại: chỉ nhận đúng loại đó. VD ô khai Áo thun không nhận Túi xách.
   *  - Ô chưa khai loại: chỉ nhận loại cùng nhóm cha với các ô khác trong khu. VD khu toàn Áo thun, Sơ mi, Đầm
   *    (nhóm Áo) không nhận Quần short.
   *  - Khu lưu trữ / khu dự trữ nhận mọi loại. SKU chưa nối SKU nội bộ thì không biết loại → cho qua như trước.
   */
  private async assertBinAcceptsCategory(bin: BinForSku, master: string | null | undefined): Promise<void> {
    if (!master || !this.masterSkuModel) return;
    const [sku] = await this.masterSkuModel.find({ master_sku: { $in: [master] } }).select('category_code').lean();
    const incoming = sku?.category_code;
    const designated = bin.designated?.category_code ?? null;
    if (!incoming || incoming === designated) return;
    if (!designated && !bin.zone_id) return;
    if (await this.isReserveBin(bin)) return;
    const inZone = designated
      ? [designated]
      : (await this.binModel.distinct('designated.category_code', { zone_id: bin.zone_id, ...ACTIVE_ONLY })).filter((c): c is string => typeof c === 'string');
    if (inZone.length === 0 || inZone.includes(incoming)) return; // khu chưa khai loại nào → chưa có gì để so
    const info = await this.categoriesService.describe([incoming, ...inZone]);
    const nameOf = (code: string): string => info.get(code)?.name ?? code;
    const groupOf = (code: string): string => info.get(code)?.parentCode ?? code;
    if (!designated && inZone.some((c) => groupOf(c) === groupOf(incoming))) return;
    const allowed = inZone.map(nameOf).join(', ');
    throw new AppException(
      WAREHOUSE_ERROR_CODES.BIN_WRONG_CATEGORY,
      designated
        ? `Không cho phép: ô "${bin.bin_code}" chỉ để ${allowed}, không để được ${nameOf(incoming)} (mã "${master}"). Chọn ô dành cho ${nameOf(incoming)}.`
        : `Không cho phép: khu của ô "${bin.bin_code}" chỉ để ${allowed}, không để được ${nameOf(incoming)} (mã "${master}"). Chọn khu dành cho ${nameOf(incoming)}.`,
      HttpStatus.CONFLICT,
      { binCode: bin.bin_code, allowedCategories: inZone, incomingCategory: incoming, incomingSku: master },
    );
  }

  /**
   * AOFP-368 — hàng của các SKU nội bộ này có được xếp vượt sức chứa không (theo cờ
   * `allow_over_capacity` của danh mục). Chưa nối SKU nội bộ / không rõ danh mục → cho
   * (giới hạn mềm như trước).
   */
  private async allowsOverCapacity(masters: (string | null | undefined)[]): Promise<boolean> {
    const codes = [...new Set(masters.filter((m): m is string => typeof m === 'string' && m.length > 0))];
    if (codes.length === 0 || !this.masterSkuModel) return true;
    const rows = await this.masterSkuModel.find({ master_sku: { $in: codes } }).select('category_code').lean();
    const categoryCodes = [...new Set(rows.map((r) => r.category_code).filter(Boolean))];
    return this.categoriesService.allowsOverCapacity(categoryCodes);
  }

  /**
   * AOFP-368 — kiểm sức chứa ô (tính trên TỔNG hàng mọi SKU trong ô — K2).
   *  - Hàng mềm (quần áo): vượt → 409 WH_BIN_OVER_CAPACITY, force=true vẫn xếp.
   *    06/12/2026 — nhưng tối đa sức chứa + 30%; quá mức đó → 409 WH_BIN_OVER_CAPACITY_LIMIT, force không qua.
   *  - Hàng cứng (giày, dép, túi): vượt → 409 WH_BIN_OVER_CAPACITY_HARD, bỏ qua force.
   * Trả true khi hàng được xếp VƯỢT sức chứa (đã force) — để báo Store Owner/Admin.
   * `noLimit` chỉ dùng cho hàng hoàn về kho (hàng đã có thật, phải cất được).
   */
  private async assertBinCapacity(
    bin: { _id: Types.ObjectId; bin_code: string; capacity?: number | null; zone_id?: Types.ObjectId; warehouse_id?: Types.ObjectId; is_system?: boolean | null },
    incoming: number,
    force: boolean,
    masters: (string | null | undefined)[],
    options: { noLimit?: boolean; allowNoCapacity?: boolean; sku?: StockSkuRef; excludeAssignmentId?: Types.ObjectId } = {},
  ): Promise<boolean> {
    if (incoming <= 0) return false;
    // 09/12/2026 — khu dự trữ: không xếp vượt; mỗi mã tối đa RESERVE_MAX_PER_SKU.
    // 10/12/2026 — ô Khu lưu trữ không có sức chứa ô: kiểm TRƯỚC, giới hạn tính theo mã.
    if (options.noLimit !== true && bin.is_system === true) {
      await this.assertReserveLimit(bin, incoming, options.sku, options.excludeAssignmentId);
      return false;
    }
    if (typeof bin.capacity !== 'number') {
      // 07/12/2026 (10.15 d) — ô chưa có sức chứa (ô cũ) thì chặn nhập / nhập thêm / gán kèm tồn / chuyển vào,
      // để Admin điền sức chứa trước. Hàng hoàn (noLimit) và kiểm kê (allowNoCapacity) vẫn cho qua.
      if (options.noLimit === true || options.allowNoCapacity === true) return false;
      throw new AppException(
        WAREHOUSE_ERROR_CODES.BIN_CAPACITY_MISSING,
        `Ô "${bin.bin_code}" chưa có sức chứa — Admin cần điền sức chứa trước khi nhập hàng vào ô này.`,
        HttpStatus.CONFLICT,
        { binCode: bin.bin_code },
      );
    }
    if (options.noLimit !== true && (await this.isReserveBin(bin))) {
      await this.assertReserveLimit(bin, incoming, options.sku, options.excludeAssignmentId);
      return false;
    }
    const current = await this.countStockUnits({ bin_location_id: bin._id });
    if (current + incoming <= bin.capacity) return false;
    if (!(await this.allowsOverCapacity(masters))) {
      const remaining = Math.max(0, bin.capacity - current);
      throw new AppException(
        WAREHOUSE_ERROR_CODES.BIN_OVER_CAPACITY_HARD,
        `Ô "${bin.bin_code}" chứa tối đa ${String(bin.capacity)}, đang có ${String(current)} — thêm ${String(incoming)} sẽ vượt. Giày, dép, túi không xếp vượt sức chứa được: chỉ còn chỗ cho ${String(remaining)}, phần còn lại chọn ô khác.`,
        HttpStatus.CONFLICT,
        { binCode: bin.bin_code, capacity: bin.capacity, current, incoming, remaining },
      );
    }
    const maxWithForce = this.maxWithForce(bin.capacity);
    if (options.noLimit !== true && current + incoming > maxWithForce) {
      const remainingWithForce = Math.max(0, maxWithForce - current);
      throw new AppException(
        WAREHOUSE_ERROR_CODES.BIN_OVER_CAPACITY_LIMIT,
        `Ô "${bin.bin_code}" chứa tối đa ${String(bin.capacity)} (xếp vượt được tới ${String(maxWithForce)}), đang có ${String(current)} — thêm ${String(incoming)} là quá giới hạn. Chỉ xếp thêm được ${String(remainingWithForce)}, phần còn lại chọn ô khác.`,
        HttpStatus.CONFLICT,
        { binCode: bin.bin_code, capacity: bin.capacity, current, incoming, maxWithForce, remainingWithForce },
      );
    }
    if (!force) this.throwOverCapacity(bin.bin_code, bin.capacity, current, incoming);
    return true;
  }

  /** 06/12/2026 — báo Store Owner + Admin: phiếu nhập xếp hàng vượt sức chứa ô. Lỗi chỉ log. */
  private async notifyOverCapacity(receiptCode: string, binCodes: string[], receiptId: string): Promise<void> {
    if (!this.notificationsService || binCodes.length === 0) return;
    for (const role of [UserRole.STORE_OWNER, UserRole.ADMIN]) {
      try {
        await this.notificationsService.notify({
          recipientRole: role,
          type: NotificationType.BIN_OVER_CAPACITY,
          severity: 'warning',
          title: `Phiếu nhập ${receiptCode} xếp vượt sức chứa ô`,
          message: `Ô ${binCodes.join(', ')} đang chứa nhiều hơn sức chứa — sắp xếp lại hoặc chuyển bớt sang ô khác.`,
          relatedEntityType: 'stock_receipt',
          relatedEntityId: receiptId,
        });
      } catch (error: unknown) {
        this.logger.warn(`Không gửi được thông báo vượt sức chứa: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }

  /** 06/12/2026 — số phiếu NCC (cùng NCC) đã dùng cho phiếu nhập khác → 409. */
  private async assertDocumentNoUnused(doc: ResolvedSupplierDocument, session?: ClientSession, fromPhoto = false): Promise<void> {
    if (!doc.key || !this.receiptModel) return;
    const existing = await this.receiptModel
      .findOne({ supplier_document_key: doc.key })
      .select('receipt_code received_at')
      .session(session ?? null)
      .lean();
    if (!existing) return;
    throw new AppException(
      WAREHOUSE_ERROR_CODES.RECEIPT_DOCUMENT_REUSED,
      fromPhoto
        ? `Ảnh này là phiếu ${doc.documentNo ?? ''}, đã nhập ở phiếu ${existing.receipt_code} ngày ${existing.received_at.toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })} — mỗi tờ phiếu chỉ nhập 1 lần.`
        : `Phiếu NCC số "${doc.documentNo ?? ''}" đã được nhập ở phiếu ${existing.receipt_code} — mỗi tờ phiếu chỉ nhập 1 lần. Hàng chuyển từ ô khác thì dùng "Chuyển ô".`,
      HttpStatus.CONFLICT,
      { documentNo: doc.documentNo, existingReceiptCode: existing.receipt_code, existingReceivedAt: existing.received_at, fromPhoto },
    );
  }

  private layoutFail(code: string, message: string, details?: Record<string, unknown>): never {
    throw new AppException(code, message, HttpStatus.BAD_REQUEST, details);
  }

  /** Tạo 1 kệ + toàn bộ ô bên trong (tất cả hoặc không ô nào — transaction). */
  /**
   * 10/12/2026 (Thuận chốt) — sức chứa 1 ô: khu lấy hàng ≤ PICK_BIN_MAX_CAPACITY (30), khu dự trữ ≤ RESERVE_BIN_MAX_CAPACITY (500).
   * VD tạo kệ khu KA sức chứa 100/ô → 400 WH_BIN_CAPACITY_LIMIT (tối đa 30).
   */
  private assertBinCapacityLimit(zone: { zone_code: string; zone_type?: string | null }, capacity: number, binCode?: string): void {
    const reserve = zone.zone_type === 'reserve';
    const max = reserve ? RESERVE_BIN_MAX_CAPACITY : PICK_BIN_MAX_CAPACITY;
    if (capacity <= max) return;
    throw new AppException(
      WAREHOUSE_ERROR_CODES.BIN_CAPACITY_LIMIT,
      `Sức chứa ${String(capacity)} quá lớn — mỗi ô ${reserve ? 'khu dự trữ' : 'khu lấy hàng'} chứa tối đa ${String(max)}${binCode ? ` (ô "${binCode}")` : ''}.`,
      HttpStatus.BAD_REQUEST,
      { zoneCode: zone.zone_code, zoneType: reserve ? 'reserve' : 'pick', capacity, max, ...(binCode ? { binCode } : {}) },
    );
  }

  async createRack(zoneId: string, dto: CreateRackDto): Promise<BinLocationDocument[]> {
    const zone = await this.assertZoneExists(zoneId);
    if (zone.is_active === false) {
      throw new AppException(WAREHOUSE_ERROR_CODES.ZONE_INACTIVE, `Khu "${zone.zone_code}" đã bị vô hiệu hóa.`, HttpStatus.CONFLICT, { zoneId });
    }
    await this.assertWarehouseActive(zone.warehouse_id.toString());
    this.assertNotStorageZone(zone);
    // 10/12/2026 — không tạo kệ trong khu dự trữ cũ: hàng dự trữ giờ vào Khu lưu trữ (ngoài kệ).
    if (zone.zone_type === 'reserve') this.assertNotReserveZoneType('reserve');
    if (!ZONE_CODE_V2_REGEX.test(zone.zone_code)) {
      throw new AppException(
        WAREHOUSE_ERROR_CODES.ZONE_LEGACY_FORMAT,
        `Khu "${zone.zone_code}" dùng mã chuẩn cũ — kệ chuẩn mới chỉ tạo trong khu mã KA..KZ. Tạo khu mới theo chuẩn.`,
        HttpStatus.CONFLICT,
        { zoneId, zoneCode: zone.zone_code },
      );
    }
    this.assertBinCapacityLimit(zone, dto.capacity_per_cell);
    const category = await this.categoriesService.getActiveLevel2(dto.category_code);

    const tierNumbers = dto.tiers.map((t) => t.tier);
    if (new Set(tierNumbers).size !== tierNumbers.length) {
      this.layoutFail(WAREHOUSE_ERROR_CODES.INVALID_RACK_LAYOUT, 'Có tầng bị khai trùng.', { tiers: tierNumbers });
    }
    const badSizes = dto.tiers.filter((t) => !category.size_scale.includes(t.size)).map((t) => t.size);
    if (badSizes.length > 0) {
      this.layoutFail(WAREHOUSE_ERROR_CODES.SIZE_NOT_IN_SCALE, `Size ${badSizes.join(', ')} không thuộc thang size của "${category.code}" (${category.size_scale.join(', ')}).`, { badSizes, sizeScale: category.size_scale });
    }
    if (dto.cell_colors && dto.cell_colors.length !== dto.cells_per_tier) {
      this.layoutFail(WAREHOUSE_ERROR_CODES.INVALID_RACK_LAYOUT, `Khai ${String(dto.cell_colors.length)} màu cho ${String(dto.cells_per_tier)} ô — phải bằng nhau (mỗi ô 1 màu).`);
    }
    const existing = await this.binModel.countDocuments({ zone_id: zone._id, aisle: dto.aisle, side: dto.side, rack: dto.bay, layout_version: 2 });
    if (existing > 0) {
      throw new AppException(WAREHOUSE_ERROR_CODES.RACK_EXISTS, `Kệ ${dto.aisle}-${dto.side}${String(dto.bay).padStart(2, '0')} đã tồn tại trong khu "${zone.zone_code}".`, HttpStatus.CONFLICT, { zoneId });
    }

    const docs = dto.tiers.flatMap((t) =>
      Array.from({ length: dto.cells_per_tier }, (_v, i) => {
        const pos = { zoneCode: zone.zone_code, aisle: dto.aisle, side: dto.side, bay: dto.bay, tier: t.tier, cell: i + 1 };
        return {
          warehouse_id: zone.warehouse_id,
          zone_id: zone._id,
          bin_code: buildBinCodeV2(pos),
          aisle: dto.aisle,
          rack: dto.bay, // giữ tương thích code cũ đọc rack/level
          level: t.tier,
          layout_version: 2 as const,
          side: dto.side,
          cell: i + 1,
          capacity: dto.capacity_per_cell, // 07/12/2026 (10.15) — bắt buộc
          designated: { category_code: category.code, size: t.size, color_code: dto.cell_colors?.[i] ?? null },
          pick_sequence: computePickSequence(pos),
          is_active: true,
        };
      }),
    );
    try {
      await this.runInTransaction(async (session) => {
        await this.binModel.insertMany(docs, { session });
      });
    } catch (error: unknown) {
      if (this.isDuplicateKeyError(error)) {
        throw new AppException(WAREHOUSE_ERROR_CODES.RACK_EXISTS, 'Mã ô bị trùng (có thể vừa có người tạo cùng kệ).', HttpStatus.CONFLICT, { zoneId });
      }
      throw error;
    }
    return this.binModel.find({ zone_id: zone._id, aisle: dto.aisle, side: dto.side, rack: dto.bay, layout_version: 2 }).sort({ pick_sequence: 1 });
  }

  /**
   * 02/01/2027 — thêm ô vào 1 tầng của kệ đã có. VD tầng 1 đang có ô 1..3, thêm 2 → ô 4, 5. Ô cũ không đổi.
   * Khu Áo không nhận ô khai loại Quần: loại phải cùng nhóm cha với các ô khác trong khu.
   */
  async addRackCells(zoneId: string, dto: AddRackCellsDto): Promise<BinLocationDocument[]> {
    const zone = await this.assertZoneExists(zoneId);
    if (zone.is_active === false) {
      throw new AppException(WAREHOUSE_ERROR_CODES.ZONE_INACTIVE, `Khu "${zone.zone_code}" đã bị vô hiệu hóa.`, HttpStatus.CONFLICT, { zoneId });
    }
    await this.assertWarehouseActive(zone.warehouse_id.toString());
    this.assertNotStorageZone(zone);
    if (zone.zone_type === 'reserve') this.assertNotReserveZoneType('reserve');
    this.assertBinCapacityLimit(zone, dto.capacity_per_cell);
    const category = await this.categoriesService.getActiveLevel2(dto.category_code);
    const badSizes = dto.cells.flatMap((c) => (c.size !== undefined && !category.size_scale.includes(c.size) ? [c.size] : []));
    if (badSizes.length > 0) {
      this.layoutFail(WAREHOUSE_ERROR_CODES.SIZE_NOT_IN_SCALE, `Size ${badSizes.join(', ')} không thuộc thang size của "${category.code}" (${category.size_scale.join(', ')}).`, { badSizes, sizeScale: category.size_scale });
    }
    const rackCode = `${dto.aisle}-${dto.side}${String(dto.bay).padStart(2, '0')}`;
    // Tính cả ô đã tắt: mã ô của chúng vẫn còn, không được tạo trùng.
    const rack = await this.binModel
      .find({ zone_id: zone._id, aisle: dto.aisle, side: dto.side, rack: dto.bay, layout_version: 2 })
      .select('level cell')
      .lean();
    if (rack.length === 0) {
      throw new AppException(WAREHOUSE_ERROR_CODES.RACK_NOT_FOUND, `Chưa có kệ ${rackCode} trong khu "${zone.zone_code}" — hãy tạo kệ trước.`, HttpStatus.NOT_FOUND, { zoneId });
    }
    const last = Math.max(0, ...rack.filter((b) => b.level === dto.tier).map((b) => b.cell ?? 0));
    const free = LAYOUT_LIMITS.MAX_CELL - last;
    if (dto.cells.length > free) {
      throw new AppException(
        WAREHOUSE_ERROR_CODES.TIER_FULL,
        `Tầng ${String(dto.tier)} của kệ ${rackCode} chỉ thêm được ${String(free)} ô (mỗi tầng tối đa ${String(LAYOUT_LIMITS.MAX_CELL)} ô).`,
        HttpStatus.CONFLICT,
        { tier: dto.tier, free, requested: dto.cells.length },
      );
    }
    const docs = dto.cells.map((c, i) => {
      const pos = { zoneCode: zone.zone_code, aisle: dto.aisle, side: dto.side, bay: dto.bay, tier: dto.tier, cell: last + 1 + i };
      return {
        warehouse_id: zone.warehouse_id, zone_id: zone._id, bin_code: buildBinCodeV2(pos), aisle: dto.aisle, rack: dto.bay, level: dto.tier,
        layout_version: 2 as const, side: dto.side, cell: pos.cell, capacity: dto.capacity_per_cell,
        designated: { category_code: category.code, size: c.size ?? null, color_code: c.color_code ?? null },
        pick_sequence: computePickSequence(pos), is_active: true,
      };
    });
    await this.assertCategoryFitsZone(zone, category.code);
    try {
      await this.runInTransaction(async (session) => {
        await this.binModel.insertMany(docs, { session });
      });
    } catch (error: unknown) {
      if (this.isDuplicateKeyError(error)) {
        throw new AppException(WAREHOUSE_ERROR_CODES.TIER_FULL, 'Vừa có người thêm ô vào tầng này. Tải lại rồi thử lại.', HttpStatus.CONFLICT, { zoneId });
      }
      throw error;
    }
    return this.binModel.find({ zone_id: zone._id, bin_code: { $in: docs.map((d) => d.bin_code) } }).sort({ pick_sequence: 1 });
  }

  /** Loại hàng của ô mới phải cùng nhóm cha (Áo, Quần…) với các ô đang có trong khu. */
  private async assertCategoryFitsZone(zone: { _id: Types.ObjectId; zone_code: string }, categoryCode: string): Promise<void> {
    const inZone = (await this.binModel.distinct('designated.category_code', { zone_id: zone._id, ...ACTIVE_ONLY })).filter((c): c is string => typeof c === 'string');
    if (inZone.length === 0 || inZone.includes(categoryCode)) return;
    const info = await this.categoriesService.describe([categoryCode, ...inZone]);
    const groupOf = (code: string): string => info.get(code)?.parentCode ?? code;
    if (inZone.some((c) => groupOf(c) === groupOf(categoryCode))) return;
    const nameOf = (code: string): string => info.get(code)?.name ?? code;
    throw new AppException(
      WAREHOUSE_ERROR_CODES.BIN_WRONG_CATEGORY,
      `Không cho phép: khu "${zone.zone_code}" chỉ để ${inZone.map(nameOf).join(', ')}, không tạo ô cho ${nameOf(categoryCode)}.`,
      HttpStatus.CONFLICT,
      { zoneCode: zone.zone_code, allowedCategories: inZone, incomingCategory: categoryCode },
    );
  }

  /**
   * 02/01/2027 — nhân viên kho báo Admin khu hết ô cho 1 loại hàng. Cùng khu + loại chỉ báo 1 lần trong 30 phút;
   * trong lúc đó trả `sent: false` để màn hình ghi "đã báo rồi".
   * shortcut: mốc giờ giữ trong bộ nhớ; chạy nhiều máy BE thì mỗi máy có thể báo 1 lần.
   */
  async requestRack(warehouseId: string, dto: RackRequestDto, requestedBy: string): Promise<{ sent: boolean }> {
    const zone = await this.assertZoneExists(dto.zone_id);
    if (zone.warehouse_id.toString() !== warehouseId) {
      throw new AppException(WAREHOUSE_ERROR_CODES.ZONE_NOT_FOUND, 'Khu này không thuộc kho đang chọn.', HttpStatus.NOT_FOUND, { zoneId: dto.zone_id });
    }
    const category = await this.categoriesService.getActiveLevel2(dto.category_code);
    const key = `${dto.zone_id}:${category.code}`;
    const now = Date.now();
    if (now - (this.rackRequestedAt.get(key) ?? 0) < RACK_REQUEST_COOLDOWN_MS) return { sent: false };
    if (!this.notificationsService) return { sent: false };
    await this.notificationsService.notify({
      recipientRole: UserRole.ADMIN,
      type: NotificationType.RACK_NEEDED,
      severity: 'warning',
      title: `Khu ${zone.zone_name} hết ô cho ${category.name}`,
      message: `${requestedBy} cần ô trống để xếp ${category.name} vào khu ${zone.zone_code}. Thêm ô hoặc thêm kệ mới ở Cấu hình kho.`,
      relatedEntityType: 'warehouse_zone',
      relatedEntityId: dto.zone_id,
    });
    this.rackRequestedAt.set(key, now);
    return { sent: true };
  }

  /** Sửa sức chứa + thuộc tính đăng ký của 1 ô (thiếu chức năng Sửa kệ từ K1). */
  async updateBin(binId: string, dto: UpdateBinDto): Promise<BinLocationDocument> {
    const bin = await this.assertBinExists(binId);
    this.assertNotStorageBin(bin);
    const set: Record<string, unknown> = {};

    if (dto.capacity !== undefined) {
      const binZone = await this.zoneModel.findById(bin.zone_id).select('zone_code zone_type').lean();
      this.assertBinCapacityLimit({ zone_code: binZone?.zone_code ?? '?', zone_type: binZone?.zone_type ?? null }, dto.capacity, bin.bin_code);
      const current = await this.countStockUnits({ bin_location_id: bin._id });
      if (current > dto.capacity) this.throwOverCapacity(bin.bin_code, dto.capacity, current, 0);
      set.capacity = dto.capacity;
    }

    const touchesDesignation =
      dto.designated_category_code !== undefined || dto.designated_size !== undefined || dto.designated_color_code !== undefined;
    if (touchesDesignation) {
      // SỬA (26/09/2026, rà K2) — ô đang có hàng mà đổi danh mục/size/màu thì
      // nhãn trên hệ thống nói 1 đằng, thùng thật chứa 1 nẻo (VD đăng ký "size M"
      // nhưng trong thùng vẫn là size L) -> nhân viên lấy nhầm. Bắt dọn ô trước.
      const unitsHere = await this.countStockUnits({ bin_location_id: bin._id });
      if (unitsHere > 0) {
        throw new AppException(
          WAREHOUSE_ERROR_CODES.BIN_HAS_STOCK_DESIGNATION,
          `Ô "${bin.bin_code}" đang chứa ${String(unitsHere)} đơn vị hàng — chuyển hết hàng ra trước khi đổi danh mục/size/màu đăng ký.`,
          HttpStatus.CONFLICT,
          { binId, unitsInStock: unitsHere },
        );
      }
      const categoryCode = dto.designated_category_code ?? bin.designated?.category_code;
      const size = dto.designated_size ?? bin.designated?.size;
      if (categoryCode) {
        const category = await this.categoriesService.getActiveLevel2(categoryCode);
        if (size && !category.size_scale.includes(size)) {
          this.layoutFail(WAREHOUSE_ERROR_CODES.SIZE_NOT_IN_SCALE, `Size "${size}" không thuộc thang size của "${category.code}" (${category.size_scale.join(', ')}).`, { size, sizeScale: category.size_scale });
        }
      } else if (size) {
        this.layoutFail(WAREHOUSE_ERROR_CODES.INVALID_RACK_LAYOUT, 'Muốn đăng ký size phải có danh mục.');
      }
      if (dto.designated_category_code !== undefined) set['designated.category_code'] = dto.designated_category_code;
      if (dto.designated_size !== undefined) set['designated.size'] = dto.designated_size;
      if (dto.designated_color_code !== undefined) set['designated.color_code'] = dto.designated_color_code;
    }

    if (Object.keys(set).length === 0) {
      throw new AppException(WAREHOUSE_ERROR_CODES.NOTHING_TO_UPDATE, 'Không có trường nào để cập nhật.', HttpStatus.BAD_REQUEST);
    }
    await this.binModel.updateOne({ _id: bin._id }, { $set: set });
    return this.assertBinExists(binId);
  }

  /**
   * Gợi ý ô để xếp hàng theo thuộc tính (danh mục bắt buộc; size, màu tùy chọn).
   * Mức khớp: 3 = đủ danh mục+size+màu; 2 = danh mục+size; 1 = cùng danh mục.
   * Trong cùng mức: ô còn trống nhiều hơn đứng trước, rồi theo lộ trình.
   * Quy tắc xếp kệ là GỢI Ý, không phải ràng buộc — Admin vẫn chọn ô khác được.
   */
  async suggestBins(
    warehouseId: string,
    query: { category_code: string; size?: string; color_code?: string },
  ): Promise<{ bin: BinLocationDocument; matchLevel: 1 | 2 | 3; usedUnits: number; freeCapacity: number | null }[]> {
    await this.assertWarehouseActive(warehouseId);
    await this.categoriesService.getActiveLevel2(query.category_code);
    const bins = await this.binModel.find({
      warehouse_id: new Types.ObjectId(warehouseId),
      'designated.category_code': query.category_code,
      ...ACTIVE_ONLY,
    });
    if (bins.length === 0) return [];
    const usage = await this.assignmentModel.aggregate<{ _id: Types.ObjectId; used: number }>([
      { $match: { bin_location_id: { $in: bins.map((b) => b._id) } } },
      { $group: { _id: '$bin_location_id', used: { $sum: '$quantity_on_hand' } } },
    ]);
    const usedMap = new Map(usage.map((u) => [u._id.toString(), u.used]));
    return bins
      .map((bin) => {
        const sizeOk = query.size !== undefined && bin.designated?.size === query.size;
        const colorOk = query.color_code !== undefined && bin.designated?.color_code === query.color_code;
        const matchLevel: 1 | 2 | 3 = sizeOk && colorOk ? 3 : sizeOk ? 2 : 1;
        const usedUnits = usedMap.get(bin._id.toString()) ?? 0;
        const freeCapacity = typeof bin.capacity === 'number' ? Math.max(0, bin.capacity - usedUnits) : null;
        return { bin, matchLevel, usedUnits, freeCapacity };
      })
      .filter((r) => r.freeCapacity === null || r.freeCapacity > 0) // ô đã đầy thì không gợi ý
      .sort((a, b) =>
        b.matchLevel - a.matchLevel ||
        (b.freeCapacity ?? Number.MAX_SAFE_INTEGER) - (a.freeCapacity ?? Number.MAX_SAFE_INTEGER) ||
        (a.bin.pick_sequence ?? Number.MAX_SAFE_INTEGER) - (b.bin.pick_sequence ?? Number.MAX_SAFE_INTEGER),
      )
      .slice(0, 20);
  }
  /** 06/12/2026 — id các ô thuộc khu dự trữ (đang hoạt động) của kho. Kho chưa có khu dự trữ → rỗng. */
  /** 09/12/2026 — ô thuộc khu dự trữ? (khu `zone_type` = reserve). */
  private async isReserveBin(bin: { zone_id?: Types.ObjectId }): Promise<boolean> {
    if (!bin.zone_id) return false;
    const zone = await this.zoneModel.findById(bin.zone_id).select('zone_type').lean();
    return zone?.zone_type === 'reserve';
  }

  /**
   * 09/12/2026 — khu dự trữ giữ tối đa RESERVE_MAX_PER_SKU cho mỗi mã. VD ô dự trữ của QUAN-01-DEN-M đang có 480,
   * nhập thêm 30 → 409 WH_RESERVE_LIMIT (chỉ còn chỗ cho 20), không nhập phần nào của phiếu.
   */
  private async assertReserveLimit(
    bin: { _id: Types.ObjectId; bin_code: string; warehouse_id?: Types.ObjectId; is_system?: boolean | null },
    incoming: number,
    sku?: StockSkuRef,
    excludeAssignmentId?: Types.ObjectId,
  ): Promise<void> {
    // 10/12/2026 — đếm theo MÃ trên mọi ô dự trữ của kho (Khu lưu trữ chứa nhiều mã trong 1 ô hệ thống).
    // Thiếu thông tin mã (lời gọi cũ) → đếm cả ô như trước.
    let current: number;
    if (sku && bin.warehouse_id) {
      const reserveIds = [...(await this.reserveBinIds(bin.warehouse_id)), bin._id.toString()].map((id) => new Types.ObjectId(id));
      current = await this.countStockUnits({
        warehouse_id: bin.warehouse_id,
        bin_location_id: { $in: reserveIds },
        ...(excludeAssignmentId ? { _id: { $ne: excludeAssignmentId } } : {}),
        ...stockFilterFor(sku.master_sku ?? undefined, sku.platform, sku.shop_id, sku.seller_sku),
      });
    } else {
      current = await this.countStockUnits({ bin_location_id: bin._id });
    }
    if (current + incoming <= RESERVE_MAX_PER_SKU) return;
    const remaining = Math.max(0, RESERVE_MAX_PER_SKU - current);
    const where = bin.is_system === true ? 'Khu lưu trữ' : `ô "${bin.bin_code}"`;
    const name = sku ? ` mã "${sku.master_sku ?? sku.seller_sku}"` : '';
    throw new AppException(
      WAREHOUSE_ERROR_CODES.RESERVE_LIMIT,
      `Khu lưu trữ mỗi mã giữ tối đa ${String(RESERVE_MAX_PER_SKU)}: ${where} đang có${name} ${String(current)}, thêm ${String(incoming)} sẽ vượt (chỉ còn chỗ cho ${String(remaining)}). Không nhập thêm lô nào cho mã này cho tới khi dự trữ giảm.`,
      HttpStatus.CONFLICT,
      { binCode: bin.bin_code, limit: RESERVE_MAX_PER_SKU, current, incoming, remaining, ...(sku ? { sku: sku.master_sku ?? sku.seller_sku } : {}) },
    );
  }

  /**
   * 10/12/2026 — MỖI MÃ CHỈ 1 Ô DỰ TRỮ (Thuận chốt): mã đã có hàng ở 1 ô khu dự trữ thì không đưa vào ô dự trữ
   * thứ 2 (gán, nhập phiếu, chuyển ô, sửa gán). Mọi ô lấy hàng của mã đều bổ sung từ đúng ô dự trữ đó, nên
   * giới hạn 500 của ô dự trữ cũng là giới hạn 500 của mã. VD QUAN-01-DEN-M đang có 300 ở KD-1-1 → nhập vào
   * KD-1-2 bị 409 WH_RESERVE_SKU_HAS_BIN (kèm ô KD-1-1). `excludeAssignmentId`: dòng tồn đang được dời đi hết.
   */
  private async assertOneReserveBinPerSku(
    warehouseId: Types.ObjectId,
    destBinId: Types.ObjectId,
    sku: { master_sku?: string | null; platform: MarketplacePlatform; shop_id: string; seller_sku: string },
    excludeAssignmentId?: Types.ObjectId,
  ): Promise<void> {
    const reserve = await this.reserveBinIds(warehouseId);
    if (!reserve.has(destBinId.toString())) return;
    const others = [...reserve].filter((id) => id !== destBinId.toString()).map((id) => new Types.ObjectId(id));
    if (others.length === 0) return;
    const held = await this.assignmentModel
      .findOne({
        warehouse_id: warehouseId,
        bin_location_id: { $in: others },
        quantity_on_hand: { $gt: 0 },
        ...(excludeAssignmentId ? { _id: { $ne: excludeAssignmentId } } : {}),
        ...stockFilterFor(sku.master_sku ?? undefined, sku.platform, sku.shop_id, sku.seller_sku),
      });
    if (!held) return;
    const code = (await this.binCodesByIds([held.bin_location_id])).get(held.bin_location_id.toString()) ?? '?';
    const name = sku.master_sku ?? sku.seller_sku;
    throw new AppException(
      WAREHOUSE_ERROR_CODES.RESERVE_SKU_HAS_BIN,
      `Mã "${name}" đã có ${String(held.quantity_on_hand)} ở ô dự trữ "${code}" — mỗi mã chỉ 1 ô dự trữ, hãy cất vào ô "${code}".`,
      HttpStatus.CONFLICT,
      { sku: name, reserveBinCode: code, quantity: held.quantity_on_hand },
    );
  }

  private async reserveBinIds(warehouseId: Types.ObjectId): Promise<Set<string>> {
    const zones = await this.zoneModel.find({ warehouse_id: warehouseId, zone_type: 'reserve', ...ACTIVE_ONLY }).select('_id').lean();
    if (zones.length === 0) return new Set();
    const bins = await this.binModel.find({ zone_id: { $in: zones.map((z) => z._id) }, ...ACTIVE_ONLY }).select('_id').lean();
    return new Set(bins.map((b) => b._id.toString()));
  }

  /**
   * 10/12/2026 — khu + ô hệ thống của Khu lưu trữ (zone_type reserve, is_system). Upsert nên gọi lặp / đồng thời
   * không tạo trùng (unique {warehouse_id, zone_code} và {warehouse_id, bin_code}).
   */
  private async ensureStorageBin(warehouseId: Types.ObjectId): Promise<BinLocationDocument> {
    const zone = await this.zoneModel.findOneAndUpdate(
      { warehouse_id: warehouseId, zone_code: STORAGE_ZONE_CODE },
      {
        $setOnInsert: {
          warehouse_id: warehouseId,
          zone_code: STORAGE_ZONE_CODE,
          zone_name: 'Khu lưu trữ',
          description: 'Hệ thống tạo — hàng dự trữ ngoài kệ, mỗi mã 1 dòng',
          zone_type: 'reserve',
          is_system: true,
          is_active: true,
        },
      },
      { upsert: true, returnDocument: 'after' },
    );
    const bin = await this.binModel.findOneAndUpdate(
      { warehouse_id: warehouseId, bin_code: STORAGE_BIN_CODE },
      {
        $setOnInsert: {
          warehouse_id: warehouseId,
          zone_id: zone._id,
          bin_code: STORAGE_BIN_CODE,
          aisle: 'LT',
          rack: 0,
          level: 0,
          capacity: null,
          is_system: true,
          is_active: true,
        },
      },
      { upsert: true, returnDocument: 'after' },
    );
    return bin;
  }

  /** 10/12/2026 — khu hệ thống của Khu lưu trữ không sửa / tắt / xoá / tạo kệ được. */
  private assertNotStorageZone(zone: { _id: Types.ObjectId; zone_code: string; is_system?: boolean | null }): void {
    if (zone.is_system !== true) return;
    throw new AppException(
      WAREHOUSE_ERROR_CODES.STORAGE_ZONE_LOCKED,
      'Khu lưu trữ do hệ thống quản lý (không có dãy / kệ) — không sửa, tắt, xoá hay tạo kệ trong khu này.',
      HttpStatus.CONFLICT,
      { zoneId: zone._id.toString(), zoneCode: zone.zone_code },
    );
  }

  private assertNotStorageBin(bin: { _id: Types.ObjectId; bin_code: string; is_system?: boolean | null }): void {
    if (bin.is_system !== true) return;
    throw new AppException(
      WAREHOUSE_ERROR_CODES.STORAGE_ZONE_LOCKED,
      'Ô Khu lưu trữ do hệ thống quản lý — không sửa, tắt hay xoá.',
      HttpStatus.CONFLICT,
      { binId: bin._id.toString(), binCode: bin.bin_code },
    );
  }

  /** 10/12/2026 — không tạo khu dự trữ có kệ nữa: hàng dự trữ vào Khu lưu trữ (ngoài kệ) tự động. */
  private assertNotReserveZoneType(zoneType: string | undefined): void {
    if (zoneType !== 'reserve') return;
    throw new AppException(
      WAREHOUSE_ERROR_CODES.RESERVE_ZONE_RETIRED,
      'Khu dự trữ không còn nằm trên kệ — hàng dự trữ tự vào Khu lưu trữ khi nhập vượt ô lấy hàng. Chỉ tạo khu lấy hàng.',
      HttpStatus.BAD_REQUEST,
      { zoneType },
    );
  }

  /**
   * 10/12/2026 — đổi khu dự trữ cũ sang khu lấy hàng: ô sức chứa trên PICK_BIN_MAX_CAPACITY (30) → chặn, kèm danh sách ô.
   * VD khu KB có ô sức chứa 400 → hạ sức chứa các ô xuống ≤ 30 trước.
   */
  private async assertZoneBinsFitPickCap(zone: { _id: Types.ObjectId; zone_code: string }): Promise<void> {
    const over = await this.binModel
      .find({ zone_id: zone._id, capacity: { $gt: PICK_BIN_MAX_CAPACITY } })
      .select('bin_code capacity')
      .lean();
    if (over.length === 0) return;
    const bins = over.map((b) => ({ binCode: b.bin_code, capacity: b.capacity ?? 0 })).sort((a, b) => a.binCode.localeCompare(b.binCode));
    throw new AppException(
      WAREHOUSE_ERROR_CODES.ZONE_BINS_OVER_PICK_CAP,
      `Khu "${zone.zone_code}" còn ${String(bins.length)} ô sức chứa trên ${String(PICK_BIN_MAX_CAPACITY)} (${bins.slice(0, 5).map((b) => `${b.binCode}: ${String(b.capacity)}`).join(', ')}${bins.length > 5 ? '…' : ''}). Hạ sức chứa các ô này xuống ≤ ${String(PICK_BIN_MAX_CAPACITY)} trước khi đổi sang khu lấy hàng.`,
      HttpStatus.CONFLICT,
      { zoneId: zone._id.toString(), zoneCode: zone.zone_code, max: PICK_BIN_MAX_CAPACITY, bins },
    );
  }

  /**
   * 06/12/2026 — chống "nhập lô mới" thay cho "Chuyển ô": nhập vào ô LẤY HÀNG trong khi khu dự trữ còn
   * hàng cùng mã → 409 WH_RESERVE_HAS_SAME_SKU (kèm ô dự trữ + số lượng). Hàng mới thật từ NCC thì gửi
   * confirm_new_stock=true; muốn bổ sung thì dùng Chuyển ô từ khu dự trữ (không cộng khống tồn).
   */
  private async assertReserveNotHolding(
    warehouseId: Types.ObjectId,
    targets: { bin_location_id: Types.ObjectId; master_sku?: string | null; platform: string; shop_id: string; seller_sku: string }[],
    confirmed: boolean,
  ): Promise<void> {
    if (confirmed || targets.length === 0) return;
    const reserve = await this.reserveBinIds(warehouseId);
    if (reserve.size === 0) return;
    for (const t of targets) {
      if (reserve.has(t.bin_location_id.toString())) continue; // nhập thẳng vào khu dự trữ: bình thường
      const rows = await this.assignmentModel
        .find({
          warehouse_id: warehouseId,
          bin_location_id: { $in: [...reserve].map((id) => new Types.ObjectId(id)) },
          quantity_on_hand: { $gt: 0 },
          ...stockFilterFor(t.master_sku ?? undefined, t.platform, t.shop_id, t.seller_sku),
        })
        .select('bin_location_id quantity_on_hand')
        .lean();
      if (rows.length === 0) continue;
      const codes = await this.binCodesByIds(rows.map((r) => r.bin_location_id));
      const reserveBins = rows.map((r) => ({ binCode: codes.get(r.bin_location_id.toString()) ?? '?', quantity: r.quantity_on_hand }));
      const sku = t.master_sku ?? t.seller_sku;
      throw new AppException(
        WAREHOUSE_ERROR_CODES.RESERVE_HAS_SAME_SKU,
        `Mã "${sku}" còn ${reserveBins.map((b) => `${String(b.quantity)} ở ô ${b.binCode}`).join(', ')} (khu dự trữ). Đây là hàng MỚI từ nhà cung cấp, hay bổ sung từ khu dự trữ (dùng Chuyển ô)?`,
        HttpStatus.CONFLICT,
        { sku, reserveBins },
      );
    }
  }

  /**
   * 06/12/2026 — Admin đặt mức tối thiểu của mã ở ô lấy hàng (null = thôi theo dõi).
   * 10/12/2026 (Thuận chốt) — BỎ ngưỡng nhập tay: mọi ô lấy hàng dùng ngưỡng cố định PICK_REFILL_BELOW (5)
   * → 400 WH_MIN_QUANTITY_FIXED. Giữ route để web / app cũ nhận câu báo rõ thay vì 404.
   */
  async setMinQuantity(warehouseId: string, assignmentId: string, minQuantity: number | null): Promise<SkuBinAssignmentDocument> {
    const a = await this.getAssignmentInWarehouse(warehouseId, assignmentId);
    throw new AppException(
      WAREHOUSE_ERROR_CODES.MIN_QUANTITY_FIXED,
      `Ngưỡng bổ sung giờ cố định: ô lấy hàng còn dưới ${String(PICK_REFILL_BELOW)} là tự báo bổ sung — không đặt ngưỡng riêng từng ô nữa.`,
      HttpStatus.BAD_REQUEST,
      { assignmentId: a._id.toString(), requested: minQuantity, fixedBelow: PICK_REFILL_BELOW },
    );
  }

  /**
   * 06/12/2026 — DANH SÁCH CẦN BỔ SUNG: ô ở khu lấy hàng có mức tối thiểu mà tồn ≤ mức đó.
   * 09/12/2026 — thêm lý do (b): tổng tồn ở kệ lấy hàng của mã < số đang giữ cho đơn (chưa lấy), kể cả ô chưa đặt ngưỡng.
   * Gợi ý chuyển từ các ô khu dự trữ cùng mã (lô cũ nhất trước) cho tới đầy ô (sức chứa) hoặc
   * gấp đôi mức tối thiểu nếu ô không giới hạn. Thực hiện bằng "Chuyển ô" có sẵn (sổ cái + lô FIFO).
   */
  async replenishmentSuggestions(warehouseId: string): Promise<ReplenishmentSuggestion[]> {
    const warehouse = await this.getWarehouse(warehouseId);
    const whId = warehouse._id;
    const reserve = await this.reserveBinIds(whId);
    const pickRows = (await this.assignmentModel.find({ warehouse_id: whId }).lean()).filter((r) => !reserve.has(r.bin_location_id.toString()));
    if (pickRows.length === 0) return [];
    // 09/12/2026 (Thuận chốt) — 2 lý do cần bổ sung:
    //  (a) tồn ô ≤ ngưỡng bổ sung (min_quantity) — 10/12/2026: đổi thành tồn ô < PICK_REFILL_BELOW (5), ngưỡng cố định;
    //  (b) tổng tồn ở kệ lấy hàng của mã < số đang giữ cho đơn (chưa lấy) — VD kệ còn 30 (ngưỡng 20) mà đơn giữ 45.
    // "Đang giữ cho đơn" chỉ so với hàng trên kệ lấy hàng, không tính khu dự trữ.
    const keyOf = (r: { master_sku?: string | null; platform: string; shop_id: string; seller_sku: string }): string =>
      stockKeyOf(r.master_sku ?? undefined, r.platform, r.shop_id, r.seller_sku);
    const pickOnHand = new Map<string, number>();
    for (const r of pickRows) pickOnHand.set(keyOf(r), (pickOnHand.get(keyOf(r)) ?? 0) + Math.max(0, r.quantity_on_hand));
    const reserved = await this.reservedForOrders(whId, [...pickOnHand.keys()]);
    const pickBins = await this.binModel.find({ _id: { $in: pickRows.map((r) => r.bin_location_id) } }).select('capacity').lean();
    const pickCap = new Map(pickBins.map((b) => [b._id.toString(), typeof b.capacity === 'number' ? b.capacity : null]));
    const capOf = (r: (typeof pickRows)[number]): number | null => pickCap.get(r.bin_location_id.toString()) ?? null;
    const reasonsOf = (r: (typeof pickRows)[number]): ReplenishmentSuggestion['reasons'] => {
      const out: ReplenishmentSuggestion['reasons'] = [];
      // 10/12/2026 — ngưỡng cố định: tồn ô < PICK_REFILL_BELOW (ô sức chứa ≤ 5 thì < sức chứa), bỏ min_quantity nhập tay.
      const cap = capOf(r);
      if (cap !== null && r.quantity_on_hand < Math.min(PICK_REFILL_BELOW, cap)) out.push('below_min');
      if ((reserved.get(keyOf(r)) ?? 0) > (pickOnHand.get(keyOf(r)) ?? 0)) out.push('short_for_orders');
      return out;
    };
    const lowRows = pickRows.filter((r) => reasonsOf(r).length > 0);
    if (lowRows.length === 0) return [];
    const reserveRows =
      reserve.size === 0
        ? []
        : await this.assignmentModel
            .find({ warehouse_id: whId, bin_location_id: { $in: [...reserve].map((id) => new Types.ObjectId(id)) }, quantity_on_hand: { $gt: 0 } })
            .lean();
    const binIds = [...lowRows, ...reserveRows].map((r) => r.bin_location_id);
    const bins = await this.binModel.find({ _id: { $in: binIds } }).select('bin_code capacity pick_sequence is_active').lean();
    const binMap = new Map(bins.map((b) => [b._id.toString(), b]));
    const oldest = await this.lots.oldestLots(reserveRows.map((r) => r._id));
    const fifo = (r: (typeof reserveRows)[number]): number => (this.lots.enabled ? fifoDateOf(r, oldest) : 0);

    const out: ReplenishmentSuggestion[] = [];
    for (const r of lowRows) {
      const bin = binMap.get(r.bin_location_id.toString());
      if (bin?.is_active === false) continue;
      const reasons = reasonsOf(r);
      const min = typeof bin?.capacity === 'number' ? Math.min(PICK_REFILL_BELOW, bin.capacity) : PICK_REFILL_BELOW;
      const target = typeof bin?.capacity === 'number' ? bin.capacity : null;
      // (b) mà ô không có sức chứa / đã đầy → không có chỗ để bổ sung vào ô này.
      if (target === null || (!reasons.includes('below_min') && r.quantity_on_hand >= target)) continue;
      const need = Math.max(0, target - r.quantity_on_hand);
      const sources = reserveRows
        .filter((x) => this.isSameStockSku(x, r.master_sku, r.platform, r.shop_id, r.seller_sku))
        .sort((x, y) => fifo(x) - fifo(y) || (binMap.get(x.bin_location_id.toString())?.pick_sequence ?? 0) - (binMap.get(y.bin_location_id.toString())?.pick_sequence ?? 0));
      let remaining = need;
      const plan: ReplenishmentSuggestion['sources'] = [];
      for (const src of sources) {
        if (remaining <= 0) break;
        const take = Math.min(remaining, src.quantity_on_hand);
        remaining -= take;
        plan.push({ assignmentId: src._id.toString(), binLocationId: src.bin_location_id.toString(), binCode: binMap.get(src.bin_location_id.toString())?.bin_code ?? '?', quantityOnHand: src.quantity_on_hand, quantity: take });
      }
      out.push({
        assignmentId: r._id.toString(),
        binLocationId: r.bin_location_id.toString(),
        binCode: bin?.bin_code ?? '?',
        masterSku: r.master_sku ?? null,
        sellerSku: r.seller_sku,
        quantityOnHand: r.quantity_on_hand,
        minQuantity: min,
        reasons,
        reservedForOrders: reserved.get(keyOf(r)) ?? 0,
        pickOnHand: pickOnHand.get(keyOf(r)) ?? 0,
        targetQuantity: target,
        suggestedQuantity: need - remaining,
        reserveAvailable: sources.reduce((sum, x) => sum + x.quantity_on_hand, 0),
        sources: plan,
      });
    }
    // Gấp nhất trước: kệ không đủ cho đơn đang giữ, rồi ô còn ít nhất so với ngưỡng.
    const urgency = (x: ReplenishmentSuggestion): number => (x.reasons.includes('short_for_orders') ? 0 : 1);
    return out.sort(
      (a, b) => urgency(a) - urgency(b) || a.quantityOnHand / Math.max(1, a.minQuantity ?? a.targetQuantity) - b.quantityOnHand / Math.max(1, b.minQuantity ?? b.targetQuantity),
    );
  }

  /** 09/12/2026 — số đang giữ cho đơn (chưa lấy) theo khóa tồn, lấy từ StockReservationService qua ModuleRef. */
  private async reservedForOrders(warehouseId: Types.ObjectId, stockKeys: string[]): Promise<Map<string, number>> {
    const reservations = this.stockReservations();
    if (!reservations) return new Map();
    try {
      return await reservations.reservedInWarehouse(warehouseId, stockKeys);
    } catch (error: unknown) {
      this.logger.warn(`Không đọc được số giữ cho đơn: ${error instanceof Error ? error.message : String(error)}`);
      return new Map();
    }
  }

  /** StockReservationService không provide trong WarehouseModule (vòng phụ thuộc) → lấy lúc chạy; spec không có thì bỏ qua. */
  private stockReservations(): StockReservationService | undefined {
    try {
      return this.moduleRef?.get(StockReservationService, { strict: false });
    } catch {
      return undefined;
    }
  }

  /**
   * 06/12/2026 — gọi định kỳ (ReplenishmentScheduler): báo Warehouse Staff các ô lấy hàng MỚI xuống dưới mức
   * tối thiểu mà khu dự trữ còn hàng (mỗi ô báo 1 lần tới khi tồn lên lại trên mức). Trả số ô vừa báo.
   * 10/12/2026 — khu dự trữ hết mã → báo "cần nhập lô mới" (RESTOCK_NEEDED) cho Warehouse Staff + Admin + Store Owner.
   */
  /**
   * 10/12/2026 (Thuận chốt) — mã ở Khu lưu trữ về 0 → báo nhập lô mới (RESTOCK_NEEDED) cho Warehouse Staff + Admin +
   * Store Owner, mỗi dòng 1 lần tới khi có hàng lại. Trả số dòng vừa báo.
   */
  private async notifyStorageOutOfStock(warehouseId: Types.ObjectId, warehouseCode: string, reserveIds: Types.ObjectId[]): Promise<number> {
    if (reserveIds.length === 0) return 0;
    await this.assignmentModel.updateMany(
      { warehouse_id: warehouseId, bin_location_id: { $in: reserveIds }, quantity_on_hand: { $gt: 0 }, replenish_notified_at: { $ne: null } },
      { $set: { replenish_notified_at: null } },
    );
    const empty = await this.assignmentModel
      .find({ warehouse_id: warehouseId, bin_location_id: { $in: reserveIds }, quantity_on_hand: { $lte: 0 }, replenish_notified_at: null })
      .select('master_sku seller_sku')
      .lean();
    if (empty.length === 0) return 0;
    const skus = [...new Set(empty.map((r) => r.master_sku ?? r.seller_sku))];
    try {
      for (const role of [UserRole.WAREHOUSE_STAFF, UserRole.ADMIN, UserRole.STORE_OWNER]) {
        await this.notificationsService?.notify({
          recipientRole: role,
          type: NotificationType.RESTOCK_NEEDED,
          severity: 'warning',
          title: `${String(skus.length)} mã hết hàng ở Khu lưu trữ — cần nhập lô mới (kho ${warehouseCode})`,
          message: `${skus.slice(0, 5).join(', ')}${skus.length > 5 ? '…' : ''}. Khu lưu trữ không còn hàng để bổ sung lên kệ — lập phiếu nhập lô mới từ nhà cung cấp.`,
          relatedEntityType: 'warehouse',
          relatedEntityId: warehouseId.toString(),
        });
      }
    } catch (error: unknown) {
      this.logger.warn(`Không gửi được thông báo Khu lưu trữ hết hàng: ${error instanceof Error ? error.message : String(error)}`);
      return 0;
    }
    await this.assignmentModel.updateMany({ _id: { $in: empty.map((r) => r._id) } }, { $set: { replenish_notified_at: new Date() } });
    return empty.length;
  }

  /**
   * 10/12/2026 — CHUYỂN KHU DỰ TRỮ CŨ (có kệ) SANG KHU LƯU TRỮ: mỗi dòng tồn > 0 ở ô khu dự trữ cũ được chuyển hết sang
   * Khu lưu trữ bằng "Chuyển ô" (sổ cái + lô giữ nguyên ngày nhập), rồi tắt khu cũ khi đã trống. `apply=false` chỉ liệt kê.
   */
  async migrateLegacyReserveToStorage(apply: boolean, actorId: string): Promise<{
    warehouses: { warehouseCode: string; rows: { sku: string; binCode: string; quantity: number; moved: boolean; error?: string }[]; zonesDeactivated: string[] }[];
  }> {
    const out: { warehouseCode: string; rows: { sku: string; binCode: string; quantity: number; moved: boolean; error?: string }[]; zonesDeactivated: string[] }[] = [];
    const warehouses = await this.warehouseModel.find({}).select('_id warehouse_code is_active').lean();
    for (const wh of warehouses) {
      const zones = await this.zoneModel.find({ warehouse_id: wh._id, zone_type: 'reserve', is_system: { $ne: true } }).select('_id zone_code is_active').lean();
      if (zones.length === 0) continue;
      const bins = await this.binModel.find({ zone_id: { $in: zones.map((z) => z._id) } }).select('_id bin_code').lean();
      const codes = new Map(bins.map((b) => [b._id.toString(), b.bin_code]));
      const rows = await this.assignmentModel
        .find({ warehouse_id: wh._id, bin_location_id: { $in: bins.map((b) => b._id) }, quantity_on_hand: { $gt: 0 } })
        .lean();
      const report: { sku: string; binCode: string; quantity: number; moved: boolean; error?: string }[] = [];
      const storage = apply && rows.length > 0 ? await this.ensureStorageBin(wh._id) : null;
      for (const r of rows) {
        const line = { sku: r.master_sku ?? r.seller_sku, binCode: codes.get(r.bin_location_id.toString()) ?? '?', quantity: r.quantity_on_hand, moved: false } as {
          sku: string; binCode: string; quantity: number; moved: boolean; error?: string;
        };
        if (storage) {
          try {
            await this.transferStock(wh._id.toString(), r._id.toString(), { to_bin_location_id: storage._id.toString(), quantity: r.quantity_on_hand }, actorId);
            line.moved = true;
          } catch (error: unknown) {
            line.error = error instanceof Error ? error.message : String(error);
          }
        }
        report.push(line);
      }
      const zonesDeactivated: string[] = [];
      if (apply) {
        for (const z of zones) {
          if (z.is_active === false) continue;
          try {
            await this.deactivateZone(z._id.toString());
            zonesDeactivated.push(z.zone_code);
          } catch {
            // khu còn hàng (dòng chuyển lỗi) → giữ nguyên, báo trong report
          }
        }
      }
      out.push({ warehouseCode: wh.warehouse_code, rows: report, zonesDeactivated });
    }
    return { warehouses: out };
  }

  /**
   * 12/12/2026 — CHỈNH Ô LẤY HÀNG ĐANG VƯỢT SỨC CHỨA (dữ liệu nhập thử trước khi có luật ô ≤ 30, dư vào Khu lưu trữ):
   * mỗi ô khu lấy hàng có tổng tồn > sức chứa → phần dư chuyển sang Khu lưu trữ của kho (tối đa 500 / mã, bằng "Chuyển ô",
   * lô giữ ngày nhập), phần còn lại (Khu lưu trữ đã đủ 500, hoặc `writeOffOnly`) ghi giảm tồn với lý do "Đếm lại"
   * (sổ kho loại `adjust`, trừ lô cũ nhất trước), rồi tính lại giữ chỗ của nhóm đơn. `apply=false` chỉ liệt kê.
   * VD ô KB-D1-T02-T01-1 sức chứa 20 đang 5550: chuyển 500 sang Khu lưu trữ, ghi giảm 5030 → ô còn 20.
   */
  async fixOverfilledPickBins(apply: boolean, actorId: string, options: { writeOffOnly?: boolean; note?: string } = {}): Promise<{
    rows: { warehouseCode: string; binCode: string; sku: string; before: number; capacity: number; toStorage: number; writtenOff: number; after: number; error?: string }[];
  }> {
    interface Row { warehouseCode: string; binCode: string; sku: string; before: number; capacity: number; toStorage: number; writtenOff: number; after: number; error?: string }
    const out: Row[] = [];
    const note = options.note ?? 'Chỉnh dữ liệu nhập thử: ô vượt sức chứa, đưa về đúng sức chứa';
    const warehouses = await this.warehouseModel.find({}).select('_id warehouse_code').lean();
    for (const wh of warehouses) {
      const reserve = await this.reserveBinIds(wh._id);
      const bins = await this.binModel
        .find({ warehouse_id: wh._id, is_system: { $ne: true }, capacity: { $gte: 1 } })
        .select('_id bin_code capacity')
        .lean();
      const pickBins = bins.filter((b) => !reserve.has(b._id.toString()));
      if (pickBins.length === 0) continue;
      const totals = await this.assignmentModel.aggregate<{ _id: Types.ObjectId; qty: number }>([
        { $match: { warehouse_id: wh._id, bin_location_id: { $in: pickBins.map((b) => b._id) }, quantity_on_hand: { $gt: 0 } } },
        { $group: { _id: '$bin_location_id', qty: { $sum: '$quantity_on_hand' } } },
      ]);
      const totalByBin = new Map(totals.map((t) => [t._id.toString(), t.qty]));
      const over = pickBins.filter((b) => (totalByBin.get(b._id.toString()) ?? 0) > Number(b.capacity));
      if (over.length === 0) continue;
      const storageRows: { master_sku?: string | null; platform: string; shop_id: string; seller_sku: string; quantity_on_hand: number }[] = await this.assignmentModel
        .find({ warehouse_id: wh._id, bin_location_id: { $in: [...reserve].map((id) => new Types.ObjectId(id)) }, quantity_on_hand: { $gt: 0 } })
        .select('master_sku platform shop_id seller_sku quantity_on_hand')
        .lean();
      const storage = apply && !options.writeOffOnly ? await this.ensureStorageBin(wh._id) : null;
      for (const bin of over) {
        const capacity = Number(bin.capacity);
        let excess = (totalByBin.get(bin._id.toString()) ?? 0) - capacity;
        const rows = await this.assignmentModel
          .find({ warehouse_id: wh._id, bin_location_id: bin._id, quantity_on_hand: { $gt: 0 } })
          .sort({ quantity_on_hand: -1 });
        for (const r of rows) {
          if (excess <= 0) break;
          const take = Math.min(excess, r.quantity_on_hand);
          excess -= take;
          const held = storageRows
            .filter((s) => this.isSameStockSku(s, r.master_sku, r.platform, r.shop_id, r.seller_sku))
            .reduce((sum, s) => sum + s.quantity_on_hand, 0);
          const toStorage = options.writeOffOnly ? 0 : Math.min(take, Math.max(0, RESERVE_MAX_PER_SKU - held));
          const writtenOff = take - toStorage;
          const line: Row = {
            warehouseCode: wh.warehouse_code, binCode: bin.bin_code, sku: r.master_sku ?? r.seller_sku,
            before: r.quantity_on_hand, capacity, toStorage, writtenOff, after: r.quantity_on_hand - take,
          };
          out.push(line);
          if (!apply) continue;
          try {
            if (toStorage > 0 && storage) {
              await this.transferStock(wh._id.toString(), r._id.toString(), { to_bin_location_id: storage._id.toString(), quantity: toStorage }, actorId);
              storageRows.push({ master_sku: r.master_sku, platform: r.platform, shop_id: r.shop_id, seller_sku: r.seller_sku, quantity_on_hand: toStorage });
            }
            if (writtenOff > 0) {
              const updated = await this.runTx(async (session) => {
                const fresh = await this.assignmentModel.findOneAndUpdate(
                  { _id: r._id, quantity_on_hand: { $gte: writtenOff } },
                  { $inc: { quantity_on_hand: -writtenOff } },
                  { returnDocument: 'after', session },
                );
                if (!fresh) throw new Error('Tồn của ô vừa thay đổi — chạy lại script.');
                const before = fresh.quantity_on_hand + writtenOff;
                const lotAllocations = await this.lots.consume(fresh, writtenOff, before, session);
                await this.recordMovement(fresh, 'adjust', -writtenOff, before, actorId, session, {
                  reasonCode: StockAdjustReason.COUNT_CORRECTION, note, lotAllocations,
                });
                return fresh;
              });
              await this.stockReservations()?.rebalanceAfterDecrease(updated.warehouse_id, {
                master: updated.master_sku, platform: updated.platform, shopId: updated.shop_id, sku: updated.seller_sku,
              });
            }
          } catch (error: unknown) {
            line.error = error instanceof Error ? error.message : String(error);
          }
        }
      }
    }
    return { rows: out };
  }

  async notifyReplenishmentNeeded(): Promise<number> {
    const warehouses = await this.warehouseModel.find({ is_active: { $ne: false } }).select('_id warehouse_code').lean();
    let notified = 0;
    for (const wh of warehouses) {
      const all = await this.replenishmentSuggestions(wh._id.toString());
      const reserveIds = [...(await this.reserveBinIds(wh._id))].map((id) => new Types.ObjectId(id));
      // Ô không còn trong danh sách (tồn đã lên trên ngưỡng và kệ đã đủ cho đơn) → xoá dấu đã báo để lần sau báo lại.
      // 09/12/2026 — trước so $gt với min_quantity; ô chỉ thiếu cho đơn (không có ngưỡng) thì luôn bị xoá → báo lại mỗi giờ.
      // 10/12/2026 — dòng Khu lưu trữ có dấu riêng (báo hết hàng bên dưới), không xoá ở đây.
      await this.assignmentModel.updateMany(
        {
          warehouse_id: wh._id,
          replenish_notified_at: { $ne: null },
          _id: { $nin: all.map((x) => new Types.ObjectId(x.assignmentId)) },
          bin_location_id: { $nin: reserveIds },
        },
        { $set: { replenish_notified_at: null } },
      );
      notified += await this.notifyStorageOutOfStock(wh._id, wh.warehouse_code, reserveIds);
      // 10/12/2026 — 2 loại báo: khu dự trữ còn hàng → Warehouse Staff bổ sung; khu dự trữ HẾT mã → cần nhập lô mới
      // (báo Warehouse Staff + Admin + Store Owner). Mỗi ô báo 1 lần tới khi ô ra khỏi danh sách.
      const suggestions = all.filter((s) => s.suggestedQuantity > 0 || s.reserveAvailable === 0);
      if (suggestions.length === 0) continue;
      const fresh = await this.assignmentModel
        .find({ _id: { $in: suggestions.map((s) => new Types.ObjectId(s.assignmentId)) }, replenish_notified_at: null })
        .select('_id')
        .lean();
      const freshIds = new Set(fresh.map((f) => f._id.toString()));
      const toNotify = suggestions.filter((s) => freshIds.has(s.assignmentId));
      if (toNotify.length === 0) continue;
      const refill = toNotify.filter((s) => s.suggestedQuantity > 0);
      const restock = toNotify.filter((s) => s.suggestedQuantity <= 0);
      const line = (s: ReplenishmentSuggestion): string => {
        const why = s.reasons.includes('short_for_orders')
          ? `kệ còn ${String(s.pickOnHand)}, đơn đang giữ ${String(s.reservedForOrders)}`
          : `còn ${String(s.quantityOnHand)}, dưới ${String(s.minQuantity ?? PICK_REFILL_BELOW)}`;
        return `${s.binCode} (${s.masterSku ?? s.sellerSku} ${why}${s.suggestedQuantity > 0 ? `, dự trữ có ${String(s.reserveAvailable)}` : ''})`;
      };
      const more = (n: number): string => (n > 5 ? '…' : '');
      const sent: ReplenishmentSuggestion[] = [];
      try {
        if (refill.length > 0) {
          await this.notificationsService?.notify({
            recipientRole: UserRole.WAREHOUSE_STAFF,
            type: NotificationType.REPLENISHMENT_NEEDED,
            severity: 'warning',
            title: `${String(refill.length)} ô lấy hàng cần bổ sung (kho ${wh.warehouse_code})`,
            message: `${refill.slice(0, 5).map(line).join(', ')}${more(refill.length)}. Vào Cần bổ sung, bấm "Bổ sung" để chuyển hàng từ khu dự trữ lên đầy ô.`,
            relatedEntityType: 'warehouse',
            relatedEntityId: wh._id.toString(),
          });
          sent.push(...refill);
        }
        if (restock.length > 0) {
          const skus = [...new Set(restock.map((s) => s.masterSku ?? s.sellerSku))];
          for (const role of [UserRole.WAREHOUSE_STAFF, UserRole.ADMIN, UserRole.STORE_OWNER]) {
            await this.notificationsService?.notify({
              recipientRole: role,
              type: NotificationType.RESTOCK_NEEDED,
              severity: 'warning',
              title: `${String(skus.length)} mã hết hàng ở khu dự trữ — cần nhập lô mới (kho ${wh.warehouse_code})`,
              message: `${restock.slice(0, 5).map(line).join(', ')}${more(restock.length)}. Khu dự trữ không còn mã này để bổ sung lên kệ — nhập lô mới từ nhà cung cấp.`,
              relatedEntityType: 'warehouse',
              relatedEntityId: wh._id.toString(),
            });
          }
          sent.push(...restock);
        }
      } catch (error: unknown) {
        this.logger.warn(`Không gửi được thông báo cần bổ sung / nhập lô: ${error instanceof Error ? error.message : String(error)}`);
      }
      if (sent.length === 0) continue;
      await this.assignmentModel.updateMany({ _id: { $in: sent.map((s) => new Types.ObjectId(s.assignmentId)) } }, { $set: { replenish_notified_at: new Date() } });
      notified += sent.length;
    }
    return notified;
  }

  /**
   * 09/12/2026 — NHÂN VIÊN BẤM "BỔ SUNG" (xác nhận thông báo cần bổ sung): chuyển trên sổ từ ô dự trữ của đúng mã
   * sang ô lấy hàng tới đầy sức chứa (lô cũ nhất trước), dùng lại luồng Chuyển ô (sổ cái + lô FIFO).
   * VD ô lấy hàng sức chứa 20 còn 3, dự trữ có 85 → chuyển 17, ô lên 20, dự trữ còn 68.
   * Ô chưa dưới ngưỡng / dự trữ hết mã này → 409 WH_NOTHING_TO_REPLENISH.
   */
  async confirmReplenishment(warehouseId: string, assignmentId: string, actorId: string): Promise<ReplenishmentResult> {
    await this.assertWarehouseActive(warehouseId);
    const target = await this.getAssignmentInWarehouse(warehouseId, assignmentId);
    const suggestion = (await this.replenishmentSuggestions(warehouseId)).find((x) => x.assignmentId === target._id.toString());
    if (!suggestion || suggestion.suggestedQuantity <= 0) {
      throw new AppException(
        WAREHOUSE_ERROR_CODES.NOTHING_TO_REPLENISH,
        suggestion
          ? `Khu dự trữ đã hết mã "${suggestion.masterSku ?? suggestion.sellerSku}" — cần nhập thêm từ nhà cung cấp.`
          : 'Ô này chưa xuống dưới ngưỡng bổ sung (hoặc chưa đặt ngưỡng) — không cần bổ sung.',
        HttpStatus.CONFLICT,
        { assignmentId },
      );
    }
    const transfers: ReplenishmentResult['transfers'] = [];
    for (const src of suggestion.sources) {
      if (src.quantity <= 0) continue;
      await this.transferStock(warehouseId, src.assignmentId, { to_bin_location_id: suggestion.binLocationId, quantity: src.quantity, note: 'Bổ sung từ khu dự trữ' }, actorId);
      transfers.push({ fromAssignmentId: src.assignmentId, fromBinCode: src.binCode, quantity: src.quantity });
    }
    const after = await this.assignmentModel.findOne({ _id: target._id });
    return {
      assignmentId: suggestion.assignmentId,
      binCode: suggestion.binCode,
      moved: transfers.reduce((sum, t) => sum + t.quantity, 0),
      quantityOnHand: after?.quantity_on_hand ?? suggestion.quantityOnHand,
      transfers,
    };
  }

  /**
   * 09/12/2026 — BẢNG KHU DỰ TRỮ (giống bảng Vật liệu đóng gói): mỗi mã 1 dòng = ô dự trữ của mã đó,
   * tồn / tối đa RESERVE_MAX_PER_SKU / còn chỗ / trạng thái (hết · sắp hết < 5 · đầy · còn hàng).
   */
  async reserveStock(warehouseId: string): Promise<ReserveStockRow[]> {
    const warehouse = await this.getWarehouse(warehouseId);
    const reserve = await this.reserveBinIds(warehouse._id);
    if (reserve.size === 0) return [];
    const rows = await this.assignmentModel
      .find({ warehouse_id: warehouse._id, bin_location_id: { $in: [...reserve].map((id) => new Types.ObjectId(id)) } })
      .lean();
    const bins = await this.binModel.find({ _id: { $in: rows.map((x) => x.bin_location_id) } }).select('bin_code is_system').lean();
    const codes = new Map(bins.map((b) => [b._id.toString(), b.bin_code]));
    const storageIds = new Set(bins.filter((b) => b.is_system === true).map((b) => b._id.toString()));
    return rows
      .map((x): ReserveStockRow => {
        const qty = x.quantity_on_hand;
        const status: ReserveStockRow['status'] = qty <= 0 ? 'out' : qty < RESERVE_LOW_THRESHOLD ? 'low' : qty >= RESERVE_MAX_PER_SKU ? 'full' : 'ok';
        return {
          assignmentId: x._id.toString(),
          binLocationId: x.bin_location_id.toString(),
          binCode: codes.get(x.bin_location_id.toString()) ?? '?',
          masterSku: x.master_sku ?? null,
          sellerSku: x.seller_sku,
          quantityOnHand: qty,
          maxQuantity: RESERVE_MAX_PER_SKU,
          freeSpace: Math.max(0, RESERVE_MAX_PER_SKU - qty),
          status,
          lowThreshold: RESERVE_LOW_THRESHOLD,
          inStorage: storageIds.has(x.bin_location_id.toString()),
        };
      })
      .sort((a, b) => (a.masterSku ?? a.sellerSku).localeCompare(b.masterSku ?? b.sellerSku));
  }

  /**
   * 06/12/2026 — CHIA LÔ LỚN VÀO NHIỀU Ô (VD nhận 5.000 quần mà mỗi ô chứa 300).
   * Ô hợp lệ: đang hoạt động, KHÔNG chứa hàng của mã khác (1 ô 1 mã), còn chỗ theo sức chứa
   * (gợi ý không xếp vượt). Trong mỗi khu: ô đang chứa đúng mã này → ô trống đúng danh mục →
   * ô trống chưa đặt danh mục; cùng nhóm thì theo lộ trình lấy hàng. Không đủ chỗ → `shortfall` > 0.
   * Chỉ là GỢI Ý: FE điền sẵn các dòng phiếu nhập, nhân viên sửa được.
   * 10/12/2026 — theo luật kho 09/12 (Thuận hỏi: nhập 600 mà khu dự trữ giới hạn 500):
   * (1) KHU LẤY HÀNG trước, phần dư mới sang khu dự trữ (khớp createReceipt / splitOverflowToReserve);
   * (2) khu dự trữ chỉ nhận tới RESERVE_MAX_PER_SKU cho mã (trừ số mã đang có ở khu dự trữ); phần vượt
   *     nằm trong `shortfall` và ghi riêng ở `reserveCapped`. VD ô lấy hàng trống 9, ô dự trữ trống 2.000,
   *     khu dự trữ chưa có mã này, nhập 600 → 9 vào ô lấy hàng, 500 vào ô dự trữ, shortfall 91, reserveCapped 91.
   * (3) mỗi mã chỉ 1 ô dự trữ (Thuận chốt 10/12): chỉ gợi ý ô dự trữ mã đang có, hoặc 1 ô dự trữ trống.
   */
  async suggestPutaway(
    warehouseId: string,
    q: { platform: MarketplacePlatform; shop_id: string; seller_sku: string; quantity: number },
  ): Promise<PutawaySuggestion> {
    const warehouse = await this.assertWarehouseActive(warehouseId);
    const storage = await this.ensureStorageBin(warehouse._id); // 10/12/2026 — gợi ý được phần dư vào Khu lưu trữ
    const master =
      (await resolveMasterSkus(this.mappingModel, q.platform, q.shop_id, [q.seller_sku])).get(q.seller_sku) ?? (await this.masterByExactCode(q.seller_sku));
    const categoryCode =
      master && this.masterSkuModel
        ? ((await this.masterSkuModel.findOne({ master_sku: master }).select('category_code').lean())?.category_code ?? null)
        : null;
    const bins = await this.binModel.find({ warehouse_id: warehouse._id, ...ACTIVE_ONLY }).lean();
    const reserve = await this.reserveBinIds(warehouse._id);
    reserve.add(storage._id.toString());
    const rows =
      bins.length === 0
        ? []
        : await this.assignmentModel
            .find({ warehouse_id: warehouse._id, bin_location_id: { $in: bins.map((b) => b._id) } })
            .select('bin_location_id quantity_on_hand master_sku platform shop_id seller_sku')
            .lean();
    const rowsByBin = new Map<string, typeof rows>();
    for (const r of rows) {
      const key = r.bin_location_id.toString();
      rowsByBin.set(key, [...(rowsByBin.get(key) ?? []), r]);
    }

    const candidates: (PutawayAllocation & { zoneRank: number; rank: number; seq: number })[] = [];
    for (const bin of bins) {
      const inBin = rowsByBin.get(bin._id.toString()) ?? [];
      const same = inBin.find((r) => this.isSameStockSku(r, master, q.platform, q.shop_id, q.seller_sku));
      const holdsOther = inBin.some((r) => r.quantity_on_hand > 0 && !this.isSameStockSku(r, master, q.platform, q.shop_id, q.seller_sku));
      if (holdsOther && bin.is_system !== true) continue; // Khu lưu trữ chứa nhiều mã
      const designated = bin.designated?.category_code ?? null;
      const matchesCategory = categoryCode !== null && designated === categoryCode;
      // Ô trống đã đặt danh mục KHÁC → không gợi ý (giữ quy tắc xếp kệ theo danh mục).
      if (!same && designated && categoryCode && designated !== categoryCode) continue;
      const used = bin.is_system === true ? Math.max(0, same?.quantity_on_hand ?? 0) : inBin.reduce((sum, r) => sum + Math.max(0, r.quantity_on_hand), 0);
      const capacity = typeof bin.capacity === 'number' ? bin.capacity : null;
      const free = capacity === null ? null : Math.max(0, capacity - used);
      if (free === 0) continue;
      candidates.push({
        binLocationId: bin._id.toString(),
        binCode: bin.bin_code,
        zoneId: bin.zone_id.toString(),
        assignmentId: same ? same._id.toString() : null,
        currentQuantity: used,
        capacity,
        freeCapacity: free,
        quantity: 0,
        matchesCategory,
        inReserve: reserve.has(bin._id.toString()),
        zoneRank: reserve.has(bin._id.toString()) ? 1 : 0,
        rank: same && same.quantity_on_hand > 0 ? 0 : same ? 1 : matchesCategory ? 2 : 3,
        seq: bin.pick_sequence ?? Number.MAX_SAFE_INTEGER,
      });
    }
    candidates.sort((a, b) => a.zoneRank - b.zoneRank || a.rank - b.rank || a.seq - b.seq || a.binCode.localeCompare(b.binCode));
    // 10/12/2026 — mỗi mã chỉ 1 ô dự trữ: mã đã có hàng ở ô dự trữ nào thì chỉ gợi ý ô đó (đầy thì không gợi ý ô dự trữ khác);
    // chưa có thì chỉ gợi ý 1 ô dự trữ trống đầu tiên.
    const heldReserveBin = rows.find(
      (r) => reserve.has(r.bin_location_id.toString()) && r.quantity_on_hand > 0 && this.isSameStockSku(r, master, q.platform, q.shop_id, q.seller_sku),
    )?.bin_location_id.toString();
    const reserveChoice = heldReserveBin ?? storage._id.toString(); // 10/12/2026 — chưa có thì vào Khu lưu trữ
    const usable = candidates.filter((c) => !c.inReserve || c.binLocationId === reserveChoice);

    // Mã này đang có bao nhiêu ở khu dự trữ → khu dự trữ còn nhận thêm tối đa RESERVE_MAX_PER_SKU − số đó.
    const reserveHeld = rows
      .filter((r) => reserve.has(r.bin_location_id.toString()) && this.isSameStockSku(r, master, q.platform, q.shop_id, q.seller_sku))
      .reduce((sum, r) => sum + Math.max(0, r.quantity_on_hand), 0);
    let reserveRoom = Math.max(0, RESERVE_MAX_PER_SKU - reserveHeld);
    let reserveCapped = 0;

    let remaining = q.quantity;
    const allocations: PutawayAllocation[] = [];
    for (const c of usable) {
      if (remaining <= 0) break;
      const fits = c.freeCapacity === null ? remaining : Math.min(remaining, c.freeCapacity);
      const take = c.inReserve ? Math.min(fits, reserveRoom) : fits;
      if (c.inReserve) {
        // Phần ô dự trữ còn chứa được nhưng bị giới hạn 500/mã chặn lại.
        reserveCapped = Math.max(reserveCapped, fits - take);
        reserveRoom -= take;
      }
      if (take <= 0) continue;
      remaining -= take;
      allocations.push({
        binLocationId: c.binLocationId,
        binCode: c.binCode,
        zoneId: c.zoneId,
        assignmentId: c.assignmentId,
        currentQuantity: c.currentQuantity,
        capacity: c.capacity,
        freeCapacity: c.freeCapacity,
        quantity: take,
        matchesCategory: c.matchesCategory,
        inReserve: c.inReserve,
      });
    }
    return {
      masterSku: master ?? null,
      categoryCode,
      quantity: q.quantity,
      allocated: q.quantity - remaining,
      shortfall: remaining,
      reserveLimit: RESERVE_MAX_PER_SKU,
      reserveHeld,
      reserveCapped: Math.min(reserveCapped, remaining),
      allocations,
    };
  }

  // ===================================================================
  // K3 (27/09/2026) — SỔ CÁI, KIỂM KÊ, CHUYỂN Ô, BỎ GÁN
  // Mọi thay đổi quantity_on_hand đi kèm 1 dòng inventory_movements trong
  // CÙNG transaction. Không còn đường nào đổi tồn kho mà không để lại dấu vết.
  // ===================================================================

  private async runTx<T>(work: (session: ClientSession) => Promise<T>): Promise<T> {
    const session = await this.connection.startSession();
    try {
      let result: T | undefined;
      await session.withTransaction(async () => {
        result = await work(session);
      });
      return result as T;
    } finally {
      await session.endSession();
    }
  }

  private async recordMovement(
    a: SkuBinAssignmentDocument,
    type: MovementType,
    delta: number,
    quantityBefore: number,
    actorId: string,
    session: ClientSession,
    extra: { reasonCode?: string | null; note?: string | null; refType?: string | null; refId?: string | null; lotAllocations?: LotAllocation[]; clientEventId?: string | null } = {},
  ): Promise<void> {
    await this.movementModel.create([{
      warehouse_id: a.warehouse_id,
      assignment_id: a._id,
      bin_location_id: a.bin_location_id,
      platform: a.platform,
      shop_id: a.shop_id,
      seller_sku: a.seller_sku,
      master_sku: a.master_sku ?? null, // K4b
      type,
      delta,
      quantity_before: quantityBefore,
      quantity_after: quantityBefore + delta,
      reason_code: extra.reasonCode ?? null,
      note: extra.note ?? null,
      ref_type: extra.refType ?? null,
      ref_id: extra.refId ?? null,
      lot_allocations: extra.lotAllocations ?? [],
      client_event_id: extra.clientEventId ?? null, // 08/11/2026
      actor_id: actorId,
      created_at: new Date(),
    }], { session });
  }

  /**
   * 08/11/2026 — chống ghi trùng cho nhập thêm / kiểm kê / chuyển ô (app mobile gửi lại
   * thao tác trong hàng đợi ngoại tuyến). Đã có dòng sổ cái mang mã này → trả dòng đó để
   * dựng lại kết quả cũ. Cùng mã nhưng khác loại thao tác / khác dòng tồn → 409.
   */
  private async findReplayedMovement(
    clientEventId: string | undefined,
    type: MovementType,
    assignmentId: string,
  ): Promise<InventoryMovementDocument | null> {
    if (!clientEventId) return null;
    const existing = await this.movementModel.findOne({ client_event_id: clientEventId });
    if (!existing) return null;
    if (existing.type !== type || existing.assignment_id.toString() !== assignmentId) {
      throw new AppException(
        WAREHOUSE_ERROR_CODES.CLIENT_EVENT_REUSED,
        `Mã thao tác "${clientEventId}" đã dùng cho một thao tác kho khác.`,
        HttpStatus.CONFLICT,
        { clientEventId, existingType: existing.type },
      );
    }
    return existing;
  }

  /** Lỗi trùng khoá do 2 lần gửi cùng mã chạy song song → dòng sổ cái của lần đã ghi; khác thì null. */
  private async replayAfterDuplicate(
    error: unknown,
    clientEventId: string | undefined,
    type: MovementType,
    assignmentId: string,
  ): Promise<InventoryMovementDocument | null> {
    if (!clientEventId || !this.isDuplicateKeyError(error)) return null;
    return this.findReplayedMovement(clientEventId, type, assignmentId);
  }

  private async replayAssignment(movement: InventoryMovementDocument): Promise<SkuBinAssignmentDocument> {
    const doc = await this.assignmentModel.findOne({ _id: movement.assignment_id });
    if (!doc) {
      throw new AppException(WAREHOUSE_ERROR_CODES.ASSIGNMENT_NOT_FOUND, 'Dòng tồn của thao tác này không còn.', HttpStatus.NOT_FOUND, { assignmentId: movement.assignment_id.toString() });
    }
    return doc;
  }

  private async replayTransfer(out: InventoryMovementDocument): Promise<{ from: SkuBinAssignmentDocument; to: SkuBinAssignmentDocument }> {
    const inMovement = await this.movementModel.findOne({ ref_type: 'transfer', ref_id: out.ref_id, type: 'transfer_in' });
    if (!inMovement) {
      throw new AppException(WAREHOUSE_ERROR_CODES.ASSIGNMENT_NOT_FOUND, 'Không tìm thấy dòng nhận của lần chuyển ô này.', HttpStatus.NOT_FOUND, { transferId: out.ref_id });
    }
    return { from: await this.replayAssignment(out), to: await this.replayAssignment(inMovement) };
  }

  private async getAssignmentInWarehouse(warehouseId: string, assignmentId: string): Promise<SkuBinAssignmentDocument> {
    if (!Types.ObjectId.isValid(assignmentId)) {
      throw new AppException(WAREHOUSE_ERROR_CODES.ASSIGNMENT_NOT_FOUND, 'Mã không hợp lệ.', HttpStatus.BAD_REQUEST, { assignmentId });
    }
    const a = await this.assignmentModel.findOne({ _id: assignmentId, warehouse_id: new Types.ObjectId(warehouseId) });
    if (!a) {
      throw new AppException(WAREHOUSE_ERROR_CODES.ASSIGNMENT_NOT_FOUND, 'Không tìm thấy SKU trên ô này trong kho.', HttpStatus.NOT_FOUND, { assignmentId, warehouseId });
    }
    return a;
  }

  /** Chuyển hàng sang ô khác cùng kho: trừ nguồn + cộng đích + 2 dòng sổ cái, 1 transaction. */
  async transferStock(
    warehouseId: string,
    assignmentId: string,
    dto: TransferStockDto,
    actorId: string,
  ): Promise<{ from: SkuBinAssignmentDocument; to: SkuBinAssignmentDocument }> {
    await this.assertWarehouseActive(warehouseId);
    // 08/11/2026 — gửi lại cùng mã: trả 2 dòng tồn của lần chuyển đã ghi, không chuyển lần 2.
    const replay = await this.findReplayedMovement(dto.client_event_id, 'transfer_out', assignmentId);
    if (replay) return this.replayTransfer(replay);
    const source = await this.getAssignmentInWarehouse(warehouseId, assignmentId);
    const dest = await this.assertBinExists(dto.to_bin_location_id);
    if (dest.warehouse_id.toString() !== warehouseId) {
      throw new AppException(WAREHOUSE_ERROR_CODES.BIN_NOT_IN_WAREHOUSE, `Ô "${dest.bin_code}" không thuộc kho này.`, HttpStatus.BAD_REQUEST, { binId: dto.to_bin_location_id });
    }
    if (dest._id.equals(source.bin_location_id)) {
      throw new AppException(WAREHOUSE_ERROR_CODES.SAME_BIN, 'Ô đích trùng ô đang chứa hàng.', HttpStatus.BAD_REQUEST);
    }
    if (dest.is_active === false) {
      throw new AppException(WAREHOUSE_ERROR_CODES.BIN_INACTIVE, `Ô "${dest.bin_code}" đã bị vô hiệu hóa.`, HttpStatus.CONFLICT, { binId: dto.to_bin_location_id });
    }
    // 10/12/2026 — mỗi mã chỉ 1 ô dự trữ; chuyển HẾT từ ô dự trữ cũ sang ô dự trữ mới thì được.
    await this.assertOneReserveBinPerSku(source.warehouse_id, dest._id, source, dto.quantity >= source.quantity_on_hand ? source._id : undefined);
    // AOFP-368 — ô đích phải trống hoặc đang chứa đúng mã này; giày/dép/túi không vượt sức chứa.
    await this.assertBinHoldsOnlySku(dest, source.master_sku, source.platform, source.shop_id, source.seller_sku);
    await this.assertBinCapacity(dest, dto.quantity, dto.force === true, [source.master_sku], { sku: source, excludeAssignmentId: source._id });
    const transferId = new Types.ObjectId().toString();
    try {
      return await this.runTx(async (session) => {
        const from = await this.assignmentModel.findOneAndUpdate(
          { _id: source._id, quantity_on_hand: { $gte: dto.quantity } },
          { $inc: { quantity_on_hand: -dto.quantity } },
          { returnDocument: 'after', session },
        );
        if (!from) {
          throw new AppException(
            WAREHOUSE_ERROR_CODES.INSUFFICIENT_STOCK,
            `Ô nguồn chỉ còn ${String(source.quantity_on_hand)} — không chuyển được ${String(dto.quantity)}.`,
            HttpStatus.CONFLICT,
            { available: source.quantity_on_hand, requested: dto.quantity },
          );
        }
        // 🔄 K4b — dòng tồn đã gộp theo SKU nội bộ thì ô đích cũng gộp theo SKU nội bộ.
        const to = await this.assignmentModel.findOneAndUpdate(
          source.master_sku
            ? { warehouse_id: source.warehouse_id, master_sku: source.master_sku, bin_location_id: dest._id }
            : { warehouse_id: source.warehouse_id, platform: source.platform, shop_id: source.shop_id, seller_sku: source.seller_sku, bin_location_id: dest._id, master_sku: null },
          {
            $inc: { quantity_on_hand: dto.quantity },
            ...(source.master_sku ? { $setOnInsert: { platform: source.platform, shop_id: source.shop_id, seller_sku: source.seller_sku } } : {}),
          },
          { upsert: true, returnDocument: 'after', session },
        );
        // 15/10/2026 — chuyển theo FIFO, lô sang ô đích GIỮ nguyên ngày nhập + mã lô.
        const moved = await this.lots.consume(from, dto.quantity, from.quantity_on_hand + dto.quantity, session);
        const deposited = await this.lots.deposit(to, moved, to.quantity_on_hand - dto.quantity, session);
        const extra = { refType: 'transfer', refId: transferId, note: dto.note ?? null };
        await this.recordMovement(from, 'transfer_out', -dto.quantity, from.quantity_on_hand + dto.quantity, actorId, session, { ...extra, lotAllocations: moved, clientEventId: dto.client_event_id ?? null });
        await this.recordMovement(to, 'transfer_in', dto.quantity, to.quantity_on_hand - dto.quantity, actorId, session, { ...extra, lotAllocations: deposited });
        return { from, to };
      });
    } catch (error: unknown) {
      const raced = await this.replayAfterDuplicate(error, dto.client_event_id, 'transfer_out', assignmentId);
      if (raced) return this.replayTransfer(raced);
      throw error;
    }
  }

  /** Bỏ gán SKU khỏi ô — chỉ khi ô hết hàng của SKU đó. Sổ cái cũ vẫn giữ nguyên. */
  async unassign(warehouseId: string, assignmentId: string): Promise<void> {
    const a = await this.getAssignmentInWarehouse(warehouseId, assignmentId);
    if (a.quantity_on_hand > 0) {
      throw new AppException(
        WAREHOUSE_ERROR_CODES.ASSIGNMENT_HAS_STOCK,
        `SKU "${a.seller_sku}" còn ${String(a.quantity_on_hand)} trên ô này — chuyển/điều chỉnh về 0 trước khi bỏ gán.`,
        HttpStatus.CONFLICT,
        { assignmentId, quantityOnHand: a.quantity_on_hand },
      );
    }
    await this.assignmentModel.deleteOne({ _id: a._id, quantity_on_hand: 0 });
  }

  /**
   * 10/10/2026 — SỬA GÁN NHẦM: dời 1 dòng "SKU trên ô" sang ô đúng (cùng kho).
   *  - Ô nguồn hết hàng: chỉ đổi ô (không có hàng nên không ghi sổ cái). Nếu ô
   *    đích đã có sẵn dòng của đúng SKU đó → bỏ dòng nguồn, giữ dòng đích.
   *  - Ô nguồn còn hàng: chuyển TOÀN BỘ số đang có qua transferStock (2 dòng sổ
   *    cái, kiểm tra sức chứa) rồi bỏ dòng nguồn đã về 0.
   * Trả về dòng ở ô đích.
   */
  async moveAssignment(
    warehouseId: string,
    assignmentId: string,
    dto: MoveAssignmentDto,
    actorId: string,
  ): Promise<SkuBinAssignmentDocument> {
    await this.assertWarehouseActive(warehouseId);
    const source = await this.getAssignmentInWarehouse(warehouseId, assignmentId);

    if (source.quantity_on_hand > 0) {
      const { to } = await this.transferStock(
        warehouseId,
        assignmentId,
        {
          to_bin_location_id: dto.to_bin_location_id,
          quantity: source.quantity_on_hand,
          force: dto.force,
          note: dto.note ?? 'Sửa gán nhầm ô',
        },
        actorId,
      );
      // Có người lấy hàng xen giữa thì quantity_on_hand > 0 → giữ dòng, không xoá.
      await this.assignmentModel.deleteOne({ _id: source._id, quantity_on_hand: 0 });
      return to;
    }

    const dest = await this.assertBinExists(dto.to_bin_location_id);
    if (dest.warehouse_id.toString() !== warehouseId) {
      throw new AppException(WAREHOUSE_ERROR_CODES.BIN_NOT_IN_WAREHOUSE, `Ô "${dest.bin_code}" không thuộc kho này.`, HttpStatus.BAD_REQUEST, { binId: dto.to_bin_location_id });
    }
    if (dest._id.equals(source.bin_location_id)) {
      throw new AppException(WAREHOUSE_ERROR_CODES.SAME_BIN, 'Ô đích trùng ô đang gán.', HttpStatus.BAD_REQUEST);
    }
    if (dest.is_active === false) {
      throw new AppException(WAREHOUSE_ERROR_CODES.BIN_INACTIVE, `Ô "${dest.bin_code}" đã bị vô hiệu hóa.`, HttpStatus.CONFLICT, { binId: dto.to_bin_location_id });
    }
    // 10/12/2026 — mỗi mã chỉ 1 ô dự trữ (dòng tồn đang dời đi không tính).
    await this.assertOneReserveBinPerSku(source.warehouse_id, dest._id, source, source._id);
    // AOFP-368 — dời dòng (đã hết hàng) sang ô đang chứa mã khác cũng bị chặn.
    await this.assertBinHoldsOnlySku(dest, source.master_sku, source.platform, source.shop_id, source.seller_sku);
    // Cùng khoá định danh với transferStock (master_sku nếu đã nối, ngược lại SKU sàn).
    const destFilter = source.master_sku
      ? { warehouse_id: source.warehouse_id, master_sku: source.master_sku, bin_location_id: dest._id }
      : { warehouse_id: source.warehouse_id, platform: source.platform, shop_id: source.shop_id, seller_sku: source.seller_sku, bin_location_id: dest._id, master_sku: null };
    const existingAtDest = await this.assignmentModel.findOne(destFilter);
    if (existingAtDest) {
      await this.assignmentModel.deleteOne({ _id: source._id, quantity_on_hand: 0 });
      return existingAtDest;
    }
    try {
      const moved = await this.assignmentModel.findOneAndUpdate(
        { _id: source._id, quantity_on_hand: 0 },
        { $set: { bin_location_id: dest._id } },
        { returnDocument: 'after' },
      );
      if (!moved) {
        throw new AppException(WAREHOUSE_ERROR_CODES.STOCK_CHANGED, 'Ô vừa được nhập hàng trong lúc sửa — tải lại rồi thử lại.', HttpStatus.CONFLICT, { assignmentId });
      }
      await this.lots.moveBin(moved._id, dest._id); // lô (đã về 0) đi theo dòng tồn
      return moved;
    } catch (error: unknown) {
      if (this.isDuplicateKeyError(error)) {
        // Vừa có người gán cùng SKU vào ô đích — giữ dòng đích, bỏ dòng nguồn.
        await this.assignmentModel.deleteOne({ _id: source._id, quantity_on_hand: 0 });
        const winner = await this.assignmentModel.findOne(destFilter);
        if (winner) return winner;
      }
      throw error;
    }
  }

  async listMovements(warehouseId: string, assignmentId: string, limit = 100): Promise<InventoryMovementDocument[]> {
    const a = await this.getAssignmentInWarehouse(warehouseId, assignmentId);
    return this.movementModel.find({ assignment_id: a._id }).sort({ created_at: -1 }).limit(Math.min(500, Math.max(1, limit)));
  }

  /**
   * G3 (dùng chung) — nhập lại hàng trả/hoàn đạt kiểm tra vào 1 ô, có sổ cái.
   * Chạy trong session của bên gọi để cùng transaction với phiếu trả hàng.
   */
  /**
   * 22/10/2026 — kho vừa có thêm hàng: xếp 1 lượt tính lại giữ chỗ cho các nhóm đang
   * thiếu hàng (chạy nền, không chặn request; lỗi chỉ log).
   */
  notifyStockIn(trigger: string): void {
    try {
      this.orderGroupsService.scheduleShortageRecheck(trigger);
    } catch (error) {
      this.logger.warn(`Không xếp được lượt tính lại thiếu hàng (${trigger}).`, error);
    }
  }

  async restockReturnedItem(
    params: { warehouseId: string; binLocationId: string; platform: MarketplacePlatform; shopId: string; sellerSku: string; quantity: number; returnRequestId: string; actorId: string; confirmOtherBin?: boolean; pickedLots?: PickedLots /* lô và giá lúc xuất; thiếu → lấy giá lô mới nhất cùng mã */ },
    session: ClientSession,
  ): Promise<void> {
    const bin = await this.assertBinExists(params.binLocationId);
    if (bin.warehouse_id.toString() !== params.warehouseId) {
      throw new AppException(WAREHOUSE_ERROR_CODES.BIN_NOT_IN_WAREHOUSE, `Ô "${bin.bin_code}" không thuộc kho này.`, HttpStatus.BAD_REQUEST, { binId: params.binLocationId });
    }
    if (bin.is_active === false) {
      throw new AppException(WAREHOUSE_ERROR_CODES.BIN_INACTIVE, `Ô "${bin.bin_code}" đã bị vô hiệu hóa.`, HttpStatus.CONFLICT, { binId: params.binLocationId });
    }
    // 🔄 K4b — SKU đã nối thì hàng hoàn nhập lại vào tồn chung của SKU nội bộ.
    const master = (await resolveMasterSkus(this.mappingModel, params.platform, params.shopId, [params.sellerSku])).get(params.sellerSku)
      ?? (await this.masterByExactCode(params.sellerSku));
    // 22/10/2026 — ô này chưa có mã đó mà mã đang nằm ở ô khác → bắt xác nhận trước khi tạo dòng mới.
    const inThisBin = await this.assignmentModel
      .exists({ warehouse_id: bin.warehouse_id, bin_location_id: bin._id, ...stockUpsertFilterFor(master, params.platform, params.shopId, params.sellerSku) })
      .session(session);
    if (!inThisBin) {
      await this.assertNotInOtherBin(bin.warehouse_id, bin._id, master, params.platform, params.shopId, params.sellerSku, params.confirmOtherBin === true, session);
    }
    // AOFP-368 — hàng hoàn cũng theo luật 1 ô 1 mã; sức chứa: chỉ chặn hàng cứng (giày/dép/túi),
    // hàng mềm giữ như trước (không chặn — đường hoàn hàng không có force).
    await this.assertBinHoldsOnlySku(bin, master, params.platform, params.shopId, params.sellerSku, session);
    // 20/12/2026 — ô lấy hàng đầy thì chỉ nhập vừa sức chứa, phần dư vào Khu lưu trữ (kể cả giày, dép, túi).
    // VD ô sức chứa 20 đang có 20, hoàn 1 → cả 1 cái vào Khu lưu trữ; ô đang có 18, hoàn 5 → 2 vào ô, 3 vào Khu lưu trữ.
    // Ô không có sức chứa, ô khu dự trữ / Khu lưu trữ → nhập nguyên như trước.
    let inBin = params.quantity;
    if (bin.is_system !== true && typeof bin.capacity === 'number' && !(await this.isReserveBin(bin))) {
      const current = await this.countStockUnits({ bin_location_id: bin._id });
      inBin = Math.min(params.quantity, Math.max(0, bin.capacity - current));
    }
    if (inBin > 0) {
      await this.assertBinCapacity(bin, inBin, true, [master], { noLimit: true }); // hàng hoàn đã có thật — phải cất được
      await this.restockReturnedInto(bin, master, params, inBin, session);
    }
    const overflow = params.quantity - inBin;
    if (overflow > 0) {
      const storage = await this.ensureStorageBin(bin.warehouse_id);
      await this.restockReturnedInto(storage, master, params, overflow, session);
    }
  }

  /** Cộng `quantity` hàng hoàn vào 1 ô: dòng tồn + lô mới + sổ kho. */
  private async restockReturnedInto(
    bin: { _id: Types.ObjectId; warehouse_id: Types.ObjectId },
    master: string | undefined,
    params: { platform: MarketplacePlatform; shopId: string; sellerSku: string; returnRequestId: string; actorId: string; pickedLots?: PickedLots },
    quantity: number,
    session: ClientSession,
  ): Promise<void> {
    // 🔄 07/10/2026 — upsert phải dùng bộ lọc KHỚP CHÍNH XÁC (stockUpsertFilterFor).
    // Dùng stockFilterFor (có $or + regex) thì khi ô chưa có dòng tồn, dòng mới tạo ra
    // thiếu master_sku (SKU đã nối) hoặc thiếu seller_sku (SKU chưa nối).
    const doc = await this.assignmentModel.findOneAndUpdate(
      { warehouse_id: bin.warehouse_id, bin_location_id: bin._id, ...stockUpsertFilterFor(master, params.platform, params.shopId, params.sellerSku) },
      {
        $inc: { quantity_on_hand: quantity },
        ...(master ? { $setOnInsert: { platform: params.platform, shop_id: params.shopId, seller_sku: params.sellerSku } } : {}),
      },
      { upsert: true, returnDocument: 'after', session },
    );
    // 15/10/2026 — hàng hoàn vào lô mới, ngày nhập = hôm nay (đứng cuối hàng đợi FIFO).
    const lotAllocations = await this.lots.add(
      doc,
      { quantity, receivedAt: new Date(), source: 'return', cost: params.pickedLots?.cost, originLots: params.pickedLots?.lots, lotCode: generateLotCode('HOAN'), note: `Phiếu trả ${params.returnRequestId}` },
      doc.quantity_on_hand - quantity,
      session,
    );
    await this.recordMovement(doc, 'return_restock', quantity, doc.quantity_on_hand - quantity, params.actorId, session, {
      refType: 'return_request', refId: params.returnRequestId, lotAllocations,
    });
  }

  // Chức năng: Danh sách lấy hàng gộp nhiều nhóm (cùng người nhận) thành 1 lượt đi kệ, mỗi dòng vẫn gắn đúng 1 nhóm.
  /**
   * Picking List GỘP nhiều Order Group (có thể
   * khác sàn, cùng người nhận) thành 1 lượt đi kệ.
   * Dựng trên getEnrichedPickingList() 1 nhóm để dùng chung logic SKU nội bộ
   * (K4b), ô chính/ô khác (K3) và lộ trình pick_sequence (K2). Mỗi dòng vẫn
   * gắn ĐÚNG 1 `order_group_id` — quét hàng vẫn theo từng nhóm, không cộng
   * dồn trùng SKU giữa 2 nhóm.
   */
  async getEnrichedPickingListForGroups(
    warehouseId: string,
    groupIds: string[],
  ): Promise<PickingListItem[]> {
    const lines: PickingListItem[] = [];
    for (const groupId of groupIds) {
      const items = await this.getEnrichedPickingList(warehouseId, groupId);
      lines.push(...items.map((item) => ({ ...item, order_group_id: groupId })));
    }
    lines.sort((a, b) => {
      if (a.pick_sequence !== null && b.pick_sequence !== null) return a.pick_sequence - b.pick_sequence;
      if (a.pick_sequence !== null) return -1;
      if (b.pick_sequence !== null) return 1;
      if (a.zone_code !== b.zone_code) return a.zone_code.localeCompare(b.zone_code);
      return a.bin_code.localeCompare(b.bin_code);
    });
    return lines;
  }

  // ===================================================================
  // 15/10/2026 — PHIẾU NHẬP THEO LÔ + XEM TỒN THEO LÔ (FIFO theo ngày nhập)
  // ===================================================================

  /**
   * Ngày nhập kho: bỏ trống = bây giờ; ở tương lai (quá 5 phút) → 400.
   * 07/12/2026 (10.3) — cũ hơn 30 ngày (trước 00:00 giờ VN của hôm nay − 30 ngày): chỉ Admin được, kèm lý do.
   * VD hôm nay 07/12: sớm nhất 07/11 00:00. Nhân viên chọn 01/01/1990 → 400 WH_RECEIPT_DATE_TOO_OLD;
   * Admin chọn 01/01/2026 + "Nhập tồn đầu kỳ" → lưu, lý do ghi vào phiếu (`backdate_reason`).
   */
  private parseReceivedAt(raw?: string, backdate: { isAdmin?: boolean; reason?: string | null } = {}): { at: Date; backdateReason: string | null } {
    if (!raw) return { at: new Date(), backdateReason: null };
    const at = new Date(raw);
    if (Number.isNaN(at.getTime())) {
      throw new AppException(WAREHOUSE_ERROR_CODES.RECEIPT_DATE_IN_FUTURE, 'Ngày nhập không hợp lệ.', HttpStatus.BAD_REQUEST, { receivedAt: raw });
    }
    if (at.getTime() > Date.now() + RECEIVED_AT_FUTURE_TOLERANCE_MS) {
      throw new AppException(
        WAREHOUSE_ERROR_CODES.RECEIPT_DATE_IN_FUTURE,
        'Ngày nhập kho không được ở tương lai.',
        HttpStatus.BAD_REQUEST,
        { receivedAt: raw },
      );
    }
    const earliest = earliestReceivedAt(new Date());
    if (at.getTime() >= earliest.getTime()) return { at, backdateReason: null };
    const earliestLabel = formatVnDate(earliest);
    if (backdate.isAdmin !== true) {
      throw new AppException(
        WAREHOUSE_ERROR_CODES.RECEIPT_DATE_TOO_OLD,
        `Ngày nhập không được cũ hơn ${String(RECEIVED_AT_MAX_AGE_DAYS)} ngày (sớm nhất ${earliestLabel}).`,
        HttpStatus.BAD_REQUEST,
        { receivedAt: raw, earliest: earliest.toISOString() },
      );
    }
    const reason = trimOrNull(backdate.reason);
    if (!reason) {
      throw new AppException(
        WAREHOUSE_ERROR_CODES.BACKDATE_REASON_REQUIRED,
        `Ngày nhập cũ hơn ${String(RECEIVED_AT_MAX_AGE_DAYS)} ngày (sớm nhất ${earliestLabel}) — chọn lý do (backdate_reason_code).`,
        HttpStatus.BAD_REQUEST,
        { receivedAt: raw, earliest: earliest.toISOString() },
      );
    }
    return { at, backdateReason: reason };
  }

  /** Tạo lô cho phần vừa cộng vào dòng tồn + ghi sổ cái `receive`. `doc` là bản SAU khi cộng. */
  private async receiveIntoLot(
    doc: SkuBinAssignmentDocument,
    quantity: number,
    lot: { receivedAt: Date; lotCode: string; receiptId: Types.ObjectId; clientEventId?: string; unitCostVnd?: number; previousUnitCostVnd?: number | null },
    actorId: string,
    session: ClientSession,
  ): Promise<StockReceiptLine> {
    const lotAllocations = await this.lots.add(
      doc,
      { quantity, receivedAt: lot.receivedAt, source: 'receipt', lotCode: lot.lotCode, receiptId: lot.receiptId, cost: enteredCost(lot.unitCostVnd) },
      doc.quantity_on_hand - quantity,
      session,
    );
    await this.recordMovement(doc, 'receive', quantity, doc.quantity_on_hand - quantity, actorId, session, {
      refType: 'stock_receipt',
      refId: lot.receiptId.toString(),
      lotAllocations,
      clientEventId: lot.clientEventId ?? null, // 08/11/2026 — chỉ restock 1 dòng gửi mã
    });
    return {
      assignment_id: doc._id,
      bin_location_id: doc.bin_location_id,
      lot_id: lotAllocations[0]?.lot_id ?? new Types.ObjectId(),
      platform: doc.platform,
      shop_id: doc.shop_id,
      seller_sku: doc.seller_sku,
      master_sku: doc.master_sku ?? null,
      quantity,
      unit_cost_vnd: lot.unitCostVnd ?? null,
      previous_unit_cost_vnd: lot.previousUnitCostVnd ?? null,
    };
  }

  /**
   * So giá vừa gõ với lần nhập trước. Trả các mã có giá đổi (theo `lotSkuKey`).
   * Chưa xác nhận thì ném 409 kèm mọi mã đổi giá trong một lần. Giá cũ chỉ gửi cho người được xem
   * tiền; người khác chỉ nhận mã và vị trí dòng, câu báo cũng không nói tăng hay giảm.
   */
  private async changedCosts(typed: readonly TypedCost[], opts: { confirmed?: boolean; showCost?: boolean }): Promise<Map<string, CostChange>> {
    if (typed.length === 0) return new Map();
    const skus = typed.map((t) => t.sku);
    const cancelled = this.receiptModel
      ? await this.receiptModel
          .find({
            status: 'cancelled',
            $or: [
              { 'lines.master_sku': { $in: skus.flatMap((s) => s.master_sku ?? []) } },
              { 'lines.seller_sku': { $in: skus.map((s) => s.seller_sku) } },
            ],
          })
          .distinct('_id')
      : [];
    const last = await this.lots.lastEnteredCosts(skus, cancelled);
    const changed = typed.flatMap((t) => {
      const previous = last.get(lotSkuKey(t.sku));
      return previous === undefined || previous === t.unitCostVnd ? [] : [{ ...t, previous }];
    });
    if (changed.length > 0 && opts.confirmed !== true) {
      throw new AppException(
        WAREHOUSE_ERROR_CODES.UNIT_COST_CHANGED,
        `Giá khác lần nhập trước: ${changed.map((c) => c.sku.master_sku ?? c.sku.seller_sku).join(', ')}. Kiểm lại với phiếu nhà cung cấp.`,
        HttpStatus.CONFLICT,
        {
          changes: changed.map((c) => ({
            sku: c.sku.master_sku ?? c.sku.seller_sku,
            lineIndexes: c.lineIndexes,
            ...(opts.showCost === true ? { previousUnitCostVnd: c.previous, unitCostVnd: c.unitCostVnd } : {}),
          })),
        },
      );
    }
    return new Map(changed.map((c) => [lotSkuKey(c.sku), { sku: c.sku.master_sku ?? c.sku.seller_sku, previousVnd: c.previous, unitCostVnd: c.unitCostVnd }]));
  }

  /** Báo giá nhập đổi sau khi đã lưu. Nội dung có giá nên chỉ gửi vai trò được xem tiền. */
  private async notifyCostChanged(where: string, changes: ReadonlyMap<string, CostChange>, entity: { type: string; id: string }): Promise<void> {
    if (changes.size === 0) return;
    for (const recipientRole of MONEY_ROLES) {
      await this.safeNotify({
        recipientRole,
        type: NotificationType.UNIT_COST_CHANGED,
        severity: 'warning',
        ...costChangeNotice(where, [...changes.values()]),
        relatedEntityType: entity.type,
        relatedEntityId: entity.id,
      });
    }
  }

  private async saveReceipt(
    r: {
      _id: Types.ObjectId;
      receiptCode: string;
      warehouseId: Types.ObjectId;
      lotCode: string;
      receivedAt: Date;
      supplier: string | null;
      note: string | null;
      lines: StockReceiptLine[];
      actorId: string;
      documentPhotoUrls?: string[];
      ocr?: ResolvedOcrChecks;
      photoSuspect?: boolean;
      clientEventId?: string | null;
      noPhotoReason?: string | null;
      backdateReason?: string | null; // 07/12/2026 (10.3)
      aiUnverified?: boolean; // 07/12/2026 (10.4)
      documentNoMismatchReason?: string | null; // 07/12/2026 (10.4 a)
      document?: ResolvedSupplierDocument; // 06/12/2026 — số phiếu NCC
      overCapacityBins?: string[]; // 06/12/2026
      aiMisread?: boolean; // 11/12/2026
      aiMisreadNote?: string | null;
      rejectedLotReceiptCode?: string | null;
      rejection?: { reason: string; lines: RejectedReceiptLine[] }; // 11/12/2026 — "Từ chối nhận"
    },
    session: ClientSession,
  ): Promise<StockReceiptDocument | null> {
    if (!this.receiptModel) return null;
    const [doc] = await this.receiptModel.create(
      [
        {
          _id: r._id,
          receipt_code: r.receiptCode,
          warehouse_id: r.warehouseId,
          lot_code: r.lotCode,
          received_at: r.receivedAt,
          supplier: r.supplier,
          note: r.note,
          lines: r.lines,
          total_quantity: r.lines.reduce((sum, l) => sum + l.quantity, 0),
          created_by: r.actorId,
          document_photo_urls: r.documentPhotoUrls ?? [],
          ocr_status: r.ocr?.status ?? 'not_checked',
          ocr_scan_id: r.ocr?.scanId ?? null,
          ocr: r.ocr?.snapshot ?? null,
          ocr_checks: r.ocr?.checks ?? [],
          photo_suspect: r.photoSuspect ?? false,
          client_event_id: r.clientEventId ?? null,
          ocr_extra_line_indexes: r.ocr?.extraOcrLines ?? [],
          ocr_partial_reason: r.ocr?.partialReason ?? null,
          no_photo_reason: r.noPhotoReason ?? null,
          backdate_reason: r.backdateReason ?? null,
          ai_unverified: r.aiUnverified ?? false,
          document_no_mismatch_reason: r.documentNoMismatchReason ?? null,
          supplier_document_no: r.document?.documentNo ?? null,
          supplier_document_key: r.document?.key ?? null,
          document_no_missing: r.document?.missing ?? false,
          document_no_mismatch: r.document?.mismatch ?? false,
          over_capacity_bins: r.overCapacityBins ?? [],
          ai_misread: r.aiMisread ?? false,
          ai_misread_note: r.aiMisreadNote ?? null,
          rejected_lot_receipt_code: r.rejectedLotReceiptCode ?? null,
          ...(r.rejection
            ? { status: 'rejected' as const, rejected_at: new Date(), rejected_by: r.actorId, reject_reason: r.rejection.reason, rejected_lines: r.rejection.lines }
            : {}),
        },
      ],
      { session },
    );
    return doc ?? null;
  }

  // Chức năng: Thông tin lô cũ nhất (mã lô, ngày nhập, còn lại) của 1 ô để hiện trên danh sách lấy hàng.
  private toPickingLot(lot: OldestLotInfo | undefined, a: { created_at?: Date; quantity_on_hand: number }): PickingLot {
    if (lot) return { lot_code: lot.lot_code, received_at: lot.received_at, quantity_remaining: lot.quantity_remaining };
    // Dòng tồn chưa có lô (dữ liệu cũ) — hiển thị như lô tồn đầu kỳ.
    return { lot_code: 'TON-DAU-KY', received_at: a.created_at ?? new Date(0), quantity_remaining: a.quantity_on_hand };
  }

  /**
   * Phiếu nhập NHIỀU SKU = 1 lô hàng: cùng `lot_code` + ngày nhập cho mọi dòng.
   * Mỗi dòng: cộng tồn + tạo lô + sổ cái `receive`, tất cả 1 transaction.
   */
  async createReceipt(warehouseId: string, dto: CreateStockReceiptDto, actorId: string, opts: { isAdmin?: boolean; showCost?: boolean } = {}): Promise<StockReceiptDocument> {
    if (!this.receiptModel) throw new Error('StockReceipt model chưa được đăng ký');
    // AOFP-328 — gửi lại cùng mã (mất phản hồi) → trả phiếu cũ, không cộng tồn lần 2.
    const replayed = await this.findReceiptByClientEventId(dto.client_event_id);
    if (replayed) return replayed;
    // 11/11/2026 — phiếu nhập từ NCC phải kèm ảnh phiếu làm minh chứng.
    const photoUrls = dto.document_photo_urls ?? [];
    this.requireReceiptPhotos(photoUrls);
    const warehouse = await this.assertWarehouseActive(warehouseId);
    const { at: receivedAt, backdateReason } = this.parseReceivedAt(dto.received_at, {
      isAdmin: opts.isAdmin,
      reason: reasonText(BACKDATE_REASONS, dto.backdate_reason_code, dto.backdate_reason_note),
    });
    // 07/12/2026 (10.4 b) — không có kết quả đọc thì phải có lần thử thất bại (đúng người, đúng ảnh, trong 30 phút)
    // → lưu được, gắn cờ "Chưa đối chiếu AI".
    // 09/12/2026 — phiếu nhập lô LUÔN bắt đọc AI (Thuận chốt), không còn phụ thuộc công tắc `require_receipt_ocr`:
    // AI phải xem ảnh để chặn ảnh không phải phiếu. Công tắc chỉ còn tác dụng ở chỗ khác (nếu có), không ở đây.
    // 10/12/2026 — chỉ lỗi tạm thời của nhà cung cấp AI mới có lần thử; chưa cấu hình AI thì không lưu được.
    let aiUnverified = false;
    if (this.receiptOcr && !dto.ocr_scan_id) {
      if (!dto.ocr_attempt_id) {
        throw new AppException(RECEIPT_OCR_ERROR_CODES.OCR_REQUIRED, 'Cần AI đọc được phiếu trước khi lưu (bấm "Đọc phiếu"). AI lỗi tạm thời thì vẫn lưu được.', HttpStatus.BAD_REQUEST);
      }
      await this.receiptOcr.assertFailedAttempt(dto.ocr_attempt_id, actorId, photoUrls);
      aiUnverified = true;
    }
    // AOFP-311 — ảnh đã dùng cho lần nhập khác → 409; ảnh nghi chụp lại → gắn cờ.
    const photoCheck = this.receiptOcr ? await this.receiptOcr.checkPhotos(photoUrls) : { suspect: false };

    // 1. Tìm dòng tồn cho từng dòng phiếu; gộp các dòng trùng.
    // 06/12/2026 — dòng `assign_if_missing`: SKU chưa gán vào ô → dòng tồn MỚI, tạo trong transaction.
    const perAssignment = new Map<string, ReceiptEntry>();
    // 1 mã trên 1 phiếu chỉ có 1 giá: các dòng cùng ô được cộng dồn, phần dư còn sang Khu lưu trữ.
    const costOfSku = new Map<string, TypedCost>();
    const pendingNew = new Map<string, NewReceiptAssignment>();
    const labels: string[] = [];
    for (const [index, line] of dto.lines.entries()) {
      const resolved = await this.resolveReceiptLine(warehouse._id, line, index, pendingNew);
      const doc = resolved.doc;
      labels.push(doc.master_sku ?? doc.seller_sku);
      const key = doc._id.toString();
      const cur: ReceiptEntry = perAssignment.get(key) ?? { doc, quantity: 0, isNew: resolved.isNew, unitCostVnd: line.unit_cost_vnd };
      if (line.unit_cost_vnd !== undefined) {
        const skuKey = lotSkuKey(doc);
        const typed: TypedCost = costOfSku.get(skuKey) ?? { sku: doc, unitCostVnd: line.unit_cost_vnd, lineIndexes: [] };
        if (typed.unitCostVnd !== line.unit_cost_vnd) {
          throw new AppException(
            WAREHOUSE_ERROR_CODES.RECEIPT_PRICE_CONFLICT,
            `Dòng ${String(index + 1)}: mã "${doc.master_sku ?? doc.seller_sku}" có 2 giá nhập khác nhau trên cùng phiếu — sửa cho giống nhau, hoặc lập 2 phiếu.`,
            HttpStatus.BAD_REQUEST,
            { index, sku: doc.master_sku ?? doc.seller_sku },
          );
        }
        typed.lineIndexes.push(index);
        costOfSku.set(skuKey, typed);
      }
      cur.quantity += line.quantity;
      // 11/12/2026 — dòng tích "giữ phần dư ở ô (+30%)": áp cho cả dòng tồn (2 dòng phiếu cùng ô thì chỉ cần 1 dòng tích).
      if (line.keep_extra_in_bin === true) cur.keepExtra = true;
      perAssignment.set(key, cur);
    }

    // 1b. 09/12/2026 — luật dự trữ: dòng vào ô lấy hàng vượt sức chứa → đổ đầy ô, phần dư sang ô dự trữ của đúng mã.
    // Nhân viên muốn xếp vượt ô lấy hàng (hàng mềm, tối đa +30%) thì gửi force=true như cũ, không chia.
    if (dto.force !== true) await this.splitOverflowToReserve(warehouse._id, perAssignment);
    // 10/12/2026 — mỗi mã chỉ 1 ô dự trữ: 2 dòng của phiếu vào 2 ô dự trữ khác nhau, hoặc vào ô dự trữ khác ô mã đang có.
    const reserveOfSku = new Map<string, string>();
    const reserveBins = await this.reserveBinIds(warehouse._id);
    for (const { doc } of perAssignment.values()) {
      if (!reserveBins.has(doc.bin_location_id.toString())) continue;
      await this.assertOneReserveBinPerSku(warehouse._id, doc.bin_location_id, doc);
      const key = doc.master_sku ?? `${doc.platform}|${doc.shop_id}|${doc.seller_sku}`;
      const prev = reserveOfSku.get(key);
      if (prev && prev !== doc.bin_location_id.toString()) {
        throw new AppException(
          WAREHOUSE_ERROR_CODES.RESERVE_SKU_HAS_BIN,
          `Mã "${doc.master_sku ?? doc.seller_sku}" có 2 dòng vào 2 ô dự trữ khác nhau — mỗi mã chỉ 1 ô dự trữ, gộp về một ô.`,
          HttpStatus.CONFLICT,
          { sku: doc.master_sku ?? doc.seller_sku },
        );
      }
      reserveOfSku.set(key, doc.bin_location_id.toString());
    }

    // 2. Ô đã tắt → chặn (AOFP-328); sức chứa theo ô (cộng mọi dòng cùng ô).
    const perBin = new Map<string, number>();
    for (const { doc, quantity } of perAssignment.values()) {
      const key = doc.bin_location_id.toString();
      perBin.set(key, (perBin.get(key) ?? 0) + quantity);
    }
    const bins = await this.binModel.find({ _id: { $in: [...perBin.keys()].map((id) => new Types.ObjectId(id)) } }).lean();
    // 06/12/2026 — dòng tự gán ô: ô phải tồn tại và thuộc kho này.
    for (const { doc, isNew } of perAssignment.values()) {
      if (!isNew) continue;
      const bin = bins.find((b) => b._id.toString() === doc.bin_location_id.toString());
      if (bin?.warehouse_id.toString() !== warehouse._id.toString()) {
        throw new AppException(
          WAREHOUSE_ERROR_CODES.BIN_NOT_IN_WAREHOUSE,
          `Ô nhận "${doc.seller_sku}" không thuộc kho này.`,
          HttpStatus.BAD_REQUEST,
          { binLocationId: doc.bin_location_id.toString(), warehouseId },
        );
      }
    }
    const inactive = bins.find((b) => b.is_active === false);
    if (inactive) {
      throw new AppException(WAREHOUSE_ERROR_CODES.BIN_INACTIVE, `Ô "${inactive.bin_code}" đã bị vô hiệu hóa.`, HttpStatus.CONFLICT, { binId: inactive._id.toString() });
    }
    // AOFP-368 — 1 ô 1 mã: mỗi dòng phiếu phải vào ô trống hoặc ô đang chứa đúng mã đó.
    const binById = new Map(bins.map((b) => [b._id.toString(), b]));
    const mastersPerBin = new Map<string, (string | null | undefined)[]>();
    for (const { doc } of perAssignment.values()) {
      const key = doc.bin_location_id.toString();
      const bin = binById.get(key);
      if (!bin) continue;
      await this.assertBinHoldsOnlySku(bin, doc.master_sku, doc.platform, doc.shop_id, doc.seller_sku);
      const sameBin = bin.is_system === true ? undefined : [...perAssignment.values()].find(
        (o) => o.doc.bin_location_id.toString() === key && !this.isSameStockSku(o.doc, doc.master_sku, doc.platform, doc.shop_id, doc.seller_sku),
      );
      if (sameBin) {
        const currentSkus = [doc.master_sku ?? doc.seller_sku, sameBin.doc.master_sku ?? sameBin.doc.seller_sku];
        throw new AppException(
          WAREHOUSE_ERROR_CODES.BIN_HAS_OTHER_SKU,
          `Phiếu nhập đưa 2 mã ${currentSkus.join(', ')} vào cùng ô "${bin.bin_code}" — mỗi ô chỉ chứa 1 mã SKU.`,
          HttpStatus.CONFLICT,
          { binCode: bin.bin_code, currentSkus, incomingSku: currentSkus[0] },
        );
      }
      mastersPerBin.set(key, [...(mastersPerBin.get(key) ?? []), doc.master_sku]);
    }
    // Sức chứa theo ô; AOFP-368 — giày/dép/túi chặn cứng dù gửi force. 06/12/2026 — hàng mềm tối đa +30%.
    const overCapacityBins: string[] = [];
    for (const bin of bins) {
      const key = bin._id.toString();
      // 10/12/2026 — ô Khu lưu trữ chứa nhiều mã: kiểm giới hạn 500 theo từng mã, không cộng chung cả ô.
      if (bin.is_system === true) {
        for (const e of perAssignment.values()) {
          if (e.doc.bin_location_id.toString() !== key) continue;
          await this.assertBinCapacity(bin, e.quantity, dto.force === true, [e.doc.master_sku], { sku: e.doc });
        }
        continue;
      }
      // 11/12/2026 — ô có dòng tích "giữ phần dư ở ô" (hàng mềm) = cho xếp vượt tới +30% như force, chỉ ô đó.
      const keepExtraInBin = [...perAssignment.values()].some((e) => e.keepExtra === true && e.doc.bin_location_id.toString() === key);
      if (await this.assertBinCapacity(bin, perBin.get(key) ?? 0, dto.force === true || keepExtraInBin, mastersPerBin.get(key) ?? [])) {
        overCapacityBins.push(bin.bin_code);
      }
    }

    // 2a. 06/12/2026 hỏi "hàng mới hay bổ sung từ dự trữ" (WH_RESERVE_HAS_SAME_SKU) — 09/12/2026 BỎ ở phiếu nhập lô
    // (Thuận chốt): phần dư luôn vào dự trữ nên dự trữ hầu như luôn có cùng mã → hộp hiện ở mọi phiếu; nhập khống đã bị
    // chặn bằng ảnh phiếu NCC + AI xác nhận + số phiếu NCC không trùng; bổ sung từ dự trữ đã có nút "Bổ sung".
    // VẪN GIỮ ở "Nhập thêm" 1 dòng (restockSku) vì luồng đó không bắt AI đọc phiếu. `confirm_new_stock` ở phiếu lô bị bỏ qua.

    // 2b. 11/11/2026 — đối chiếu với số AI đọc trên phiếu (lệch không chặn, bắt lý do).
    const ocr: ResolvedOcrChecks = this.receiptOcr
      ? await this.receiptOcr.resolveChecks(
          dto.ocr_scan_id,
          photoUrls,
          dto.lines.map((l, i) => ({ lineIndex: i, label: labels[i] ?? '', quantity: l.quantity, ocrLineIndex: l.ocr_line_index, mismatchReason: reasonText(MISMATCH_REASONS, l.mismatch_reason_code, l.mismatch_reason_note) ?? undefined })),
          // 11/12/2026 (Thuận chốt) — số đếm phải KHỚP ĐÚNG phiếu, phiếu phải đủ dòng; lệch → 409 WH_RECEIPT_COUNT_MISMATCH,
          // không còn "khớp một phần / lệch + lý do". Lối ra: "Từ chối lô" (POST .../receipts/reject) hoặc "AI đọc sai" (`ai_misread`).
          {
            fullCoverage: true,
            strictCount: true,
            aiMisread: dto.ai_misread === true && Boolean(dto.ocr_scan_id),
            partialReason: reasonText(PARTIAL_REASONS, dto.partial_reason_code, dto.partial_reason_note) ?? undefined,
          },
        )
      : { scanId: null, snapshot: null, checks: [], status: 'not_checked' };
    // "AI đọc sai" chỉ ghi cờ khi số đếm thật sự khác số AI đọc.
    const aiMisread = dto.ai_misread === true && (ocr.status === 'mismatch' || ocr.status === 'partial');

    // 2c. 06/12/2026 — số phiếu NCC: bỏ trống thì lấy số AI đọc; cùng NCC + cùng số đã nhập → 409.
    const supplier = trimOrNull(dto.supplier) ?? ocr.snapshot?.supplier ?? null;
    const document = resolveSupplierDocument(dto.supplier_document_no, ocr.snapshot?.document_no, supplier);
    await this.assertDocumentNoUnused(document);
    // 07/12/2026 (10.4 a) — số gõ khác số AI đọc: kiểm trùng CẢ số trên ảnh (chặn "chụp lại phiếu cũ, gõ số bịa");
    // cả 2 số chưa từng nhập → cho lưu nhưng bắt chọn lý do.
    let documentNoMismatchReason: string | null = null;
    if (document.mismatch) {
      const fromPhoto = resolveSupplierDocument(null, ocr.snapshot?.document_no, supplier);
      await this.assertDocumentNoUnused(fromPhoto, undefined, true);
      documentNoMismatchReason = reasonText(DOCUMENT_NO_MISMATCH_REASONS, dto.document_no_mismatch_reason_code, dto.document_no_mismatch_reason_note);
      if (!documentNoMismatchReason) {
        throw new AppException(
          WAREHOUSE_ERROR_CODES.DOCUMENT_NO_MISMATCH_REASON_REQUIRED,
          `Số phiếu bạn gõ (${document.documentNo ?? ''}) khác số AI đọc trên ảnh (${fromPhoto.documentNo ?? ''}) — chọn lý do (document_no_mismatch_reason_code).`,
          HttpStatus.BAD_REQUEST,
          { typedDocumentNo: document.documentNo, photoDocumentNo: fromPhoto.documentNo },
        );
      }
    }

    // 2d. Giá khác lần nhập trước: hỏi sau cùng, khi mọi thứ khác đã đúng, để người nhập chỉ bị hỏi một lần.
    const previousCosts = await this.changedCosts([...costOfSku.values()], { confirmed: dto.confirm_cost_change, showCost: opts.showCost });

    // 3. Ghi.
    const receiptId = new Types.ObjectId();
    const receiptCode = generateLotCode('PN');
    const lotCode = trimOrNull(dto.lot_code)?.toUpperCase() ?? receiptCode;
    // 11/12/2026 — mã lô trùng phiếu đã "Từ chối nhận": chỉ cảnh báo (NCC có thể giao lại đúng lô đó, phiếu mới).
    const rejectedLotReceiptCode = dto.lot_code ? await this.findRejectedLotReceiptCode(lotCode) : null;
    let receipt: StockReceiptDocument | null;
    try {
      receipt = await this.runTx(async (session) => {
        const lines: StockReceiptLine[] = [];
        for (const { doc, quantity, isNew, unitCostVnd } of perAssignment.values()) {
          const updated = isNew
            ? (await this.assignmentModel.create([{ ...(doc as NewReceiptAssignment), quantity_on_hand: quantity }], { session }))[0]
            : await this.assignmentModel.findOneAndUpdate(
                { _id: doc._id },
                { $inc: { quantity_on_hand: quantity } },
                { returnDocument: 'after', session },
              );
          if (!updated) {
            throw new AppException(WAREHOUSE_ERROR_CODES.ASSIGNMENT_NOT_FOUND, `Dòng tồn ${doc._id.toString()} vừa bị bỏ gán.`, HttpStatus.CONFLICT);
          }
          const previousUnitCostVnd = previousCosts.get(lotSkuKey(updated))?.previousVnd ?? null;
          lines.push(await this.receiveIntoLot(updated, quantity, { receivedAt, lotCode, receiptId, unitCostVnd, previousUnitCostVnd }, actorId, session));
        }
        await this.receiptOcr?.markPhotosUsed(photoUrls, { kind: 'stock_receipt', ref: receiptId.toString() }, session);
        return this.saveReceipt(
          {
            _id: receiptId, receiptCode, warehouseId: warehouse._id, lotCode, receivedAt,
            supplier, note: trimOrNull(dto.note), lines, actorId,
            documentPhotoUrls: photoUrls, ocr, photoSuspect: photoCheck.suspect, clientEventId: trimOrNull(dto.client_event_id),
            document, overCapacityBins, backdateReason, aiUnverified, documentNoMismatchReason,
            aiMisread, aiMisreadNote: aiMisread ? trimOrNull(dto.ai_misread_note) : null, rejectedLotReceiptCode,
          },
          session,
        );
      });
    } catch (error: unknown) {
      // 2 lần gửi cùng mã chạy song song: lần thua đụng unique index → trả phiếu lần thắng.
      const raced = this.isDuplicateKeyError(error) ? await this.findReceiptByClientEventId(dto.client_event_id) : null;
      if (raced) return raced;
      // 06/12/2026 — 2 phiếu cùng số phiếu NCC lưu cùng lúc: bên thua đụng unique index → 409 rõ ràng.
      if (this.isDuplicateKeyError(error)) await this.assertDocumentNoUnused(document);
      throw error;
    }
    if (!receipt) throw new Error('Tạo phiếu nhập không trả về document');
    await this.notifyOverCapacity(receiptCode, overCapacityBins, receiptId.toString());
    await this.notifyCostChanged(`Phiếu ${receiptCode}`, previousCosts, { type: 'stock_receipt', id: receiptId.toString() });
    // 11/12/2026 — "AI đọc sai": phiếu đã nhận theo số đếm tay → báo Admin mở phiếu xem ảnh.
    if (aiMisread) {
      const diffs = ocr.checks.filter((c) => c.ocr_quantity !== c.quantity);
      const parts = [
        ...diffs.map((c) => `${c.label}: AI đọc ${String(c.ocr_quantity)}, đếm ${String(c.quantity)}`),
        ...((ocr.extraOcrLines ?? []).length > 0 ? [`dòng phiếu ${(ocr.extraOcrLines ?? []).map((i) => String(i + 1)).join(', ')} không có hàng đếm`] : []),
      ];
      await this.safeNotify({
        recipientRole: UserRole.ADMIN,
        type: NotificationType.RECEIPT_AI_MISREAD,
        severity: 'warning',
        title: `Phiếu nhập ${receiptCode}: nhân viên báo AI đọc sai`,
        message: `${parts.join('; ') || 'Số đếm khác số AI đọc'}. Đã nhận theo số đếm (${String(receipt.total_quantity)}). Mở phiếu xem ảnh để đối chiếu.${receipt.ai_misread_note ? ` Ghi chú: ${receipt.ai_misread_note}` : ''}`,
        relatedEntityType: 'stock_receipt',
        relatedEntityId: receiptId.toString(),
      });
    }
    if (photoCheck.suspect && this.receiptOcr) await this.receiptOcr.notifyPhotoSuspect(`phiếu nhập ${receiptCode}`, 'stock_receipt', receiptId.toString());
    // 09/12/2026 — AI lỗi / không phân loại được ảnh: phiếu đã lưu + cộng tồn, cờ "Chưa xác minh ảnh" → báo Admin + Store Owner NGAY
    // để Duyệt / Yêu cầu chụp lại ảnh / Huỷ phiếu (không đợi bản tổng hợp cuối ngày).
    if (aiUnverified) {
      for (const role of [UserRole.ADMIN, UserRole.STORE_OWNER]) {
        await this.safeNotify({
          recipientRole: role,
          type: NotificationType.RECEIPT_AI_UNVERIFIED,
          severity: 'warning',
          title: `Phiếu nhập ${receiptCode} chưa xác minh ảnh`,
          message: `AI không kiểm được ảnh phiếu, tồn đã cộng ${String(receipt.total_quantity)}. Mở phiếu để Duyệt, Yêu cầu chụp lại ảnh hoặc Huỷ phiếu.`,
          relatedEntityType: 'stock_receipt',
          relatedEntityId: receiptId.toString(),
        });
      }
    }
    return receipt;
  }

  /**
   * 09/12/2026 — PHIẾU NHẬP VƯỢT Ô LẤY HÀNG: đổ đầy ô lấy hàng, phần dư vào ô dự trữ của đúng mã.
   * VD ô KA-D1-P01-T01-1 sức chứa 20, đang có 5, phiếu nhập 100 → ô lấy hàng +15, ô dự trữ của mã +85.
   *  - 10/12/2026 — phần dư vào KHU LƯU TRỮ (ngoài kệ, tự tạo cho kho nếu chưa có): mã đã có dòng ở khu dự trữ cũ
   *    thì vào đúng dòng đó, chưa có thì thêm 1 dòng ở Khu lưu trữ. Không còn lỗi "hết ô trống" (WH_RESERVE_NO_FREE_BIN).
   *  - Ô lấy hàng của mã phải có sức chứa. (10/12/2026: bỏ điều kiện ngưỡng — ngưỡng cố định PICK_REFILL_BELOW.)
   *  - Giới hạn 500 / mã ở khu dự trữ kiểm ở bước sức chứa (assertReserveLimit).
   */
  private async splitOverflowToReserve(
    warehouseId: Types.ObjectId,
    perAssignment: Map<string, ReceiptEntry>,
  ): Promise<void> {
    const reserve = await this.reserveBinIds(warehouseId);
    const binRows = await this.binModel
      .find({ _id: { $in: [...perAssignment.values()].map((e) => e.doc.bin_location_id) } })
      .lean();
    const binById = new Map(binRows.map((b) => [b._id.toString(), b]));
    for (const [key, entry] of [...perAssignment.entries()]) {
      const { doc } = entry;
      if (reserve.has(doc.bin_location_id.toString())) continue;
      const bin = binById.get(doc.bin_location_id.toString());
      if (bin?.is_system === true) continue;
      if (!bin || typeof bin.capacity !== 'number') continue; // thiếu sức chứa → báo rõ ở bước kiểm sức chứa
      const current = await this.countStockUnits({ bin_location_id: bin._id });
      // 11/12/2026 — nhân viên tích "giữ phần dư ở ô": hàng mềm nhét tới sức chứa + 30%, phần còn lại mới sang khu lưu trữ.
      // Giày / dép / túi bỏ qua cờ (không xếp vượt được) → vẫn đổ đầy đúng sức chứa.
      const keepExtra = entry.keepExtra === true && (await this.allowsOverCapacity([doc.master_sku]));
      if (!keepExtra) entry.keepExtra = false;
      const limit = keepExtra ? this.maxWithForce(bin.capacity) : bin.capacity;
      const space = Math.max(0, limit - current);
      if (entry.quantity <= space) continue;
      const overflow = entry.quantity - space;
      // 10/12/2026 — bỏ điều kiện "ô lấy hàng phải có ngưỡng" (WH_RESERVE_NEEDS_PICK_LEVELS): ngưỡng giờ cố định PICK_REFILL_BELOW.
      const target = await this.reserveTargetFor(warehouseId, reserve, doc, perAssignment);
      if (space === 0) perAssignment.delete(key);
      else entry.quantity = space;
      const existing = perAssignment.get(target.doc._id.toString());
      if (existing) existing.quantity += overflow;
      else perAssignment.set(target.doc._id.toString(), { doc: target.doc, quantity: overflow, isNew: target.isNew, unitCostVnd: entry.unitCostVnd });
    }
  }

  /**
   * 09/12/2026 — nơi nhận phần dư của mã: dòng trong phiếu → dòng tồn sẵn có ở khu dự trữ (kể cả khu cũ)
   * → 10/12/2026: dòng mới ở Khu lưu trữ (thay cho tìm ô trống trong khu dự trữ).
   */
  private async reserveTargetFor(
    warehouseId: Types.ObjectId,
    reserve: Set<string>,
    doc: SkuBinAssignmentDocument | NewReceiptAssignment,
    perAssignment: Map<string, ReceiptEntry>,
  ): Promise<{ doc: SkuBinAssignmentDocument | NewReceiptAssignment; isNew: boolean }> {
    const master = doc.master_sku ?? null;
    for (const v of perAssignment.values()) {
      if (reserve.has(v.doc.bin_location_id.toString()) && this.isSameStockSku(v.doc, master, doc.platform, doc.shop_id, doc.seller_sku)) {
        return { doc: v.doc, isNew: v.isNew };
      }
    }
    const reserveIds = [...reserve].map((id) => new Types.ObjectId(id));
    const held = await this.assignmentModel.findOne({
      warehouse_id: warehouseId,
      bin_location_id: { $in: reserveIds },
      ...stockFilterFor(master ?? undefined, doc.platform, doc.shop_id, doc.seller_sku),
    });
    if (held) return { doc: held, isNew: false };
    const storage = await this.ensureStorageBin(warehouseId);
    reserve.add(storage._id.toString());
    const created: NewReceiptAssignment = {
      _id: new Types.ObjectId(),
      warehouse_id: warehouseId,
      bin_location_id: storage._id,
      platform: doc.platform,
      shop_id: doc.shop_id,
      seller_sku: doc.seller_sku,
      master_sku: master,
    };
    return { doc: created, isNew: true };
  }

  /** 11/12/2026 — phiếu "Từ chối nhận" gần nhất có cùng mã lô (null = không có). */
  private async findRejectedLotReceiptCode(lotCode: string): Promise<string | null> {
    if (!this.receiptModel) return null;
    const hit = await this.receiptModel.findOne({ lot_code: lotCode, status: 'rejected' }).sort({ created_at: -1 }).select('receipt_code').lean();
    return hit?.receipt_code ?? null;
  }

  /**
   * 11/12/2026 (Thuận chốt) — "TỪ CHỐI LÔ / SAI LÔ": hàng NCC giao không khớp phiếu → KHÔNG nhập kho.
   * Lưu phiếu `status: rejected` (total 0, không lô, không đổi tồn) giữ ảnh + NCC + số phiếu + lý do + số đếm được.
   * Số phiếu NCC bị khoá như phiếu đã nhập (NCC giao lại phải dùng số mới). Ảnh phiếu gắn phiếu này (không dùng lại được).
   * Báo Admin + Store Owner. AI phải đọc ảnh như phiếu nhập (scan, hoặc lần thử lỗi tạm thời).
   * VD phiếu PX-9001 ghi 37 áo, đếm 30 → "Từ chối lô" lý do "Giao thiếu" → không cộng tồn; NCC mang hàng lại với phiếu PX-9002.
   */
  async rejectReceipt(warehouseId: string, dto: RejectStockReceiptDto, actorId: string): Promise<StockReceiptDocument> {
    if (!this.receiptModel) throw new Error('StockReceipt model chưa được đăng ký');
    const replayed = await this.findReceiptByClientEventId(dto.client_event_id);
    if (replayed) return replayed;
    const photoUrls = dto.document_photo_urls;
    this.requireReceiptPhotos(photoUrls);
    const warehouse = await this.assertWarehouseActive(warehouseId);
    let aiUnverified = false;
    if (this.receiptOcr && !dto.ocr_scan_id) {
      if (!dto.ocr_attempt_id) {
        throw new AppException(RECEIPT_OCR_ERROR_CODES.OCR_REQUIRED, 'Cần AI đọc được phiếu trước khi lưu (bấm "Đọc phiếu"). AI lỗi tạm thời thì vẫn lưu được.', HttpStatus.BAD_REQUEST);
      }
      await this.receiptOcr.assertFailedAttempt(dto.ocr_attempt_id, actorId, photoUrls);
      aiUnverified = true;
    }
    const photoCheck = this.receiptOcr ? await this.receiptOcr.checkPhotos(photoUrls) : { suspect: false };
    // Chỉ lấy bản sao kết quả đọc (không đối chiếu số — lô đã bị từ chối).
    const ocr: ResolvedOcrChecks = this.receiptOcr ? await this.receiptOcr.resolveChecks(dto.ocr_scan_id, photoUrls, []) : { scanId: null, snapshot: null, checks: [], status: 'not_checked' };
    const supplier = trimOrNull(dto.supplier) ?? ocr.snapshot?.supplier ?? null;
    const document = resolveSupplierDocument(dto.supplier_document_no, ocr.snapshot?.document_no, supplier);
    await this.assertDocumentNoUnused(document);
    const reason = reasonText(REJECT_LOT_REASONS, dto.reason_code, dto.reason_note) ?? REJECT_LOT_REASONS[dto.reason_code];
    const rejectedLines: RejectedReceiptLine[] = (dto.lines ?? []).map((l) => ({
      label: l.label,
      quantity: l.quantity,
      ocr_line_index: l.ocr_line_index ?? null,
      ocr_quantity: l.ocr_line_index !== undefined ? (ocr.snapshot?.lines[l.ocr_line_index]?.quantity ?? null) : null,
    }));
    const receiptId = new Types.ObjectId();
    const receiptCode = generateLotCode('PN');
    const lotCode = trimOrNull(dto.lot_code)?.toUpperCase() ?? receiptCode;
    let receipt: StockReceiptDocument | null;
    try {
      receipt = await this.runTx(async (session) => {
        await this.receiptOcr?.markPhotosUsed(photoUrls, { kind: 'stock_receipt', ref: receiptId.toString() }, session);
        return this.saveReceipt(
          {
            _id: receiptId, receiptCode, warehouseId: warehouse._id, lotCode, receivedAt: new Date(),
            supplier, note: null, lines: [], actorId,
            documentPhotoUrls: photoUrls, ocr, photoSuspect: photoCheck.suspect, clientEventId: trimOrNull(dto.client_event_id),
            document, aiUnverified, rejection: { reason, lines: rejectedLines },
          },
          session,
        );
      });
    } catch (error: unknown) {
      const raced = this.isDuplicateKeyError(error) ? await this.findReceiptByClientEventId(dto.client_event_id) : null;
      if (raced) return raced;
      if (this.isDuplicateKeyError(error)) await this.assertDocumentNoUnused(document);
      throw error;
    }
    if (!receipt) throw new Error('Tạo phiếu từ chối không trả về document');
    for (const role of [UserRole.ADMIN, UserRole.STORE_OWNER]) {
      await this.safeNotify({
        recipientRole: role,
        type: NotificationType.RECEIPT_REJECTED,
        severity: 'warning',
        title: `Từ chối nhận lô ${document.documentNo ?? lotCode}${supplier ? ` của ${supplier}` : ''}`,
        message: `Lý do: ${reason}. Không nhập kho. Số phiếu đã khoá — NCC giao lại phải dùng phiếu mới. Phiếu ${receiptCode}.`,
        relatedEntityType: 'stock_receipt',
        relatedEntityId: receiptId.toString(),
      });
    }
    if (photoCheck.suspect && this.receiptOcr) await this.receiptOcr.notifyPhotoSuspect(`phiếu từ chối ${receiptCode}`, 'stock_receipt', receiptId.toString());
    return receipt;
  }

  private requireReceiptPhotos(photoUrls: string[]): void {
    if (photoUrls.length === 0) {
      throw new AppException(RECEIPT_OCR_ERROR_CODES.PHOTO_REQUIRED, 'Tải ảnh phiếu nhập / phiếu giao hàng của nhà cung cấp trước khi lưu.', HttpStatus.BAD_REQUEST);
    }
  }

  private async findReceiptByClientEventId(clientEventId?: string): Promise<StockReceiptDocument | null> {
    const id = trimOrNull(clientEventId);
    if (!id || !this.receiptModel) return null;
    return this.receiptModel.findOne({ client_event_id: id });
  }

  private async resolveReceiptLine(
    warehouseId: Types.ObjectId,
    line: CreateStockReceiptDto['lines'][number],
    index: number,
    pendingNew = new Map<string, NewReceiptAssignment>(),
  ): Promise<{ doc: SkuBinAssignmentDocument | NewReceiptAssignment; isNew: boolean }> {
    if (line.assignment_id) {
      const doc = await this.assignmentModel.findOne({ _id: new Types.ObjectId(line.assignment_id), warehouse_id: warehouseId });
      if (!doc) {
        throw new AppException(WAREHOUSE_ERROR_CODES.ASSIGNMENT_NOT_FOUND, `Dòng ${String(index + 1)}: không tìm thấy SKU trên ô trong kho này.`, HttpStatus.NOT_FOUND, { index, assignmentId: line.assignment_id });
      }
      return { doc, isNew: false };
    }
    if (!line.bin_location_id || !line.platform || !line.shop_id || !line.seller_sku) {
      throw new AppException(
        WAREHOUSE_ERROR_CODES.RECEIPT_LINE_INVALID,
        `Dòng ${String(index + 1)}: gửi assignment_id, hoặc đủ bin_location_id + platform + shop_id + seller_sku.`,
        HttpStatus.BAD_REQUEST,
        { index },
      );
    }
    // 06/12/2026 — như gán SKU vào ô: chưa nối mà trùng đúng mã 1 SKU nội bộ → tính theo SKU nội bộ đó.
    const master =
      (await resolveMasterSkus(this.mappingModel, line.platform, line.shop_id, [line.seller_sku])).get(line.seller_sku) ??
      (line.assign_if_missing === true ? await this.masterByExactCode(line.seller_sku) : undefined);
    const binId = new Types.ObjectId(line.bin_location_id);
    const doc = await this.assignmentModel.findOne(
      master
        ? { warehouse_id: warehouseId, bin_location_id: binId, master_sku: master }
        : { warehouse_id: warehouseId, bin_location_id: binId, platform: line.platform, shop_id: line.shop_id, ...sellerSkuMatch(line.seller_sku), master_sku: null },
    );
    if (doc) return { doc, isNew: false };
    // 06/12/2026 — tự gán SKU vào ô trống ngay trong phiếu nhập (lô lớn chia nhiều ô, không chờ Admin gán từng ô).
    if (line.assign_if_missing === true) {
      const pendingKey = `${binId.toString()}|${master ? `M:${master}` : `S:${line.platform}|${line.shop_id}|${normalizeSellerSku(line.seller_sku)}`}`;
      const pending = pendingNew.get(pendingKey);
      if (pending) return { doc: pending, isNew: true };
      await this.assertNotInOtherBin(warehouseId, binId, master, line.platform, line.shop_id, line.seller_sku, line.confirm_other_bin === true);
      const created: NewReceiptAssignment = {
        _id: new Types.ObjectId(),
        warehouse_id: warehouseId,
        bin_location_id: binId,
        platform: line.platform,
        shop_id: line.shop_id,
        seller_sku: line.seller_sku,
        master_sku: master ?? null,
      };
      pendingNew.set(pendingKey, created);
      return { doc: created, isNew: true };
    }
    throw new AppException(
      WAREHOUSE_ERROR_CODES.RECEIPT_LINE_NOT_ASSIGNED,
      `Dòng ${String(index + 1)}: SKU "${line.seller_sku}" chưa được gán vào ô này — gán SKU vào ô trước, hoặc gửi assign_if_missing=true để tự gán khi nhập.`,
      HttpStatus.UNPROCESSABLE_ENTITY,
      { index, binLocationId: line.bin_location_id, sellerSku: line.seller_sku },
    );
  }

  async listReceipts(warehouseId: string, limit = 50, ocrStatus?: OcrStatus, flagged = false): Promise<StockReceiptDocument[]> {
    if (!this.receiptModel) return [];
    const warehouse = await this.getWarehouse(warehouseId);
    // 06/12/2026 — flagged: phiếu cần xem lại (thiếu số phiếu NCC, số phiếu khác ảnh, xếp vượt sức chứa).
    const flaggedFilter = flagged
      ? {
          reviewed_at: null,
          // 09/12/2026 — phiếu đã huỷ không còn "cần xem lại"; 11/12/2026 — phiếu "Từ chối nhận" cũng không (đã báo riêng).
          status: { $nin: ['cancelled', 'rejected'] as ('cancelled' | 'rejected')[] },
          $or: [
            { document_no_missing: true },
            { document_no_mismatch: true },
            { 'over_capacity_bins.0': { $exists: true } },
            { ai_unverified: true },
            { retake_requested_at: { $ne: null } },
            { ai_misread: true }, // 11/12/2026
            { rejected_lot_receipt_code: { $ne: null } }, // 11/12/2026
          ],
        }
      : {};
    return this.receiptModel
      .find({ warehouse_id: warehouse._id, ...(ocrStatus ? { ocr_status: ocrStatus } : {}), ...flaggedFilter })
      .sort({ received_at: -1, _id: -1 })
      .limit(Math.min(200, Math.max(1, limit)));
  }

  /** 07/12/2026 (10.4) — "Đã kiểm" (không bắt buộc): đánh dấu nhiều phiếu một lần; phiếu đã kiểm rồi thì bỏ qua. */
  async reviewReceipts(warehouseId: string, receiptIds: string[], actorId: string): Promise<number> {
    if (!this.receiptModel) return 0;
    const warehouse = await this.getWarehouse(warehouseId);
    const res = await this.receiptModel.updateMany(
      { _id: { $in: receiptIds.map((id) => new Types.ObjectId(id)) }, warehouse_id: warehouse._id, reviewed_at: null, status: { $nin: ['cancelled', 'rejected'] as ('cancelled' | 'rejected')[] } },
      { $set: { reviewed_at: new Date(), reviewed_by: actorId } },
    );
    return res.modifiedCount;
  }

  // ===================================================================
  // 09/12/2026 — XỬ LÝ PHIẾU "CHƯA XÁC MINH ẢNH" (Admin + Store Owner): Duyệt / Yêu cầu chụp lại ảnh / Huỷ phiếu.
  // Huỷ chỉ khi CHƯA có cái nào của phiếu rời ô (lấy hàng, chuyển ô, xuất): lô của phiếu còn nguyên. Đang giữ cho
  // đơn mà chưa lấy vẫn huỷ được — huỷ xong tính lại giữ chỗ, nhóm thiếu hàng bị gắn cờ + báo Store Owner.
  // VD nhập 500, đã bán (lấy) 10 → lô còn 490 → không huỷ được, chỉ Duyệt hoặc Yêu cầu chụp lại ảnh.
  // ===================================================================

  /** Phiếu này còn huỷ được không: từng dòng, đã rời ô bao nhiêu (nhận − còn trong lô của phiếu). */
  async receiptActions(warehouseId: string, receiptId: string): Promise<{ canApprove: boolean; canRequestRetake: boolean; canCancel: boolean; unitsOut: number; lines: { lotId: string; sellerSku: string; masterSku: string | null; received: number; remaining: number }[] }> {
    const receipt = await this.getReceipt(warehouseId, receiptId);
    const lines = await this.receiptLotUsage(receipt);
    const unitsOut = lines.reduce((sum, l) => sum + (l.received - l.remaining), 0);
    const active = receipt.status !== 'cancelled' && receipt.status !== 'rejected';
    return {
      canApprove: active && receipt.reviewed_at === null,
      canRequestRetake: active,
      canCancel: active && this.lots.enabled && unitsOut === 0,
      unitsOut,
      lines,
    };
  }

  private async receiptLotUsage(receipt: StockReceiptDocument): Promise<{ lotId: string; sellerSku: string; masterSku: string | null; received: number; remaining: number }[]> {
    const lots = this.lotModel ? await this.lotModel.find({ _id: { $in: receipt.lines.map((l) => l.lot_id) } }).lean() : [];
    const byId = new Map(lots.map((l) => [l._id.toString(), l]));
    return receipt.lines.map((l) => {
      const lot = byId.get(l.lot_id.toString());
      return { lotId: l.lot_id.toString(), sellerSku: l.seller_sku, masterSku: l.master_sku, received: l.quantity, remaining: lot ? Math.min(l.quantity, lot.quantity_remaining) : 0 };
    });
  }

  private assertReceiptActive(receipt: StockReceiptDocument): void {
    if (receipt.status === 'rejected') {
      throw new AppException(WAREHOUSE_ERROR_CODES.RECEIPT_REJECTED, `Phiếu ${receipt.receipt_code} đã bị từ chối nhận — không có hàng nhập kho.`, HttpStatus.CONFLICT, { receiptId: receipt._id.toString() });
    }
    if (receipt.status === 'cancelled') {
      throw new AppException(WAREHOUSE_ERROR_CODES.RECEIPT_CANCELLED, `Phiếu ${receipt.receipt_code} đã bị huỷ.`, HttpStatus.CONFLICT, { receiptId: receipt._id.toString() });
    }
  }

  /** Duyệt: bỏ cờ cần xem lại (giống "Đã kiểm" 1 phiếu). */
  async approveReceipt(warehouseId: string, receiptId: string, actorId: string): Promise<StockReceiptDocument> {
    const receipt = await this.getReceipt(warehouseId, receiptId);
    this.assertReceiptActive(receipt);
    const updated = await this.receiptModel?.findOneAndUpdate(
      { _id: receipt._id, reviewed_at: null },
      { $set: { reviewed_at: new Date(), reviewed_by: actorId, retake_requested_at: null } },
      { returnDocument: 'after' },
    );
    return updated ?? receipt;
  }

  /** Yêu cầu chụp lại ảnh: tồn giữ nguyên, phiếu vẫn ở danh sách cần xem lại tới khi được duyệt; báo đích danh người lập phiếu. */
  async requestReceiptRetake(warehouseId: string, receiptId: string, note: string | undefined, actorId: string): Promise<StockReceiptDocument> {
    const receipt = await this.getReceipt(warehouseId, receiptId);
    this.assertReceiptActive(receipt);
    const updated = await this.receiptModel?.findOneAndUpdate(
      { _id: receipt._id },
      { $set: { retake_requested_at: new Date(), retake_requested_by: actorId, retake_note: note ?? null, reviewed_at: null, reviewed_by: null } },
      { returnDocument: 'after' },
    );
    await this.safeNotify({
      recipientUserId: receipt.created_by,
      type: NotificationType.RECEIPT_RETAKE_REQUESTED,
      severity: 'warning',
      title: `Chụp lại ảnh phiếu ${receipt.receipt_code}`,
      message: `${note ? `${note}. ` : ''}Mở phiếu ${receipt.receipt_code}, bấm "Gửi ảnh phiếu mới". Tồn kho không đổi.`,
      relatedEntityType: 'stock_receipt',
      relatedEntityId: receipt._id.toString(),
    });
    return updated ?? receipt;
  }

  /** Nhân viên gửi ảnh phiếu mới cho phiếu đã bị yêu cầu chụp lại; ảnh cũ giữ ở previous_photo_urls. */
  async resubmitReceiptPhotos(warehouseId: string, receiptId: string, photoUrls: string[], actorId: string): Promise<StockReceiptDocument> {
    const receipt = await this.getReceipt(warehouseId, receiptId);
    this.assertReceiptActive(receipt);
    if (!receipt.retake_requested_at) {
      throw new AppException(
        WAREHOUSE_ERROR_CODES.RECEIPT_RETAKE_NOT_REQUESTED,
        `Phiếu ${receipt.receipt_code} chưa được yêu cầu chụp lại ảnh.`,
        HttpStatus.CONFLICT,
        { receiptId },
      );
    }
    this.requireReceiptPhotos(photoUrls);
    await this.receiptOcr?.checkPhotos(photoUrls);
    const updated = await this.runTx(async (session) => {
      await this.receiptOcr?.markPhotosUsed(photoUrls, { kind: 'stock_receipt', ref: receipt._id.toString() }, session);
      return this.receiptModel?.findOneAndUpdate(
        { _id: receipt._id },
        {
          $set: { document_photo_urls: photoUrls, retake_requested_at: null, retake_submitted_at: new Date() },
          $push: { previous_photo_urls: { $each: receipt.document_photo_urls } },
        },
        { returnDocument: 'after', session },
      );
    });
    for (const role of [UserRole.ADMIN, UserRole.STORE_OWNER]) {
      await this.safeNotify({
        recipientRole: role,
        type: NotificationType.RECEIPT_PHOTO_RESUBMITTED,
        severity: 'info',
        title: `Phiếu ${receipt.receipt_code} đã có ảnh mới`,
        message: `Nhân viên đã gửi lại ảnh phiếu — mở phiếu để Duyệt hoặc Huỷ.`,
        relatedEntityType: 'stock_receipt',
        relatedEntityId: receipt._id.toString(),
      });
    }
    this.logger.log(`Phiếu ${receipt.receipt_code}: ${actorId} gửi ${String(photoUrls.length)} ảnh mới`);
    return updated ?? receipt;
  }

  /**
   * Huỷ phiếu: trừ đúng lô của phiếu khỏi ô (sổ cái `receipt_cancel`), phiếu thành `cancelled`, gỡ khoá số phiếu NCC +
   * ảnh để lập lại. Đã có cái nào rời ô → 409 WH_RECEIPT_STOCK_ALREADY_OUT (chỉ Duyệt / Yêu cầu chụp lại).
   */
  async cancelReceipt(warehouseId: string, receiptId: string, reason: string, actorId: string): Promise<StockReceiptDocument> {
    const receipt = await this.getReceipt(warehouseId, receiptId);
    this.assertReceiptActive(receipt);
    const usage = await this.receiptLotUsage(receipt);
    const out = usage.filter((l) => l.remaining < l.received);
    if (!this.lots.enabled || out.length > 0) {
      const unitsOut = out.reduce((sum, l) => sum + (l.received - l.remaining), 0);
      throw new AppException(
        WAREHOUSE_ERROR_CODES.RECEIPT_STOCK_ALREADY_OUT,
        `Phiếu ${receipt.receipt_code} đã có ${String(unitsOut)} sản phẩm rời ô (lấy hàng / chuyển ô / xuất) — không huỷ được. Chỉ Duyệt hoặc Yêu cầu chụp lại ảnh.`,
        HttpStatus.CONFLICT,
        { receiptId, unitsOut, lines: out },
      );
    }
    const refId = receipt._id.toString();
    const cancelled = await this.runTx(async (session) => {
      for (const line of receipt.lines) {
        const before = await this.assignmentModel.findOneAndUpdate(
          { _id: line.assignment_id, quantity_on_hand: { $gte: line.quantity } },
          { $inc: { quantity_on_hand: -line.quantity } },
          { returnDocument: 'before', session },
        );
        const lot = await this.lotModel?.findOneAndUpdate(
          { _id: line.lot_id, quantity_remaining: line.quantity },
          { $set: { quantity_remaining: 0 } },
          { returnDocument: 'before', session },
        );
        if (!before || !lot) {
          throw new AppException(
            WAREHOUSE_ERROR_CODES.RECEIPT_STOCK_ALREADY_OUT,
            `Phiếu ${receipt.receipt_code}: hàng của mã ${line.master_sku ?? line.seller_sku} vừa bị lấy / chuyển — không huỷ được.`,
            HttpStatus.CONFLICT,
            { receiptId },
          );
        }
        await this.recordMovement(before, 'receipt_cancel', -line.quantity, before.quantity_on_hand, actorId, session, {
          note: reason,
          refType: 'stock_receipt',
          refId,
          lotAllocations: [{ lot_id: lot._id, lot_code: lot.lot_code, received_at: lot.received_at, quantity: line.quantity, ...unitCostOf(lot) }],
        });
      }
      await this.receiptOcr?.releasePhotos({ kind: 'stock_receipt', ref: refId }, session);
      return this.receiptModel?.findOneAndUpdate(
        { _id: receipt._id, status: { $ne: 'cancelled' } },
        { $set: { status: 'cancelled', cancelled_at: new Date(), cancelled_by: actorId, cancel_reason: reason, supplier_document_key: null, retake_requested_at: null } },
        { returnDocument: 'after', session },
      );
    });
    await this.rebalanceAfterReceiptCancel(receipt);
    await this.safeNotify({
      recipientUserId: receipt.created_by,
      type: NotificationType.RECEIPT_CANCELLED,
      severity: 'warning',
      title: `Phiếu ${receipt.receipt_code} đã bị huỷ — lập lại phiếu`,
      message: `Lý do: ${reason}. Tồn của phiếu đã được trừ. Lập phiếu nhập mới (dùng lại được ảnh và số phiếu NCC cũ).`,
      relatedEntityType: 'stock_receipt',
      relatedEntityId: refId,
    });
    return cancelled ?? receipt;
  }

  /** Sau khi huỷ phiếu: mỗi mã của phiếu tính lại giữ chỗ (nhóm đơn cũ giữ trước); nhóm thiếu hàng → báo Store Owner. */
  private async rebalanceAfterReceiptCancel(receipt: StockReceiptDocument): Promise<void> {
    const reservations = this.stockReservations();
    if (!reservations) return;
    const seen = new Set<string>();
    for (const line of receipt.lines) {
      const key = `${line.master_sku ?? ''}|${line.platform}|${line.shop_id}|${line.seller_sku}`;
      if (seen.has(key)) continue;
      seen.add(key);
      try {
        const changed = await reservations.rebalanceAfterDecrease(receipt.warehouse_id, { master: line.master_sku, platform: line.platform, shopId: line.shop_id, sku: line.seller_sku });
        if (changed.length === 0) continue;
        const list = changed.map((c) => `${c.groupCode ?? c.groupId} thiếu ${String(c.shortage)}`).join(', ');
        await this.safeNotify({
          recipientRole: UserRole.STORE_OWNER,
          type: NotificationType.STOCK_SHORTAGE,
          severity: 'critical',
          title: `Huỷ phiếu ${receipt.receipt_code}: ${String(changed.length)} nhóm đơn thiếu hàng`,
          message: `${line.master_sku ?? line.seller_sku}: ${list}. Nhập thêm, lấy từ ô khác hoặc báo khách trước khi đi lấy hàng.`,
          relatedEntityType: 'order_group',
          relatedEntityId: changed[0]?.groupId,
          email: {
            intro: `Phiếu nhập ${receipt.receipt_code} vừa bị hủy nên tồn của mã ${line.master_sku ?? line.seller_sku} giảm, các nhóm đơn dưới đây không còn đủ hàng.`,
            facts: [['Phiếu nhập', receipt.receipt_code], ['Mã SKU', line.master_sku ?? line.seller_sku]],
            table: {
              columns: [{ label: 'Nhóm đơn' }, { label: 'Thiếu', align: 'right', nowrap: true }],
              rows: changed.map((c) => [{ text: c.groupCode ?? c.groupId, mono: true }, { text: String(c.shortage), tone: 'danger' as const }]),
            },
            action: 'Nhập thêm hàng, lấy từ ô khác hoặc báo khách trước khi đi lấy hàng.',
            actionTone: 'danger',
          },
        });
      } catch (error: unknown) {
        this.logger.warn(`Huỷ phiếu ${receipt.receipt_code}: tính lại giữ chỗ lỗi: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }

  /** Gửi thông báo, lỗi chỉ log (không làm hỏng thao tác chính). */
  private async safeNotify(input: Parameters<NotificationsService['notify']>[0]): Promise<void> {
    try {
      await this.notificationsService?.notify(input);
    } catch (error: unknown) {
      this.logger.warn(`Không gửi được thông báo "${input.title}": ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  /**
   * 07/12/2026 (10.4) — 1 thông báo/ngày cho Store Owner thay vì mỗi phiếu 1 cái: số phiếu nhập HÔM NAY (giờ VN)
   * chưa đối chiếu AI / số phiếu khác ảnh, chưa ai bấm "Đã kiểm"; (chiều 07/12) + số lần kiểm kê làm tồn tăng.
   * Không có gì thì không báo. Trả tổng số việc đếm được.
   * VD AI hết lượt cả ngày, kho nhập 300 phiếu → đúng 1 thông báo "300 phiếu nhập chưa đối chiếu AI".
   */
  async notifyDailyReceiptReview(now = new Date()): Promise<number> {
    if (!this.receiptModel || !this.notificationsService) return 0;
    const vn = new Date(now.getTime() + VN_OFFSET_MS);
    const from = new Date(Date.UTC(vn.getUTCFullYear(), vn.getUTCMonth(), vn.getUTCDate()) - VN_OFFSET_MS);
    const base = { created_at: { $gte: from, $lte: now }, reviewed_at: null, status: { $nin: ['cancelled', 'rejected'] as ('cancelled' | 'rejected')[] } };
    const [unverified, mismatch] = await Promise.all([
      this.receiptModel.countDocuments({ ...base, ai_unverified: true }),
      this.receiptModel.countDocuments({ ...base, document_no_mismatch: true }),
    ]);
    const total = unverified + mismatch;
    if (total === 0) return 0;
    const parts = [
      unverified > 0 ? `${String(unverified)} phiếu nhập chưa đối chiếu AI (AI không đọc được, đã nhập tay)` : null,
      mismatch > 0 ? `${String(mismatch)} phiếu số phiếu khác ảnh` : null,
    ].filter(Boolean);
    await this.notificationsService.notify({
      recipientRole: UserRole.STORE_OWNER,
      type: NotificationType.RECEIPT_REVIEW_SUMMARY,
      severity: 'info',
      title: `Tổng hợp kho hôm nay: ${String(total)} việc nên xem lại`,
      message: `${parts.join('; ')}. Không bắt buộc kiểm: mở danh sách phiếu "Cần xem lại" khi cần.`,
    });
    return total;
  }

  async getReceipt(warehouseId: string, receiptId: string): Promise<StockReceiptDocument> {
    if (!this.receiptModel || !Types.ObjectId.isValid(receiptId)) {
      throw new AppException(WAREHOUSE_ERROR_CODES.RECEIPT_NOT_FOUND, 'Không tìm thấy phiếu nhập.', HttpStatus.NOT_FOUND, { receiptId });
    }
    const doc = await this.receiptModel.findOne({ _id: new Types.ObjectId(receiptId), warehouse_id: new Types.ObjectId(warehouseId) });
    if (!doc) {
      throw new AppException(WAREHOUSE_ERROR_CODES.RECEIPT_NOT_FOUND, 'Không tìm thấy phiếu nhập trong kho này.', HttpStatus.NOT_FOUND, { receiptId, warehouseId });
    }
    return doc;
  }

  /** Lô của 1 dòng "SKU trên ô", cũ nhất trước (đúng thứ tự sẽ xuất). */
  async listLotsForAssignment(warehouseId: string, assignmentId: string, includeEmpty = false): Promise<StockLotDocument[]> {
    const a = await this.getAssignmentInWarehouse(warehouseId, assignmentId);
    if (!this.lotModel) return [];
    return this.lotModel
      .find({ assignment_id: a._id, ...(includeEmpty ? {} : { quantity_remaining: { $gt: 0 } }) })
      .sort({ received_at: 1, _id: 1 });
  }

  /** Tồn theo lô của cả kho (lọc SKU nội bộ / SKU sàn / mã lô), cũ nhất trước. */
  async listLots(warehouseId: string, query: ListStockLotsQueryDto): Promise<StockLotDocument[]> {
    const warehouse = await this.getWarehouse(warehouseId);
    if (!this.lotModel) return [];
    const filter: Record<string, unknown> = { warehouse_id: warehouse._id };
    if (query.include_empty !== 'true') filter.quantity_remaining = { $gt: 0 };
    if (query.master_sku) filter.master_sku = query.master_sku.trim();
    if (query.seller_sku) filter.seller_sku = sellerSkuEqualsIgnoreCase(query.seller_sku);
    if (query.lot_code) filter.lot_code = query.lot_code.trim().toUpperCase();
    return this.lotModel.find(filter).sort({ received_at: 1, _id: 1 }).limit(500);
  }
}
