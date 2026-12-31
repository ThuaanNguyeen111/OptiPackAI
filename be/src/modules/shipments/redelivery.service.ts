import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { AppException } from '../../common/exceptions/app-exception';
import { UserRole } from '../../common/enums/user-role.enum';
import { mapWithConcurrency } from '../../common/utils/concurrency.util';
import { isStorefrontPlatform } from '../marketplace-integration/enums/platform.enum';
import { MarketplaceStatusOutbox, MarketplaceStatusOutboxDocument } from '../marketplace-writeback/schemas/status-outbox.schema';
import { enqueueStatusPush } from '../marketplace-writeback/status-outbox.util';
import { NotificationType } from '../notifications/enums/notification-type.enum';
import { NotificationsService } from '../notifications/notifications.service';
import { OrderGroupsService } from '../order-groups/order-groups.service';
import { OrderGroup, OrderGroupDocument } from '../order-groups/schemas/order-group.schema';
import { StockReservationService } from '../order-groups/stock-reservation.service';
import { OrderStatus } from '../orders/enums/order-status.enum';
import { Order, OrderDocument } from '../orders/schemas/order.schema';
import { LiveCarrierService } from '../shipping/live-carrier.service';
import { ShippingService } from '../shipping/shipping.service';
import { carrierParcelHasOrder, carrierParcelOrderIds } from './carrier-status.util';
import { DELIVERY_FAILURE_REASON_LABELS, DeliveryFailureReason } from './enums/delivery-failure-reason.enum';
import { ReturnStatus } from './enums/return.enums';
import { ShipmentEventType } from './enums/shipment-event-type.enum';
import { ShipmentStatus } from './enums/shipment-status.enum';
import { shipmentStatusWithoutLost } from './lost-parcel.util';
import { parcelAwaitingHandover } from './pickup-handover.util';
import { collectTotal, groupOutcomeOf, shareOfCod, type FeePayer } from './redelivery.util';
import { RETURN_ERROR_CODES } from './returns.errors';
import { ReturnsService } from './returns.service';
import { ReturnRequest, type ReturnRequestDocument } from './schemas/return-request.schema';
import { Shipment, type CarrierParcel, type CarrierToLocation, type ShipmentDocument } from './schemas/shipment.schema';
import { carrierClientCode, ShipmentsService, type ShipmentActor } from './shipments.service';

const DAY_MS = 24 * 60 * 60 * 1000;
/** Kiện nằm kho quá số ngày này thì nhắc một lần. */
export const WAITING_REMINDER_DAYS = 3;

export interface FailedTripView {
  no: number;
  at: Date | null;
  code: DeliveryFailureReason;
  reason: string;
  /** Mã hãng của chuyến đó. */
  shipCode: string | null;
  /** Phí lượt giao kế tiếp và ai trả; null = chưa chốt. */
  feeVnd: number | null;
  payer: FeePayer | null;
}

/** Kiện của một phiếu giao thất bại, đủ để gọi khách và tính tiền. */
export interface ReturnedParcelView {
  code: string | null;
  parcelNo: number;
  parcelCount: number;
  receivedAt: Date | null;
  waitingDays: number;
  recipient: string;
  phone: string;
  street: string;
  ward: string;
  province: string;
  /** Phần tiền đơn shipper thu ở kiện này: tiền hàng và phí giao lúc đặt. */
  goodsVnd: number;
  shipVnd: number;
  redeliverFeeVnd: number;
  trips: FailedTripView[];
  carrierCode: string | null;
  /** Kiện khác của vận đơn còn chờ hãng tới lấy: giao lại thì đi chung ca, không chọn ca riêng. */
  sharesPickup: boolean;
}

export interface RedeliverInput {
  expectedVersion: number;
  reason: DeliveryFailureReason;
  customerAgreed: boolean;
  /** Số tiền thu khách đang hiện trên màn; khác số máy chủ tính thì bắt xem lại. */
  expectedTotal: number;
  toLocation?: { street: string; wardName: string; provinceName: string; phone: string };
  pickupShiftId?: number;
  deliveryNote?: string;
}

interface OrderShare {
  order: OrderDocument;
  items: { sku: string; quantity: number }[];
  amount: number;
}

interface ParcelContext {
  shipment: ShipmentDocument;
  parcel: CarrierParcel;
  shares: OrderShare[];
  goodsVnd: number;
  shareVnd: number;
  feeVnd: number;
  extraVnd: number;
}

