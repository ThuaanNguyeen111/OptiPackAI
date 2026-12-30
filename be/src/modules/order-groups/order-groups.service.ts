import { StockReservationService } from './stock-reservation.service';
import { stockKeyOf } from '../master-skus/stock-key.util';
import {
  MarketplaceSkuMapping,
  MarketplaceSkuMappingDocument,
} from '../master-skus/schemas/marketplace-sku-mapping.schema';
import {
  resolveMasterSkus,
  stockFilterFor,
} from '../master-skus/stock-key.util';
import {
  InventoryMovement,
  InventoryMovementDocument,
} from '../warehouse/schemas/inventory-movement.schema';
import { Injectable, Logger, HttpStatus, Optional } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { ClientSession, Connection, Model, Types } from 'mongoose';
import { StockLot, StockLotDocument, type PickedLots } from '../warehouse/schemas/stock-lot.schema';
import {
  MarketplaceStatusOutbox,
  MarketplaceStatusOutboxDocument,
} from '../marketplace-writeback/schemas/status-outbox.schema';
import { ActivityLog, ActivityLogDocument } from '../activity-log/schemas/activity-log.schema';
import { GROUP_STATUS_LABELS, recordActivity } from '../activity-log/activity-log.util';
import {
  enqueueStatusPush,
  writebackStatusForGroup,
} from '../marketplace-writeback/status-outbox.util';
import { notPackableStatuses, orderSyncPolicy } from '../orders/order-sync-policy';
import { StockLotLedger, averageUnitCost, fifoDateOf, netLotsInHand, takeFromLots, unitCostOf } from '../warehouse/stock-lot.ledger';
import { OrderGroup, OrderGroupDocument } from './schemas/order-group.schema';
import { GroupFulfillmentStatus } from './enums/group-fulfillment-status.enum';
import { isValidStatusTransition } from './enums/allowed-status-transitions';
import { isStorefrontPlatform, MarketplacePlatform, PLATFORM_LABELS, STOREFRONT_PLATFORMS } from '../marketplace-integration/enums/platform.enum';
// Đọc TRỰC TIẾP schema Order đã có sẵn (KHÔNG sửa file gốc) — Mongoose/
// Nest cho phép nhiều module cùng đăng ký MongooseModule.forFeature() cho
// CÙNG 1 schema/collection, đây là pattern chuẩn khi 1 module khác cần
// đọc dữ liệu của module kia mà không muốn import chéo Service (tránh
// circular dependency giữa orders/ và order-groups/).
import { Order, OrderDocument } from '../orders/schemas/order.schema';
import {
    OrderStatus,
    UNFULFILLED_ORDER_STATUSES,
} from '../orders/enums/order-status.enum';
import {
  aggregateOrderItems,
  summarizeOrderProducts,
  type OrderProductLine,
  type AggregatedOrderItemView,
  RawOrderItemForAggregation,
} from '../orders/utils/aggregate-order-items.util';
import { productsByRecipient, type RecipientProducts } from '../orders/utils/products-by-recipient.util';
import { computeRecipientKey } from '../orders/utils/consolidation-key.util';
import { summarizeRecipientNames, type RecipientNameSummary } from './utils/recipient-name.util';
import { buildConsolidationReason, type ConsolidationReason } from './utils/consolidation-reason.util';
import {
  ProductMaster,
  ProductMasterDocument,
} from '../product-master/schemas/product-master.schema';
import { AppException } from '../../common/exceptions/app-exception';
import { ORD_GROUP_ERROR_CODES } from './order-groups.errors';
import {
  PackableItem,
  PickableItem,
  PickedBinStock,
  OrderGroupForPackaging,
  OrderGroupForPicking,
} from '../../common/interfaces/packaging.interface';
// Đọc TRỰC TIẾP schema SkuBinAssignment (module warehouse/) — cùng
// pattern cross-module đã áp dụng cho Order/ProductMaster ở trên.
import {
  SkuBinAssignment,
  SkuBinAssignmentDocument,
} from '../warehouse/schemas/sku-bin-assignment.schema';
import { PickEvent, PickEventDocument } from './schemas/pick-event.schema';
import { BinLocation, BinLocationDocument } from '../warehouse/schemas/bin-location.schema';
import { NotificationsService } from '../notifications/notifications.service';
import { NotificationType } from '../notifications/enums/notification-type.enum';
import { UserRole } from '../../common/enums/user-role.enum';
import { User, UserDocument } from '../users/schemas/user.schema';
import { addBusinessHours } from './utils/add-business-hours.util';
import { groupIdSuffixFilters } from './utils/group-id-search.util';
import { assertPickerOwnsGroup } from './utils/picker-access.util';
import { groupCodeLabel, parseGroupCode } from './utils/group-code.util';
import { expressPackDueSoon, expressPackOverdue } from './utils/express-overdue.util';
import { EXPRESS_PACK_OVERDUE_CANCEL_REASON, EXPRESS_TIMEOUT_CANCEL_REASON, applyShortAllowance } from './utils/express-shortage';
import { PICKING_WORKLOAD_STATUSES, StaffAssignmentService } from './staff-assignment.service';
// Đọc TRỰC TIẾP schema PackingPlan (module packing/) — cùng pattern cross-module
// đã dùng cho Order/ProductMaster/SkuBinAssignment ở trên, tránh vòng lặp import
// PackingModule <-> OrderGroupsModule. Chỉ dùng để vô hiệu kế hoạch khi đơn bị hủy.
import { PackingPlan, PackingPlanDocument } from '../packing/schemas/packing-plan.schema';
import { groupCodeFragment } from '../orders/utils/order-search.util';
import { packableItemOf } from '../product-master/packable-item.util';

/**
 * ===================================================================
 * order-groups.service.ts — KHÔNG sửa orders.service.ts
 * ===================================================================
 * Đọc dữ liệu từ collection `orders` đã có (READ-ONLY, không ghi đè
 * field nào của luồng sync Lazada đang chạy) — CHỈ ghi vào field
 * `consolidated_group_id` cho những đơn đang là `null` (đơn lẻ chưa
 * từng có sibling để gộp), vì field này BẢN THÂN NÓ đã được thiết kế
 * sẵn với đúng mục đích này (xem comment gốc trong order.schema.ts:
 * "khi Package 4 cần thuộc tính riêng cho gói hàng, đó là lúc tách
 * collection riêng"). Đây là ghi DỮ LIỆU vào 1 field vốn luôn null và
 * không được bất kỳ logic HIỆN CÓ nào đọc/dùng tới — KHÔNG phải sửa
 * behavior của syncLazadaOrders()/tryConsolidate() đang chạy.
 * ===================================================================
 */
/**
 * Số đơn trong 1 nhóm đơn theo trạng thái, trả kèm danh sách/chi tiết
 * nhóm đơn để FE phân biệt nhóm bình thường / hủy một phần / hủy hết.
 * - activeOrderCount: đơn còn phải xử lý — dùng ĐÚNG quy tắc của Picking List và gợi ý
 *   đóng gói (status KHÔNG thuộc notPackableStatuses()).
 * - canceledOrderCount: đơn có status `canceled`.
 * Đơn sự cố vận chuyển (lost, damaged_by_3pl, failed...) không thuộc 2 nhóm trên:
 * orderCount − activeOrderCount − canceledOrderCount = số đơn sự cố.
 */
export interface GroupOrderCounts {
  activeOrderCount: number;
  canceledOrderCount: number;
  /**
   * Tên người nhận của các đơn CÒN HIỆU LỰC (đã gộp trùng theo cách viết,
   * không gồm tên bị che). Optional vì vài chỗ dựng counts tay (test, nhóm không có đơn).
   */
  recipientNames?: string[];
  recipientNamesDiffer?: boolean;
  hasMaskedRecipientName?: boolean;
  /** Lý do gộp (trường trùng giữa các đơn còn hiệu lực); null khi < 2 đơn hiệu lực. */
  consolidation?: ConsolidationReason | null;
  /** 23/12/2026 — sản phẩm của các đơn còn hiệu lực (trang Giao hàng). */
  products?: OrderProductLine[];
  /** 24/12/2026 — sản phẩm chia theo tên người nhận, kèm sàn từng người đặt. */
  recipientProducts?: RecipientProducts[];
}

/** Một đơn trong nhóm — trả kèm chi tiết nhóm đơn. */
export interface GroupOrderView {
  id: string;
  platform: string;
  platformOrderId: string;
  /** Mã đơn hiển thị (VD KA-MXWVZTAI); sàn không có thì dùng platformOrderId. */
  platformOrderNumber: string | null;
  status: string;
  recipient: { fullName: string; phone: string; addressLine1: string; addressLine2: string | null; city: string };
  items: AggregatedOrderItemView[];
  createdAt: Date | null;
}


/** Trạng thái nhóm còn GIỮ CHỖ tồn kho (chưa lấy xong) → mới tính lại thiếu hàng. */
const SHORTAGE_RECHECK_STATUSES: GroupFulfillmentStatus[] = [
  GroupFulfillmentStatus.AWAITING_PACKAGING,
  GroupFulfillmentStatus.PICKING,
  GroupFulfillmentStatus.PARTIAL_NEEDS_REVIEW,
];
/** Số nhóm thiếu hàng tối đa tính lại mỗi lượt. */
const SHORTAGE_RECHECK_BATCH = 50;

// Chức năng: Kiểm tra SKU đã có hồ sơ đóng gói đủ số đo để tính kế hoạch chưa.
/** Hồ sơ đóng gói đủ để tính kế hoạch (cùng điều kiện BE-1 trong mapSkuQuantitiesToPackableItems). */
function isPackagingProfileReady(
  product:
    | {
        packaging_profile_status?: string;
        is_fragile?: boolean;
        model_id?: unknown;
        dimension?: {
          package_length_cm?: number;
          package_width_cm?: number;
          package_height_cm?: number;
          package_weight_kg?: number;
        } | null;
      }
    | undefined,
): boolean {
  const d = product?.dimension;
  return (
    product?.packaging_profile_status === 'ready' &&
    product.is_fragile !== undefined &&
    // Thiếu mô hình 3D cũng chặn (migrate đã gắn cho mọi SKU cũ; reason missing_model).
    product.model_id != null &&
    d?.package_length_cm !== undefined &&
    d.package_width_cm !== undefined &&
    d.package_height_cm !== undefined &&
    d.package_weight_kg !== undefined
  );
}

/**
 * Đơn GIAO HỎA TỐC (AURELLE): giờ hẹn khách = giờ đặt + 3 giờ (`promised_delivery_at`
 * do website tính). Kho phải đóng gói xong trước giờ đặt + 1 giờ = giờ hẹn − 2 giờ (2 giờ còn lại
 * cho tài xế Ahamove). Nhóm tạo ra: ưu tiên hỏa tốc, chỉ giao qua Ahamove.
 */
const EXPRESS_DELIVERY_WINDOW_MS = 2 * 60 * 60 * 1000;

/**
 * Hỏa tốc website: quá 4 GIỜ kể từ lúc khách đặt mà chưa bàn giao (chưa tạo vận đơn) thì
 * không cho giao nữa — cron SLA tự hủy nhóm đã đóng gói, tạo vận đơn bị chặn. Giờ đặt = giờ hẹn giao − 3 giờ
 * (`promised_delivery_at` website tính = giờ đặt + 3 giờ) → mốc = giờ hẹn giao + 1 giờ.
 */
const EXPRESS_HANDOVER_AFTER_PROMISE_MS = 60 * 60 * 1000;

// Chức năng: Hỏa tốc: tính mốc cuối được bàn giao hãng = giờ hẹn giao + 1 giờ (tức 4 giờ sau lúc đặt).
export function expressHandoverCutoff(deliveryDeadline: Date): Date {
  return new Date(deliveryDeadline.getTime() + EXPRESS_HANDOVER_AFTER_PROMISE_MS);
}

// Chức năng: Hỏa tốc: tạo các trường của nhóm từ đơn (ưu tiên express, hạn giao, hạn đóng gói = hạn giao − 2 giờ).
export function expressGroupFields(order: { delivery_option?: string | null; promised_delivery_at?: Date | null }): Record<string, unknown> {
  if (order.delivery_option !== 'express' || !order.promised_delivery_at) return {};
  return {
    order_priority: 'express',
    requires_express_carrier: true,
    delivery_deadline: order.promised_delivery_at,
    packaging_deadline: new Date(order.promised_delivery_at.getTime() - EXPRESS_DELIVERY_WINDOW_MS),
    is_overdue: false,
  };
}

/**
 * Nhóm hỏa tốc CÒN PHẢI XỬ LÝ (chưa giao xong / chưa hủy) được ghim lên ĐẦU danh sách
 * nhóm đơn (mọi màn chờ: lấy hàng, đóng gói, tạo vận đơn, đang giao).
 */
export const EXPRESS_PINNED_EXCLUDED_STATUSES: GroupFulfillmentStatus[] = [
  GroupFulfillmentStatus.DELIVERED,
  GroupFulfillmentStatus.RETURNING,
  GroupFulfillmentStatus.RETURNED,
  GroupFulfillmentStatus.CANCELED,
];

/** Hàng hỏng chưa giải quyết của một nhóm: mọi lần báo từ lần "lấy xong" gần nhất. */
interface OpenDamage {
  groupId: string;
  /** Lần báo gần nhất / đầu tiên. */
  at: Date;
  firstAt: Date;
  reports: { summary: string; at: Date; actorId: string | null; photoUrls: string[] }[];
}

/** Một lần báo trong một sự cố hàng hỏng. */
export interface IncidentReport {
  detail: string;
  reporterName: string | null;
  at: Date;
  photoUrls: string[];
}

/** Một sự cố lấy hàng chưa giải quyết (cảnh báo ở trang Đơn hàng, danh sách ở trang Sự cố). */
export interface OpenIncident {
  groupId: string;
  groupCode: string | null;
  kind: 'missing' | 'damaged';
  /** Bước nhóm đơn đang ở (mã trạng thái) và nhãn tiếng Việt. */
  step: string;
  stepLabel: string;
  /** Người đang giữ bước (nhân viên lấy hàng được giao); null = chưa giao ai. */
  assigneeId: string | null;
  assigneeName: string | null;
  assigneeRole: 'picker';
  /** Ai cần hành động tiếp: nhân viên đóng gói / Admin quyết định, hay nhân viên lấy hàng lấy món thay. */
  waitingOn: 'packaging_or_admin' | 'picker';
  detail: string;
  note: string | null;
  reporterName: string | null;
  reportedAt: Date | null;
  /** Ảnh của MỌI lần báo (tối đa 9). */
  photoUrls: string[];
  /** Hàng hỏng: từng lần báo trong sự cố (báo thêm món vẫn nằm chung một sự cố). Thiếu hàng: rỗng. */
  reports: IncidentReport[];
  /** Thời điểm lần báo đầu tiên của sự cố (mốc bắt đầu lịch sử xử lý). */
  startedAt: Date | null;
}

/**
 * Các bước mà nhóm PHẢI còn ít nhất 1 đơn fulfill được. Hết đơn thì nhóm phải sang
 * `canceled` (xem cancelGroupsWithoutActiveOrders). PACKED chỉ hủy được khi đã vào phiên đóng
 * (kiện chuyển "phải tháo"); không có phiên thì cancelIfAllOrdersUnfulfillable tự bỏ qua.
 */
export const GROUP_STATUSES_NEEDING_ACTIVE_ORDERS: GroupFulfillmentStatus[] = [
  GroupFulfillmentStatus.AWAITING_PACKAGING,
  GroupFulfillmentStatus.PICKING,
  GroupFulfillmentStatus.PARTIAL_NEEDS_REVIEW,
  GroupFulfillmentStatus.PICKED,
  GroupFulfillmentStatus.PENDING_APPROVAL,
  GroupFulfillmentStatus.APPROVED_FOR_PACKING,
  GroupFulfillmentStatus.PACKED,
];

/** Hàng của nhóm đã rời kho. */
const LEFT_WAREHOUSE_GROUP_STATUSES: GroupFulfillmentStatus[] = [
  GroupFulfillmentStatus.SHIPPED,
  GroupFulfillmentStatus.DELIVERED,
  GroupFulfillmentStatus.RETURNING,
  GroupFulfillmentStatus.RETURNED,
];

@Injectable()
export class OrderGroupsService {
  private readonly logger = new Logger(OrderGroupsService.name);

  constructor(
    @InjectModel(OrderGroup.name)
    private readonly orderGroupModel: Model<OrderGroupDocument>,
    @InjectModel(Order.name)
    private readonly orderModel: Model<OrderDocument>,
    @InjectModel(ProductMaster.name)
    private readonly productMasterModel: Model<ProductMasterDocument>,
    @InjectModel(SkuBinAssignment.name)
    private readonly skuBinAssignmentModel: Model<SkuBinAssignmentDocument>,
    @InjectModel(PickEvent.name)
    private readonly pickEventModel: Model<PickEventDocument>,
    @InjectModel(User.name)
    private readonly userModel: Model<UserDocument>,
    // Nhả giữ chỗ đóng gói khi 1 nhóm tự động
    // hủy (cancelIfAllOrdersUnfulfillable()). Xem comment ở order-groups.module.ts
    // giải thích lý do đăng ký trực tiếp schema thay vì import PackagingModule.
    @InjectModel(PackingPlan.name)
    private readonly packingPlanModel: Model<PackingPlanDocument>,
    private readonly notificationsService: NotificationsService,
    // Cần gọi
    // autoAssign() NGAY LÚC TẠO GROUP (xem prepareForPicking() bên
    // dưới). Không có circular dependency: StaffAssignmentService chỉ
    // phụ thuộc trực tiếp 2 Mongoose model, KHÔNG phụ thuộc ngược lại
    // OrderGroupsService — đã kiểm tra trước khi thêm dòng này.
    private readonly staffAssignmentService: StaffAssignmentService,
    // transaction cho trừ tồn + ghi pick_event.
    @InjectConnection() private readonly connection: Connection,
    // pick-item ghi sổ cái biến động kho
    @InjectModel(InventoryMovement.name)
    private readonly inventoryMovementModel: Model<InventoryMovementDocument>,
    // K4b — tra SKU sàn -> SKU nội bộ khi trừ tồn
    @InjectModel(MarketplaceSkuMapping.name)
    private readonly mappingModel: Model<MarketplaceSkuMappingDocument>,
    // K5 — giữ chỗ tồn kho chống bán lố
    private readonly stockReservationService: StockReservationService,
    // Mã ô cho thông báo trả hàng về kệ
    @InjectModel(BinLocation.name)
    private readonly binLocationModel: Model<BinLocationDocument>,
    // Lô hàng: lấy hàng trừ lô có ngày nhập CŨ NHẤT trước (FIFO).
    // @Optional: unit test cũ không đăng ký model → sổ lô no-op, hành vi như trước.
    @Optional() @InjectModel(StockLot.name)
    stockLotModel?: Model<StockLotDocument>,
    // Hàng đợi ghi ngược trạng thái lên sàn (AURELLE). @Optional: spec cũ không cần.
    @Optional() @InjectModel(MarketplaceStatusOutbox.name)
    private readonly statusOutboxModel?: Model<MarketplaceStatusOutboxDocument>,
    // Sổ hoạt động: lịch sử đổi trạng thái nhóm đơn, hủy đơn, quyết định thiếu hàng.
    @Optional() @InjectModel(ActivityLog.name)
    private readonly activityLogModel?: Model<ActivityLogDocument>,
  ) {
    this.lots = new StockLotLedger(stockLotModel);
  }

  private readonly lots: StockLotLedger;

  // Chức năng: Chọn ô để trừ khi nhân viên không chỉ định ô: ô đủ hàng có lô nhập cũ nhất (FIFO).
  /**
   * FIFO giữa các ô: khi nhân viên không chỉ định ô, chọn dòng tồn đủ
   * hàng có LÔ CŨ NHẤT (ngày nhập). Chưa bật sổ lô → null (giữ cách cũ).
   */
  async pickFifoAssignmentId(
    filter: Record<string, unknown>,
    quantity: number,
    session: ClientSession,
  ): Promise<Types.ObjectId | null> {
    if (!this.lots.enabled) return null;
    const candidates = await this.skuBinAssignmentModel
      .find({ ...filter, quantity_on_hand: { $gte: quantity } })
      .select('_id created_at')
      .session(session)
      .lean();
    if (candidates.length === 0) return null;
    const oldest = await this.lots.oldestLots(candidates.map((c) => c._id));
    candidates.sort((x, y) => fifoDateOf(x, oldest) - fifoDateOf(y, oldest) || x._id.toString().localeCompare(y._id.toString()));
    return candidates[0]?._id ?? null;
  }

