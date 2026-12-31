import { SF_ERROR_CODES, sfError } from './storefront.errors';
import { BadRequestException, ConflictException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  StorefrontCounter,
  StorefrontCounterDocument,
  StorefrontInventoryStock,
  StorefrontInventoryStockDocument,
  StorefrontOrderEvent,
  StorefrontOrderEventDocument,
  StorefrontReturnRequest,
  StorefrontReturnRequestDocument,
  OPEN_RETURN_STATUS_VALUES,
  StorefrontShipment,
  StorefrontShipmentDocument,
  StorefrontOrder,
  StorefrontOrderDocument,
  StorefrontOrderItem,
  StorefrontOrderItemDocument,
  StorefrontPayment,
  StorefrontPaymentDocument,
  StorefrontProduct,
  StorefrontProductDocument,
  StorefrontProductVariant,
  StorefrontProductVariantDocument,
} from './schemas/storefront.schema';
import { CheckoutDto } from './dto/storefront.dto';
import { AurelleWebhookPublisher } from './aurelle-webhook.publisher';
import { toOpenApiStatus } from './aurelle-open-api.mapper';
import { STOREFRONT_RETURN_LABELS } from './aurelle-return-api';
import { DEFAULT_STORE_CODE, storeCodes } from './store-context';
import { InjectStoreCode, storeModel } from './store-collections';
import { nextPublicOrderId, type CounterCollection } from './storefront-counter.util';
import { calculateOrderTotal, EXPRESS_SHIPPING_FEE, STANDARD_SHIPPING_FEE } from './storefront-pricing';
import { estimateParcel } from './estimate-parcel.util';
import { sellableQuantity } from './storefront-stock.util';
import { buildOrderProgress, orderDisplayStatus, type ProgressInput } from './storefront-order-progress';
import { estimateItemOf, StorefrontExpressService } from './storefront-express.service';
import { StorefrontCustomerMailer } from './storefront-customer-mailer';
import { DEFAULT_EXPRESS_WARDS } from './express-delivery-wards';
import { EXPRESS_UNAVAILABLE_TEXT, expressUnavailableReason, isExpressLate, promisedDeliveryAt } from './express-delivery.policy';
import { canCustomerCancel, CUSTOMER_CANCELLABLE_FILTER, isCancelLockedByPicking, PICKING_LOCK_MESSAGE } from './customer-cancel.util';

/** 23/12/2026 — kết quả trả hàng đã xong của 1 đơn. */
interface CompletedReturn {
  full: boolean;
  refundAmount: number;
}

@Injectable()
export class StorefrontOrdersService {
  constructor(
    @InjectModel(StorefrontOrder.name) private readonly orderModel: Model<StorefrontOrderDocument>,
    @InjectModel(StorefrontOrderItem.name) private readonly itemModel: Model<StorefrontOrderItemDocument>,
    @InjectModel(StorefrontPayment.name) private readonly paymentModel: Model<StorefrontPaymentDocument>,
    @InjectModel(StorefrontProductVariant.name) private readonly variantModel: Model<StorefrontProductVariantDocument>,
    @InjectModel(StorefrontProduct.name) private readonly productModel: Model<StorefrontProductDocument>,
    @InjectModel(StorefrontInventoryStock.name) private readonly stockModel: Model<StorefrontInventoryStockDocument>,
    @InjectModel(StorefrontCounter.name) private readonly counterModel: Model<StorefrontCounterDocument>,
    @InjectModel(StorefrontOrderEvent.name) private readonly eventModel: Model<StorefrontOrderEventDocument>,
    @InjectModel(StorefrontShipment.name) private readonly shipmentModel: Model<StorefrontShipmentDocument>,
    private readonly webhookPublisher: AurelleWebhookPublisher,
    // 21/10/2026 — để danh sách/chi tiết đơn biết đơn đang có yêu cầu trả hàng chưa xong (Optional: spec cũ dựng service bằng new).
    @Optional() @InjectModel(StorefrontReturnRequest.name) private readonly returnModel?: Model<StorefrontReturnRequestDocument>,
    // 29/10/2026 — danh sách phường giao hỏa tốc (Optional: spec cũ dựng service bằng new → dùng danh sách mặc định).
    @Optional() private readonly express?: StorefrontExpressService,
    @Optional() @InjectStoreCode() private readonly store: string = DEFAULT_STORE_CODE,
    // 16/12/2026 — email khách (đặt hàng thành công, khách hủy). Optional: spec cũ dựng service bằng new.
    @Optional() private readonly customerMailer?: StorefrontCustomerMailer,
  ) {}

