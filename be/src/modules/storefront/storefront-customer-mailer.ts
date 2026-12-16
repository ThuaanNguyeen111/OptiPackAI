import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type { Model, Types } from 'mongoose';
import { MailService } from '../mail/mail.service';
import {
  Customer, StorefrontOrderItem, type StorefrontOrderDocument, type StorefrontOrderItemDocument,
  type StorefrontReturnRequestDocument,
} from './schemas/storefront.schema';
import { InjectStoreCode } from './store-collections';
import { storefrontIdentity, storefrontOrderUrl, storefrontReturnUrl, type StorefrontIdentity } from './storefront-identity';
import {
  buildOrderCancelledEmail, buildOrderPlacedEmail, buildReturnRequestedEmail, type MailResult,
} from './storefront-customer-mail';
import type { MailItemLine } from './storefront-mail-blocks';
import { STOREFRONT_RETURN_REASON_LABELS } from './aurelle-return-api';

/** Nhãn lý do trả hàng; mã lạ (dữ liệu cũ) giữ nguyên. */
const reasonLabel = (code: string): string => (STOREFRONT_RETURN_REASON_LABELS as Record<string, string | undefined>)[code] ?? code;

/**
 * 16/12/2026 — gửi email khách cho các việc xảy ra NGAY trên website (BE storefront): #1 đặt hàng thành công,
 * #5 khách tự hủy, #6 đã nhận yêu cầu trả hàng. Các mốc OptiPack báo về (giao, shop hủy, hoàn tiền) do mock
 * Open API gửi (scripts/aurelle-portal/short-shipped-mailer.ts). Không chờ, lỗi chỉ log — không làm hỏng việc chính.
 */
@Injectable()
export class StorefrontCustomerMailer {
  private readonly logger = new Logger(StorefrontCustomerMailer.name);

  constructor(
    private readonly mail: MailService,
    @InjectModel(Customer.name) private readonly customerModel: Model<Customer>,
    @InjectModel(StorefrontOrderItem.name) private readonly itemModel: Model<StorefrontOrderItemDocument>,
    @InjectStoreCode() private readonly store: string,
  ) {}

  orderPlaced(order: StorefrontOrderDocument): void {
    this.fire('đặt hàng thành công', order, async (identity, customerName) => {
      const a = order.shipping_address_snapshot;
      return buildOrderPlacedEmail({
        storeCode: this.store,
        storeName: identity.name,
        customerName,
        orderNumber: order.order_number,
        url: storefrontOrderUrl(identity, String(order._id)),
        placedAt: order.placed_at ?? new Date(),
        items: await this.lines(order._id),
        subtotal: order.subtotal,
        shippingFee: order.shipping_fee,
        discount: order.discount_amount,
        total: order.total_amount,
        deliveryOption: order.delivery_option === 'express' ? 'express' : 'standard',
        promisedDeliveryAt: order.promised_delivery_at ?? null,
        address: {
          recipientName: a.recipient_name, phone: a.phone, addressLine: a.address_line, ward: a.ward,
          district: a.district ?? '', province: a.province,
        },
        customerNote: order.customer_note,
      });
    });
  }

  customerCancelled(order: StorefrontOrderDocument, reason?: string | null): void {
    this.fire('khách hủy đơn', order, async (identity, customerName) => buildOrderCancelledEmail({
      storeCode: this.store,
      storeName: identity.name,
      customerName,
      orderNumber: order.order_number,
      url: storefrontOrderUrl(identity, String(order._id)),
      source: 'customer',
      reason: reason?.trim() ? reason.trim() : null,
      items: await this.lines(order._id),
      total: order.total_amount,
    }));
  }

  returnRequested(order: StorefrontOrderDocument, request: StorefrontReturnRequestDocument): void {
    this.fire('đã nhận yêu cầu trả hàng', order, async (identity, customerName) => {
      const lines = await this.itemModel.find({ order_id: order._id }).lean();
      const lookup = (sku: string) => lines.find((l) => l.sku_snapshot.trim().toUpperCase() === sku.trim().toUpperCase());
      const toLine = (sku: string, quantity: number, note?: string): MailItemLine => {
        const line = lookup(sku);
        return { productName: line?.product_name_snapshot ?? sku, variant: line?.variant_snapshot ?? '', quantity, note };
      };
      return buildReturnRequestedEmail({
        storeCode: this.store,
        storeName: identity.name,
        customerName,
        orderNumber: order.order_number,
        url: storefrontReturnUrl(identity, String(request._id)),
        type: request.type,
        requestedAt: (request as { created_at?: Date }).created_at ?? new Date(),
        items: request.items.map((i) => toLine(i.sku, i.quantity,
          `Lý do: ${reasonLabel(i.reason_code)}`)),
        exchangeItems: request.exchange_items.map((i) => toLine(i.sku, i.quantity)),
        customerNote: request.customer_note,
      });
    });
  }

  private async lines(orderId: Types.ObjectId): Promise<MailItemLine[]> {
    const rows = await this.itemModel.find({ order_id: orderId }).sort({ _id: 1 }).lean();
    return rows.map((r) => ({ productName: r.product_name_snapshot, variant: r.variant_snapshot, quantity: r.quantity, amount: r.line_total }));
  }

  private fire(
    kind: string,
    order: StorefrontOrderDocument,
    build: (identity: StorefrontIdentity, customerName: string) => Promise<MailResult>,
  ): void {
    void (async () => {
      const customer = await this.customerModel.findById(order.customer_id).select('email name').lean();
      if (!customer?.email) return;
      const identity = storefrontIdentity(this.store);
      const mail = await build(identity, customer.name || 'bạn');
      await this.mail.sendStorefrontEmail({ to: customer.email, storeName: identity.name, ...mail });
    })().catch((error: unknown) => {
      this.logger.warn(`Gửi email ${kind} đơn ${order.order_number} thất bại: ${error instanceof Error ? error.message : String(error)}`);
    });
  }
}