  // Chức năng: Đảm bảo đơn có nhóm đơn: tạo nhóm 1 đơn hoặc trỏ đúng nhóm đã gom; gọi nhiều lần không tạo trùng.
  /**
   * Đảm bảo 1 order có group thật sự tồn tại trong `order_groups` —
   * "group-of-1" cho đơn chưa từng gộp, hoặc trỏ đúng group đã có nếu
   * `tryConsolidate()` (orders.service.ts, không đụng) đã gán trước đó.
   * Idempotent — gọi nhiều lần cho cùng 1 order không tạo trùng group.
   */
  async getOrCreateGroupForOrder(
    order: OrderDocument,
  ): Promise<OrderGroupDocument> {
    const group = await this.resolveGroupForOrder(order);
    // Mỗi lần đồng bộ chạm tới nhóm (đơn mới, đơn đổi trạng thái như
    // canceled, đơn gộp đến muộn, đơn thay thế EXC-) -> tính lại bản lưu sẵn số đơn.
    await this.refreshOrderCounts(group._id);
    return group;
  }

  // Chức năng: Tìm nhóm đã gán cho đơn (đếm lại số đơn) hoặc tạo nhóm mới cho đơn; phần lõi của getOrCreateGroupForOrder.
  private async resolveGroupForOrder(
    order: OrderDocument,
  ): Promise<OrderGroupDocument> {
    if (order.consolidated_group_id) {
      const existing = await this.orderGroupModel.findById(
        order.consolidated_group_id,
      );
      if (existing) {
        // TỰ CHỮA order_count — quan trọng vì tryConsolidate()
        // (orders.service.ts, KHÔNG đụng) có thể gán THÊM 1 đơn vào
        // group này SAU KHI group đã được tạo (sibling đến muộn), mà
        // tryConsolidate() KHÔNG biết gì về collection order_groups để
        // tự cập nhật đếm lại. Đếm lại TRỰC TIẾP từ nguồn sự thật
        // (collection orders) mỗi lần group được chạm tới — rẻ (1 lần
        // count, không phải mỗi request) và luôn đúng, không cần đồng
        // bộ thủ công 2 chiều giữa 2 collection.
        const actualCount = await this.orderModel.countDocuments({
          consolidated_group_id: existing._id,
        });
        if (actualCount !== existing.order_count) {
          const grew = actualCount > existing.order_count;
          // 23/12/2026 (AOFP-787) — kho đang lấy hàng cho nhóm này: đơn vào sau cũng phải báo website
          // "đang chuẩn bị hàng" để khóa nút hủy của khách. Xếp TRƯỚC khi lưu số đơn: lỗi thì lượt đồng bộ sau làm lại.
          if (grew && existing.last_picked_at && isStorefrontPlatform(order.platform)) {
            await enqueueStatusPush(this.statusOutboxModel, {
              orderGroupId: existing._id,
              orderId: order._id,
              status: 'processing',
              discriminator: 'first_pick',
            });
          }
          existing.order_count = actualCount;
          await existing.save();
          // K5 — có đơn gộp đến muộn -> nhu cầu hàng tăng -> giữ chỗ lại.
          await this.reconcileReservation(existing._id.toString());
          // Đơn đến muộn mang TÊN KHÁC → báo kho/điều phối kiểm tra.
          if (grew) await this.warnIfRecipientNamesDiffer(existing, order.platform_order_id);
        }
        return existing;
      }
      // consolidated_group_id có giá trị nhưng chưa có document group
      // tương ứng (trường hợp đơn được sync TRƯỚC KHI module này tồn
      // tại) — tạo group mới nhưng TÁI SỬ DỤNG đúng _id đã có sẵn trên
      // order, không sinh id mới, không cần ghi lại field trên Order.
      return this.prepareForPicking(
        await this.orderGroupModel.create({
          ...expressGroupFields(order),
          _id: order.consolidated_group_id,
          platform: order.platform,
          shop_id: order.shop_id,
          order_count: 1,
          // Order schema hiện KHÔNG có field shop_name (chỉ có shop_id
          // dạng string) — dùng tạm shop_id làm snapshot. Khi module
          // marketplace-integration bổ sung tên shop hiển thị được (việc
          // của tương lai, không thuộc phạm vi lượt này), cập nhật lại
          // dòng này để lấy tên thật thay vì id.
          shop_name_snapshot: order.shop_id,
          // Tính 1 LẦN lúc tạo, xem
          // consolidation-key.util.ts giải thích vì sao KHÔNG kèm platform.
          recipient_key: computeRecipientKey(
            order.recipient.full_name,
            order.recipient.phone,
            order.recipient.address_line1,
            order.recipient.city,
          ),
        }),
      );
    }

    // Đơn chưa từng có group (chưa gộp với ai) — tạo group-of-1 mới,
    // rồi ghi NGƯỢC id đó vào field consolidated_group_id vốn đang null.
    const newGroup = await this.orderGroupModel.create({
      ...expressGroupFields(order),
      platform: order.platform,
      shop_id: order.shop_id,
      order_count: 1,
      shop_name_snapshot: order.shop_id,
      recipient_key: computeRecipientKey(
        order.recipient.full_name,
        order.recipient.phone,
        order.recipient.address_line1,
        order.recipient.city,
      ),
    });
    // Chỉ gán khi đơn còn chưa có nhóm. Lượt khác vừa gán → bỏ nhóm vừa tạo (chưa ai
    // dùng) rồi dùng nhóm của lượt kia; không để lại nhóm rỗng.
    const assigned = await this.orderModel.updateOne(
      { _id: order._id, consolidated_group_id: null },
      { $set: { consolidated_group_id: newGroup._id } },
    );
    if (assigned.matchedCount === 0) {
      await this.orderGroupModel.deleteOne({ _id: newGroup._id });
      const fresh = await this.orderModel.findById(order._id);
      if (!fresh?.consolidated_group_id) throw new Error(`Đơn ${String(order._id)} không còn để gán nhóm.`);
      return this.resolveGroupForOrder(fresh);
    }
    return this.prepareForPicking(newGroup);
  }


  // Chức năng: Nhóm mới tạo: tự giao người lấy hàng ít việc nhất + giữ chỗ tồn kho; nhóm vẫn ở Chờ lấy hàng.
  /**
   * Ngay sau khi tạo nhóm: gán 1 Warehouse Staff rảnh nhất + giữ chỗ tồn. Nhóm ĐỂ NGUYÊN
   * `awaiting_packaging` —: nhân viên bấm «Bắt đầu lấy hàng» (POST
   * .../fulfillment/start-pick) mới sang `picking`, không còn tự chuyển lúc tạo.
   *
   * Best-effort, ngoài mọi transaction: gán người lỗi (VD chưa có Warehouse Staff active)
   * thì nhóm VẪN được tạo, chỉ log — Admin gán tay qua POST .../assign hoặc cron gán lại.
   */
  async prepareForPicking(
    group: OrderGroupDocument,
  ): Promise<OrderGroupDocument> {
    try {
      if (!group.assigned_staff_id) await this.staffAssignmentService.autoAssign(group._id.toString());
    } catch (error) {
      this.logger.warn(
        `Auto-assign Warehouse Staff thất bại ngay lúc tạo group ${group._id.toString()} — cần gán tay qua POST .../assign.`,
        error,
      );
    }

    // K5 — giữ chỗ tồn NGAY khi tạo nhóm đơn; thiếu thì gắn cờ từ đầu. Best-effort:
    // lỗi giữ chỗ KHÔNG được chặn luồng đồng bộ đơn hàng.
    await this.reconcileReservation(group._id.toString());
    return (await this.orderGroupModel.findById(group._id)) ?? group;
  }

  // Chức năng: Cron: nhóm Chờ lấy hàng chưa có người lấy → giao lại người; nhóm đã hủy hết đơn → hủy nhóm.
  /**
   * Lưới an toàn cho nhóm `awaiting_packaging` chưa có người lấy (gán lúc tạo bị lỗi): cron
   * backfill gọi hàm này — nhóm còn đơn hợp lệ thì gán lại người, hủy hết thì đi đường hủy
   * tự động. Trả số nhóm đã gán được người.
   */
  async assignUnassignedAwaitingGroups(olderThanMs = 5 * 60 * 1000, limit = 50): Promise<number> {
    const stuck = await this.orderGroupModel
      .find({
        fulfillment_status: GroupFulfillmentStatus.AWAITING_PACKAGING,
        assigned_staff_id: null,
        updated_at: { $lt: new Date(Date.now() - olderThanMs) },
      })
      .sort({ updated_at: 1 })
      .limit(limit);
    let assigned = 0;
    for (const group of stuck) {
      const id = group._id.toString();
      try {
        const active = await this.orderModel.countDocuments({
          consolidated_group_id: group._id,
          status: { $nin: notPackableStatuses() },
        });
        if (active === 0) {
          await this.cancelIfAllOrdersUnfulfillable(id);
          continue;
        }
        const after = await this.prepareForPicking(group);
        if (after.assigned_staff_id) assigned += 1;
      } catch (error) {
        this.logger.error(`Gán người cho nhóm chờ lấy ${id} thất bại.`, error);
      }
    }
    return assigned;
  }

  // Chức năng: Danh sách món cần đóng gói theo số ĐẶT, kèm số đo từ hồ sơ SKU (đầu vào cho AI đóng gói).
  /**
   * Hợp đồng INPUT cho thành viên làm AI Packaging (xem
   * common/interfaces/packaging.interface.ts). Áp dụng Rule #16
   * (CLAUDE.md, Database Design Standards) — 1 query `$in` DUY NHẤT
   * cho product_master, KHÔNG loop query riêng từng SKU (N+1).
   */
  async getPackableItemsForGroup(
    groupId: string,
  ): Promise<OrderGroupForPackaging> {
    const group = await this.loadGroupOrThrow(groupId);
    const skuQuantities = await this.getOrderedSkuQuantities(group);

    // 1 query $in duy nhất — Rule #16, tránh N+1
    const items = await this.mapSkuQuantitiesToPackableItems(
      group.platform,
      group.shop_id,
      groupId,
      skuQuantities,
    );

    return { order_group_id: groupId, items };
  }

  // Chức năng: Danh sách món cần đóng gói theo số ĐÃ QUÉT thật trong lượt lấy hiện tại (món không lấy được bị loại).
  /**
   * Gợi ý đóng
   * gói giờ PHẢI tính theo số lượng THẬT ĐÃ QUÉT (`pick_events`), KHÔNG
   * phải số lượng ĐẶT ban đầu (`getPackableItemsForGroup()` ở trên,
   * vẫn giữ nguyên — dùng cho Picking, KHÔNG đổi). Lý do nghiệp vụ
   * (đã thống nhất khi thiết kế): nếu Warehouse Staff báo thiếu hàng và
   * Packaging Staff/Admin duyệt tiếp với phần có sẵn (partial), gợi ý
   * đóng gói tính theo số lượng ĐẶT sẽ ra thùng TO HƠN THỰC TẾ CẦN —
   * sai logic, lãng phí vật liệu. SKU nào có 0 lần quét (report-missing
   * toàn bộ, không lấy được chút nào) → LOẠI HẲN khỏi gợi ý, không có
   * gì để đóng gói cho SKU đó.
   *
   * Chỉ cộng pick_events của LƯỢT LẤY HIỆN TẠI
   * (`pick_round`) — lấy lại sau decide-partial(false) không bị đếm gấp đôi.
   */
  async getActuallyPickedItemsForGroup(
    groupId: string,
  ): Promise<OrderGroupForPackaging> {
    const group = await this.loadGroupOrThrow(groupId);
    const skuQuantities = await this.getPickedSkuQuantities(group);

    if (skuQuantities.size === 0) {
      throw new AppException(
        ORD_GROUP_ERROR_CODES.NO_PICK_EVENTS,
        `Group "${groupId}" chưa có lần quét lấy hàng nào trong lượt hiện tại — không thể tính gợi ý đóng gói.`,
        HttpStatus.CONFLICT,
        { groupId, pickRound: group.pick_round },
      );
    }

    const items = await this.mapSkuQuantitiesToPackableItems(
      group.platform,
      group.shop_id,
      groupId,
      skuQuantities,
    );

    return { order_group_id: groupId, items };
  }

  // Chức năng: Chia số món đã quét về từng đơn trong nhóm (đơn đặt trước được ưu tiên, không vượt số đặt) để mỗi đơn 1 kiện.
  /**
   * MỖI ĐƠN MỘT KIỆN: chia số lượng đã quét
   * (lượt hiện tại) về từng đơn nguồn còn đóng gói được, theo thứ tự đơn
   * tạo trước được ưu tiên, mỗi đơn không vượt số đặt của chính nó. Đơn
   * không nhận được món nào (thiếu hàng, đã duyệt partial) bị bỏ qua.
   * Vẫn đi qua mapSkuQuantitiesToPackableItems() → giữ kiểm tra hồ sơ
   * đóng gói `ready` của BE-1.
   */
  async allocatePickedItemsToOrders(
    groupId: string,
    /** AOFP-763 — 'ordered' = chia theo số ĐẶT (ước tính trước khi lấy hàng xong); mặc định theo số đã quét. */
    source: 'picked' | 'ordered' = 'picked',
  ): Promise<
    {
      order_id: string;
      platform_order_id: string;
      recipient_name: string | null;
      recipient_phone: string | null;
      /** Khóa gộp của đơn: đơn website cùng khóa và cùng người nhận được đóng chung kiện. */
      consolidation_key: string | null;
      items: PackableItem[];
    }[]
  > {
    const group = await this.loadGroupOrThrow(groupId);
    const remaining = source === 'ordered' ? await this.getOrderedSkuQuantities(group) : await this.getPickedSkuQuantities(group);
    if (source === 'picked' && remaining.size === 0) {
      throw new AppException(
        ORD_GROUP_ERROR_CODES.NO_PICK_EVENTS,
        `Group "${groupId}" chưa có lần quét lấy hàng nào trong lượt hiện tại — không thể tính gợi ý đóng gói.`,
        HttpStatus.CONFLICT,
        { groupId, pickRound: group.pick_round },
      );
    }

    const orders = await this.orderModel
      .find({
        consolidated_group_id: group._id,
        status: { $nin: notPackableStatuses() },
      })
      .select('_id platform_order_id items created_at recipient.full_name recipient.phone consolidation_key')
      .sort({ created_at: 1, _id: 1 })
      .lean();

    const allocations: {
      order_id: string;
      platform_order_id: string;
      recipient_name: string | null;
      recipient_phone: string | null;
      consolidation_key: string | null;
      items: PackableItem[];
    }[] = [];
    for (const order of orders) {
      const orderQuantities = new Map<string, number>();
      for (const item of aggregateOrderItems(
        order.items.filter((i) => i.status !== OrderStatus.CANCELED),
      )) {
        orderQuantities.set(item.sku, (orderQuantities.get(item.sku) ?? 0) + item.quantity);
      }

      const allocated = new Map<string, number>();
      for (const [sku, ordered] of orderQuantities) {
        const available = remaining.get(sku) ?? 0;
        const take = Math.min(ordered, available);
        if (take > 0) {
          allocated.set(sku, take);
          remaining.set(sku, available - take);
        }
      }
      if (allocated.size === 0) continue;

      allocations.push({
        order_id: order._id.toString(),
        platform_order_id: order.platform_order_id,
        recipient_name: (order.recipient as { full_name?: string } | undefined)?.full_name ?? null,
        recipient_phone: (order.recipient as { phone?: string } | undefined)?.phone ?? null,
        consolidation_key: order.consolidation_key,
        items: await this.mapSkuQuantitiesToPackableItems(
          group.platform,
          group.shop_id,
          groupId,
          allocated,
        ),
      });
    }

    if (allocations.length === 0) {
      throw new AppException(
        ORD_GROUP_ERROR_CODES.ALL_ORDERS_CANCELED,
        `Không còn đơn nào trong group "${groupId}" nhận được hàng đã lấy — không có gì để đóng gói.`,
        HttpStatus.CONFLICT,
        { groupId },
      );
    }
    return allocations;
  }

  // Chức năng: Đọc nhóm đơn theo id; id sai hoặc không có thì báo lỗi.
  async loadGroupOrThrow(groupId: string): Promise<OrderGroupDocument> {
    if (!Types.ObjectId.isValid(groupId)) {
      throw new AppException(
        ORD_GROUP_ERROR_CODES.INVALID_GROUP_ID,
        'Mã không hợp lệ.',
        HttpStatus.BAD_REQUEST,
        { groupId },
      );
    }

    const group = await this.orderGroupModel.findById(groupId);
    if (!group) {
      throw new AppException(
        ORD_GROUP_ERROR_CODES.GROUP_NOT_FOUND,
        `Không tìm thấy order group với id "${groupId}".`,
        HttpStatus.NOT_FOUND,
        { groupId },
      );
    }
    return group;
  }

  // Chức năng: Tính số lượng ĐẶT theo SKU của các đơn còn hiệu lực trong nhóm (dùng khi quét / hoàn tất lấy hàng).
  /**
   * Số lượng ĐẶT theo SKU của các đơn còn đóng gói được trong group —
   * KHÔNG tra Product Master (lấy hàng không cần hồ sơ đóng gói).
   * Tách ra để pickItem/confirmPicked dùng lại.
   */
  async getOrderedSkuQuantities(
    group: OrderGroupDocument,
  ): Promise<Map<string, number>> {
    // .lean() (Rule #12) — chỉ đọc để tính toán, không cần Document đầy đủ.
    // Lọc bỏ đơn KHÔNG THỂ ĐÓNG GÓI: CANCELED và LOST/DAMAGED_BY_3PL/PACKAGE_SCRAPPED...
    // (xem notPackableStatuses()) — hàng đã hủy / báo sự cố thì không
    // còn gì để đóng gói/đi lấy. Ảnh hưởng
    // CẢ Packaging lẫn Picking List (warehouse.service.ts tái dùng
    // đúng hàm này).
    const orders = await this.orderModel
      .find({
        consolidated_group_id: group._id,
        status: { $nin: notPackableStatuses() },
      })
      .select('items platform shop_id') // Rule #13 — chỉ lấy field cần
      .lean();

    // Case biên: TOÀN BỘ đơn trong group đã bị hủy (group từng có nhiều
    // đơn, tất cả lần lượt bị hủy sau khi đã gộp) — không được âm thầm
    // trả về items rỗng (dễ bị hiểu nhầm là "group hợp lệ nhưng 0 SKU"),
    // phải báo lỗi nghiệp vụ rõ ràng để FE/nhân viên biết group này không
    // còn gì để xử lý.
    if (orders.length === 0) {
      throw new AppException(
        ORD_GROUP_ERROR_CODES.ALL_ORDERS_CANCELED,
        `Toàn bộ đơn hàng trong group "${group._id.toString()}" đã bị hủy — không còn sản phẩm nào để đóng gói/lấy hàng.`,
        HttpStatus.CONFLICT,
        { groupId: group._id.toString() },
      );
    }

    // Lọc thêm ở TẦNG ITEM (BE-1): đơn vẫn còn hiệu lực nhưng từng
    // order_item_id có thể bị hủy riêng lẻ (Lazada trả status theo từng
    // đơn vị) — bộ lọc status ở query trên chỉ loại được cả đơn.
    const allRawItems: RawOrderItemForAggregation[] = orders
      .flatMap((o) => o.items)
      .filter((item) => item.status !== OrderStatus.CANCELED);
    const quantities = new Map<string, number>();
    for (const item of aggregateOrderItems(allRawItems)) {
      quantities.set(item.sku, (quantities.get(item.sku) ?? 0) + item.quantity);
    }
    return quantities;
  }

  // Chức năng: Tính tổng đã quét theo SKU trong lượt lấy hàng hiện tại của nhóm.
  /** Tổng đã quét theo SKU trong LƯỢT LẤY HIỆN TẠI của group. */
  async getPickedSkuQuantities(
    group: OrderGroupDocument,
    sku?: string,
  ): Promise<Map<string, number>> {
    const round = group.pick_round;
    const events = await this.pickEventModel
      .find({
        order_group_id: group._id,
        ...this.roundFilter(round),
        ...(sku !== undefined && { seller_sku: sku }),
      })
      .select('seller_sku scanned_quantity')
      .lean();

    const quantities = new Map<string, number>();
    for (const event of events) {
      quantities.set(event.seller_sku, (quantities.get(event.seller_sku) ?? 0) + event.scanned_quantity);
    }
    return quantities;
  }