/**
 * 31/12/2026 — kiện giao thất bại đã về kho, còn nguyên. Chủ cửa hàng hoặc Admin chọn:
 *  - giao lại nguyên kiện: chuyến mới ở hãng, cùng vận đơn, không lấy hàng và đóng gói lại;
 *  - nhập lại kho: kho mở kiện, kiểm từng món như trước; sau đó còn tạo được đơn mới cho khách.
 */
@Injectable()
export class RedeliveryService {
  private readonly logger = new Logger(RedeliveryService.name);

  constructor(
    @InjectModel(Shipment.name) private readonly shipmentModel: Model<ShipmentDocument>,
    @InjectModel(ReturnRequest.name) private readonly returnModel: Model<ReturnRequestDocument>,
    @InjectModel(Order.name) private readonly orderModel: Model<OrderDocument>,
    @InjectModel(OrderGroup.name) private readonly orderGroupModel: Model<OrderGroupDocument>,
    @InjectModel(MarketplaceStatusOutbox.name) private readonly statusOutboxModel: Model<MarketplaceStatusOutboxDocument>,
    private readonly shipments: ShipmentsService,
    private readonly returns: ReturnsService,
    private readonly groups: OrderGroupsService,
    private readonly shipping: ShippingService,
    private readonly live: LiveCarrierService,
    private readonly stock: StockReservationService,
    private readonly notifications: NotificationsService,
  ) {}

  // ------------------------------------------------------------ xem

  /** Kiện của từng phiếu; phiếu loại khác (khách trả hàng, phiếu cũ) không có trong kết quả. */
  async parcelsOf(rows: readonly ReturnRequestDocument[]): Promise<Map<string, ReturnedParcelView>> {
    const mine = rows.filter((r) => r.trip && r.parcel_no && r.shipment_id);
    if (mine.length === 0) return new Map();
    const siblings = await this.returnModel
      .find({ shipment_id: { $in: mine.map((r) => r.shipment_id) }, trip: { $ne: null } })
      .select('shipment_id parcel_no trip')
      .lean();
    const views = await mapWithConcurrency([...mine], 5, async (rma): Promise<[string, ReturnedParcelView] | null> => {
      try {
        return [rma._id.toString(), await this.viewOf(rma, siblings)];
      } catch (error) {
        this.logger.warn(`Không đọc được kiện của phiếu ${rma.rma_code}: ${error instanceof Error ? error.message : String(error)}`);
        return null;
      }
    });
    return new Map(views.filter((v): v is [string, ReturnedParcelView] => v !== null));
  }

  private async viewOf(rma: ReturnRequestDocument, siblings: readonly Pick<ReturnRequest, 'shipment_id' | 'parcel_no' | 'trip'>[]): Promise<ReturnedParcelView> {
    const ctx = await this.contextOf(rma);
    const first = ctx.shares[0]?.order;
    const recipient = first ? (await this.live.previewRecipients([first]))[0] : undefined;
    const to = ctx.parcel.to_location ?? ctx.shipment.to_location ?? null;
    const ward = to?.ward_name ?? recipient?.wardName ?? '';
    // Website ghép sẵn phường vào số nhà. Bỏ ra để đổi phường thì phường cũ không còn sót lại.
    const street = (to?.street ?? recipient?.street ?? '').split(',').map((s) => s.trim()).filter((s) => s && s.toLowerCase() !== ward.trim().toLowerCase()).join(', ');
    const receivedAt = rma.created_at ?? null;
    const until = rma.status === ReturnStatus.WAITING_DECISION ? Date.now() : (rma.decided_at?.getTime() ?? Date.now());
    const trips = siblings
      .filter((s) => String(s.shipment_id) === String(rma.shipment_id) && s.parcel_no === rma.parcel_no && s.trip && s.trip.no <= (rma.trip?.no ?? 1))
      .flatMap((s) => (s.trip ? [s.trip] : []))
      .sort((a, b) => a.no - b.no);
    return {
      code: rma.trip?.carrier_order_code ?? null,
      parcelNo: ctx.parcel.parcel_no,
      parcelCount: (ctx.shipment.carrier_parcels ?? []).length,
      receivedAt,
      waitingDays: receivedAt ? Math.max(0, Math.floor((until - receivedAt.getTime()) / DAY_MS)) : 0,
      recipient: recipient?.name ?? '',
      phone: to?.phone ?? recipient?.phone ?? '',
      street,
      ward,
      province: to?.province_name ?? recipient?.provinceName ?? '',
      goodsVnd: Math.min(ctx.goodsVnd, ctx.shareVnd),
      shipVnd: Math.max(0, ctx.shareVnd - ctx.goodsVnd),
      redeliverFeeVnd: ctx.feeVnd,
      trips: trips.map((t) => ({
        no: t.no,
        at: t.failed_at,
        code: t.reason_code,
        reason: DELIVERY_FAILURE_REASON_LABELS[t.reason_code],
        shipCode: t.carrier_order_code,
        feeVnd: t.fee_vnd,
        payer: t.payer,
      })),
      carrierCode: ctx.shipment.carrier_code ?? null,
      sharesPickup: (ctx.shipment.carrier_parcels ?? []).some((p) => p.parcel_no !== ctx.parcel.parcel_no && parcelAwaitingHandover(p)),
    };
  }