  /** Yêu cầu trả hàng CHƯA xử lý xong của từng đơn (1 truy vấn cho cả danh sách). Mỗi đơn tối đa 1 phiếu mở (index duy nhất). */
  private async openReturnsByOrder(orderIds: Types.ObjectId[]): Promise<Map<string, { id: string; status: string; statusLabel: string }>> {
    const result = new Map<string, { id: string; status: string; statusLabel: string }>();
    if (!this.returnModel || orderIds.length === 0) return result;
    const rows = await this.returnModel
      .find({ order_id: { $in: orderIds }, status: { $in: [...OPEN_RETURN_STATUS_VALUES] } })
      .select('order_id status')
      .lean();
    for (const row of rows) {
      const status = row.status as keyof typeof STOREFRONT_RETURN_LABELS;
      result.set(String(row.order_id), { id: String(row._id), status, statusLabel: STOREFRONT_RETURN_LABELS[status] });
    }
    return result;
  }

  /**
   * 23/12/2026 — đơn khách ĐÃ TRẢ XONG (yêu cầu trả đã đóng; đổi hàng không tính). `full` = đã trả hết số đã nhận.
   * Cả danh sách tốn tối đa 2 truy vấn; không đơn nào từng trả thì chỉ 1.
   */
  private async completedReturnsByOrder(orderIds: Types.ObjectId[]): Promise<Map<string, CompletedReturn>> {
    const result = new Map<string, CompletedReturn>();
    if (!this.returnModel || orderIds.length === 0) return result;
    const rows = await this.returnModel
      .find({ order_id: { $in: orderIds }, status: 'closed', type: { $ne: 'exchange' } })
      .select('order_id items refund_amount')
      .lean();
    if (rows.length === 0) return result;
    const lines = await this.itemModel
      .find({ order_id: { $in: rows.map((row) => row.order_id) } })
      .select('order_id quantity short_quantity')
      .lean();
    for (const row of rows) {
      const key = String(row.order_id);
      const mine = rows.filter((other) => String(other.order_id) === key);
      const returned = mine.flatMap((other) => other.items).reduce((sum, item) => sum + item.quantity, 0);
      const received = lines
        .filter((line) => String(line.order_id) === key)
        .reduce((sum, line) => sum + line.quantity - ((line.short_quantity as number | undefined) ?? 0), 0);
      result.set(key, { full: returned >= received, refundAmount: mine.reduce((sum, other) => sum + (other.refund_amount ?? 0), 0) });
    }
    return result;
  }