  // Chức năng: Tồn ô trước / sau khi lấy của từng SKU trong lượt lấy hiện tại.
  /**
   * 23/12/2026 — trang Lấy hàng hiện "tồn ô trước khi lấy → sau khi lấy" cả khi đã lấy xong / tải lại trang / quét
   * bằng điện thoại. Mỗi lượt quét đã lưu tồn còn lại của ô (`remaining_stock_after`), nên tồn trước của ô =
   * tồn sau + số lấy của lượt quét ĐẦU ở ô đó; tồn sau = của lượt quét CUỐI. Event cũ không có ô → bỏ qua.
   */
  private async getPickedBinStocks(group: OrderGroupDocument): Promise<Map<string, PickedBinStock[]>> {
    const events = await this.pickEventModel
      .find({ order_group_id: group._id, ...this.roundFilter(group.pick_round) })
      .select('seller_sku scanned_quantity remaining_stock_after bin_location_id kind restocked_at created_at')
      .lean();
    const scans = events
      .filter((e) => ((e.kind as string | undefined) ?? 'scan') === 'scan' && e.bin_location_id && !e.restocked_at && e.scanned_quantity > 0)
      .sort((a, b) => (a.created_at?.getTime() ?? 0) - (b.created_at?.getTime() ?? 0));
    const result = new Map<string, PickedBinStock[]>();
    for (const e of scans) {
      const binId = String(e.bin_location_id);
      const list = result.get(e.seller_sku) ?? [];
      const same = list.find((b) => b.bin_location_id === binId);
      if (same) {
        same.quantity += e.scanned_quantity;
        same.stock_after = e.remaining_stock_after;
      } else {
        list.push({
          bin_location_id: binId,
          quantity: e.scanned_quantity,
          stock_before: e.remaining_stock_after + e.scanned_quantity,
          stock_after: e.remaining_stock_after,
        });
      }
      result.set(e.seller_sku, list);
    }
    return result;
  }

  // Chức năng: Ghép số lượng theo SKU với hồ sơ đóng gói (kích thước, cân nặng) thành danh sách món để tính thùng.
  /**
   * Dùng CHUNG cho cả getPackableItemsForGroup() (theo đơn ĐẶT) và
   * getActuallyPickedItemsForGroup() (theo số lượng THẬT đã quét) —
   * tránh viết trùng logic tra Product Master + xử lý thiếu dimension
   * an toàn (xem lý do ?. kép ở comment gốc bên trong hàm).
   */
  private async mapSkuQuantitiesToPackableItems(
    platform: MarketplacePlatform,
    shopId: string,
    groupId: string,
    skuQuantities: Map<string, number>,
  ): Promise<PackableItem[]> {
    const skus = Array.from(skuQuantities.keys());
    const products = await this.productMasterModel
      .find({ platform, shop_id: shopId, seller_sku: { $in: skus } })
      .lean();
    const productMap = new Map(products.map((p) => [p.seller_sku, p]));

    // KHÔNG thay số đo thiếu bằng 20 cm/0,5 kg hay
    // is_fragile=false — SKU chưa có hồ sơ kho `ready` phải chặn rõ ràng.
    // Áp cho cả 2 nguồn gọi (theo đơn đặt và theo số lượng đã quét).
    // Báo MỌI SKU còn thiếu trong 1 lần (details.skus) để kho đo hết 1 lượt.
    const notReady = skus.filter((sku) => !isPackagingProfileReady(productMap.get(sku)));
    if (notReady.length > 0) {
      const missingMaster = notReady.some((sku) => !productMap.has(sku));
      // Chỉ thiếu mô hình 3D (số đo đã đủ) → báo riêng để FE dẫn tới mục Mô hình 3D.
      const onlyModel =
        !missingMaster &&
        notReady.every((sku) => {
          const p = productMap.get(sku);
          return isPackagingProfileReady({ packaging_profile_status: p?.packaging_profile_status, is_fragile: p?.is_fragile, dimension: p?.dimension, model_id: true });
        });
      throw new AppException(
        ORD_GROUP_ERROR_CODES.PACKAGING_PROFILE_NOT_READY,
        onlyModel
          ? `SKU ${notReady.join(', ')} chưa có mô hình 3D — chọn mô hình trong hồ sơ đóng gói.`
          : `SKU ${notReady.join(', ')} chưa có hồ sơ đóng gói được kho xác nhận (đủ số đo và độ nhạy).`,
        HttpStatus.UNPROCESSABLE_ENTITY,
        {
          groupId,
          sku: notReady[0],
          skus: notReady,
          reason: missingMaster ? 'missing_product_master' : onlyModel ? 'missing_model' : 'needs_measurement',
        },
      );
    }
    return skus.map((sku) => {
      const product = productMap.get(sku);
      const item = packableItemOf(sku, skuQuantities.get(sku) ?? 0, product);
      if (!item) {
        throw new AppException(
          ORD_GROUP_ERROR_CODES.PACKAGING_PROFILE_NOT_READY,
          `SKU ${sku} chưa có hồ sơ đóng gói được kho xác nhận (đủ số đo và độ nhạy).`,
          HttpStatus.UNPROCESSABLE_ENTITY,
          { groupId, sku, reason: product ? 'needs_measurement' : 'missing_product_master' },
        );
      }
      return item;
    });
  }

  // Chức năng: Danh sách nhóm đơn cho trang Nhóm đơn / Lấy hàng / Đóng gói: lọc trạng thái, người làm, tìm, phân trang; hỏa tốc ghim đầu.
  /**
   * ===================================================================
   * Phục vụ order-groups.controller.ts, để FE thật
   * sự gọi được (trước đó Service chỉ dùng nội bộ qua Scheduler, không
   * ai gọi từ bên ngoài HTTP).
   * ===================================================================
   */
  async listOrderGroups(filter: {
    fulfillmentStatus?: GroupFulfillmentStatus;
    platform?: MarketplacePlatform;
    orderPriority?: 'normal' | 'express';
    assignedStaffId?: string;
    /** Nhân viên kho đang hỏi: chỉ thấy nhóm giao cho mình và nhóm chưa có người lấy. */
    pickerView?: string;
    assignedPackerId?: string;
    stockShortage?: boolean;
    isOverdue?: boolean;
    isDueSoon?: boolean;
    packingBlocked?: boolean;
    hideDemo?: boolean;
    q?: string;
    before?: Date;
    from?: Date;
    to?: Date;
    limit?: number;
  }): Promise<OrderGroupDocument[]> {
    const query: Record<string, unknown> = {};
    if (filter.hideDemo) query.is_demo = { $ne: true };
    // Nhóm kẹt đóng gói vì SKU chưa đo.
    if (filter.packingBlocked !== undefined) {
      query.packing_blocked_reason = filter.packingBlocked ? { $type: 'string' } : { $not: { $type: 'string' } };
    }
    // Tìm theo đuôi mã nhóm (màn kho hiện 10 ký tự, màn đóng gói 8) hoặc mã đơn sàn.
    const search = filter.q?.trim();
    if (search) {
      const or = await this.buildGroupSearch(search);
      if (or.length === 0) return [];
      query.$or = or;
    }
    if (filter.fulfillmentStatus)
      query.fulfillment_status = filter.fulfillmentStatus;
    if (filter.platform) query.platform = filter.platform;
    if (filter.orderPriority) query.order_priority = filter.orderPriority;
    // "việc của tôi", nhóm thiếu hàng, đơn hỏa tốc quá hạn + phân trang con trỏ.
    if (filter.assignedStaffId) query.assigned_staff_id = new Types.ObjectId(filter.assignedStaffId);
    if (filter.assignedPackerId) {
      query._id = {
        $in: await this.packingPlanModel.distinct('order_group_id', {
          assigned_packer_id: new Types.ObjectId(filter.assignedPackerId),
          is_active: true,
        }),
      };
    }
    if (filter.stockShortage !== undefined) query.stock_shortage = filter.stockShortage ? true : { $ne: true };
    // Tính lúc gọi, không đọc cờ `is_overdue`. Đặt trong $and để ô tìm, trạng thái và phần ghim bên dưới không ghi đè.
    const now = new Date();
    const deadline = [
      { wanted: filter.isOverdue, match: expressPackOverdue(now) },
      { wanted: filter.isDueSoon, match: expressPackDueSoon(now) },
    ].flatMap(({ wanted, match }) => (wanted === undefined ? [] : [wanted ? match : { $nor: [match] }]));
    const conditions: Record<string, unknown>[] = [...deadline];
    if (filter.pickerView) {
      conditions.push({
        $or: [
          { assigned_staff_id: new Types.ObjectId(filter.pickerView) },
          { assigned_staff_id: null, fulfillment_status: { $in: PICKING_WORKLOAD_STATUSES } },
        ],
      });
    }
    if (conditions.length > 0) query.$and = conditions;
    // Khoảng ngày tạo nhóm [from, to) — mobile lọc danh sách Hỏa Tốc ở Tổng quan.
    if (filter.from || filter.to) {
      query.created_at = { ...(filter.from && { $gte: filter.from }), ...(filter.to && { $lt: filter.to }) };
    }
    const limit = Math.min(Math.max(filter.limit ?? 100, 1), 200);
    const pinBase = { ...query };
    if (filter.before) {
      const upper = filter.to && filter.to < filter.before ? filter.to : filter.before;
      query.created_at = { ...(filter.from && { $gte: filter.from }), $lt: upper };
    }

    // .lean() (Rule #12) — endpoint chỉ đọc để trả JSON, không cần
    // Document đầy đủ. Sort theo created_at mới nhất trước, tận dụng
    // ĐÚNG compound index { platform, fulfillment_status, created_at }
    // đã khai ở order-group.schema.ts (Rule #3, ESR).
    const regular = await this.orderGroupModel
      .find(query)
      .sort({ created_at: -1 })
      .limit(limit)
      .lean();

    // Nhóm HỎA TỐC còn phải xử lý được GHIM lên đầu TRANG ĐẦU (sắp theo hạn đóng gói
    // gần nhất), cùng bộ lọc với danh sách; lọc riêng `order_priority=normal` hoặc trạng thái đã
    // kết thúc thì không ghim. Trang sau giữ thứ tự thời gian bình thường.
    const status = filter.fulfillmentStatus;
    if (filter.before || filter.orderPriority === 'normal' || (status && EXPRESS_PINNED_EXCLUDED_STATUSES.includes(status))) return regular;
    const pinnedGroups = (await this.orderGroupModel
      .find({
        ...pinBase,
        order_priority: 'express',
        ...(status ? {} : { fulfillment_status: { $nin: EXPRESS_PINNED_EXCLUDED_STATUSES } }),
      })
      .sort({ packaging_deadline: 1, created_at: 1 })
      .limit(50)
      .lean())
      .filter((g) => g.order_priority === 'express');
    if (pinnedGroups.length === 0) return regular;
    const pinnedIds = new Set(pinnedGroups.map((g) => String(g._id)));
    return [...pinnedGroups, ...regular.filter((g) => !pinnedIds.has(String(g._id)))];
  }

  // Chức năng: Gom các lần báo hàng hỏng chưa giải quyết theo từng nhóm (sự cố hàng hỏng).
  /**
   * Hàng hỏng chưa giải quyết, GOM THEO NHÓM: nhóm đang lấy hàng mà chưa có lần chuyển sang "đã lấy xong"
   * nào sau lần báo gần nhất. Báo hỏng thêm món trong nhóm đã từng báo hỏng vẫn là MỘT sự cố, gồm mọi lần
   * báo kể từ lần "lấy xong" gần nhất (mỗi lần có người báo, giờ, ghi chú và ảnh riêng).
   */
  private async openDamageReports(): Promise<OpenDamage[]> {
    if (!this.activityLogModel) return [];
    const since = new Date(Date.now() - 30 * 86_400_000);
    const rows = await this.activityLogModel
      .aggregate<{ _id: Types.ObjectId; at: Date; items?: { at: Date; summary: string; actor: string | null; photos?: string[] }[]; summary?: string; actor?: string | null; photos?: string[] }>([
        { $match: { action: 'order_group.damage_reported', occurred_at: { $gte: since }, order_group_id: { $ne: null } } },
        { $sort: { occurred_at: 1 } },
        {
          $group: {
            _id: '$order_group_id',
            at: { $max: '$occurred_at' },
            items: { $push: { at: '$occurred_at', summary: '$summary', actor: '$actor_id', photos: '$photo_urls' } },
          },
        },
      ])
      .exec();
    if (rows.length === 0) return [];
    const picking = await this.orderGroupModel
      .find({ _id: { $in: rows.map((r) => r._id) }, fulfillment_status: GroupFulfillmentStatus.PICKING })
      .select('_id')
      .lean()
      .exec();
    const pickingIds = new Set(picking.map((g) => String(g._id)));
    if (pickingIds.size === 0) return [];
    const donePicks = await this.activityLogModel
      .aggregate<{ _id: Types.ObjectId; at: Date }>([
        {
          $match: {
            action: 'order_group.status_changed',
            to_status: GroupFulfillmentStatus.PICKED,
            occurred_at: { $gte: since },
            order_group_id: { $in: [...pickingIds].map((id) => new Types.ObjectId(id)) },
          },
        },
        { $group: { _id: '$order_group_id', at: { $max: '$occurred_at' } } },
      ])
      .exec();
    const lastPicked = new Map(donePicks.map((r) => [String(r._id), r.at.getTime()]));
    const out: OpenDamage[] = [];
    for (const row of rows) {
      const id = String(row._id);
      if (!pickingIds.has(id)) continue;
      const items = row.items ?? [{ at: row.at, summary: row.summary ?? '', actor: row.actor ?? null, photos: row.photos }];
      const after = items.filter((i) => i.at.getTime() > (lastPicked.get(id) ?? 0));
      if (after.length === 0) continue;
      const reports = after.map((i) => ({ summary: i.summary, at: i.at, actorId: i.actor ?? null, photoUrls: i.photos ?? [] }));
      out.push({
        groupId: id,
        at: reports[reports.length - 1]?.at ?? row.at,
        firstAt: reports[0]?.at ?? row.at,
        reports,
      });
    }
    return out;
  }

  // Chức năng: Đếm sự cố lấy hàng chưa giải quyết (thiếu hàng, hàng hỏng) cho số trên menu.
  /**
   * Sự cố khi lấy hàng CHƯA giải quyết (cho số đếm trên menu và bộ lọc trang Sự cố):
   * - thiếu hàng: nhóm đang chờ quyết định giao phần có sẵn hoặc lấy lại;
   * - hàng hỏng: nhóm đã báo hỏng trong 30 ngày, đang lấy hàng và chưa lấy xong món thay
   *   (chưa có lần chuyển sang "đã lấy xong" nào sau lần báo hỏng gần nhất).
   */
  async getOpenIncidents(): Promise<{ count: number; openMissing: number; openDamaged: number; openDamagedGroupIds: string[] }> {
    const openMissing = await this.orderGroupModel.countDocuments({ fulfillment_status: GroupFulfillmentStatus.PARTIAL_NEEDS_REVIEW }).exec();
    const openDamagedGroupIds = (await this.openDamageReports()).map((r) => r.groupId);
    return {
      count: openMissing + openDamagedGroupIds.length,
      openMissing,
      openDamaged: openDamagedGroupIds.length,
      openDamagedGroupIds,
    };
  }

  // Chức năng: Danh sách sự cố chưa giải quyết: bước nào, ai đang xử lý, ai báo, ảnh bằng chứng (cảnh báo trang Đơn hàng).
  /**
   * Danh sách sự cố chưa giải quyết kèm: gặp ở bước nào, ai đang thực hiện bước đó, ai báo và ảnh bằng chứng.
   * Dùng cho cảnh báo ở trang Đơn hàng. Thiếu hàng: bước "chờ quyết định" do nhân viên đóng gói hoặc Admin
   * xử lý, người đang giữ nhóm là nhân viên lấy hàng được giao. Hàng hỏng: bước "đang lấy hàng", nhân viên
   * lấy hàng được giao lấy món thay.
   */
  async listOpenIncidents(): Promise<OpenIncident[]> {
    const damage = await this.openDamageReports();
    const missingGroups = await this.orderGroupModel
      .find({ fulfillment_status: GroupFulfillmentStatus.PARTIAL_NEEDS_REVIEW })
      .select('group_code fulfillment_status assigned_staff_id missing_report')
      .sort({ updated_at: -1 })
      .limit(100)
      .lean()
      .exec();
    const damageGroups = damage.length
      ? await this.orderGroupModel
          .find({ _id: { $in: damage.map((d) => new Types.ObjectId(d.groupId)) } })
          .select('group_code fulfillment_status assigned_staff_id')
          .lean()
          .exec()
      : [];
    const damageGroupById = new Map(damageGroups.map((g) => [String(g._id), g]));

    const nameIds = new Set<string>();
    for (const g of [...missingGroups, ...damageGroups]) if (g.assigned_staff_id) nameIds.add(String(g.assigned_staff_id));
    for (const d of damage) for (const r of d.reports) if (r.actorId && Types.ObjectId.isValid(r.actorId)) nameIds.add(r.actorId);
    const names = new Map<string, string>();
    if (nameIds.size > 0) {
      const users = await this.userModel.find({ _id: { $in: [...nameIds] } }).select('name').lean().exec();
      for (const u of users) names.set(String(u._id), u.name);
    }
    const stepLabel = (status: string): string => GROUP_STATUS_LABELS[status] ?? status;
    const staffOf = (id: Types.ObjectId | null | undefined): { id: string | null; name: string | null } => ({
      id: id ? String(id) : null,
      name: id ? (names.get(String(id)) ?? null) : null,
    });

    const out: OpenIncident[] = [];
    for (const g of missingGroups) {
      const report = g.missing_report;
      const staff = staffOf(g.assigned_staff_id);
      out.push({
        groupId: String(g._id),
        groupCode: g.group_code ?? null,
        kind: 'missing',
        step: g.fulfillment_status,
        stepLabel: stepLabel(g.fulfillment_status),
        assigneeId: staff.id,
        assigneeName: staff.name,
        assigneeRole: 'picker',
        waitingOn: 'packaging_or_admin',
        detail: report ? `Thiếu ${String(report.quantity)}/${String(report.still_needed)} ${report.sku}` : 'Báo thiếu hàng',
        note: report?.note ?? null,
        reporterName: report?.reporter_name ?? null,
        reportedAt: report?.at ?? null,
        photoUrls: [],
        reports: [],
        startedAt: report?.at ?? null,
      });
    }
    for (const d of damage) {
      const g = damageGroupById.get(d.groupId);
      const staff = staffOf(g?.assigned_staff_id);
      const reports: IncidentReport[] = d.reports.map((r) => ({
        detail: r.summary,
        reporterName: r.actorId ? (names.get(r.actorId) ?? null) : null,
        at: r.at,
        photoUrls: r.photoUrls,
      }));
      const latest = reports[reports.length - 1];
      out.push({
        groupId: d.groupId,
        groupCode: g?.group_code ?? null,
        kind: 'damaged',
        step: g?.fulfillment_status ?? GroupFulfillmentStatus.PICKING,
        stepLabel: stepLabel(g?.fulfillment_status ?? GroupFulfillmentStatus.PICKING),
        assigneeId: staff.id,
        assigneeName: staff.name,
        assigneeRole: 'picker',
        waitingOn: 'picker',
        detail: reports.length > 1 ? `Báo hỏng ${String(reports.length)} lần — lần gần nhất: ${latest?.detail ?? ''}` : (latest?.detail ?? ''),
        note: null,
        reporterName: latest?.reporterName ?? null,
        reportedAt: d.at,
        photoUrls: [...new Set(reports.flatMap((r) => r.photoUrls))].slice(0, 9),
        reports,
        startedAt: d.firstAt,
      });
    }
    return out;
  }

