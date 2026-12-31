import { HttpStatus, Injectable, Logger, Optional } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { ClientSession, Connection, Model, Types } from 'mongoose';
import { AppException } from '../../common/exceptions/app-exception';
import { UserRole } from '../../common/enums/user-role.enum';
import { recordActivity } from '../activity-log/activity-log.util';
import { ActivityLog, ActivityLogDocument } from '../activity-log/schemas/activity-log.schema';
import { isStorefrontPlatform } from '../marketplace-integration/enums/platform.enum';
import {
  MarketplaceStatusOutbox,
  MarketplaceStatusOutboxDocument,
} from '../marketplace-writeback/schemas/status-outbox.schema';
import { enqueueStatusPush, type AurelleWritebackStatus } from '../marketplace-writeback/status-outbox.util';
import type { NotificationEmailDetails } from '../mail/notification-email';
import { NotificationType } from '../notifications/enums/notification-type.enum';
import { NotificationsService } from '../notifications/notifications.service';
import { GroupFulfillmentStatus } from '../order-groups/enums/group-fulfillment-status.enum';
import { OrderGroupsService } from '../order-groups/order-groups.service';
import { OrderGroup, OrderGroupDocument } from '../order-groups/schemas/order-group.schema';
import { StockReservationService } from '../order-groups/stock-reservation.service';
import { OrderStatus } from '../orders/enums/order-status.enum';
import { Order, OrderDocument } from '../orders/schemas/order.schema';
import { PackingPlan, PackingPlanDocument } from '../packing/schemas/packing-plan.schema';
import { packagingCostOf } from '../packing/utils/parcels.util';
import { LiveCarrierService } from '../shipping/live-carrier.service';
import { ShippingService } from '../shipping/shipping.service';
import { codAmountOf } from '../shipping/utils/cod.util';
import { groupOutcomeOf, shareOfCod } from './redelivery.util';
import { canCarrierMove, carrierParcelHasOrder, carrierParcelOrderIds, GHN_STATUS_LABELS, mapGhnStatus } from './carrier-status.util';
import { ShipmentEventType } from './enums/shipment-event-type.enum';
import { ShipmentStatus, TERMINAL_SHIPMENT_STATUSES } from './enums/shipment-status.enum';
import {
  canConfirmLost,
  lossIdOf,
  settleOrder,
  shipmentStatusWithoutLost,
  type OrderPart,
  type SkuQuantity,
} from './lost-parcel.util';
import { CarrierParcel, ParcelLoss, Shipment, ShipmentDocument } from './schemas/shipment.schema';
import { ShipmentEvent, ShipmentEventDocument } from './schemas/shipment-event.schema';
import { SHIPMENT_ERROR_CODES } from './shipments.errors';

export type LossDecision = 'resend' | 'decline';

interface Actor {
  userId: string;
  role: number | null;
}

/** Thông tin tra thêm cho danh sách kiện mất. */
export interface LostParcelContext {
  orders: Map<string, { id: string; code: string; platform: string; goodsVnd: number }>;
  /** `${orderId}|${sku}` → tên món. */
  itemNames: Map<string, string>;
  names: Map<string, string>;
  /** `${groupId}:${parcelNo}` → tiền thùng + vật tư. */
  packaging: Map<string, number>;
}

/** Khách tự trả lời trên website. */
export const CUSTOMER_ACTOR: Actor = { userId: 'customer', role: null };

/** Các mốc trên đường: gửi thẳng, không phải kết cục của đơn. */
const PROGRESS_STATUSES: readonly string[] = ['shipped', 'in_transit', 'out_for_delivery', 'failed_delivery'];

/**
 * Hãng làm mất kiện: Điều phối xác nhận → báo Chủ cửa hàng → hỏi khách có muốn gửi lại không →
 * tạo đơn gửi lại (đi đúng luồng lấy hàng, đóng gói, giao) hoặc khép phần bị mất.
 *
 * Đơn gửi lại là đơn RIÊNG trong hệ thống nhưng với khách vẫn là đơn cũ: mọi mốc giao hàng của nó
 * báo về đơn gốc trên website, và chỉ báo "đã giao" khi mọi phần của đơn gốc đã ngã ngũ.
 */
@Injectable()
export class LostParcelsService {
  private readonly logger = new Logger(LostParcelsService.name);

  constructor(
    @InjectModel(Shipment.name) private readonly shipmentModel: Model<ShipmentDocument>,
    @InjectModel(ShipmentEvent.name) private readonly eventModel: Model<ShipmentEventDocument>,
    @InjectModel(Order.name) private readonly orderModel: Model<OrderDocument>,
    @InjectModel(OrderGroup.name) private readonly orderGroupModel: Model<OrderGroupDocument>,
    @InjectModel(MarketplaceStatusOutbox.name) private readonly statusOutboxModel: Model<MarketplaceStatusOutboxDocument>,
    @InjectConnection() private readonly connection: Connection,
    private readonly orderGroupsService: OrderGroupsService,
    private readonly shippingService: ShippingService,
    private readonly liveCarrier: LiveCarrierService,
    private readonly notificationsService: NotificationsService,
    @Optional() private readonly stock?: StockReservationService,
    @Optional() @InjectModel(ActivityLog.name) private readonly activityLogModel?: Model<ActivityLogDocument>,
    @Optional() @InjectModel(PackingPlan.name) private readonly planModel?: Model<PackingPlanDocument>,
  ) {}