  /** Phiếu đã nhập kho xong và chưa khép: tạo được đơn mới không, đã tạo chưa. */
  async newOrderOf(rma: ReturnRequestDocument): Promise<{ code: string | null; inStock: boolean } | null> {
    if (!rma.trip || rma.outcome !== 'restocked' || rma.status !== ReturnStatus.CLOSED || rma.renew_status === 'declined') return null;
    if (rma.renew_status === 'created') return { code: (rma.renew_order_codes ?? []).join(', ') || null, inStock: true };
    return { code: null, inStock: await this.inStock((await this.contextOf(rma)).shares) };
  }

  // ------------------------------------------------------------ giao lại

  async redeliver(id: string, input: RedeliverInput, actor: ShipmentActor): Promise<{ rma: ReturnRequestDocument; bookingError: string | null }> {
    const rma = await this.waiting(id);
    const { shipment, parcel, shareVnd, feeVnd, extraVnd } = await this.contextOf(rma);
    const trip = rma.trip;
    if (parcel.back_state !== 'waiting' || !trip) this.fail(RETURN_ERROR_CODES.PARCEL_NOT_WAITING, 'Kiện này không còn chờ quyết định — tải lại rồi xem lại.');
    const { payer, addedVnd, totalVnd } = collectTotal({ shareVnd, extraVnd, feeVnd, reason: input.reason });
    if (totalVnd !== input.expectedTotal) {
      this.fail(RETURN_ERROR_CODES.REDELIVER_TOTAL_CHANGED, `Số tiền thu của khách vừa đổi thành ${totalVnd.toLocaleString('vi-VN')} ₫ — kiểm lại rồi báo khách.`, { totalVnd });
    }
    if (payer === 'customer' && addedVnd > 0 && !input.customerAgreed) {
      this.fail(RETURN_ERROR_CODES.CUSTOMER_NOT_AGREED, 'Gọi khách báo số tiền mới trước khi giao lại.');
    }
    if (input.reason === DeliveryFailureReason.WRONG_ADDRESS && !input.toLocation) {
      this.fail(RETURN_ERROR_CODES.ADDRESS_REQUIRED, 'Địa chỉ này hãng đã giao không tới. Hỏi khách rồi sửa lại.');
    }
    // Kiện khác còn chờ hãng tới lấy thì mọi kiện chung ca, giữ nguyên ca đang hẹn.
    const others = (shipment.carrier_parcels ?? []).filter((p) => p.parcel_no !== parcel.parcel_no);
    const keepShift = others.some(parcelAwaitingHandover);
    const shift = keepShift ? null : await this.shipments.resolvePickShift(shipment.carrier_code ?? '', input.pickupShiftId);

    const at = new Date();
    const round = (shipment.booking_round ?? 1) + 1;
    const toLocation: CarrierToLocation | null = input.toLocation
      ? { street: input.toLocation.street, ward_name: input.toLocation.wardName, province_name: input.toLocation.provinceName, phone: input.toLocation.phone }
      : (parcel.to_location ?? null);
    const next: Partial<CarrierParcel> = {
      previous: {
        carrier_order_code: parcel.carrier_order_code ?? null,
        client_order_code: parcel.client_order_code,
        fee: parcel.fee ?? null,
        cod_amount: parcel.cod_amount ?? 0,
        extra_fee_vnd: parcel.extra_fee_vnd ?? 0,
        last_failure_reason: parcel.last_failure_reason ?? null,
        last_failed_at: parcel.last_failed_at ?? null,
        to_location: parcel.to_location ?? null,
      },
      back_state: null,
      trip_no: (parcel.trip_no ?? 1) + 1,
      client_order_code: carrierClientCode(shipment.shipment_code, round, parcel.parcel_no),
      carrier_order_code: null,
      carrier_status: null,
      carrier_status_at: null,
      sort_code: null,
      booking_error: null,
      expected_delivery_at: null,
      past_fee_vnd: (parcel.past_fee_vnd ?? 0) + (parcel.fee?.total ?? 0),
      fee: null,
      cod_amount: totalVnd,
      extra_fee_vnd: extraVnd + addedVnd,
      last_failure_reason: null,
      last_failed_at: null,
      to_location: toLocation,
      delivery_note: input.deliveryNote ?? null,
      handed_over_at: null,
      handed_over_by: null,
      handover_missing_reason: null,
    };
    const status = shipmentStatusWithoutLost(
      [...others, { ...pickState(parcel), carrier_status: null, back_state: null }],
    ) ?? ShipmentStatus.AWAITING_PICKUP;
    const updated = await this.shipments.runInTransaction(async (session) => {
      await this.returns.settleWaitingDecision(rma, input.expectedVersion, 'redelivered', {
        decided_by: actor.userId,
        decision_note: `Giao lại lần ${String(trip.no + 1)}, shipper thu ${totalVnd.toLocaleString('vi-VN')} ₫`,
        trip: Object.assign(plainTrip(trip), { reason_code: input.reason, fee_vnd: feeVnd, payer }),
      }, session);
      const doc = await this.shipmentModel.findOneAndUpdate(
        { _id: shipment._id, __v: shipment.__v },
        {
          $set: {
            status,
            booking_round: round,
            attempt_count: 1,
            last_failure_reason: null,
            returned_at: null,
            carrier_returned_at: null,
            picked_up_at: null,
            is_overdue: false,
            due_at: null,
            carrier_booking_error: null,
            carrier_incident: null,
            pickup_missed_at: null,
            handover_unconfirmed_at: null,
            ...(keepShift ? {} : { pickup_shift: shift, pickup_at: shift?.from ?? null }),
            ...(others.length === 0 ? { tracking_code: shipment.shipment_code, carrier_status: null } : {}),
            ...Object.fromEntries(Object.entries(next).map(([k, v]) => [`carrier_parcels.$[p].${k}`, v])),
          },
          $inc: { __v: 1 },
        },
        { returnDocument: 'after', arrayFilters: [{ 'p.parcel_no': parcel.parcel_no }], session },
      );
      if (!doc) this.shipments.throwConflict(shipment._id.toString(), shipment.__v);
      await this.shipments.writeEvent(doc, shipment.status, {
        to: status,
        eventType: ShipmentEventType.REDELIVERY_CREATED,
        actor,
        note: `Giao lại nguyên kiện ${String(parcel.parcel_no)}, lần ${String(trip.no + 1)} (${DELIVERY_FAILURE_REASON_LABELS[input.reason]}). `
          + `${payer === 'customer' ? 'Khách' : 'Shop'} trả phí giao lại ${feeVnd.toLocaleString('vi-VN')} ₫, shipper thu ${totalVnd.toLocaleString('vi-VN')} ₫.`,
      }, session, { skipWriteback: true });
      await this.shipments.pushRedelivery(doc, parcel.parcel_no, 'shipped', at, session, totalVnd);
      return doc;
    });
    // Gọi hãng NGOÀI transaction. Hãng lỗi thì vận đơn vẫn có, Điều phối bấm tạo lại ở trang Giao hàng.
    let bookingError: string | null;
    try {
      const booked = await this.shipments.bookCarrierParcels(updated._id.toString(), keepShift ? input.pickupShiftId : undefined, shift ?? undefined);
      bookingError = (booked.carrier_parcels ?? []).find((p) => p.parcel_no === parcel.parcel_no)?.booking_error ?? null;
    } catch (error) {
      bookingError = error instanceof Error ? error.message : String(error);
      this.logger.error(`Giao lại ${shipment.shipment_code}: đặt hãng lỗi.`, error);
    }
    return { rma: await this.returns.get(id), bookingError };
  }