  async checkout(customerId: string, dto: CheckoutDto) {
    if (!dto.items.length) throw new BadRequestException(sfError(SF_ERROR_CODES.CART_EMPTY, 'Giỏ hàng đang trống'));

    const customerObjectId = new Types.ObjectId(customerId);
    if (dto.client_order_id) {
      const existing = await this.orderModel.findOne({
        customer_id: customerObjectId,
        client_order_id: dto.client_order_id,
      });
      if (existing) return this.toResponse(existing);
    }

    const ids = dto.items.map((item) => new Types.ObjectId(item.variant_id));
    const variants = await this.variantModel.find({ _id: { $in: ids }, is_active: true });
    if (variants.length !== dto.items.length) throw new BadRequestException(sfError(SF_ERROR_CODES.VARIANT_UNAVAILABLE, 'Một sản phẩm không còn khả dụng'));

    const products = await this.productModel.find({
      _id: { $in: variants.map((variant) => variant.product_id) },
      status: 'active',
    });
    const productMap = new Map(products.map((product) => [product._id.toString(), product]));
    const stockMap = new Map(
      (await this.stockModel.find({ variant_id: { $in: ids } }))
        .map((stock) => [stock.variant_id.toString(), stock]),
    );

    const itemDocs = dto.items.map((input) => {
      const variant = variants.find((candidate) => candidate.id === input.variant_id);
      if (!variant) throw new NotFoundException(sfError(SF_ERROR_CODES.VARIANT_NOT_FOUND, 'Không tìm thấy biến thể'));
      const stock = stockMap.get(variant.id);
      // 22/10/2026 — chỉ bán SKU có tồn do kho OptiPack quản (xem `sellableQuantity`).
      const available = sellableQuantity(variant, stock);
      if (available < input.quantity) throw new BadRequestException(sfError(SF_ERROR_CODES.OUT_OF_STOCK, `SKU ${variant.sku} không đủ tồn kho`));
      const product = productMap.get(variant.product_id.toString());
      if (!product) throw new NotFoundException(sfError(SF_ERROR_CODES.PRODUCT_NOT_FOUND, 'Không tìm thấy sản phẩm'));
      return {
        product_id: product._id,
        variant_id: variant._id,
        sku_snapshot: variant.sku,
        product_name_snapshot: product.name,
        variant_snapshot: variant.variant_name,
        image_snapshot: variant.image_url ?? product.thumbnail_url,
        unit_price: variant.price,
        quantity: input.quantity,
        discount_amount: 0,
        line_total: variant.price * input.quantity,
      };
    });

    // 29/10/2026 — giao hỏa tốc: kiểm lại ở BE (phường trong danh sách + 8:00–14:00 thứ 2–7), không tin trình duyệt.
    const deliveryOption = dto.delivery_option ?? 'standard';
    const placedAt = new Date();
    // 01/12/2026 — phí hỏa tốc theo cước Ahamove (kho → địa chỉ khách), quá xa 3 giờ thì chặn.
    // 25/12/2026 — giao thường theo giá GHN báo; hãng không báo giá được → mức dự phòng.
    const subtotal = itemDocs.reduce((sum, item) => sum + item.line_total, 0);
    const address = dto.shipping_address;
    let carrierFee = deliveryOption === 'express' ? EXPRESS_SHIPPING_FEE : STANDARD_SHIPPING_FEE;
    if (deliveryOption === 'express') {
      if (this.express) {
        const quote = await this.express.expressQuote(
          { province: address.province, ward: address.ward, street: address.address_line, phone: address.phone, name: address.recipient_name },
          placedAt,
        );
        if (quote.reason) throw new BadRequestException(sfError(SF_ERROR_CODES.EXPRESS_UNAVAILABLE, EXPRESS_UNAVAILABLE_TEXT[quote.reason]));
        carrierFee = quote.listFeeVnd;
      } else {
        const reason = expressUnavailableReason(address.province, address.ward, placedAt, [...DEFAULT_EXPRESS_WARDS]);
        if (reason) throw new BadRequestException(sfError(SF_ERROR_CODES.EXPRESS_UNAVAILABLE, EXPRESS_UNAVAILABLE_TEXT[reason]));
      }
    } else if (this.express) {
      const parcel = estimateParcel(dto.items.flatMap((input) => {
        const variant = variants.find((candidate) => candidate.id === input.variant_id);
        return variant ? [estimateItemOf(variant, input.quantity)] : [];
      }));
      carrierFee = (await this.express.standardQuote({ province: address.province, ward: address.ward }, parcel, subtotal, placedAt)) ?? carrierFee;
    }
    // Khách đã thấy một giá trước khi bấm đặt: hãng vừa đổi giá thì báo lại, không âm thầm thu khác.
    if (dto.quoted_shipping_fee !== undefined && dto.quoted_shipping_fee !== carrierFee) {
      throw new ConflictException(sfError(SF_ERROR_CODES.SHIPPING_FEE_CHANGED, `Phí vận chuyển vừa đổi thành ${carrierFee.toLocaleString('vi-VN')}₫. Vui lòng xem lại rồi đặt hàng.`));
    }

    const discountAmount = 0;
    const { shippingFee, total } = calculateOrderTotal(subtotal, discountAmount, carrierFee);
    let order: StorefrontOrderDocument;
    try {
      order = await this.orderModel.create({
        customer_id: customerObjectId,
        client_order_id: dto.client_order_id,
        order_number: `KA-${Date.now().toString(36).toUpperCase()}`,
        public_order_id: await nextPublicOrderId(
          this.counterModel.collection as unknown as CounterCollection,
          this.store,
        ),
        subtotal,
        discount_amount: discountAmount,
        shipping_fee: shippingFee,
        total_amount: total,
        currency: 'VND',
        shipping_address_snapshot: dto.shipping_address,
        customer_note: dto.customer_note ?? '',
        placed_at: placedAt,
        delivery_option: deliveryOption,
        promised_delivery_at: deliveryOption === 'express' ? promisedDeliveryAt(placedAt) : null,
      });
    } catch (error) {
      if (!dto.client_order_id || !this.isDuplicateKeyError(error)) throw error;
      const existing = await this.orderModel.findOne({
        customer_id: customerObjectId,
        client_order_id: dto.client_order_id,
      });
      if (!existing) throw error;
      return this.toResponse(existing);
    }
    await this.itemModel.insertMany(itemDocs.map((item) => ({ ...item, order_id: order._id })));
    await this.paymentModel.create({
      order_id: order._id,
      payment_method: dto.payment_method,
      amount: order.total_amount,
      status: 'pending',
    });
    for (const item of itemDocs) {
      await this.stockModel.updateOne(
        { variant_id: item.variant_id },
        { $inc: { reserved_quantity: item.quantity } },
      );
    }

    // Báo ứng dụng đối tác (OptiPack) qua webhook; OptiPack tự gọi Open API
    // lấy đơn. Không còn ghi thẳng vào collection orders (kênh nội bộ đã gỡ).
    if (order.public_order_id !== null) {
      this.webhookPublisher.notifyOrderChanged(order.public_order_id, toOpenApiStatus(order));
    }
    this.customerMailer?.orderPlaced(order);
    return this.toResponse(order);
  }

