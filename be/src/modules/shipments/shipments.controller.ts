import type { RecipientProducts } from '../orders/utils/products-by-recipient.util';
import { ListShipmentsQueryDto, LostParcelsQueryDto } from './dto/list-query.dto';
import { Body, Controller, Get, HttpCode, HttpStatus, NotFoundException, Param, ParseIntPipe, Patch, Post, Put, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { PickupScheduleService, type PickupSchedule } from './pickup-schedule.service';
import { ShipmentsService, ShipmentActor, type CarrierChoice, type ExpressTripQuote, type ExpressTripResult, type ShipmentBatchResult, type ShipmentRecipient } from './shipments.service';
import { CreateShipmentBatchDto, ExpressTripDto } from './dto/create-shipment-batch.dto';
import { AppException } from '../../common/exceptions/app-exception';
import { SHIPMENT_ERROR_CODES } from './shipments.errors';
import { CarrierParcel, ShipmentDocument } from './schemas/shipment.schema';
import { ShipmentEventDocument } from './schemas/shipment-event.schema';
import { ShipmentStatus } from './enums/shipment-status.enum';
import { DELIVERY_FAILURE_REASON_LABELS, DeliveryFailureReason } from './enums/delivery-failure-reason.enum';
import {
  AnswerLostDto,
  ConfirmLostDto,
  SetCompensationDto,
  BookCarrierDto,
  ChangePickupShiftDto,
  HandoverDto,
  PickupScheduleQueryDto,
  CancelCarrierDto,
  PickupShiftQueryDto,
  FailShipmentDto,
  RetryShipmentDto,
  SchedulePickupDto,
  ShipmentActionDto,
  DeliverShipmentDto,
  SimulateCarrierStatusDto,
  StartShipmentDto,
  UpdateToLocationDto,
} from './dto/shipment-action.dto';
import type { ToLocationDto } from '../shipping/dto/shipping.dto';
import type { ToLocationInput } from '../shipping/live-carrier.service';
import { GHN_STATUS_LABELS, carrierParcelOrderIds } from './carrier-status.util';
import { canConfirmLost } from './lost-parcel.util';
import { CUSTOMER_ACTOR, LostParcelsService, type LostParcelContext } from './lost-parcels.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../auth/interfaces/authenticated-request.interface';
import { UserRole } from '../../common/enums/user-role.enum';
import { Features } from '../role-permissions/feature-scope';
import { OrderGroupsService } from '../order-groups/order-groups.service';

export interface ShipmentResponse {
  id: string;
  shipmentCode: string;
  orderGroupId: string;
  orderGroupCode: string | null;
  status: ShipmentStatus;
  attemptCount: number;
  maxAttempts: number;
  lastFailureReason: string | null;
  deliveredAt: Date | null;
  returnedAt: Date | null;
  nextAttemptNotBefore: Date | null;
  dueAt: Date | null;
  isOverdue: boolean;
  version: number;
  createdAt: Date | null;
  updatedAt: Date | null;
  // Gộp thi_dev (04/10/2026) — null khi không gộp chuyến (vận đơn tạo lẻ)
  tripCode: string | null;
  trackingCode: string;
  note: string | null;
  carrierCode: string | null;
  carrierName: string | null;
  /** Tài xế của hãng (Ahamove báo về) — 01/12/2026 bỏ shop tự giao nên không còn shipperId. */
  shipperName: string | null;
  shipperPhone: string | null;
  serviceCode: string | null;
  serviceName: string | null;
  parcelCount: number | null;
  chargeableWeightG: number | null;
  estimatedCostVnd: number | null;
  isSampleRate: boolean | null;
  etaFrom: Date | null;
  etaTo: Date | null;
  pickupAt: Date | null;
  /** AOFP-771 — ca hãng tới lấy; null = không hẹn theo ca. */
  pickupShift: { id: number; title: string; from: Date; to: Date } | null;
  // C4/C5 (14/10/2026) — giao qua hãng API (GHN). carrierManaged=false với vận đơn cũ.
  carrierManaged: boolean;
  carrierAdapter: string | null;
  carrierStatus: string | null;
  carrierStatusLabel: string | null;
  carrierBookingError: string | null;
  carrierIncident: string | null;
  /** AOFP-325 — sự cố hãng bằng tiếng Việt (VD "Thất lạc hàng: ..."), null = không có. */
  carrierIncidentLabel: string | null;
  bookingRound: number;
  toLocation: { street: string | null; wardName: string | null; provinceName: string | null; phone: string | null } | null;
  carrierParcels: {
    parcelNo: number;
    orderId: string;
    /** Mọi đơn có hàng trong kiện (kiện gộp cùng người nhận có từ 2 đơn); `orderId` là đơn chủ. */
    orderIds: string[];
    clientOrderCode: string;
    carrierOrderCode: string | null;
    sortCode: string | null;
    weightG: number | null;
    dimensionsCm: { length: number; width: number; height: number } | null;
    feeTotalVnd: number | null;
    expectedDeliveryAt: Date | null;
    carrierStatus: string | null;
    carrierStatusLabel: string | null;
    bookingError: string | null;
    codAmountVnd: number;
    /** AOFP-771 — giờ kho bàn giao kiện cho người của hãng. */
    handedOverAt: Date | null;
    /** Hãng đã báo mất / hỏng và Điều phối chưa xác nhận. */
    canConfirmLost: boolean;
    lostConfirmedAt: Date | null;
    lostNote: string | null;
    /** Phần của từng đơn trong kiện mất và câu trả lời của khách. */
    losses: {
      id: string;
      orderId: string;
      items: { sku: string; quantity: number }[];
      amountVnd: number;
      inStock: boolean;
      state: 'waiting' | 'resending' | 'declined';
      decidedAt: Date | null;
      byCustomer: boolean;
      resendOrderCode: string | null;
      resendGroupId: string | null;
    }[];
  }[];
  /** AOFP-319 — tổng tiền hãng thu hộ của các kiện (vận đơn hãng). */
  codAmountVnd: number;
  pickedUpAt: Date | null;
  carrierReturnedAt: Date | null;
  cancelledAt: Date | null;
  /** AOFP-336 — người nhận của nhóm đơn; null khi không đọc được đơn. */
  recipientName: string | null;
  recipientPhone: string | null;
  recipientAddress: string | null;
  /** Các sàn có đơn còn hiệu lực trong nhóm (nhóm gộp đa sàn có từ 2 sàn). */
  platforms: string[];
  /** 23/12/2026 — sản phẩm của các đơn còn hiệu lực trong nhóm (tên, phân loại, số lượng). */
  products: { name: string; variation: string | null; quantity: number }[];
  /** 24/12/2026 — sản phẩm chia theo tên người nhận, kèm sàn từng người đặt. */
  recipientProducts: RecipientProducts[];
  /** AOFP-336 — tổng tiền thu hộ (đơn COD) của nhóm; người giao (hãng) thu số này. */
  recipientCodVnd: number;
}

export function toShipmentResponse(doc: ShipmentDocument, recipient?: ShipmentRecipient | null, orderGroupCode: string | null = null): ShipmentResponse {
  return {
    id: doc._id.toString(),
    shipmentCode: doc.shipment_code,
    orderGroupId: doc.order_group_id.toString(),
    orderGroupCode,
    status: doc.status,
    attemptCount: doc.attempt_count,
    maxAttempts: doc.max_attempts,
    lastFailureReason: doc.last_failure_reason,
    deliveredAt: doc.delivered_at,
    returnedAt: doc.returned_at,
    nextAttemptNotBefore: doc.next_attempt_not_before ?? null,
    dueAt: doc.due_at ?? null,
    isOverdue: doc.is_overdue === true,
    version: doc.__v,
    createdAt: doc.created_at ?? null,
    updatedAt: doc.updated_at ?? null,
    tripCode: doc.trip_code ?? null,
    trackingCode: doc.tracking_code ?? doc.shipment_code,
    note: doc.note ?? null,
    carrierCode: doc.carrier_code ?? null,
    carrierName: doc.carrier_name ?? null,
    shipperName: doc.shipper_name ?? null,
    shipperPhone: doc.shipper_phone ?? null,
    serviceCode: doc.service_code ?? null,
    serviceName: doc.service_name ?? null,
    parcelCount: doc.parcel_count ?? null,
    chargeableWeightG: doc.chargeable_weight_g ?? null,
    estimatedCostVnd: doc.estimated_cost_vnd ?? null,
    isSampleRate: doc.is_sample_rate ?? null,
    etaFrom: doc.eta_from ?? null,
    etaTo: doc.eta_to ?? null,
    pickupAt: doc.pickup_at ?? null,
    pickupShift: doc.pickup_shift
      ? { id: doc.pickup_shift.shift_id, title: doc.pickup_shift.title, from: doc.pickup_shift.from, to: doc.pickup_shift.to }
      : null,
    carrierManaged: doc.carrier_kind === 'live',
    carrierAdapter: doc.carrier_adapter ?? null,
    carrierStatus: doc.carrier_status ?? null,
    carrierStatusLabel: doc.carrier_status ? (GHN_STATUS_LABELS[doc.carrier_status] ?? doc.carrier_status) : null,
    carrierBookingError: doc.carrier_booking_error ?? null,
    carrierIncident: doc.carrier_incident ?? null,
    carrierIncidentLabel: incidentLabel(doc.carrier_incident ?? null),
    bookingRound: doc.booking_round ?? 1,
    toLocation: doc.to_location
      ? {
          street: doc.to_location.street ?? null,
          wardName: doc.to_location.ward_name ?? null,
          provinceName: doc.to_location.province_name ?? null,
          phone: doc.to_location.phone ?? null,
        }
      : null,
    carrierParcels: (doc.carrier_parcels ?? []).map((p) => ({
      parcelNo: p.parcel_no,
      orderId: p.order_id.toString(),
      orderIds: carrierParcelOrderIds(p).map((id) => id.toString()),
      clientOrderCode: p.client_order_code,
      carrierOrderCode: p.carrier_order_code ?? null,
      sortCode: p.sort_code ?? null,
      weightG: p.weight_g ?? null,
      dimensionsCm:
        p.length_cm && p.width_cm && p.height_cm ? { length: p.length_cm, width: p.width_cm, height: p.height_cm } : null,
      feeTotalVnd: p.fee?.total ?? null,
      expectedDeliveryAt: p.expected_delivery_at ?? null,
      carrierStatus: p.carrier_status ?? null,
      carrierStatusLabel: p.carrier_status ? (GHN_STATUS_LABELS[p.carrier_status] ?? p.carrier_status) : null,
      bookingError: p.booking_error ?? null,
      codAmountVnd: p.cod_amount ?? 0,
      // 31/12/2026 — giao lại nguyên kiện: lần thứ mấy, nhãn cũ phải dán đè, đang nằm kho hay không.
      tripNo: p.trip_no ?? 1,
      previousOrderCode: p.previous?.carrier_order_code ?? null,
      extraFeeVnd: p.extra_fee_vnd ?? 0,
      backState: p.back_state ?? null,
      deliveryNote: p.delivery_note ?? null,
      handedOverAt: p.handed_over_at ?? null,
      canConfirmLost: canConfirmLost(p),
      lostConfirmedAt: p.lost_confirmed_at ?? null,
      lostNote: p.lost_note ?? null,
      losses: (p.losses ?? []).map((l) => ({
        id: l.loss_id,
        orderId: l.order_id.toString(),
        items: l.items.map((i) => ({ sku: i.sku, quantity: i.quantity })),
        amountVnd: l.amount,
        inStock: l.in_stock,
        state: l.state,
        decidedAt: l.decided_at,
        byCustomer: l.decided_by === CUSTOMER_ACTOR.userId,
        resendOrderCode: l.resend_order_code,
        resendGroupId: l.resend_group_id?.toString() ?? null,
      })),
    })),
    codAmountVnd: (doc.carrier_parcels ?? []).reduce((sum, p) => sum + (p.cod_amount ?? 0), 0),
    pickedUpAt: doc.picked_up_at ?? null,
    carrierReturnedAt: doc.carrier_returned_at ?? null,
    cancelledAt: doc.cancelled_at ?? null,
    recipientName: recipient?.name ?? null,
    recipientPhone: recipient?.phone ?? null,
    recipientAddress: recipient?.address ?? null,
    platforms: recipient?.platforms ?? [],
    products: recipient?.products ?? [],
    recipientProducts: recipient?.recipientProducts ?? [],
    recipientCodVnd: recipient?.codAmountVnd ?? 0,
  };
}

/** 25/12/2026 — 1 kiện mất / hỏng cho màn của Admin và Chủ cửa hàng (có tiền bồi thường). */
function toLostParcelResponse(shipment: ShipmentDocument, p: CarrierParcel, context: LostParcelContext, groupCode: string | null): Record<string, unknown> {
  const orders = carrierParcelOrderIds(p).flatMap((id) => {
    const order = context.orders.get(id.toString());
    return order ? [order] : [];
  });
  return {
    shipmentId: shipment._id.toString(),
    shipmentCode: shipment.shipment_code,
    orderGroupId: shipment.order_group_id.toString(),
    orderGroupCode: groupCode,
    parcelNo: p.parcel_no,
    orders,
    carrierName: shipment.carrier_name ?? null,
    carrierOrderCode: p.carrier_order_code ?? null,
    carrierStatusLabel: p.carrier_status ? (GHN_STATUS_LABELS[p.carrier_status] ?? p.carrier_status) : null,
    lostConfirmedAt: p.lost_confirmed_at ?? null,
    lostConfirmedBy: context.names.get(p.lost_confirmed_by ?? '') ?? null,
    lostNote: p.lost_note ?? null,
    losses: (p.losses ?? []).map((l) => ({
      orderId: l.order_id.toString(),
      items: l.items.map((i) => ({ sku: i.sku, name: context.itemNames.get(`${l.order_id.toString()}|${i.sku}`) ?? null, quantity: i.quantity })),
      amountVnd: l.amount,
      state: l.state,
      byCustomer: l.decided_by === CUSTOMER_ACTOR.userId,
      decidedAt: l.decided_at,
      resendOrderCode: l.resend_order_code,
      resendGroupId: l.resend_group_id?.toString() ?? null,
    })),
    compensationVnd: p.compensation_vnd ?? null,
    compensationNote: p.compensation_note ?? null,
    compensationAt: p.compensation_at ?? null,
    compensationBy: context.names.get(p.compensation_by ?? '') ?? null,
    compensationHistory: (p.compensation_history ?? []).map((h) => ({ fromVnd: h.from_vnd, toVnd: h.to_vnd, note: h.note, by: context.names.get(h.by) ?? null, at: h.at })),
    packagingVnd: context.packaging.get(`${shipment.order_group_id.toString()}:${String(p.parcel_no)}`) ?? null,
  };
}

/** `carrier_incident` lưu dạng "<mã GHN>: <lý do>" → đổi mã sang nhãn tiếng Việt. */
function incidentLabel(incident: string | null): string | null {
  if (!incident) return null;
  const [status = '', ...rest] = incident.split(': ');
  const label = GHN_STATUS_LABELS[status] ?? status;
  return rest.length > 0 ? `${label}: ${rest.join(': ')}` : label;
}

/** Body địa chỉ → ToLocationInput (bỏ field không gửi). */
function toLocationOf(dto: ToLocationDto | undefined): ToLocationInput | null {
  if (!dto) return null;
  const out: ToLocationInput = {};
  if (dto.street !== undefined) out.street = dto.street;
  if (dto.ward_name) out.ward_name = dto.ward_name;
  if (dto.province_name) out.province_name = dto.province_name;
  if (dto.phone) out.phone = dto.phone;
  return Object.keys(out).length > 0 ? out : null;
}

/** carrier_code + service_code phải đi cùng nhau (hoặc cùng bỏ trống: Tiki tới lấy / hỏa tốc tự chọn Ahamove). */
function carrierChoiceOf(dto: { carrier_code?: string; service_code?: string; pickup_at?: string; pickup_shift_id?: number; to_location?: ToLocationDto }): CarrierChoice | undefined {
  if (!dto.carrier_code && !dto.service_code) return undefined;
  if (!dto.carrier_code || !dto.service_code) {
    throw new AppException(
      SHIPMENT_ERROR_CODES.CARRIER_REQUIRED,
      'Chọn hãng thì phải chọn cả dịch vụ (carrier_code + service_code).',
      HttpStatus.BAD_REQUEST,
    );
  }
  return {
    carrierCode: dto.carrier_code,
    serviceCode: dto.service_code,
    pickupAt: dto.pickup_at ? new Date(dto.pickup_at) : undefined,
    pickupShiftId: dto.pickup_shift_id,
    toLocation: toLocationOf(dto.to_location),
  };
}

function toEventResponse(e: ShipmentEventDocument): Record<string, unknown> {
  return {
    id: e._id.toString(),
    eventType: e.event_type,
    statusFrom: e.status_from,
    statusTo: e.status_to,
    attemptNo: e.attempt_no,
    actorId: e.actor_id,
    actorRole: e.actor_role,
    reasonCode: e.reason_code,
    // reason_code đọc từ DB là chuỗi — có thể là giá trị lạ (dữ liệu cũ/sửa tay) nên tra theo Record<string, string | undefined>
    reasonLabel: e.reason_code ? ((DELIVERY_FAILURE_REASON_LABELS as Record<string, string | undefined>)[e.reason_code] ?? null) : null,
    note: e.note,
    occurredAt: e.occurred_at,
    // C5 (14/10/2026) — sự kiện của hãng: nguồn + trạng thái gốc.
    source: e.source ?? null,
    carrierStatus: e.carrier_status ?? null,
    // 10/11/2026 — ảnh bằng chứng (giao thành công / thất bại).
    photoUrls: e.photo_urls ?? [],
  };
}

function actorOf(user: AuthenticatedUser): ShipmentActor {
  return { userId: user.userId, role: user.role };
}

/**
 * G1 (27/09/2026) — giao hàng bản gọn: bấm nút đổi trạng thái, lịch sử = tracking.
 * Tạm thời Shipping Coordinator bấm toàn bộ nút giao hàng (chưa có role shipper).
 */
@ApiTags('Shipments')
@ApiBearerAuth('JWT-auth')
@UseGuards(JwtAuthGuard, RolesGuard)
@Features('shipping', 'packing', 'picking', 'order_groups')
@Controller('shipments')
export class ShipmentsController {
  constructor(
    private readonly shipmentsService: ShipmentsService,
    private readonly pickupScheduleService: PickupScheduleService,
    private readonly groups: OrderGroupsService,
    private readonly lostParcels: LostParcelsService,
  ) {}

  private async response(doc: ShipmentDocument, recipient?: ShipmentRecipient | null): Promise<ShipmentResponse> {
    const codes = await this.groups.getGroupCodes([doc.order_group_id]);
    return toShipmentResponse(doc, recipient, codes.get(String(doc.order_group_id)) ?? null);
  }

  @Get('reason-codes')
  @Roles(UserRole.ADMIN, UserRole.SHIPPING_COORDINATOR, UserRole.STORE_OWNER, UserRole.WAREHOUSE_STAFF)
  @ApiOperation({ summary: 'Danh sách lý do giao thất bại (dùng cho dropdown).' })
  reasonCodes(): { code: DeliveryFailureReason; label: string }[] {
    return Object.values(DeliveryFailureReason).map((code) => ({ code, label: DELIVERY_FAILURE_REASON_LABELS[code] }));
  }

  @Get()
  @Roles(UserRole.ADMIN, UserRole.SHIPPING_COORDINATOR, UserRole.STORE_OWNER, UserRole.WAREHOUSE_STAFF)
  @ApiQuery({ name: 'status', required: false, enum: ShipmentStatus })
  @ApiQuery({ name: 'order_group_id', required: false })
  @ApiQuery({ name: 'overdue', required: false, description: 'true = chỉ vận đơn quá hạn giao' })
  @ApiQuery({ name: 'trip_code', required: false })
  @ApiQuery({ name: 'carrier_code', required: false })
  @ApiQuery({ name: 'before', required: false, description: 'Con trỏ: `updatedAt` của vận đơn cuối trang trước (ISO); có thì bỏ qua page' })
  @ApiQuery({ name: 'page', required: false })
  @ApiQuery({ name: 'limit', required: false })
  @ApiOperation({ summary: "Danh sách vận đơn (lọc theo trạng thái / nhóm đơn / chuyến / hãng).", description: "Con trỏ `before` cho app." })
  async list(
    @Query() q: ListShipmentsQueryDto,
  ): Promise<{ items: ShipmentResponse[]; total: number; page: number; limit: number }> {
    const p = q.page ?? 1;
    const l = q.limit ?? 20;
    const { items, total } = await this.shipmentsService.listShipments({
      status: q.status,
      orderGroupId: q.order_group_id,
      overdueOnly: q.overdue === 'true',
      tripCode: q.trip_code,
      carrierCode: q.carrier_code,
      before: q.before ? new Date(q.before) : undefined,
      page: p,
      limit: l,
    });
    const ids = items.map((row) => row.order_group_id.toString());
    const [recipients, codes] = await Promise.all([this.shipmentsService.recipientsByGroup(ids), this.groups.getGroupCodes(ids)]);
    return {
      items: items.map((row) => {
        const groupId = String(row.order_group_id);
        return toShipmentResponse(row, recipients.get(groupId), codes.get(groupId));
      }),
      total,
      page: p,
      limit: l,
    };
  }

  @Post('overdue-scan')
  @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: 'Quét vận đơn quá hạn giao NGAY (cùng logic cron 15 phút/lần) — dùng khi vận hành/demo.' })
  async overdueScan(): Promise<{ flagged: number }> {
    return { flagged: await this.shipmentsService.flagOverdueShipments() };
  }

  @Get('group/:groupId')
  // AOFP-518 — Đóng gói xem vận đơn vừa tạo (mã, hãng, trạng thái) ở ô Nhãn vận đơn.
  @Roles(UserRole.ADMIN, UserRole.SHIPPING_COORDINATOR, UserRole.PACKAGING_STAFF, UserRole.STORE_OWNER, UserRole.WAREHOUSE_STAFF)
  @ApiOperation({ summary: 'Vận đơn của 1 nhóm đơn (null nếu chưa có).' })
  async byGroup(@Param('groupId') groupId: string, @CurrentUser() user: AuthenticatedUser): Promise<ShipmentResponse | null> {
    await this.groups.assertPackerAccess(groupId, user);
    const doc = await this.shipmentsService.findByGroup(groupId);
    return doc ? this.response(doc) : null;
  }

  @Post('batch')
  @Roles(UserRole.SHIPPING_COORDINATOR, UserRole.ADMIN)
  @ApiOperation({
    summary:
      'Giao chung chuyến: tạo vận đơn cho 1..N nhóm đã packed trong 1 transaction, chung mã chuyến. ≥2 nhóm phải cùng người nhận (recipient_key). Bắt buộc chọn hãng + dịch vụ (GET /shipping/quote/:groupId); cước ghi lên vận đơn và từng kiện.',
  })
  async batch(@Body() dto: CreateShipmentBatchDto, @CurrentUser() user: AuthenticatedUser): Promise<ShipmentBatchResult> {
    return this.shipmentsService.createBatch(
      dto.order_group_ids,
      {
        carrierCode: dto.carrier_code,
        serviceCode: dto.service_code,
        pickupAt: dto.pickup_at ? new Date(dto.pickup_at) : undefined,
        pickupShiftId: dto.pickup_shift_id,
        toLocation: toLocationOf(dto.to_location),
      },
      dto.note,
      actorOf(user),
    );
  }

  @Post('express-trip/quote')
  @HttpCode(HttpStatus.OK)
  @Roles(UserRole.SHIPPING_COORDINATOR, UserRole.ADMIN)
  @ApiOperation({ summary: 'AOFP-769 — ước tính chuyến hỏa tốc nhiều khách theo thứ tự gửi vào: giờ tới, số phút đi thêm, cước. Không ghi gì.' })
  async quoteExpressTrip(@Body() dto: ExpressTripDto): Promise<ExpressTripQuote> {
    return this.shipmentsService.quoteExpressTrip(dto.order_group_ids);
  }

  @Post('express-trip')
  @Roles(UserRole.SHIPPING_COORDINATOR, UserRole.ADMIN)
  @ApiOperation({ summary: 'AOFP-769 — tạo chuyến hỏa tốc: một tài xế Ahamove ghé nhiều khách, mỗi nhóm vẫn có vận đơn riêng.' })
  async createExpressTrip(@Body() dto: ExpressTripDto, @CurrentUser() user: AuthenticatedUser): Promise<ExpressTripResult> {
    return this.shipmentsService.createExpressTrip(dto.order_group_ids, dto.note?.trim() ? dto.note.trim() : undefined, actorOf(user));
  }

  @Post('express-trip/:tripCode/cancel')
  @HttpCode(HttpStatus.OK)
  @Roles(UserRole.SHIPPING_COORDINATOR, UserRole.ADMIN)
  @ApiOperation({ summary: 'AOFP-769 — huỷ cả chuyến hỏa tốc khi tài xế chưa lấy hàng; mọi nhóm về "đã đóng gói".' })
  async cancelExpressTrip(@Param('tripCode') tripCode: string, @Body() dto: CancelCarrierDto, @CurrentUser() user: AuthenticatedUser): Promise<{ cancelled: number }> {
    return this.shipmentsService.cancelExpressTrip(tripCode, actorOf(user), dto.note);
  }

  // Khai báo TRƯỚC `:id`, nếu không "pickup-shifts" bị hiểu là mã vận đơn.
  @Get('pickup-shifts')
  @Roles(UserRole.SHIPPING_COORDINATOR, UserRole.STORE_OWNER, UserRole.ADMIN) // Chủ cửa hàng chọn ca khi giao lại kiện đã về kho
  @ApiOperation({ summary: 'AOFP-771 — ca hãng tới lấy hàng còn nhận được; hãng không có ca trả mảng rỗng.' })
  async pickupShifts(@Query() q: PickupShiftQueryDto): Promise<{ id: number; title: string; from: Date; to: Date }[]> {
    return this.shipmentsService.listPickShifts(q.carrier_code);
  }

  @Get('pickup-schedule')
  @Roles(UserRole.ADMIN, UserRole.SHIPPING_COORDINATOR, UserRole.WAREHOUSE_STAFF)
  @ApiOperation({ summary: 'AOFP-771 — lịch bàn giao theo ngày (giờ VN): vận đơn theo ca, kiện quá ca, nhóm đã đóng gói chưa có vận đơn.' })
  async pickupSchedule(@Query() query: PickupScheduleQueryDto): Promise<PickupSchedule> {
    return this.pickupScheduleService.schedule(query.date);
  }

  @Post('handover')
  @Roles(UserRole.SHIPPING_COORDINATOR, UserRole.ADMIN)
  @ApiOperation({ summary: 'AOFP-771 — ghi nhận bàn giao kiện cho tài xế (kèm kiện thiếu + lý do). Không đổi trạng thái vận đơn.' })
  async handover(@Body() dto: HandoverDto, @CurrentUser() user: AuthenticatedUser): Promise<{ handedOver: number; missing: number }> {
    return this.pickupScheduleService.handover({ items: dto.items, missing: dto.missing ?? [] }, actorOf(user));
  }

  @Get('carrier/statuses')
  @Roles(UserRole.ADMIN, UserRole.SHIPPING_COORDINATOR, UserRole.STORE_OWNER, UserRole.WAREHOUSE_STAFF)
  @ApiOperation({ summary: "Liệt kê trạng thái GHN hỗ trợ mô phỏng." })
  carrierStatuses(): { status: string; label: string }[] {
    // AOFP-325 — rỗng khi cờ mô phỏng tắt (môi trường thật) → web ẩn nút "Mô phỏng GHN".
    return this.shipmentsService.simulatableCarrierStatuses();
  }

  @Get('carrier/parcel/:code')
  @Roles(UserRole.SHIPPING_COORDINATOR, UserRole.ADMIN)
  @ApiOperation({ summary: 'Tra vận đơn theo mã hãng in trên nhãn kiện (trang shipper giả lập quét nhãn).' })
  async byCarrierCode(@Param('code') code: string): Promise<ShipmentResponse> {
    const doc = await this.shipmentsService.findByCarrierOrderCode(code);
    const recipients = await this.shipmentsService.recipientsByGroup([doc.order_group_id.toString()]);
    return this.response(doc, recipients.get(doc.order_group_id.toString()));
  }

  @Get('lost-parcels')
  @Roles(UserRole.STORE_OWNER, UserRole.ADMIN)
  @ApiQuery({ name: 'page', required: false })
  @ApiQuery({ name: 'limit', required: false })
  @ApiOperation({ summary: '[Admin, Chủ cửa hàng] Mọi kiện đã xác nhận mất / hỏng: hàng mất, khách chọn gì, đơn gửi lại, tiền hãng bồi thường kèm lịch sử sửa. `totals` tính trên mọi kiện.' })
  async lostList(@Query() q: LostParcelsQueryDto): Promise<Record<string, unknown>> {
    const page = q.page ?? 1;
    const limit = q.limit ?? 20;
    const res = await this.lostParcels.listLost({ page, limit });
    const [context, codes] = await Promise.all([
      this.lostParcels.contextOf(res.rows),
      this.groups.getGroupCodes(res.rows.map((r) => r.shipment.order_group_id)),
    ]);
    return {
      items: res.rows.map(({ shipment, parcel }) => toLostParcelResponse(shipment, parcel, context, codes.get(String(shipment.order_group_id)) ?? null)),
      total: res.total,
      page,
      limit,
      totals: { parcels: res.total, compensatedVnd: res.compensatedVnd, withoutCompensation: res.waiting },
    };
  }

  @Get(':id')
  @Roles(UserRole.ADMIN, UserRole.SHIPPING_COORDINATOR, UserRole.STORE_OWNER, UserRole.WAREHOUSE_STAFF)
  @ApiOperation({ summary: 'Chi tiết vận đơn.' })
  async get(@Param('id') id: string): Promise<ShipmentResponse> {
    const doc = await this.shipmentsService.getShipment(id);
    const recipients = await this.shipmentsService.recipientsByGroup([doc.order_group_id.toString()]);
    return this.response(doc, recipients.get(doc.order_group_id.toString()));
  }

  @Get(':id/events')
  @Roles(UserRole.ADMIN, UserRole.SHIPPING_COORDINATOR, UserRole.STORE_OWNER, UserRole.WAREHOUSE_STAFF)
  @ApiOperation({ summary: 'Lịch sử vận đơn (tracking dạng dòng thời gian), cũ -> mới.' })
  async events(@Param('id') id: string): Promise<Record<string, unknown>[]> {
    return (await this.shipmentsService.listEvents(id)).map(toEventResponse);
  }

  @Post()
  @Roles(UserRole.SHIPPING_COORDINATOR, UserRole.ADMIN)
  @ApiOperation({ summary: "[Bắt đầu giao] Tạo vận đơn cho nhóm đơn đã đóng gói (packed); nhóm đơn -> shipped.", description: "Bắt buộc chọn hãng (carrier_code + service_code) → 400 SHP_CARRIER_REQUIRED, trừ đơn Tiki (shipper Tiki tới lấy). Nhóm hỏa tốc (requiresExpressCarrier) chỉ đi Ahamove: bỏ trống hãng = tự chọn AHAMOVE; chọn hãng khác → 409 SHP_EXPRESS_CARRIER_REQUIRED. Nhóm thường chọn AHAMOVE → 409 SHP_AHAMOVE_EXPRESS_ONLY." })
  async start(@Body() dto: StartShipmentDto, @CurrentUser() user: AuthenticatedUser): Promise<ShipmentResponse> {
    return toShipmentResponse(
      await this.shipmentsService.startDelivery(dto.order_group_id, actorOf(user), dto.note, undefined, carrierChoiceOf(dto)),
    );
  }

  @Patch(':id/pickup')
  @Roles(UserRole.SHIPPING_COORDINATOR, UserRole.ADMIN)
  @ApiOperation({ summary: 'Đặt/đổi lịch hãng đến lấy hàng (chỉ lưu lịch, chưa gọi API hãng).' })
  async pickup(@Param('id') id: string, @Body() dto: SchedulePickupDto): Promise<ShipmentResponse> {
    return toShipmentResponse(await this.shipmentsService.schedulePickup(id, new Date(dto.pickup_at)));
  }

  @Post(':id/deliver')
  @Roles(UserRole.SHIPPING_COORDINATOR, UserRole.ADMIN)
  @ApiOperation({ summary: "[Giao thành công] out_for_delivery -> delivered; nhóm đơn -> delivered.", description: "Chỉ vận đơn không do hãng API quản lý (hãng bảng cước, Tiki tới lấy). photo_urls tùy chọn." })
  async deliver(@Param('id') id: string, @Body() dto: DeliverShipmentDto, @CurrentUser() user: AuthenticatedUser): Promise<ShipmentResponse> {
    return toShipmentResponse(await this.shipmentsService.markDelivered(id, dto.expected_version, actorOf(user), dto.note, undefined, dto.photo_urls));
  }

  @Post(':id/fail')
  @Roles(UserRole.SHIPPING_COORDINATOR, UserRole.ADMIN)
  @ApiOperation({ summary: '[Giao thất bại] Chọn lý do. Lần 2 hoặc "khách từ chối" -> hệ thống TỰ chuyển hoàn về kho.' })
  async fail(@Param('id') id: string, @Body() dto: FailShipmentDto, @CurrentUser() user: AuthenticatedUser): Promise<ShipmentResponse> {
    return toShipmentResponse(await this.shipmentsService.markFailed(id, dto.expected_version, dto.reason_code, actorOf(user), dto.note, dto.reschedule_at, dto.photo_urls));
  }

  @Post(':id/retry')
  @Roles(UserRole.SHIPPING_COORDINATOR, UserRole.ADMIN)
  @ApiOperation({ summary: '[Giao lại] delivery_failed -> out_for_delivery. Trước giờ cho phép (nextAttemptNotBefore) phải gửi override_reason.' })
  async retry(@Param('id') id: string, @Body() dto: RetryShipmentDto, @CurrentUser() user: AuthenticatedUser): Promise<ShipmentResponse> {
    return toShipmentResponse(await this.shipmentsService.retryDelivery(id, dto.expected_version, actorOf(user), dto.note, dto.override_reason));
  }

  // ------------------------------------------------ C4/C5 (14/10/2026) — hãng API (GHN)

  @Post(':id/carrier/book')
  @Roles(UserRole.SHIPPING_COORDINATOR, UserRole.ADMIN)
  @ApiOperation({ summary: 'Tạo (lại) vận đơn ở hãng cho các kiện CHƯA có mã hãng (gọi lại an toàn, hãng không tạo trùng).' })
  // Web cũ gọi không kèm body → giá trị mặc định.
  async carrierBook(@Param('id') id: string, @Body() dto: BookCarrierDto = new BookCarrierDto()): Promise<ShipmentResponse> {
    return toShipmentResponse(await this.shipmentsService.bookCarrierParcels(id, dto.pickup_shift_id));
  }

  @Post(':id/carrier/pickup-shift')
  @Roles(UserRole.SHIPPING_COORDINATOR, UserRole.ADMIN)
  @ApiOperation({ summary: 'AOFP-771 — đổi ca hãng tới lấy cho mọi kiện đã đặt (giữ mã vận đơn). Chỉ khi vận đơn còn chờ hãng lấy.' })
  async changePickupShift(@Param('id') id: string, @Body() dto: ChangePickupShiftDto, @CurrentUser() user: AuthenticatedUser): Promise<ShipmentResponse> {
    return toShipmentResponse(await this.shipmentsService.changePickupShift(id, dto.pickup_shift_id, actorOf(user)));
  }

  @Put(':id/parcels/:parcelNo/compensation')
  @Roles(UserRole.STORE_OWNER, UserRole.ADMIN)
  @ApiOperation({ summary: '[Admin, Chủ cửa hàng] Ghi tiền hãng bồi thường thực nhận cho kiện đã xác nhận mất / hỏng; `amount_vnd: null` = bỏ số đã nhập. Tính vào ngày xác nhận mất.' })
  async setCompensation(
    @Param('id') id: string, @Param('parcelNo', ParseIntPipe) parcelNo: number, @Body() dto: SetCompensationDto, @CurrentUser() user: AuthenticatedUser,
  ): Promise<Record<string, unknown>> {
    const shipment = await this.lostParcels.setCompensation(id, parcelNo, dto.amount_vnd, dto.note?.trim() ? dto.note.trim() : null, actorOf(user));
    const parcel = (shipment.carrier_parcels ?? []).find((p) => p.parcel_no === parcelNo);
    if (!parcel) throw new NotFoundException('Không tìm thấy kiện.');
    const [context, codes] = await Promise.all([this.lostParcels.contextOf([{ shipment, parcel }]), this.groups.getGroupCodes([shipment.order_group_id])]);
    return toLostParcelResponse(shipment, parcel, context, codes.get(String(shipment.order_group_id)) ?? null);
  }

  @Post(':id/parcels/:parcelNo/confirm-lost')
  @Roles(UserRole.SHIPPING_COORDINATOR, UserRole.ADMIN)
  @ApiOperation({ summary: 'Xác nhận hãng đã làm mất / hỏng một kiện (chỉ khi hãng đã báo). Báo Chủ cửa hàng và hỏi khách có muốn gửi lại không.' })
  async confirmLost(
    @Param('id') id: string, @Param('parcelNo', ParseIntPipe) parcelNo: number, @Body() dto: ConfirmLostDto, @CurrentUser() user: AuthenticatedUser,
  ): Promise<ShipmentResponse> {
    return toShipmentResponse(await this.lostParcels.confirm(id, parcelNo, dto.note.trim(), actorOf(user)));
  }

  @Post('lost/:lossId/answer')
  @Roles(UserRole.SHIPPING_COORDINATOR, UserRole.ADMIN)
  @ApiOperation({ summary: 'Ghi câu trả lời của khách về phần hàng bị mất (khi khách trả lời qua điện thoại thay vì trên website).' })
  async answerLost(@Param('lossId') lossId: string, @Body() dto: AnswerLostDto, @CurrentUser() user: AuthenticatedUser): Promise<ShipmentResponse> {
    return toShipmentResponse(await this.lostParcels.decide(lossId, dto.decision, actorOf(user)));
  }

  @Patch(':id/to-location')
  @Roles(UserRole.SHIPPING_COORDINATOR, UserRole.ADMIN)
  @ApiOperation({ summary: 'Sửa địa chỉ gửi hãng (số nhà / phường / tỉnh / SĐT) khi hãng báo sai địa chỉ, rồi tự tạo lại ở hãng. Chỉ khi còn kiện chưa có mã hãng.' })
  async toLocation(@Param('id') id: string, @Body() dto: UpdateToLocationDto): Promise<ShipmentResponse> {
    return toShipmentResponse(await this.shipmentsService.updateToLocation(id, toLocationOf(dto) ?? {}, dto.pickup_shift_id));
  }

  @Get(':id/carrier/label')
  // AOFP-518 — Điều phối tạo vận đơn rồi in nhãn luôn; Đóng gói vẫn in lại được (cùng quyền với GET /documents/shipping-label/:groupId).
  @Roles(UserRole.PACKAGING_STAFF, UserRole.SHIPPING_COORDINATOR, UserRole.ADMIN)
  @ApiOperation({ summary: 'Link in nhãn của hãng (GHN A5, sống ~30 phút) cho mọi kiện đã có mã hãng.' })
  async carrierLabel(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser): Promise<{ url: string; expiresAt: Date; carrierOrderCodes: string[] }> {
    if (user.role === UserRole.PACKAGING_STAFF) {
      await this.groups.assertPackerAccess((await this.shipmentsService.getShipment(id)).order_group_id.toString(), user);
    }
    return this.shipmentsService.getCarrierLabel(id);
  }

  @Post(':id/carrier/cancel')
  @Roles(UserRole.SHIPPING_COORDINATOR, UserRole.ADMIN)
  @ApiOperation({ summary: 'Huỷ vận đơn ở hãng (chỉ khi "chờ lấy hàng"). Vận đơn -> cancelled, nhóm đơn -> packed để tạo lại.' })
  async carrierCancel(@Param('id') id: string, @Body() dto: CancelCarrierDto, @CurrentUser() user: AuthenticatedUser): Promise<ShipmentResponse> {
    return toShipmentResponse(await this.shipmentsService.cancelCarrier(id, actorOf(user), dto.reason_code, dto.note));
  }

  @Post(':id/carrier/sync')
  @Roles(UserRole.SHIPPING_COORDINATOR, UserRole.ADMIN)
  @ApiOperation({ summary: 'Đồng bộ trạng thái từ hãng (Order Info) — dự phòng khi mất webhook.' })
  async carrierSync(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser): Promise<ShipmentResponse> {
    return toShipmentResponse(await this.shipmentsService.syncCarrier(id, actorOf(user)));
  }

  @Post(':id/carrier/simulate')
  @Roles(UserRole.SHIPPING_COORDINATOR, UserRole.ADMIN)
  @ApiOperation({
    summary:
      'Mô phỏng sự kiện của hãng (VD picked, delivering, delivered, delivery_fail, returning, returned). Dựng đúng payload webhook GHN và đi CÙNG hàm xử lý webhook. Chỉ đổi dữ liệu OptiPack, không đổi gì bên GHN. Bật bằng CARRIER_MANUAL_STATUS_ENABLED=true.',
  })
  async carrierSimulate(
    @Param('id') id: string,
    @Body() dto: SimulateCarrierStatusDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<ShipmentResponse> {
    return toShipmentResponse(await this.shipmentsService.simulateCarrierStatus(id, dto.status, actorOf(user), dto.reason_code, dto.reason, dto.order_code));
  }

  @Post(':id/receive-return')
  @Roles(UserRole.WAREHOUSE_STAFF, UserRole.ADMIN)
  @ApiOperation({ summary: '[Kho nhận hàng hoàn] returning_to_warehouse -> returned_to_warehouse; nhóm đơn -> returned.' })
  async receiveReturn(@Param('id') id: string, @Body() dto: ShipmentActionDto, @CurrentUser() user: AuthenticatedUser): Promise<ShipmentResponse> {
    return toShipmentResponse(await this.shipmentsService.receiveReturn(id, dto.expected_version, actorOf(user), dto.note));
  }
}
