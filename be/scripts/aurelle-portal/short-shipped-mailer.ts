import * as nodemailer from 'nodemailer';
import type { Transporter } from 'nodemailer';
import type { Types } from 'mongoose';
import type { StoreDb } from '../../src/modules/storefront/store-collections';
import { buildBackorderEmail, buildShortShippedEmail } from '../../src/modules/storefront/aurelle-short-shipped-mail';
import { buildExpressAskEmail, buildExpressCancelledEmail } from '../../src/modules/storefront/express-shortage-mail';
import {
  buildDeliveredEmail, buildDeliveryFailedEmail, buildOrderCancelledEmail, buildParcelLostEmail, buildRedeliveryEmail, buildReturnCompletedEmail, buildSharedDeliveryEmail, type ReturnType,
} from '../../src/modules/storefront/storefront-customer-mail';
import type { MailItemLine } from '../../src/modules/storefront/storefront-mail-blocks';
import { STOREFRONT_RETURN_WINDOW_DAYS } from '../../src/modules/storefront/storefront-returns.constants';
import { MOCK_STORE_CODE, MOCK_STORE_NAME, MOCK_STORE_URL } from './mock-store';

/**
 * 26/11/2026 — Website AURELLE gửi email cho khách khi OptiPack báo giao thiếu.
 * 🔄 27/11/2026 — giao thiếu kèm hạn xác nhận (khách đồng ý / hủy trước khi shop đóng gói) và email
 * "đang chờ bổ sung hàng" (`backordered`).
 * 🔄 11/12/2026 — tên shop + link trang đơn theo shop của mock (MOCK_STORE_NAME / MOCK_STORE_URL),
 * không còn mặc định AURELLE cho cả Chợ Phiên.
 * Dùng chung cấu hình SMTP `MAIL_*` với BE (k8s: cùng Secret). Thiếu cấu hình → chỉ log, bỏ qua.
 * Lỗi gửi KHÔNG làm hỏng việc nhận trạng thái (gọi kiểu fire-and-forget).
 */
let transporter: Transporter | null | undefined;

/** Đọc field chuỗi/số từ document thô (collection không có kiểu). */
function text(value: unknown, fallback: string): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return String(value);
  return fallback;
}

function getTransporter(): Transporter | null {
  if (transporter !== undefined) return transporter;
  const host = process.env.MAIL_HOST;
  const user = process.env.MAIL_USER;
  const pass = process.env.MAIL_PASSWORD;
  transporter = host && user && pass
    ? nodemailer.createTransport({
      host,
      port: Number(process.env.MAIL_PORT ?? '587'),
      secure: process.env.MAIL_SECURE === 'true',
      auth: { user, pass },
    })
    : null;
  return transporter;
}

interface OrderMailContext {
  mailer: Transporter;
  order: Record<string, unknown> & { _id: Types.ObjectId };
  to: string;
  customerName: string;
  items: Record<string, unknown>[];
  orderUrl: string;
}

async function loadContext(conn: StoreDb, publicOrderId: number): Promise<OrderMailContext | null> {
  const mailer = getTransporter();
  if (!mailer) {
    console.warn(`[${MOCK_STORE_NAME}] Chưa cấu hình MAIL_* — bỏ qua email cho khách.`);
    return null;
  }
  const order = await conn.collection('storefront_orders').findOne({ public_order_id: publicOrderId });
  if (!order?.customer_id) return null;
  const customer = await conn.collection('customers').findOne({ _id: order.customer_id as Types.ObjectId });
  const email: unknown = customer?.email;
  const name: unknown = customer?.name;
  if (typeof email !== 'string' || !email) return null;
  const items = await conn.collection('storefront_order_items').find({ order_id: order._id }).toArray();
  return {
    mailer,
    order,
    to: email,
    customerName: typeof name === 'string' && name ? name : 'bạn',
    items,
    orderUrl: `${MOCK_STORE_URL}/account/orders/${String(order._id)}`,
  };
}