  /**
   * 21/12/2026 — số thứ tự đơn kế tiếp của web này (đếm mọi đơn đã có + 1), để trang Thanh toán điền sẵn
   * SĐT / số nhà demo: đơn thứ N → 0377111111 + (N − 1), 47/(10 + N), tên theo N.
   * 21/12/2026 (16:16, Thuận chốt) — N cộng đơn của TẤT CẢ các shop (AURELLE + Chợ Phiên…) để 2 sàn luôn
   * hiện cùng tên/SĐT/địa chỉ; đặt ở sàn nào cũng làm N tăng cho cả hai.
   */
  async nextOrderSequence(): Promise<{ sequence: number }> {
    const connection = this.orderModel.db;
    const counts = await Promise.all(storeCodes().map((store) => store === this.store
      ? this.orderModel.countDocuments({})
      : storeModel<StorefrontOrderDocument>(connection, store, StorefrontOrder.name).countDocuments({})));
    return { sequence: counts.reduce((sum, count) => sum + count, 0) + 1 };
  }

  async list(customerId: string) {
    const orders = await this.orderModel
      .find({ customer_id: new Types.ObjectId(customerId) })
      .sort({ created_at: -1 })
      .limit(50);
    const ids = orders.map((order) => order._id);
    const [openReturns, completedReturns] = await Promise.all([this.openReturnsByOrder(ids), this.completedReturnsByOrder(ids)]);
    return orders.map((order) =>
      this.toResponse(order, openReturns.get(String(order._id)) ?? null, completedReturns.get(String(order._id)) ?? null),
    );
  }