  // ------------------------------------------------------------ xác nhận mất

  /** [Điều phối] Xác nhận hãng đã làm mất / hỏng một kiện. Báo Chủ cửa hàng và hỏi khách. */
  async confirm(shipmentId: string, parcelNo: number, note: string, actor: Actor): Promise<ShipmentDocument> {
    const shipment = await this.load(shipmentId);
    const parcel = (shipment.carrier_parcels ?? []).find((p) => p.parcel_no === parcelNo);
    if (!parcel || !canConfirmLost(parcel)) {
      throw new AppException(
        SHIPMENT_ERROR_CODES.LOST_NOT_ALLOWED,
        parcel?.lost_confirmed_at
          ? 'Kiện này đã được xác nhận mất.'
          : 'Chỉ xác nhận được khi hãng đã báo kiện bị thất lạc, hư hỏng hoặc tiêu huỷ.',
        HttpStatus.CONFLICT,
        { shipmentId, parcelNo, carrierStatus: parcel?.carrier_status ?? null },
      );
    }
    const losses = await this.buildLosses(shipment, parcel);
    const now = new Date();
    const next = (shipment.carrier_parcels ?? []).map((p) => ({
      order_id: p.order_id,
      order_ids: p.order_ids,
      parcel_no: p.parcel_no,
      carrier_status: p.carrier_status,
      carrier_status_at: p.carrier_status_at,
      lost_confirmed_at: p.parcel_no === parcelNo ? now : (p.lost_confirmed_at ?? null),
      back_state: p.back_state ?? null,
    }));
    const from = shipment.status;
    const computed = shipmentStatusWithoutLost(next);
    const moves = computed !== null
      && (computed === ShipmentStatus.LOST || computed === ShipmentStatus.RETURNED_TO_WAREHOUSE
        ? !TERMINAL_SHIPMENT_STATUSES.includes(from)
        : canCarrierMove(from, computed));
    const target = moves ? computed : from;
    const set: Record<string, unknown> = {
      status: target,
      'carrier_parcels.$[p].lost_confirmed_at': now,
      'carrier_parcels.$[p].lost_confirmed_by': actor.userId,
      'carrier_parcels.$[p].lost_note': note,
      'carrier_parcels.$[p].losses': losses,
    };
    // Kiện sự cố khác chưa xử lý thì giữ cảnh báo.
    if (!next.some((p) => canConfirmLost(p) || p.carrier_status === 'exception')) set.carrier_incident = null;
    if (moves && target === ShipmentStatus.DELIVERED) {
      const times = next.filter((p) => !p.lost_confirmed_at).map((p) => p.carrier_status_at?.getTime() ?? 0);
      set.delivered_at = Math.max(...times) > 0 ? new Date(Math.max(...times)) : now;
    }

    const updated = await this.tx(async (session) => {
      const doc = await this.shipmentModel.findOneAndUpdate(
        { _id: shipment._id, __v: shipment.__v },
        { $set: set, $inc: { __v: 1 } },
        { returnDocument: 'after', arrayFilters: [{ 'p.parcel_no': parcelNo }], session },
      );
      if (!doc) this.conflict(shipmentId);
      await this.writeEvent(doc, from, target, ShipmentEventType.PARCEL_LOST, actor, `Xác nhận mất kiện ${String(parcelNo)}: ${note}`, session);
      if (moves || target === ShipmentStatus.RETURNED_TO_WAREHOUSE) await this.moveGroup(doc, target, session);
      for (const loss of losses) {
        const root = await this.rootOf(loss.order_id, session);
        if (!root || !isStorefrontPlatform(root.platform)) continue;
        await enqueueStatusPush(this.statusOutboxModel, {
          orderGroupId: doc.order_group_id,
          orderId: root._id,
          status: 'parcel_lost' satisfies AurelleWritebackStatus,
          eventTime: now,
          discriminator: loss.loss_id,
          lostParcel: { id: loss.loss_id, items: loss.items, in_stock: loss.in_stock },
        }, session);
      }
      return doc;
    });

    const label = GHN_STATUS_LABELS[parcel.carrier_status ?? ''] ?? 'Mất hàng';
    await this.notify(updated, [UserRole.STORE_OWNER], 'critical', {
      title: `Đã xác nhận mất kiện ${String(parcelNo)} — ${updated.shipment_code}`,
      message: `${updated.carrier_name ?? 'Hãng'} báo "${label}". Điều phối ghi: ${note}. Hệ thống đang hỏi khách có muốn gửi lại không.`,
      email: {
        intro: `Điều phối đã xác nhận ${updated.carrier_name ?? 'hãng vận chuyển'} làm mất hoặc hỏng một kiện hàng.`,
        facts: [
          ['Vận đơn', updated.shipment_code],
          ['Kiện', `${String(parcelNo)}${parcel.carrier_order_code ? ` (mã hãng ${parcel.carrier_order_code})` : ''}`],
          ['Hãng báo', label],
          ['Điều phối ghi', note],
          ['Hàng trong kiện', losses.flatMap((l) => l.items).map((i) => `${i.sku} ×${String(i.quantity)}`).join(', ')],
        ],
        action: 'Làm việc với hãng về bồi thường. Khách sẽ chọn nhận gửi lại hoặc không nhận nữa.',
        actionTone: 'danger',
      },
    });
    return updated;
  }