  // Chức năng: Đếm nhóm đang thiếu hàng hoặc chờ quyết định thiếu hàng.
  countShortageGroups(): Promise<number> {
    return this.orderGroupModel
      .countDocuments({
        fulfillment_status: { $in: SHORTAGE_RECHECK_STATUSES },
        $or: [
          { stock_shortage: true },
          { fulfillment_status: GroupFulfillmentStatus.PARTIAL_NEEDS_REVIEW },
        ],
      })
      .exec();
  }

  // Chức năng: Lấy mã nhóm (NG-…) cho nhiều id nhóm một lần.
  async getGroupCodes(ids: readonly (Types.ObjectId | string | null | undefined)[]): Promise<Map<string, string>> {
    const meta = await this.getGroupListMeta(ids);
    return new Map(
      [...meta.entries()].flatMap(([id, row]) => (row.code ? [[id, row.code]] : [])),
    );
  }

  // Chức năng: Lấy mã nhóm + trạng thái kho cho nhiều nhóm một lần (cột Trạng thái ở trang Đơn hàng).
  /** Mã nhóm + bước xử lý nội bộ — danh sách/chi tiết đơn hiện đúng tiến trình, không kẹt ở trạng thái sàn. */
  async getGroupListMeta(
    ids: readonly (Types.ObjectId | string | null | undefined)[],
  ): Promise<Map<string, { code: string | null; fulfillmentStatus: string }>> {
    const groupIds = [...new Set(ids.flatMap((id) => (id && Types.ObjectId.isValid(id) ? [String(id)] : [])))];
    if (groupIds.length === 0) return new Map();
    const groups = await this.orderGroupModel
      .find({ _id: { $in: groupIds } })
      .select('group_code fulfillment_status')
      .lean();
    return new Map(
      groups.map((group) => [
        String(group._id),
        {
          code: group.group_code ?? null,
          fulfillmentStatus: group.fulfillment_status,
        },
      ]),
    );
  }

  // Chức năng: Ô tìm trang Đơn hàng: tìm id nhóm có mã chứa đoạn đã gõ.
  /** id nhóm có mã chứa đoạn gõ (ô tìm trang Đơn hàng); đoạn không giống mã nhóm thì rỗng. */
  async groupIdsByCodeFragment(q: string | undefined): Promise<Types.ObjectId[]> {
    const fragment = q ? groupCodeFragment(q) : null;
    if (!fragment) return [];
    const rows = await this.orderGroupModel
      .find({ group_code: new RegExp(fragment.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) })
      .select('_id')
      .limit(200)
      .lean();
    return rows.map((row) => row._id);
  }

  // Chức năng: Lọc trang Đơn hàng theo bước kho: lấy id mọi nhóm đang ở một trạng thái.
  /** id mọi nhóm đang ở một trạng thái (lọc trang Đơn hàng theo bước kho). */
  async groupIdsByStatus(status: GroupFulfillmentStatus): Promise<Types.ObjectId[]> {
    return this.orderGroupModel.distinct('_id', { fulfillment_status: status });
  }

  // Chức năng: Đổi mã nhóm (NG-…) ra id nhóm.
  async getGroupIdByCode(value: string): Promise<string | null> {
    const code = parseGroupCode(value);
    if (!code) return null;
    const group = await this.orderGroupModel.findOne({ group_code: code }).select('_id').lean();
    return group?._id.toHexString() ?? null;
  }

  // Chức năng: Dựng điều kiện tìm nhóm theo mã nhóm, mã đơn sàn hoặc đuôi id nhóm.
  /**
   * Tìm theo mã nhóm nghiệp vụ, mã đơn sàn hoặc định danh nhóm được các client cũ sử dụng.
   */
  private async buildGroupSearch(search: string): Promise<Record<string, unknown>[]> {
    const or: Record<string, unknown>[] = [];
    const groupCode = parseGroupCode(search);
    if (groupCode) or.push({ group_code: groupCode });
    const lower = search.toLowerCase();
    if (/^[0-9a-f]{24}$/.test(lower)) {
      or.push({ _id: new Types.ObjectId(lower) });
    } else if (/^[0-9a-f]{4,23}$/.test(lower)) {
      // Chỉ chữ số hex đã kiểm ở trên → an toàn khi ghép vào regex.
      // Tìm qua id_reversed có index (không phải quét cả bảng).
      or.push(...groupIdSuffixFilters(lower));
    }
    const codes = [...new Set([search, search.toUpperCase()])];
    const groupIds = await this.orderModel.distinct('consolidated_group_id', {
      $or: [{ platform_order_id: { $in: codes } }, { platform_order_number: { $in: codes } }],
      consolidated_group_id: { $ne: null },
    });
    if (groupIds.length > 0) or.push({ _id: { $in: groupIds } });
    return or;
  }

  // Chức năng: Đánh dấu nhóm kẹt đóng gói vì có SKU chưa đo; trả true nếu vừa mới kẹt (để chỉ báo 1 lần).
  /**
   * ghi nhóm kẹt đóng gói (SKU chưa đo). Trả true khi nhóm VỪA chuyển từ
   * không kẹt sang kẹt (để báo 1 lần, không báo mỗi lần tính lại).
   */
  async markPackingBlocked(
    groupId: string,
    reason: 'needs_measurement' | 'missing_product_master',
    skus: string[],
  ): Promise<boolean> {
    const before = await this.orderGroupModel
      .findOneAndUpdate(
        { _id: new Types.ObjectId(groupId) },
        { $set: { packing_blocked_reason: reason, packing_blocked_skus: skus, packing_blocked_at: new Date() } },
        { returnDocument: 'before' },
      )
      .select('packing_blocked_reason')
      .lean();
    return before !== null && !before.packing_blocked_reason;
  }

  // Chức năng: Liệt kê các SKU của nhóm chưa có hồ sơ đóng gói đủ để tính kế hoạch.
  /** Các SKU (theo shop) CHƯA có hồ sơ đóng gói đủ để tính kế hoạch. */
  async unreadyPackagingSkus(platform: MarketplacePlatform, shopId: string, skus: string[]): Promise<string[]> {
    if (skus.length === 0) return [];
    const products = await this.productMasterModel
      .find({ platform, shop_id: shopId, seller_sku: { $in: skus } })
      .lean();
    const map = new Map(products.map((p) => [p.seller_sku, p]));
    return skus.filter((sku) => !isPackagingProfileReady(map.get(sku)));
  }

  // Chức năng: Xoá cờ kẹt đóng gói khi kế hoạch đã tính được hoặc SKU đã được đo.
  /** Xoá cờ kẹt đóng gói (kế hoạch đã tính được, hoặc kho vừa đo xong SKU). */
  async clearPackingBlocked(groupId: string): Promise<void> {
    await this.orderGroupModel.updateOne(
      { _id: new Types.ObjectId(groupId), packing_blocked_reason: { $type: 'string' } },
      { $set: { packing_blocked_reason: null, packing_blocked_skus: [], packing_blocked_at: null } },
    );
  }

  // Chức năng: Lấy người đóng gói (kèm tên) đang giữ từng nhóm theo kế hoạch đang hoạt động.
  /**
   * Người đóng gói đang giữ từng nhóm (theo kế hoạch đang hoạt động), kèm
   * TÊN. Kế hoạch mới lưu sẵn tên lúc giao việc; kế hoạch cũ chưa có tên thì tra users.
   */
  async getPackersForGroups(
    groupIds: Types.ObjectId[],
  ): Promise<Map<string, { id: string; name: string | null }>> {
    const result = new Map<string, { id: string; name: string | null }>();
    if (groupIds.length === 0) return result;
    const plans = await this.packingPlanModel
      .find({ order_group_id: { $in: groupIds }, is_active: true, assigned_packer_id: { $ne: null } })
      .select('order_group_id assigned_packer_id assigned_packer_name')
      .lean();
    const missing = plans.filter((p) => !p.assigned_packer_name).map((p) => p.assigned_packer_id);
    const names = new Map<string, string>();
    if (missing.length > 0) {
      const users = await this.userModel.find({ _id: { $in: missing } }).select('name').lean();
      for (const u of users) names.set(u._id.toString(), u.name);
    }
    for (const p of plans) {
      if (!p.assigned_packer_id) continue;
      const id = p.assigned_packer_id.toString();
      result.set(p.order_group_id.toString(), { id, name: p.assigned_packer_name ?? names.get(id) ?? null });
    }
    return result;
  }

  // Chức năng: Lấy tên người lấy hàng của nhiều nhóm trong 1 truy vấn (cột Người làm ở trang Nhóm đơn).
  /**
   * Tên người lấy hàng (`assigned_staff_id`) để trang Nhóm đơn hiện "ai đang làm"
   * (trước chỉ trả id; Store Owner không gọi được `staff/search` để tự dịch). 1 truy vấn cho cả danh sách.
   */
  async getStaffNames(staffIds: Types.ObjectId[]): Promise<Map<string, string>> {
    const names = new Map<string, string>();
    const unique = [...new Map(staffIds.map((id) => [id.toString(), id])).values()];
    if (unique.length === 0) return names;
    const users = await this.userModel.find({ _id: { $in: unique } }).select('name').lean();
    for (const u of users) if (u.name) names.set(u._id.toString(), u.name);
    return names;
  }

  // Chức năng: Danh sách đơn trong 1 nhóm cho khung chi tiết: người nhận, món hàng gộp theo SKU, trạng thái.
  /**
   * Đơn bên trong 1 nhóm cho màn chi tiết của staff vận hành (Warehouse/Packaging/Shipping
   * xem được đơn nào, món gì, giao cho ai; `GET /orders` chỉ Admin/Store Owner). Món gộp theo SKU + biến thể +
   * trạng thái như `GET /orders/:id`. Đơn đã hủy vẫn trả để thấy vì sao thiếu.
   */
  async listOrdersInGroup(groupId: string): Promise<GroupOrderView[]> {
    const group = await this.loadGroupOrThrow(groupId);
    const orders = await this.orderModel
      .find({ consolidated_group_id: group._id })
      .select('platform platform_order_id platform_order_number status recipient items created_at')
      .sort({ created_at: 1 })
      .lean();
    return orders.map((o) => ({
      id: o._id.toString(),
      platform: o.platform,
      platformOrderId: o.platform_order_id,
      platformOrderNumber: o.platform_order_number ?? null,
      status: o.status,
      recipient: {
        fullName: o.recipient.full_name,
        phone: o.recipient.phone,
        addressLine1: o.recipient.address_line1,
        addressLine2: o.recipient.address_line2 ?? null,
        city: o.recipient.city,
      },
      items: aggregateOrderItems(o.items),
      createdAt: o.created_at ?? null,
    }));
  }

  // Chức năng: Đếm số đơn còn hiệu lực / đã hủy của nhiều nhóm trong 1 truy vấn.
  /**
   * Đếm đơn còn hiệu lực / đã hủy cho NHIỀU nhóm đơn trong 1 truy vấn
   * (Rule #16 — tránh N+1: danh sách 100 nhóm = 1 aggregation, không phải 100 lần đếm).
   * Tính trực tiếp từ collection `orders` (nguồn sự thật) lúc đọc — không lưu sẵn trên
   * order_groups, nên không cần migration và không bao giờ lệch với trạng thái đơn.
   * Nhóm không có đơn nào trong kết quả -> { 0, 0 }.
   */
  async getOrderCountsForGroups(
    groupIds: Types.ObjectId[],
  ): Promise<Map<string, GroupOrderCounts>> {
    const result = new Map<string, GroupOrderCounts>();
    if (groupIds.length === 0) return result;
    // KHÔNG thêm `is_consolidated: true` vào $match: nhóm 1 đơn có consolidated_group_id
    // nhưng is_consolidated vẫn false (xem getOrCreateGroupForOrder) — thêm điều kiện sẽ
    // đếm thiếu.
    const rows = await this.orderModel.aggregate<{
      _id: Types.ObjectId;
      active: number;
      canceled: number;
      names?: (string | null)[];
      items?: (RawOrderItemForAggregation[] | null)[];
      recipients?: ({ platform?: string; phone?: string; address?: string; city?: string; name?: string } | null)[];
    }>([
      { $match: { consolidated_group_id: { $in: groupIds } } },
      {
        $group: {
          _id: '$consolidated_group_id',
          active: {
            $sum: {
              $cond: [{ $in: ['$status', notPackableStatuses()] }, 0, 1],
            },
          },
          canceled: {
            $sum: { $cond: [{ $eq: ['$status', OrderStatus.CANCELED] }, 1, 0] },
          },
          // Tên người nhận của đơn còn hiệu lực (đơn hủy/sự cố → null, lọc ở dưới).
          names: {
            $push: {
              $cond: [{ $in: ['$status', notPackableStatuses()] }, null, '$recipient.full_name'],
            },
          },
          // 23/12/2026 — sản phẩm của đơn còn hiệu lực, chỉ các field cần hiện.
          items: {
            $push: {
              $cond: [
                { $in: ['$status', notPackableStatuses()] },
                null,
                {
                  $map: {
                    input: { $ifNull: ['$items', []] },
                    as: 'i',
                    in: { sku: '$$i.sku', name: '$$i.name', variation: '$$i.variation', quantity: '$$i.quantity', status: '$$i.status' },
                  },
                },
              ],
            },
          },
          // Để giải thích "vì sao gộp" (trường trùng giữa các đơn còn hiệu lực).
          recipients: {
            $push: {
              $cond: [
                { $in: ['$status', notPackableStatuses()] },
                null,
                {
                  platform: '$platform',
                  phone: '$recipient.phone',
                  address: '$recipient.address_line1',
                  city: '$recipient.city',
                  name: '$recipient.full_name',
                },
              ],
            },
          },
        },
      },
    ]);
    for (const row of rows) {
      const names = summarizeRecipientNames(row.names ?? []);
      result.set(row._id.toString(), {
        activeOrderCount: row.active,
        canceledOrderCount: row.canceled,
        recipientNames: names.names,
        recipientNamesDiffer: names.differ,
        hasMaskedRecipientName: names.hasMasked,
        products: summarizeOrderProducts((row.items ?? []).flatMap((list) => list ?? [])),
        // `items` và `recipients` được $push cùng lượt nên cùng thứ tự đơn.
        recipientProducts: productsByRecipient(
          (row.recipients ?? []).flatMap((r, index) =>
            r ? [{ name: r.name, platform: r.platform, items: row.items?.[index] ?? [] }] : [],
          ),
        ),
        consolidation: buildConsolidationReason(
          (row.recipients ?? []).filter((r): r is NonNullable<typeof r> => r !== null),
        ),
      });
    }
    return result;
  }

  // Chức năng: Chặn thao tác khi nhóm không còn đơn nào cần xử lý (mọi đơn đã hủy).
  /**
   * Tính lại và LƯU bản sao số đơn còn hiệu lực / đã hủy lên nhóm đơn.
   * Dùng `updateOne` (không `save`) để KHÔNG tăng `__v` — tránh làm hỏng
   * `expected_version` FE đang giữ (Rule #18). Best-effort: lỗi chỉ ghi log,
   * không chặn luồng đồng bộ.
   */
  /**
   * Chặn đóng gói nhóm đơn KHÔNG còn đơn nào cần xử lý (mọi đơn đã hủy /
   * gặp sự cố) — không cho đóng gói nhóm đã hủy hết.
   */
  async assertHasActiveOrders(groupId: string): Promise<void> {
    if (!Types.ObjectId.isValid(groupId)) return; // để transitionFulfillmentStatus báo lỗi id như cũ
    const id = new Types.ObjectId(groupId);
    const counts = await this.getOrderCountsForGroups([id]);
    const active = counts.get(id.toString())?.activeOrderCount ?? 0;
    if (active === 0) {
      throw new AppException(
        ORD_GROUP_ERROR_CODES.ALL_ORDERS_CANCELED,
        `Toàn bộ đơn hàng trong group "${groupId}" đã bị hủy — không còn gì để đóng gói.`,
        HttpStatus.CONFLICT,
        { groupId },
      );
    }
  }

  // Chức năng: Tính lại và lưu số đơn còn hiệu lực / đã hủy lên nhóm (không đổi version).
  async refreshOrderCounts(groupId: Types.ObjectId): Promise<void> {
    try {
      const counts = await this.getOrderCountsForGroups([groupId]);
      const c = counts.get(groupId.toString()) ?? {
        activeOrderCount: 0,
        canceledOrderCount: 0,
      };
      await this.orderGroupModel.updateOne(
        { _id: groupId },
        {
          $set: {
            active_order_count: c.activeOrderCount,
            canceled_order_count: c.canceledOrderCount,
            order_counts_refreshed_at: new Date(),
          },
        },
      );
      await this.syncConsolidatedFlags(groupId);
    } catch (error) {
      this.logger.warn(
        `Cập nhật số đơn còn hiệu lực/đã hủy cho nhóm ${groupId.toString()} thất bại (không chặn luồng chính).`,
        error,
      );
    }
  }

  // Chức năng: Đặt cờ Đơn gộp cho mọi đơn trong nhóm theo số đơn của nhóm (> 1 đơn là gộp).
  /**
   * `is_consolidated` của MỌI đơn trong nhóm = nhóm có > 1 đơn (kể cả đơn gom đến muộn vào
   * nhóm ĐÃ CÓ), để danh sách Đơn hàng và trang chi tiết cùng ghi "Đơn gộp". Gọi sau mỗi lần đếm lại.
   */
  async syncConsolidatedFlags(groupId: Types.ObjectId): Promise<number> {
    const total = await this.orderModel.countDocuments({ consolidated_group_id: groupId });
    const grouped = total > 1;
    const res = await this.orderModel.updateMany(
      { consolidated_group_id: groupId, is_consolidated: { $ne: grouped } },
      { $set: { is_consolidated: grouped } },
    );
    return res.modifiedCount;
  }

  // Chức năng: Cron: sửa cờ Đơn gộp bị lệch ở dữ liệu cũ.
  /** cron: sửa cờ `is_consolidated` lệch của dữ liệu cũ (nhóm > 1 đơn mà có đơn false, hoặc ngược lại). */
  async repairConsolidatedFlags(limit = 200): Promise<number> {
    const rows = await this.orderModel.aggregate<{ _id: Types.ObjectId }>([
      { $match: { consolidated_group_id: { $ne: null } } },
      {
        $group: {
          _id: '$consolidated_group_id',
          total: { $sum: 1 },
          flagged: { $sum: { $cond: [{ $eq: ['$is_consolidated', true] }, 1, 0] } },
        },
      },
      {
        $match: {
          $expr: {
            $or: [
              { $and: [{ $gt: ['$total', 1] }, { $lt: ['$flagged', '$total'] }] },
              { $and: [{ $eq: ['$total', 1] }, { $gt: ['$flagged', 0] }] },
            ],
          },
        },
      },
      { $limit: limit },
      { $project: { _id: 1 } },
    ]);
    let fixed = 0;
    for (const row of rows) fixed += await this.syncConsolidatedFlags(row._id);
    return fixed;
  }

  // Chức năng: Tạo lỗi 409 khi nhóm đã bị người khác sửa (version không khớp).
  versionConflict(groupId: string, expectedVersion: number): AppException {
    return new AppException(
      ORD_GROUP_ERROR_CODES.STATE_CONFLICT,
      `Order Group đã bị thay đổi bởi thao tác khác trong lúc bạn đang xử lý (version không khớp) — vui lòng tải lại dữ liệu mới nhất rồi thử lại.`,
      HttpStatus.CONFLICT,
      { groupId, expectedVersion },
    );
  }

  // Chức năng: Đọc nhóm đơn theo id (có thể trong transaction); không có thì báo lỗi.
  async findOrderGroupById(groupId: string, session?: ClientSession): Promise<OrderGroupDocument> {
    if (!Types.ObjectId.isValid(groupId)) {
      throw new AppException(
        ORD_GROUP_ERROR_CODES.INVALID_GROUP_ID,
        'Mã không hợp lệ.',
        HttpStatus.BAD_REQUEST,
        { groupId },
      );
    }
    const group = session
      ? await this.orderGroupModel.findById(groupId, null, { session })
      : await this.orderGroupModel.findById(groupId);
    if (!group) {
      throw new AppException(
        ORD_GROUP_ERROR_CODES.GROUP_NOT_FOUND,
        `Không tìm thấy order group với id "${groupId}".`,
        HttpStatus.NOT_FOUND,
        { groupId },
      );
    }
    return group;
  }