  async findOne(customerId: string, id: string) {
    // id sai định dạng → cùng 404 (trước đây CastError lọt thành 500).
    const order = Types.ObjectId.isValid(id)
      ? await this.orderModel.findOne({ _id: id, customer_id: new Types.ObjectId(customerId) })
      : null;
    if (!order) throw new NotFoundException(sfError(SF_ERROR_CODES.ORDER_NOT_FOUND, 'Không tìm thấy đơn hàng'));
    const [items, payment, shipment, events, openReturns, completedReturns] = await Promise.all([
      this.itemModel.find({ order_id: order._id }).lean(),
      this.paymentModel.findOne({ order_id: order._id }).lean(),
      this.shipmentModel.findOne({ order_id: order._id }).lean(),
      // Hành trình: sự kiện đối tác (đóng gói, giao...) theo thứ tự thời gian.
      this.eventModel.find({ order_id: order._id }).sort({ occurred_at: 1 }).limit(100).lean(),
      this.openReturnsByOrder([order._id]),
      this.completedReturnsByOrder([order._id]),
    ]);
    const customerReturn = completedReturns.get(String(order._id)) ?? null;
    return {
      ...this.toResponse(order, openReturns.get(String(order._id)) ?? null, customerReturn),
      shippingAddress: order.shipping_address_snapshot,
      paymentMethod: payment?.payment_method ?? null,
      items,
      trackingCode: shipment?.tracking_number && shipment.tracking_number.length > 0 ? shipment.tracking_number : null,
      tripCode: shipment?.trip_code ?? null,
      // 29/10/2026 — hỏa tốc: người giao OptiPack báo về (01/12/2026: tài xế Ahamove).
      shipperName: shipment?.shipper_name ?? null,
      shipperPhone: shipment?.shipper_phone ?? null,
      // 21/10/2026 — tên hãng OptiPack báo về; bản ghi cũ ghi sẵn "OptiPack" → coi như chưa biết.
      carrier: shipment?.carrier && shipment.carrier !== 'OptiPack' ? shipment.carrier : null,
      events: events.map((event) => ({
        status: event.status,
        label: event.label,
        reason: event.reason,
        occurredAt: event.occurred_at,
        source: event.source,
      })),
      // 23/10/2026 — thanh tiến trình 7 bước + nhánh hủy/giao thất bại/hoàn (storefront-order-progress.ts).
      progress: buildOrderProgress({
        ...this.progressInput(order),
        customerReturn,
        events: events.map((event) => ({ status: event.status, reason: event.reason, occurredAt: event.occurred_at })),
      }),
    };
  }

