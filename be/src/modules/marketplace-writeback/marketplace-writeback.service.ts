import { HttpStatus, Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { AppException } from '../../common/exceptions/app-exception';
import { UserRole } from '../../common/enums/user-role.enum';
import { NotificationsService } from '../notifications/notifications.service';
import { NotificationType } from '../notifications/enums/notification-type.enum';
import { Order, OrderDocument } from '../orders/schemas/order.schema';
import { OrderGroup, OrderGroupDocument } from '../order-groups/schemas/order-group.schema';
import { Shipment, ShipmentDocument } from '../shipments/schemas/shipment.schema';
import { ReturnRequest, ReturnRequestDocument } from '../shipments/schemas/return-request.schema';
import { MarketplaceIntegrationService } from '../marketplace-integration/marketplace-integration.service';
import { MarketplacePlatform, PLATFORM_LABELS, STOREFRONT_PLATFORMS } from '../marketplace-integration/enums/platform.enum';
import {
  MARKETPLACE_ADAPTERS,
  MarketplaceAdapter,
} from '../marketplace-integration/interfaces/marketplace-adapter.interface';
import { OrderStatus } from '../orders/enums/order-status.enum';
import { ReturnType } from '../shipments/enums/return.enums';
import { isExchangeShipmentStatus } from '../storefront/aurelle-return-api';
import { carrierParcelHasOrder, carrierParcelOrderIds, carrierStatusOfOrder } from '../shipments/carrier-status.util';
import { ShipmentStatus } from '../shipments/enums/shipment-status.enum';
import {
  MarketplaceStatusOutbox,
  MarketplaceStatusOutboxDocument,
} from './schemas/status-outbox.schema';

/**
 * 21/10/2026 — Mã vận đơn cho đúng đơn của khách: nhóm gộp nhiều đơn / nhiều kiện thì
 * mỗi kiện có mã hãng riêng (`carrier_parcels`); ưu tiên kiện của chính đơn đó, rồi
 * mọi kiện có mã, cuối cùng mới tới mã vận đơn chung (`tracking_code`, có thể là mã nội bộ).
 */
/** Phần vận đơn mà bước ghi ngược đọc (mã vận đơn từng kiện, tên hãng, mã chuyến). */
interface ShipmentForWriteback {
  tracking_code?: string | null;
  trip_code?: string | null;
  carrier_name?: string | null;
  shipper_name?: string | null;
  shipper_phone?: string | null;
  carrier_parcels?: {
    order_id?: unknown;
    order_ids?: unknown[] | null;
    carrier_order_code?: string | null;
    carrier_status?: string | null;
    cod_amount?: number | null;
  }[] | null;
}

export function trackingCodeForOrder(
  shipment: {
    tracking_code?: string | null;
    carrier_parcels?: { order_id?: unknown; order_ids?: unknown[] | null; carrier_order_code?: string | null }[] | null;
  },
  orderId: unknown,
): string | undefined {
  const parcels = (shipment.carrier_parcels ?? []).flatMap((p) =>
    p.carrier_order_code ? [{ parcel: p, code: p.carrier_order_code }] : []);
  // AOFP-224 — kiện gộp nhiều đơn cùng người nhận: mã kiện là mã của mọi đơn trong kiện.
  const own = parcels.filter((p) => carrierParcelHasOrder(p.parcel, orderId));
  const codes = [...new Set((own.length > 0 ? own : parcels).map((p) => p.code))];
  if (codes.length > 0) return codes.join(', ');
  return shipment.tracking_code ?? undefined;
}

/** Sau chừng này lần lỗi thì thôi, đánh dấu failed để người xem lại (không thử mãi). */
export const MAX_WRITEBACK_ATTEMPTS = 8;
const BATCH_SIZE = 50;
/** Chờ 30 s, 1 phút, 2 phút, 4 phút… tối đa 30 phút giữa 2 lần thử. */
const BACKOFF_BASE_MS = 30 * 1000;
const BACKOFF_MAX_MS = 30 * 60 * 1000;

/**
 * AOFP-330 — vận đơn hãng chưa có mã: chỉ là chờ, không phải lỗi → hẹn lượt sau, KHÔNG tính lượt thử.
 * shortcut: chờ không giới hạn số lần — hãng đặt lỗi thì `carrier_booking_error` có giá trị nên hết chờ;
 * nếu thấy dòng kẹt chờ lâu thì thêm hạn theo `event_time`.
 */
export class WaitingForCarrierCodeError extends Error {
  constructor() {
    super('Đang chờ mã vận đơn của hãng vận chuyển.');
  }
}

/** Dòng hàng đợi báo sàn đã dừng (failed) — cho Admin xem + gửi lại. */
export interface FailedWritebackRow {
  id: string;
  orderGroupId: string;
  orderId: string | null;
  kind: string;
  status: string;
  attempts: number;
  lastError: string | null;
  eventTime: Date;
  updatedAt: Date | null;
}

export interface WritebackRunResult {
  processed: number;
  sent: number;
  skipped: number;
  retrying: number;
  failed: number;
}

/**
 * 20/10/2026 — Gửi hàng đợi ghi ngược trạng thái đơn lên sàn (hiện chỉ AURELLE).
 *
 * Mỗi dòng outbox là 1 sự kiện của NHÓM ĐƠN; lúc gửi tách ra từng đơn của
 * AURELLE trong nhóm (nhóm gộp nhiều đơn → mỗi đơn 1 lần gọi, khóa idempotency
 * riêng nên gửi lại an toàn). Đơn Lazada trong cùng nhóm KHÔNG ghi ngược
 * (quyết định đã chốt: OptiPack không đổi trạng thái đơn trên Lazada).
 * Không bao giờ ném lỗi ra ngoài — lỗi chỉ tăng `attempts` và hẹn thử lại.
 */
/** Phần giao lại gửi kèm cho website. */
function redeliveryOf(row: Pick<MarketplaceStatusOutbox, 'redelivery' | 'reason'>): { parcel_no: number; trip_no: number; extra_fee: number; reason: string | null; collect_amount?: number } | undefined {
  const r = row.redelivery;
  if (!r) return undefined;
  return {
    parcel_no: r.shown_no ?? r.parcel_no,
    trip_no: r.trip_no,
    extra_fee: r.extra_fee,
    reason: row.reason,
    ...(r.collect_amount !== undefined ? { collect_amount: r.collect_amount } : {}),
  };
}

@Injectable()
export class MarketplaceWritebackService {
  private readonly logger = new Logger(MarketplaceWritebackService.name);

  constructor(
    @InjectModel(MarketplaceStatusOutbox.name)
    private readonly outboxModel: Model<MarketplaceStatusOutboxDocument>,
    @InjectModel(Order.name) private readonly orderModel: Model<OrderDocument>,
    @InjectModel(Shipment.name) private readonly shipmentModel: Model<ShipmentDocument>,
    private readonly marketplaceIntegrationService: MarketplaceIntegrationService,
    @Inject(MARKETPLACE_ADAPTERS)
    private readonly adapters: Partial<Record<MarketplacePlatform, MarketplaceAdapter>>,
    @InjectModel(ReturnRequest.name) private readonly returnModel: Model<ReturnRequestDocument>,
    // AOFP-330 — báo Admin khi 1 dòng dừng hẳn (failed). @Optional: spec cũ không truyền.
    @Optional() private readonly notificationsService?: NotificationsService,
    // 21/12/2026 — nhóm mẫu trình diễn (is_demo) không báo website. @Optional: spec cũ không truyền → xử lý như cũ.
    @Optional() @InjectModel(OrderGroup.name) private readonly groupModel?: Model<OrderGroupDocument>,
  ) {}

  /** AOFP-330 — các dòng đã dừng (failed), mới nhất trước. */
  async listFailed(limit = 100): Promise<FailedWritebackRow[]> {
    const rows = await this.outboxModel
      .find({ state: 'failed' })
      .select('order_group_id order_id kind status attempts last_error event_time updated_at')
      .sort({ updated_at: -1 })
      .limit(limit)
      .lean();
    return rows.map((r) => ({
      id: String(r._id),
      orderGroupId: String(r.order_group_id),
      orderId: r.order_id ? String(r.order_id) : null,
      kind: r.kind,
      status: r.status,
      attempts: r.attempts,
      lastError: r.last_error,
      eventTime: r.event_time,
      updatedAt: (r as { updated_at?: Date }).updated_at ?? null,
    }));
  }

  /** AOFP-330 — Admin bấm "Gửi lại": dòng failed về pending, đếm lượt lại từ 0, gửi ở lượt cron kế tiếp (≤ 1 phút). */
  async retry(id: string): Promise<{ id: string; state: 'pending' }> {
    const updated = Types.ObjectId.isValid(id)
      ? await this.outboxModel.updateOne(
        { _id: new Types.ObjectId(id), state: 'failed' },
        { $set: { state: 'pending', attempts: 0, next_attempt_at: new Date(), last_error: null } },
      )
      : null;
    if (!updated || updated.matchedCount === 0) {
      throw new AppException('MKT_WRITEBACK_NOT_RETRYABLE', 'Không có dòng báo website lỗi nào với mã này (có thể đã gửi lại rồi).', HttpStatus.NOT_FOUND, { id });
    }
    return { id, state: 'pending' };
  }

  /**
   * AOFP-330 — gửi theo thứ tự trong nhóm: còn dòng báo trạng thái ĐƠN cũ hơn của cùng nhóm đang chờ
   * thì để dòng này đợi (tránh website nhận "đã giao" trước "đang giao").
   */
  private async hasOlderPending(row: MarketplaceStatusOutboxDocument): Promise<boolean> {
    if (row.kind === 'return_status') return false;
    const older = await this.outboxModel.exists({
      _id: { $ne: row._id },
      order_group_id: row.order_group_id,
      kind: { $ne: 'return_status' },
      state: 'pending',
      event_time: { $lt: row.event_time },
    });
    return older !== null;
  }

  async processPending(now: Date = new Date()): Promise<WritebackRunResult> {
    const rows = await this.outboxModel
      .find({ state: 'pending', next_attempt_at: { $lte: now } })
      .sort({ event_time: 1 })
      .limit(BATCH_SIZE);

    const result: WritebackRunResult = { processed: 0, sent: 0, skipped: 0, retrying: 0, failed: 0 };
    // Token theo shop chỉ lấy 1 lần mỗi lượt (có thể phải làm mới token).
    const tokens = new Map<string, string>();

    for (const row of rows) {
      result.processed += 1;
      try {
        if (await this.hasOlderPending(row)) {
          result.skipped += 1;
          continue;
        }
        const outcome = await this.processOne(row, tokens);
        if (outcome === 'sent') result.sent += 1;
        else result.skipped += 1;
      } catch (error: unknown) {
        if (error instanceof WaitingForCarrierCodeError) {
          await this.outboxModel.updateOne(
            { _id: row._id, state: 'pending' },
            { $set: { last_error: error.message, next_attempt_at: new Date(now.getTime() + BACKOFF_BASE_MS) } },
          );
          result.retrying += 1;
          continue;
        }
        const message = error instanceof Error ? error.message : String(error);
        const attempts = row.attempts + 1;
        const giveUp = attempts >= MAX_WRITEBACK_ATTEMPTS;
        // 23/12/2026 — chỉ ghi lỗi khi dòng CÒN chờ: một back end khác dùng chung DB có thể vừa gửi xong dòng này.
        // Trước đây ghi đè "đã gửi" thành "chờ gửi lại" → các mốc sau (đang giao, đã giao) phải xếp hàng theo.
        const written = await this.outboxModel.updateOne(
          { _id: row._id, state: 'pending' },
          {
            $set: {
              attempts,
              last_error: message.slice(0, 500),
              state: giveUp ? 'failed' : 'pending',
              next_attempt_at: new Date(now.getTime() + backoffMs(attempts)),
            },
          },
        );
        if (written.matchedCount === 0) {
          result.skipped += 1;
          this.logger.warn(`Ghi ngược ${row.idempotency_key} lỗi ở máy này nhưng nơi khác đã gửi xong — bỏ qua. ${message}`);
          continue;
        }
        if (giveUp) {
          result.failed += 1;
          this.logger.error(`Ghi ngược ${row.idempotency_key} thất bại ${String(attempts)} lần — dừng. ${message}`);
          await this.notifyFailed(row, message);
        } else {
          result.retrying += 1;
          this.logger.warn(`Ghi ngược ${row.idempotency_key} lỗi (lần ${String(attempts)}): ${message}`);
        }
      }
    }
    return result;
  }

  private async processOne(
    row: MarketplaceStatusOutboxDocument,
    tokens: Map<string, string>,
  ): Promise<'sent' | 'skipped'> {
    // 21/12/2026 (Thuận chốt) — nhóm MẪU (dữ liệu demo, shop giả như DEMO-THUNG-3-NGUOI) không có website thật để
    // nhận: bỏ qua ngay, không thử 8 lần, không báo Admin (trước đây mỗi lần đổi trạng thái sinh 1 chuông đỏ).
    if (this.groupModel && (await this.groupModel.exists({ _id: row.order_group_id, is_demo: true }))) {
      await this.markDone(row, 'skipped', 'Nhóm mẫu trình diễn — không báo website.');
      return 'skipped';
    }
    if (row.kind === 'return_status') return this.processReturn(row, tokens);

    // 28/10/2026 (G2) — trạng thái giao của RIÊNG 1 đơn (sự kiện hãng theo kiện của đơn đó).
    if (row.order_id && row.shipment_id) return this.processShipmentOrder(row, tokens);
    if (row.order_id) return this.processSingleOrder(row, tokens);
    // Chỉ đơn website (AURELLE, Chợ Phiên — AOFP-393: một nhóm có thể gộp đơn của cả hai)
    // còn hiệu lực — đơn đã hủy không cần báo "đã đóng gói/giao". Mỗi đơn báo về đúng sàn của nó.
    const orders = await this.orderModel
      .find({
        consolidated_group_id: row.order_group_id,
        platform: { $in: STOREFRONT_PLATFORMS },
        status: { $ne: OrderStatus.CANCELED },
        // 21/10/2026 — đơn thay thế khi đổi hàng (mã EXC-...) không có trên website → không báo.
        origin: { $ne: 'replacement' },
      })
      .select('_id platform platform_order_id shop_id')
      .lean();
    // 22/10/2026 — đơn thay thế (EXC-…) của yêu cầu ĐỔI HÀNG khách gửi trên AURELLE: không
    // có đơn trên website, nên báo mốc giao về đúng yêu cầu đổi hàng (khách xem hàng đổi đi đâu).
    const exchangeStatus = isExchangeShipmentStatus(row.status) ? row.status : null;
    const replacements = exchangeStatus
      ? await this.orderModel
        .find({
          consolidated_group_id: row.order_group_id,
          platform: { $in: STOREFRONT_PLATFORMS },
          status: { $ne: OrderStatus.CANCELED },
          origin: 'replacement',
          source_return_id: { $ne: null },
        })
        .select('_id platform shop_id source_return_id')
        .lean()
      : [];
    // Đơn gửi lại vì mất kiện: báo "đã tạo vận đơn" về đơn gốc của khách. Các mốc sau đó đi theo
    // từng đơn (LostParcelsService.pushOrderStatus) nên ở đây chỉ cần mốc này.
    const resends = row.status === 'shipped'
      ? await this.orderModel
        .find({
          consolidated_group_id: row.order_group_id,
          platform: { $in: STOREFRONT_PLATFORMS },
          status: { $ne: OrderStatus.CANCELED },
          resend_root_order_id: { $ne: null },
        })
        .select('_id platform shop_id resend_root_order_id')
        .lean()
      : [];
    if (orders.length === 0 && replacements.length === 0 && resends.length === 0) {
      await this.markDone(row, 'skipped', null);
      return 'skipped';
    }

    const shipment = row.shipment_id
      ? await this.shipmentModel
        .findById(row.shipment_id)
        .select('tracking_code trip_code carrier_name carrier_kind carrier_parcels carrier_booking_error shipper_name shipper_phone')
        .lean()
      : null;
    // 21/10/2026 — vận đơn qua hãng thật (GHN) được đặt NGOÀI transaction, ngay sau dòng
    // "shipped" này. Chưa có mã hãng và chưa báo lỗi đặt → hẹn lượt sau (backoff 30 s),
    // để khách thấy mã GHN thay vì mã nội bộ.
    if (
      row.status === 'shipped'
      && shipment?.carrier_kind === 'live'
      && !shipment.carrier_booking_error
      && !(shipment.carrier_parcels ?? []).some((p) => p.carrier_order_code)
    ) {
      throw new WaitingForCarrierCodeError();
    }

    // 28/10/2026 (G2) — vận đơn hãng có kiện theo đơn: đơn mà các kiện của nó đã giao xong
    // không nhận trạng thái gộp khác "đã giao" (VD kho quét nhận hàng hoàn của kiện đơn B
    // thì đơn A đã giao không bị báo "đã hoàn").
    const deliveredAlready = (orderId: unknown): boolean =>
      row.status !== 'delivered'
      && (shipment?.carrier_parcels?.length ?? 0) > 0
      && carrierStatusOfOrder(shipment?.carrier_parcels ?? [], String(orderId)) === ShipmentStatus.DELIVERED;
    let ordersSent = 0;
    for (const order of orders) {
      if (deliveredAlready(order._id)) continue;
      const adapter = this.adapters[order.platform];
      if (!adapter?.updateOrderStatus) continue;
      const token = await this.tokenFor(order.platform, order.shop_id, tokens);
      ordersSent += 1;
      await adapter.updateOrderStatus(token, {
        orderId: order.platform_order_id,
        status: row.status,
        eventTime: row.event_time,
        trackingCode: shipment ? trackingCodeForOrder(shipment, order._id) : undefined,
        tripCode: shipment?.trip_code ?? undefined,
        carrier: shipment?.carrier_name ?? undefined,
        // 29/10/2026 — hỏa tốc: người giao cho khách liên hệ (01/12/2026: tài xế Ahamove).
        shipperName: shipment?.shipper_name ?? undefined,
        shipperPhone: shipment?.shipper_phone ?? undefined,
        reason: row.status === 'failed_delivery' ? (row.reason ?? 'Giao không thành công') : undefined,
        idempotencyKey: `${row.idempotency_key}:${order.platform_order_id}`,
        sharedDelivery: row.status === 'shipped' ? await this.sharedDeliveryOf(shipment, String(order._id)) : undefined,
      });
    }
    let exchangeSent = 0;
    for (const order of replacements) {
      if (deliveredAlready(order._id)) continue;
      if (await this.sendExchange(row, tokens, shipment, order)) exchangeSent += 1;
    }
    for (const order of resends) {
      const root = await this.orderModel
        .findOne({ _id: order.resend_root_order_id, status: { $ne: OrderStatus.CANCELED } })
        .select('platform_order_id')
        .lean();
      const adapter = this.adapters[order.platform];
      if (!root || !adapter?.updateOrderStatus) continue;
      await adapter.updateOrderStatus(await this.tokenFor(order.platform, order.shop_id, tokens), {
        orderId: root.platform_order_id,
        status: row.status,
        eventTime: row.event_time,
        trackingCode: shipment ? trackingCodeForOrder(shipment, order._id) : undefined,
        carrier: shipment?.carrier_name ?? undefined,
        idempotencyKey: `${row.idempotency_key}:${root.platform_order_id}`,
      });
      ordersSent += 1;
    }
    if (ordersSent === 0 && exchangeSent === 0) {
      await this.markDone(row, 'skipped', 'Đơn thay thế không gắn yêu cầu đổi hàng của khách trên sàn.');
      return 'skipped';
    }
    await this.markDone(row, 'sent', null);
    return 'sent';
  }

  /**
   * Các đơn khác nằm chung kiện với đơn này và số tiền shipper thu. Chỉ báo số tiền khi mọi hàng của
   * các đơn đó nằm gọn trong MỘT kiện: nhiều kiện thì shipper thu nhiều lần, một con số sẽ gây hiểu nhầm.
   */
  private async sharedDeliveryOf(
    shipment: ShipmentForWriteback | null,
    orderId: string,
  ): Promise<{ orders: { number: string; shop: string }[]; collect_amount: number | null } | undefined> {
    const shared = (shipment?.carrier_parcels ?? []).filter(
      (p) => carrierParcelHasOrder(p, orderId) && carrierParcelOrderIds(p).length > 1,
    );
    if (shared.length === 0) return undefined;
    const others = [...new Set(shared.flatMap((p) => carrierParcelOrderIds(p).map(String)))].filter((id) => id !== orderId);
    const orders = await this.orderModel
      .find({ _id: { $in: others.map((id) => new Types.ObjectId(id)) }, status: { $ne: OrderStatus.CANCELED } })
      .select('platform platform_order_id platform_order_number')
      .lean();
    if (orders.length === 0) return undefined;
    const together = [orderId, ...others];
    const parcels = (shipment?.carrier_parcels ?? []).filter((p) => together.some((id) => carrierParcelHasOrder(p, id)));
    // Kiện chưa đặt được ở hãng thì chưa chắc số thu: không báo số tiền còn hơn báo thiếu.
    const only = parcels.length === 1 ? parcels[0] : undefined;
    const collect = only?.carrier_order_code ? (only.cod_amount ?? 0) : 0;
    return {
      orders: orders.map((o) => ({ number: o.platform_order_number ?? o.platform_order_id, shop: PLATFORM_LABELS[o.platform] })),
      collect_amount: collect > 0 ? collect : null,
    };
  }

  /**
   * Báo hành trình giao hàng ĐỔI (đơn thay thế EXC-…) về đúng yêu cầu đổi hàng khách gửi trên sàn.
   * Trả false khi không có gì để báo (trạng thái không thuộc từ vựng đổi hàng / phiếu không phải của sàn).
   */
  private async sendExchange(
    row: MarketplaceStatusOutboxDocument,
    tokens: Map<string, string>,
    shipment: ShipmentForWriteback | null,
    order: { _id: unknown; platform: MarketplacePlatform; source_return_id?: unknown },
  ): Promise<boolean> {
    const exchangeStatus = isExchangeShipmentStatus(row.status) ? row.status : null;
    const adapter = this.adapters[order.platform];
    if (!exchangeStatus || !adapter?.updateExchangeShipment || !order.source_return_id) return false;
    const rma = await this.returnModel
      .findById(order.source_return_id)
      .select('source external_ref type shop_id')
      .lean();
    if (rma?.source !== 'marketplace' || !rma.external_ref || rma.type !== ReturnType.EXCHANGE) return false;
    const token = await this.tokenFor(order.platform, rma.shop_id, tokens);
    await adapter.updateExchangeShipment(token, {
      returnId: rma.external_ref,
      status: exchangeStatus,
      eventTime: row.event_time,
      carrier: shipment?.carrier_name ?? undefined,
      trackingCode: shipment ? trackingCodeForOrder(shipment, order._id) : undefined,
      reason: exchangeStatus === 'failed_delivery' ? (row.reason ?? 'Giao không thành công') : undefined,
      idempotencyKey: `${row.idempotency_key}:exchange:${rma.external_ref}`,
    });
    return true;
  }

  /**
   * 28/10/2026 (G2) — Trạng thái giao của RIÊNG 1 đơn trong vận đơn hãng (mỗi đơn 1 vận đơn hãng):
   * gửi kèm mã vận đơn của đúng đơn đó. Đơn thay thế (đổi hàng) báo về yêu cầu đổi hàng.
   */
  private async processShipmentOrder(
    row: MarketplaceStatusOutboxDocument,
    tokens: Map<string, string>,
  ): Promise<'sent' | 'skipped'> {
    const order = await this.orderModel
      .findOne({ _id: row.order_id, platform: { $in: STOREFRONT_PLATFORMS }, status: { $ne: OrderStatus.CANCELED } })
      .select('_id platform platform_order_id shop_id origin source_return_id')
      .lean();
    if (!order) {
      await this.markDone(row, 'skipped', 'Không phải đơn website còn hiệu lực để báo ngược.');
      return 'skipped';
    }
    const shipment = await this.shipmentModel
      .findById(row.shipment_id)
      .select('tracking_code trip_code carrier_name carrier_kind carrier_parcels carrier_booking_error shipper_name shipper_phone')
      .lean();
    // Giao lại: hãng được đặt ngay SAU khi ghi dòng này. Chờ có mã mới để khách không thấy mã cũ.
    const again = row.redelivery && row.status === 'shipped'
      ? (shipment?.carrier_parcels ?? []).find((p) => p.parcel_no === row.redelivery?.parcel_no)
      : undefined;
    if (again && !again.carrier_order_code && !again.booking_error) throw new WaitingForCarrierCodeError();
    const redelivery = redeliveryOf(row);
    if (order.origin === 'replacement') {
      const sent = await this.sendExchange(row, tokens, shipment, order);
      await this.markDone(row, sent ? 'sent' : 'skipped', sent ? null : 'Đơn thay thế không có yêu cầu đổi hàng của sàn để báo.');
      return sent ? 'sent' : 'skipped';
    }
    const adapter = this.adapters[order.platform];
    if (!adapter?.updateOrderStatus) {
      await this.markDone(row, 'skipped', `Adapter ${order.platform} chưa hỗ trợ updateOrderStatus.`);
      return 'skipped';
    }
    const token = await this.tokenFor(order.platform, order.shop_id, tokens);
    await adapter.updateOrderStatus(token, {
      orderId: order.platform_order_id,
      status: row.status,
      eventTime: row.event_time,
      trackingCode: again?.carrier_order_code ?? (shipment ? trackingCodeForOrder(shipment, order._id) : undefined),
      tripCode: shipment?.trip_code ?? undefined,
      carrier: shipment?.carrier_name ?? undefined,
      shipperName: shipment?.shipper_name ?? undefined,
      shipperPhone: shipment?.shipper_phone ?? undefined,
      reason: row.status === 'failed_delivery' ? (row.reason ?? 'Giao không thành công') : row.shipped_items?.length ? (row.reason ?? undefined) : undefined,
      idempotencyKey: `${row.idempotency_key}:${order.platform_order_id}`,
      sharedDelivery: row.status === 'shipped' ? await this.sharedDeliveryOf(shipment, String(order._id)) : undefined,
      ...(redelivery ? { redelivery } : {}),
      // Khách chỉ nhận được một phần đơn: số nhận được và số tiền đã trả.
      ...(row.shipped_items?.length
        ? {
            items: row.shipped_items.map((i) => ({ sku: i.sku, shipped_quantity: i.shipped_quantity })),
            collectedAmount: row.collected_amount ?? undefined,
          }
        : {}),
    });
    await this.markDone(row, 'sent', null);
    return 'sent';
  }

  /**
   * 22/10/2026 — Sự kiện của RIÊNG 1 đơn (người bán hủy / giao thiếu): gửi đúng đơn đó, kể cả
   * khi đơn đã ở trạng thái hủy (chính sự kiện hủy cần báo cho khách).
   */
  private async processSingleOrder(
    row: MarketplaceStatusOutboxDocument,
    tokens: Map<string, string>,
  ): Promise<'sent' | 'skipped'> {
    const order = await this.orderModel
      .findOne({ _id: row.order_id, platform: { $in: STOREFRONT_PLATFORMS }, origin: { $ne: 'replacement' } })
      .select('_id platform platform_order_id shop_id')
      .lean();
    const adapter = order ? this.adapters[order.platform] : undefined;
    if (!order || !adapter?.updateOrderStatus) {
      await this.markDone(row, 'skipped', 'Không phải đơn website để báo ngược.');
      return 'skipped';
    }
    const token = await this.tokenFor(order.platform, order.shop_id, tokens);
    await adapter.updateOrderStatus(token, {
      orderId: order.platform_order_id,
      status: row.status,
      eventTime: row.event_time,
      reason: row.reason ?? undefined,
      idempotencyKey: `${row.idempotency_key}:${order.platform_order_id}`,
      ...(redeliveryOf(row) ? { redelivery: redeliveryOf(row) } : {}),
      items: row.shipped_items?.length ? row.shipped_items.map((i) => ({ sku: i.sku, shipped_quantity: i.shipped_quantity })) : undefined,
      confirmDeadline: row.confirm_deadline_at ?? undefined,
      missingItems: row.missing_items?.length ? row.missing_items.map((i) => ({ sku: i.sku, missing_quantity: i.missing_quantity })) : undefined,
      lostParcel: row.lost_parcel
        ? {
            id: row.lost_parcel.id,
            ...(row.lost_parcel.items?.length ? { items: row.lost_parcel.items.map((i) => ({ sku: i.sku, quantity: i.quantity })) } : {}),
            ...(typeof row.lost_parcel.in_stock === 'boolean' ? { in_stock: row.lost_parcel.in_stock } : {}),
            ...(row.lost_parcel.decision ? { decision: row.lost_parcel.decision } : {}),
          }
        : undefined,
    });
    await this.markDone(row, 'sent', null);
    return 'sent';
  }

  /** Kết quả xử lý phiếu trả hàng của khách → báo ngược cho sàn (duyệt/từ chối/nhận hàng/xong/hủy). */
  private async processReturn(
    row: MarketplaceStatusOutboxDocument,
    tokens: Map<string, string>,
  ): Promise<'sent' | 'skipped'> {
    const rma = row.return_request_id ? await this.returnModel.findById(row.return_request_id).lean() : null;
    // Chỉ phiếu do khách gửi trên sàn mới có đích để báo.
    const target = rma?.source === 'marketplace' ? rma : null;
    const adapter = target ? this.adapters[target.platform] : undefined;
    if (!target?.external_ref || !adapter?.updateReturnStatus) {
      await this.markDone(row, 'skipped', 'Không có phiếu trả hàng của sàn để báo ngược.');
      return 'skipped';
    }
    const token = await this.tokenFor(target.platform, target.shop_id, tokens);
    await adapter.updateReturnStatus(token, {
      returnId: target.external_ref,
      status: row.status,
      eventTime: row.event_time,
      rmaCode: target.rma_code,
      decisionNote: row.note,
      ...(row.status === 'closed' && target.refund_items?.length
        ? { refundItems: target.refund_items.map((i) => ({ sellerSku: i.seller_sku, quantity: i.quantity })) }
        : {}),
      idempotencyKey: row.idempotency_key,
    });
    await this.markDone(row, 'sent', null);
    return 'sent';
  }

  private async tokenFor(platform: MarketplacePlatform, shopId: string, cache: Map<string, string>): Promise<string> {
    const key = `${platform}:${shopId}`;
    const cached = cache.get(key);
    if (cached) return cached;
    const token = await this.marketplaceIntegrationService.getValidAccessToken(shopId, platform);
    cache.set(key, token);
    return token;
  }

  /** AOFP-330 — báo Admin 1 dòng báo website đã dừng (trước đây chỉ ghi log, không ai biết). */
  private async notifyFailed(row: MarketplaceStatusOutboxDocument, message: string): Promise<void> {
    if (!this.notificationsService) return;
    try {
      await this.notificationsService.notify({
        recipientRole: UserRole.ADMIN,
        type: NotificationType.SYNC_FAILED,
        // 21/12/2026 (Thuận chốt) — hạ từ critical xuống warning: không vào tab Khẩn, không gửi email ngay
        // (chỉ trong app + email tổng hợp 08:00 theo notification-email-policy). Khung "Báo website lỗi" giữ nguyên.
        severity: 'warning',
        title: `Báo website thất bại: "${row.status}"`,
        message: `Đã thử ${String(MAX_WRITEBACK_ATTEMPTS)} lần không gửi được trạng thái "${row.status}" lên website (${message.slice(0, 200)}). Vào Kết nối sàn → Báo website lỗi để bấm "Gửi lại".`,
        relatedEntityType: 'order_group',
        relatedEntityId: String(row.order_group_id),
        email: {
          intro: `Hệ thống đã thử ${String(MAX_WRITEBACK_ATTEMPTS)} lần nhưng không gửi được trạng thái đơn lên website.`,
          facts: [['Trạng thái cần gửi', row.status], ['Lỗi', message.slice(0, 200)]],
          action: 'Vào Kết nối sàn → Báo website lỗi, bấm "Gửi lại".',
        },
      });
    } catch (error: unknown) {
      this.logger.warn(`Gửi thông báo báo-website-lỗi thất bại: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  private async markDone(
    row: MarketplaceStatusOutboxDocument,
    state: 'sent' | 'skipped',
    note: string | null,
  ): Promise<void> {
    await this.outboxModel.updateOne(
      { _id: row._id },
      { $set: { state, sent_at: new Date(), last_error: note } },
    );
  }
}

export function backoffMs(attempts: number): number {
  return Math.min(BACKOFF_MAX_MS, BACKOFF_BASE_MS * 2 ** Math.max(0, attempts - 1));
}