  /**
   * 25/12/2026 — [Admin, Chủ cửa hàng] Ghi số tiền hãng THỰC SỰ đã bồi thường cho kiện mất / hỏng;
   * null = bỏ số đã nhập. Không đổi trạng thái vận đơn.
   */
  async setCompensation(shipmentId: string, parcelNo: number, amountVnd: number | null, note: string | null, actor: Actor): Promise<ShipmentDocument> {
    const shipment = await this.load(shipmentId);
    const parcel = (shipment.carrier_parcels ?? []).find((p) => p.parcel_no === parcelNo);
    if (!parcel?.lost_confirmed_at) {
      throw new AppException(SHIPMENT_ERROR_CODES.COMPENSATION_NOT_ALLOWED, 'Chỉ ghi bồi thường cho kiện đã xác nhận mất hoặc hỏng.', HttpStatus.CONFLICT, { shipmentId, parcelNo });
    }
    const from = parcel.compensation_vnd ?? null;
    const at = new Date();
    const updated = await this.shipmentModel.findOneAndUpdate(
      { _id: shipment._id, __v: shipment.__v },
      {
        $set: {
          'carrier_parcels.$[p].compensation_vnd': amountVnd,
          'carrier_parcels.$[p].compensation_note': note,
          'carrier_parcels.$[p].compensation_by': actor.userId,
          'carrier_parcels.$[p].compensation_at': at,
        },
        $push: { 'carrier_parcels.$[p].compensation_history': { from_vnd: from, to_vnd: amountVnd, note, by: actor.userId, at } },
        $inc: { __v: 1 },
      },
      { returnDocument: 'after', arrayFilters: [{ 'p.parcel_no': parcelNo }] },
    );
    if (!updated) this.conflict(shipmentId);
    await recordActivity(this.activityLogModel, {
      category: 'returns',
      action: 'shipment.compensation_updated',
      summary: `Vận đơn ${updated.shipment_code}, kiện ${String(parcelNo)}: ${amountVnd === null ? 'bỏ tiền hãng bồi thường đã nhập' : 'nhập tiền hãng bồi thường'}`,
      actorId: actor.userId,
      orderGroupId: updated.order_group_id,
      entityType: 'shipment',
      entityId: updated._id,
      entityCode: updated.shipment_code,
      note,
      amounts: { fromVnd: from, toVnd: amountVnd },
    });
    return updated;
  }

  /** 25/12/2026 — [Admin, Chủ cửa hàng] mọi kiện đã xác nhận mất / hỏng, mới xác nhận trước. */
  async listLost(params: { page: number; limit: number }): Promise<{ rows: { shipment: ShipmentDocument; parcel: CarrierParcel }[]; total: number; compensatedVnd: number; waiting: number }> {
    const shipments = await this.shipmentModel.find({ 'carrier_parcels.lost_confirmed_at': { $ne: null } });
    const all = shipments
      .flatMap((shipment) => (shipment.carrier_parcels ?? []).filter((p) => p.lost_confirmed_at).map((parcel) => ({ shipment, parcel })))
      .sort((a, b) => (b.parcel.lost_confirmed_at?.getTime() ?? 0) - (a.parcel.lost_confirmed_at?.getTime() ?? 0));
    return {
      rows: all.slice((params.page - 1) * params.limit, params.page * params.limit),
      total: all.length,
      compensatedVnd: all.reduce((sum, r) => sum + (r.parcel.compensation_vnd ?? 0), 0),
      waiting: all.filter((r) => r.parcel.compensation_vnd === null || r.parcel.compensation_vnd === undefined).length,
    };
  }

  /** Đơn, tên món, tên người và tiền bao bì của các kiện trong danh sách. */
  async contextOf(rows: readonly { shipment: ShipmentDocument; parcel: CarrierParcel }[]): Promise<LostParcelContext> {
    const people = rows.flatMap(({ parcel: p }) => [p.lost_confirmed_by, p.compensation_by, ...(p.compensation_history ?? []).map((h) => h.by)]);
    const staffIds = people.flatMap((id) => (id && Types.ObjectId.isValid(id) ? [new Types.ObjectId(id)] : []));
    const [orders, names, plans] = await Promise.all([
      this.orderModel.find({ _id: { $in: rows.flatMap((r) => carrierParcelOrderIds(r.parcel)) } }).select('platform platform_order_id platform_order_number items').lean(),
      this.orderGroupsService.getStaffNames(staffIds),
      this.planModel
        ? this.planModel.find({ order_group_id: { $in: rows.map((r) => r.shipment.order_group_id) }, is_active: true, status: 'packed' }).select('order_group_id parcels').lean()
        : [],
    ]);
    return {
      orders: new Map(orders.map((o) => {
        const id = String(o._id);
        const goodsVnd = o.items.reduce((sum, i) => sum + i.unit_price * i.quantity, 0);
        return [id, { id, code: o.platform_order_number ?? o.platform_order_id, platform: o.platform, goodsVnd }];
      })),
      itemNames: new Map(orders.flatMap((o) => o.items.map((i): [string, string] => [`${String(o._id)}|${i.sku}`, i.name]))),
      names,
      packaging: new Map(plans.flatMap((plan) => plan.parcels.map((p): [string, number] => [`${String(plan.order_group_id)}:${String(p.parcel_no)}`, packagingCostOf(p)]))),
    };
  }