  /**
   * Khách tự hủy đơn (20/10/2026). 23/12/2026 — chỉ khi kho CHƯA lấy hàng khỏi kệ
   * (luật + ngoại lệ: customer-cancel.util.ts); sau đó phải dùng luồng trả hàng. Cổng chuyển trạng thái là 1 lệnh nguyên tử có điều kiện nên
   * 2 lần bấm cùng lúc chỉ trả tồn đúng 1 lần. Hủy xong báo OptiPack bằng webhook;
   * OptiPack đồng bộ lại thấy `canceled` → nhả giữ chỗ, hủy nhóm nếu hết đơn.
   */
  async cancel(customerId: string, id: string, reason?: string) {
    if (!Types.ObjectId.isValid(id)) {
      throw new NotFoundException(sfError(SF_ERROR_CODES.ORDER_NOT_FOUND, 'Không tìm thấy đơn hàng'));
    }
    const filter = { _id: new Types.ObjectId(id), customer_id: new Types.ObjectId(customerId) };
    const cancelled = await this.orderModel.findOneAndUpdate(
      { ...filter, ...CUSTOMER_CANCELLABLE_FILTER },
      // stock_state released (21/10/2026): đơn còn chờ đóng gói chắc chắn chưa trừ tồn
      // thực → chỉ trả giữ chỗ (vòng $inc bên dưới) và đánh dấu để bước "rời kho" không trừ nữa.
      { $set: { status: 'cancelled', stock_state: 'released', cancel_source: 'customer' } },
      { returnDocument: 'after' },
    );
    if (!cancelled) {
      const current = await this.orderModel.findOne(filter).lean();
      if (!current) throw new NotFoundException(sfError(SF_ERROR_CODES.ORDER_NOT_FOUND, 'Không tìm thấy đơn hàng'));
      throw new ConflictException(
        sfError(
          SF_ERROR_CODES.ORDER_NOT_CANCELLABLE,
          isCancelLockedByPicking(current)
            ? PICKING_LOCK_MESSAGE
            : 'Đơn hàng đã được xử lý nên không thể hủy. Bạn có thể yêu cầu trả hàng sau khi nhận hàng.',
        ),
      );
    }

    // Trả lại phần tồn đã giữ lúc đặt (cổng nguyên tử ở trên bảo đảm chỉ chạy 1 lần).
    const items = await this.itemModel.find({ order_id: cancelled._id }).lean();
    for (const item of items) {
      await this.stockModel.updateOne(
        { variant_id: item.variant_id },
        { $inc: { reserved_quantity: -item.quantity } },
      );
    }
    await this.paymentModel.updateOne(
      { order_id: cancelled._id, status: 'pending' },
      { $set: { status: 'failed', failure_reason: 'Khách hủy đơn' } },
    );
    await this.eventModel.create({
      order_id: cancelled._id,
      public_order_id: cancelled.public_order_id,
      status: 'canceled',
      label: 'Bạn đã hủy đơn hàng',
      reason: reason?.trim() ? reason.trim() : null,
      occurred_at: new Date(),
      source: 'customer',
      idempotency_key: null,
    });

    if (cancelled.public_order_id !== null) {
      this.webhookPublisher.notifyOrderChanged(cancelled.public_order_id, toOpenApiStatus(cancelled));
    }
    this.customerMailer?.customerCancelled(cancelled, reason);
    return this.toResponse(cancelled);
  }

  /**
   * 27/11/2026 — Khách ĐỒNG Ý nhận phần có sẵn khi kho giao thiếu. Chỉ khi đề nghị còn chờ và đơn
   * chưa đóng gói. Báo OptiPack (webhook → đồng bộ đơn thấy `short_ship_decision = accepted` →
   * mở khóa đóng gói ngay). Không đồng ý thì khách dùng nút Hủy đơn (luồng `cancel`).
   */
  async acceptShortShipment(customerId: string, id: string) {
    if (!Types.ObjectId.isValid(id)) {
      throw new NotFoundException(sfError(SF_ERROR_CODES.ORDER_NOT_FOUND, 'Không tìm thấy đơn hàng'));
    }
    const filter = { _id: new Types.ObjectId(id), customer_id: new Types.ObjectId(customerId) };
    const now = new Date();
    const accepted = await this.orderModel.findOneAndUpdate(
      { ...filter, status: 'pending', fulfillment_status: 'awaiting_packaging', 'short_ship_confirmation.status': 'pending' },
      { $set: { 'short_ship_confirmation.status': 'accepted', 'short_ship_confirmation.decided_at': now } },
      { returnDocument: 'after' },
    );
    if (!accepted) {
      const exists = await this.orderModel.exists(filter);
      if (!exists) throw new NotFoundException(sfError(SF_ERROR_CODES.ORDER_NOT_FOUND, 'Không tìm thấy đơn hàng'));
      throw new ConflictException(
        sfError(SF_ERROR_CODES.SHORT_SHIP_NOT_PENDING, 'Đơn này không còn chờ bạn xác nhận giao thiếu (đã xác nhận, đã hủy hoặc shop đã đóng gói).'),
      );
    }
    await this.eventModel.create({
      order_id: accepted._id,
      public_order_id: accepted.public_order_id,
      status: 'short_ship_accepted',
      label: 'Bạn đã đồng ý nhận phần hàng có sẵn',
      reason: null,
      occurred_at: now,
      source: 'customer',
      idempotency_key: null,
    });
    if (accepted.public_order_id !== null) {
      this.webhookPublisher.notifyOrderChanged(accepted.public_order_id, toOpenApiStatus(accepted));
    }
    return this.toResponse(accepted);
  }