async function send(ctx: OrderMailContext, mail: { subject: string; html: string }): Promise<void> {
  const fromName = MOCK_STORE_NAME.replace(/"/g, '');
  const fromAddress = process.env.MAIL_FROM_ADDRESS?.trim() ? process.env.MAIL_FROM_ADDRESS : (process.env.MAIL_USER ?? '');
  await ctx.mailer.sendMail({ from: `"${fromName}" <${fromAddress}>`, to: ctx.to, ...mail });
}

export async function sendShortShippedEmail(conn: StoreDb, publicOrderId: number): Promise<void> {
  try {
    const ctx = await loadContext(conn, publicOrderId);
    if (!ctx) return;
    const lines = ctx.items.map((i) => {
      const quantity = Number(i.quantity ?? 0);
      return {
        productName: text(i.product_name_snapshot, text(i.sku_snapshot, '')),
        variant: text(i.variant_snapshot, ''),
        ordered: quantity,
        short: Number(i.short_quantity ?? 0),
        unitPrice: quantity > 0 ? Number(i.line_total ?? 0) / quantity : Number(i.unit_price ?? 0),
      };
    });
    if (!lines.some((l) => l.short > 0)) return;
    const confirmation = ctx.order.short_ship_confirmation as { status?: string; deadline_at?: Date | null } | null | undefined;
    // 11/12/2026 — hỏa tốc thiếu hàng: mẫu riêng (hạn 30 phút, quá hạn đơn tự hủy), theo nhận diện của shop.
    if (ctx.order.delivery_option === 'express' && confirmation?.status === 'pending' && confirmation.deadline_at) {
      await send(ctx, buildExpressAskEmail({
        storeCode: MOCK_STORE_CODE,
        storeName: MOCK_STORE_NAME,
        orderNumber: text(ctx.order.order_number, String(publicOrderId)),
        customerName: ctx.customerName,
        lines: lines.filter((l) => l.short > 0).map((l) => ({ productName: l.productName, variant: l.variant, short: l.short })),
        totalAmount: Number(ctx.order.total_amount ?? 0),
        shortAmount: Number(ctx.order.short_refund_amount ?? 0),
        deadline: new Date(confirmation.deadline_at),
        orderUrl: ctx.orderUrl,
      }));
      return;
    }
    await send(ctx, buildShortShippedEmail({
      customerName: ctx.customerName,
      orderNumber: text(ctx.order.order_number, String(publicOrderId)),
      lines,
      totalAmount: Number(ctx.order.total_amount ?? 0),
      shortAmount: Number(ctx.order.short_refund_amount ?? 0),
      cancelled: ctx.order.status === 'cancelled',
      orderUrl: ctx.orderUrl,
      confirmDeadline: confirmation?.status === 'pending' ? (confirmation.deadline_at ?? null) : null,
      storeName: MOCK_STORE_NAME,
      storeCode: MOCK_STORE_CODE,
    }));
  } catch (error: unknown) {
    console.error(`[${MOCK_STORE_NAME}] Gửi email giao thiếu đơn ${String(publicOrderId)} thất bại: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/**
 * 11/12/2026 — đơn hỏa tốc bị hủy vì thiếu hàng: `qc` = không còn món giao được (kèm tên món),
 * `timeout` = khách không chọn trước hạn. Gửi khi OptiPack báo `canceled_by_seller` với đúng lý do.
 */
export async function sendExpressCancelledEmail(conn: StoreDb, publicOrderId: number, reason: 'qc' | 'timeout', skus: string[]): Promise<void> {
  try {
    const ctx = await loadContext(conn, publicOrderId);
    if (!ctx) return;
    const wanted = new Set(skus.map((s) => s.trim().toUpperCase()));
    const lines = ctx.items
      .filter((i) => wanted.size === 0 || wanted.has(text(i.sku_snapshot, '').trim().toUpperCase()))
      .map((i) => ({
        productName: text(i.product_name_snapshot, text(i.sku_snapshot, '')),
        variant: text(i.variant_snapshot, ''),
        short: Number(i.quantity ?? 0),
      }));
    await send(ctx, buildExpressCancelledEmail({
      storeCode: MOCK_STORE_CODE,
      storeName: MOCK_STORE_NAME,
      orderNumber: text(ctx.order.order_number, String(publicOrderId)),
      customerName: ctx.customerName,
      lines,
      reason,
      orderUrl: ctx.orderUrl,
    }));
  } catch (error: unknown) {
    console.error(`[${MOCK_STORE_NAME}] Gửi email hủy đơn hỏa tốc ${String(publicOrderId)} thất bại: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/** 27/11/2026 — đơn đang chờ shop bổ sung hàng (kho lấy lại mà tồn không đủ). */
export async function sendBackorderEmail(conn: StoreDb, publicOrderId: number): Promise<void> {
  try {
    const ctx = await loadContext(conn, publicOrderId);
    if (!ctx) return;
    const backorder = ctx.order.backorder as { items?: { sku: string; missing_quantity: number }[] } | null | undefined;
    const missing = backorder?.items ?? [];
    if (missing.length === 0) return;
    const lines = missing.map((m) => {
      const item = ctx.items.find((i) => text(i.sku_snapshot, '').trim().toUpperCase() === m.sku.trim().toUpperCase());
      return {
        productName: text(item?.product_name_snapshot, m.sku),
        variant: text(item?.variant_snapshot, ''),
        missing: m.missing_quantity,
      };
    });
    await send(ctx, buildBackorderEmail({
      customerName: ctx.customerName,
      orderNumber: text(ctx.order.order_number, String(publicOrderId)),
      lines,
      orderUrl: ctx.orderUrl,
      storeName: MOCK_STORE_NAME,
      storeCode: MOCK_STORE_CODE,
    }));
  } catch (error: unknown) {
    console.error(`[${MOCK_STORE_NAME}] Gửi email chờ bổ sung hàng đơn ${String(publicOrderId)} thất bại: ${error instanceof Error ? error.message : String(error)}`);
  }
}

// ------------------------------------------------------------------ 16/12/2026 — email khách theo mốc OptiPack báo về

function itemLines(items: Record<string, unknown>[]): MailItemLine[] {
  return items.map((i) => ({
    productName: text(i.product_name_snapshot, text(i.sku_snapshot, '')),
    variant: text(i.variant_snapshot, ''),
    quantity: Number(i.quantity ?? 0),
    amount: Number(i.line_total ?? 0),
  }));
}

function base(ctx: OrderMailContext, publicOrderId: number) {
  return {
    storeCode: MOCK_STORE_CODE,
    storeName: MOCK_STORE_NAME,
    customerName: ctx.customerName,
    orderNumber: text(ctx.order.order_number, String(publicOrderId)),
    url: ctx.orderUrl,
  };
}

function logFail(kind: string, id: string | number, error: unknown): void {
  console.error(`[${MOCK_STORE_NAME}] Gửi email ${kind} (${String(id)}) thất bại: ${error instanceof Error ? error.message : String(error)}`);
}

/** #3 — OptiPack báo `delivered` (lần đầu được ghi). */
export async function sendDeliveredEmail(conn: StoreDb, publicOrderId: number, deliveredAt: Date): Promise<void> {
  try {
    const ctx = await loadContext(conn, publicOrderId);
    if (!ctx) return;
    const partialReason = text(ctx.order.partial_delivery_reason, '') || null;
    const received = ctx.items
      .map((i) => {
        const quantity = Number(i.quantity ?? 0);
        const got = quantity - Number(i.short_quantity ?? 0);
        return { ...i, quantity: got, line_total: quantity > 0 ? (Number(i.line_total ?? 0) / quantity) * got : 0 };
      })
      .filter((i) => i.quantity > 0);
    await send(ctx, buildDeliveredEmail({
      ...base(ctx, publicOrderId),
      deliveredAt,
      partialReason,
      items: itemLines(partialReason ? received : ctx.items),
      total: Number(ctx.order.total_amount ?? 0) - (partialReason ? Number(ctx.order.short_refund_amount ?? 0) : 0),
      returnWindowDays: STOREFRONT_RETURN_WINDOW_DAYS,
    }));
  } catch (error: unknown) {
    logFail('giao hàng thành công', publicOrderId, error);
  }
}

/** Hãng làm mất kiện: hỏi khách có muốn gửi lại không. */
export async function sendParcelLostEmail(conn: StoreDb, publicOrderId: number, lossId: string): Promise<void> {
  try {
    const ctx = await loadContext(conn, publicOrderId);
    if (!ctx) return;
    const lost = (ctx.order.lost_parcels as { id: string; in_stock: boolean; items: { sku: string; quantity: number }[] }[] | undefined)?.find((l) => l.id === lossId);
    if (!lost) return;
    await send(ctx, buildParcelLostEmail({
      ...base(ctx, publicOrderId),
      inStock: lost.in_stock,
      items: lost.items.map((w) => {
        const line = ctx.items.find((i) => text(i.sku_snapshot, '').trim().toUpperCase() === w.sku.trim().toUpperCase());
        return { productName: text(line?.product_name_snapshot, w.sku), variant: text(line?.variant_snapshot, ''), quantity: w.quantity };
      }),
    }));
  } catch (error: unknown) {
    logFail('kiện hàng bị thất lạc', publicOrderId, error);
  }
}

/** OptiPack báo `shipped` mà đơn đi chung kiện với đơn khác của cùng người nhận. */
export async function sendSharedDeliveryEmail(
  conn: StoreDb,
  publicOrderId: number,
  shared: { orders: { number: string; shop: string }[]; collect_amount: number | null },
): Promise<void> {
  try {
    const ctx = await loadContext(conn, publicOrderId);
    if (!ctx) return;
    await send(ctx, buildSharedDeliveryEmail({ ...base(ctx, publicOrderId), others: shared.orders, collectAmount: shared.collect_amount }));
  } catch (error: unknown) {
    logFail('đơn đi chung kiện', publicOrderId, error);
  }
}

/** 31/12/2026 — giao lại sau khi giao thất bại, hoặc gửi đơn mới vì hàng đã về shop. */
export async function sendRedeliveryEmail(
  conn: StoreDb,
  publicOrderId: number,
  redelivery: { trip_no: number; extra_fee: number; collect_amount?: number | null },
  trackingCode: string | null,
): Promise<void> {
  try {
    const ctx = await loadContext(conn, publicOrderId);
    if (!ctx) return;
    await send(ctx, buildRedeliveryEmail({
      ...base(ctx, publicOrderId),
      tripNo: redelivery.trip_no,
      extraFee: redelivery.extra_fee,
      collectAmount: redelivery.collect_amount ?? null,
      trackingCode,
    }));
  } catch (error: unknown) {
    logFail('giao lại', publicOrderId, error);
  }
}

/** #4 — OptiPack báo `failed_delivery` (mỗi lần giao thất bại — Thuận chốt 16/12/2026). */
export async function sendDeliveryFailedEmail(conn: StoreDb, publicOrderId: number, failedAt: Date, reason: string | null): Promise<void> {
  try {
    const ctx = await loadContext(conn, publicOrderId);
    if (!ctx) return;
    const shipment = await conn.collection('storefront_shipments').findOne({ order_id: ctx.order._id });
    const carrier = text(shipment?.carrier, '');
    const address = ctx.order.shipping_address_snapshot as { phone?: unknown } | null | undefined;
    await send(ctx, buildDeliveryFailedEmail({
      ...base(ctx, publicOrderId),
      failedAt,
      reason,
      carrier: carrier && carrier !== 'OptiPack' ? carrier : null,
      trackingCode: text(shipment?.tracking_number, '') || null,
      phone: text(address?.phone, '') || null,
    }));
  } catch (error: unknown) {
    logFail('giao hàng không thành công', publicOrderId, error);
  }
}

/** #5 — shop hủy (OptiPack báo `canceled_by_seller`, trừ 2 lý do hỏa tốc đã có mẫu riêng). */
export async function sendSellerCancelledEmail(conn: StoreDb, publicOrderId: number): Promise<void> {
  try {
    const ctx = await loadContext(conn, publicOrderId);
    if (!ctx) return;
    await send(ctx, buildOrderCancelledEmail({
      ...base(ctx, publicOrderId),
      source: 'seller',
      reason: text(ctx.order.cancel_reason, '') || null,
      items: itemLines(ctx.items),
      total: Number(ctx.order.total_amount ?? 0),
    }));
  } catch (error: unknown) {
    logFail('shop hủy đơn', publicOrderId, error);
  }
}

/** #8 — yêu cầu trả hàng `closed` (đã ghi số tiền hoàn; đổi hàng = 0). */
export async function sendReturnCompletedEmail(conn: StoreDb, returnId: Types.ObjectId): Promise<void> {
  try {
    const request = await conn.collection('storefront_return_requests').findOne({ _id: returnId });
    if (typeof request?.public_order_id !== 'number') return;
    const ctx = await loadContext(conn, request.public_order_id);
    if (!ctx) return;
    const wanted = (request.items as { sku: string; quantity: number }[] | undefined) ?? [];
    const items = wanted.map((w) => {
      const line = ctx.items.find((i) => text(i.sku_snapshot, '').trim().toUpperCase() === w.sku.trim().toUpperCase());
      return { productName: text(line?.product_name_snapshot, w.sku), variant: text(line?.variant_snapshot, ''), quantity: w.quantity };
    });
    await send(ctx, buildReturnCompletedEmail({
      ...base(ctx, request.public_order_id),
      url: `${MOCK_STORE_URL}/account/returns/${String(returnId)}`,
      type: request.type as ReturnType,
      refundAmount: Number(request.refund_amount ?? 0),
      refundedAt: request.refunded_at instanceof Date ? request.refunded_at : null,
      items,
      notRefunded: ((request.refund_items as { sku: string; quantity: number }[] | null | undefined) ?? [])
        .filter((r) => r.quantity === 0)
        .map((r) => text(ctx.items.find((i) => text(i.sku_snapshot, '') === r.sku)?.product_name_snapshot, r.sku)),
      decisionNote: text(request.decision_note, '') || null,
    }));
  } catch (error: unknown) {
    logFail('hoàn tất trả hàng', String(returnId), error);
  }
}