  /** Mỗi đơn trong kiện: hàng gì, bao nhiêu tiền chưa thu, kho còn đủ hàng gửi lại không. */
  private async buildLosses(shipment: ShipmentDocument, parcel: CarrierParcel): Promise<ParcelLoss[]> {
    const losses: ParcelLoss[] = [];
    for (const orderId of carrierParcelOrderIds(parcel)) {
      const order = await this.orderModel.findById(orderId);
      if (!order || order.status === OrderStatus.CANCELED) continue;
      const part = (await this.partsOf(shipment, order)).get(parcel.parcel_no) ?? { items: this.orderedItems(order), amount: 0 };
      losses.push({
        loss_id: lossIdOf(shipment.shipment_code, parcel.parcel_no, orderId),
        order_id: order._id,
        items: part.items,
        amount: part.amount,
        in_stock: await this.inStock(order, part.items),
        state: 'waiting',
        decided_at: null,
        decided_by: null,
        resend_order_code: null,
        resend_group_id: null,
      });
    }
    return losses;
  }

  private async inStock(order: OrderDocument, items: SkuQuantity[]): Promise<boolean> {
    if (!this.stock) return true;
    for (const i of items) {
      if ((await this.stock.availability(order.platform, order.shop_id, i.sku)).available < i.quantity) return false;
    }
    return true;
  }

  // ------------------------------------------------------------ khách trả lời

  /** Ghi câu trả lời cho một phần mất: khách tự chọn trên website, hoặc Điều phối ghi thay sau khi gọi. */
  async decide(lossId: string, decision: LossDecision, actor: Actor): Promise<ShipmentDocument> {
    const shipment = await this.shipmentModel.findOne({ 'carrier_parcels.losses.loss_id': lossId });
    const loss = shipment ? this.lossIn(shipment, lossId) : null;
    if (!shipment || !loss) {
      throw new AppException(SHIPMENT_ERROR_CODES.NOT_FOUND, 'Không tìm thấy phần hàng bị mất này.', HttpStatus.NOT_FOUND, { lossId });
    }
    if (loss.state !== 'waiting') this.answered(lossId);
    const state = decision === 'resend' ? 'resending' : 'declined';
    const now = new Date();
    const updated = await this.tx(async (session) => {
      const doc = await this.shipmentModel.findOneAndUpdate(
        { _id: shipment._id, carrier_parcels: { $elemMatch: { losses: { $elemMatch: { loss_id: lossId, state: 'waiting' } } } } },
        {
          $set: {
            'carrier_parcels.$[p].losses.$[l].state': state,
            'carrier_parcels.$[p].losses.$[l].decided_at': now,
            'carrier_parcels.$[p].losses.$[l].decided_by': actor.userId,
          },
          $inc: { __v: 1 },
        },
        { returnDocument: 'after', arrayFilters: [{ 'p.losses.loss_id': lossId }, { 'l.loss_id': lossId, 'l.state': 'waiting' }], session },
      );
      if (!doc) this.answered(lossId);
      await this.orderModel.updateOne({ _id: loss.order_id }, { $inc: { lost_amount: loss.amount } }, { session });
      const who = actor.userId === CUSTOMER_ACTOR.userId ? 'Khách' : 'Điều phối ghi: khách';
      await this.writeEvent(doc, doc.status, doc.status, ShipmentEventType.LOST_ANSWERED, actor,
        decision === 'resend' ? `${who} muốn gửi lại hàng.` : `${who} không nhận hàng nữa.`, session);
      const root = await this.rootOf(loss.order_id, session);
      if (root && isStorefrontPlatform(root.platform)) {
        await enqueueStatusPush(this.statusOutboxModel, {
          orderGroupId: doc.order_group_id,
          orderId: root._id,
          status: 'parcel_lost_resolved' satisfies AurelleWritebackStatus,
          eventTime: now,
          discriminator: lossId,
          lostParcel: { id: lossId, decision },
        }, session);
      }
      if (root && decision === 'decline') await this.pushOutcome(root, doc, now, session);
      return doc;
    });
    if (decision === 'resend') await this.createResend(lossId);
    if (actor.userId === CUSTOMER_ACTOR.userId) {
      await this.notify(updated, [UserRole.SHIPPING_COORDINATOR, UserRole.STORE_OWNER], 'info', {
        title: `Khách đã trả lời về kiện mất — ${updated.shipment_code}`,
        message: decision === 'resend' ? 'Khách muốn gửi lại. Hệ thống đã tạo đơn gửi lại, kho lấy hàng và đóng gói như đơn thường.' : 'Khách không nhận hàng nữa.',
      });
    }
    return (await this.shipmentModel.findById(updated._id)) ?? updated;
  }