  /**
   * Khách chọn gửi lại hay không nhận nữa phần hàng bị hãng làm mất. Báo OptiPack bằng webhook;
   * OptiPack đồng bộ đơn, đọc câu trả lời rồi tạo đơn gửi lại hoặc khép phần này.
   */
  async answerLostParcel(customerId: string, id: string, lossId: string, decision: 'resend' | 'decline') {
    if (!Types.ObjectId.isValid(id)) {
      throw new NotFoundException(sfError(SF_ERROR_CODES.ORDER_NOT_FOUND, 'Không tìm thấy đơn hàng'));
    }
    const filter = { _id: new Types.ObjectId(id), customer_id: new Types.ObjectId(customerId) };
    const now = new Date();
    const order = await this.orderModel.findOneAndUpdate(
      { ...filter, status: { $ne: 'cancelled' }, lost_parcels: { $elemMatch: { id: lossId, state: 'waiting' } } },
      { $set: { 'lost_parcels.$.state': decision, 'lost_parcels.$.decided_at': now, 'lost_parcels.$.decided_by': 'customer' } },
      { returnDocument: 'after' },
    );
    if (!order) {
      if (!(await this.orderModel.exists(filter))) {
        throw new NotFoundException(sfError(SF_ERROR_CODES.ORDER_NOT_FOUND, 'Không tìm thấy đơn hàng'));
      }
      throw new ConflictException(sfError(SF_ERROR_CODES.LOST_NOT_WAITING, 'Phần hàng này đã có lựa chọn trước đó. Tải lại trang để xem.'));
    }
    await this.eventModel.create({
      order_id: order._id,
      public_order_id: order.public_order_id,
      status: 'lost_answered',
      label: decision === 'resend' ? 'Bạn chọn nhận gửi lại phần hàng bị mất' : 'Bạn chọn không nhận phần hàng bị mất',
      reason: null,
      occurred_at: now,
      source: 'customer',
      idempotency_key: null,
    });
    if (order.public_order_id !== null) {
      this.webhookPublisher.notifyOrderChanged(order.public_order_id, toOpenApiStatus(order));
    }
    return this.toResponse(order);
  }