  // Chức năng: Nhân viên kho chỉ xem / làm nhóm giao cho mình; Admin và vai trò khác không bị chặn ở đây.
  /**
   * `view`: nhóm của mình, hoặc nhóm còn ở bước lấy hàng mà chưa có người (để «Nhận việc»).
   * `act`: chỉ nhóm của mình; nhóm chưa có người thì phải nhận việc trước.
   */
  async assertPickerAccess(groupId: string, user: { userId: string; role: UserRole }, mode: 'view' | 'act'): Promise<void> {
    if (user.role !== UserRole.WAREHOUSE_STAFF) return;
    this.assertPickerOwns(await this.findOrderGroupById(groupId), user.userId, mode);
  }

  // Chức năng: Nhân viên đóng gói không xem / làm nhóm đang giao cho người đóng khác; vai trò khác không bị chặn ở đây.
  /** Nhóm chưa có người đóng thì không chặn: hệ thống tự giao trong vòng một phút, và quyết định thiếu hàng diễn ra trước khi có kế hoạch. */
  async assertPackerAccess(groupId: string, user: { userId: string; role: UserRole }): Promise<void> {
    if (user.role !== UserRole.PACKAGING_STAFF) return;
    await this.assertNotOthersPacking(groupId, user.userId);
  }

  // Chức năng: Chặn khi kế hoạch đóng gói của nhóm đang giao cho người khác.
  async assertNotOthersPacking(groupId: string, userId: string): Promise<void> {
    if (!Types.ObjectId.isValid(groupId)) return; // để route báo mã không hợp lệ như cũ
    const id = new Types.ObjectId(groupId);
    const packer = (await this.getPackersForGroups([id])).get(id.toString());
    if (!packer || packer.id === userId) return;
    throw new AppException(ORD_GROUP_ERROR_CODES.NOT_ASSIGNED_TO_YOU, 'Nhóm đơn này không giao cho bạn.', HttpStatus.FORBIDDEN, { groupId });
  }

  // Chức năng: Như assertPickerAccess, dùng khi đã đọc nhóm rồi.
  assertPickerOwns(
    group: Pick<OrderGroupDocument, '_id' | 'assigned_staff_id' | 'fulfillment_status'>,
    pickerId: string,
    mode: 'view' | 'act',
  ): void {
    assertPickerOwnsGroup(group, pickerId, mode);
  }

  // Chức năng: Đổi trạng thái nhóm: kiểm bảng chuyển trạng thái hợp lệ + version (409 nếu người khác vừa sửa), ghi lịch sử.
  /**
   * ===================================================================
   * Dùng CHUNG cho cả 5 endpoint fulfillment
   * (pick/pack/ship/deliver/return) trong Controller. Viết 1 lần duy
   * nhất ở tầng Service, Controller chỉ truyền đúng targetStatus khác
   * nhau cho mỗi route — tránh lặp lại logic validate + optimistic
   * concurrency ở 5 chỗ khác nhau (đúng lý do ban đầu sinh ra
   * allowed-status-transitions.ts: định nghĩa 1 lần, dùng chung).
   * ===================================================================
   * Rule #18 (Database Design Standards, CLAUDE.md) — Optimistic
   * Concurrency: nhiều nhân viên (VD Packaging Staff Approve + Warehouse
   * Staff Pick) có thể cùng sửa 1 group gần như đồng thời. Filter theo
   * ĐÚNG {_id, __v: expectedVersion} — nếu ai khác đã sửa group giữa
   * lúc FE đọc dữ liệu và lúc gọi API này, __v không khớp nữa,
   * findOneAndUpdate trả về null (KHÔNG throw lỗi Mongo, chỉ đơn giản
   * không match được document nào) → tự ném lỗi CONFLICT rõ ràng, báo
   * FE tải lại dữ liệu mới nhất thay vì âm thầm ghi đè lên thao tác
   * của người khác (lost update).
   * ===================================================================
   */
  async transitionFulfillmentStatus(
    groupId: string,
    targetStatus: GroupFulfillmentStatus,
    expectedVersion: number,
    // Optional, cho phép gọi
    // BÊN TRONG 1 Mongo transaction đã mở sẵn ở nơi khác (VD tạo Shipment
    // + chuyển group cùng lúc). KHÔNG truyền session = chạy ngoài transaction.
    session?: ClientSession,
    // Người thực hiện, ghi vào sổ hoạt động (trang Sự cố biết ai đã lấy xong món thay / ai xử lý).
    // Không truyền (cron, luồng tự động) = ghi không có người.
    actorId: string | null = null,
  ): Promise<OrderGroupDocument> {
    const group = await this.findOrderGroupById(groupId, session); // đọc cùng snapshot với lần ghi
    // version cũ báo 409 TRƯỚC khi xét luồng: bên thua đến sau khi bên thắng đã
    // đổi trạng thái không được nhận 400 "sai luồng" (FE cần biết để tải lại).
    if (group.__v !== expectedVersion) throw this.versionConflict(groupId, expectedVersion);

    if (!isValidStatusTransition(group.fulfillment_status, targetStatus)) {
      throw new AppException(
        ORD_GROUP_ERROR_CODES.INVALID_TRANSITION,
        `Không thể chuyển Order Group từ trạng thái "${group.fulfillment_status}" sang "${targetStatus}".`,
        HttpStatus.BAD_REQUEST,
        { groupId, from: group.fulfillment_status, to: targetStatus },
      );
    }

    // findOneAndUpdate với filter kèm __v — atomic ở tầng MongoDB, KHÔNG
    // phải "đọc rồi ghi" (đúng Rule #7, dù mục đích chính ở đây là Rule
    // #18). Dùng `returnDocument: 'after'`, KHÔNG dùng `{ new: true }`
    // (đã deprecated, gây warning).
    const updated = await this.orderGroupModel.findOneAndUpdate(
      { _id: groupId, __v: expectedVersion },
      { $set: { fulfillment_status: targetStatus }, $inc: { __v: 1 } },
      { returnDocument: 'after', session },
    );

    if (!updated) throw this.versionConflict(groupId, expectedVersion);

    this.logger.log(
      `Order Group ${groupId}: ${group.fulfillment_status} -> ${targetStatus} (version ${String(expectedVersion)} -> ${String(expectedVersion + 1)}).`,
    );
    // Lịch sử: nhóm đơn đổi trạng thái (cùng transaction nếu có session).
    await recordActivity(this.activityLogModel, {
      category: 'orders',
      action: 'order_group.status_changed',
      summary: `Nhóm đơn …${groupId.slice(-10)}: ${GROUP_STATUS_LABELS[group.fulfillment_status] ?? group.fulfillment_status} → ${GROUP_STATUS_LABELS[targetStatus] ?? targetStatus}`,
      orderGroupId: updated._id,
      entityType: 'order_group',
      entityId: updated._id,
      actorId,
      fromStatus: group.fulfillment_status,
      toStatus: targetStatus,
    }, session);
    // Đóng gói xong: xếp hàng báo sàn (cùng transaction nếu có session).
    const writebackStatus = writebackStatusForGroup(targetStatus);
    if (writebackStatus) {
      await enqueueStatusPush(
        this.statusOutboxModel,
        { orderGroupId: updated._id, status: writebackStatus, discriminator: updated.__v },
        session,
      );
    }
    // K5 — lấy hàng xong: phần giữ chỗ chưa quét tới (thiếu hàng/bỏ bớt) được nhả cho đơn khác.
    if (targetStatus === GroupFulfillmentStatus.PICKED && !session)
      await this.releaseReservation(groupId);

    return updated;
  }

  // Chức năng: Mọi đơn trong nhóm đã hủy / sự cố → tự hủy nhóm, nhả giữ chỗ tồn kho và kế hoạch đóng gói.
  /**
   * Khách AURELLE tự hủy đơn qua webhook (hoặc đơn Lazada rơi vào sự cố
   * logistics) — nếu KHÔNG còn đơn nào trong nhóm còn fulfill được, tự
   * động chuyển nhóm sang CANCELED và nhả giữ chỗ đóng gói đang active
   * (is_active: false, mirror đúng cách `reject()` làm ở packaging.service.ts).
   * CHỈ áp dụng cho nhóm CHƯA đóng gói (allowed-status-transitions.ts đã
   * chặn cứng, hàm này chỉ là lớp kiểm tra sớm để không gọi transition vô ích).
   *
   * Gọi từ orders.service.ts (syncShopOrders()) ngay sau khi 1 đơn được
   * cập nhật trạng thái thuộc notPackableStatuses() — BEST-EFFORT,
   * không được làm hỏng cả lượt sync (caller tự bọc try/catch).
   * ===================================================================
   */
  async cancelIfAllOrdersUnfulfillable(
    groupId: string,
    options: { keepPackingPlan?: boolean } = {},
  ): Promise<void> {
    const group = await this.orderGroupModel.findById(groupId);
    if (!group) return;

    const TERMINAL_OR_PACKED_STATUSES: GroupFulfillmentStatus[] = [
      GroupFulfillmentStatus.SHIPPED,
      GroupFulfillmentStatus.DELIVERED,
      GroupFulfillmentStatus.RETURNING,
      GroupFulfillmentStatus.RETURNED,
      GroupFulfillmentStatus.CANCELED,
    ];
    // Nhóm đã đóng (packed) chỉ hủy được khi kiện của nó đã được
    // chuyển "phải tháo" (keepPackingPlan) — hàng còn nằm trong thùng thật.
    if (!options.keepPackingPlan) TERMINAL_OR_PACKED_STATUSES.push(GroupFulfillmentStatus.PACKED);
    if (TERMINAL_OR_PACKED_STATUSES.includes(group.fulfillment_status)) return;

    const stillFulfillableCount = await this.orderModel.countDocuments({
      consolidated_group_id: group._id,
      status: { $nin: notPackableStatuses() },
    });
    if (stillFulfillableCount > 0) return;

    await this.transitionFulfillmentStatus(
      groupId,
      GroupFulfillmentStatus.CANCELED,
      group.__v,
    );

    // Nhả giữ chỗ TỒN KHO để đơn khác không bị báo thiếu hàng giả.
    await this.releaseReservation(groupId);

    // Nhả giữ chỗ thùng: kế hoạch đang hoạt động (chưa đóng) bị thay. Đã bắt đầu
    // đóng thì GIỮ kế hoạch tới khi tháo xong các kiện.
    if (!options.keepPackingPlan) await this.deactivatePackingPlan(group._id);

    const { title, message } =
      this.notificationsService.buildGroupAutoCanceledMessage({ groupCode: groupCodeLabel(group.group_code) });
    await this.notificationsService.notify({
      recipientRole: UserRole.STORE_OWNER,
      type: NotificationType.GROUP_AUTO_CANCELED,
      severity: 'warning',
      title,
      message,
      relatedEntityType: 'order_group',
      relatedEntityId: groupId,
    });
    await this.notificationsService.notify({
      recipientRole: UserRole.ADMIN,
      type: NotificationType.GROUP_AUTO_CANCELED,
      severity: 'warning',
      title,
      message,
      relatedEntityType: 'order_group',
      relatedEntityId: groupId,
    });
    if (group.assigned_staff_id) {
      await this.notificationsService.notify({
        recipientUserId: group.assigned_staff_id.toString(),
        type: NotificationType.GROUP_AUTO_CANCELED,
        severity: 'warning',
        title,
        message,
        relatedEntityType: 'order_group',
        relatedEntityId: groupId,
      });
    }

    this.logger.warn(
      `Order Group ${groupId}: tự động hủy (N1) — mọi đơn trong nhóm đã không còn fulfill được.`,
    );
  }

  // Chức năng: Bớt món khỏi số đã lấy (từ khâu đóng gói): trả kệ thì cộng lại tồn đúng ô, ghi pick_event âm.
  /**
   * ===================================================================
   * Điều chỉnh "đã lấy" từ khâu đóng gói
   * ===================================================================
   * Bớt `quantity` món của SKU khỏi lượt lấy hiện tại: chia theo các ô đã lấy
   * (ròng theo pick_events, kể cả điều chỉnh trước đó). `restock=true` → cộng
   * lại tồn đúng ô + ghi sổ kho (tháo kiện trả kệ); `restock=false` → món bị
   * loại (hỏng/thiếu), không cộng tồn. Luôn ghi pick_event ÂM để mọi phép đếm
   * "đã lấy" (phân bổ đơn, confirmPicked, lấy hàng tiếp) khớp hàng thật.
   * Chạy TRONG transaction của caller. Trả số món đã nhập lại kho.
   * ===================================================================
   */
  async adjustPickedUnits(
    groupId: string,
    lines: { sku: string; quantity: number }[],
    options: {
      restock: boolean;
      kind: 'pack_issue' | 'pick_damage' | 'unpack' | 'cancel_return' | 'reject_return';
      note: string;
      actorId: string;
      session: ClientSession;
    },
  ): Promise<{
    restocked: number;
    withoutLocation: number;
    /** Từng phần đã cộng lại tồn: SKU, số lượng, ô (để báo kho đem đúng chỗ). */
    returned: { sku: string; quantity: number; binLocationId: Types.ObjectId | null }[];
  }> {
    const { session } = options;
    const group = await this.loadGroupOrThrow(groupId);
    const masters = await resolveMasterSkus(
      this.mappingModel,
      group.platform,
      group.shop_id,
      Array.from(new Set(lines.map((l) => l.sku))),
    );
    let restocked = 0;
    let withoutLocation = 0;
    const returned: { sku: string; quantity: number; binLocationId: Types.ObjectId | null }[] = [];
    for (const { sku, quantity } of lines) {
      if (quantity <= 0) continue;
      const events = await this.pickEventModel
        .find({ order_group_id: group._id, seller_sku: sku, ...this.roundFilter(group.pick_round), restocked_at: null })
        .session(session)
        .lean();
      // Ròng theo (kho, ô) — ô lấy sau cùng trả trước (giống thứ tự lấy ra khỏi giỏ).
      const net = new Map<string, { warehouse: Types.ObjectId; bin: Types.ObjectId | null; qty: number; last: number; events: typeof events }>();
      for (const e of events) {
        if (!e.warehouse_id) continue;
        const bin = e.bin_location_id ?? null;
        const key = `${e.warehouse_id.toString()}|${bin?.toString() ?? '-'}`;
        const cur = net.get(key) ?? { warehouse: e.warehouse_id, bin, qty: 0, last: 0, events: [] };
        cur.qty += e.scanned_quantity;
        cur.last = Math.max(cur.last, e.created_at?.getTime() ?? 0);
        cur.events.push(e);
        net.set(key, cur);
      }
      let left = quantity;
      for (const line of [...net.values()].filter((l) => l.qty > 0).sort((a, b) => b.last - a.last)) {
        if (left === 0) break;
        const take = Math.min(left, line.qty);
        let remainingAfter = 0;
        // Lô của các món rời giỏ (lô lấy sau cùng trước); trả kệ thì cộng lại đúng lô.
        let lotAllocations = takeFromLots(netLotsInHand(line.events), take).allocations;
        if (options.restock) {
          const doc = await this.skuBinAssignmentModel.findOneAndUpdate(
            {
              warehouse_id: line.warehouse,
              ...stockFilterFor(masters.get(sku), group.platform, group.shop_id, sku),
              ...(line.bin ? { bin_location_id: line.bin } : {}),
            },
            { $inc: { quantity_on_hand: take } },
            { returnDocument: 'after', session },
          );
          if (doc) {
            remainingAfter = doc.quantity_on_hand;
            lotAllocations = await this.lots.restore(doc, take, lotAllocations, doc.quantity_on_hand - take, session);
            await this.inventoryMovementModel.create(
              [
                {
                  warehouse_id: doc.warehouse_id,
                  assignment_id: doc._id,
                  bin_location_id: doc.bin_location_id,
                  platform: doc.platform,
                  shop_id: doc.shop_id,
                  seller_sku: doc.seller_sku,
                  master_sku: doc.master_sku ?? null,
                  lot_allocations: lotAllocations,
                  type:
                    options.kind === 'cancel_return' || options.kind === 'reject_return'
                      ? options.kind
                      : 'cancel_unpack',
                  delta: take,
                  quantity_before: doc.quantity_on_hand - take,
                  quantity_after: doc.quantity_on_hand,
                  reason_code: null,
                  note: options.note,
                  ref_type: 'order_group',
                  ref_id: groupId,
                  actor_id: options.actorId,
                  created_at: new Date(),
                },
              ],
              { session },
            );
            restocked += take;
            returned.push({ sku, quantity: take, binLocationId: doc.bin_location_id });
          } else {
            // Dòng tồn đã bị xóa — hàng vẫn rời giỏ đóng gói, kho phải đối soát tay.
            withoutLocation += take;
          }
        }
        await this.pickEventModel.create(
          [
            {
              order_group_id: group._id,
              seller_sku: sku,
              scanned_quantity: -take,
              scan_method: 'manual',
              kind: options.kind,
              client_event_id: null,
              remaining_stock_after: remainingAfter,
              pick_round: group.pick_round,
              warehouse_id: line.warehouse,
              bin_location_id: line.bin,
              lot_allocations: lotAllocations,
            },
          ],
          { session },
        );
        left -= take;
      }
      // Bộ đếm "đã lấy" của giữ chỗ phải giảm theo — không thì reconcile không giữ chỗ món thay.
      await this.stockReservationService.unconsume(
        groupId,
        stockKeyOf(masters.get(sku), group.platform, group.shop_id, sku),
        quantity,
        session,
      );
      if (left > 0) {
        // Lần quét cũ không lưu kho/ô: vẫn bớt "đã lấy" nhưng không biết trả về đâu.
        withoutLocation += options.restock ? left : 0;
        await this.pickEventModel.create(
          [
            {
              order_group_id: group._id,
              seller_sku: sku,
              scanned_quantity: -left,
              scan_method: 'manual',
              kind: options.kind,
              client_event_id: null,
              remaining_stock_after: 0,
              pick_round: group.pick_round,
              warehouse_id: null,
              bin_location_id: null,
              restocked_at: new Date(),
            },
          ],
          { session },
        );
      }
    }
    return { restocked, withoutLocation, returned };
  }