  /**
   * Đơn gửi lại (RES-…): đúng hàng của kiện mất, giá cũ, thu đúng phần tiền kiện mất chưa thu.
   * Chạy lại an toàn: mã đơn cố định theo vận đơn + kiện nên không tạo trùng.
   */
  private async createResend(lossId: string): Promise<void> {
    const shipment = await this.shipmentModel.findOne({ 'carrier_parcels.losses.loss_id': lossId });
    const parcel = shipment?.carrier_parcels?.find((p) => p.losses?.some((l) => l.loss_id === lossId));
    const index = parcel?.losses?.findIndex((l) => l.loss_id === lossId) ?? -1;
    const loss = parcel?.losses?.[index];
    if (!shipment || !parcel || loss?.state !== 'resending' || loss.resend_group_id) return;
    const source = await this.orderModel.findById(loss.order_id);
    if (!source) return;
    const code = `RES-${shipment.shipment_code}-${String(parcel.parcel_no)}${index > 0 ? `-${String(index + 1)}` : ''}`;
    const order =
      (await this.orderModel.findOne({ platform: source.platform, shop_id: source.shop_id, platform_order_id: code })) ??
      (await this.orderModel.create({
        marketplace_shop: source.marketplace_shop,
        platform: source.platform,
        shop_id: source.shop_id,
        platform_order_id: code,
        platform_order_number: code,
        status: OrderStatus.PENDING,
        raw_statuses: ['resend'],
        recipient: source.recipient,
        consolidation_key: `resend:${lossId}`, // duy nhất → không gộp với đơn nào
        items: loss.items.map((it, i) => {
          const line = source.items.find((s) => s.sku === it.sku);
          return {
            platform_order_item_id: `${code}-${String(i + 1)}`,
            sku: it.sku,
            name: line?.name ?? it.sku,
            ...(line?.variation ? { variation: line.variation } : {}),
            quantity: it.quantity,
            unit_price: line?.unit_price ?? 0,
            status: OrderStatus.PENDING,
          };
        }),
        total_amount: loss.amount,
        payment_method: source.payment_method ?? null,
        currency: source.currency,
        synced_at: new Date(),
        origin: 'replacement',
        resend_root_order_id: source.resend_root_order_id ?? source._id,
        ...(source.is_demo ? { is_demo: true } : {}),
      }));
    const group = await this.orderGroupsService.getOrCreateGroupForOrder(order);
    await this.orderGroupModel.updateOne({ _id: group._id }, { $set: { origin: 'replacement' } });
    await this.shipmentModel.updateOne(
      { _id: shipment._id },
      {
        $set: {
          'carrier_parcels.$[p].losses.$[l].resend_order_code': code,
          'carrier_parcels.$[p].losses.$[l].resend_group_id': group._id,
        },
        $inc: { __v: 1 },
      },
      { arrayFilters: [{ 'p.losses.loss_id': lossId }, { 'l.loss_id': lossId }] },
    );
    this.logger.log(`Kiện mất ${lossId}: tạo đơn gửi lại ${code} -> nhóm đơn ${group._id.toString()}.`);
  }

  /** Cron: nhận câu trả lời của khách từ website, và tạo nốt đơn gửi lại nếu lần trước dở dang. */
  async processAnswers(limit = 50): Promise<number> {
    const shipments = await this.shipmentModel
      .find({
        'carrier_parcels.losses.loss_id': { $type: 'string' },
        carrier_parcels: {
          $elemMatch: { losses: { $elemMatch: { $or: [{ state: 'waiting' }, { state: 'resending', resend_group_id: null }] } } },
        },
      })
      .sort({ updated_at: 1 })
      .limit(limit);
    let handled = 0;
    for (const shipment of shipments) {
      for (const loss of (shipment.carrier_parcels ?? []).flatMap((p) => p.losses ?? [])) {
        try {
          if (loss.state === 'resending' && !loss.resend_group_id) {
            await this.createResend(loss.loss_id);
            handled += 1;
          } else if (loss.state === 'waiting') {
            const root = await this.rootOf(loss.order_id);
            const answer = root?.lost_decisions?.find((d) => d.loss_id === loss.loss_id);
            if (!answer) continue;
            await this.decide(loss.loss_id, answer.decision, CUSTOMER_ACTOR);
            handled += 1;
          }
        } catch (error) {
          this.logger.error(`Xử lý phần mất ${loss.loss_id} thất bại — lượt sau thử lại.`, error);
        }
      }
    }
    return handled;
  }

  // ------------------------------------------------------------ trạng thái báo khách