  // ------------------------------------------------------------ nhập lại kho

  /** Không giao lại nữa: phiếu chuyển kho kiểm, phần này của đơn coi như đã quay về shop. */
  async restock(id: string, expectedVersion: number, actor: ShipmentActor, note?: string): Promise<ReturnRequestDocument> {
    const rma = await this.waiting(id);
    const { shipment, parcel, shares } = await this.contextOf(rma);
    if (parcel.back_state !== 'waiting') this.fail(RETURN_ERROR_CODES.PARCEL_NOT_WAITING, 'Kiện này không còn chờ quyết định — tải lại rồi xem lại.');
    const at = new Date();
    const reason = rma.trip ? DELIVERY_FAILURE_REASON_LABELS[rma.trip.reason_code] : null;
    return this.shipments.runInTransaction(async (session) => {
      const settled = await this.returns.settleWaitingDecision(rma, expectedVersion, 'restocked', { decided_by: actor.userId, decision_note: note ?? null }, session);
      const outcome = groupOutcomeOf((shipment.carrier_parcels ?? []).map((p) => (p.parcel_no === parcel.parcel_no ? { ...pickState(p), back_state: 'restock' as const } : p)));
      const deliveredAt = Math.max(0, ...(shipment.carrier_parcels ?? []).filter((p) => p.carrier_status === 'delivered').map((p) => p.carrier_status_at?.getTime() ?? 0));
      const doc = await this.shipmentModel.findOneAndUpdate(
        { _id: shipment._id, __v: shipment.__v },
        {
          $set: {
            'carrier_parcels.$[p].back_state': 'restock',
            ...(outcome && !shipment.delivered_at && deliveredAt > 0 ? { delivered_at: new Date(deliveredAt) } : {}),
          },
          $inc: { __v: 1 },
        },
        { returnDocument: 'after', arrayFilters: [{ 'p.parcel_no': parcel.parcel_no }], session },
      );
      if (!doc) this.shipments.throwConflict(shipment._id.toString(), shipment.__v);
      await this.shipments.writeEvent(doc, doc.status, {
        to: doc.status,
        eventType: ShipmentEventType.RESTOCK_CHOSEN,
        actor,
        note: `Kiện ${String(parcel.parcel_no)} không giao lại, chuyển kho kiểm hàng${note ? `. ${note}` : ''}`,
      }, session, { skipWriteback: true });
      if (doc.status === ShipmentStatus.RETURNED_TO_WAREHOUSE) await this.shipments.moveGroupForCarrier(doc, ShipmentStatus.RETURNED_TO_WAREHOUSE, session);
      for (const { order, amount } of shares) {
        // Phần này khách không trả tiền: bớt khỏi doanh thu nếu phần còn lại của đơn đã giao.
        await this.orderModel.updateOne({ _id: order._id }, { $inc: { lost_amount: amount } }, { session });
        await this.shipments.enqueueOrderPush(doc, { orderId: order._id, status: 'returned' }, at, reason, session);
      }
      return settled;
    });
  }

