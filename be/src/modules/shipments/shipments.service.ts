import type { NotificationEmailDetails } from '../mail/notification-email';
import { formatVnDateTime } from '../mail/notification-email';
import { SHIPMENT_STATUS_LABELS } from '../history/history.labels';
import { HttpStatus, Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { ClientSession, Connection, Model, Types } from 'mongoose';
import { AppException } from '../../common/exceptions/app-exception';
import { OrderGroupsService, expressHandoverCutoff } from '../order-groups/order-groups.service';
import { OrderGroupDocument } from '../order-groups/schemas/order-group.schema';
import { GroupFulfillmentStatus } from '../order-groups/enums/group-fulfillment-status.enum';
import { Shipment, ShipmentDocument } from './schemas/shipment.schema';
import { ShipmentEvent, ShipmentEventDocument } from './schemas/shipment-event.schema';
import { ShipmentStatus, TERMINAL_SHIPMENT_STATUSES } from './enums/shipment-status.enum';
import {
  MarketplaceStatusOutbox,
  MarketplaceStatusOutboxDocument,
} from '../marketplace-writeback/schemas/status-outbox.schema';
import { type AurelleWritebackStatus, enqueueStatusPush, writebackStatusForShipment } from '../marketplace-writeback/status-outbox.util';
import { ShipmentEventType } from './enums/shipment-event-type.enum';
import { DELIVERY_FAILURE_REASON_LABELS, DeliveryFailureReason } from './enums/delivery-failure-reason.enum';
import { MAX_DELIVERY_ATTEMPTS, isValidShipmentTransition } from './shipment-transitions';
import { SHIPMENT_ERROR_CODES } from './shipments.errors';
import { ReturnsService } from './returns.service';
import type { ReturnRequestDocument } from './schemas/return-request.schema';
import { groupOutcomeOf, parcelIsBack, shareOfCod } from './redelivery.util';
import { isStorefrontPlatform } from '../marketplace-integration/enums/platform.enum';
import { NotificationsService } from '../notifications/notifications.service';
import { NotificationType } from '../notifications/enums/notification-type.enum';
import { UserRole } from '../../common/enums/user-role.enum';
import { addBusinessHours } from '../order-groups/utils/add-business-hours.util';
import { deliveryDueBusinessHours, minRetryGapMinutes } from './shipment-config';
import { randomBytes, timingSafeEqual } from 'crypto';
import { ShippingService } from '../shipping/shipping.service';
import type { ServiceQuote } from '../shipping/utils/shipping-cost.util';
import { codAmountOf } from '../shipping/utils/cod.util';
import { LiveCarrierService, type ToLocationInput } from '../shipping/live-carrier.service';
import { CarrierWebhookEvent, CarrierWebhookEventDocument } from './schemas/carrier-webhook-event.schema';
import { RawPayload, RawPayloadDocument } from './schemas/raw-payload.schema';
import { Order, OrderDocument } from '../orders/schemas/order.schema';
import { notInParcelStatuses } from '../orders/order-sync-policy';
import type { CarrierParcel, PickupShift } from './schemas/shipment.schema';
import type { CarrierPickShift } from '../carriers/carrier.types';
import { pickShiftTitle } from '../carriers/utils/pick-shift.util';
import { parcelAtShop, parcelAwaitingHandover } from './pickup-handover.util';
import { summarizeOrderProducts, type OrderProductLine } from '../orders/utils/aggregate-order-items.util';
import { productsByRecipient, type RecipientProducts } from '../orders/utils/products-by-recipient.util';
import {
  GHN_INCIDENT_STATUSES,
  GHN_STATUS_LABELS,
  SIMULATABLE_GHN_STATUSES,
  mapGhnStatus,
  cancelledParcelsIncident,
  canCarrierMove,
  carrierParcelOrderIds,
  mapGhnFailureReason,
} from './carrier-status.util';
import { customerStatusOfOrder, shipmentStatusWithoutLost } from './lost-parcel.util';
import { LostParcelsService } from './lost-parcels.service';
import type { AhamoveOrder } from '../carriers/utils/ahamove-status.util';
import { ahamoveEvents } from './ahamove-event.util';
import { ahamoveRootOrderId } from '../carriers/utils/ahamove-status.util';
import type { TripGroupQuote } from '../shipping/live-carrier.service';
import { AHAMOVE_CARRIER_CODE } from '../carriers/carrier-registry';

/** 01/12/2026 — vận đơn / lựa chọn đi hãng Ahamove (giao hỏa tốc). */
const isAhamove = (carrierCode: string | null | undefined): boolean => carrierCode?.trim().toUpperCase() === AHAMOVE_CARRIER_CODE;

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * 28/10/2026 (G2) — Kiện `orderCode` vừa đổi sang `newStatus`: trạng thái báo sàn của ĐƠN có kiện
 * đó có đổi không? Chỉ xét các kiện của chính đơn đó; không cho lùi (đã giao rồi mà sự kiện cũ
 * "đang giao" tới muộn thì bỏ qua — cùng luật `canCarrierMove` của vận đơn). Trả null nếu không đổi.
 */
export function orderWritebackChange(
  parcels: readonly CarrierParcel[],
  orderCode: string,
  newStatus: string,
): { orderId: Types.ObjectId; status: AurelleWritebackStatus }[] {
  const hit = parcels.find((p) => p.carrier_order_code === orderCode);
  if (!hit) return [];
  const next = parcels.map((p) => ({
    order_id: p.order_id,
    order_ids: p.order_ids,
    carrier_status: p.carrier_order_code === orderCode ? newStatus : p.carrier_status,
    lost_confirmed_at: p.lost_confirmed_at,
  }));
  // AOFP-224 — kiện gộp nhiều đơn cùng người nhận: mọi đơn trong kiện cùng đổi trạng thái.
  return carrierParcelOrderIds(hit).flatMap((id) => {
    const orderId = String(id);
    const before = customerStatusOfOrder(parcels, orderId) ?? ShipmentStatus.AWAITING_PICKUP;
    const after = customerStatusOfOrder(next, orderId);
    if (!after || after === before || !canCarrierMove(before, after)) return [];
    const status = writebackStatusForShipment(after);
    if (!status || status === writebackStatusForShipment(before)) return [];
    return [{ orderId: id, status }];
  });
}

/** Hãng/dịch vụ chọn khi tạo vận đơn (gộp thi_dev 04/10/2026). */
export interface CarrierChoice {
  carrierCode: string;
  serviceCode: string;
  pickupAt?: Date;
  /** AOFP-771 — ca lấy hàng Coordinator chọn (hãng có ca); bỏ trống = ca sớm nhất còn hạn. */
  pickupShiftId?: number;
  /** C4 (14/10/2026) — địa chỉ gửi hãng API do Coordinator sửa/bổ sung (đơn bị che). */
  toLocation?: ToLocationInput | null;
}

/**
 * C5 (14/10/2026) — 1 sự kiện trạng thái của hãng theo khuôn Order Status Callback của
 * GHN (khoá PascalCase). Webhook thật, nút mô phỏng và đồng bộ đều dựng đúng khuôn này
 * rồi đi qua CÙNG hàm `processCarrierEvent`.
 */
export interface CarrierEventPayload {
  ShopID?: number | string;
  OrderCode?: string;
  ClientOrderCode?: string;
  Type?: string;
  Status?: string;
  Time?: string;
  Reason?: string;
  ReasonCode?: string;
  [key: string]: unknown;
}

/** AOFP-324 — bản ghi chống trùng kẹt `processing` lâu hơn mức này được xử lý lại. */
const STUCK_PROCESSING_MS = 5 * 60 * 1000;
/** AOFP-324 — vận đơn hãng không cập nhật lâu hơn mức này thì cron hỏi lại hãng. */
const CARRIER_SYNC_STALE_MS = 6 * 60 * 60 * 1000;

/** So khoá bí mật thời gian hằng (không lộ độ dài khớp qua thời gian phản hồi). */
export function secretMatches(given: string | undefined, expected: string): boolean {
  if (typeof given !== 'string') return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export type CarrierEventSource = 'carrier_webhook' | 'carrier_sync' | 'carrier_simulated' | 'manual';

export interface ShipmentBatchResult {
  tripCode: string;
  carrierCode: string;
  serviceCode: string;
  totalCostVnd: number;
  shipments: {
    id: string;
    orderGroupId: string;
    trackingCode: string;
    parcelCount: number;
    estimatedCostVnd: number;
    etaFrom: Date;
    etaTo: Date;
    /** C4 — mã vận đơn ở hãng API của từng kiện (rỗng với hãng bảng cước). */
    carrierOrderCodes?: string[];
    /** C4 — lỗi tạo vận đơn ở hãng (null = ổn). Sửa địa chỉ rồi POST /shipments/:id/carrier/book. */
    bookingError?: string | null;
    status?: ShipmentStatus;
  }[];
}

/** AOFP-769 — một nhóm trong bản ước tính chuyến hỏa tốc. */
export interface ExpressTripStop {
  orderGroupId: string;
  groupCode: string;
  parcelCount: number;
  /** Dự kiến tới nơi nếu tài xế rời kho ngay bây giờ (chưa gồm thời gian chờ tài xế nhận đơn). */
  arriveAt: Date;
  /** Nhóm này làm chuyến dài thêm bao nhiêu phút; null = nhóm đầu chuyến. */
  extraMinutes: number | null;
  deadline: Date | null;
  /** Vì sao nhóm này không đi chung chuyến được (rỗng = đi được). */
  problems: ('too_far' | 'late')[];
}

export interface ExpressTripQuote {
  stops: ExpressTripStop[];
  totalMinutes: number;
  totalCostVnd: number;
  limits: { maxExtraMinutes: number; maxStops: number };
  /** Mọi nhóm đều đạt giới hạn → tạo chuyến được. */
  ok: boolean;
}

export interface ExpressTripResult {
  tripCode: string;
  carrierOrderCode: string;
  shipments: { id: string; orderGroupId: string; trackingCode: string }[];
}

/** Trường thêm khi tạo vận đơn có chọn hãng / thuộc 1 chuyến. */
type ShipmentExtras = Partial<
  Pick<
    Shipment,
    | 'trip_code'
    | 'note'
    | 'carrier_code'
    | 'carrier_name'
    | 'service_code'
    | 'service_name'
    | 'parcel_count'
    | 'chargeable_weight_g'
    | 'estimated_cost_vnd'
    | 'is_sample_rate'
    | 'eta_from'
    | 'eta_to'
    | 'pickup_at'
    | 'pickup_shift'
    | 'carrier_kind'
    | 'carrier_adapter'
    | 'to_location'
    | 'due_at'
  >
>;

/** C4 — kiện cần tạo vận đơn ở hãng (lấy từ báo giá theo kiện). */
interface PlannedCarrierParcel {
  parcel_no: number;
  order_id: string;
  order_ids: string[];
}

/** AOFP-771 — sau mốc này mà hãng chưa báo đã lấy kiện đã bàn giao thì cảnh báo. */
const HANDOVER_CONFIRM_MS = 2 * 60 * 60 * 1000;

/** AOFP-326 — mã khách mới khi đặt lại kiện đã huỷ: SHP-X-2 → SHP-X-2-C2 → SHP-X-2-C3. */
export function rebookClientCode(code: string): string {
  const m = /^(.*)-C(\d+)$/.exec(code);
  return m ? `${m[1] ?? ''}-C${String(Number(m[2]) + 1)}` : `${code}-C2`;
}

/** AOFP-326 — đặt (lại) kiện ở hãng được khi vận đơn chưa lấy hoặc còn đang chạy. */
const REBOOKABLE_SHIPMENT_STATUSES: readonly ShipmentStatus[] = [
  ShipmentStatus.AWAITING_PICKUP, ShipmentStatus.IN_TRANSIT, ShipmentStatus.OUT_FOR_DELIVERY, ShipmentStatus.DELIVERY_FAILED,
];

/** client_order_code gửi hãng: lần đặt 1 = SHP-...-<kiện>; đặt lại sau khi huỷ = SHP-...-R2-<kiện>. */
export function carrierClientCode(shipmentCode: string, round: number, parcelNo: number): string {
  return round <= 1 ? `${shipmentCode}-${String(parcelNo)}` : `${shipmentCode}-R${String(round)}-${String(parcelNo)}`;
}

export interface ShipmentActor {
  userId: string;
  role: number | null;
}

const SYSTEM_ACTOR: ShipmentActor = { userId: 'system', role: null };

interface TransitionStep {
  to: ShipmentStatus;
  eventType: ShipmentEventType;
  actor: ShipmentActor;
  reasonCode?: string | null;
  note?: string | null;
  /** 10/11/2026 — ảnh bằng chứng (URL Cloudinary). */
  photoUrls?: string[];
  /** AOFP-326 — báo sàn theo từng đơn ở chỗ khác (không báo trạng thái gộp của cả nhóm). */
  skipWriteback?: boolean;
}

/**
 * ===================================================================
 * G1 (27/09/2026) — GIAO HÀNG BẢN GỌN: bấm nút đổi trạng thái + lịch sử.
 * ===================================================================
 * Nguyên tắc:
 * - Mọi thay đổi đi qua applyTransition(): kiểm luật -> cập nhật vận đơn có
 *   khóa version -> ghi lịch sử -> đổi trạng thái nhóm đơn (nếu cần), TẤT CẢ
 *   trong 1 transaction. Vận đơn và nhóm đơn không bao giờ lệch nhau.
 * - Lịch sử (shipment_events) chỉ THÊM, không sửa/xóa.
 * - Tối thiểu 2 lần giao rồi hệ thống TỰ chuyển hoàn về (không có nút hoàn
 *   sớm); riêng "khách từ chối nhận" hoàn về ngay.
 */
/** AOFP-336 — người nhận của nhóm đơn trên vận đơn (app giao hàng). */
export interface ShipmentRecipient {
  name: string;
  phone: string | null;
  address: string | null;
  /** Tổng tiền thu hộ các đơn COD của nhóm (0 = khách đã trả trước). */
  codAmountVnd: number;
  /** Các sàn có đơn còn hiệu lực trong nhóm (nhóm gộp đa sàn có từ 2 sàn), theo thứ tự đơn về. */
  platforms: string[];
  /** 23/12/2026 — sản phẩm của các đơn còn hiệu lực trong nhóm. */
  products?: OrderProductLine[];
  /** 24/12/2026 — sản phẩm chia theo tên người nhận, kèm sàn từng người đặt. */
  recipientProducts?: RecipientProducts[];
}

@Injectable()
export class ShipmentsService {
  private readonly logger = new Logger(ShipmentsService.name);

  constructor(
    @InjectModel(Shipment.name) private readonly shipmentModel: Model<ShipmentDocument>,
    @InjectModel(ShipmentEvent.name) private readonly eventModel: Model<ShipmentEventDocument>,
    private readonly orderGroupsService: OrderGroupsService,
    @InjectConnection() private readonly connection: Connection,
    // G3 — kho nhận lại kiện giao thất bại -> tự tạo phiếu hoàn trong CÙNG transaction
    private readonly returnsService: ReturnsService,
    private readonly notificationsService: NotificationsService,
    private readonly shippingService: ShippingService, // gộp thi_dev — báo giá + ghi cước
    // C4/C5 (14/10/2026) — hãng API (GHN). Optional: test cũ dựng service bằng tay không đổi.
    @Optional() private readonly liveCarrier?: LiveCarrierService,
    @Optional() @InjectModel(CarrierWebhookEvent.name) private readonly webhookEventModel?: Model<CarrierWebhookEventDocument>,
    @Optional() private readonly configService?: ConfigService,
    // 20/10/2026 — hàng đợi ghi ngược trạng thái lên sàn (AURELLE).
    @Optional() @InjectModel(MarketplaceStatusOutbox.name) private readonly statusOutboxModel?: Model<MarketplaceStatusOutboxDocument>,
    // AOFP-324 — payload gốc webhook hãng (tách khỏi sổ chống trùng). Optional: test cũ dựng service bằng tay.
    @Optional() @InjectModel(RawPayload.name) private readonly rawPayloadModel?: Model<RawPayloadDocument>,
    // AOFP-336 — người nhận + tiền thu hộ cho app giao hàng. Optional: test cũ dựng service bằng tay.
    // Kiện mất, đơn gửi lại, đơn chỉ nhận được một phần. Optional: test cũ dựng service bằng tay.
    @Optional() private readonly lostParcels?: LostParcelsService,
    @Optional() @InjectModel(Order.name) private readonly orderModel?: Model<OrderDocument>,
  ) {}

  /**
   * AOFP-336 — người nhận (đơn cũ nhất còn giao được) và tổng tiền thu hộ của từng nhóm, theo
   * id nhóm. Nhóm gộp nhiều đơn cùng người nhận nên lấy 1 tên / SĐT / địa chỉ.
   */
  async recipientsByGroup(groupIds: string[]): Promise<Map<string, ShipmentRecipient>> {
    const out = new Map<string, ShipmentRecipient>();
    const ids = [...new Set(groupIds)].filter((id) => Types.ObjectId.isValid(id)).map((id) => new Types.ObjectId(id));
    if (!this.orderModel || ids.length === 0) return out;
    const orders = await this.orderModel
      .find({ consolidated_group_id: { $in: ids }, status: { $nin: notInParcelStatuses() } })
      .select('consolidated_group_id platform payment_method total_amount short_shipped_amount recipient items')
      .sort({ created_at: 1 })
      .lean<(Pick<Order, 'platform' | 'total_amount' | 'short_shipped_amount' | 'recipient' | 'items'> & { consolidated_group_id?: Types.ObjectId | null; payment_method?: string | null })[]>();
    const itemsOf = new Map<string, Order['items']>();
    const ordersOf = new Map<string, typeof orders>();
    for (const order of orders) {
      const key = order.consolidated_group_id?.toString();
      if (!key) continue;
      ordersOf.set(key, [...(ordersOf.get(key) ?? []), order]);
      itemsOf.set(key, [...(itemsOf.get(key) ?? []), ...((order.items as Order['items'] | undefined) ?? [])]);
      const cod = codAmountOf(order);
      const known = out.get(key);
      if (known) {
        known.codAmountVnd += cod;
        if (!known.platforms.includes(order.platform)) known.platforms.push(order.platform);
        continue;
      }
      const r = order.recipient;
      const address = [r.address_line1, r.address_line2, r.ward_name, r.district_name, r.province_name ?? r.city]
        .map((part) => part?.trim())
        .filter((part): part is string => !!part)
        .join(', ');
      out.set(key, { name: r.full_name, phone: r.phone || null, address: address || null, codAmountVnd: cod, platforms: [order.platform] });
    }
    for (const [key, recipient] of out) {
      recipient.products = summarizeOrderProducts(itemsOf.get(key) ?? []);
      recipient.recipientProducts = productsByRecipient(
        (ordersOf.get(key) ?? []).map((order) => ({
          name: order.recipient.full_name,
          platform: order.platform,
          items: (order.items as Order['items'] | undefined) ?? [],
        })),
      );
    }
    return out;
  }

  /** 01/12/2026 — nhóm hỏa tốc chỉ đi Ahamove; Ahamove chỉ nhận nhóm hỏa tốc. */
  private assertCarrierFitsGroup(orderGroupId: string, express: boolean, carrierCode: string | undefined): void {
    if (express && !isAhamove(carrierCode)) {
      throw new AppException(
        SHIPMENT_ERROR_CODES.EXPRESS_CARRIER_REQUIRED,
        'Nhóm giao hỏa tốc (khách hẹn nhận trong 3 giờ) chỉ giao qua Ahamove — bỏ chọn hãng hoặc chọn AHAMOVE.',
        HttpStatus.CONFLICT,
        { orderGroupId, carrierCode: carrierCode ?? null },
      );
    }
    if (!express && isAhamove(carrierCode)) {
      throw new AppException(
        SHIPMENT_ERROR_CODES.AHAMOVE_EXPRESS_ONLY,
        'Ahamove chỉ dùng cho nhóm giao hỏa tốc — nhóm thường giao qua GHN.',
        HttpStatus.CONFLICT,
        { orderGroupId, carrierCode },
      );
    }
  }

  /**
   * 21/12/2026 (Thuận chốt) — hỏa tốc website quá 4 giờ kể từ lúc đặt mà chưa bàn giao → không cho giao nữa
   * (cron SLA sẽ tự hủy nhóm trong ≤ 1 phút). Đã tạo vận đơn rồi thì không đụng (phía vận chuyển chịu).
   */
  private assertHandoverNotExpired(group: OrderGroupDocument): void {
    if (!group.delivery_deadline || group.fulfillment_status === GroupFulfillmentStatus.SHIPPED) return;
    const cutoff = expressHandoverCutoff(group.delivery_deadline);
    if (Date.now() <= cutoff.getTime()) return;
    throw new AppException(
      SHIPMENT_ERROR_CODES.EXPRESS_HANDOVER_EXPIRED,
      'Đơn hỏa tốc đã quá 4 giờ kể từ lúc khách đặt mà chưa bàn giao — không giao nữa, hệ thống sẽ tự hủy đơn.',
      HttpStatus.CONFLICT,
      { orderGroupId: group._id.toString(), cutoff: cutoff.toISOString() },
    );
  }

  /** (05/10/2026) Nhóm còn kiện của đơn đã hủy chưa tháo → chưa được giao. */
  private async assertNothingToUnpack(orderGroupId: string): Promise<void> {
    const count = await this.shippingService.countParcelsToUnpack(orderGroupId);
    if (count > 0) {
      throw new AppException(
        SHIPMENT_ERROR_CODES.PARCELS_TO_UNPACK,
        `Nhóm đơn còn ${String(count)} kiện của đơn đã hủy chưa tháo — tháo kiện (POST .../packing-plan/parcels/:no/unpack) trước khi giao.`,
        HttpStatus.CONFLICT,
        { orderGroupId, parcelsToUnpack: count },
      );
    }
  }

  // ------------------------------------------------------------------ đọc

  async getShipment(id: string): Promise<ShipmentDocument> {
    if (!Types.ObjectId.isValid(id)) {
      throw new AppException(SHIPMENT_ERROR_CODES.INVALID_ID, 'Mã không hợp lệ.', HttpStatus.BAD_REQUEST, { id });
    }
    const shipment = await this.shipmentModel.findById(id);
    if (!shipment) {
      throw new AppException(SHIPMENT_ERROR_CODES.NOT_FOUND, `Không tìm thấy vận đơn "${id}".`, HttpStatus.NOT_FOUND, { id });
    }
    return shipment;
  }

  /** Trang shipper giả lập: tra vận đơn theo mã hãng in trên nhãn kiện (mã vạch / QR). */
  async findByCarrierOrderCode(code: string): Promise<ShipmentDocument> {
    const value = code.trim();
    // Gõ tay hay viết thường: thử cả bản in hoa (mã GHN in hoa).
    const shipment = value
      ? await this.shipmentModel.findOne({ 'carrier_parcels.carrier_order_code': { $in: [value, value.toUpperCase()] } })
      : null;
    if (!shipment) {
      throw new AppException(SHIPMENT_ERROR_CODES.NOT_FOUND, `Không có kiện nào mang mã hãng "${code}".`, HttpStatus.NOT_FOUND, { code });
    }
    return shipment;
  }

  async listShipments(params: {
    status?: ShipmentStatus;
    orderGroupId?: string;
    overdueOnly?: boolean; // lọc vận đơn đã bị cron gắn cờ quá hạn giao
    tripCode?: string; // gộp thi_dev — vận đơn cùng chuyến
    carrierCode?: string;
    before?: Date; // 10/11/2026 — con trỏ: updated_at < before, bỏ qua page
    page: number;
    limit: number;
  }): Promise<{ items: ShipmentDocument[]; total: number }> {
    const filter: Record<string, unknown> = {};
    if (params.status) filter.status = params.status;
    if (params.overdueOnly) filter.is_overdue = true;
    if (params.tripCode) filter.trip_code = params.tripCode;
    if (params.carrierCode) filter.carrier_code = params.carrierCode;
    if (params.orderGroupId && Types.ObjectId.isValid(params.orderGroupId)) {
      filter.order_group_id = new Types.ObjectId(params.orderGroupId);
    }
    // total đếm theo bộ lọc, không tính con trỏ — app dùng để hiện "x việc".
    const countFilter = { ...filter };
    if (params.before) filter.updated_at = { $lt: params.before };
    const skip = params.before ? 0 : (params.page - 1) * params.limit;
    const [items, total] = await Promise.all([
      this.shipmentModel.find(filter).sort({ updated_at: -1, _id: -1 }).skip(skip).limit(params.limit),
      this.shipmentModel.countDocuments(countFilter),
    ]);
    return { items, total };
  }

  async listEvents(shipmentId: string): Promise<ShipmentEventDocument[]> {
    const shipment = await this.getShipment(shipmentId);
    return this.eventModel.find({ shipment_id: shipment._id }).sort({ occurred_at: 1, _id: 1 });
  }

  // ------------------------------------------------------------ nút bấm

  /** [Coordinator] Bắt đầu giao — tạo vận đơn cho nhóm đơn đã đóng gói. */
  async startDelivery(
    orderGroupId: string,
    actor: ShipmentActor,
    note?: string,
    groupExpectedVersion?: number,
    carrier?: CarrierChoice,
  ): Promise<ShipmentDocument> {
    const group = await this.orderGroupsService.findOrderGroupById(orderGroupId);
    // 01/12/2026 — hỏa tốc (khách AURELLE trả phí, hẹn 3 giờ) giao qua Ahamove: không chọn hãng thì
    // tự chọn Ahamove; chọn hãng khác bị chặn. Nhóm thường không được đi Ahamove.
    const express = group.requires_express_carrier;
    if (express && !carrier) carrier = await this.shippingService.expressCarrierChoice();
    this.assertCarrierFitsGroup(orderGroupId, express, carrier?.carrierCode);
    if (express) this.assertHandoverNotExpired(group);
    // 19/12/2026 — Tiki giao như mọi đơn: chọn hãng (GHN), báo giá, tem hãng. Bỏ luồng "shipper Tiki tới lấy" (31/10/2026).
    const isLegacyShipped = group.fulfillment_status === GroupFulfillmentStatus.SHIPPED;
    // 01/12/2026 — bỏ shop tự giao: vận đơn luôn có hãng, trừ vận đơn tạo bù
    // cho nhóm đã "shipped" từ trước G1. (19/12/2026: Tiki cũng phải chọn hãng.)
    if (!carrier && !isLegacyShipped) {
      throw new AppException(
        SHIPMENT_ERROR_CODES.CARRIER_REQUIRED,
        'Chọn hãng vận chuyển (carrier_code + service_code) — shop không tự giao hàng.',
        HttpStatus.BAD_REQUEST,
        { orderGroupId },
      );
    }
    const reusable = await this.assertNoShipment(group);
    if (carrier?.pickupAt) this.assertPickupNotPast(carrier.pickupAt);

    if (group.fulfillment_status !== GroupFulfillmentStatus.PACKED && !isLegacyShipped) {
      throw new AppException(
        SHIPMENT_ERROR_CODES.GROUP_NOT_READY,
        `Nhóm đơn đang ở trạng thái "${group.fulfillment_status}" — chỉ bắt đầu giao được khi đã đóng gói xong (packed).`,
        HttpStatus.CONFLICT,
        { orderGroupId, status: group.fulfillment_status },
      );
    }
    await this.assertNothingToUnpack(orderGroupId);

    // Gộp thi_dev: có chọn hãng → báo giá theo các kiện thật của kế hoạch đóng gói.
    const quote = carrier
      ? await this.shippingService.quoteChosenService(orderGroupId, carrier.carrierCode, carrier.serviceCode, carrier.toLocation)
      : null;
    // C4 (14/10/2026) — hãng API (GHN): vận đơn bắt đầu ở "chờ lấy hàng", tạo đơn ở hãng cho từng kiện.
    const live = quote?.isLive === true;
    const initialStatus = live ? ShipmentStatus.AWAITING_PICKUP : ShipmentStatus.OUT_FOR_DELIVERY;
    // AOFP-771 — hỏi hãng ca lấy hàng NGOÀI transaction.
    const shift = live ? await this.resolvePickShift(quote.carrierCode, carrier?.pickupShiftId) : null;

    const created = await this.runInTransaction(async (session) => {
      const extras: ShipmentExtras = { note: note ?? null };
      if (quote) Object.assign(extras, this.quoteExtras(quote, new Date(), carrier?.pickupAt));
      if (shift) Object.assign(extras, { pickup_shift: shift, pickup_at: shift.from });
      // Hạn giao hỏa tốc = giờ hẹn khách trên website (giờ đặt + 3 giờ), không theo giờ hãng báo.
      if (express && group.delivery_deadline) Object.assign(extras, { due_at: group.delivery_deadline });
      if (live) Object.assign(extras, this.liveExtras(carrier?.toLocation, quote.carrierCode));
      const shipment = await this.createShipmentDoc(group, actor, session, extras, {
        status: initialStatus,
        reuse: reusable,
        plannedParcels: live ? this.plannedParcelsOf(quote) : [],
      });
      if (quote) await this.shippingService.persistCosts(orderGroupId, quote, session);
      await this.writeEvent(shipment, null, {
        to: initialStatus,
        // Nhóm đơn "shipped" từ trước G1 (chưa có vận đơn) -> tạo bù, KHÔNG đổi trạng thái nhóm đơn.
        eventType: isLegacyShipped ? ShipmentEventType.LEGACY_BACKFILL : ShipmentEventType.START_DELIVERY,
        actor,
        note: note ?? (isLegacyShipped
          ? 'Tạo bù vận đơn cho nhóm đơn đã chuyển "shipped" trước khi có G1'
          : live ? `Tạo vận đơn ${quote.carrierName} — chờ hãng đến lấy hàng` : null),
        // AOFP-325 — vận đơn hãng thật: chỉ báo sàn "shipped" khi mọi kiện có mã (CARRIER_BOOKED).
      }, session, { skipWriteback: live });
      if (!isLegacyShipped) {
        await this.orderGroupsService.transitionFulfillmentStatus(
          orderGroupId,
          GroupFulfillmentStatus.SHIPPED,
          groupExpectedVersion ?? group.__v,
          session,
        );
      }
      return shipment;
    });
    // C4 — gọi hãng NGOÀI transaction (không giữ transaction chờ mạng). Lỗi được ghi lên vận
    // đơn (carrier_booking_error), Coordinator sửa địa chỉ rồi bấm "Tạo lại ở hãng".
    return live ? this.bookCarrierParcels(created._id.toString(), undefined, shift ?? undefined) : created;
  }

  /**
   * [Coordinator] Giao thành công — chỉ cho vận đơn KHÔNG do hãng API quản lý (hãng bảng cước,
   * Tiki tới lấy, vận đơn tạo bù). `photoUrls` (tùy chọn): ảnh đính kèm lịch sử.
   * 01/12/2026 — bỏ shop tự giao: không còn bắt ảnh bằng chứng / quét nhãn kiện / đúng shipper.
   */
  async markDelivered(shipmentId: string, expectedVersion: number, actor: ShipmentActor, note?: string, groupExpectedVersion?: number, photoUrls?: string[]): Promise<ShipmentDocument> {
    const shipment = await this.getShipment(shipmentId);
    this.assertNotCarrierManaged(shipment);
    return this.applyTransition(shipment, expectedVersion, [
      { to: ShipmentStatus.DELIVERED, eventType: ShipmentEventType.DELIVERED, actor, note, ...(photoUrls?.length ? { photoUrls } : {}) },
    ], { delivered_at: new Date() }, { target: GroupFulfillmentStatus.DELIVERED, expectedVersion: groupExpectedVersion });
  }

  /**
   * [Coordinator] Giao thất bại. Hệ thống tự quyết bước tiếp theo:
   * - khách từ chối nhận, hoặc đã hết số lần giao -> TỰ chuyển hoàn về kho;
   * - ngược lại -> chờ giao lại.
   */
  async markFailed(shipmentId: string, expectedVersion: number, reason: DeliveryFailureReason, actor: ShipmentActor, note?: string, rescheduleAt?: string, photoUrls?: string[]): Promise<ShipmentDocument> {
    if (reason === DeliveryFailureReason.OTHER && !note?.trim()) {
      throw new AppException(SHIPMENT_ERROR_CODES.NOTE_REQUIRED, 'Chọn "Lý do khác" thì bắt buộc ghi chú cụ thể.', HttpStatus.BAD_REQUEST);
    }
    const shipment = await this.getShipment(shipmentId);
    this.assertNotCarrierManaged(shipment);
    const autoReturn = reason === DeliveryFailureReason.CUSTOMER_REFUSED || shipment.attempt_count >= shipment.max_attempts;

    const steps: TransitionStep[] = [
      { to: ShipmentStatus.DELIVERY_FAILED, eventType: ShipmentEventType.DELIVERY_FAILED, actor, reasonCode: reason, note, photoUrls },
    ];
    if (autoReturn) {
      steps.push({
        to: ShipmentStatus.RETURNING_TO_WAREHOUSE,
        eventType: ShipmentEventType.AUTO_RETURN,
        actor: SYSTEM_ACTOR,
        reasonCode: reason,
        note: reason === DeliveryFailureReason.CUSTOMER_REFUSED
          ? 'Khách từ chối nhận — hoàn về kho ngay, không giao lại'
          : `Đã giao ${String(shipment.attempt_count)}/${String(shipment.max_attempts)} lần không thành công — tự động hoàn về kho`,
      });
    }
    // Khoảng cách tối thiểu trước lần giao lại: giờ khách hẹn (nếu có) hoặc bây giờ + N phút.
    let nextAttempt: Date | null = null;
    if (!autoReturn) {
      if (rescheduleAt) {
        nextAttempt = new Date(rescheduleAt);
        if (nextAttempt.getTime() <= Date.now()) {
          throw new AppException(SHIPMENT_ERROR_CODES.INVALID_RESCHEDULE, 'Giờ hẹn giao lại phải ở tương lai.', HttpStatus.BAD_REQUEST, { rescheduleAt });
        }
      } else {
        nextAttempt = new Date(Date.now() + minRetryGapMinutes() * 60_000);
      }
    }
    const updated = await this.applyTransition(shipment, expectedVersion, steps, { last_failure_reason: reason, next_attempt_not_before: nextAttempt });
    await this.notifySafe(autoReturn
      ? {
          type: NotificationType.DELIVERY_RETURNING, severity: 'critical', title: `Vận đơn ${updated.shipment_code} đang hoàn về kho`, message: steps[steps.length - 1]?.note ?? 'Hoàn về kho',
          email: {
            intro: `Vận đơn ${updated.shipment_code} giao không thành công và đang được hoàn về kho.`,
            facts: shipmentFacts(updated, [['Ghi chú', steps[steps.length - 1]?.note ?? 'Hoàn về kho']]),
            action: 'Kho quét "Nhận hàng hoàn" khi kiện về tới để tạo phiếu hoàn và kiểm hàng.',
          },
        }
      : { type: NotificationType.DELIVERY_FAILED, severity: 'warning', title: `Giao thất bại lần ${String(updated.attempt_count)} — ${updated.shipment_code}`, message: `Lý do: ${reason}${note ? ` — ${note}` : ''}. Giao lại được từ ${nextAttempt?.toISOString() ?? ''}.` },
      updated);
    return updated;
  }

  /** [Coordinator] Giao lại (chỉ khi đang "giao thất bại"). */
  async retryDelivery(shipmentId: string, expectedVersion: number, actor: ShipmentActor, note?: string, overrideReason?: string): Promise<ShipmentDocument> {
    const shipment = await this.getShipment(shipmentId);
    this.assertNotCarrierManaged(shipment);
    const notBefore = shipment.next_attempt_not_before ?? null;
    const tooEarly = notBefore !== null && notBefore.getTime() > Date.now();
    if (tooEarly && !overrideReason?.trim()) {
      throw new AppException(
        SHIPMENT_ERROR_CODES.RETRY_TOO_EARLY,
        `Chưa tới giờ được giao lại (từ ${notBefore.toISOString()}). Muốn giao sớm hơn phải nêu lý do (override_reason).`,
        HttpStatus.CONFLICT,
        { shipmentId, nextAttemptNotBefore: notBefore },
      );
    }
    const eventNote = tooEarly ? `Giao lại SỚM hơn quy định — lý do: ${String(overrideReason)}${note ? ` | ${note}` : ''}` : note;
    return this.applyTransition(shipment, expectedVersion, [
      { to: ShipmentStatus.OUT_FOR_DELIVERY, eventType: ShipmentEventType.RETRY, actor, note: eventNote },
    ], { next_attempt_not_before: null }, undefined, true);
  }

  /** Tác vụ định kỳ: gắn cờ + báo các vận đơn quá hạn giao. Trả số vận đơn vừa gắn cờ. */
  async flagOverdueShipments(now = new Date()): Promise<number> {
    const overdue = await this.shipmentModel.find({
      // C4 — vận đơn hãng API: chờ lấy / trung chuyển quá ngày giao dự kiến cũng là trễ.
      status: { $in: [ShipmentStatus.AWAITING_PICKUP, ShipmentStatus.IN_TRANSIT, ShipmentStatus.OUT_FOR_DELIVERY, ShipmentStatus.DELIVERY_FAILED] },
      is_overdue: { $ne: true },
      due_at: { $ne: null, $lt: now },
    });
    let flagged = 0;
    for (const s of overdue) {
      const r = await this.shipmentModel.updateOne({ _id: s._id, is_overdue: { $ne: true } }, { $set: { is_overdue: true } });
      if (r.modifiedCount !== 1) continue;
      flagged++;
      await this.notifySafe({
        type: NotificationType.DELIVERY_OVERDUE, severity: 'critical',
        title: `Vận đơn ${s.shipment_code} đã quá hạn giao`,
        message: `Hạn giao ${s.due_at?.toISOString() ?? ''}, hiện đang "${s.status}" (lần giao ${String(s.attempt_count)}).`,
        email: {
          intro: `Vận đơn ${s.shipment_code} đã quá hạn giao nhưng chưa giao thành công.`,
          facts: shipmentFacts(s, [
            ['Hạn giao', s.due_at ? formatVnDateTime(s.due_at) : 'Không xác định'],
            ['Trạng thái hiện tại', SHIPMENT_STATUS_LABELS[s.status] ?? s.status],
            ['Số lần giao', String(s.attempt_count)],
          ]),
          action: 'Kiểm tra tình trạng vận đơn với đơn vị vận chuyển.',
          actionTone: 'danger',
        },
      }, s, [UserRole.STORE_OWNER, UserRole.SHIPPING_COORDINATOR]);
    }
    return flagged;
  }

  /** Gửi thông báo — lỗi thông báo KHÔNG được làm hỏng thao tác chính. */
  private async notifySafe(
    n: { type: NotificationType; severity: 'info' | 'warning' | 'critical'; title: string; message: string; email?: NotificationEmailDetails },
    shipment: ShipmentDocument,
    roles: UserRole[] = [UserRole.STORE_OWNER],
  ): Promise<void> {
    for (const role of roles) {
      try {
        await this.notificationsService.notify({ ...n, recipientRole: role, relatedEntityType: 'shipment', relatedEntityId: shipment._id.toString() });
      } catch (error) {
        this.logger.warn(`Gửi thông báo ${n.type} thất bại (không ảnh hưởng thao tác chính).`, error);
      }
    }
  }

  /** [Warehouse] Xác nhận đã nhận lại kiện hoàn về kho. */
  async receiveReturn(shipmentId: string, expectedVersion: number, actor: ShipmentActor, note?: string, groupExpectedVersion?: number): Promise<ShipmentDocument> {
    const shipment = await this.getShipment(shipmentId);
    // AOFP-326 — vận đơn hãng nhiều kiện: chỉ đơn của kiện ĐANG HOÀN về kho; kiện đã giao thì đơn đó
    // vẫn "đã giao" (nhóm giữ delivered, Q7). Vận đơn không có kiện hãng → cả nhóm như cũ.
    const parcels = shipment.carrier_parcels ?? [];
    const returning = parcels.filter((p) => !parcelIsBack(p) && !p.lost_confirmed_at && mapGhnStatus(p.carrier_status ?? '') === ShipmentStatus.RETURNING_TO_WAREHOUSE);
    const returnedOrderIds = [...new Map(returning.flatMap((p) => carrierParcelOrderIds(p)).map((id) => [String(id), id])).values()];
    const perOrder = returnedOrderIds.length > 0;
    const partlyDelivered = perOrder && parcels.some((p) => mapGhnStatus(p.carrier_status ?? '') === ShipmentStatus.DELIVERED);
    // Phiếu hoàn ghi đúng món nằm trong kiện về (đơn giao thiếu, hoặc đơn 2 kiện chỉ 1 kiện về).
    const returnedItems = perOrder
      ? await this.shippingService.itemsOfParcels(shipment.order_group_id.toString(), returning.map((p) => p.parcel_no))
      : null;
    const at = new Date();
    if (await this.canHoldForDecision(shipment, returning)) {
      return this.holdForDecision(shipment, expectedVersion, returning, actor, at, note);
    }
    return this.applyTransition(shipment, expectedVersion, [
      { to: ShipmentStatus.RETURNED_TO_WAREHOUSE, eventType: ShipmentEventType.RETURN_RECEIVED, actor, note, skipWriteback: perOrder },
    ], { returned_at: at }, { target: partlyDelivered ? GroupFulfillmentStatus.DELIVERED : GroupFulfillmentStatus.RETURNED, expectedVersion: groupExpectedVersion }, false,
    // G3 — kiện về kho -> tự tạo phiếu hoàn (trạng thái "received") để kho kiểm hàng, nhập lại tồn.
    async (session, updated) => {
      await this.returnsService.createFromFailedDelivery(updated.order_group_id.toString(), updated._id.toString(), actor.userId, session, perOrder ? returnedOrderIds : undefined, returnedItems);
      for (const orderId of returnedOrderIds) await this.enqueueOrderPush(updated, { orderId, status: 'returned' }, at, note ?? null, session);
    });
  }

  /**
   * 31/12/2026 — kiện về kho còn nguyên thì hỏi trước: giao lại nguyên kiện hay nhập lại kho. Chỉ áp
   * cho đơn website đi hãng có API: đơn Lazada, Tiki do sàn quyết nên vào thẳng kiểm hàng như cũ.
   */
  private async canHoldForDecision(shipment: ShipmentDocument, returning: CarrierParcel[]): Promise<boolean> {
    if (returning.length === 0 || !this.orderModel || !this.isCarrierManaged(shipment)) return false;
    const ids = [...new Set(returning.flatMap((p) => carrierParcelOrderIds(p)).map(String))].map((id) => new Types.ObjectId(id));
    const orders = await this.orderModel.find({ _id: { $in: ids } }).select('platform').lean();
    return orders.length === ids.length && orders.every((o) => isStorefrontPlatform(o.platform));
  }

  /** Kiện nằm chờ ở kho, mỗi kiện một phiếu. Nhóm đơn giữ "đã giao vận" tới khi chọn xong cách xử lý. */
  private async holdForDecision(
    shipment: ShipmentDocument,
    expectedVersion: number,
    returning: CarrierParcel[],
    actor: ShipmentActor,
    at: Date,
    note?: string,
  ): Promise<ShipmentDocument> {
    const groupId = shipment.order_group_id.toString();
    const contents = await Promise.all(returning.map((p) => this.shippingService.itemsOfParcels(groupId, [p.parcel_no])));
    const nos = returning.map((p) => p.parcel_no);
    const status = shipmentStatusWithoutLost(
      (shipment.carrier_parcels ?? []).map((p) => ({
        carrier_status: p.carrier_status,
        lost_confirmed_at: p.lost_confirmed_at,
        back_state: nos.includes(p.parcel_no) ? ('waiting' as const) : (p.back_state ?? null),
      })),
    ) ?? ShipmentStatus.RETURNED_TO_WAREHOUSE;
    const { doc, slips } = await this.runInTransaction(async (session) => {
      const updated = await this.shipmentModel.findOneAndUpdate(
        { _id: shipment._id, __v: expectedVersion },
        { $set: { status, returned_at: at, 'carrier_parcels.$[p].back_state': 'waiting' }, $inc: { __v: 1 } },
        { returnDocument: 'after', arrayFilters: [{ 'p.parcel_no': { $in: nos } }], session },
      );
      if (!updated) this.throwConflict(shipment._id.toString(), expectedVersion);
      await this.writeEvent(updated, shipment.status, {
        to: status,
        eventType: ShipmentEventType.RETURN_RECEIVED,
        actor,
        note: `Kho đã nhận lại kiện ${nos.join(', ')}, còn nguyên — chờ chọn giao lại hay nhập kho${note ? `. ${note}` : ''}`,
      }, session, { skipWriteback: true });
      const created: ReturnRequestDocument[] = [];
      for (const [i, p] of returning.entries()) {
        created.push(await this.returnsService.createWaitingDecision(updated, p, contents[i] ?? null, actor.userId, session));
      }
      return { doc: updated, slips: created };
    });
    for (const slip of slips) {
      for (const role of [UserRole.STORE_OWNER, UserRole.ADMIN]) {
        try {
          await this.notificationsService.notify({
            recipientRole: role, type: NotificationType.PARCEL_WAITING_DECISION, severity: 'warning',
            title: `Kiện ${slip.trip?.carrier_order_code ?? doc.shipment_code} đã về kho — giao lại hay nhập kho?`,
            message: `${slip.trip ? DELIVERY_FAILURE_REASON_LABELS[slip.trip.reason_code] : 'Giao thất bại'}. Kho giữ nguyên kiện, chưa mở. Gọi khách rồi chọn cách xử lý ở phiếu ${slip.rma_code}.`,
            relatedEntityType: 'return_request', relatedEntityId: slip._id.toString(),
          });
        } catch (error) {
          this.logger.warn('Gửi thông báo kiện chờ quyết định thất bại (không ảnh hưởng phiếu).', error);
        }
      }
    }
    return doc;
  }

  // ------------------------------------------ route cũ (giữ tương thích FE)

  async findByGroup(orderGroupId: string): Promise<ShipmentDocument | null> {
    return this.shipmentModel.findOne({ order_group_id: new Types.ObjectId(orderGroupId), direction: 'forward' });
  }

  /** POST /order-groups/:id/fulfillment/deliver (cũ). */
  async legacyDeliver(orderGroupId: string, groupVersion: number, actor: ShipmentActor): Promise<void> {
    const shipment = (await this.findByGroup(orderGroupId)) ?? (await this.startDelivery(orderGroupId, actor));
    await this.markDelivered(shipment._id.toString(), shipment.__v, actor, 'Qua route cũ fulfillment/deliver', groupVersion);
  }

  /**
   * POST /order-groups/:id/fulfillment/return (cũ). Nhóm đơn "shipped": đóng vận
   * đơn về "đã hoàn về kho" (bỏ qua các bước trung gian — route cũ không có).
   * Nhóm đơn "delivered" (khách trả sau khi nhận): giữ hành vi cũ, chỉ ghi lịch sử —
   * luồng trả hàng đầy đủ là G3.
   */
  async legacyReturn(orderGroupId: string, groupVersion: number, actor: ShipmentActor): Promise<void> {
    const group = await this.orderGroupsService.findOrderGroupById(orderGroupId);
    const shipment = (await this.findByGroup(orderGroupId)) ?? (group.fulfillment_status === GroupFulfillmentStatus.SHIPPED ? await this.startDelivery(orderGroupId, actor) : null);

    await this.runInTransaction(async (session) => {
      if (shipment && group.fulfillment_status === GroupFulfillmentStatus.SHIPPED) {
        const updated = await this.shipmentModel.findOneAndUpdate(
          { _id: shipment._id, __v: shipment.__v },
          { $set: { status: ShipmentStatus.RETURNED_TO_WAREHOUSE, returned_at: new Date() }, $inc: { __v: 1 } },
          { returnDocument: 'after', session },
        );
        if (!updated) this.throwConflict(shipment._id.toString(), shipment.__v);
        await this.writeEvent(shipment, shipment.status, {
          to: ShipmentStatus.RETURNED_TO_WAREHOUSE, eventType: ShipmentEventType.LEGACY_RETURN, actor, note: 'Hoàn qua route cũ fulfillment/return',
        }, session);
        // G3 — hàng đã về kho qua route cũ -> cũng phải có phiếu hoàn để kiểm hàng + nhập lại tồn.
        await this.returnsService.createFromFailedDelivery(orderGroupId, shipment._id.toString(), actor.userId, session);
      } else if (shipment) {
        await this.writeEvent(shipment, shipment.status, {
          to: shipment.status, eventType: ShipmentEventType.LEGACY_RETURN, actor, note: 'Khách trả hàng sau khi đã giao (route cũ) — trạng thái vận đơn giữ nguyên',
        }, session);
      }
      await this.orderGroupsService.transitionFulfillmentStatus(orderGroupId, GroupFulfillmentStatus.RETURNED, groupVersion, session);
    });
  }

  // ------------------------------------------------------------ nội bộ

  /**
   * Chặn tạo vận đơn thứ 2 cho cùng nhóm đơn. C4 (14/10/2026): vận đơn hãng đã HUỶ
   * (cancelled) thì được đặt lại — trả về để createShipmentDoc dùng lại đúng document
   * (index unique order_group_id + direction giữ nguyên, không phải migration).
   */
  private async assertNoShipment(group: OrderGroupDocument): Promise<ShipmentDocument | null> {
    const existing = await this.shipmentModel.exists({
      order_group_id: group._id,
      direction: 'forward',
      status: { $ne: ShipmentStatus.CANCELLED },
    });
    if (existing) {
      throw new AppException(
        SHIPMENT_ERROR_CODES.ALREADY_EXISTS,
        'Nhóm đơn này đã có vận đơn — dùng các nút trên vận đơn đó.',
        HttpStatus.CONFLICT,
        { orderGroupId: group._id.toString(), shipmentId: existing._id.toString() },
      );
    }
    // Vận đơn đã huỷ chỉ có khi giao qua hãng API (cần LiveCarrierService) → không có thì khỏi tìm.
    if (!this.liveCarrier) return null;
    return this.shipmentModel.findOne({ order_group_id: group._id, direction: 'forward', status: ShipmentStatus.CANCELLED });
  }

  private async createShipmentDoc(
    group: OrderGroupDocument,
    actor: ShipmentActor,
    session: ClientSession,
    extras: ShipmentExtras = {},
    options: { status?: ShipmentStatus; reuse?: ShipmentDocument | null; plannedParcels?: PlannedCarrierParcel[] } = {},
  ): Promise<ShipmentDocument> {
    const d = new Date();
    const status = options.status ?? ShipmentStatus.OUT_FOR_DELIVERY;
    if (options.reuse) {
      // C4 — đặt lại vận đơn đã huỷ ở hãng: giữ mã SHP-..., tăng lần đặt (client_order_code mới).
      const round = (options.reuse.booking_round ?? 1) + 1;
      const fresh = {
        ...this.resetFields(),
        ...extras,
        status,
        booking_round: round,
        carrier_parcels: this.buildCarrierParcels(options.reuse.shipment_code, round, options.plannedParcels ?? []),
        due_at: extras.due_at ?? addBusinessHours(d, deliveryDueBusinessHours()),
        created_by: actor.userId,
      };
      const updated = await this.shipmentModel.findOneAndUpdate(
        { _id: options.reuse._id, status: ShipmentStatus.CANCELLED },
        { $set: fresh, $inc: { __v: 1 } },
        { returnDocument: 'after', session },
      );
      if (!updated) this.throwConflict(options.reuse._id.toString(), options.reuse.__v);
      return updated;
    }
    const id = new Types.ObjectId();
    const ymd = `${String(d.getFullYear() % 100).padStart(2, '0')}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
    const shipmentCode = `SHP-${ymd}-${id.toString().slice(-6).toUpperCase()}`;
    try {
      const [doc] = await this.shipmentModel.create([{
        due_at: addBusinessHours(d, deliveryDueBusinessHours()),
        ...extras,
        _id: id,
        shipment_code: shipmentCode,
        tracking_code: shipmentCode,
        order_group_id: group._id,
        direction: 'forward',
        status,
        attempt_count: 1,
        max_attempts: MAX_DELIVERY_ATTEMPTS,
        booking_round: 1,
        carrier_parcels: this.buildCarrierParcels(shipmentCode, 1, options.plannedParcels ?? []),
        created_by: actor.userId,
      }], { session });
      if (!doc) throw new Error('Tạo vận đơn không trả về document');
      return doc;
    } catch (error: unknown) {
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === 11000) {
        throw new AppException(SHIPMENT_ERROR_CODES.ALREADY_EXISTS, 'Nhóm đơn này vừa được người khác tạo vận đơn.', HttpStatus.CONFLICT, { orderGroupId: group._id.toString() });
      }
      throw error;
    }
  }

  private async applyTransition(
    shipment: ShipmentDocument,
    expectedVersion: number,
    steps: TransitionStep[],
    extraSet: Record<string, unknown>,
    group?: { target: GroupFulfillmentStatus; expectedVersion?: number },
    incAttempt = false,
    afterUpdate?: (session: ClientSession, updated: ShipmentDocument) => Promise<void>,
  ): Promise<ShipmentDocument> {
    let from = shipment.status;
    for (const step of steps) {
      if (!isValidShipmentTransition(from, step.to)) {
        throw new AppException(
          SHIPMENT_ERROR_CODES.INVALID_TRANSITION,
          `Không thể chuyển vận đơn từ "${from}" sang "${step.to}".`,
          HttpStatus.CONFLICT,
          { shipmentId: shipment._id.toString(), from, to: step.to },
        );
      }
      from = step.to;
    }
    if (incAttempt && shipment.attempt_count >= shipment.max_attempts) {
      throw new AppException(SHIPMENT_ERROR_CODES.INVALID_TRANSITION, 'Đã hết số lần giao cho phép.', HttpStatus.CONFLICT, { shipmentId: shipment._id.toString() });
    }
    const finalStatus = from;

    return this.runInTransaction(async (session) => {
      const updated = await this.shipmentModel.findOneAndUpdate(
        { _id: shipment._id, __v: expectedVersion },
        { $set: { status: finalStatus, ...extraSet }, $inc: { __v: 1, ...(incAttempt ? { attempt_count: 1 } : {}) } },
        { returnDocument: 'after', session },
      );
      if (!updated) this.throwConflict(shipment._id.toString(), expectedVersion);

      let prev: ShipmentStatus = shipment.status;
      for (const step of steps) {
        await this.writeEvent(updated, prev, step, session);
        prev = step.to;
      }
      if (group) {
        const g = await this.orderGroupsService.findOrderGroupById(shipment.order_group_id.toString());
        await this.orderGroupsService.transitionFulfillmentStatus(g._id.toString(), group.target, group.expectedVersion ?? g.__v, session);
      }
      if (afterUpdate) await afterUpdate(session, updated);
      this.logger.log(`Vận đơn ${updated.shipment_code}: ${shipment.status} -> ${finalStatus}`);
      return updated;
    });
  }

  async writeEvent(
    shipment: ShipmentDocument,
    from: ShipmentStatus | null,
    step: TransitionStep,
    session: ClientSession,
    meta: { source?: string | null; carrierStatus?: string | null; skipWriteback?: boolean } = {},
  ): Promise<void> {
    await this.eventModel.create([{
      ...(meta.source ? { source: meta.source } : {}),
      ...(meta.carrierStatus ? { carrier_status: meta.carrierStatus } : {}),
      shipment_id: shipment._id,
      order_group_id: shipment.order_group_id,
      event_type: step.eventType,
      status_from: from,
      status_to: step.to,
      attempt_no: shipment.attempt_count,
      actor_id: step.actor.userId,
      actor_role: step.actor.role,
      reason_code: step.reasonCode ?? null,
      note: step.note ?? null,
      ...(step.photoUrls?.length ? { photo_urls: step.photoUrls } : {}),
      occurred_at: new Date(),
    }], { session });

    // 20/10/2026 — báo sàn (AURELLE) cùng transaction: shipped/delivered/failed_delivery/...
    // 28/10/2026 (G2) — sự kiện hãng của vận đơn có kiện theo đơn: báo sàn theo TỪNG đơn
    // (applyCarrierEvent → enqueueOrderPush), không báo trạng thái gộp của cả vận đơn.
    const writebackStatus = meta.skipWriteback || step.skipWriteback ? null : writebackStatusForShipment(step.to);
    if (writebackStatus) {
      await enqueueStatusPush(
        this.statusOutboxModel,
        {
          orderGroupId: shipment.order_group_id,
          shipmentId: shipment._id,
          status: writebackStatus,
          reason: step.reasonCode ?? step.note ?? null,
          // Cùng 1 lần giao: awaiting_pickup/in_transit/out_for_delivery gộp thành 1 dòng `shipped`.
          // Đặt lại vận đơn sau khi huỷ ở hãng (booking_round >= 2) là một lượt giao MỚI → khóa khác,
          // nếu không sự kiện `shipped` của lượt mới bị coi là trùng và website kẹt ở "đã đóng gói".
          discriminator: (shipment.booking_round ?? 1) > 1 ? `${String(shipment.attempt_count)}.r${String(shipment.booking_round)}` : shipment.attempt_count,
        },
        session,
      );
    }
  }

  throwConflict(shipmentId: string, expectedVersion: number): never {
    throw new AppException(
      SHIPMENT_ERROR_CODES.STATE_CONFLICT,
      'Vận đơn vừa được người khác thay đổi — tải lại rồi thử lại.',
      HttpStatus.CONFLICT,
      { shipmentId, expectedVersion },
    );
  }

  async runInTransaction<T>(work: (session: ClientSession) => Promise<T>): Promise<T> {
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

  // ===================================================================
  // Gộp thi_dev (04/10/2026) — giao chung chuyến + chọn hãng + lịch lấy hàng
  // ===================================================================

  /**
   * Tạo N vận đơn (mỗi nhóm 1 cái) trong 1 transaction, chung 1 mã chuyến.
   * Chỉ nhận nhóm đã `packed`; ≥2 nhóm thì BẮT BUỘC cùng `recipient_key` hoặc cùng `manual_link_id`
   * (Mục 9.5). Bắt buộc chọn hãng + dịch vụ; cước tính từ kiện thật của kế
   * hoạch đóng gói, ghi lên vận đơn và lên từng kiện. Mỗi vận đơn đi đúng
   * vòng đời G1 (out_for_delivery, có lịch sử, SLA).
   */
  async createBatch(
    orderGroupIds: string[],
    carrier: CarrierChoice,
    note: string | undefined,
    actor: ShipmentActor,
  ): Promise<ShipmentBatchResult> {
    const uniqueIds = Array.from(new Set(orderGroupIds));
    if (uniqueIds.length === 0) {
      throw new AppException(SHIPMENT_ERROR_CODES.EMPTY_GROUP_LIST, 'Phải chọn ít nhất 1 nhóm đơn.', HttpStatus.BAD_REQUEST);
    }
    if (carrier.pickupAt) this.assertPickupNotPast(carrier.pickupAt);

    const groups: OrderGroupDocument[] = [];
    const reusable = new Map<string, ShipmentDocument | null>();
    for (const id of uniqueIds) {
      const group = await this.orderGroupsService.findOrderGroupById(id);
      // 01/12/2026 — nhóm hỏa tốc đi Ahamove riêng (POST /shipments), không gộp chuyến; Ahamove không nhận nhóm thường.
      if (group.requires_express_carrier) {
        throw new AppException(
          SHIPMENT_ERROR_CODES.EXPRESS_CARRIER_REQUIRED,
          'Có nhóm giao hỏa tốc — tạo vận đơn riêng cho nhóm đó (giao qua Ahamove), không gộp vào chuyến.',
          HttpStatus.CONFLICT,
          { orderGroupId: id },
        );
      }
      this.assertCarrierFitsGroup(id, false, carrier.carrierCode);
      if (group.fulfillment_status !== GroupFulfillmentStatus.PACKED) {
        throw new AppException(
          SHIPMENT_ERROR_CODES.GROUP_NOT_READY,
          `Nhóm đơn ${id} đang ở trạng thái "${group.fulfillment_status}" — chỉ tạo vận đơn khi đã đóng gói xong (packed).`,
          HttpStatus.CONFLICT,
          { orderGroupId: id, status: group.fulfillment_status },
        );
      }
      reusable.set(id, await this.assertNoShipment(group));
      await this.assertNothingToUnpack(id);
      groups.push(group);
    }
    if (groups.length > 1) {
      // Cùng người nhận = cùng recipient_key (tự động) HOẶC cùng manual_link_id
      // (Coordinator liên kết tay, 13/10/2026 — VD đơn Lazada bị che dữ liệu).
      const key = groups[0]?.recipient_key ?? null;
      const linkId = groups[0]?.manual_link_id?.toString() ?? null;
      const sameRecipient = key !== null && groups.every((g) => g.recipient_key === key);
      const sameManualLink =
        linkId !== null && groups.every((g) => g.manual_link_id?.toString() === linkId);
      if (!sameRecipient && !sameManualLink) {
        throw new AppException(
          SHIPMENT_ERROR_CODES.RECIPIENT_MISMATCH,
          'Chỉ được giao chung chuyến các nhóm đơn cùng người nhận (cùng recipient_key) hoặc đã được liên kết tay (POST /order-groups/:id/link).',
          HttpStatus.BAD_REQUEST,
          { orderGroupIds: uniqueIds },
        );
      }
    }

    const quotes = new Map<string, ServiceQuote>();
    for (const group of groups) {
      const id = group._id.toString();
      quotes.set(id, await this.shippingService.quoteChosenService(id, carrier.carrierCode, carrier.serviceCode, carrier.toLocation));
    }
    const liveIds = new Set([...quotes.entries()].filter(([, q]) => q.isLive === true).map(([id]) => id));

    // AOFP-771 — cả chuyến chung một ca (cùng hãng, cùng lần tài xế tới).
    const shift = liveIds.size > 0 ? await this.resolvePickShift(carrier.carrierCode, carrier.pickupShiftId) : null;
    const tripCode = this.generateTripCode();
    const now = new Date();
    const created = await this.runInTransaction(async (session) => {
      const rows: ShipmentBatchResult['shipments'] = [];
      for (const group of groups) {
        const id = group._id.toString();
        const quote = quotes.get(id);
        if (!quote) throw new Error(`Thiếu báo giá cho nhóm ${id}`);
        const live = liveIds.has(id);
        const initialStatus = live ? ShipmentStatus.AWAITING_PICKUP : ShipmentStatus.OUT_FOR_DELIVERY;
        const extras = {
          ...this.quoteExtras(quote, now, carrier.pickupAt),
          trip_code: tripCode,
          note: note ?? null,
          ...(live ? this.liveExtras(carrier.toLocation, quote.carrierCode) : {}),
          ...(live && shift ? { pickup_shift: shift, pickup_at: shift.from } : {}),
        };
        const shipment = await this.createShipmentDoc(group, actor, session, extras, {
          status: initialStatus,
          reuse: reusable.get(id) ?? null,
          plannedParcels: live ? this.plannedParcelsOf(quote) : [],
        });
        await this.writeEvent(shipment, null, {
          to: initialStatus,
          eventType: ShipmentEventType.START_DELIVERY,
          actor,
          note: `Chuyến ${tripCode}${live ? ` — tạo vận đơn ${quote.carrierName}, chờ hãng lấy hàng` : ''}${note ? ` — ${note}` : ''}`,
        }, session, { skipWriteback: live }); // AOFP-325 — như startDelivery
        await this.shippingService.persistCosts(id, quote, session);
        await this.orderGroupsService.transitionFulfillmentStatus(id, GroupFulfillmentStatus.SHIPPED, group.__v, session);
        rows.push({
          id: shipment._id.toString(),
          orderGroupId: id,
          trackingCode: shipment.shipment_code,
          parcelCount: quote.parcels.length,
          estimatedCostVnd: quote.totalCostVnd,
          etaFrom: extras.eta_from ?? now,
          etaTo: extras.eta_to ?? now,
          status: initialStatus,
        });
      }
      return rows;
    });

    // C4 — tạo vận đơn ở hãng cho các nhóm đi hãng API (ngoài transaction, lỗi ghi lên vận đơn).
    for (const row of created) {
      if (!liveIds.has(row.orderGroupId)) continue;
      const booked = await this.bookCarrierParcels(row.id, undefined, shift ?? undefined);
      const parcels = booked.carrier_parcels ?? [];
      row.carrierOrderCodes = parcels.map((p) => p.carrier_order_code).filter((c): c is string => !!c);
      row.bookingError = booked.carrier_booking_error ?? null;
      row.estimatedCostVnd = booked.estimated_cost_vnd ?? row.estimatedCostVnd;
      row.trackingCode = booked.tracking_code ?? row.trackingCode;
      row.status = booked.status;
    }

    this.logger.log(
      `Tạo ${String(created.length)} vận đơn (${carrier.carrierCode}/${carrier.serviceCode}), chuyến ${tripCode}, nhóm: ${uniqueIds.join(', ')}.`,
    );
    return {
      tripCode,
      carrierCode: carrier.carrierCode,
      serviceCode: carrier.serviceCode,
      totalCostVnd: created.reduce((sum, row) => sum + row.estimatedCostVnd, 0),
      shipments: created,
    };
  }

  /** Đặt/đổi lịch hãng đến lấy hàng (chỉ lịch — chưa gọi API hãng thật). */
  /** AOFP-771 — ca lấy hàng cho ô chọn ở web. */
  async listPickShifts(carrierCode: string): Promise<CarrierPickShift[]> {
    return this.liveCarrier ? this.liveCarrier.listPickShifts(carrierCode) : [];
  }

  async schedulePickup(id: string, pickupAt: Date): Promise<ShipmentDocument> {
    const shipment = await this.getShipment(id);
    // AOFP-771 — đã hẹn ca với hãng thì giờ của OptiPack không được lệch với hãng.
    if (shipment.pickup_shift) {
      throw new AppException(
        SHIPMENT_ERROR_CODES.PICKUP_ALREADY_BOOKED,
        'Vận đơn này đã hẹn theo ca của hãng — không đổi giờ riêng trong OptiPack.',
        HttpStatus.CONFLICT,
        { shipmentId: id },
      );
    }
    this.assertPickupNotPast(pickupAt);
    const updated = await this.shipmentModel.findByIdAndUpdate(
      id,
      { $set: { pickup_at: pickupAt } },
      { returnDocument: 'after' },
    );
    return updated ?? this.getShipment(id);
  }

  private quoteExtras(
    quote: ServiceQuote,
    now: Date,
    pickupAt?: Date,
  ): ShipmentExtras & { eta_from: Date; eta_to: Date } {
    return {
      carrier_code: quote.carrierCode,
      carrier_name: quote.carrierName,
      service_code: quote.serviceCode,
      service_name: quote.serviceName,
      parcel_count: quote.parcels.length,
      chargeable_weight_g: quote.totalChargeableG,
      estimated_cost_vnd: quote.totalCostVnd,
      is_sample_rate: quote.isSample,
      eta_from: new Date(now.getTime() + quote.etaMinDays * DAY_MS),
      eta_to: new Date(now.getTime() + quote.etaMaxDays * DAY_MS),
      pickup_at: pickupAt ?? null,
    };
  }

  private assertPickupNotPast(pickupAt: Date): void {
    if (pickupAt.getTime() < Date.now() - 60_000) {
      throw new AppException(
        SHIPMENT_ERROR_CODES.PICKUP_IN_PAST,
        'Thời điểm hãng đến lấy hàng không được ở quá khứ.',
        HttpStatus.BAD_REQUEST,
        { pickupAt: pickupAt.toISOString() },
      );
    }
  }

  private generateTripCode(): string {
    const now = new Date();
    const yy = String(now.getFullYear() % 100).padStart(2, '0');
    const mm = String(now.getMonth() + 1).padStart(2, '0');
    const dd = String(now.getDate()).padStart(2, '0');
    return `TRIP-${yy}${mm}${dd}-${randomBytes(2).toString('hex').toUpperCase()}`;
  }

  // ===================================================================
  // C4/C5 (14/10/2026) — vận đơn giao qua HÃNG THẬT (GHN / mock theo CARRIER_MODE)
  // ===================================================================
  // Nguyên tắc demo (chốt 07/10): phần "tiền" gọi hãng thật (phí, mã vận đơn, nhãn,
  // huỷ); phần "di chuyển" mô phỏng — nút trên web dựng đúng payload webhook GHN và đi
  // CÙNG hàm với webhook thật (processCarrierEvent). Shop KHÔNG có quyền đổi trạng thái
  // đơn bên GHN; mọi thay đổi ở đây chỉ nằm trong DB OptiPack.

  private requireLiveCarrier(): LiveCarrierService {
    if (!this.liveCarrier) {
      throw new AppException('SHIP_LIVE_CARRIER_UNAVAILABLE', 'Chưa nạp module đơn vị vận chuyển — không gọi được hãng.', HttpStatus.SERVICE_UNAVAILABLE);
    }
    return this.liveCarrier;
  }

  private isCarrierManaged(shipment: Pick<Shipment, 'carrier_kind'>): boolean {
    return shipment.carrier_kind === 'live';
  }

  /** Nút G1 (giao thành công / thất bại / giao lại) chỉ dành cho vận đơn hãng bảng cước / Tiki tới lấy. */
  private assertNotCarrierManaged(shipment: ShipmentDocument): void {
    if (this.isCarrierManaged(shipment)) {
      throw new AppException(
        SHIPMENT_ERROR_CODES.MANAGED_BY_CARRIER,
        `Vận đơn ${shipment.shipment_code} do hãng ${shipment.carrier_name ?? ''} quản lý — trạng thái giao đến từ hãng (webhook) hoặc nút mô phỏng POST /shipments/:id/carrier/simulate.`,
        HttpStatus.CONFLICT,
        { shipmentId: shipment._id.toString() },
      );
    }
  }

  assertCarrierShipment(shipment: ShipmentDocument): void {
    if (!this.isCarrierManaged(shipment)) {
      throw new AppException(
        SHIPMENT_ERROR_CODES.NOT_CARRIER_SHIPMENT,
        `Vận đơn ${shipment.shipment_code} không giao qua hãng API — thao tác này không áp dụng.`,
        HttpStatus.BAD_REQUEST,
        { shipmentId: shipment._id.toString() },
      );
    }
  }

  private liveExtras(toLocation: ToLocationInput | null | undefined, carrierCode: string): ShipmentExtras {
    return {
      carrier_kind: 'live',
      carrier_adapter: this.liveCarrier?.adapterCodeFor(carrierCode) ?? null,
      to_location: toLocation
        ? {
            street: toLocation.street ?? null,
            ward_name: toLocation.ward_name ?? null,
            province_name: toLocation.province_name ?? null,
            phone: toLocation.phone ?? null,
          }
        : null,
    };
  }

  private plannedParcelsOf(quote: ServiceQuote): PlannedCarrierParcel[] {
    return quote.parcels
      .filter((p) => p.parcelNo !== undefined && p.orderId !== null)
      .map((p) => ({
        parcel_no: p.parcelNo ?? 0,
        order_id: p.orderId ?? '',
        order_ids: p.orderIds && p.orderIds.length > 0 ? p.orderIds : [p.orderId ?? ''],
      }));
  }

  private buildCarrierParcels(shipmentCode: string, round: number, planned: PlannedCarrierParcel[]): CarrierParcel[] {
    return planned.map((p) => ({
      parcel_no: p.parcel_no,
      order_id: new Types.ObjectId(p.order_id),
      order_ids: p.order_ids.map((id) => new Types.ObjectId(id)),
      platform_order_id: null,
      client_order_code: carrierClientCode(shipmentCode, round, p.parcel_no),
      carrier_order_code: null,
      sort_code: null,
      weight_g: null,
      length_cm: null,
      width_cm: null,
      height_cm: null,
      fee: null,
      expected_delivery_at: null,
      carrier_status: null,
      carrier_status_at: null,
      booking_error: null,
    }));
  }

  /** Field đưa về mặc định khi đặt lại vận đơn đã huỷ. */
  private resetFields(): Record<string, unknown> {
    return {
      attempt_count: 1,
      last_failure_reason: null,
      delivered_at: null,
      returned_at: null,
      next_attempt_not_before: null,
      is_overdue: false,
      trip_code: null,
      carrier_status: null,
      carrier_booking_error: null,
      carrier_incident: null,
      picked_up_at: null,
      carrier_returned_at: null,
      cancelled_at: null,
      pickup_shift: null,
      pickup_missed_at: null,
      handover_unconfirmed_at: null,
    };
  }

  /**
   * C4 — tạo vận đơn ở hãng cho các kiện CHƯA có mã hãng (gọi lại an toàn: hãng nhận cùng
   * client_order_code thì trả đơn cũ). Lỗi từng kiện ghi vào `booking_error` của kiện và
   * `carrier_booking_error` của vận đơn — không ném lỗi, để vận đơn vẫn hiện cho Coordinator sửa.
   * AOFP-326 — kiện đã HUỶ ở hãng cũng đặt lại được (kể cả khi kiện khác đang chạy): bỏ mã cũ,
   * dùng client_order_code mới (cùng mã thì hãng trả lại đơn đã huỷ).
   */
  async bookCarrierParcels(
    shipmentId: string,
    pickupShiftId?: number,
    justResolved?: PickupShift,
  ): Promise<ShipmentDocument> {
    const shipment = await this.getShipment(shipmentId);
    this.assertCarrierShipment(shipment);
    const again = (shipment.carrier_parcels ?? []).some((p) => (p.trip_no ?? 1) > 1 && !p.carrier_order_code); // kiện giao lại đi được cả khi kiện khác đang quay về
    if (!REBOOKABLE_SHIPMENT_STATUSES.includes(shipment.status) && !again) return shipment;
    const needsBooking = (p: CarrierParcel): boolean => !p.carrier_order_code || p.carrier_status === 'cancel';
    const pending = (shipment.carrier_parcels ?? []).filter(needsBooking);
    if (pending.length === 0) return shipment;
    const live = this.requireLiveCarrier();
    // Lượt đặt đầu vừa hỏi hãng xong thì dùng luôn, không hỏi lại.
    const shift = justResolved ?? (await this.shiftForBooking(shipment, pickupShiftId));
    const service = await this.shippingService.resolveLiveService(shipment.carrier_code ?? '', shipment.service_code ?? '');
    const parcelsByNo = new Map(
      (await this.shippingService.parcelsOfGroup(shipment.order_group_id.toString())).map((p) => [p.parcelNo ?? -1, p]),
    );
    // Kiện giao lại có thể mang địa chỉ riêng, vừa hỏi lại khách.
    const toLocationOf = (p: CarrierParcel): ToLocationInput | null => {
      const to = p.to_location ?? shipment.to_location;
      return to ? { street: to.street, ward_name: to.ward_name, province_name: to.province_name, phone: to.phone } : null;
    };
    const now = new Date();
    const errors: string[] = [];
    const humanErrors: string[] = []; // AOFP-325 — câu cho người đọc (không kèm mã máy)
    const next: CarrierParcel[] = [];
    // Chia tiền trên MỌI kiện, trừ phần kiện đang có mã đã nhận thu, để tổng luôn bằng tiền đơn.
    const all = shipment.carrier_parcels ?? [];
    const charges = await live.chargesFor(
      all.map((cp) => ({
        orderId: cp.order_id.toString(),
        orderIds: carrierParcelOrderIds(cp).map((id) => id.toString()),
        parcelNo: cp.parcel_no,
        contents: parcelsByNo.get(cp.parcel_no)?.contents,
      })),
      all.map((cp) => (needsBooking(cp) ? null : shareOfCod(cp))), // phí giao lại không phải tiền đơn
    );
    for (const [idx, cp] of (shipment.carrier_parcels ?? []).entries()) {
      const plain: CarrierParcel = {
        parcel_no: cp.parcel_no,
        order_id: cp.order_id,
        order_ids: carrierParcelOrderIds(cp),
        platform_order_id: cp.platform_order_id ?? null,
        client_order_code: cp.client_order_code,
        carrier_order_code: cp.carrier_order_code ?? null,
        sort_code: cp.sort_code ?? null,
        weight_g: cp.weight_g ?? null,
        length_cm: cp.length_cm ?? null,
        width_cm: cp.width_cm ?? null,
        height_cm: cp.height_cm ?? null,
        fee: cp.fee ?? null,
        expected_delivery_at: cp.expected_delivery_at ?? null,
        carrier_status: cp.carrier_status ?? null,
        carrier_status_at: cp.carrier_status_at ?? null,
        booking_error: cp.booking_error ?? null,
        cod_amount: cp.cod_amount ?? 0,
        handed_over_at: cp.handed_over_at ?? null,
        handed_over_by: cp.handed_over_by ?? null,
        handover_missing_reason: cp.handover_missing_reason ?? null,
        lost_confirmed_at: cp.lost_confirmed_at ?? null,
        lost_confirmed_by: cp.lost_confirmed_by ?? null,
        lost_note: cp.lost_note ?? null,
        losses: cp.losses ?? [],
        compensation_vnd: cp.compensation_vnd ?? null,
        compensation_note: cp.compensation_note ?? null,
        compensation_by: cp.compensation_by ?? null,
        compensation_at: cp.compensation_at ?? null,
        compensation_history: cp.compensation_history ?? [],
        trip_no: cp.trip_no ?? 1,
        back_state: cp.back_state ?? null,
        extra_fee_vnd: cp.extra_fee_vnd ?? 0,
        past_fee_vnd: cp.past_fee_vnd ?? 0,
        last_failure_reason: cp.last_failure_reason ?? null,
        last_failed_at: cp.last_failed_at ?? null,
        to_location: cp.to_location ?? null,
        delivery_note: cp.delivery_note ?? null,
        renewed_at: cp.renewed_at ?? null,
        previous: cp.previous ?? null,
      };
      if (!needsBooking(plain)) {
        next.push(plain);
        continue;
      }
      if (plain.carrier_order_code) {
        Object.assign(plain, { carrier_order_code: null, client_order_code: rebookClientCode(plain.client_order_code), carrier_status: null, carrier_status_at: null, sort_code: null, fee: null, handed_over_at: null, handed_over_by: null, handover_missing_reason: null });
      }
      const parcel = parcelsByNo.get(cp.parcel_no);
      const charge = charges[idx];
      if (!parcel || !charge) {
        plain.booking_error = `Kiện ${String(cp.parcel_no)} không còn trong kế hoạch đóng gói.`;
        errors.push(plain.booking_error);
        next.push(plain);
        continue;
      }
      try {
        const booked = await live.bookParcel({
          clientOrderCode: plain.client_order_code,
          parcel,
          service,
          toLocation: toLocationOf(plain),
          note: [shipment.note, plain.delivery_note ? `Khách hẹn nhận: ${plain.delivery_note}` : null].filter(Boolean).join('. ') || null,
          // Phí giao lại khách phải trả: shipper thu cùng tiền đơn.
          charge: { ...charge, codAmount: charge.codAmount + (plain.extra_fee_vnd ?? 0) },
          ...(shift ? { pickShiftId: shift.shift_id } : {}),
        });
        Object.assign(plain, {
          carrier_order_code: booked.result.carrier_order_code || null,
          sort_code: booked.result.sort_code,
          weight_g: booked.carrierParcel.weight_g,
          length_cm: booked.carrierParcel.length_cm,
          width_cm: booked.carrierParcel.width_cm,
          height_cm: booked.carrierParcel.height_cm,
          fee: { ...booked.result.fee },
          expected_delivery_at: booked.result.expected_delivery_at,
          carrier_status: 'ready_to_pick',
          carrier_status_at: now,
          booking_error: null,
          cod_amount: charge.codAmount + (plain.extra_fee_vnd ?? 0),
        });
      } catch (error: unknown) {
        const code = error instanceof AppException ? error.errorCode : 'CARRIER_UNAVAILABLE';
        const message = error instanceof Error ? error.message : String(error);
        plain.booking_error = `${code}: ${message}`;
        errors.push(`Kiện ${String(cp.parcel_no)} — ${plain.booking_error}`);
        humanErrors.push(`kiện ${String(cp.parcel_no)}: ${message}`);
      }
      next.push(plain);
    }
    const booked = next.filter((p) => p.carrier_order_code);
    // Gồm cả phí các chuyến trước của kiện giao lại.
    const totalFee = booked.reduce((sum, p) => sum + (p.fee?.total ?? 0) + (p.past_fee_vnd ?? 0), 0);
    const latest = booked.reduce<Date | null>(
      (max, p) => (p.expected_delivery_at && (!max || p.expected_delivery_at > max) ? p.expected_delivery_at : max),
      null,
    );
    const awaiting = shipment.status === ShipmentStatus.AWAITING_PICKUP;
    const set: Record<string, unknown> = {
      carrier_parcels: next,
      carrier_booking_error: errors.length > 0 ? errors.join(' | ') : null,
      // AOFP-769 — đặt lại lẻ thì kiện đi đơn riêng, không còn thuộc chuyến hỏa tốc.
      ...(this.isExpressTrip(shipment) ? { trip_code: null } : {}),
    };
    if (pending.some((p) => p.carrier_status === 'cancel')) set.carrier_incident = cancelledParcelsIncident(next);
    if (booked.length > 0) {
      if (awaiting) set.carrier_status = 'ready_to_pick'; // vận đơn đang chạy: không kéo lùi trạng thái hãng
      if (booked.length === next.length) set.estimated_cost_vnd = totalFee; // cước THẬT hãng tính khi tạo
      if (latest) {
        set.eta_to = latest;
        // hạn giao = ngày giao dự kiến của hãng (cron quá hạn dùng); hỏa tốc giữ giờ hẹn khách (01/12/2026).
        if (!(isAhamove(shipment.carrier_code) && shipment.due_at)) set.due_at = latest;
      }
      if (next.length === 1 && booked[0]?.carrier_order_code) set.tracking_code = booked[0].carrier_order_code;
    }
    const allBookedNow = booked.length === next.length;
    const updated = await this.runInTransaction(async (session) => {
      const doc = await this.shipmentModel.findOneAndUpdate(
        { _id: shipment._id, __v: shipment.__v },
        { $set: set, $inc: { __v: 1 } },
        { returnDocument: 'after', session },
      );
      if (!doc) return null;
      if (allBookedNow) {
        await this.writeEvent(doc, doc.status, {
          to: doc.status,
          eventType: ShipmentEventType.CARRIER_BOOKED,
          actor: SYSTEM_ACTOR,
          note: `Đã tạo vận đơn ${doc.carrier_name ?? ''} (${this.liveCarrier?.adapterCodeFor(doc.carrier_code) ?? ''}): ${booked.map((p) => `kiện ${String(p.parcel_no)} = ${p.carrier_order_code ?? ''}`).join(', ')} — tổng phí ${String(totalFee)}đ`,
        }, session, {
          source: 'manual',
          carrierStatus: 'ready_to_pick',
          // Giao lại đã báo riêng cho đơn của kiện đó, không báo lại cả nhóm.
          skipWriteback: !awaiting || pending.some((p) => (p.trip_no ?? 1) > 1),
        });
      }
      return doc;
    });
    if (!updated) return this.getShipment(shipmentId); // người khác vừa tạo song song — trả bản mới nhất
    if (errors.length > 0) {
      this.logger.warn(`Vận đơn ${updated.shipment_code}: tạo ở hãng chưa đủ — ${errors.join(' | ')}`);
      // AOFP-325 — báo Coordinator (trước đây chỉ ghi log, không ai biết để sửa).
      await this.notifySafe({
        type: NotificationType.CARRIER_BOOKING_FAILED,
        severity: 'warning',
        title: `Vận đơn ${updated.shipment_code}: chưa tạo được ở ${updated.carrier_name ?? 'hãng'}`,
        message: `Chưa tạo được vận đơn ${updated.carrier_name ?? 'hãng'} cho ${humanErrors.join('; ')}. Sửa địa chỉ rồi tạo lại ở hãng.`,
      }, updated, [UserRole.SHIPPING_COORDINATOR]);
    }
    return updated;
  }

  /** AOFP-325 — trạng thái hãng mô phỏng được; rỗng khi môi trường không bật cờ mô phỏng. */
  simulatableCarrierStatuses(): { status: string; label: string }[] {
    if (this.configService?.get<boolean>('carrier.manualStatusEnabled') !== true) return [];
    return SIMULATABLE_GHN_STATUSES.map((status) => ({ status, label: GHN_STATUS_LABELS[status] ?? status }));
  }

  /** C4 — sửa địa chỉ gửi hãng (chỉ khi còn kiện CHƯA có mã hãng), rồi tạo lại ở hãng. */
  async updateToLocation(shipmentId: string, toLocation: ToLocationInput, pickupShiftId?: number): Promise<ShipmentDocument> {
    const shipment = await this.getShipment(shipmentId);
    this.assertCarrierShipment(shipment);
    const hasUnbooked = (shipment.carrier_parcels ?? []).some((p) => !p.carrier_order_code);
    // Kiện giao lại chưa đặt được thì sửa địa chỉ của riêng kiện đó, kể cả khi kiện khác đang chạy.
    const again = (shipment.carrier_parcels ?? []).filter((p) => !p.carrier_order_code && (p.trip_no ?? 1) > 1);
    if ((shipment.status !== ShipmentStatus.AWAITING_PICKUP && again.length === 0) || !hasUnbooked) {
      throw new AppException(
        SHIPMENT_ERROR_CODES.TO_LOCATION_LOCKED,
        'Mọi kiện đã có mã vận đơn ở hãng — muốn đổi địa chỉ phải huỷ vận đơn ở hãng rồi tạo lại.',
        HttpStatus.CONFLICT,
        { shipmentId },
      );
    }
    const prev = again[0]?.to_location ?? shipment.to_location;
    const merged = {
      street: toLocation.street !== undefined ? toLocation.street : (prev?.street ?? null),
      ward_name: toLocation.ward_name ?? prev?.ward_name ?? null,
      province_name: toLocation.province_name ?? prev?.province_name ?? null,
      phone: toLocation.phone ?? prev?.phone ?? null,
    };
    const updated = await this.shipmentModel.findOneAndUpdate(
      { _id: shipment._id, __v: shipment.__v },
      again.length > 0
        ? { $set: { 'carrier_parcels.$[p].to_location': merged }, $inc: { __v: 1 } }
        : { $set: { to_location: merged }, $inc: { __v: 1 } },
      { returnDocument: 'after', ...(again.length > 0 ? { arrayFilters: [{ 'p.parcel_no': { $in: again.map((p) => p.parcel_no) } }] } : {}) },
    );
    if (!updated) this.throwConflict(shipmentId, shipment.__v);
    return this.bookCarrierParcels(shipmentId, pickupShiftId);
  }

  /**
   * AOFP-771 — ca gửi cho hãng ở một lượt đặt. Hãng không có ca → null. Bỏ trống → ca sớm nhất còn
   * hạn (ghi đúng ca đã gửi). Không lấy được danh sách mà người dùng không chọn ca → vẫn đặt, để
   * hãng tự xếp; đã chọn ca mà không kiểm được thì báo lỗi, không lặng lẽ đổi ca.
   */
  async resolvePickShift(carrierCode: string, pickupShiftId?: number): Promise<PickupShift | null> {
    if (!this.liveCarrier) return null;
    let shifts: CarrierPickShift[];
    try {
      shifts = await this.liveCarrier.listPickShifts(carrierCode);
    } catch (error: unknown) {
      if (pickupShiftId !== undefined) throw error;
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Không lấy được ca lấy hàng của ${carrierCode}, để hãng tự xếp: ${message}`);
      return null;
    }
    const picked = pickupShiftId === undefined ? shifts[0] : shifts.find((shift) => shift.id === pickupShiftId);
    if (!picked) {
      if (pickupShiftId === undefined) return null;
      throw this.pickShiftUnavailable('Ca lấy hàng đã chọn không còn nữa — chọn ca khác.', { pickupShiftId });
    }
    return { shift_id: picked.id, title: picked.title, from: picked.from, to: picked.to };
  }

  /**
   * AOFP-771 — ca của một lượt đặt lại. Mã ca của hãng đổi theo ngày, nên một ca được nhận ra bằng
   * GIỜ BẮT ĐẦU, không bằng mã đã lưu. Ca đã hẹn đã qua thì bắt chọn ca mới (không tự dời). Còn ca
   * đang hẹn mà đã có kiện mang mã hãng thì không đổi sang giờ khác: mọi kiện chung một ca.
   */
  async shiftForBooking(shipment: ShipmentDocument, pickupShiftId?: number): Promise<PickupShift | null> {
    const current = shipment.pickup_shift ?? null;
    if (pickupShiftId === undefined && !current) return null;
    const currentOpen = current !== null && current.to.getTime() > Date.now();
    let next: PickupShift | null;
    if (pickupShiftId === undefined && current) {
      if (!currentOpen) {
        throw this.pickShiftUnavailable(`Ca đã hẹn (${current.title}) đã qua — chọn ca mới rồi tạo lại.`, {
          pickupShiftId: current.shift_id,
        });
      }
      next = await this.sameShiftToday(shipment.carrier_code ?? '', current);
    } else {
      next = await this.resolvePickShift(shipment.carrier_code ?? '', pickupShiftId);
    }
    if (!next) return null;
    const moved = current !== null && next.from.getTime() !== current.from.getTime();
    const hasBooked = (shipment.carrier_parcels ?? []).some(parcelAwaitingHandover);
    if (moved && hasBooked && currentOpen) {
      throw new AppException(
        SHIPMENT_ERROR_CODES.PICKUP_ALREADY_BOOKED,
        'Đã có kiện đặt với hãng ở ca hiện tại — các kiện còn lại phải cùng ca.',
        HttpStatus.CONFLICT,
        { shipmentId: shipment._id.toString() },
      );
    }
    // Kiện đã đặt từ trước phải dời theo ở hãng TRƯỚC khi lưu, không thì OptiPack ghi ca mới còn hãng giữ ca cũ.
    if (hasBooked && (!current || moved)) await this.pushShiftToCarrier(shipment, next);
    if (!current || moved || next.shift_id !== current.shift_id) {
      await this.shipmentModel.updateOne(
        { _id: shipment._id },
        { $set: { pickup_shift: next, pickup_at: next.from, ...(moved ? { pickup_missed_at: null } : {}) } },
      );
    }
    return next;
  }

  /** AOFP-771 — tra lại mã hiện tại của ca đã hẹn (cùng giờ bắt đầu); không kiểm được thì báo lỗi, không gửi mã cũ. */
  private async sameShiftToday(carrierCode: string, current: PickupShift): Promise<PickupShift> {
    const shifts = this.liveCarrier ? await this.liveCarrier.listPickShifts(carrierCode) : [];
    const same = shifts.find((shift) => shift.from.getTime() === current.from.getTime());
    if (!same) {
      throw this.pickShiftUnavailable(`Hãng không còn nhận ca đã hẹn (${current.title}) — chọn ca khác.`, {
        pickupShiftId: current.shift_id,
      });
    }
    return { shift_id: same.id, title: same.title, from: same.from, to: same.to };
  }

  private pickShiftUnavailable(message: string, details: Record<string, unknown>): AppException {
    return new AppException(SHIPMENT_ERROR_CODES.PICKUP_SHIFT_UNAVAILABLE, message, HttpStatus.CONFLICT, details);
  }

  /** C4 — link in nhãn của hãng (GHN A5) cho mọi kiện đã có mã. */
  async getCarrierLabel(shipmentId: string): Promise<{ url: string; expiresAt: Date; carrierOrderCodes: string[] }> {
    const shipment = await this.getShipment(shipmentId);
    this.assertCarrierShipment(shipment);
    const codes = (shipment.carrier_parcels ?? []).map((p) => p.carrier_order_code).filter((c): c is string => !!c);
    if (codes.length === 0) {
      throw new AppException(SHIPMENT_ERROR_CODES.CARRIER_NOT_BOOKED, 'Chưa kiện nào có mã vận đơn ở hãng.', HttpStatus.CONFLICT, { shipmentId });
    }
    const label = await this.requireLiveCarrier().adapterFor(shipment.carrier_code).createLabel(codes);
    return { url: label.url, expiresAt: label.expires_at, carrierOrderCodes: codes };
  }

  /**
   * C4 — huỷ vận đơn ở hãng (chỉ khi còn "chờ lấy hàng"). Hãng huỷ được hết → vận đơn
   * `cancelled`, nhóm đơn quay về `packed` để tạo lại (cùng hoặc khác hãng).
   */
  async cancelCarrier(shipmentId: string, actor: ShipmentActor, reasonCode?: string, note?: string): Promise<ShipmentDocument> {
    const shipment = await this.getShipment(shipmentId);
    this.assertCarrierShipment(shipment);
    // Lần giao lại chưa rời kho: chỉ hủy lần đó, kiện quay về chờ quyết định.
    const again = (shipment.carrier_parcels ?? []).filter((p) => (p.trip_no ?? 1) > 1 && !parcelIsBack(p) && (!p.carrier_order_code || parcelAtShop(p)));
    if (again.length > 0) return this.cancelRedelivery(shipment, again, actor, reasonCode, note);
    if (shipment.status !== ShipmentStatus.AWAITING_PICKUP) {
      throw new AppException(
        SHIPMENT_ERROR_CODES.CARRIER_CANCEL_NOT_ALLOWED,
        `Chỉ huỷ được khi vận đơn còn "chờ lấy hàng" (hiện: "${shipment.status}").`,
        HttpStatus.CONFLICT,
        { shipmentId, status: shipment.status },
      );
    }
    if (this.isExpressTrip(shipment)) {
      throw new AppException(
        SHIPMENT_ERROR_CODES.EXPRESS_TRIP_CANCEL_TOGETHER,
        `Vận đơn nằm trong chuyến ${shipment.trip_code ?? ''} (một tài xế ghé nhiều khách) — huỷ cả chuyến, không huỷ lẻ được.`,
        HttpStatus.CONFLICT,
        { shipmentId, tripCode: shipment.trip_code },
      );
    }
    const adapter = this.requireLiveCarrier().adapterFor(shipment.carrier_code);
    const rejected: string[] = [];
    for (const p of shipment.carrier_parcels ?? []) {
      if (!p.carrier_order_code || p.carrier_status === 'cancel') continue;
      const r = await adapter.cancelShipment(p.carrier_order_code, reasonCode);
      if (!r.cancelled) rejected.push(`${p.carrier_order_code}: ${r.message ?? 'hãng không cho huỷ'}`);
      else {
        await this.shipmentModel.updateOne(
          { _id: shipment._id },
          { $set: { 'carrier_parcels.$[p].carrier_status': 'cancel', 'carrier_parcels.$[p].carrier_status_at': new Date() } },
          { arrayFilters: [{ 'p.carrier_order_code': p.carrier_order_code }] },
        );
      }
    }
    if (rejected.length > 0) {
      throw new AppException(
        SHIPMENT_ERROR_CODES.CARRIER_CANCEL_REJECTED,
        `Hãng từ chối huỷ: ${rejected.join(' | ')}`,
        HttpStatus.CONFLICT,
        { shipmentId, rejected },
      );
    }
    const fresh = await this.getShipment(shipmentId);
    return this.runInTransaction((session) =>
      this.closeCancelled(fresh, actor, session, {
        reasonCode: reasonCode ?? null,
        note: note ?? 'Huỷ vận đơn ở hãng trước khi lấy hàng — nhóm đơn quay về "đã đóng gói" để tạo lại',
      }),
    );
  }

  private async cancelRedelivery(shipment: ShipmentDocument, parcels: CarrierParcel[], actor: ShipmentActor, reasonCode?: string, note?: string): Promise<ShipmentDocument> {
    const adapter = this.requireLiveCarrier().adapterFor(shipment.carrier_code);
    let current = shipment;
    for (const p of parcels) {
      if (p.carrier_order_code) {
        const r = await adapter.cancelShipment(p.carrier_order_code, reasonCode);
        if (!r.cancelled) {
          throw new AppException(
            SHIPMENT_ERROR_CODES.CARRIER_CANCEL_REJECTED,
            `Hãng từ chối huỷ: ${p.carrier_order_code}: ${r.message ?? 'hãng không cho huỷ'}`,
            HttpStatus.CONFLICT,
            { shipmentId: shipment._id.toString(), rejected: [p.carrier_order_code] },
          );
        }
      }
      current = await this.runInTransaction((session) => this.undoRedelivery(current, p.parcel_no, actor, note ?? 'Hủy lần giao lại', new Date(), session));
    }
    return current;
  }

  /** Lần giao lại không đi nữa: kiện trở lại như lúc vừa về kho, phiếu mở lại để chọn cách khác. */
  private async undoRedelivery(
    shipment: ShipmentDocument,
    parcelNo: number,
    actor: ShipmentActor,
    note: string,
    at: Date,
    session: ClientSession,
  ): Promise<ShipmentDocument> {
    const parcel = (shipment.carrier_parcels ?? []).find((p) => p.parcel_no === parcelNo);
    if (!parcel) this.throwConflict(shipment._id.toString(), shipment.__v);
    const before = parcel.previous;
    const status = shipmentStatusWithoutLost(
      (shipment.carrier_parcels ?? []).map((p) => ({
        carrier_status: p.carrier_status,
        lost_confirmed_at: p.lost_confirmed_at,
        back_state: p.parcel_no === parcelNo ? ('waiting' as const) : (p.back_state ?? null),
      })),
    ) ?? shipment.status;
    const restored: Partial<CarrierParcel> = {
      back_state: 'waiting',
      trip_no: Math.max(1, (parcel.trip_no ?? 1) - 1),
      carrier_order_code: before?.carrier_order_code ?? null,
      client_order_code: before?.client_order_code ?? parcel.client_order_code,
      carrier_status: 'returned',
      carrier_status_at: at,
      sort_code: null,
      booking_error: null,
      expected_delivery_at: null,
      fee: before?.fee ?? null,
      cod_amount: before?.cod_amount ?? 0,
      extra_fee_vnd: before?.extra_fee_vnd ?? 0,
      past_fee_vnd: Math.max(0, (parcel.past_fee_vnd ?? 0) - (before?.fee?.total ?? 0)),
      last_failure_reason: before?.last_failure_reason ?? null,
      last_failed_at: before?.last_failed_at ?? null,
      to_location: before?.to_location ?? null,
      delivery_note: null,
      handed_over_at: null,
      handed_over_by: null,
      previous: null,
    };
    const single = (shipment.carrier_parcels ?? []).length === 1;
    const doc = await this.shipmentModel.findOneAndUpdate(
      { _id: shipment._id, __v: shipment.__v },
      {
        $set: {
          status,
          returned_at: at,
          carrier_booking_error: null,
          ...(single ? { tracking_code: before?.carrier_order_code ?? shipment.shipment_code, carrier_status: 'returned' } : {}),
          ...Object.fromEntries(Object.entries(restored).map(([k, v]) => [`carrier_parcels.$[p].${k}`, v])),
        },
        $inc: { __v: 1 },
      },
      { returnDocument: 'after', arrayFilters: [{ 'p.parcel_no': parcelNo }], session },
    );
    if (!doc) this.throwConflict(shipment._id.toString(), shipment.__v);
    await this.writeEvent(doc, shipment.status, {
      to: status,
      eventType: ShipmentEventType.REDELIVERY_CANCELLED,
      actor,
      note: `${note} — kiện ${String(parcelNo)} vẫn ở kho, chờ quyết định`,
    }, session, { skipWriteback: true });
    await this.returnsService.reopenWaitingDecision(doc._id, parcelNo, actor.userId, session);
    await this.pushRedelivery(doc, parcelNo, 'shipped_back', at, session);
    return doc;
  }

  /**
   * Báo từng đơn của kiện: vừa tạo lần giao lại (`shipped`), hoặc lần giao lại bị hủy (`shipped_back`).
   * Kèm phí khách phải trả thêm để website hiện đúng số tiền shipper thu.
   */
  async pushRedelivery(shipment: ShipmentDocument, parcelNo: number, status: 'shipped' | 'shipped_back', at: Date, session: ClientSession, collectVnd?: number): Promise<void> {
    const parcel = (shipment.carrier_parcels ?? []).find((p) => p.parcel_no === parcelNo);
    if (!parcel || !this.orderModel) return;
    // Kiện chung nhiều đơn là một chuyến: phí chỉ ghi vào một đơn, đơn kia vẫn thấy shipper thu bao nhiêu.
    const feeOrderId = String(carrierParcelOrderIds(parcel)[0]);
    const orders = await this.orderModel.find({ _id: { $in: carrierParcelOrderIds(parcel) } }).select('resend_root_order_id redelivery_fee_amount redelivery_parcel_no').session(session).lean();
    for (const order of orders) {
      await enqueueStatusPush(this.statusOutboxModel, {
        orderGroupId: shipment.order_group_id,
        shipmentId: shipment._id,
        orderId: order.resend_root_order_id ?? order._id,
        status,
        reason: parcel.last_failure_reason ? DELIVERY_FAILURE_REASON_LABELS[parcel.last_failure_reason] : null,
        eventTime: at,
        discriminator: `redelivery.${String(shipment.booking_round ?? 1)}.${String(parcelNo)}`,
        redelivery: {
          parcel_no: parcelNo,
          ...(order.redelivery_parcel_no ? { shown_no: order.redelivery_parcel_no } : {}),
          trip_no: parcel.trip_no ?? 1,
          extra_fee: (String(order._id) === feeOrderId ? (parcel.extra_fee_vnd ?? 0) : 0) + (order.redelivery_fee_amount ?? 0),
          ...(collectVnd !== undefined ? { collect_amount: collectVnd } : {}),
        },
      }, session);
    }
  }

  /** Vận đơn "chờ lấy hàng" → `cancelled`, nhóm đơn quay về `packed` để tạo lại. */
  private async closeCancelled(
    shipment: ShipmentDocument,
    actor: ShipmentActor,
    session: ClientSession,
    why: { reasonCode: string | null; note: string },
  ): Promise<ShipmentDocument> {
    const doc = await this.shipmentModel.findOneAndUpdate(
      { _id: shipment._id, __v: shipment.__v, status: ShipmentStatus.AWAITING_PICKUP },
      {
        $set: {
          status: ShipmentStatus.CANCELLED,
          carrier_status: 'cancel',
          cancelled_at: new Date(),
          'carrier_parcels.$[].carrier_status': 'cancel',
        },
        $inc: { __v: 1 },
      },
      { returnDocument: 'after', session },
    );
    if (!doc) this.throwConflict(shipment._id.toString(), shipment.__v);
    await this.writeEvent(doc, ShipmentStatus.AWAITING_PICKUP, {
      to: ShipmentStatus.CANCELLED,
      eventType: ShipmentEventType.CARRIER_CANCELLED,
      actor,
      reasonCode: why.reasonCode,
      note: why.note,
    }, session, { source: 'manual', carrierStatus: 'cancel' });
    await this.moveGroupForCarrier(doc, ShipmentStatus.CANCELLED, session);
    return doc;
  }

  // ------------------------------------------------ AOFP-769: chuyến hỏa tốc

  /** Vận đơn đi chung một đơn Ahamove nhiều điểm giao (chuyến của `/shipments/batch` không đi Ahamove). */
  private isExpressTrip(shipment: Pick<Shipment, 'trip_code' | 'carrier_code'>): boolean {
    return !!shipment.trip_code && isAhamove(shipment.carrier_code);
  }

  /** Nhóm nhận được vào chuyến: hỏa tốc, đã đóng gói xong, còn hạn bàn giao, chưa có vận đơn, không còn kiện phải tháo. */
  private async expressTripGroups(orderGroupIds: string[]): Promise<{ group: OrderGroupDocument; reuse: ShipmentDocument | null }[]> {
    const ids = [...new Set(orderGroupIds)];
    if (ids.length < 2) {
      throw new AppException(SHIPMENT_ERROR_CODES.EXPRESS_TRIP_TOO_SMALL, 'Chọn ít nhất 2 nhóm hỏa tốc để đi chung chuyến.', HttpStatus.BAD_REQUEST);
    }
    const out: { group: OrderGroupDocument; reuse: ShipmentDocument | null }[] = [];
    for (const id of ids) {
      const group = await this.orderGroupsService.findOrderGroupById(id);
      if (!group.requires_express_carrier) {
        throw new AppException(
          SHIPMENT_ERROR_CODES.EXPRESS_TRIP_EXPRESS_ONLY,
          `Nhóm ${group.group_code ?? id} không phải hỏa tốc — chuyến này chỉ nhận nhóm hỏa tốc.`,
          HttpStatus.CONFLICT,
          { orderGroupId: id },
        );
      }
      if (group.fulfillment_status !== GroupFulfillmentStatus.PACKED) {
        throw new AppException(
          SHIPMENT_ERROR_CODES.GROUP_NOT_READY,
          `Nhóm ${group.group_code ?? id} chưa ở bước "đã đóng gói" — không đưa vào chuyến được.`,
          HttpStatus.CONFLICT,
          { orderGroupId: id, status: group.fulfillment_status },
        );
      }
      this.assertHandoverNotExpired(group);
      const reuse = await this.assertNoShipment(group);
      await this.assertNothingToUnpack(id);
      out.push({ group, reuse });
    }
    return out;
  }

  private async planExpressTrip(orderGroupIds: string[]): Promise<{
    members: { group: OrderGroupDocument; reuse: ShipmentDocument | null; priced: TripGroupQuote }[];
    view: ExpressTripQuote;
  }> {
    const picked = await this.expressTripGroups(orderGroupIds);
    const { expressTrip: limits } = await this.shippingService.getSettings();
    const parcels = await Promise.all(picked.map(({ group }) => this.shippingService.parcelsOfGroup(group._id.toString())));
    const points = parcels.reduce((sum, list) => sum + list.length, 0);
    if (points > limits.maxStops) {
      throw new AppException(
        SHIPMENT_ERROR_CODES.EXPRESS_TRIP_OVER_LIMIT,
        `Chuyến có ${String(points)} kiện, quá ${String(limits.maxStops)} điểm giao cho phép — bỏ bớt nhóm.`,
        HttpStatus.CONFLICT,
        { points, maxStops: limits.maxStops },
      );
    }
    const choice = await this.shippingService.expressCarrierChoice();
    const service = await this.shippingService.resolveLiveService(choice.carrierCode, choice.serviceCode);
    const priced = await this.requireLiveCarrier().quoteTrip(service, parcels.map((list) => ({ parcels: list })));
    const now = Date.now();
    const members = picked.flatMap((m, i) => {
      const quote = priced.groups[i];
      return quote ? [{ ...m, priced: quote }] : [];
    });
    const stops = members.map(({ group, priced: p }): ExpressTripStop => {
      const arriveAt = new Date(now + p.arriveAfterS * 1000);
      const deadline = group.delivery_deadline ?? null;
      return {
        orderGroupId: group._id.toString(),
        groupCode: group.group_code ?? group._id.toString(),
        parcelCount: p.quote.parcels.length,
        arriveAt,
        extraMinutes: p.extraS === null ? null : Math.ceil(p.extraS / 60),
        deadline,
        problems: [
          ...(p.extraS !== null && p.extraS > limits.maxExtraMinutes * 60 ? (['too_far'] as const) : []),
          ...(deadline && arriveAt > deadline ? (['late'] as const) : []),
        ],
      };
    });
    return {
      members,
      view: {
        stops,
        totalMinutes: Math.ceil((members.at(-1)?.priced.arriveAfterS ?? 0) / 60),
        totalCostVnd: priced.totalVnd,
        limits,
        ok: stops.every((stop) => stop.problems.length === 0),
      },
    };
  }

  /** AOFP-769 — ước tính chuyến theo đúng thứ tự nhóm gửi vào. Không ghi gì, không gọi tài xế. */
  async quoteExpressTrip(orderGroupIds: string[]): Promise<ExpressTripQuote> {
    return (await this.planExpressTrip(orderGroupIds)).view;
  }

  /**
   * AOFP-769 — một tài xế Ahamove ghé nhiều khách hỏa tốc. Mỗi nhóm vẫn có vận đơn riêng (trạng thái, thu hộ,
   * hoàn hàng đi độc lập); chỉ đơn ở hãng là chung. Ước tính lại lúc tạo vì đường và giờ đã khác lúc xem.
   * Hãng từ chối thì trả mọi nhóm về "đã đóng gói" rồi báo lỗi, không để lại vận đơn dở.
   */
  async createExpressTrip(orderGroupIds: string[], note: string | undefined, actor: ShipmentActor): Promise<ExpressTripResult> {
    const { members, view } = await this.planExpressTrip(orderGroupIds);
    if (!view.ok) {
      const bad = view.stops.filter((stop) => stop.problems.length > 0);
      throw new AppException(
        SHIPMENT_ERROR_CODES.EXPRESS_TRIP_OVER_LIMIT,
        `Không đi chung chuyến được: ${bad
          .map((stop) => `nhóm ${stop.groupCode} ${stop.problems.includes('late') ? 'sẽ trễ hẹn với khách' : `làm chuyến dài thêm ${String(stop.extraMinutes)} phút (tối đa ${String(view.limits.maxExtraMinutes)})`}`)
          .join('; ')}.`,
        HttpStatus.CONFLICT,
        { problems: bad.map((stop) => ({ orderGroupId: stop.orderGroupId, problems: stop.problems })) },
      );
    }
    const tripCode = this.generateTripCode();
    const now = new Date();
    const created = await this.runInTransaction(async (session) => {
      const docs: ShipmentDocument[] = [];
      for (const [i, { group, reuse, priced }] of members.entries()) {
        const id = group._id.toString();
        const doc = await this.createShipmentDoc(group, actor, session, {
          ...this.quoteExtras(priced.quote, now),
          eta_from: view.stops[i]?.arriveAt ?? now,
          eta_to: view.stops[i]?.arriveAt ?? now,
          trip_code: tripCode,
          note: note ?? null,
          ...(group.delivery_deadline ? { due_at: group.delivery_deadline } : {}),
          ...this.liveExtras(null, priced.quote.carrierCode),
        }, { status: ShipmentStatus.AWAITING_PICKUP, reuse, plannedParcels: this.plannedParcelsOf(priced.quote) });
        await this.shippingService.persistCosts(id, priced.quote, session);
        await this.writeEvent(doc, null, {
          to: ShipmentStatus.AWAITING_PICKUP,
          eventType: ShipmentEventType.START_DELIVERY,
          actor,
          note: `Chuyến ${tripCode} — điểm giao ${String(i + 1)}/${String(members.length)}, chờ ${priced.quote.carrierName} đến lấy${note ? ` — ${note}` : ''}`,
        }, session, { skipWriteback: true }); // báo sàn "shipped" khi hãng đã nhận đơn (CARRIER_BOOKED)
        await this.orderGroupsService.transitionFulfillmentStatus(id, GroupFulfillmentStatus.SHIPPED, group.__v, session);
        docs.push(doc);
      }
      return docs;
    });
    return this.bookExpressTrip(tripCode, created, members.map((m) => m.priced), note, actor);
  }

  /** Gọi hãng NGOÀI transaction rồi ghi mã điểm giao lên từng kiện. */
  private async bookExpressTrip(
    tripCode: string,
    shipments: ShipmentDocument[],
    priced: TripGroupQuote[],
    note: string | undefined,
    actor: ShipmentActor,
  ): Promise<ExpressTripResult> {
    const live = this.requireLiveCarrier();
    let parcels: Awaited<ReturnType<ShippingService['parcelsOfGroup']>>[];
    let root: string;
    let codes: string[];
    try {
      const service = await this.shippingService.resolveLiveService(shipments[0]?.carrier_code ?? '', shipments[0]?.service_code ?? '');
      parcels = await Promise.all(shipments.map((s) => this.shippingService.parcelsOfGroup(s.order_group_id.toString())));
      const booked = await live.bookTrip(
        service,
        shipments.map((s, i) => {
          const list = parcels[i] ?? [];
          return {
            parcels: list,
            clientOrderCodes: list.map((p) => (s.carrier_parcels ?? []).find((cp) => cp.parcel_no === p.parcelNo)?.client_order_code ?? ''),
          };
        }),
        note,
      );
      root = booked.trip_order_code;
      codes = booked.stop_order_codes;
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Chuyến ${tripCode}: hãng không nhận — ${message}`);
      await this.runInTransaction(async (session) => {
        for (const s of shipments) await this.closeCancelled(s, SYSTEM_ACTOR, session, { reasonCode: null, note: `Hãng không nhận chuyến ${tripCode}: ${message}` });
      });
      throw error;
    }
    const at = new Date();
    let next = 0;
    // Chia mã theo đúng thứ tự đã gửi hãng: nhóm, rồi kiện trong nhóm.
    const plan = shipments.map((s, i) => ({
      s,
      parcels: (parcels[i] ?? []).map((p, j) => ({
        no: p.parcelNo ?? -1,
        code: codes[next++] ?? '',
        dims: live.toCarrierParcel(p),
        fee: priced[i]?.quote.parcels[j]?.costVnd ?? 0,
        cod: priced[i]?.charges[j]?.codAmount ?? 0,
      })),
    }));
    const save = this.runInTransaction(async (session) => {
      for (const { s, parcels: list } of plan) {
        const carrierParcels = (s.toObject<Shipment>().carrier_parcels ?? []).map((cp) => {
          const hit = list.find((p) => p.no === cp.parcel_no);
          return hit
            ? Object.assign(cp, {
                ...hit.dims,
                carrier_order_code: hit.code,
                fee: { total: hit.fee, service_fee: hit.fee, insurance_fee: 0, cod_fee: 0, remote_area_fee: 0, other_fee: 0 },
                expected_delivery_at: s.eta_to,
                carrier_status: 'ready_to_pick',
                carrier_status_at: at,
                cod_amount: hit.cod,
              })
            : cp;
        });
        const doc = await this.shipmentModel.findOneAndUpdate(
          { _id: s._id, __v: s.__v },
          { $set: { carrier_parcels: carrierParcels, carrier_status: 'ready_to_pick', ...(list.length === 1 ? { tracking_code: list[0]?.code } : {}) }, $inc: { __v: 1 } },
          { returnDocument: 'after', session },
        );
        if (!doc) this.throwConflict(s._id.toString(), s.__v);
        await this.writeEvent(doc, doc.status, {
          to: doc.status,
          eventType: ShipmentEventType.CARRIER_BOOKED,
          actor: SYSTEM_ACTOR,
          note: `Đã đặt chuyến ${doc.carrier_name ?? ''} ${root}: ${list.map((p) => `kiện ${String(p.no)} = ${p.code}`).join(', ')}`,
        }, session, { source: 'manual', carrierStatus: 'ready_to_pick' });
      }
    });
    await save.catch(async (error: unknown) => {
      // Hãng đã nhận mà mình không ghi được mã: huỷ đơn hãng, nếu không tài xế vẫn tới lấy một chuyến không ai theo dõi.
      await live.adapterFor(shipments[0]?.carrier_code).cancelShipment(root, 'Shop huỷ: lỗi ghi vận đơn').catch((e: unknown) => {
        this.logger.error(`Chuyến ${tripCode}: không huỷ được đơn hãng ${root} — huỷ tay. ${e instanceof Error ? e.message : String(e)}`);
      });
      throw error;
    });
    this.logger.log(`Chuyến hỏa tốc ${tripCode} (${root}): ${String(shipments.length)} nhóm, người tạo ${actor.userId}.`);
    return {
      tripCode,
      carrierOrderCode: root,
      shipments: plan.map(({ s, parcels: list }) => ({ id: s._id.toString(), orderGroupId: s.order_group_id.toString(), trackingCode: list[0]?.code ?? s.shipment_code })),
    };
  }

  /** AOFP-769 — huỷ cả chuyến (chỉ khi tài xế chưa lấy hàng): một đơn ở hãng nên không huỷ lẻ từng khách được. */
  async cancelExpressTrip(tripCode: string, actor: ShipmentActor, note?: string): Promise<{ cancelled: number }> {
    const all = await this.shipmentModel.find({ trip_code: tripCode, status: { $ne: ShipmentStatus.CANCELLED } });
    const trip = all.filter((s) => this.isExpressTrip(s));
    if (trip.length === 0) {
      throw new AppException(SHIPMENT_ERROR_CODES.EXPRESS_TRIP_NOT_FOUND, `Không có chuyến hỏa tốc ${tripCode} đang chạy.`, HttpStatus.NOT_FOUND, { tripCode });
    }
    const moving = trip.find((s) => s.status !== ShipmentStatus.AWAITING_PICKUP);
    if (moving) {
      throw new AppException(
        SHIPMENT_ERROR_CODES.CARRIER_CANCEL_NOT_ALLOWED,
        `Tài xế đã lấy hàng của chuyến ${tripCode} — không huỷ được nữa.`,
        HttpStatus.CONFLICT,
        { tripCode, shipmentId: moving._id.toString(), status: moving.status },
      );
    }
    const code = trip.flatMap((s) => s.carrier_parcels ?? []).find((p) => p.carrier_order_code)?.carrier_order_code;
    if (code) {
      const r = await this.requireLiveCarrier().adapterFor(trip[0]?.carrier_code).cancelShipment(ahamoveRootOrderId(code), note);
      if (!r.cancelled) {
        throw new AppException(SHIPMENT_ERROR_CODES.CARRIER_CANCEL_REJECTED, `Hãng từ chối huỷ: ${r.message ?? 'không rõ lý do'}`, HttpStatus.CONFLICT, { tripCode });
      }
    }
    // Webhook "đã huỷ" của hãng có thể tới trước và đóng vận đơn rồi: đọc lại, chỉ đóng vận đơn còn chờ.
    await this.runInTransaction(async (session) => {
      const waiting = await this.shipmentModel.find({ trip_code: tripCode, status: ShipmentStatus.AWAITING_PICKUP }).session(session);
      for (const s of waiting) {
        await this.closeCancelled(s, actor, session, { reasonCode: null, note: note ?? `Huỷ chuyến ${tripCode} trước khi lấy hàng — nhóm đơn quay về "đã đóng gói"` });
      }
    });
    return { cancelled: trip.length };
  }

  /** C5 — nút MÔ PHỎNG trạng thái hãng (demo). Bật bằng CARRIER_MANUAL_STATUS_ENABLED=true. */
  async simulateCarrierStatus(
    shipmentId: string,
    status: string,
    actor: ShipmentActor,
    reasonCode?: string,
    reason?: string,
    /** Chỉ kiện mang mã hãng này (shipper quét nhãn 1 kiện); bỏ trống = mọi kiện của vận đơn. */
    orderCode?: string,
  ): Promise<ShipmentDocument> {
    if (this.configService?.get<boolean>('carrier.manualStatusEnabled') !== true) {
      throw new AppException(
        SHIPMENT_ERROR_CODES.CARRIER_SIMULATION_DISABLED,
        'Nút mô phỏng trạng thái hãng đang tắt (CARRIER_MANUAL_STATUS_ENABLED khác "true"). Môi trường thật dùng webhook của hãng.',
        HttpStatus.FORBIDDEN,
      );
    }
    if (!SIMULATABLE_GHN_STATUSES.includes(status)) {
      throw new AppException(
        SHIPMENT_ERROR_CODES.CARRIER_STATUS_INVALID,
        `Trạng thái "${status}" không mô phỏng được. Hợp lệ: ${SIMULATABLE_GHN_STATUSES.join(', ')}. Huỷ dùng POST /shipments/:id/carrier/cancel.`,
        HttpStatus.BAD_REQUEST,
        { status },
      );
    }
    const shipment = await this.getShipment(shipmentId);
    this.assertCarrierShipment(shipment);
    const booked = (shipment.carrier_parcels ?? []).filter(
      (p) =>
        p.carrier_order_code &&
        p.carrier_status !== 'cancel' &&
        !p.lost_confirmed_at &&
        !parcelIsBack(p) &&
        (!orderCode || p.carrier_order_code.toUpperCase() === orderCode.trim().toUpperCase()),
    );
    if (booked.length === 0) {
      throw new AppException(
        SHIPMENT_ERROR_CODES.CARRIER_NOT_BOOKED,
        orderCode ? `Vận đơn này không có kiện mã "${orderCode}" (hoặc kiện đã huỷ).` : 'Chưa kiện nào có mã vận đơn ở hãng để mô phỏng.',
        HttpStatus.CONFLICT,
        { shipmentId, orderCode },
      );
    }
    const base = Date.now();
    for (const [i, p] of booked.entries()) {
      await this.processCarrierEvent(
        {
          ShopID: this.configService.get<string>('carrier.ghn.shopId') ?? '',
          OrderCode: p.carrier_order_code ?? '',
          ClientOrderCode: p.client_order_code,
          Type: 'switch_status',
          Status: status,
          Time: new Date(base + i).toISOString(),
          ...(reasonCode ? { ReasonCode: reasonCode } : {}),
          ...(reason ? { Reason: reason } : {}),
        },
        'carrier_simulated',
        actor,
      );
    }
    return this.getShipment(shipmentId);
  }

  /** C5 — đồng bộ trạng thái từ hãng (Order Info) — dự phòng khi mất webhook. */
  async syncCarrier(shipmentId: string, actor: ShipmentActor): Promise<ShipmentDocument> {
    const shipment = await this.getShipment(shipmentId);
    this.assertCarrierShipment(shipment);
    const adapter = this.requireLiveCarrier().adapterFor(shipment.carrier_code);
    const booked = (shipment.carrier_parcels ?? []).filter((p) => p.carrier_order_code);
    if (booked.length === 0) {
      throw new AppException(SHIPMENT_ERROR_CODES.CARRIER_NOT_BOOKED, 'Chưa kiện nào có mã vận đơn ở hãng để đồng bộ.', HttpStatus.CONFLICT, { shipmentId });
    }
    const seenShifts: ({ from: Date; to: Date } | null)[] = [];
    for (const p of booked) {
      const detail = await adapter.getShipmentDetail(p.carrier_order_code ?? '');
      // Kiện đã bàn giao hoặc hãng đã lấy giữ ca cũ — không tính khi so ca.
      if (parcelAwaitingHandover({ carrier_order_code: p.carrier_order_code, carrier_status: detail.carrier_status, handed_over_at: p.handed_over_at })) {
        seenShifts.push(detail.pickup_shift ?? null);
      }
      await this.processCarrierEvent(
        {
          OrderCode: detail.carrier_order_code,
          ClientOrderCode: p.client_order_code,
          Type: 'sync',
          Status: detail.carrier_status,
          Time: (detail.updated_at ?? new Date()).toISOString(),
          ...(detail.reason ? { Reason: detail.reason } : {}),
        },
        'carrier_sync',
        actor,
        adapter.code,
      );
      await this.recordCarrierDriver(detail.carrier_order_code, detail.driver_name ?? null, detail.driver_phone ?? null);
    }
    await this.applyCarrierShifts(shipmentId, seenShifts);
    return this.getShipment(shipmentId);
  }

  /**
   * AOFP-771 — hãng ghi ca khác ca OptiPack đang giữ (hãng tự dời) → theo hãng. Chỉ khi MỌI kiện cùng
   * báo một ca; lệch nhau thì giữ ca đang lưu để cảnh báo quá ca vẫn chạy.
   */
  private async applyCarrierShifts(shipmentId: string, reported: ({ from: Date; to: Date } | null)[]): Promise<void> {
    const seen = reported[0];
    if (!seen) return;
    if (!reported.every((shift) => shift?.from.getTime() === seen.from.getTime())) {
      this.logger.warn(`Các kiện của vận đơn ${shipmentId} đang ở ca khác nhau tại hãng — giữ ca đang lưu.`);
      return;
    }
    const shipment = await this.getShipment(shipmentId);
    const current = shipment.pickup_shift ?? null;
    if (!current || shipment.status !== ShipmentStatus.AWAITING_PICKUP) return;
    if (seen.from.getTime() === current.from.getTime()) return;
    const shifts = this.liveCarrier
      ? await this.liveCarrier.listPickShifts(shipment.carrier_code ?? '').catch(() => [])
      : [];
    const same = shifts.find((shift) => shift.from.getTime() === seen.from.getTime());
    const next: PickupShift = {
      shift_id: same?.id ?? current.shift_id,
      title: same?.title ?? pickShiftTitle(seen.from, seen.to),
      from: seen.from,
      to: seen.to,
    };
    await this.shipmentModel.updateOne(
      { _id: shipment._id },
      { $set: { pickup_shift: next, pickup_at: next.from, pickup_missed_at: null } },
    );
    this.logger.log(`Hãng ghi ca khác cho ${shipment.shipment_code}: ${next.title}.`);
  }

  /**
   * AOFP-771 — đổi ca hãng tới lấy cho mọi kiện đã đặt, giữ mã vận đơn. Một kiện bị từ chối thì giữ
   * ca cũ trong OptiPack và nêu mã kiện; bấm đổi lại là an toàn (đặt cùng một ca).
   */
  async changePickupShift(shipmentId: string, pickupShiftId: number, actor: ShipmentActor): Promise<ShipmentDocument> {
    const shipment = await this.getShipment(shipmentId);
    this.assertCarrierShipment(shipment);
    if (shipment.status !== ShipmentStatus.AWAITING_PICKUP) {
      throw new AppException(
        SHIPMENT_ERROR_CODES.PICKUP_SHIFT_LOCKED,
        'Hãng đã lấy hàng hoặc vận đơn đã kết thúc — không đổi ca được nữa.',
        HttpStatus.CONFLICT,
        { shipmentId, status: shipment.status },
      );
    }
    const booked = (shipment.carrier_parcels ?? []).filter((p) => p.carrier_order_code && p.carrier_status !== 'cancel');
    if (booked.length > 0 && !booked.some(parcelAwaitingHandover)) {
      throw new AppException(
        SHIPMENT_ERROR_CODES.PICKUP_ALREADY_HANDED_OVER,
        'Mọi kiện đã bàn giao hoặc hãng đã lấy — không đổi ca được nữa.',
        HttpStatus.CONFLICT,
        { shipmentId },
      );
    }
    const next = await this.resolvePickShift(shipment.carrier_code ?? '', pickupShiftId);
    if (!next) throw this.pickShiftUnavailable('Hãng này không có ca lấy hàng để đổi.', { pickupShiftId });
    await this.pushShiftToCarrier(shipment, next);
    const updated = await this.runInTransaction(async (session) => {
      const doc = await this.shipmentModel.findOneAndUpdate(
        { _id: shipment._id, status: ShipmentStatus.AWAITING_PICKUP },
        { $set: { pickup_shift: next, pickup_at: next.from, pickup_missed_at: null } },
        { returnDocument: 'after', session },
      );
      if (!doc) this.throwConflict(shipmentId, shipment.__v);
      await this.writeEvent(doc, doc.status, {
        to: doc.status,
        eventType: ShipmentEventType.PICKUP_SHIFT_CHANGED,
        actor,
        note: `Đổi ca lấy hàng: ${shipment.pickup_shift?.title ?? 'chưa hẹn ca'} → ${next.title}`,
      }, session, { skipWriteback: true });
      return doc;
    });
    return updated;
  }

  /** AOFP-771 — mốc chậm nhất phải tạo vận đơn của đơn hỏa tốc (màn Lịch bàn giao đếm ngược). */
  expressCreateDeadline(deliveryDeadline: Date): Date {
    return expressHandoverCutoff(deliveryDeadline);
  }

  /**
   * Vận đơn đặt bằng adapter khác (máy khác dùng chung DB, khác CARRIER_MODE) thì cron ở đây không hỏi
   * hãng và không đánh dấu "đã báo" — adapter giả sẽ trả dữ liệu không thật cho mã lạ.
   */
  private ownCarrierShipments(): { carrier_adapter: { $in: (string | null)[] } } {
    const carriers = ['GHN', 'AHAMOVE'];
    return { carrier_adapter: { $in: [null, ...carriers.map((code) => this.requireLiveCarrier().adapterCodeFor(code))] } };
  }

  /**
   * AOFP-771 — đã bàn giao quá 2 giờ mà hãng chưa báo đã lấy: hỏi lại hãng, vẫn chưa thì báo Điều phối
   * một lần.
   */
  async flagUnconfirmedHandovers(now = new Date(), limit = 50): Promise<number> {
    if (!this.liveCarrier) return 0;
    const cutoff = new Date(now.getTime() - HANDOVER_CONFIRM_MS);
    const due = await this.shipmentModel
      .find({
        carrier_kind: 'live',
        status: ShipmentStatus.AWAITING_PICKUP,
        handover_unconfirmed_at: null,
        ...this.ownCarrierShipments(),
        'carrier_parcels.handed_over_at': { $lt: cutoff },
      })
      .select('_id shipment_code')
      .limit(limit)
      .lean();
    let flagged = 0;
    for (const row of due) {
      let fresh: ShipmentDocument;
      try {
        fresh = await this.syncCarrier(row._id.toString(), { userId: 'system:handover-check', role: null });
      } catch (error: unknown) {
        this.logger.warn(`Chưa hỏi được hãng cho ${row.shipment_code}: ${error instanceof Error ? error.message : String(error)}`);
        continue;
      }
      if (fresh.status !== ShipmentStatus.AWAITING_PICKUP) continue;
      const late = (fresh.carrier_parcels ?? []).filter(
        (p) => parcelAtShop(p) && p.handed_over_at && p.handed_over_at.getTime() < cutoff.getTime(),
      );
      if (late.length === 0) continue;
      const result = await this.shipmentModel.updateOne(
        { _id: fresh._id, handover_unconfirmed_at: null },
        { $set: { handover_unconfirmed_at: now } },
      );
      if (result.modifiedCount !== 1) continue;
      flagged += 1;
      await this.notifySafe({
        type: NotificationType.PICKUP_UNCONFIRMED,
        severity: 'warning',
        title: `Vận đơn ${fresh.shipment_code}: hãng chưa xác nhận đã lấy`,
        message: `Đã bàn giao kiện ${late.map((p) => String(p.parcel_no)).join(', ')} hơn 2 giờ nhưng hãng chưa báo đã lấy. Liên hệ hãng để kiểm tra.`,
      }, fresh, [UserRole.SHIPPING_COORDINATOR]);
    }
    return flagged;
  }

  /** AOFP-771 — dời ca ở hãng cho mọi kiện còn chờ bàn giao; một kiện bị từ chối thì báo lỗi, nêu mã kiện. */
  private async pushShiftToCarrier(shipment: ShipmentDocument, next: PickupShift): Promise<void> {
    const booked = (shipment.carrier_parcels ?? []).filter(parcelAwaitingHandover);
    if (booked.length === 0) return;
    const adapter = this.requireLiveCarrier().adapterFor(shipment.carrier_code);
    if (typeof adapter.updatePickShift !== 'function') {
      throw this.pickShiftUnavailable('Hãng này không cho đổi ca của đơn đã đặt.', { pickupShiftId: next.shift_id });
    }
    const done: string[] = [];
    const failed: string[] = [];
    for (const p of booked) {
      const code = p.carrier_order_code ?? '';
      try {
        await adapter.updatePickShift(code, next.shift_id);
        done.push(code);
      } catch (error: unknown) {
        failed.push(`${code} (${error instanceof Error ? error.message : String(error)})`);
      }
    }
    if (failed.length === 0) return;
    const moved = done.length > 0 ? ` Kiện ${done.join(', ')} đã đổi — chọn lại đúng ca này rồi thử lại cho khớp.` : '';
    throw new AppException(
      SHIPMENT_ERROR_CODES.PICKUP_CHANGE_FAILED,
      `Hãng không đổi được ca cho kiện ${failed.join('; ')}.${moved}`,
      HttpStatus.BAD_GATEWAY,
      { shipmentId: shipment._id.toString(), done, failed },
    );
  }

  /**
   * AOFP-771 — vận đơn đã qua ca mà vẫn chờ hãng lấy. Hỏi lại hãng trước (hãng có thể đã lấy hoặc
   * tự dời ca); vẫn trễ thì báo Điều phối đúng một lần cho ca đó.
   */
  async flagMissedPickups(now = new Date(), limit = 50): Promise<number> {
    if (!this.liveCarrier) return 0;
    const due = await this.shipmentModel
      .find({
        carrier_kind: 'live',
        status: ShipmentStatus.AWAITING_PICKUP,
        pickup_missed_at: null,
        ...this.ownCarrierShipments(),
        'pickup_shift.to': { $lt: now },
        'carrier_parcels.carrier_order_code': { $type: 'string' },
      })
      .select('_id shipment_code')
      .sort({ 'pickup_shift.to': 1 })
      .limit(limit)
      .lean();
    let flagged = 0;
    for (const row of due) {
      let fresh: ShipmentDocument;
      try {
        fresh = await this.syncCarrier(row._id.toString(), { userId: 'system:pickup-check', role: null });
      } catch (error: unknown) {
        this.logger.warn(`Chưa hỏi được hãng cho ${row.shipment_code}: ${error instanceof Error ? error.message : String(error)}`);
        continue;
      }
      const shift = fresh.pickup_shift ?? null;
      if (fresh.status !== ShipmentStatus.AWAITING_PICKUP || !shift || shift.to.getTime() >= now.getTime()) continue;
      // Kiện đã bàn giao thì do cảnh báo 2 giờ lo; chỉ còn kiện chưa bàn giao mới cần đổi ca.
      if (!(fresh.carrier_parcels ?? []).some(parcelAwaitingHandover)) continue;
      const result = await this.shipmentModel.updateOne({ _id: fresh._id, pickup_missed_at: null }, { $set: { pickup_missed_at: now } });
      if (result.modifiedCount !== 1) continue;
      flagged += 1;
      await this.notifySafe({
        type: NotificationType.PICKUP_SHIFT_MISSED,
        severity: 'warning',
        title: `Vận đơn ${fresh.shipment_code} quá ca lấy hàng`,
        message: `${shift.title} đã qua nhưng hãng chưa lấy hàng. Đổi ca hoặc liên hệ hãng.`,
      }, fresh, [UserRole.SHIPPING_COORDINATOR]);
    }
    return flagged;
  }

  /**
   * AOFP-324 — dự phòng mất webhook: đồng bộ vận đơn hãng chưa kết thúc, không cập nhật ≥ 6 giờ.
   * Mỗi lượt tối đa `limit` vận đơn, cũ nhất trước; lỗi 1 vận đơn không chặn vận đơn khác.
   */
  async syncStaleCarrierShipments(now = new Date(), limit = 50): Promise<{ synced: number; failed: number }> {
    if (!this.liveCarrier) return { synced: 0, failed: 0 };
    const stale = await this.shipmentModel
      .find({
        carrier_kind: 'live',
        status: { $nin: [...TERMINAL_SHIPMENT_STATUSES] },
        updated_at: { $lt: new Date(now.getTime() - CARRIER_SYNC_STALE_MS) },
        'carrier_parcels.carrier_order_code': { $type: 'string' },
      })
      .select('_id shipment_code')
      .sort({ updated_at: 1 })
      .limit(limit)
      .lean();
    let synced = 0;
    let failed = 0;
    for (const s of stale) {
      try {
        await this.syncCarrier(s._id.toString(), { userId: 'system:carrier-sync', role: null });
        synced += 1;
      } catch (error: unknown) {
        failed += 1;
        this.logger.warn(`Đồng bộ hãng ${s.shipment_code} lỗi: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    return { synced, failed };
  }

  /**
   * C5 — webhook GHN (Order Status Callback). GHN KHÔNG ký request → kiểm khoá bí mật
   * (header `x-optipack-secret`, khai khi đăng ký webhook) + ShopID.
   * AOFP-324: so khoá thời gian hằng; xung đột phiên bản → 503 để GHN gửi lại (4xx bị GHN bỏ hẳn).
   */
  async handleGhnWebhook(payload: CarrierEventPayload, secret: string | undefined): Promise<{ ok: true; result: string }> {
    const expected = this.configService?.get<string>('carrier.ghn.webhookSecret')?.trim();
    if (!expected || !secretMatches(secret, expected)) {
      throw new AppException(SHIPMENT_ERROR_CODES.WEBHOOK_UNAUTHORIZED, 'Sai khoá bí mật webhook.', HttpStatus.UNAUTHORIZED);
    }
    const shopId = this.configService?.get<string>('carrier.ghn.shopId')?.trim();
    if (shopId && payload.ShopID !== undefined && String(payload.ShopID) !== shopId) {
      throw new AppException(SHIPMENT_ERROR_CODES.WEBHOOK_UNAUTHORIZED, `ShopID ${String(payload.ShopID)} không phải shop của OptiPack.`, HttpStatus.UNAUTHORIZED);
    }
    try {
      return { ok: true, result: await this.processCarrierEvent(payload, 'carrier_webhook', { userId: 'carrier:ghn', role: null }) };
    } catch (error: unknown) {
      if (error instanceof AppException && error.errorCode === SHIPMENT_ERROR_CODES.STATE_CONFLICT) {
        throw new AppException(SHIPMENT_ERROR_CODES.STATE_CONFLICT, error.message, HttpStatus.SERVICE_UNAVAILABLE);
      }
      throw error;
    }
  }

  /**
   * 01/12/2026 — webhook Ahamove (callback mỗi lần đơn đổi trạng thái, gửi CẢ đơn). Xác thực bằng
   * khoá `AHAMOVE_WEBHOOK_SECRET` khai với Ahamove (header `apikey` hoặc `Authorization: Bearer`).
   * Đổi sang khuôn sự kiện GHN rồi đi CÙNG `processCarrierEvent`; ghi tài xế lên vận đơn để khách
   * (AURELLE) gọi được. Trạng thái không nhận ra → 200 + bỏ qua (Ahamove không gửi lại).
   */
  async handleAhamoveWebhook(
    body: AhamoveOrder,
    auth: { apikey?: string; authorization?: string },
  ): Promise<{ ok: true; result: string }> {
    const expected = this.configService?.get<string | null>('carrier.ahamove.webhookSecret')?.trim();
    const bearer = auth.authorization?.replace(/^Bearer\s+/i, '').trim();
    const given = auth.apikey?.trim() ?? bearer;
    if (!expected || !secretMatches(given, expected)) {
      throw new AppException(SHIPMENT_ERROR_CODES.WEBHOOK_UNAUTHORIZED, 'Sai khoá bí mật webhook.', HttpStatus.UNAUTHORIZED);
    }
    const events = ahamoveEvents(body);
    if (events.length === 0) return { ok: true, result: 'ignored:unknown_status' };
    const results: string[] = [];
    for (const evt of events) {
      // AOFP-769 — callback của riêng một điểm: dùng mã điểm khi đó đúng là kiện của một chuyến.
      const ofTrip = evt.stopCode !== null && (await this.shipmentModel.exists({ 'carrier_parcels.carrier_order_code': evt.stopCode })) !== null;
      const orderCode = ofTrip && evt.stopCode ? evt.stopCode : evt.orderCode;
      try {
        results.push(await this.processCarrierEvent({ ...evt.payload, OrderCode: orderCode }, 'carrier_webhook', { userId: 'carrier:ahamove', role: null }, 'ahamove'));
      } catch (error: unknown) {
        if (error instanceof AppException && error.errorCode === SHIPMENT_ERROR_CODES.STATE_CONFLICT) {
          throw new AppException(SHIPMENT_ERROR_CODES.STATE_CONFLICT, error.message, HttpStatus.SERVICE_UNAVAILABLE);
        }
        throw error;
      }
      await this.recordCarrierDriver(orderCode, evt.driverName, evt.driverPhone);
    }
    return { ok: true, result: results.join(',') };
  }

  /** 01/12/2026 — tài xế hãng nhận đơn (Ahamove) → tên + SĐT trên vận đơn (báo về AURELLE cho khách). */
  private async recordCarrierDriver(orderCode: string, name: string | null, phone: string | null): Promise<void> {
    if (!orderCode || (!name && !phone)) return;
    const set: Record<string, string> = {};
    if (name) set.shipper_name = name;
    if (phone) set.shipper_phone = phone;
    await this.shipmentModel.updateOne({ 'carrier_parcels.carrier_order_code': orderCode }, { $set: set });
  }

  /**
   * C5 — điểm vào DUY NHẤT cho mọi sự kiện trạng thái hãng (webhook / đồng bộ / mô phỏng).
   * Ghi sổ chống trùng trước; lỗi tạm thời → xoá bản ghi để lần gửi lại của hãng được xử lý.
   */
  async processCarrierEvent(evt: CarrierEventPayload, source: CarrierEventSource, actor: ShipmentActor, carrier = 'ghn'): Promise<string> {
    const orderCode = (evt.OrderCode ?? '').trim();
    if (!orderCode) return 'ignored:no_order_code';
    const dedupeKey = `${orderCode}|${evt.Type ?? ''}|${evt.Status ?? ''}|${evt.Time ?? ''}`;
    let recordId: Types.ObjectId | null = null;
    if (this.webhookEventModel) {
      try {
        const [rec] = await this.webhookEventModel.create([{
          dedupe_key: dedupeKey,
          carrier,
          source,
          order_code: orderCode,
          type: evt.Type ?? null,
          status: evt.Status ?? null,
        }]);
        recordId = rec?._id ?? null;
      } catch (error: unknown) {
        if (!(typeof error === 'object' && error !== null && 'code' in error && error.code === 11000)) throw error;
        // AOFP-324 — bản ghi kẹt `processing` quá 5 phút (tiến trình chết giữa chừng) thì nhận xử lý lại.
        const stuck = await this.webhookEventModel.findOneAndUpdate(
          { dedupe_key: dedupeKey, result: 'processing', updated_at: { $lt: new Date(Date.now() - STUCK_PROCESSING_MS) } },
          { $set: { source, updated_at: new Date() } },
          { returnDocument: 'after', timestamps: false },
        );
        if (!stuck) return 'duplicate';
        recordId = stuck._id;
      }
    }
    if (this.rawPayloadModel && source === 'carrier_webhook') {
      // Payload gốc chỉ để đối soát — lỗi ghi không được chặn xử lý sự kiện.
      await this.rawPayloadModel
        .create([{ source: `${carrier}_webhook`, ref_key: dedupeKey, payload: JSON.stringify(evt).slice(0, 20000) }])
        .catch((error: unknown) => {
          this.logger.warn(`Không lưu được raw payload ${dedupeKey}: ${error instanceof Error ? error.message : String(error)}`);
        });
    }
    try {
      const { result, shipmentId } = await this.applyCarrierEvent(orderCode, evt, source, actor);
      if (recordId && this.webhookEventModel) {
        await this.webhookEventModel.updateOne({ _id: recordId }, { $set: { result, shipment_id: shipmentId } });
      }
      return result;
    } catch (error) {
      if (recordId && this.webhookEventModel) await this.webhookEventModel.deleteOne({ _id: recordId });
      throw error;
    }
  }

  private async applyCarrierEvent(
    orderCode: string,
    evt: CarrierEventPayload,
    source: CarrierEventSource,
    actor: ShipmentActor,
  ): Promise<{ result: string; shipmentId: Types.ObjectId | null }> {
    const status = (evt.Status ?? '').trim();
    const type = (evt.Type ?? '').trim();
    if (!status) return { result: 'ignored:no_status', shipmentId: null };
    if (type && !['switch_status', 'sync', 'create'].includes(type)) {
      return { result: `ignored:type_${type}`, shipmentId: null };
    }
    const at = evt.Time && !Number.isNaN(Date.parse(evt.Time)) ? new Date(evt.Time) : new Date();
    const label = GHN_STATUS_LABELS[status] ?? status;
    const reasonCode = evt.ReasonCode ?? null;
    const reasonText = evt.Reason ?? null;
    const sourceLabel = source === 'carrier_simulated' ? 'mô phỏng' : source === 'carrier_sync' ? 'đồng bộ' : source === 'carrier_webhook' ? 'webhook' : 'người bấm';

    for (let attempt = 0; attempt < 3; attempt += 1) {
      const shipment = await this.shipmentModel.findOne({ 'carrier_parcels.carrier_order_code': orderCode });
      if (!shipment) return { result: 'ignored:shipment_not_found', shipmentId: null };
      // AOFP-324 — sự kiện cũ hơn trạng thái kiện đang lưu (đến muộn) chỉ ghi sổ, không ghi lùi kiện/vận đơn.
      const lastAt = (shipment.carrier_parcels ?? []).find((p) => p.carrier_order_code === orderCode)?.carrier_status_at;
      if (lastAt && at.getTime() < new Date(lastAt).getTime()) return { result: 'ignored:stale', shipmentId: shipment._id };

      // Kiện đã xác nhận mất mà hãng còn báo gì thêm (VD tìm lại được): chỉ ghi sổ và báo Điều phối.
      const confirmedLost = (shipment.carrier_parcels ?? []).find((p) => p.carrier_order_code === orderCode)?.lost_confirmed_at;
      if (confirmedLost) {
        await this.noteAfterLost(shipment, orderCode, label, { actor, source, status, reasonCode });
        return { result: 'recorded:lost_confirmed', shipmentId: shipment._id };
      }

      const parcelSet = {
        'carrier_parcels.$[p].carrier_status': status,
        'carrier_parcels.$[p].carrier_status_at': at,
        // Lý do của RIÊNG kiện này: quyết định ai trả phí nếu sau đó giao lại.
        ...(mapGhnStatus(status) === ShipmentStatus.DELIVERY_FAILED
          ? { 'carrier_parcels.$[p].last_failure_reason': mapGhnFailureReason(reasonCode), 'carrier_parcels.$[p].last_failed_at': at }
          : {}),
      };
      const arrayFilters = [{ 'p.carrier_order_code': orderCode }];

      const moved = (shipment.carrier_parcels ?? []).find((p) => p.carrier_order_code === orderCode);
      // Kiện đã nằm trong kho: hãng báo thêm (thường là "đã hoàn") thì chỉ lưu lại.
      if (moved && parcelIsBack(moved)) {
        await this.shipmentModel.updateOne({ _id: shipment._id }, { $set: parcelSet }, { arrayFilters });
        return { result: 'recorded:parcel_back', shipmentId: shipment._id };
      }
      // Hãng hủy lần giao lại trước khi lấy hàng: kiện vẫn ở kho, mở lại phiếu để chọn cách khác.
      if (moved && status === 'cancel' && (moved.trip_no ?? 1) > 1) {
        const undone = await this.runInTransaction((session) =>
          this.undoRedelivery(shipment, moved.parcel_no, actor, `${shipment.carrier_name ?? 'Hãng'} hủy lần giao lại`, at, session));
        return { result: `redelivery_cancelled:${undone.status}`, shipmentId: shipment._id };
      }

      if (GHN_INCIDENT_STATUSES.includes(status)) {
        await this.runInTransaction(async (session) => {
          await this.shipmentModel.updateOne(
            { _id: shipment._id },
            { $set: { ...parcelSet, carrier_incident: `${status}${reasonText ? `: ${reasonText}` : ''}` } },
            { arrayFilters, session },
          );
          await this.writeEvent(shipment, shipment.status, {
            to: shipment.status,
            eventType: ShipmentEventType.CARRIER_INCIDENT,
            actor,
            reasonCode,
            note: `${shipment.carrier_name ?? 'Hãng'}: ${label} (mã ${orderCode}, ${sourceLabel})${reasonText ? ` — ${reasonText}` : ''}`,
          }, session, { source, carrierStatus: status });
        });
        await this.notifySafe({
          type: NotificationType.CARRIER_INCIDENT, severity: 'critical',
          title: `Sự cố vận đơn ${shipment.shipment_code}: ${label}`,
          message: `Hãng báo "${label}" cho kiện ${orderCode}. Liên hệ hãng để xác minh; đúng là mất hoặc hỏng thì bấm "Xác nhận mất kiện" trong chi tiết vận đơn để báo Chủ cửa hàng và hỏi khách.`,
          email: {
            intro: `Đơn vị vận chuyển báo sự cố cho một kiện của vận đơn ${shipment.shipment_code}.`,
            facts: shipmentFacts(shipment, [['Mã kiện tại hãng', orderCode], ['Sự cố', `${label}${reasonText ? ` — ${reasonText}` : ''}`]]),
            action: 'Liên hệ hãng để xác minh. Đúng là mất hoặc hỏng thì bấm "Xác nhận mất kiện" trong chi tiết vận đơn.',
            actionTone: 'danger',
          },
        }, shipment, [UserRole.SHIPPING_COORDINATOR]);
        return { result: `incident:${status}`, shipmentId: shipment._id };
      }

      const statuses = (shipment.carrier_parcels ?? []).map((p) => (p.carrier_order_code === orderCode ? status : (p.carrier_status ?? null)));
      const target = shipmentStatusWithoutLost((shipment.carrier_parcels ?? []).map((p, i) => ({ carrier_status: statuses[i] ?? null, lost_confirmed_at: p.lost_confirmed_at, back_state: p.back_state })));
      // Có kiện nằm trong kho: các kiện còn lại đi tiếp được, và xong hết thì vận đơn dừng ở "đã về kho".
      const someBack = (shipment.carrier_parcels ?? []).some(parcelIsBack);
      const from = shipment.status;
      const extraSet: Record<string, unknown> = { carrier_status: status };
      // AOFP-326 — kiện huỷ lẻ: gắn sự cố để Coordinator đặt lại kiện đó (vận đơn không thành "đã giao").
      const cancelIncident = cancelledParcelsIncident((shipment.carrier_parcels ?? []).map((p, i) => ({ parcel_no: p.parcel_no, carrier_status: statuses[i] ?? null })));
      if (cancelIncident) extraSet.carrier_incident = cancelIncident;
      if (status === 'returned') extraSet.carrier_returned_at = at;
      // 28/10/2026 (G2) — trạng thái báo sàn của RIÊNG đơn có kiện này (null = đơn đó không đổi).
      const orderPushes = orderWritebackChange(shipment.carrier_parcels ?? [], orderCode, status);
      const pushReason = reasonCode ?? reasonText;

      const allowed = target !== null && (canCarrierMove(from, target)
        || (someBack && from !== target && (from === ShipmentStatus.RETURNED_TO_WAREHOUSE || target === ShipmentStatus.RETURNED_TO_WAREHOUSE)));
      if (!target || !allowed) {
        // Không đổi trạng thái vận đơn (đến lệch thứ tự / trùng / đã kết thúc) — vẫn lưu trạng thái kiện.
        if (orderPushes.length === 0) {
          await this.shipmentModel.updateOne({ _id: shipment._id }, { $set: { ...parcelSet, ...extraSet } }, { arrayFilters });
        } else {
          // Vận đơn giữ nguyên nhưng đơn của kiện này đã đổi (VD kiện A giao xong, kiện B còn chạy) → báo sàn cho đơn A.
          await this.runInTransaction(async (session) => {
            await this.shipmentModel.updateOne({ _id: shipment._id }, { $set: { ...parcelSet, ...extraSet } }, { arrayFilters, session });
            for (const push of orderPushes) await this.enqueueOrderPush(shipment, push, at, pushReason, session);
          });
        }
        return { result: `recorded:${from}${target ? `->${target}(bỏ qua)` : ''}`, shipmentId: shipment._id };
      }

      if (from === ShipmentStatus.AWAITING_PICKUP && target !== ShipmentStatus.CANCELLED && !shipment.picked_up_at) extraSet.picked_up_at = at;
      if (target === ShipmentStatus.DELIVERED || (someBack && status === 'delivered')) extraSet.delivered_at = at;
      if (target === ShipmentStatus.CANCELLED) extraSet.cancelled_at = at;
      if (target === ShipmentStatus.DELIVERY_FAILED) {
        extraSet.last_failure_reason = mapGhnFailureReason(reasonCode);
      }
      const redelivery = from === ShipmentStatus.DELIVERY_FAILED && target === ShipmentStatus.OUT_FOR_DELIVERY;
      if (redelivery) extraSet.next_attempt_not_before = null;

      const updated = await this.runInTransaction(async (session) => {
        const doc = await this.shipmentModel.findOneAndUpdate(
          { _id: shipment._id, __v: shipment.__v },
          { $set: { status: target, ...parcelSet, ...extraSet }, $inc: { __v: 1, ...(redelivery ? { attempt_count: 1 } : {}) } },
          { returnDocument: 'after', arrayFilters, session },
        );
        if (!doc) return null;
        await this.writeEvent(doc, from, {
          to: target,
          eventType: ShipmentEventType.CARRIER_STATUS,
          actor,
          reasonCode,
          note: `${doc.carrier_name ?? 'Hãng'}: ${label} (mã ${orderCode}, ${sourceLabel})${reasonText ? ` — ${reasonText}` : ''}`,
        }, session, { source, carrierStatus: status, skipWriteback: true });
        for (const push of orderPushes) await this.enqueueOrderPush(doc, push, at, pushReason, session);
        await this.moveGroupForCarrier(doc, target, session);
        return doc;
      });
      if (!updated) continue; // vận đơn vừa đổi bởi sự kiện khác → đọc lại, thử lại
      this.logger.log(`Vận đơn ${updated.shipment_code}: ${from} -> ${target} (hãng báo "${status}", ${source})`);
      if (target === ShipmentStatus.DELIVERY_FAILED) {
        await this.notifySafe({
          type: NotificationType.DELIVERY_FAILED, severity: 'warning',
          title: `Hãng giao thất bại — ${updated.shipment_code}`,
          message: `Lý do: ${reasonCode ?? 'không rõ'}${reasonText ? ` — ${reasonText}` : ''}. Hãng sẽ giao lại hoặc hoàn theo quy định của hãng.`,
        }, updated);
      } else if (target === ShipmentStatus.RETURNING_TO_WAREHOUSE) {
        await this.notifySafe({
          type: NotificationType.DELIVERY_RETURNING, severity: 'critical',
          title: `Vận đơn ${updated.shipment_code} đang hoàn về kho`,
          message: `Hãng báo "${label}". Kho quét "Nhận hàng hoàn" khi kiện về tới để tạo phiếu hoàn và kiểm hàng.`,
          email: {
            intro: `Đơn vị vận chuyển báo vận đơn ${updated.shipment_code} đang hoàn về kho.`,
            facts: shipmentFacts(updated, [['Trạng thái hãng báo', label]]),
            action: 'Kho quét "Nhận hàng hoàn" khi kiện về tới để tạo phiếu hoàn và kiểm hàng.',
          },
        }, updated, [UserRole.STORE_OWNER, UserRole.WAREHOUSE_STAFF]);
      }
      return { result: `applied:${from}->${target}`, shipmentId: updated._id };
    }
    throw new AppException(SHIPMENT_ERROR_CODES.STATE_CONFLICT, `Vận đơn có mã hãng ${orderCode} đổi liên tục — thử lại sau.`, HttpStatus.CONFLICT);
  }

  private async noteAfterLost(
    shipment: ShipmentDocument,
    orderCode: string,
    label: string,
    evt: { actor: ShipmentActor; source: CarrierEventSource; status: string; reasonCode: string | null },
  ): Promise<void> {
    await this.runInTransaction((session) =>
      this.writeEvent(shipment, shipment.status, {
        to: shipment.status,
        eventType: ShipmentEventType.CARRIER_INCIDENT,
        actor: evt.actor,
        reasonCode: evt.reasonCode,
        note: `Hãng báo thêm "${label}" cho kiện ${orderCode} sau khi đã xác nhận mất.`,
      }, session, { source: evt.source, carrierStatus: evt.status, skipWriteback: true }));
    await this.notifySafe({
      type: NotificationType.CARRIER_INCIDENT, severity: 'warning',
      title: `Hãng báo thêm về kiện đã xác nhận mất — ${shipment.shipment_code}`,
      message: `Hãng báo "${label}" cho kiện ${orderCode}. Hệ thống không tự đổi lại; liên hệ hãng để thống nhất cách xử lý.`,
    }, shipment, [UserRole.SHIPPING_COORDINATOR]);
  }

  /**
   * 28/10/2026 (G2) — Xếp hàng báo sàn trạng thái giao của RIÊNG 1 đơn (cùng transaction với
   * việc lưu trạng thái kiện). Khóa gồm thời điểm sự kiện: mỗi lần đơn đổi trạng thái thật là 1
   * dòng riêng (giao lại sau thất bại vẫn báo được), sự kiện hãng gửi lại không tạo dòng mới vì
   * `orderWritebackChange` chỉ trả kết quả khi trạng thái của đơn thật sự đổi.
   */
  async enqueueOrderPush(
    shipment: ShipmentDocument,
    push: { orderId: Types.ObjectId; status: AurelleWritebackStatus },
    at: Date,
    reason: string | null,
    session: ClientSession,
  ): Promise<void> {
    if (await this.lostParcels?.pushOrderStatus(shipment, push, at, reason, session)) return;
    await enqueueStatusPush(
      this.statusOutboxModel,
      {
        orderGroupId: shipment.order_group_id,
        shipmentId: shipment._id,
        orderId: push.orderId,
        status: push.status,
        reason,
        eventTime: at,
        discriminator: `${String(shipment.booking_round ?? 1)}.${String(at.getTime())}`,
      },
      session,
    );
  }

  /**
   * Nhóm đơn đi theo vận đơn hãng: giao thành công → `delivered`; huỷ ở hãng → về `packed`
   * (tạo lại vận đơn được). Hoàn hàng: nhóm đơn chỉ thành `returned` khi kho quét nhận (G1/G3).
   * Nhóm đơn không ở `shipped` (dữ liệu lạ) thì bỏ qua, không làm hỏng sự kiện của hãng.
   */
  async moveGroupForCarrier(shipment: ShipmentDocument, target: ShipmentStatus, session: ClientSession): Promise<void> {
    const groupTarget =
      target === ShipmentStatus.DELIVERED ? GroupFulfillmentStatus.DELIVERED
        : target === ShipmentStatus.CANCELLED ? GroupFulfillmentStatus.PACKED
          // Kiện cuối cùng xong mà có kiện đã nhập kho: kết thúc khi không còn kiện nào chờ quyết định.
          : target === ShipmentStatus.RETURNED_TO_WAREHOUSE ? groupOutcomeOf(shipment.carrier_parcels ?? [])
            : null;
    if (!groupTarget) return;
    const g = await this.orderGroupsService.findOrderGroupById(shipment.order_group_id.toString());
    if (g.fulfillment_status !== GroupFulfillmentStatus.SHIPPED) {
      this.logger.warn(`Nhóm đơn ${g._id.toString()} đang "${g.fulfillment_status}" — không chuyển sang "${groupTarget}" theo vận đơn hãng.`);
      return;
    }
    await this.orderGroupsService.transitionFulfillmentStatus(g._id.toString(), groupTarget, g.__v, session);
  }
}

/** 16/12/2026 — thông tin vận đơn chung cho email thông báo. */
function shipmentFacts(sh: { shipment_code: string; carrier_name?: string | null }, extra: [string, string][]): [string, string][] {
  return [['Vận đơn', sh.shipment_code], ...(sh.carrier_name ? ([['Đơn vị vận chuyển', sh.carrier_name]] as [string, string][]) : []), ...extra];
}
