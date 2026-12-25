import { BadRequestException, ConflictException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { SF_ERROR_CODES, sfError } from './storefront.errors';
import {
  OPEN_RETURN_STATUS_VALUES,
  StorefrontOrder,
  StorefrontOrderDocument,
  StorefrontOrderEvent,
  StorefrontOrderEventDocument,
  StorefrontOrderItem,
  StorefrontInventoryStock,
  StorefrontInventoryStockDocument,
  StorefrontOrderItemDocument,
  StorefrontProductVariant,
  StorefrontProductVariantDocument,
  StorefrontReturnRequest,
  StorefrontReturnRequestDocument,
} from './schemas/storefront.schema';
import { CreateStorefrontReturnDto } from './dto/storefront.dto';
import { AurelleWebhookPublisher } from './aurelle-webhook.publisher';
import {
  computeReturnRefund,
  EXCHANGE_SHIPMENT_LABELS,
  SHOP_FAULT_RETURN_REASONS,
  STOREFRONT_RETURN_LABELS,
  STOREFRONT_RETURN_REASON_LABELS,
} from './aurelle-return-api';
import { sellableQuantity } from './storefront-stock.util';
import { STOREFRONT_RETURN_WINDOW_DAYS } from './storefront-returns.constants';
import { StorefrontCustomerMailer } from './storefront-customer-mailer';

/** Cùng hạn với phía kho (RETURN_WINDOW_DAYS = 15 ngày kể từ khi nhận hàng). */
export { STOREFRONT_RETURN_WINDOW_DAYS };
const DAY_MS = 86_400_000;

type OrderLine = Pick<
  StorefrontOrderItem,
  'order_id' | 'sku_snapshot' | 'product_name_snapshot' | 'variant_snapshot' | 'image_snapshot' | 'quantity' | 'line_total'
>;

/** Tra nhãn theo chuỗi bất kỳ (dữ liệu cũ có thể có giá trị lạ) — không có thì trả lại chính giá trị đó. */
function lookup(labels: Record<string, string>, key: string): string {
  return (labels as Record<string, string | undefined>)[key] ?? key;
}

/**
 * 20/10/2026 — Khách tự gửi yêu cầu trả hàng. Website CHỈ ghi nhận yêu cầu và báo OptiPack
 * (webhook `return_requested`); OptiPack kéo qua Open API, kiểm tra lại điều kiện phía kho,
 * rồi báo kết quả duyệt/từ chối/nhận hàng ngược lại (`/reverse/order/update`).
 * 21/10/2026 — khách tự hủy
 * yêu cầu khi cửa hàng chưa xử lý (`requested`).
 */
@Injectable()
export class StorefrontReturnsService {
  constructor(
    @InjectModel(StorefrontOrder.name) private readonly orderModel: Model<StorefrontOrderDocument>,
    @InjectModel(StorefrontOrderItem.name) private readonly itemModel: Model<StorefrontOrderItemDocument>,
    @InjectModel(StorefrontReturnRequest.name) private readonly returnModel: Model<StorefrontReturnRequestDocument>,
    @InjectModel(StorefrontOrderEvent.name) private readonly eventModel: Model<StorefrontOrderEventDocument>,
    private readonly webhookPublisher: AurelleWebhookPublisher,
    // 16/12/2026 — email "Đã nhận yêu cầu trả hàng". Optional: spec cũ dựng service bằng new.
    @Optional() private readonly customerMailer?: StorefrontCustomerMailer,
    @Optional() @InjectModel(StorefrontProductVariant.name) private readonly variantModel?: Model<StorefrontProductVariantDocument>,
    @Optional() @InjectModel(StorefrontInventoryStock.name) private readonly stockModel?: Model<StorefrontInventoryStockDocument>,
  ) {}

  async create(customerId: string, orderId: string, dto: CreateStorefrontReturnDto) {
    const order = Types.ObjectId.isValid(orderId)
      ? await this.orderModel.findOne({ _id: orderId, customer_id: new Types.ObjectId(customerId) })
      : null;
    if (!order) throw new NotFoundException(sfError(SF_ERROR_CODES.ORDER_NOT_FOUND, 'Không tìm thấy đơn hàng'));

    if (order.fulfillment_status !== 'delivered') {
      throw new ConflictException(
        sfError(SF_ERROR_CODES.RETURN_ORDER_NOT_DELIVERED, 'Chỉ gửi yêu cầu trả hàng được sau khi bạn đã nhận hàng.'),
      );
    }
    const deliveredAt = order.fulfillment_updated_at ?? order.updated_at ?? new Date();
    if (Date.now() - deliveredAt.getTime() > STOREFRONT_RETURN_WINDOW_DAYS * DAY_MS) {
      throw new ConflictException(
        sfError(SF_ERROR_CODES.RETURN_WINDOW_EXPIRED, `Đã quá ${String(STOREFRONT_RETURN_WINDOW_DAYS)} ngày kể từ khi nhận hàng nên không thể trả hàng.`),
      );
    }
    if (await this.returnModel.exists({ order_id: order._id, status: { $in: [...OPEN_RETURN_STATUS_VALUES] } })) {
      throw new ConflictException(sfError(SF_ERROR_CODES.RETURN_OPEN_EXISTS, 'Đơn hàng này đang có một yêu cầu trả hàng chưa xử lý xong.'));
    }

    await this.assertItemsReturnable(order._id, dto);
    if (dto.type === 'exchange') await this.assertExchangeable(dto);

    let created: StorefrontReturnRequestDocument;
    try {
      created = await this.returnModel.create({
        customer_id: new Types.ObjectId(customerId),
        order_id: order._id,
        public_order_id: order.public_order_id,
        type: dto.type,
        items: dto.items.map((item) => ({ sku: item.sku, quantity: item.quantity, reason_code: item.reason_code })),
        exchange_items: dto.type === 'exchange' ? dto.items.map((item) => ({ sku: item.sku, quantity: item.quantity })) : [],
        customer_note: dto.customer_note?.trim() ?? '',
      });
    } catch (error: unknown) {
      // Hai lần bấm cùng lúc: index duy nhất theo đơn chặn lần thứ hai.
      if (typeof error === 'object' && error !== null && 'code' in error && (error as { code?: unknown }).code === 11000) {
        throw new ConflictException(sfError(SF_ERROR_CODES.RETURN_OPEN_EXISTS, 'Đơn hàng này đang có một yêu cầu trả hàng chưa xử lý xong.'));
      }
      throw error;
    }

    await this.eventModel.create({
      order_id: order._id,
      public_order_id: order.public_order_id,
      status: 'return_requested',
      label: STOREFRONT_RETURN_LABELS.requested,
      reason: dto.customer_note?.trim() ? dto.customer_note.trim() : null,
      occurred_at: new Date(),
      source: 'customer',
      idempotency_key: null,
    });
    if (order.public_order_id !== null) {
      this.webhookPublisher.notifyReturnRequested(order.public_order_id, created._id.toString());
    }
    this.customerMailer?.returnRequested(order, created);
    return this.toResponse(created, order.order_number, await this.itemModel.find({ order_id: order._id }).lean());
  }

  async list(customerId: string) {
    const returns = await this.returnModel
      .find({ customer_id: new Types.ObjectId(customerId) })
      .sort({ created_at: -1 })
      .limit(50);
    const orders = await this.orderModel
      .find({ _id: { $in: returns.map((r) => r.order_id) } })
      .select('order_number')
      .lean();
    const numbers = new Map(orders.map((o) => [o._id.toString(), o.order_number]));
    const lines = await this.itemModel.find({ order_id: { $in: returns.map((r) => r.order_id) } }).lean();
    return returns.map((r) =>
      this.toResponse(r, numbers.get(r.order_id.toString()) ?? '', lines.filter((line) => String(line.order_id) === String(r.order_id))),
    );
  }

  async findOne(customerId: string, id: string) {
    const doc = Types.ObjectId.isValid(id)
      ? await this.returnModel.findOne({ _id: id, customer_id: new Types.ObjectId(customerId) })
      : null;
    if (!doc) throw new NotFoundException(sfError(SF_ERROR_CODES.RETURN_NOT_FOUND, 'Không tìm thấy yêu cầu trả hàng'));
    const order = await this.orderModel.findById(doc.order_id).select('order_number').lean();
    const events = await this.eventModel
      .find({ order_id: doc.order_id, status: /^return_/ })
      .sort({ occurred_at: 1 })
      .limit(50)
      .lean();
    return {
      ...this.toResponse(doc, order?.order_number ?? '', await this.itemModel.find({ order_id: doc.order_id }).lean()),
      events: events.map((event) => ({
        label: event.label,
        reason: event.reason,
        occurredAt: event.occurred_at,
        source: event.source,
        trackingCode: event.tracking_code, // 22/10/2026 — mã vận đơn hàng đổi
      })),
    };
  }

  /**
   * 21/10/2026 — Khách tự hủy yêu cầu trả hàng. Chỉ khi cửa hàng CHƯA xử lý (`requested`);
   * đổi trạng thái có điều kiện nên bấm 2 lần / đua với kết quả duyệt vẫn chỉ 1 bên thắng.
   * Báo OptiPack (webhook `return_canceled`) để hủy phiếu bên kho; webhook mất thì cron kéo bù.
   */
  async cancel(customerId: string, id: string) {
    const customer = new Types.ObjectId(customerId);
    const doc = Types.ObjectId.isValid(id)
      ? await this.returnModel.findOneAndUpdate(
        { _id: id, customer_id: customer, status: 'requested' },
        { $set: { status: 'canceled', status_updated_at: new Date() } },
        { returnDocument: 'after' },
      )
      : null;
    if (!doc) {
      const exists = Types.ObjectId.isValid(id) ? await this.returnModel.exists({ _id: id, customer_id: customer }) : null;
      if (!exists) throw new NotFoundException(sfError(SF_ERROR_CODES.RETURN_NOT_FOUND, 'Không tìm thấy yêu cầu trả hàng'));
      throw new ConflictException(
        sfError(SF_ERROR_CODES.RETURN_NOT_CANCELLABLE, 'Cửa hàng đã xử lý yêu cầu này nên không thể tự hủy — vui lòng liên hệ cửa hàng.'),
      );
    }
    await this.eventModel.create({
      order_id: doc.order_id,
      public_order_id: doc.public_order_id,
      status: 'return_canceled',
      label: STOREFRONT_RETURN_LABELS.canceled,
      reason: 'Bạn đã hủy yêu cầu',
      occurred_at: new Date(),
      source: 'customer',
      idempotency_key: null,
    });
    if (doc.public_order_id !== null) this.webhookPublisher.notifyReturnCanceled(doc.public_order_id, doc._id.toString());
    const order = await this.orderModel.findById(doc.order_id).select('order_number').lean();
    return this.toResponse(doc, order?.order_number ?? '', await this.itemModel.find({ order_id: doc.order_id }).lean());
  }

  /** Đổi hàng = giao lại đúng sản phẩm đã mua: chỉ khi lỗi thuộc về cửa hàng và còn đủ hàng. */
  private async assertExchangeable(dto: CreateStorefrontReturnDto): Promise<void> {
    if (!dto.items.every((item) => SHOP_FAULT_RETURN_REASONS.includes(item.reason_code))) {
      throw new BadRequestException(
        sfError(SF_ERROR_CODES.EXCHANGE_INVALID, 'Cửa hàng chỉ đổi sản phẩm khi hàng lỗi, giao sai hoặc không đúng mô tả.'),
      );
    }
    const variants = (await this.variantModel?.find({ sku: { $in: dto.items.map((item) => item.sku) } }).lean()) ?? [];
    const stocks = (await this.stockModel?.find({ variant_id: { $in: variants.map((variant) => variant._id) } }).lean()) ?? [];
    for (const item of dto.items) {
      const variant = variants.find((row) => row.sku === item.sku);
      const available = stocks
        .filter((row) => String(row.variant_id) === String(variant?._id))
        .reduce((sum, row) => sum + sellableQuantity(variant, row), 0);
      if (!variant?.is_active || available < item.quantity) {
        throw new BadRequestException(
          sfError(SF_ERROR_CODES.OUT_OF_STOCK, `"${variant?.variant_name ?? item.sku}" không còn đủ hàng để đổi. Vui lòng chọn hoàn tiền.`),
        );
      }
    }
  }

  /** Món phải thuộc đơn, không khai trùng, không vượt số lượng còn được trả (trừ các phiếu trước đã duyệt/đang xử lý). */
  private async assertItemsReturnable(orderId: Types.ObjectId, dto: CreateStorefrontReturnDto): Promise<void> {
    const items = await this.itemModel.find({ order_id: orderId }).lean();
    const remaining = new Map<string, number>();
    for (const item of items) remaining.set(item.sku_snapshot, (remaining.get(item.sku_snapshot) ?? 0) + item.quantity);

    const earlier = await this.returnModel
      .find({ order_id: orderId, status: { $nin: ['rejected', 'canceled'] } })
      .select('items')
      .lean();
    for (const request of earlier) {
      for (const item of request.items) remaining.set(item.sku, (remaining.get(item.sku) ?? 0) - item.quantity);
    }

    const seen = new Set<string>();
    for (const item of dto.items) {
      const max = remaining.get(item.sku);
      if (seen.has(item.sku) || max === undefined || item.quantity > max) {
        throw new BadRequestException(
          sfError(
            SF_ERROR_CODES.RETURN_INVALID_ITEMS,
            `Sản phẩm "${item.sku}" không thuộc đơn hàng, bị chọn trùng, hoặc vượt số lượng còn được trả (${String(Math.max(max ?? 0, 0))}).`,
          ),
        );
      }
      seen.add(item.sku);
    }

    // 21/12/2026 — chỉ nhận trả TOÀN BỘ đơn: mọi sản phẩm đã giao phải có mặt, đúng số lượng còn lại.
    // Phần người bán báo giao thiếu (short_quantity) khách chưa nhận nên không tính vào số phải trả.
    const requested = new Map(dto.items.map((item) => [item.sku, item.quantity]));
    const mustReturn = new Map<string, number>();
    for (const item of items) {
      const delivered = item.quantity - ((item.short_quantity as number | undefined) ?? 0);
      mustReturn.set(item.sku_snapshot, (mustReturn.get(item.sku_snapshot) ?? 0) + delivered);
    }
    for (const request of earlier) {
      for (const item of request.items) mustReturn.set(item.sku, (mustReturn.get(item.sku) ?? 0) - item.quantity);
    }
    const missing = [...mustReturn].filter(([sku, quantity]) => quantity > 0 && requested.get(sku) !== quantity);
    if (missing.length > 0) {
      throw new BadRequestException(
        sfError(
          SF_ERROR_CODES.RETURN_PARTIAL_NOT_ALLOWED,
          'Cửa hàng chỉ nhận trả toàn bộ đơn hàng. Vui lòng trả đủ tất cả sản phẩm, đúng số lượng đã nhận.',
        ),
      );
    }
  }

  /** `lines` = hàng của đơn gốc: lấy tên, ảnh, đơn giá từng món và tính tiền hoàn dự kiến. */
  private toResponse(doc: StorefrontReturnRequestDocument, orderNumber: string, lines: OrderLine[]) {
    const lineOf = (sku: string): OrderLine | undefined =>
      lines.find((line) => line.sku_snapshot.trim().toUpperCase() === sku.trim().toUpperCase());
    const decided = doc.refund_items && doc.refund_items.length > 0 ? doc.refund_items : null;
    const refunded = (item: { sku: string; quantity: number }): { sku: string; quantity: number } => ({
      sku: item.sku,
      quantity: decided ? (decided.find((row) => row.sku === item.sku)?.quantity ?? 0) : item.quantity,
    });
    // Từ chối / đã hủy / đổi hàng thì không có tiền hoàn; đã đóng thì dùng số đã chốt (`refundAmount`).
    const expects = doc.type !== 'exchange' && ['requested', 'approved', 'received'].includes(doc.status);
    return {
      id: doc.id,
      orderId: doc.order_id.toString(),
      orderNumber,
      type: doc.type,
      status: doc.status,
      statusLabel: lookup(STOREFRONT_RETURN_LABELS, doc.status),
      items: doc.items.map((item) => ({
        sku: item.sku,
        quantity: item.quantity,
        reasonCode: item.reason_code,
        reasonLabel: lookup(STOREFRONT_RETURN_REASON_LABELS, item.reason_code),
        name: lineOf(item.sku)?.product_name_snapshot ?? null,
        variant: lineOf(item.sku)?.variant_snapshot ?? null,
        image: lineOf(item.sku)?.image_snapshot ?? null,
        amount: doc.type === 'exchange' || !lineOf(item.sku) ? null : computeReturnRefund(doc.type, [refunded(item)], lines),
        // Số lượng được hoàn tiền theo kết quả kiểm; null = chưa kiểm hoặc hoàn đủ số trả.
        refundedQuantity: decided ? refunded(item).quantity : null,
      })),
      // 23/12/2026 — số tiền dự kiến hoàn khi yêu cầu còn đang xử lý (cùng công thức với lúc chốt, không gồm phí vận chuyển).
      expectedRefundAmount: expects ? computeReturnRefund(doc.type, doc.items, lines) : null,
      exchangeItems: doc.exchange_items.map((item) => ({ sku: item.sku, quantity: item.quantity })),
      // 22/10/2026 — hàng đổi đang được giao tới khách (null = chưa gửi).
      exchangeShipment: doc.exchange_shipment
        ? {
            status: doc.exchange_shipment.status,
            statusLabel: lookup(EXCHANGE_SHIPMENT_LABELS, doc.exchange_shipment.status),
            carrier: doc.exchange_shipment.carrier,
            trackingCode: doc.exchange_shipment.tracking_code,
            updatedAt: doc.exchange_shipment.updated_at,
          }
        : null,
      customerNote: doc.customer_note,
      rmaCode: doc.rma_code,
      decisionNote: doc.decision_note,
      // 22/10/2026 — số tiền hoàn khi yêu cầu hoàn tất (null = chưa hoàn tất / đổi hàng = 0)
      refundAmount: doc.refund_amount ?? null,
      refundedAt: doc.refunded_at ?? null,
      createdAt: doc.created_at ?? new Date(0),
      updatedAt: doc.updated_at ?? new Date(0),
    };
  }
}