  private toResponse(
    order: StorefrontOrderDocument,
    activeReturn: { id: string; status: string; statusLabel: string } | null = null,
    customerReturn: CompletedReturn | null = null,
  ) {
    return {
      activeReturn,
      // 23/12/2026 — đã trả hết hàng: website không cho gửi thêm yêu cầu trả.
      fullyReturned: customerReturn?.full === true,
      id: order.id,
      orderNumber: order.order_number,
      status: order.status,
      paymentStatus: order.payment_status,
      fulfillmentStatus: order.fulfillment_status,
      totalAmount: order.total_amount,
      subtotal: order.subtotal,
      discountAmount: order.discount_amount,
      shippingFee: order.shipping_fee,
      currency: order.currency,
      createdAt: order.created_at ?? new Date(0),
      publicOrderId: order.public_order_id,
      // 23/12/2026 — nút hủy của khách; khóa vì kho đã lấy hàng thì website nói rõ lý do.
      canCancel: canCustomerCancel(order),
      cancelLockedByPicking: isCancelLockedByPicking(order),
      // 22/10/2026 — ai hủy (khách / người bán), lý do, tiền giảm trừ do giao thiếu, tiền đã hoàn
      cancelSource: order.cancel_source ?? null,
      cancelReason: order.cancel_reason ?? null,
      // `as` — đơn cũ chưa có field (schema có default nhưng document cũ thì không)
      shortRefundAmount: (order.short_refund_amount as number | undefined) ?? 0,
      refundedAmount: (order.refunded_amount as number | undefined) ?? 0,
      // 27/11/2026 — đề nghị giao thiếu chờ khách trả lời / SKU tạm hết đang chờ bổ sung.
      shortShipConfirmation: order.short_ship_confirmation
        ? {
            status: order.short_ship_confirmation.status,
            deadlineAt: order.short_ship_confirmation.deadline_at,
            decidedAt: order.short_ship_confirmation.decided_at,
          }
        : null,
      backorder: order.backorder ? { items: order.backorder.items, since: order.backorder.since } : null,
      // Hãng làm mất kiện: phần hàng nào, khách đã chọn gì.
      lostParcels: (order.lost_parcels ?? []).map((l) => ({
        id: l.id,
        items: l.items.map((i) => ({ sku: i.sku, quantity: i.quantity })),
        inStock: l.in_stock,
        state: l.state,
        reportedAt: l.reported_at,
      })),
      partialDeliveryReason: order.partial_delivery_reason ?? null,
      // Đi chung kiện với đơn khác: khách chỉ nhận một lần, shipper thu một lần.
      sharedDelivery: order.shared_delivery
        ? {
            orders: order.shared_delivery.orders.map((o) => ({ number: o.number, shop: o.shop })),
            collectAmount: order.shared_delivery.collect_amount,
          }
        : null,
      // Giao lại sau khi giao thất bại: phí khách trả thêm và số tiền shipper thu ở lần giao gần nhất.
      redelivery: redeliveryView(order.redeliveries),
      // 23/10/2026 — chặng chi tiết + nhãn trạng thái DUY NHẤT cho cả danh sách lẫn chi tiết đơn.
      trackingStage: (order.tracking_stage as string | null | undefined) ?? null,
      displayStatus: orderDisplayStatus({ ...this.progressInput(order), customerReturn }),
      // 29/10/2026 — cách giao + giờ hẹn (hỏa tốc) + trễ hẹn (chưa giao mà quá giờ, hoặc giao sau giờ hẹn).
      deliveryOption: (order.delivery_option as 'standard' | 'express' | undefined) ?? 'standard',
      promisedDeliveryAt: (order.promised_delivery_at as Date | null | undefined) ?? null,
      isLate: isExpressLate({
        delivery_option: order.delivery_option,
        promised_delivery_at: order.promised_delivery_at,
        status: order.status,
        delivered_at: order.fulfillment_status === 'delivered' ? order.fulfillment_updated_at : null,
      }, new Date()),
    };
  }

  private progressInput(order: StorefrontOrderDocument): Omit<ProgressInput, 'events'> {
    return {
      status: order.status,
      cancelSource: order.cancel_source ?? null,
      cancelReason: order.cancel_reason ?? null,
      fulfillmentStatus: order.fulfillment_status,
      trackingStage: order.tracking_stage,
      placedAt: order.placed_at ?? order.created_at ?? null,
      lostWaiting: order.lost_parcels?.some((l) => l.state === 'waiting') ?? false,
      partialReason: order.partial_delivery_reason ?? null,
    };
  }

  private isDuplicateKeyError(error: unknown): boolean {
    return typeof error === 'object' && error !== null && 'code' in error && error.code === 11000;
  }
}

/** Phí giao lại của mọi kiện, và số tiền shipper thu ở lần giao gần nhất. null = đơn chưa phải giao lại lần nào. */
function redeliveryView(rows: StorefrontOrder['redeliveries']): { tripNo: number; extraFee: number; collectAmount: number | null } | null {
  const latest = [...(rows ?? [])].sort((a, b) => a.at.getTime() - b.at.getTime()).at(-1);
  if (!rows || !latest) return null;
  return {
    tripNo: Math.max(...rows.map((r) => r.trip_no)),
    extraFee: rows.reduce((sum, r) => sum + r.extra_fee, 0),
    collectAmount: latest.collect_amount,
  };
}