  // Chức năng: Đơn bị hủy khi chưa đóng: trả phần hàng đã lấy dư (của đơn bị hủy) về kệ.
  /**
   * ===================================================================
   * Đơn bị hủy khi nhóm CHƯA bắt đầu đóng
   * ===================================================================
   * Hàng đã lấy vượt nhu cầu của các đơn CÒN LẠI (= hàng của đơn bị hủy) tự
   * cộng lại tồn đúng ô đã lấy, ghi sổ kho `cancel_return`, rồi báo Warehouse
   * Staff đem hàng trong giỏ trả về đúng ô (tự cộng tồn + báo kho,
   * giống decide-partial từ chối). Gọi lại không cộng 2 lần (lần sau dư = 0).
   * Trả số món đã trả kệ.
   * ===================================================================
   */
  async returnSurplusPickedUnits(groupId: string, actorId = 'system'): Promise<number> {
    const group = await this.loadGroupOrThrow(groupId);
    const picked = await this.getPickedSkuQuantities(group);
    if (picked.size === 0) return 0;
    let ordered: Map<string, number>;
    try {
      ordered = await this.getOrderedSkuQuantities(group);
    } catch (error: unknown) {
      // Mọi đơn đều hủy → toàn bộ hàng đã lấy là dư.
      if (error instanceof AppException && error.errorCode === ORD_GROUP_ERROR_CODES.ALL_ORDERS_CANCELED) {
        ordered = new Map();
      } else throw error;
    }
    const lines = [...picked]
      .map(([sku, qty]) => ({ sku, quantity: qty - (ordered.get(sku) ?? 0) }))
      .filter((l) => l.quantity > 0);
    if (lines.length === 0) return 0;

    const session = await this.connection.startSession();
    let result: Awaited<ReturnType<OrderGroupsService['adjustPickedUnits']>>;
    try {
      result = await session.withTransaction(() =>
        this.adjustPickedUnits(groupId, lines, {
          restock: true,
          kind: 'cancel_return',
          note: 'Đơn bị hủy trước khi đóng gói — trả hàng đã lấy về kệ',
          actorId,
          session,
        }),
      );
    } finally {
      await session.endSession();
    }

    const binIds = result.returned.flatMap((r) => (r.binLocationId ? [r.binLocationId] : []));
    const bins = binIds.length
      ? await this.binLocationModel.find({ _id: { $in: binIds } }).select('bin_code').lean()
      : [];
    const codeOf = new Map(bins.map((b) => [b._id.toString(), b.bin_code]));
    const parts = result.returned.map(
      (r) => `${r.sku} ×${String(r.quantity)} → ô ${r.binLocationId ? (codeOf.get(r.binLocationId.toString()) ?? '?') : '?'}`,
    );
    if (result.withoutLocation > 0) {
      parts.push(`${String(result.withoutLocation)} món không rõ ô (lần quét cũ) — đặt lại kệ và đối soát tay`);
    }
    const message = `Đơn trong nhóm vừa bị hủy. Đem hàng đã lấy trong giỏ trả về kệ: ${parts.join('; ')}. Tồn trên hệ thống đã được cộng lại.`;
    const recipients: { recipientRole?: UserRole; recipientUserId?: string }[] = [
      { recipientRole: UserRole.WAREHOUSE_STAFF },
    ];
    if (group.assigned_staff_id) recipients.push({ recipientUserId: group.assigned_staff_id.toString() });
    for (const r of recipients) {
      try {
        await this.notificationsService.notify({
          ...r,
          type: NotificationType.RETURN_TO_SHELF,
          severity: 'warning',
          title: 'Trả hàng đã lấy về kệ',
          message,
          relatedEntityType: 'order_group',
          relatedEntityId: groupId,
        });
      } catch (error: unknown) {
        this.logger.warn(`Gửi thông báo trả kệ thất bại: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    const units = result.restocked + result.withoutLocation;
    this.logger.warn(`Order Group ${groupId}: đơn hủy trước khi đóng — trả ${String(units)} món đã lấy về kệ.`);
    return units;
  }

  // Chức năng: Lấy 1 món thay từ kệ ngay tại bàn đóng gói (món cũ hỏng / thiếu / sai): trừ tồn, ghi sổ kho.
  /**
   * Lấy 1 món THAY từ kệ ngay tại bàn đóng gói (món cũ hỏng/
   * thiếu/sai). Trừ tồn có điều kiện như pick-item, ghi sổ kho `pack_replace` và
   * pick_event dương. Chạy TRONG transaction của caller.
   */
  async takeReplacementUnit(
    groupId: string,
    sku: string,
    warehouseId: string,
    binLocationId: string | undefined,
    actorId: string,
    session: ClientSession,
  ): Promise<{ binLocationId: string; remainingStock: number }> {
    const group = await this.loadGroupOrThrow(groupId);
    const masterSku = (await resolveMasterSkus(this.mappingModel, group.platform, group.shop_id, [sku])).get(sku);
    const scope = {
      warehouse_id: new Types.ObjectId(warehouseId),
      ...stockFilterFor(masterSku, group.platform, group.shop_id, sku),
      ...(binLocationId ? { bin_location_id: new Types.ObjectId(binLocationId) } : {}),
    };
    // Món thay cũng lấy ở ô có lô cũ nhất (FIFO).
    const fifoId = binLocationId ? null : await this.pickFifoAssignmentId(scope, 1, session);
    const doc = await this.skuBinAssignmentModel.findOneAndUpdate(
      { ...scope, ...(fifoId ? { _id: fifoId } : {}), quantity_on_hand: { $gte: 1 } },
      { $inc: { quantity_on_hand: -1 } },
      { returnDocument: 'after', session },
    );
    if (!doc) {
      throw new AppException(
        ORD_GROUP_ERROR_CODES.INSUFFICIENT_STOCK,
        `Kho "${warehouseId}" không còn "${sku}" để lấy món thay — chọn "trả về lấy hàng" hoặc báo thiếu hàng.`,
        HttpStatus.CONFLICT,
        { sku, warehouseId, binLocationId: binLocationId ?? null },
      );
    }
    const replacementLots = await this.lots.consume(doc, 1, doc.quantity_on_hand + 1, session);
    await this.inventoryMovementModel.create(
      [
        {
          warehouse_id: doc.warehouse_id,
          assignment_id: doc._id,
          bin_location_id: doc.bin_location_id,
          platform: doc.platform,
          shop_id: doc.shop_id,
          seller_sku: doc.seller_sku,
          master_sku: doc.master_sku ?? null,
          type: 'pack_replace',
          lot_allocations: replacementLots,
          delta: -1,
          quantity_before: doc.quantity_on_hand + 1,
          quantity_after: doc.quantity_on_hand,
          reason_code: null,
          note: 'Lấy món thay lúc đóng gói',
          ref_type: 'order_group',
          ref_id: groupId,
          actor_id: actorId,
          created_at: new Date(),
        },
      ],
      { session },
    );
    await this.pickEventModel.create(
      [
        {
          order_group_id: group._id,
          seller_sku: sku,
          scanned_quantity: 1,
          scan_method: 'manual',
          kind: 'pack_replace',
          client_event_id: null,
          remaining_stock_after: doc.quantity_on_hand,
          pick_round: group.pick_round,
          warehouse_id: doc.warehouse_id,
          bin_location_id: doc.bin_location_id,
          lot_allocations: replacementLots,
        },
      ],
      { session },
    );
    await this.stockReservationService.recordPicked(
      groupId,
      stockKeyOf(masterSku, group.platform, group.shop_id, sku),
      1,
      session,
    );
    return { binLocationId: doc.bin_location_id.toString(), remainingStock: doc.quantity_on_hand };
  }

  // Chức năng: Món hỏng còn trên kệ: xuất hủy khỏi ô, ghi sổ kho lý do hỏng.
  /**
   * Món hỏng CÒN TRÊN KỆ (chưa quét): trừ `quantity` xuất hủy khỏi ô, ghi sổ kho `adjust` lý do
   * `damaged`. Món thay được quét như bình thường (pick-item) nên mỗi món hỏng tốn 2 trong kho.
   * Trừ có điều kiện đủ tồn (như pick-item). Chạy TRONG transaction của caller.
   */
  async writeOffDamagedUnits(
    groupId: string,
    sku: string,
    quantity: number,
    warehouseId: string,
    binLocationId: string | undefined,
    actorId: string,
    note: string,
    session: ClientSession,
  ): Promise<{ binLocationId: string; remainingStock: number }> {
    const group = await this.loadGroupOrThrow(groupId);
    const masterSku = (await resolveMasterSkus(this.mappingModel, group.platform, group.shop_id, [sku])).get(sku);
    const scope = {
      warehouse_id: new Types.ObjectId(warehouseId),
      ...stockFilterFor(masterSku, group.platform, group.shop_id, sku),
      ...(binLocationId ? { bin_location_id: new Types.ObjectId(binLocationId) } : {}),
    };
    const fifoId = binLocationId ? null : await this.pickFifoAssignmentId(scope, quantity, session);
    const doc = await this.skuBinAssignmentModel.findOneAndUpdate(
      { ...scope, ...(fifoId ? { _id: fifoId } : {}), quantity_on_hand: { $gte: quantity } },
      { $inc: { quantity_on_hand: -quantity } },
      { returnDocument: 'after', session },
    );
    if (!doc) {
      throw new AppException(
        ORD_GROUP_ERROR_CODES.INSUFFICIENT_STOCK,
        `Ô không còn đủ ${String(quantity)} "${sku}" để xuất hủy — kiểm kê lại ô hoặc chọn ô khác.`,
        HttpStatus.CONFLICT,
        { sku, warehouseId, binLocationId: binLocationId ?? null },
      );
    }
    const lotAllocations = await this.lots.consume(doc, quantity, doc.quantity_on_hand + quantity, session);
    await this.inventoryMovementModel.create(
      [
        {
          warehouse_id: doc.warehouse_id,
          assignment_id: doc._id,
          bin_location_id: doc.bin_location_id,
          platform: doc.platform,
          shop_id: doc.shop_id,
          seller_sku: doc.seller_sku,
          master_sku: doc.master_sku ?? null,
          type: 'adjust',
          lot_allocations: lotAllocations,
          delta: -quantity,
          quantity_before: doc.quantity_on_hand + quantity,
          quantity_after: doc.quantity_on_hand,
          reason_code: 'damaged',
          note,
          ref_type: 'order_group',
          ref_id: groupId,
          actor_id: actorId,
          created_at: new Date(),
        },
      ],
      { session },
    );
    return { binLocationId: doc.bin_location_id.toString(), remainingStock: doc.quantity_on_hand };
  }

  // Chức năng: Số đã lấy thật theo SKU của nhóm (dùng cho phiếu hoàn khi giao thất bại).
  /**
   * Số đã lấy THẬT theo SKU của đơn (lượt hiện tại, đã trừ món rút ra khi đóng
   * gói / trả kệ) — cho phiếu hoàn khi giao thất bại. Đọc pick_events nên mang đúng mã SKU
   * trong đơn, không phải mã SKU của dòng tồn gộp chung.
   */
  async getPickedQuantitiesForGroup(groupId: string): Promise<Map<string, number>> {
    return this.getPickedSkuQuantities(await this.loadGroupOrThrow(groupId));
  }

  // Chức năng: Các lô và giá nhập bình quân mỗi SKU của hàng nhóm đã lấy (dùng khi nhập lại hàng hoàn, tính giá vốn).
  /**
   * Lô của hàng nhóm đang giữ (đã lấy − đã trả kệ) theo SKU, kèm giá nhập bình quân 1 cái.
   * Giá đọc ở lô để sửa giá thì số đúng theo; không còn lô thì dùng giá chụp lúc lấy.
   * SKU có phần không rõ lô hoặc lô chưa có giá thì `cost` là null, không coi là 0 đồng.
   */
  async getPickedLots(groupId: string): Promise<Map<string, PickedLots>> {
    const group = await this.loadGroupOrThrow(groupId);
    const events = await this.pickEventModel.find({ order_group_id: group._id, ...this.roundFilter(group.pick_round), restocked_at: null }).lean();
    const bySku = new Map<string, typeof events>();
    for (const e of events) bySku.set(e.seller_sku, [...(bySku.get(e.seller_sku) ?? []), e]);
    const inHand = [...bySku]
      .map(([sku, rows]) => ({ sku, picked: rows.reduce((sum, e) => sum + e.scanned_quantity, 0), lots: netLotsInHand(rows) }))
      .filter((x) => x.picked > 0);
    const out = new Map<string, PickedLots>();
    for (const { sku, picked, lots } of inHand) {
      const priced = await this.lots.withCurrentCosts(lots);
      const allLotsKnown = lots.reduce((sum, l) => sum + l.quantity, 0) === picked;
      out.set(sku, { cost: allLotsKnown ? averageUnitCost(priced) : unitCostOf(null), lots: priced });
    }
    return out;
  }

  // Chức năng: Số lượng đặt theo SKU của nhóm (dùng khi nhận hàng hoàn).
  /** Số lượng ĐẶT theo SKU của group (đã loại đơn/món hủy) — cho luồng nhận hàng hoàn. */
  async getOrderedQuantitiesForGroup(groupId: string): Promise<Map<string, number>> {
    return this.getOrderedSkuQuantities(await this.loadGroupOrThrow(groupId));
  }

  // Chức năng: Nhóm chờ khách xác nhận giao thiếu: mọi đơn đã trả lời hoặc quá hạn → đi tiếp sang Đã lấy xong.
  /**
   * Nhóm đang chờ khách AURELLE xác nhận giao thiếu (`customer_confirmation`): mọi đơn
   * cần hỏi đã trả lời (đồng ý = `short_ship_decision: accepted`, hủy = đơn `canceled`) HOẶC quá hạn
   * (= tự đồng ý) → sang picked để đóng gói phần có sẵn. Gọi sau mỗi lần đồng bộ đơn của nhóm và từ
   * cron. Trả true khi vừa mở khóa. Nhóm đã bị hủy hết đơn thì luồng hủy nhóm lo, không làm gì.
   */
  async resolveCustomerConfirmation(groupId: string, now = new Date()): Promise<boolean> {
    const group = await this.orderGroupModel.findById(groupId);
    const pending = group?.customer_confirmation;
    if (!group || !pending || group.fulfillment_status !== GroupFulfillmentStatus.PARTIAL_NEEDS_REVIEW) return false;
    const expired = pending.deadline_at.getTime() <= now.getTime();
    const orders = await this.orderModel
      .find({ _id: { $in: pending.order_ids } })
      .select('_id status short_ship_decision')
      .lean();
    const waiting = orders.filter((o) => o.status !== OrderStatus.CANCELED && o.short_ship_decision !== 'accepted');
    if (waiting.length > 0 && !expired) return false;
    if (pending.express) return this.resolveExpressConfirmation(groupId, waiting.map((o) => String(o._id)), expired);
    const stillPackable = await this.orderModel.exists({
      consolidated_group_id: group._id,
      status: { $nin: notPackableStatuses() },
    });
    if (!stillPackable) return false;
    try {
      await this.transitionFulfillmentStatus(groupId, GroupFulfillmentStatus.PICKED, group.__v);
    } catch (error: unknown) {
      // Có thao tác khác vừa đổi nhóm (VD kho bấm Lấy lại) — lượt cron sau xét lại.
      this.logger.warn(`Mở khóa nhóm ${groupId} sau xác nhận của khách chưa được: ${error instanceof Error ? error.message : String(error)}`);
      return false;
    }
    await this.orderGroupModel.updateOne({ _id: group._id }, { $set: { customer_confirmation: null } });
    const canceled = orders.filter((o) => o.status === OrderStatus.CANCELED).length;
    const accepted = orders.length - canceled - waiting.length;
    await recordActivity(this.activityLogModel, {
      category: 'picking',
      action: 'order_group.customer_confirmation_resolved',
      summary: waiting.length > 0
        ? `Quá ${String(Math.round((pending.deadline_at.getTime() - pending.requested_at.getTime()) / 3_600_000))} giờ khách chưa trả lời — tự giao phần có sẵn (${String(waiting.length)} đơn)`
        : `Khách đã trả lời đề nghị giao thiếu: ${String(accepted)} đồng ý, ${String(canceled)} hủy — chuyển sang đóng gói`,
      orderGroupId: group._id,
      entityType: 'order_group',
      entityId: group._id,
      fromStatus: GroupFulfillmentStatus.PARTIAL_NEEDS_REVIEW,
      toStatus: GroupFulfillmentStatus.PICKED,
    });
    // Đơn chưa trả lời mà quá hạn → coi như đồng ý (để màn đơn không còn "chờ khách").
    if (waiting.length > 0) {
      await this.orderModel.updateMany(
        { _id: { $in: waiting.map((o) => o._id) } },
        { $set: { short_ship_decision: 'accepted' } },
      );
    }
    return true;
  }

  // Chức năng: Hỏa tốc thiếu hàng: quá 30 phút khách chưa chọn → tự hủy đơn; khách đồng ý → nhóm đi tiếp.
  /**
   * Hỏa tốc thiếu hàng: quá 30 phút khách chưa chọn → TỰ HỦY các đơn đó (báo website, mail báo hủy,
   * nhả giữ chỗ, trả hàng đã lấy về kệ qua luồng hủy đơn). Đơn khách đồng ý → nhóm đi tiếp: đã lấy đủ phần còn lại
   * thì sang picked, chưa thì về picking với `short_allowance` để "Hoàn tất lấy hàng" cho thiếu đúng các món này.
   */
  private async resolveExpressConfirmation(groupId: string, waitingOrderIds: string[], expired: boolean): Promise<boolean> {
    if (expired) {
      for (const orderId of waitingOrderIds) {
        await this.sellerCancelOrder(orderId, EXPRESS_TIMEOUT_CANCEL_REASON, null).catch((error: unknown) => {
          this.logger.error(`Tự hủy đơn hỏa tốc ${orderId} quá hạn xác nhận lỗi: ${error instanceof Error ? error.message : String(error)}`);
        });
      }
    }
    const group = await this.orderGroupModel.findById(groupId);
    const pending = group?.customer_confirmation;
    if (!group || !pending) return false;
    if (group.fulfillment_status !== GroupFulfillmentStatus.PARTIAL_NEEDS_REVIEW) {
      await this.orderGroupModel.updateOne({ _id: group._id }, { $set: { customer_confirmation: null } });
      return true;
    }
    const active = await this.orderModel
      .find({ consolidated_group_id: group._id, status: { $nin: notPackableStatuses() } })
      .select('_id')
      .lean();
    if (active.length === 0) return false;
    const activeIds = new Set(active.map((o) => String(o._id)));
    const allowance = (pending.short_items ?? []).filter((i) => activeIds.has(i.order_id));
    const ordered = applyShortAllowance(await this.getOrderedSkuQuantities(group), allowance);
    const picked = await this.getPickedSkuQuantities(group);
    const done = [...ordered].every(([sku, need]) => (picked.get(sku) ?? 0) >= need);
    const target = done ? GroupFulfillmentStatus.PICKED : GroupFulfillmentStatus.PICKING;
    try {
      await this.transitionFulfillmentStatus(groupId, target, group.__v);
    } catch (error: unknown) {
      this.logger.warn(`Mở khóa nhóm hỏa tốc ${groupId} sau xác nhận của khách chưa được: ${error instanceof Error ? error.message : String(error)}`);
      return false;
    }
    await this.orderGroupModel.updateOne(
      { _id: group._id },
      { $set: { customer_confirmation: null, missing_report: null, short_allowance: { pick_round: group.pick_round, items: allowance } } },
    );
    await recordActivity(this.activityLogModel, {
      category: 'picking',
      action: 'order_group.customer_confirmation_resolved',
      summary: done
        ? 'Khách đồng ý nhận phần còn lại của đơn hỏa tốc — chuyển sang đóng gói'
        : 'Khách đồng ý nhận phần còn lại của đơn hỏa tốc — tiếp tục lấy các món còn lại',
      orderGroupId: group._id,
      entityType: 'order_group',
      entityId: group._id,
      fromStatus: GroupFulfillmentStatus.PARTIAL_NEEDS_REVIEW,
      toStatus: target,
    });
    return true;
  }

  // Chức năng: Cron: nhóm chờ khách xác nhận đã quá hạn → tự giao phần có sẵn.
  /** cron: nhóm chờ khách xác nhận đã quá hạn → tự giao phần có sẵn. */
  async resolveExpiredCustomerConfirmations(now = new Date()): Promise<number> {
    const due = await this.orderGroupModel
      .find({
        fulfillment_status: GroupFulfillmentStatus.PARTIAL_NEEDS_REVIEW,
        'customer_confirmation.deadline_at': { $lte: now },
      })
      .select('_id')
      .limit(100)
      .lean();
    let resolved = 0;
    for (const g of due) {
      if (await this.resolveCustomerConfirmation(g._id.toString(), now)) resolved += 1;
    }
    return resolved;
  }

  // Chức năng: Khi 1 đơn trong nhóm bị hủy / sự cố: hủy nhóm nếu hết đơn, còn đơn thì bỏ kế hoạch đóng gói cũ.
  /**
   * Điểm vào DUY NHẤT khi 1 đơn trong nhóm chuyển sang
   * trạng thái không fulfill được: hủy cả nhóm nếu hết đơn (N1), còn đơn
   * khác thì vô hiệu phương án đóng gói đang có (nếu có) vì nó vẫn chứa
   * hàng của đơn đã hủy.
   */
  async handleOrderBecameUnfulfillable(groupId: string): Promise<void> {
    // Hàng đã rời kho (đã giao hãng, đã giao khách, đang hoàn, mất trên đường): không còn kiện để tháo.
    const left = await this.orderGroupModel.exists({
      _id: groupId,
      $or: [{ fulfillment_status: { $in: LEFT_WAREHOUSE_GROUP_STATUSES } }, { lost_in_transit: true }],
    });
    if (left) return;
    // Đã bắt đầu đóng (kế hoạch packing/packed): KHÔNG thay cả kế
    // hoạch — mỗi đơn có kiện riêng nên chỉ kiện của đơn bị hủy phải tháo.
    const sessionStarted = await this.markCanceledOrdersForUnpack(groupId);
    if (!sessionStarted) await this.returnSurplusIfPicking(groupId);
    await this.cancelIfAllOrdersUnfulfillable(groupId, { keepPackingPlan: sessionStarted });
    if (!sessionStarted) await this.invalidateStalePackagingPlan(groupId);
    // Hủy MỘT PHẦN: giữ chỗ tính lại theo số đặt của đơn còn lại
    // (không giữ phần của đơn đã hủy). Nhóm đã hủy hết thì đã nhả ở trên.
    const after = await this.orderGroupModel.findById(groupId);
    if (after && after.fulfillment_status !== GroupFulfillmentStatus.CANCELED) {
      await this.reconcileReservation(groupId);
    }
  }

  // Chức năng: Xử lý lại nhóm sau khi 1 đơn bị hủy rồi xoá cờ chờ xử lý của đơn.
  /**
   * Xử lý nhóm sau khi 1 đơn bị hủy, xong thì xoá cờ `group_resync_pending` của các đơn
   * trong nhóm. Lỗi chỉ ghi log: đơn đã hủy, cron `resyncPendingCanceledGroups` sẽ thử lại.
   */
  async resyncGroupAfterCancel(groupId: string): Promise<boolean> {
    try {
      await this.handleOrderBecameUnfulfillable(groupId);
      await this.orderModel.updateMany(
        { consolidated_group_id: new Types.ObjectId(groupId), group_resync_pending: true },
        { $unset: { group_resync_pending: 1 } },
      );
      return true;
    } catch (error: unknown) {
      this.logger.error(
        `Xử lý nhóm ${groupId} sau khi hủy đơn thất bại — cron sẽ thử lại: ${error instanceof Error ? error.message : String(error)}`,
      );
      return false;
    }
  }

  // Chức năng: Cron: nhóm còn đang xử lý mà không còn đơn hiệu lực → hủy nhóm đúng luồng hủy đơn.
  /**
   * Lưới an toàn thứ hai: nhóm còn ở bước xử lý (chờ lấy → đã đóng) mà KHÔNG còn đơn nào
   * fulfill được (mọi đơn đã hủy / sự cố, hoặc đơn đã bị xoá khỏi DB) → đi đúng đường hủy đơn
   * (`handleOrderBecameUnfulfillable`: trả hàng đã lấy về kệ, tháo kiện, hủy nhóm, nhả giữ chỗ).
   * Hook lúc đồng bộ chỉ chạy khi đơn được kéo về đúng lúc đổi trạng thái; đơn hủy trước khi có hook,
   * shop đã ngắt kết nối hoặc đơn bị script xoá thì nhóm treo "Đang lấy hàng" mãi — hàm này bắt các ca đó.
   * Bỏ qua nhóm mới tạo < `minAgeMs` (đơn có thể chưa kịp gắn nhóm). Trả số nhóm đã xử lý.
   */
  async cancelGroupsWithoutActiveOrders(limit = 100, minAgeMs = 10 * 60 * 1000): Promise<{ groups: number; failed: number }> {
    const candidates = await this.orderGroupModel
      .find({
        fulfillment_status: { $in: GROUP_STATUSES_NEEDING_ACTIVE_ORDERS },
        created_at: { $lt: new Date(Date.now() - minAgeMs) },
      })
      .select('_id')
      .sort({ updated_at: 1 })
      .lean();
    if (candidates.length === 0) return { groups: 0, failed: 0 };
    const withActive = new Set<string>();
    for (let i = 0; i < candidates.length; i += 500) {
      const ids = candidates.slice(i, i + 500).map((g) => g._id);
      const active = await this.orderModel.distinct('consolidated_group_id', {
        consolidated_group_id: { $in: ids },
        status: { $nin: notPackableStatuses() },
      });
      for (const id of active) withActive.add(String(id));
    }
    const stale = candidates.filter((g) => !withActive.has(String(g._id))).slice(0, limit);
    let failed = 0;
    for (const g of stale) {
      const id = String(g._id);
      try {
        await this.handleOrderBecameUnfulfillable(id);
      } catch (error: unknown) {
        failed += 1;
        this.logger.error(
          `Hủy nhóm ${id} không còn đơn hợp lệ thất bại — lượt sau thử lại: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
    return { groups: stale.length, failed };
  }

  // Chức năng: Cron: đơn đã hủy mà nhóm chưa xử lý xong → xử lý lại nhóm.
  /** Lưới an toàn: đơn đã hủy mà nhóm chưa xử lý xong (cờ còn bật) → xử lý lại nhóm. */
  async resyncPendingCanceledGroups(limit = 100): Promise<{ groups: number; failed: number }> {
    const pending = await this.orderModel
      .find({ group_resync_pending: true })
      .select('consolidated_group_id')
      .limit(limit)
      .lean();
    const groupIds = [...new Set(pending.flatMap((o) => (o.consolidated_group_id ? [String(o.consolidated_group_id)] : [])))];
    let failed = 0;
    for (const id of groupIds) if (!(await this.resyncGroupAfterCancel(id))) failed += 1;
    // Đơn không còn nhóm thì không còn gì để xử lý.
    const orphanIds = pending.filter((o) => !o.consolidated_group_id).map((o) => o._id);
    if (orphanIds.length > 0) await this.orderModel.updateMany({ _id: { $in: orphanIds } }, { $unset: { group_resync_pending: 1 } });
    return { groups: groupIds.length, failed };
  }

  // Chức năng: Nhóm đã lấy hàng nhưng chưa đóng: trả phần dư về kệ (sau khi có đơn bị hủy).
  /** Nhóm đã có hàng lấy ra nhưng chưa bắt đầu đóng → trả phần dư về kệ. Best-effort. */
  private async returnSurplusIfPicking(groupId: string): Promise<void> {
    const group = await this.orderGroupModel.findById(groupId);
    const states: GroupFulfillmentStatus[] = [
      GroupFulfillmentStatus.PICKING,
      // Đơn hủy lúc đang chờ khách xác nhận thiếu hàng: hàng đã lấy cũng phải về kệ.
      GroupFulfillmentStatus.PARTIAL_NEEDS_REVIEW,
      GroupFulfillmentStatus.PICKED,
      GroupFulfillmentStatus.PENDING_APPROVAL,
      GroupFulfillmentStatus.APPROVED_FOR_PACKING,
    ];
    if (!group || !states.includes(group.fulfillment_status)) return;
    try {
      await this.returnSurplusPickedUnits(groupId);
    } catch (error: unknown) {
      this.logger.error(
        `Trả hàng dư về kệ cho nhóm ${groupId} thất bại (không chặn hủy đơn): ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  // Chức năng: Nhóm đang đóng gói mà có đơn bị hủy: đánh dấu kiện của đơn đó cần tháo ra trả kệ.
  /**
   * Kế hoạch đã vào phiên đóng (packing/packed): đơn bị hủy →
   * đơn trong kế hoạch thành `canceled`, mọi kiện của đơn thành `to_unpack`
   * (kể cả kiện chưa niêm phong — hàng đã lấy ra khỏi kệ vẫn phải trả về).
   * Trả true nếu nhóm đang có phiên đóng (dù có thay đổi gì hay không).
   */
  private async markCanceledOrdersForUnpack(groupId: string): Promise<boolean> {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const plan = await this.packingPlanModel
        .findOne({
          order_group_id: new Types.ObjectId(groupId),
          is_active: true,
          status: { $in: ['packing', 'packed'] },
        })
        .lean();
      if (!plan) return false;
      const dead = await this.orderModel
        .find({ consolidated_group_id: plan.order_group_id, status: { $in: notPackableStatuses() } })
        .select('_id')
        .lean();
      const deadIds = new Set(dead.map((o) => o._id.toString()));
      const now = new Date();
      let changed = 0;
      const orders = plan.orders.map((o) => {
        if (!deadIds.has(o.order_id.toString()) || o.status === 'canceled') return o;
        return Object.assign({}, o, {
          status: 'canceled' as const,
          cp_sat: o.cp_sat === 'pending' ? ('skipped' as const) : o.cp_sat,
          explanation: [...o.explanation, 'Đơn bị hủy sau khi đã bắt đầu đóng — các kiện của đơn phải tháo.'],
        });
      });
      const parcels = plan.parcels.map((p) => {
        // Kiện gộp nhiều đơn: 1 đơn trong kiện bị hủy là phải tháo cả kiện (đóng lại phần còn lại).
        const ids = p.order_ids && p.order_ids.length > 0 ? p.order_ids : [p.order_id];
        if (!ids.some((id) => deadIds.has(id.toString())) || p.status === 'to_unpack' || p.status === 'voided') return p;
        changed += 1;
        return Object.assign({}, p, {
          status: 'to_unpack' as const,
          unpack: {
            reason: 'Đơn bị hủy sau khi đã bắt đầu đóng gói',
            requested_at: now,
            box_condition: null,
            units_restocked: 0,
            recovered_materials: [],
            note: null,
            by: null,
            done_at: null,
          },
        });
      });
      if (changed === 0) return true;
      const res = await this.packingPlanModel.updateOne(
        { _id: plan._id, version: plan.version, is_active: true },
        { $set: { orders, parcels }, $inc: { version: 1 } },
      );
      if (res.matchedCount === 0) continue;

      const title = 'Cần tháo kiện của đơn đã hủy';
      const message = `${String(changed)} kiện của nhóm đơn có đơn vừa bị hủy sau khi đã bắt đầu đóng gói. Tháo kiện, trả hàng về kệ và ghi nhận tình trạng thùng.`;
      const recipients: { recipientRole?: UserRole; recipientUserId?: string }[] = [
        { recipientRole: UserRole.PACKAGING_STAFF },
      ];
      if (plan.assigned_packer_id) recipients.push({ recipientUserId: plan.assigned_packer_id.toString() });
      for (const r of recipients) {
        try {
          await this.notificationsService.notify({
            ...r,
            type: NotificationType.UNPACK_REQUIRED,
            severity: 'warning',
            title,
            message,
            relatedEntityType: 'order_group',
            relatedEntityId: groupId,
          });
        } catch (error: unknown) {
          this.logger.warn(`Gửi thông báo tháo kiện thất bại: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
      this.logger.warn(`Order Group ${groupId}: ${String(changed)} kiện chuyển "phải tháo" vì đơn bị hủy sau khi bắt đầu đóng.`);
      return true;
    }
    this.logger.warn(`Order Group ${groupId}: không đánh dấu được kiện phải tháo (kế hoạch đổi liên tục).`);
    return true;
  }

  // Chức năng: Nhóm quay lại lấy hàng (báo hỏng): bỏ kế hoạch đóng gói cũ.
  /** Cho luồng báo hỏng khi lấy hàng: nhóm quay lại lấy hàng thì kế hoạch đóng gói cũ không còn đúng. */
  async supersedePlansForRework(groupId: string): Promise<void> {
    await this.deactivatePackingPlan(new Types.ObjectId(groupId));
  }

  // Chức năng: Tắt kế hoạch đóng gói đang hoạt động (chưa đóng) và nhả giữ chỗ thùng.
  /** Kế hoạch đóng gói đang hoạt động (chưa đóng) → superseded, nhả giữ chỗ thùng. */
  private async deactivatePackingPlan(groupId: Types.ObjectId): Promise<void> {
    await this.packingPlanModel.updateMany(
      { order_group_id: groupId, is_active: true, status: { $ne: 'packed' } },
      { $set: { is_active: false, status: 'superseded' } },
    );
  }

  // Chức năng: Đưa nhóm từ chờ duyệt / chờ đóng về Đã lấy xong để tính lại kế hoạch đóng gói.
  private async invalidateStalePackagingPlan(groupId: string): Promise<void> {
    const group = await this.orderGroupModel.findById(groupId);
    if (!group) return;
    if (
      group.fulfillment_status !== GroupFulfillmentStatus.PENDING_APPROVAL &&
      group.fulfillment_status !== GroupFulfillmentStatus.APPROVED_FOR_PACKING
    ) {
      return; // chưa có phương án, hoặc đã packed/canceled — không có gì để vô hiệu
    }

    await this.transitionFulfillmentStatus(
      groupId,
      GroupFulfillmentStatus.PICKED,
      group.__v,
    );
    // Nhóm về `picked` + không còn kế hoạch hoạt động → cron packing tự tính lại.
    await this.deactivatePackingPlan(group._id);

    const { title, message } =
      this.notificationsService.buildPackagingPlanInvalidatedMessage({ groupCode: groupCodeLabel(group.group_code) });
    for (const recipientRole of [UserRole.PACKAGING_STAFF, UserRole.ADMIN]) {
      await this.notificationsService.notify({
        recipientRole,
        type: NotificationType.PACKAGING_PLAN_INVALIDATED,
        severity: 'warning',
        title,
        message,
        relatedEntityType: 'order_group',
        relatedEntityId: groupId,
      });
    }
    this.logger.warn(
      `Order Group ${groupId}: có đơn bị hủy sau khi có phương án đóng gói — đã vô hiệu hóa phương án, quay về picked để tính lại.`,
    );
  }

  // Chức năng: Kiểm 2 đơn khác website (AURELLE ↔ Chợ Phiên) có gộp chung nhóm được không (mọi SKU nối cùng SKU nội bộ).
  /**
   * Nhóm còn "mở" cho đơn mới nhập vào không? Chỉ khi
   * chưa quét xong (awaiting_packaging/picking); từ picked trở đi danh sách
   * đơn đã bị khóa vì lượt lấy hàng và phương án đóng gói dựa trên nó.
   */
  /**
   * Đơn của shop KHÁC (AURELLE ↔ Chợ Phiên) chỉ gộp chung nhóm khi mọi SKU
   * của đơn mới + các đơn trong nhóm đều nối về CÙNG một SKU nội bộ ở mọi shop liên quan. Nhóm
   * mang platform/shop_id của một shop và tồn/hồ sơ SKU tra theo shop đó; SKU đã nối thì tồn
   * tính theo SKU nội bộ (chung mọi shop) nên tra ở shop nào cũng ra cùng kết quả.
   */
  async canShareGroupAcrossShops(
    order: { platform: MarketplacePlatform; shop_id: string; items: { sku: string }[] },
    sibling: { platform: MarketplacePlatform; shop_id: string; items: { sku: string }[]; consolidated_group_id?: Types.ObjectId | null },
  ): Promise<boolean> {
    const groupId = sibling.consolidated_group_id ?? null;
    const [members, group] = groupId
      ? await Promise.all([
        this.orderModel.find({ consolidated_group_id: groupId }).select('platform shop_id items.sku').lean(),
        this.orderGroupModel.findById(groupId).select('platform shop_id').lean(),
      ])
      : [[sibling], null];
    const owners = [order, sibling, ...members, ...(group ? [group] : [])];
    const shops = [...new Map(owners.map((o) => [`${o.platform}|${o.shop_id}`, o])).values()];
    const skus = [...new Set([order, ...members].flatMap((o) => o.items.map((i) => i.sku)))];
    if (skus.length === 0) return false;
    const maps = await Promise.all(shops.map((shop) => resolveMasterSkus(this.mappingModel, shop.platform, shop.shop_id, skus)));
    return skus.every((sku) => {
      const master = maps[0]?.get(sku);
      return master !== undefined && maps.every((map) => map.get(sku) === master);
    });
  }

  // Chức năng: Nhóm còn nhận đơn gom đến muộn không (tách tay thì không; theo trạng thái Admin cấu hình).
  async isGroupOpenForNewOrders(groupId: string): Promise<boolean> {
    const group = await this.orderGroupModel
      .findById(groupId)
      .select('fulfillment_status consolidation_closed')
      .lean();
    if (!group) return true; // document group chưa tạo (chờ backfill) — chưa có gì để khóa
    // Nhóm tách tay ra: đứng riêng, không tự nhận đơn gom đến muộn.
    if (group.consolidation_closed === true) return false;
    // Trạng thái còn nhận đơn gom đến muộn do Admin cấu hình
    // (mặc định awaiting_packaging + picking, như trước).
    return (orderSyncPolicy().consolidation.openGroupStatuses as string[]).includes(group.fulfillment_status);
  }

  // Chức năng: Điều kiện lọc pick_events theo lượt lấy hàng.
  roundFilter(round: number): Record<string, unknown> {
    // Event cũ (trước 21/09) không có field pick_round → coi là lượt 0.
    return round === 0 ? { pick_round: { $in: [0, null] } } : { pick_round: round };
  }

  // Chức năng: Người bán hủy 1 đơn website: đơn thành đã hủy, nhóm xử lý như đơn bị hủy, báo website cho khách.
  /**
   * NGƯỜI BÁN hủy 1 đơn AURELLE (hết hàng, sai địa chỉ…) khi hàng chưa rời kho.
   * Đơn thành `canceled` (raw `seller_canceled`), nhóm xử lý như đơn bị hủy (trả hàng dư về kệ,
   * tháo kiện nếu đang đóng, nhả giữ chỗ) và xếp hàng báo website: khách thấy "Người bán đã hủy đơn".
   */
  async sellerCancelOrder(orderId: string, reason: string, actorId: string | null = null): Promise<{ order_id: string; status: OrderStatus }> {
    if (!Types.ObjectId.isValid(orderId)) {
      throw new AppException(ORD_GROUP_ERROR_CODES.ORDER_NOT_FOUND, 'Không tìm thấy đơn hàng.', HttpStatus.NOT_FOUND, { orderId });
    }
    const order = await this.orderModel.findById(orderId).select('_id platform origin status consolidated_group_id').lean();
    if (!order) {
      throw new AppException(ORD_GROUP_ERROR_CODES.ORDER_NOT_FOUND, 'Không tìm thấy đơn hàng.', HttpStatus.NOT_FOUND, { orderId });
    }
    if (!UNFULFILLED_ORDER_STATUSES.includes(order.status)) this.sellerCancelNotAllowed('Đơn đã hủy hoặc đã giao cho vận chuyển.', { orderId });
    const group = order.consolidated_group_id ? await this.orderGroupModel.findById(order.consolidated_group_id).lean() : null;
    await this.sellerCancelOrders([order], group, reason, actorId);
    return { order_id: String(order._id), status: OrderStatus.CANCELED };
  }

  // Chức năng: Người bán hủy cả nhóm gộp với cùng lý do, trong 1 transaction.
  /**
   * NGƯỜI BÁN hủy mọi đơn còn xử lý của một nhóm gộp, cùng một lý do, trong một transaction.
   * `orderIds` là các đơn người bán đã thấy lúc xác nhận: nhóm vừa thêm/bớt đơn thì từ chối, không hủy đơn chưa ai xem.
   */
  async sellerCancelGroup(groupId: string, orderIds: string[], reason: string, actorId: string | null = null): Promise<{ group_id: string; order_ids: string[] }> {
    const group = await this.findOrderGroupById(groupId);
    const orders = await this.orderModel
      .find({ consolidated_group_id: group._id, status: { $in: UNFULFILLED_ORDER_STATUSES } })
      .select('_id platform origin status consolidated_group_id')
      .lean();
    const current = orders.map((o) => String(o._id)).sort();
    const seen = [...new Set(orderIds)].sort();
    if (current.length !== seen.length || current.some((id, i) => id !== seen[i])) {
      this.sellerCancelNotAllowed('Các đơn trong nhóm vừa thay đổi — tải lại trang rồi kiểm tra trước khi hủy.', { groupId });
    }
    await this.sellerCancelOrders(orders, group, reason, actorId);
    return { group_id: String(group._id), order_ids: current };
  }

  // Chức năng: Hỏa tốc quá hạn → tự hủy mọi đơn còn xử lý của nhóm theo luồng người bán hủy.
  /**
   * HỎA TỐC QUÁ HẠN ĐÓNG GÓI → TỰ HỦY. Cron SLA (express-order-sla.scheduler) gọi khi nhóm
   * hỏa tốc quá `packaging_deadline` mà chưa đóng xong. Hủy mọi đơn còn xử lý của nhóm bằng đúng luồng người bán hủy
   * (báo website "canceled_by_seller" → website gửi mail báo hủy, nhả giữ chỗ, hàng đã lấy trả về kệ khi nhóm tính lại).
   * Chỉ đơn website (AURELLE / Chợ Phiên); đơn sàn khác (Lazada đánh dấu hỏa tốc tay) không hủy được ở đây → trả 0.
   * `stillOpen` = các trạng thái "chưa đóng xong": đọc lại nhóm ngay trước khi hủy, nhóm vừa đóng xong thì thôi.
   */
  async autoCancelOverdueExpress(groupId: Types.ObjectId, stillOpen: GroupFulfillmentStatus[]): Promise<number> {
    const group = await this.orderGroupModel.findById(groupId).select('_id fulfillment_status').lean();
    if (!group || !stillOpen.includes(group.fulfillment_status)) return 0;
    const orders = await this.orderModel
      .find({ consolidated_group_id: group._id, status: { $in: UNFULFILLED_ORDER_STATUSES } })
      .select('_id platform origin status consolidated_group_id')
      .lean();
    if (orders.length === 0 || orders.some((o) => !isStorefrontPlatform(o.platform) || o.origin === 'replacement')) return 0;
    await this.sellerCancelOrders(orders, group, EXPRESS_PACK_OVERDUE_CANCEL_REASON, null);
    return orders.length;
  }

  // Chức năng: Tạo lỗi 409 khi không được phép hủy đơn.
  private sellerCancelNotAllowed(why: string, details: Record<string, unknown>): never {
    throw new AppException(ORD_GROUP_ERROR_CODES.SELLER_CANCEL_NOT_ALLOWED, why, HttpStatus.CONFLICT, details);
  }

  // Chức năng: Kiểm tra rồi hủy các đơn của 1 nhóm; 1 đơn không hủy được thì không hủy đơn nào.
  /** Kiểm tra + hủy các đơn (cùng một nhóm) rồi xử lý nhóm đúng một lần. Một đơn không hủy được thì không đơn nào bị hủy. */
  private async sellerCancelOrders(
    orders: Pick<OrderDocument, '_id' | 'platform' | 'origin' | 'status' | 'consolidated_group_id'>[],
    group: Pick<OrderGroupDocument, '_id' | 'fulfillment_status'> | null,
    reason: string,
    actorId: string | null,
  ): Promise<void> {
    if (orders.some((o) => !isStorefrontPlatform(o.platform) || o.origin === 'replacement')) {
      this.sellerCancelNotAllowed(
        `Chỉ hủy được đơn của website ${STOREFRONT_PLATFORMS.map((p) => PLATFORM_LABELS[p]).join(' / ')}. Đơn sàn khác hủy trên trang người bán của sàn.`,
        { orderIds: orders.map((o) => String(o._id)) },
      );
    }
    const locked: GroupFulfillmentStatus[] = [
      GroupFulfillmentStatus.SHIPPED,
      GroupFulfillmentStatus.DELIVERED,
      GroupFulfillmentStatus.RETURNING,
      GroupFulfillmentStatus.RETURNED,
    ];
    if (group && locked.includes(group.fulfillment_status)) {
      this.sellerCancelNotAllowed('Nhóm đơn đã giao cho vận chuyển — không hủy được nữa.', { groupId: String(group._id) });
    }

    // Hủy đơn + xếp lịch báo website + nhật ký trong CÙNG transaction (quy tắc DB #6):
    // báo sàn lỗi thì đơn không bị hủy nửa vời. Cờ `group_resync_pending` để cron xử lý lại nhóm nếu bước sau lỗi.
    const session = await this.connection.startSession();
    try {
      await session.withTransaction(async () => {
        for (const order of orders) {
          const orderId = String(order._id);
          const updated = await this.orderModel.updateOne(
            { _id: order._id, status: { $in: UNFULFILLED_ORDER_STATUSES } },
            {
              $set: {
                status: OrderStatus.CANCELED,
                'items.$[].status': OrderStatus.CANCELED,
                ...(group ? { group_resync_pending: true } : {}),
              },
              $push: { raw_statuses: 'seller_canceled' },
            },
            { session },
          );
          if (updated.modifiedCount === 0) this.sellerCancelNotAllowed('Đơn vừa đổi trạng thái — tải lại rồi thử lại.', { orderId });
          await enqueueStatusPush(
            this.statusOutboxModel,
            {
              orderGroupId: order.consolidated_group_id ?? order._id,
              orderId: order._id,
              status: 'canceled_by_seller',
              reason: reason.trim() || 'Người bán không thể giao đơn này',
              discriminator: 'seller',
            },
            session,
          );
          await recordActivity(this.activityLogModel, {
            category: 'orders',
            action: 'order.seller_canceled',
            summary: `Người bán hủy đơn ${PLATFORM_LABELS[order.platform]} ${orderId.slice(-8)} — lý do: ${reason.trim() || 'không ghi'}`,
            actorId,
            orderGroupId: order.consolidated_group_id ?? null,
            entityType: 'order',
            entityId: order._id,
            fromStatus: order.status,
            toStatus: OrderStatus.CANCELED,
            note: reason.trim() || null,
          }, session);
        }
      });
    } finally {
      await session.endSession();
    }
    if (group) await this.resyncGroupAfterCancel(String(group._id));
    this.logger.warn(`Người bán hủy đơn ${orders.map((o) => `${PLATFORM_LABELS[o.platform]} ${String(o._id)}`).join(', ')}: ${reason}`);
  }

  // Chức năng: Tên người nhận của các đơn còn hiệu lực trong nhóm.
  /** Tên người nhận của các đơn còn hiệu lực trong nhóm (xem recipient-name.util). */
  async getRecipientNameSummary(groupId: string | Types.ObjectId): Promise<RecipientNameSummary> {
    const id = typeof groupId === 'string' ? new Types.ObjectId(groupId) : groupId;
    const orders = await this.orderModel
      .find({ consolidated_group_id: id, status: { $nin: notPackableStatuses() } })
      .select('recipient.full_name')
      .lean();
    return summarizeRecipientNames(
      orders.map((o) => (o.recipient as { full_name?: string } | undefined)?.full_name ?? null),
    );
  }

  // Chức năng: Nhóm có ≥ 2 tên người nhận khác nhau → báo Chủ shop, Điều phối, nhân viên kho.
  /**
   * Nhóm vừa nhận thêm đơn (gom đến muộn / gộp tay) mà có ≥ 2 tên người nhận
   * khác nhau → thông báo Chủ shop + Điều phối + nhân viên kho đang giữ nhóm, ghi sổ hoạt
   * động. Best-effort: lỗi không chặn đồng bộ đơn. KHÔNG tự tách — 2 người cùng địa chỉ
   * (gia đình, văn phòng) gộp chung lấy hàng là bình thường; người quyết định là con người
   * (POST /order-groups/:id/orders/:orderId/split nếu thật sự gộp nhầm).
   */
  async warnIfRecipientNamesDiffer(
    group: OrderGroupDocument,
    triggerOrderCode: string | null,
  ): Promise<void> {
    try {
      const summary = await this.getRecipientNameSummary(group._id);
      if (!summary.differ) return;
      const groupId = group._id.toString();
      const title = 'Đơn gộp có nhiều người nhận khác tên';
      const message =
        `Nhóm đơn ${groupId} gồm các người nhận: ${summary.names.join(', ')} (cùng SĐT + địa chỉ). ` +
        'Mỗi đơn vẫn có kiện và vận đơn riêng — kiểm tra kỹ món của từng người khi lấy/đóng; ' +
        'nếu gộp nhầm, tách đơn ra nhóm riêng trước khi lấy hàng.';
      const targets: { recipientRole?: UserRole; recipientUserId?: string }[] = [
        { recipientRole: UserRole.STORE_OWNER },
        { recipientRole: UserRole.SHIPPING_COORDINATOR },
        ...(group.assigned_staff_id ? [{ recipientUserId: group.assigned_staff_id.toString() }] : []),
      ];
      for (const target of targets) {
        await this.notificationsService.notify({
          ...target,
          type: NotificationType.CONSOLIDATION_NAME_MISMATCH,
          severity: 'warning',
          title,
          message,
          relatedEntityType: 'order_group',
          relatedEntityId: groupId,
        });
      }
      await recordActivity(this.activityLogModel, {
        category: 'orders',
        action: 'order_group.recipient_names_differ',
        summary: `Nhóm đơn gộp ${summary.names.length.toString()} người nhận khác tên: ${summary.names.join(', ')}`,
        orderGroupId: group._id,
        entityType: 'order_group',
        entityId: group._id,
        entityCode: triggerOrderCode,
      });
    } catch (error) {
      this.logger.warn(`Cảnh báo đơn gộp khác tên cho nhóm ${group._id.toString()} thất bại (không chặn).`, error);
    }
  }

  // Chức năng: Đặt / bỏ hỏa tốc tay cho nhóm (Store Owner, Admin) kèm hạn đóng gói 1–24 giờ.
  /**
   * Đơn Hỏa Tốc. Store Owner/Admin tự tay đánh dấu
   * (đã xác minh Lazada KHÔNG cung cấp tín hiệu tự động — xem CLAUDE.md).
   * KHÔNG áp Rule #18 Optimistic Concurrency ở đây — đặt priority là
   * hành động độc lập, ít rủi ro xung đột hơn chuyển fulfillment_status.
   */
  async setPriority(
    groupId: string,
    priority: 'normal' | 'express',
    deadlineHours = 4,
  ): Promise<OrderGroupDocument> {
    // Hỏa tốc khách chọn + trả phí trên AURELLE: hạn theo giờ đặt, không đổi tay.
    const current = await this.orderGroupModel.findById(groupId).select('requires_express_carrier').lean();
    if (current?.requires_express_carrier) {
      throw new AppException(
        ORD_GROUP_ERROR_CODES.PRIORITY_LOCKED,
        'Đơn giao hỏa tốc do khách chọn trên website (đã trả phí, hẹn giao trong 3 giờ) — không đổi mức ưu tiên được.',
        HttpStatus.CONFLICT,
        { groupId },
      );
    }
    // Đặt lại mốc cảnh báo để mốc mới được báo lại từ đầu.
    const update: Record<string, unknown> = {
      order_priority: priority,
      sla_pack_warned_at: null,
      sla_pack_breached_at: null,
      sla_delivery_warned_at: null,
      sla_delivery_breached_at: null,
    };
    if (priority === 'express') {
      update.packaging_deadline = addBusinessHours(new Date(), deadlineHours);
      update.is_overdue = false;
    } else {
      update.packaging_deadline = null;
      update.is_overdue = false;
    }

    const group = await this.orderGroupModel.findByIdAndUpdate(
      groupId,
      { $set: update },
      { returnDocument: 'after' },
    );
    if (!group) {
      throw new AppException(
        ORD_GROUP_ERROR_CODES.GROUP_NOT_FOUND,
        `Không tìm thấy order group với id "${groupId}".`,
        HttpStatus.NOT_FOUND,
        { groupId },
      );
    }
    this.logger.log(
      `Group ${groupId} đặt priority=${priority}${priority === 'express' ? `, hạn ${update.packaging_deadline as string}` : ''}.`,
    );
    return group;
  }

  // Chức năng: Tính lại giữ chỗ tồn kho theo hàng hiện tại của nhóm.
  // ===================================================================
  // GIỮ CHỖ TỒN KHO
  // ===================================================================

  /** Tính lại giữ chỗ theo hàng HIỆN TẠI của nhóm đơn. Best-effort, không throw. */
  async reconcileReservation(groupId: string): Promise<void> {
    try {
      const group = await this.loadGroupOrThrow(groupId);
      // Theo số lượng ĐẶT (không qua Product Master): giữ chỗ không được phụ
      // thuộc việc SKU đã có hồ sơ đóng gói — getPackableItemsForGroup báo lỗi
      // khi hồ sơ chưa ready (gộp main + thi_dev).
      const ordered = await this.getOrderedSkuQuantities(group);
      const items = Array.from(ordered, ([sku, quantity]) => ({ sku, quantity }));
      await this.stockReservationService.reconcile(group, items);
    } catch (error) {
      this.logger.warn(
        `Giữ chỗ tồn kho cho nhóm đơn ${groupId} thất bại (không chặn luồng chính).`,
        error,
      );
    }
  }

  // Chức năng: Kho vừa có thêm hàng → tự tính lại giữ chỗ cho các nhóm đang thiếu hàng (nhóm cũ trước).
  /**
   * TỰ tính lại giữ chỗ cho nhóm đang THIẾU HÀNG khi kho vừa có thêm hàng
   * (gán SKU vào ô có tồn ban đầu, nhập thêm, kiểm kê tăng, chuyển ô, phiếu nhập kho,
   * nhận hàng hoàn), không cần bấm "Tính lại giữ chỗ" tay. Nhóm CŨ NHẤT trước
   * (đơn đặt trước được giữ hàng trước). Nhóm đã lấy xong trở đi không còn giữ chỗ →
   * chỉ xoá nhãn thiếu hàng cũ. Best-effort, không throw.
   * Gọi "bắn rồi quên" qua scheduleShortageRecheck(); cron backfill 5' là lưới an toàn.
   */
  async recheckShortageGroups(trigger: string): Promise<{ checked: number; resolved: number; cleared: number }> {
    const stats = { checked: 0, resolved: 0, cleared: 0 };
    try {
      const stale = await this.orderGroupModel.updateMany(
        { stock_shortage: true, fulfillment_status: { $nin: SHORTAGE_RECHECK_STATUSES } },
        { $set: { stock_shortage: false, stock_shortage_items: [] } },
      );
      stats.cleared = stale.modifiedCount;
      const groups = await this.orderGroupModel
        .find({ stock_shortage: true, fulfillment_status: { $in: SHORTAGE_RECHECK_STATUSES } })
        .sort({ created_at: 1 })
        .limit(SHORTAGE_RECHECK_BATCH)
        .select('_id')
        .lean();
      // Nhóm mà mọi đơn đã hủy: không còn gì để giữ chỗ → xoá nhãn + nhả giữ chỗ, không tính lại
      const counts = await this.getOrderCountsForGroups(groups.map((g) => g._id));
      for (const g of groups) {
        const groupId = g._id.toString();
        stats.checked += 1;
        if ((counts.get(groupId)?.activeOrderCount ?? 0) === 0) {
          await this.orderGroupModel.updateOne({ _id: g._id }, { $set: { stock_shortage: false, stock_shortage_items: [] } });
          await this.releaseReservation(groupId);
          stats.cleared += 1;
          continue;
        }
        await this.reconcileReservation(groupId);
        const fresh = await this.orderGroupModel.findById(g._id).select('stock_shortage').lean();
        if (fresh?.stock_shortage !== true) stats.resolved += 1;
      }
      if (stats.resolved > 0 || stats.cleared > 0) {
        this.logger.log(
          `Tính lại thiếu hàng (${trigger}): ${String(stats.checked)} nhóm, ${String(stats.resolved)} nhóm đã đủ hàng, xoá ${String(stats.cleared)} nhãn cũ.`,
        );
      }
    } catch (error) {
      this.logger.warn(`Tính lại thiếu hàng (${trigger}) thất bại.`, error);
    }
    return stats;
  }

  private shortageRecheckRunning = false;
  private shortageRecheckQueued = false;

  // Chức năng: Xếp lịch chạy tính lại nhóm thiếu hàng (không chạy chồng).
  /**
   * Gọi sau khi kho có thêm hàng; không chặn request. Đang chạy dở thì xếp
   * hàng đúng 1 lượt nữa (nhập liên tiếp nhiều dòng không chạy chồng nhau).
   */
  scheduleShortageRecheck(trigger: string): void {
    if (this.shortageRecheckRunning) {
      this.shortageRecheckQueued = true;
      return;
    }
    this.shortageRecheckRunning = true;
    void this.recheckShortageGroups(trigger).finally(() => {
      this.shortageRecheckRunning = false;
      if (this.shortageRecheckQueued) {
        this.shortageRecheckQueued = false;
        this.scheduleShortageRecheck(`${trigger} (lượt xếp hàng)`);
      }
    });
  }

  // Chức năng: Nhả phần giữ chỗ tồn kho của nhóm.
  /** Nhả phần giữ chỗ còn dư. Best-effort, không throw. */
  async releaseReservation(groupId: string): Promise<number> {
    try {
      return await this.stockReservationService.releaseGroup(groupId);
    } catch (error) {
      this.logger.warn(`Nhả giữ chỗ nhóm đơn ${groupId} thất bại.`, error);
      return 0;
    }
  }

  // Chức năng: Danh sách cần lấy của nhóm: số đặt + đã quét trong lượt hiện tại (không cần hồ sơ đóng gói).
  /**
   * danh sách LẤY HÀNG: số đặt + đã quét trong lượt
   * hiện tại, kèm số đo NẾU hồ sơ đã `ready`. KHÔNG chặn khi SKU chưa đo
   * (lấy hàng làm trước, đo SKU không được chặn kho xem việc cần lấy).
   */
  async getPickableItemsForGroup(groupId: string): Promise<OrderGroupForPicking> {
    const group = await this.loadGroupOrThrow(groupId);
    // Bốn lượt đọc không phụ thuộc nhau: chạy cùng lúc cho nhanh.
    const [ordered, picked, { allocations: allocationsBySku, labels }, pickedBins] = await Promise.all([
      this.getOrderedSkuQuantities(group),
      this.getPickedSkuQuantities(group),
      this.getOrderAllocationsBySku(group),
      this.getPickedBinStocks(group),
    ]);
    const skus = Array.from(ordered.keys());
    const products = await this.productMasterModel
      .find({ platform: group.platform, shop_id: group.shop_id, seller_sku: { $in: skus } })
      .lean();
    const productMap = new Map(products.map((p) => [p.seller_sku, p]));
    // Phần khách hỏa tốc đã đồng ý thiếu (chỉ lượt lấy hiện tại) để web mở "Hoàn tất lấy hàng".
    const allowed = new Map<string, number>();
    if (group.short_allowance?.pick_round === group.pick_round) {
      for (const a of group.short_allowance.items) allowed.set(a.sku, (allowed.get(a.sku) ?? 0) + a.quantity);
    }

    const items: PickableItem[] = skus.map((sku) => {
      const product = productMap.get(sku);
      const ready = product?.packaging_profile_status === 'ready';
      const d = ready ? product.dimension : undefined;
      return {
        order_allocations: allocationsBySku.get(sku) ?? [],
        sku,
        name: labels.get(sku)?.name ?? null,
        variation: labels.get(sku)?.variation ?? null,
        quantity: ordered.get(sku) ?? 0,
        picked_quantity: picked.get(sku) ?? 0,
        picked_bins: pickedBins.get(sku) ?? [],
        short_allowed_quantity: allowed.get(sku) ?? 0,
        packaging_profile_ready: ready,
        length_cm: d?.package_length_cm ?? null,
        width_cm: d?.package_width_cm ?? null,
        height_cm: d?.package_height_cm ?? null,
        weight_kg: d?.package_weight_kg ?? null,
        is_fragile: ready ? (product.is_fragile ?? null) : null,
      };
    });
    return { order_group_id: groupId, items };
  }

  // Chức năng: Chia theo đơn trên danh sách lấy hàng: mỗi SKU thuộc đơn nào, bao nhiêu, người nhận là ai.
  /**
   * "Chia theo đơn" cho Picking List: mỗi SKU thuộc những đơn nào, bao nhiêu
   * cái, người nhận là ai. Lấy hàng vẫn gom theo SKU (đi kệ 1 lần), nhưng nhóm gộp nhiều
   * người nhận thì kho cần biết món nào của ai để chia rổ/khay ngay từ lúc lấy.
   * Cùng bộ lọc với getOrderedSkuQuantities (đơn còn đóng gói được, bỏ item đã hủy).
   */
  private async getOrderAllocationsBySku(
    group: OrderGroupDocument,
  ): Promise<{ allocations: Map<string, NonNullable<PickableItem['order_allocations']>>; labels: Map<string, { name: string | null; variation: string | null }> }> {
    const orders = await this.orderModel
      .find({ consolidated_group_id: group._id, status: { $nin: notPackableStatuses() } })
      .select('_id platform_order_id recipient.full_name items created_at')
      .lean();
    // Sắp trong JS (đơn đặt trước lên trước) — cùng thứ tự với allocatePickedItemsToOrders.
    orders.sort((a, b) => (a.created_at?.getTime() ?? 0) - (b.created_at?.getTime() ?? 0));
    const result = new Map<string, NonNullable<PickableItem['order_allocations']>>();
    const labels = new Map<string, { name: string | null; variation: string | null }>();
    for (const order of orders) {
      const recipientName = (order.recipient as { full_name?: string } | undefined)?.full_name ?? null;
      for (const item of aggregateOrderItems(order.items.filter((i) => i.status !== OrderStatus.CANCELED))) {
        if (!labels.get(item.sku)?.name) labels.set(item.sku, { name: item.name || null, variation: item.variation ?? null });
        const list = result.get(item.sku) ?? [];
        const same = list.find((a) => a.order_id === order._id.toString());
        if (same) same.quantity += item.quantity;
        else
          list.push({
            order_id: order._id.toString(),
            platform_order_id: order.platform_order_id,
            recipient_name: recipientName,
            quantity: item.quantity,
          });
        result.set(item.sku, list);
      }
    }
    return { allocations: result, labels };
  }
}