  // ------------------------------------------------------------ đơn mới sau khi nhập kho

  /**
   * Khách đổi ý muốn mua lại: đơn mới đúng các món của kiện, giá cũ, đi qua lấy hàng và đóng gói
   * như đơn thường. Với khách vẫn là đơn cũ, mọi mốc giao hàng báo về đơn gốc trên website.
   */
  async renew(id: string, input: { expectedVersion: number; customerAgreed: boolean; expectedTotal: number }, actor: ShipmentActor): Promise<ReturnRequestDocument> {
    const rma = await this.renewable(id);
    const { shipment, parcel, shares, shareVnd, feeVnd, extraVnd } = await this.contextOf(rma);
    const trip = rma.trip;
    if (!trip) this.fail(RETURN_ERROR_CODES.RENEW_NOT_ALLOWED, 'Phiếu này không tạo đơn mới được.');
    const { payer, addedVnd, totalVnd } = collectTotal({ shareVnd, extraVnd, feeVnd, reason: trip.reason_code });
    if (totalVnd !== input.expectedTotal) {
      this.fail(RETURN_ERROR_CODES.REDELIVER_TOTAL_CHANGED, `Số tiền thu của khách vừa đổi thành ${totalVnd.toLocaleString('vi-VN')} ₫ — kiểm lại rồi báo khách.`, { totalVnd });
    }
    if (!input.customerAgreed) this.fail(RETURN_ERROR_CODES.CUSTOMER_NOT_AGREED, 'Gọi khách báo số tiền trước khi tạo đơn mới.');
    if (!(await this.inStock(shares))) this.fail(RETURN_ERROR_CODES.RENEW_OUT_OF_STOCK, 'Kho không còn đủ hàng nên chưa tạo được đơn mới.');

    const fees = extraVnd + addedVnd;
    const codes = shares.map((_, i) => `GL-${rma.rma_code}${i > 0 ? `-${String(i + 1)}` : ''}`);
    const at = new Date();
    // Giữ phiếu trước: hai người cùng bấm thì chỉ một người tạo được đơn.
    const claimed = await this.shipments.runInTransaction(async (session) => {
      const doc = await this.returnModel.findOneAndUpdate(
        { _id: rma._id, __v: input.expectedVersion, renew_status: null },
        { $set: { renew_status: 'created', renew_order_codes: codes, 'trip.fee_vnd': feeVnd, 'trip.payer': payer }, $inc: { __v: 1 } },
        { returnDocument: 'after', session },
      );
      if (!doc) this.fail(RETURN_ERROR_CODES.STATE_CONFLICT, 'Phiếu vừa được người khác thay đổi — tải lại rồi thử lại.');
      await this.shipmentModel.updateOne(
        { _id: shipment._id },
        { $set: { 'carrier_parcels.$[p].renewed_at': at }, $inc: { __v: 1 } },
        { arrayFilters: [{ 'p.parcel_no': parcel.parcel_no }], session },
      );
      for (const [i, { order, amount }] of shares.entries()) {
        const extra = i === 0 ? fees : 0;
        await enqueueStatusPush(this.statusOutboxModel, {
          orderGroupId: shipment.order_group_id,
          orderId: order.resend_root_order_id ?? order._id,
          status: 'processing',
          eventTime: at,
          discriminator: `renew.${rma.rma_code}`,
          redelivery: { parcel_no: parcel.parcel_no, trip_no: (parcel.trip_no ?? 1) + 1, extra_fee: extra, collect_amount: amount + extra },
        }, session);
      }
      return doc;
    });
    await this.finishRenew(claimed, fees);
    this.logger.log(`Phiếu ${rma.rma_code}: tạo đơn mới ${codes.join(', ')} (người thao tác ${actor.userId}).`);
    return this.returns.get(id);
  }