  /**
   * Trạng thái giao của một đơn vừa đổi → báo website. Đơn thường một kiện gửi thẳng; đơn nhiều
   * kiện, có kiện mất hoặc là đơn gửi lại thì báo về đơn gốc và chờ mọi phần ngã ngũ.
   * Trả false = không phải việc của hàm này, nơi gọi tự gửi như thường.
   */
  async pushOrderStatus(
    shipment: ShipmentDocument,
    push: { orderId: Types.ObjectId; status: AurelleWritebackStatus },
    at: Date,
    reason: string | null,
    session: ClientSession,
  ): Promise<boolean> {
    const own = (shipment.carrier_parcels ?? []).filter((p) => carrierParcelHasOrder(p, push.orderId));
    const order = await this.orderModel.findById(push.orderId).session(session);
    if (!order) return false;
    const resend = Boolean(order.resend_root_order_id);
    if (!resend && own.length < 2 && !own.some((p) => p.lost_confirmed_at)) return false;
    const root = resend ? await this.orderModel.findById(order.resend_root_order_id).session(session) : order;
    if (!root) return false;
    if (PROGRESS_STATUSES.includes(push.status)) {
      if (!resend) return false;
      if (!isStorefrontPlatform(root.platform)) return true;
      await enqueueStatusPush(this.statusOutboxModel, {
        orderGroupId: shipment.order_group_id,
        shipmentId: shipment._id,
        orderId: root._id,
        status: push.status,
        reason,
        eventTime: at,
        discriminator: `resend.${shipment._id.toString()}.${String(at.getTime())}`,
      }, session);
      return true;
    }
    return this.pushOutcome(root, shipment, at, session);
  }

  /** Mọi phần của đơn gốc đã ngã ngũ thì báo kết cục (một lần); chưa thì thôi. Trả false = không đọc được món trong kiện. */
  private async pushOutcome(root: OrderDocument, shipment: ShipmentDocument, at: Date, session: ClientSession): Promise<boolean> {
    if (!isStorefrontPlatform(root.platform)) return true;
    const resends = await this.orderModel.find({ resend_root_order_id: root._id }).session(session);
    const all = await this.collectParts(root, resends, session);
    if (!all) return false;
    const outcome = settleOrder(all.sent, all.parts);
    if (!outcome) return true;
    // Từng báo "nhận một phần" rồi gửi đơn mới và khách đã nhận đủ: gửi lại số nhận được để website sửa số cũ.
    if (all.renewed > 0 && outcome.status === 'delivered' && !outcome.partial) {
      outcome.partial = {
        received: all.sent,
        collected: all.parts.reduce((sum, p) => sum + (p.state === 'received' ? p.amount : 0), 0),
        reason: null,
      };
    }
    const trips = (shipment.carrier_parcels ?? []).reduce((sum, p) => sum + ((p.trip_no ?? 1) - 1), 0);
    await enqueueStatusPush(this.statusOutboxModel, {
      orderGroupId: shipment.order_group_id,
      // Hủy vì mất hết không gắn vận đơn nào; các kết cục khác kèm mã vận đơn vừa đổi.
      shipmentId: outcome.status === 'lost_canceled' ? null : shipment._id,
      orderId: root._id,
      status: outcome.status,
      reason: outcome.partial?.reason
        ?? (outcome.status === 'lost_canceled' ? 'Hãng vận chuyển làm mất hàng và bạn không nhận gửi lại.' : null),
      eventTime: at,
      // Giao lại, hoặc tạo đơn mới cho khách sau khi đã báo: kết cục sau là một lần báo khác.
      // Website thay phí tạm tính của các lần giao lại bằng phí khách thật sự đã trả.
      ...(trips > 0 || all.renewed > 0 || all.parts.some((p) => p.extra)
        ? { redelivery: { parcel_no: 0, trip_no: 0, extra_fee: all.parts.reduce((sum, p) => sum + (p.state === 'received' ? (p.extra ?? 0) : 0), 0) } }
        : {}),
      discriminator: ['outcome', ...(trips > 0 ? [`trip${String(trips)}`] : []), ...(all.renewed > 0 ? [`renew${String(all.renewed)}`] : [])].join('.'),
      ...(outcome.partial
        ? {
            shippedItems: outcome.partial.received.map((i) => ({ sku: i.sku, shipped_quantity: i.quantity })),
            collectedAmount: outcome.partial.collected,
          }
        : {}),
    }, session);
    return true;
  }

  /**
   * Lúc khách nhận đủ những gì còn được giao của một đơn từng bị mất kiện hoặc giao nhiều phần;
   * còn phần chưa ngã ngũ, chưa nhận được gì, hoặc đơn giao bình thường → null.
   */
  async receivedAt(orderId: Types.ObjectId): Promise<Date | null> {
    const root = await this.rootOf(orderId);
    if (!root) return null;
    const resends = await this.orderModel.find({ resend_root_order_id: root._id });
    const shipments = await this.shipmentModel.find({
      order_group_id: { $in: [root, ...resends].map((o) => o.consolidated_group_id) }, direction: 'forward',
    });
    const own = shipments.flatMap((s) => (s.carrier_parcels ?? []).filter((p) => [root, ...resends].some((o) => carrierParcelHasOrder(p, o._id))));
    if (resends.length === 0 && !own.some((p) => p.lost_confirmed_at)) return null;
    const all = await this.collectParts(root, resends, null);
    if (!all || settleOrder(all.sent, all.parts)?.status !== 'delivered') return null;
    const times = own.filter((p) => mapGhnStatus(p.carrier_status ?? '') === ShipmentStatus.DELIVERED).map((p) => p.carrier_status_at?.getTime() ?? 0);
    return Math.max(0, ...times) > 0 ? new Date(Math.max(...times)) : null;
  }