  /** Tạo đơn và nhóm cho phiếu đã giữ. Chạy lại an toàn: mã đơn cố định theo phiếu. */
  private async finishRenew(rma: ReturnRequestDocument, fees: number): Promise<void> {
    const { shares } = await this.contextOf(rma);
    let group: OrderGroupDocument | null = null;
    for (const [i, share] of shares.entries()) {
      const source = share.order;
      const code = rma.renew_order_codes?.[i];
      if (!code) continue;
      const extra = i === 0 ? fees : 0;
      const known = await this.orderModel.findOne({ platform: source.platform, shop_id: source.shop_id, platform_order_id: code });
      const order: OrderDocument = known ?? (await this.orderModel.create({
        marketplace_shop: source.marketplace_shop,
        platform: source.platform,
        shop_id: source.shop_id,
        platform_order_id: code,
        platform_order_number: code,
        status: OrderStatus.PENDING,
        raw_statuses: ['renew'],
        recipient: source.recipient,
        consolidation_key: `renew:${rma._id.toString()}`, // chỉ các đơn của chính kiện này đi chung
        // Hai đơn từng chung một kiện thì vẫn chung nhóm, đóng chung một kiện như trước.
        ...(group ? { consolidated_group_id: group._id, is_consolidated: true } : {}),
        items: share.items.map((it, n) => {
          const line = source.items.find((s) => s.sku === it.sku);
          return {
            platform_order_item_id: `${code}-${String(n + 1)}`,
            sku: it.sku,
            name: line?.name ?? it.sku,
            ...(line?.variation ? { variation: line.variation } : {}),
            quantity: it.quantity,
            unit_price: line?.unit_price ?? 0,
            status: OrderStatus.PENDING,
          };
        }),
        total_amount: share.amount + extra,
        redelivery_fee_amount: extra,
        redelivery_parcel_no: rma.parcel_no ?? 1,
        payment_method: source.payment_method ?? null,
        currency: source.currency,
        synced_at: new Date(),
        origin: 'replacement',
        resend_root_order_id: source.resend_root_order_id ?? source._id,
        ...(source.is_demo ? { is_demo: true } : {}),
      }));
      group = await this.groups.getOrCreateGroupForOrder(order);
    }
    if (!group) return;
    await this.orderGroupModel.updateOne({ _id: group._id }, { $set: { origin: 'replacement' } });
    await this.returnModel.updateOne({ _id: rma._id }, { $set: { renew_group_id: group._id } });
  }

  /** Kho không còn hàng: khép phần này, báo khách. Khách chưa trả tiền nên không phải hoàn. */
  async declineRenew(id: string, expectedVersion: number, actor: ShipmentActor): Promise<ReturnRequestDocument> {
    const rma = await this.renewable(id);
    const { shipment, shares } = await this.contextOf(rma);
    return this.shipments.runInTransaction(async (session) => {
      const doc = await this.returnModel.findOneAndUpdate(
        { _id: rma._id, __v: expectedVersion, renew_status: null },
        { $set: { renew_status: 'declined', decision_note: 'Kho không còn hàng để gửi lại, đã báo khách' }, $inc: { __v: 1 } },
        { returnDocument: 'after', session },
      );
      if (!doc) this.fail(RETURN_ERROR_CODES.STATE_CONFLICT, 'Phiếu vừa được người khác thay đổi — tải lại rồi thử lại.');
      for (const { order } of shares) {
        if (!isStorefrontPlatform(order.platform)) continue;
        await enqueueStatusPush(this.statusOutboxModel, {
          orderGroupId: shipment.order_group_id,
          orderId: order.resend_root_order_id ?? order._id,
          status: 'canceled_by_seller',
          reason: 'Hàng giao không tới đã quay về shop và shop không còn đủ hàng để gửi lại',
          discriminator: `renew.${rma.rma_code}`,
        }, session);
      }
      this.logger.log(`Phiếu ${rma.rma_code}: hủy phần hàng, không gửi lại (người thao tác ${actor.userId}).`);
      return doc;
    });
  }

  // ------------------------------------------------------------ việc chạy nền

  /** Nhắc kiện nằm kho quá lâu (mỗi phiếu một lần) và tạo nốt đơn mới nếu lần trước dở dang. */
  async runPending(now = new Date()): Promise<number> {
    let handled = 0;
    const stuck = await this.returnModel.find({ renew_status: 'created', renew_group_id: null }).limit(20);
    for (const rma of stuck) {
      try {
        const { extraVnd, feeVnd } = await this.contextOf(rma);
        await this.finishRenew(rma, extraVnd + (rma.trip?.payer === 'customer' ? (rma.trip.fee_vnd ?? feeVnd) : 0));
        handled += 1;
      } catch (error) {
        this.logger.error(`Phiếu ${rma.rma_code}: tạo đơn mới chưa xong — lượt sau thử lại.`, error);
      }
    }
    const old = await this.returnModel
      .find({ status: ReturnStatus.WAITING_DECISION, waiting_reminded_at: null, created_at: { $lte: new Date(now.getTime() - WAITING_REMINDER_DAYS * DAY_MS) } })
      .limit(50);
    for (const rma of old) {
      const claimed = await this.returnModel.updateOne({ _id: rma._id, waiting_reminded_at: null }, { $set: { waiting_reminded_at: now } });
      if (claimed.modifiedCount === 0) continue;
      handled += 1;
      for (const role of [UserRole.STORE_OWNER, UserRole.ADMIN]) {
        await this.notifications.notify({
          recipientRole: role, type: NotificationType.PARCEL_WAITING_DECISION, severity: 'warning',
          title: `Kiện ${rma.trip?.carrier_order_code ?? rma.rma_code} đã chờ ${String(WAITING_REMINDER_DAYS)} ngày ở kho`,
          message: `Chưa chọn giao lại hay nhập kho. Gọi khách rồi xử lý ở phiếu ${rma.rma_code}.`,
          relatedEntityType: 'return_request', relatedEntityId: rma._id.toString(),
        }).catch((error: unknown) => { this.logger.warn('Gửi nhắc kiện chờ quyết định thất bại.', error); });
      }
    }
    return handled;
  }

  // ------------------------------------------------------------ nội bộ

  private async waiting(id: string): Promise<ReturnRequestDocument> {
    const rma = await this.returns.get(id);
    if (rma.status !== ReturnStatus.WAITING_DECISION) {
      this.fail(RETURN_ERROR_CODES.PARCEL_NOT_WAITING, 'Phiếu này không còn chờ quyết định — tải lại rồi xem lại.', { status: rma.status });
    }
    return rma;
  }

  private async renewable(id: string): Promise<ReturnRequestDocument> {
    const rma = await this.returns.get(id);
    if (!rma.trip || rma.outcome !== 'restocked' || rma.status !== ReturnStatus.CLOSED || rma.renew_status) {
      this.fail(RETURN_ERROR_CODES.RENEW_NOT_ALLOWED, rma.renew_status ? 'Phiếu này đã được xử lý rồi.' : 'Kho kiểm xong hàng mới tạo được đơn mới.', { status: rma.status });
    }
    return rma;
  }