  /** Mọi phần của đơn gốc và các đơn gửi lại; null = có kiện không biết chứa món nào. */
  private async collectParts(root: OrderDocument, resends: OrderDocument[], session: ClientSession | null): Promise<{ sent: SkuQuantity[]; parts: OrderPart[]; renewed: number } | null> {
    const parts: OrderPart[] = [];
    let sent: SkuQuantity[] = [];
    let renewed = 0;
    for (const order of [root, ...resends]) {
      const own = await this.stateOf(order, session);
      if (!own) return null;
      parts.push(...own.parts);
      renewed += own.renewed;
      if (order === root) sent = own.sent;
    }
    // Đã chọn tạo đơn mới mà đơn chưa ghi xong: chưa kết luận.
    if (renewed > 0 && !resends.some((o) => o.redelivery_parcel_no)) parts.push({ state: 'open', items: [], amount: 0 });
    return { sent, parts, renewed };
  }

  /** Từng phần của một đơn (theo kiện) và hàng đã gửi; null = kế hoạch cũ không ghi món theo kiện. */
  private async stateOf(order: OrderDocument, session: ClientSession | null): Promise<{ sent: SkuQuantity[]; parts: OrderPart[]; renewed: number } | null> {
    const all = this.orderedItems(order);
    if (order.status === OrderStatus.CANCELED && order.resend_root_order_id) {
      return { sent: all, parts: [{ state: 'refused', items: all, amount: 0 }], renewed: 0 };
    }
    const shipment = await this.shipmentModel
      .findOne({ order_group_id: order.consolidated_group_id, direction: 'forward' })
      .session(session);
    const own = (shipment?.carrier_parcels ?? []).filter((p) => carrierParcelHasOrder(p, order._id));
    if (!shipment || own.length === 0) return { sent: all, parts: [{ state: 'open', items: all, amount: 0 }], renewed: 0 };
    const content = await this.partsOf(shipment, order);
    const sent: SkuQuantity[] = [];
    const parts: OrderPart[] = [];
    for (const p of own) {
      const loss = p.lost_confirmed_at ? p.losses?.find((l) => l.order_id.equals(order._id)) : undefined;
      const known = loss ? { items: loss.items, amount: loss.amount } : content.get(p.parcel_no);
      if (!known) return null;
      sent.push(...known.items);
      // Kiện mất đang gửi lại: kết quả nằm ở đơn gửi lại.
      if (loss?.state === 'resending') {
        if (!loss.resend_group_id) parts.push({ state: 'open', ...known });
        continue;
      }
      if (p.renewed_at) continue; // đã nhập kho rồi tạo đơn mới cho khách: kết quả nằm ở đơn mới
      parts.push({ state: this.partState(shipment.status, p, loss), ...known, extra: p.extra_fee_vnd ?? 0 });
    }
    // Phí các lần giao hỏng nằm trong tổng của đơn mới, không phải tiền của đơn khách đặt.
    const [first] = parts;
    if (first && order.redelivery_fee_amount) {
      first.amount = Math.max(0, first.amount - order.redelivery_fee_amount);
      first.extra = (first.extra ?? 0) + order.redelivery_fee_amount;
    }
    return { sent, parts, renewed: own.filter((p) => p.renewed_at).length };
  }

  private partState(shipmentStatus: ShipmentStatus, p: CarrierParcel, loss: ParcelLoss | undefined): OrderPart['state'] {
    if (p.lost_confirmed_at) return loss?.state === 'waiting' ? 'open' : 'refused';
    if (p.back_state === 'waiting') return 'open'; // còn có thể giao lại
    if (p.back_state === 'restock') return 'returned';
    const mapped = mapGhnStatus(p.carrier_status ?? '');
    if (mapped === ShipmentStatus.DELIVERED) return 'received';
    if (mapped === ShipmentStatus.RETURNING_TO_WAREHOUSE) {
      return shipmentStatus === ShipmentStatus.RETURNED_TO_WAREHOUSE ? 'returned' : 'returning';
    }
    return 'open';
  }

  /** Món và tiền của RIÊNG đơn này trong từng kiện của vận đơn. */
  private async partsOf(shipment: ShipmentDocument, order: OrderDocument): Promise<Map<number, { items: SkuQuantity[]; amount: number }>> {
    const parcels = shipment.carrier_parcels ?? [];
    const own = parcels.filter((p) => carrierParcelHasOrder(p, order._id));
    const orderId = order._id.toString();
    const inputs = new Map((await this.shippingService.parcelsOfGroup(shipment.order_group_id.toString())).map((p) => [p.parcelNo ?? -1, p]));
    const charges = await this.liveCarrier.chargesFor(
      parcels.map((p) => ({
        orderId: p.order_id.toString(),
        orderIds: carrierParcelOrderIds(p).map((id) => id.toString()),
        parcelNo: p.parcel_no,
        contents: inputs.get(p.parcel_no)?.contents,
      })),
      parcels.map((p) => (p.cod_amount === undefined ? null : shareOfCod(p))),
    );
    const isCod = codAmountOf(order) > 0;
    const out = new Map<number, { items: SkuQuantity[]; amount: number }>();
    parcels.forEach((p, i) => {
      if (!carrierParcelHasOrder(p, order._id)) return;
      const contents = (inputs.get(p.parcel_no)?.contents ?? []).filter((c) => c.orderId === orderId);
      if (contents.length === 0 && own.length > 1) return; // không biết món nào ở kiện nào
      const items = contents.length > 0 ? contents.map((c) => ({ sku: c.sku, quantity: c.quantity })) : this.orderedItems(order);
      // Đơn trả trước: hãng không thu gì, phần tiền của kiện là giá trị hàng trong kiện.
      const goods = items.reduce((sum, it) => sum + it.quantity * (order.items.find((l) => l.sku === it.sku)?.unit_price ?? 0), 0);
      out.set(p.parcel_no, { items, amount: isCod ? (charges[i]?.codByOrder[orderId] ?? 0) : goods });
    });
    return out;
  }