  /** Kiện, hàng, tiền của phiếu. Tiền chia theo kiện như lúc đặt hãng, bỏ phí các lần giao lại. */
  private async contextOf(rma: ReturnRequestDocument): Promise<ParcelContext> {
    const shipment = rma.shipment_id ? await this.shipmentModel.findById(rma.shipment_id) : null;
    const parcels = shipment?.carrier_parcels ?? [];
    const index = parcels.findIndex((p) => p.parcel_no === rma.parcel_no);
    const parcel = parcels[index];
    if (!shipment || !parcel) this.fail(RETURN_ERROR_CODES.NOT_FOUND, `Không tìm thấy kiện của phiếu ${rma.rma_code}.`);
    const inputs = new Map((await this.shipping.parcelsOfGroup(shipment.order_group_id.toString())).map((p) => [p.parcelNo ?? -1, p]));
    const [charges, orders] = await Promise.all([
      this.live.chargesFor(
        parcels.map((p) => ({
          orderId: p.order_id.toString(),
          orderIds: carrierParcelOrderIds(p).map((o) => o.toString()),
          parcelNo: p.parcel_no,
          contents: inputs.get(p.parcel_no)?.contents,
        })),
        parcels.map((p) => (p.parcel_no === rma.parcel_no ? null : shareOfCod(p))),
      ),
      this.orderModel.find({ _id: { $in: carrierParcelOrderIds(parcel) } }),
    ]);
    const charge = charges[index];
    const contents = inputs.get(parcel.parcel_no)?.contents ?? [];
    const shares = carrierParcelOrderIds(parcel).flatMap((orderId): OrderShare[] => {
      const order = orders.find((o) => o._id.equals(orderId));
      if (!order) return [];
      const mine = contents.filter((c) => c.orderId === order._id.toString());
      const items = mine.length > 0
        ? mine.map((c) => ({ sku: c.sku, quantity: c.quantity }))
        : parcels.filter((p) => carrierParcelHasOrder(p, orderId)).length === 1
          ? order.items.filter((i) => i.status !== OrderStatus.CANCELED).map((i) => ({ sku: i.sku, quantity: i.quantity }))
          : [];
      return [{ order, items, amount: charge?.codByOrder[order._id.toString()] ?? 0 }];
    });
    return {
      shipment,
      parcel,
      shares,
      goodsVnd: charge?.goodsValue ?? 0,
      shareVnd: charge?.codAmount ?? 0,
      feeVnd: await this.redeliverFee(shares, parcel),
      extraVnd: this.extraBefore(rma, parcel),
    };
  }

  /** Phí khách phải trả của các lần hỏng TRƯỚC lần ghi trên phiếu (phiếu cũ của kiện vẫn xem lại đúng số). */
  private extraBefore(rma: ReturnRequestDocument, parcel: CarrierParcel): number {
    const own = rma.outcome === 'redelivered' && rma.trip?.payer === 'customer' ? (rma.trip.fee_vnd ?? 0) : 0;
    return Math.max(0, (parcel.extra_fee_vnd ?? 0) - own);
  }

  /**
   * Phí một lượt giao lại = phí giao khách trả lúc đặt. Kiện chung nhiều đơn vẫn là một chuyến nên lấy
   * mức cao nhất, không cộng dồn. Đơn cũ được miễn phí giao thì lấy phí hãng thu cho chuyến vừa rồi.
   */
  private async redeliverFee(shares: readonly OrderShare[], parcel: CarrierParcel): Promise<number> {
    const fees = await Promise.all(shares.map(({ order }) => this.live.customerShippingOf([String(order.resend_root_order_id ?? order._id)])));
    const fee = Math.max(0, ...fees.map((f) => f ?? 0));
    return fee > 0 ? fee : (parcel.fee?.total ?? parcel.previous?.fee?.total ?? 0);
  }

  private async inStock(shares: readonly OrderShare[]): Promise<boolean> {
    const need = new Map<string, { order: OrderDocument; sku: string; quantity: number }>();
    for (const { order, items } of shares) {
      if (items.length === 0) return false;
      for (const i of items) {
        const key = `${order.platform}|${order.shop_id}|${i.sku}`;
        const known = need.get(key);
        need.set(key, { order, sku: i.sku, quantity: (known?.quantity ?? 0) + i.quantity });
      }
    }
    for (const { order, sku, quantity } of need.values()) {
      if ((await this.stock.availability(order.platform, order.shop_id, sku)).available < quantity) return false;
    }
    return need.size > 0;
  }

  private fail(code: string, message: string, details?: Record<string, unknown>): never {
    throw new AppException(code, message, code === RETURN_ERROR_CODES.NOT_FOUND ? HttpStatus.NOT_FOUND : HttpStatus.CONFLICT, details);
  }
}

/** Các trường tính trạng thái (không trải document Mongoose). */
const pickState = (p: CarrierParcel): Pick<CarrierParcel, 'parcel_no' | 'carrier_status' | 'lost_confirmed_at' | 'back_state'> => ({
  parcel_no: p.parcel_no, carrier_status: p.carrier_status, lost_confirmed_at: p.lost_confirmed_at, back_state: p.back_state,
});

const plainTrip = (t: NonNullable<ReturnRequest['trip']>): NonNullable<ReturnRequest['trip']> => ({
  no: t.no,
  carrier_order_code: t.carrier_order_code,
  reason_code: t.reason_code,
  carrier_reason_code: t.carrier_reason_code,
  failed_at: t.failed_at,
  outbound_fee_vnd: t.outbound_fee_vnd,
  fee_vnd: t.fee_vnd,
  payer: t.payer,
});