  private orderedItems(order: OrderDocument): SkuQuantity[] {
    const bySku = new Map<string, number>();
    for (const i of order.items) {
      if (i.status === OrderStatus.CANCELED) continue;
      bySku.set(i.sku, (bySku.get(i.sku) ?? 0) + i.quantity);
    }
    return [...bySku].map(([sku, quantity]) => ({ sku, quantity }));
  }

  // ------------------------------------------------------------ nội bộ

  /** Đơn khách đặt: đơn gửi lại thì trả về đơn gốc. */
  private async rootOf(orderId: Types.ObjectId, session?: ClientSession): Promise<OrderDocument | null> {
    const order = await this.orderModel.findById(orderId).session(session ?? null);
    return order?.resend_root_order_id ? this.orderModel.findById(order.resend_root_order_id).session(session ?? null) : order;
  }

  private lossIn(shipment: ShipmentDocument, lossId: string): ParcelLoss | null {
    return (shipment.carrier_parcels ?? []).flatMap((p) => p.losses ?? []).find((l) => l.loss_id === lossId) ?? null;
  }

  private async moveGroup(shipment: ShipmentDocument, target: ShipmentStatus, session: ClientSession): Promise<void> {
    const groupTarget =
      target === ShipmentStatus.DELIVERED ? GroupFulfillmentStatus.DELIVERED
        : target === ShipmentStatus.LOST ? GroupFulfillmentStatus.CANCELED
          // Kiện còn lại đã về kho: nhóm kết thúc khi không còn kiện chờ quyết định.
          : target === ShipmentStatus.RETURNED_TO_WAREHOUSE ? groupOutcomeOf(shipment.carrier_parcels ?? [])
            : null;
    if (!groupTarget) return;
    const group = await this.orderGroupsService.findOrderGroupById(shipment.order_group_id.toString(), session);
    if (group.fulfillment_status !== GroupFulfillmentStatus.SHIPPED) return;
    await this.orderGroupsService.transitionFulfillmentStatus(group._id.toString(), groupTarget, group.__v, session);
    if (target === ShipmentStatus.LOST) {
      await this.orderGroupModel.updateOne({ _id: group._id }, { $set: { lost_in_transit: true } }, { session });
    }
  }

  private async writeEvent(
    shipment: ShipmentDocument, from: ShipmentStatus, to: ShipmentStatus, type: ShipmentEventType, actor: Actor, note: string, session: ClientSession,
  ): Promise<void> {
    await this.eventModel.create([{
      shipment_id: shipment._id,
      order_group_id: shipment.order_group_id,
      event_type: type,
      status_from: from,
      status_to: to,
      attempt_no: shipment.attempt_count,
      actor_id: actor.userId,
      actor_role: actor.role,
      note,
      occurred_at: new Date(),
    }], { session });
  }

  private async notify(
    shipment: ShipmentDocument,
    roles: UserRole[],
    severity: 'info' | 'critical',
    n: { title: string; message: string; email?: NotificationEmailDetails },
  ): Promise<void> {
    for (const role of roles) {
      try {
        await this.notificationsService.notify({
          ...n, type: NotificationType.CARRIER_INCIDENT, severity, recipientRole: role, relatedEntityType: 'shipment', relatedEntityId: shipment._id.toString(),
        });
      } catch (error) {
        this.logger.warn('Gửi thông báo kiện mất thất bại (không ảnh hưởng thao tác chính).', error);
      }
    }
  }

  private async load(id: string): Promise<ShipmentDocument> {
    const shipment = Types.ObjectId.isValid(id) ? await this.shipmentModel.findById(id) : null;
    if (!shipment) throw new AppException(SHIPMENT_ERROR_CODES.NOT_FOUND, `Không tìm thấy vận đơn "${id}".`, HttpStatus.NOT_FOUND, { id });
    return shipment;
  }

  private conflict(shipmentId: string): never {
    throw new AppException(SHIPMENT_ERROR_CODES.STATE_CONFLICT, 'Vận đơn vừa thay đổi — tải lại rồi thử lại.', HttpStatus.CONFLICT, { shipmentId });
  }

  private answered(lossId: string): never {
    throw new AppException(SHIPMENT_ERROR_CODES.LOST_ALREADY_ANSWERED, 'Phần hàng bị mất này đã có câu trả lời.', HttpStatus.CONFLICT, { lossId });
  }

  private async tx<T>(work: (session: ClientSession) => Promise<T>): Promise<T> {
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
}
