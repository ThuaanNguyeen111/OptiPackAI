import mongoose from 'mongoose';
import {
  toOpenApiOrder,
  toOpenApiOrderItems,
  toOpenApiProducts,
  type OpenApiProduct,
  type StorefrontOrderItemLike,
  type StorefrontOrderLike,
  type StorefrontProductLike,
  type StorefrontVariantLike,
} from '../../src/modules/storefront/aurelle-open-api.mapper';
import {
  nextPublicOrderId,
  type CounterCollection,
} from '../../src/modules/storefront/storefront-counter.util';
import {
  applyPartnerStatusUpdate,
  type MinimalCollection,
  type StatusUpdateInput,
  type StatusUpdateResult,
} from '../../src/modules/storefront/aurelle-status-update';
import {
  applyExchangeShipmentUpdate,
  applyPartnerReturnUpdate,
  toOpenApiReturn,
  type ExchangeShipmentUpdateInput,
  type ExchangeShipmentUpdateResult,
  type OpenApiReturn,
  type ReturnUpdateInput,
  type ReturnUpdateResult,
  type StorefrontReturnLike,
} from '../../src/modules/storefront/aurelle-return-api';
import type {
  LazadaOrderItemRaw,
  LazadaOrderRaw,
} from '../../src/modules/marketplace-integration/adapters/lazada-protocol.client';
import {
  sendBackorderEmail, sendDeliveredEmail, sendDeliveryFailedEmail, sendExpressCancelledEmail, sendParcelLostEmail, sendReturnCompletedEmail,
  sendRedeliveryEmail, sendSellerCancelledEmail, sendSharedDeliveryEmail, sendShortShippedEmail,
} from './short-shipped-mailer';
import { EXPRESS_QC_CANCEL_REASON, EXPRESS_TIMEOUT_CANCEL_REASON } from '../../src/modules/order-groups/utils/express-shortage';
import { storeDb, type StoreDb } from '../../src/modules/storefront/store-collections';
import { MOCK_STORE_CODE } from './mock-store';

/**
 * Lớp đọc dữ liệu THẬT của website AURELLE cho mock Open API (cổng 4000).
 * Đọc thẳng các collection `storefront_*` trong cùng MongoDB (mock đóng vai
 * backend Open API của AURELLE nên được phép đọc dữ liệu của chính website).
 *
 * Ghi duy nhất 2 thứ: cấp bù `public_order_id` cho đơn cũ chưa có, và cập
 * nhật tồn bán được khi đối tác gọi `/product/stock/sellable/update`.
 *
 * Đơn đã vào OptiPack qua kênh nội bộ cũ (`canonical_order_id` khác null)
 * KHÔNG được trả qua Open API — chúng đã có trong OptiPack dưới shop
 * `storefront-main` (giữ làm lịch sử), trả lại sẽ thành 2 bản cùng 1 đơn.
 */

type Doc = Record<string, unknown> & { _id: mongoose.Types.ObjectId };

let connection: StoreDb | null = null;

export async function connectStorefrontStore(uri: string): Promise<void> {
  // Mỗi tiến trình mock là Open API của MỘT shop, đọc đúng collection của shop đó (store-collections.ts).
  connection = storeDb(await mongoose.createConnection(uri).asPromise(), MOCK_STORE_CODE);
}

function db(): StoreDb {
  if (!connection) throw new Error('Chưa kết nối MongoDB cho mock AURELLE.');
  return connection;
}

const OPEN_API_ORDER_FILTER = {
  $or: [{ canonical_order_id: null }, { canonical_order_id: { $exists: false } }],
};

async function ensurePublicId(order: Doc): Promise<number> {
  if (typeof order.public_order_id === 'number') return order.public_order_id;
  const assigned = await nextPublicOrderId(
    db().collection('storefront_counters') as unknown as CounterCollection,
    MOCK_STORE_CODE,
  );
  // Chỉ ghi khi vẫn chưa có (2 request cùng lúc → 1 bên thắng, bên kia đọc lại).
  const result = await db()
    .collection('storefront_orders')
    .updateOne({ _id: order._id, public_order_id: { $in: [null] } }, { $set: { public_order_id: assigned } });
  if (result.modifiedCount === 1) return assigned;
  const fresh = await db().collection('storefront_orders').findOne({ _id: order._id });
  if (typeof fresh?.public_order_id !== 'number') throw new Error('Không cấp được public_order_id.');
  return fresh.public_order_id;
}

async function itemsOf(orderIds: mongoose.Types.ObjectId[]): Promise<Map<string, StorefrontOrderItemLike[]>> {
  const rows = (await db()
    .collection('storefront_order_items')
    .find({ order_id: { $in: orderIds } })
    .sort({ _id: 1 })
    .toArray()) as unknown as (StorefrontOrderItemLike & { order_id: mongoose.Types.ObjectId })[];
  const map = new Map<string, StorefrontOrderItemLike[]>();
  for (const row of rows) {
    const key = row.order_id.toString();
    const list = map.get(key) ?? [];
    list.push(row);
    map.set(key, list);
  }
  return map;
}

export interface ListOrdersQuery {
  updateAfter: Date;
  updateBefore?: Date;
  offset: number;
  limit: number;
}

export async function listOrders(
  query: ListOrdersQuery,
): Promise<{ count: number; countTotal: number; orders: LazadaOrderRaw[] }> {
  const updatedAt: Record<string, Date> = { $gte: query.updateAfter };
  if (query.updateBefore) updatedAt.$lte = query.updateBefore;
  const filter = { ...OPEN_API_ORDER_FILTER, updated_at: updatedAt };
  const collection = db().collection('storefront_orders');
  const [countTotal, docs] = await Promise.all([
    collection.countDocuments(filter),
    collection
      .find(filter)
      .sort({ updated_at: 1, _id: 1 })
      .skip(query.offset)
      .limit(query.limit)
      .toArray() as unknown as Promise<Doc[]>,
  ]);
  const items = await itemsOf(docs.map((d) => d._id));
  const orders: LazadaOrderRaw[] = [];
  for (const doc of docs) {
    const publicOrderId = await ensurePublicId(doc);
    const lines = items.get(doc._id.toString()) ?? [];
    const unitCount = lines.reduce((sum, line) => sum + line.quantity, 0);
    orders.push(toOpenApiOrder({ ...(doc as unknown as StorefrontOrderLike), public_order_id: publicOrderId }, unitCount));
  }
  return { count: orders.length, countTotal, orders };
}

export async function getOrderItems(publicOrderId: number): Promise<LazadaOrderItemRaw[] | null> {
  const doc: Doc | null = await db()
    .collection('storefront_orders')
    .findOne({ ...OPEN_API_ORDER_FILTER, public_order_id: publicOrderId });
  if (!doc) return null;
  const lines = (await itemsOf([doc._id])).get(doc._id.toString()) ?? [];
  return toOpenApiOrderItems(
    { ...(doc as unknown as StorefrontOrderLike), public_order_id: publicOrderId },
    lines,
  );
}

async function stockByVariant(
  variantIds: mongoose.Types.ObjectId[],
): Promise<{ sellable: Map<string, number>; onHand: Map<string, number> }> {
  const rows = (await db()
    .collection('storefront_inventory_stocks')
    .find({ variant_id: { $in: variantIds } })
    .toArray()) as unknown as { variant_id: mongoose.Types.ObjectId; quantity_on_hand: number; reserved_quantity: number }[];
  const sellable = new Map<string, number>();
  const onHand = new Map<string, number>();
  for (const row of rows) {
    const key = row.variant_id.toString();
    onHand.set(key, (onHand.get(key) ?? 0) + row.quantity_on_hand);
    sellable.set(key, (sellable.get(key) ?? 0) + row.quantity_on_hand - row.reserved_quantity);
  }
  return { sellable, onHand };
}

/** `sku_seller_list` rỗng/thiếu = trả toàn bộ danh mục (có offset/limit). */
export async function listProducts(
  sellerSkus: string[] | null,
  offset: number,
  limit: number,
  /** 22/10/2026 — như Lazada `update_after`: chỉ sản phẩm (hoặc biến thể) sửa từ thời điểm này. */
  updateAfter: Date | null = null,
): Promise<{ total_products: string; products: OpenApiProduct[] }> {
  const variantFilter = sellerSkus && sellerSkus.length > 0
    ? { sku: { $in: sellerSkus.map((sku) => sku.toUpperCase()) } }
    : {};
  const allVariants = (await db()
    .collection('storefront_product_variants')
    .find(variantFilter)
    .toArray()) as unknown as StorefrontVariantLike[];
  const productIds = [...new Set(allVariants.map((v) => v.product_id.toString()))]
    .map((id) => new mongoose.Types.ObjectId(id));
  const productCollection = db().collection('storefront_products');
  let productFilter: Record<string, unknown> = { _id: { $in: productIds } };
  if (updateAfter) {
    const changedByVariant = [...new Set(allVariants
      .filter((v) => (v as { updated_at?: Date }).updated_at instanceof Date
        && ((v as { updated_at?: Date }).updated_at as Date).getTime() >= updateAfter.getTime())
      .map((v) => v.product_id.toString()))].map((id) => new mongoose.Types.ObjectId(id));
    productFilter = {
      _id: { $in: productIds },
      $or: [{ updated_at: { $gte: updateAfter } }, { _id: { $in: changedByVariant } }],
    };
  }
  const total = await productCollection.countDocuments(productFilter);
  const products = (await productCollection
    .find(productFilter)
    .sort({ _id: 1 })
    .skip(offset)
    .limit(limit)
    .toArray()) as unknown as StorefrontProductLike[];
  const pageIds = new Set(products.map((p) => p._id.toString()));
  const variants = allVariants.filter((v) => pageIds.has(v.product_id.toString()));
  const { sellable, onHand } = await stockByVariant(
    variants.map((v) => new mongoose.Types.ObjectId(v._id.toString())),
  );
  return {
    total_products: String(total),
    products: toOpenApiProducts(products, variants, sellable, onHand),
  };
}

/** Đặt tồn bán được = SellableQuantity (quantity_on_hand = mới + đang giữ chỗ). */
export async function setSellableQuantity(sellerSku: string, sellable: number): Promise<boolean> {
  const variant: Doc | null = await db()
    .collection('storefront_product_variants')
    .findOne({ sku: sellerSku.toUpperCase() });
  if (!variant) return false;
  const stock = await db().collection('storefront_inventory_stocks').findOne({ variant_id: variant._id });
  const reserved = typeof stock?.reserved_quantity === 'number' ? stock.reserved_quantity : 0;
  await db().collection('storefront_inventory_stocks').updateOne(
    { variant_id: variant._id, warehouse_id: stock?.warehouse_id ?? null },
    {
      $set: { quantity_on_hand: Math.max(0, sellable) + reserved, updated_at: new Date() },
      $setOnInsert: { reserved_quantity: 0, reorder_level: 0, created_at: new Date() },
    },
    { upsert: true },
  );
  // (21/10/2026, phương án A) Kho OptiPack là nguồn tồn của SKU này → Admin website chỉ xem.
  await db().collection('storefront_product_variants').updateOne(
    { _id: variant._id },
    { $set: { stock_source: 'optipack', stock_synced_at: new Date() } },
  );
  return true;
}

/**
 * Đối tác (OptiPack) báo trạng thái đơn: ghi `fulfillment_status`, mã vận đơn và
 * hành trình (`storefront_order_events`) — khách thấy ngay ở trang "Đơn của tôi".
 * null = không có đơn với `public_order_id` đó.
 */
export async function applyStatusUpdate(input: StatusUpdateInput): Promise<StatusUpdateResult | null> {
  const result = await applyPartnerStatusUpdate(
    {
      orders: db().collection('storefront_orders') as unknown as MinimalCollection,
      shipments: db().collection('storefront_shipments') as unknown as MinimalCollection,
      events: db().collection('storefront_order_events') as unknown as MinimalCollection,
      // (21/10/2026) trừ giữ chỗ tồn khi hàng rời kho
      stock: {
        orders: db().collection('storefront_orders'),
        items: db().collection('storefront_order_items'),
        stocks: db().collection('storefront_inventory_stocks'),
      },
      // 22/10/2026 — giao thiếu ghi `short_quantity` từng dòng
      orderItems: db().collection('storefront_order_items'),
    },
    input,
  );
  // 26/11/2026 — giao thiếu được ghi lần đầu → email cho khách (không chờ, lỗi chỉ log).
  if (result?.applied && input.status === 'short_shipped') {
    void sendShortShippedEmail(db(), input.publicOrderId);
  }
  // 27/11/2026 — đơn chờ shop bổ sung hàng → email cho khách (kèm hướng dẫn hủy miễn phí).
  if (result?.applied && input.status === 'backordered') {
    void sendBackorderEmail(db(), input.publicOrderId);
  }
  // 11/12/2026 — đơn hỏa tốc bị hủy vì thiếu hàng (không còn món giao được / khách không chọn kịp) → mail xin lỗi.
  if (result?.applied && input.status === 'canceled_by_seller') {
    const reason = input.reason === EXPRESS_QC_CANCEL_REASON ? 'qc' : input.reason === EXPRESS_TIMEOUT_CANCEL_REASON ? 'timeout' : null;
    if (reason) void sendExpressCancelledEmail(db(), input.publicOrderId, reason, []);
    // 16/12/2026 — shop hủy vì lý do khác → email "Đơn đã được hủy" kèm lý do.
    else void sendSellerCancelledEmail(db(), input.publicOrderId);
  }
  // 16/12/2026 — giao thành công / giao không thành công (mỗi lần) → email cho khách.
  if (result?.applied && input.status === 'delivered') void sendDeliveredEmail(db(), input.publicOrderId, input.eventTime);
  if (result?.applied && input.status === 'parcel_lost' && input.lostParcel) {
    void sendParcelLostEmail(db(), input.publicOrderId, input.lostParcel.id);
  }
  if (result?.applied && input.status === 'shipped' && input.sharedDelivery) {
    void sendSharedDeliveryEmail(db(), input.publicOrderId, input.sharedDelivery);
  }
  // Giao lại nguyên kiện hoặc gửi đơn mới: khách cần biết phải trả bao nhiêu.
  if (result?.applied && input.redelivery && (input.status === 'shipped' || input.status === 'processing')) {
    void sendRedeliveryEmail(db(), input.publicOrderId, input.redelivery, input.trackingCode ?? null);
  }
  if (result?.applied && input.status === 'failed_delivery') {
    void sendDeliveryFailedEmail(db(), input.publicOrderId, input.eventTime, input.reason ?? null);
  }
  return result;
}

export interface ListReturnsQuery {
  status?: string;
  updateAfter?: Date;
  offset: number;
  limit: number;
}

/** Yêu cầu trả hàng của khách (đã sắp theo thời điểm cập nhật cũ → mới) cho Open API `/reverse/orders/get`. */
export async function listReturns(query: ListReturnsQuery): Promise<{ returns: OpenApiReturn[]; count: number }> {
  const filter: Record<string, unknown> = {};
  if (query.status) filter.status = query.status;
  if (query.updateAfter) filter.updated_at = { $gte: query.updateAfter };
  const col = db().collection('storefront_return_requests');
  const [docs, count] = await Promise.all([
    col.find(filter).sort({ updated_at: 1 }).skip(query.offset).limit(query.limit).toArray(),
    col.countDocuments(filter),
  ]);
  return { returns: docs.map((doc) => toOpenApiReturn(doc as unknown as StorefrontReturnLike)), count };
}

/**
 * 22/10/2026 — Đối tác báo mốc giao HÀNG ĐỔI. null = không có yêu cầu; 'not_exchange' = yêu cầu
 * không phải đổi hàng.
 */
export async function applyExchangeShipment(
  input: ExchangeShipmentUpdateInput,
): Promise<ExchangeShipmentUpdateResult | 'not_exchange' | null> {
  if (!mongoose.Types.ObjectId.isValid(input.returnId)) return null;
  return applyExchangeShipmentUpdate(
    {
      returns: db().collection('storefront_return_requests') as unknown as MinimalCollection,
      events: db().collection('storefront_order_events') as unknown as MinimalCollection,
      castId: (id) => new mongoose.Types.ObjectId(id),
    },
    input,
  );
}

/** Đối tác báo kết quả xử lý yêu cầu trả hàng. null = không có yêu cầu với `return_id` đó. */
export async function applyReturnUpdate(input: ReturnUpdateInput): Promise<ReturnUpdateResult | null> {
  if (!mongoose.Types.ObjectId.isValid(input.returnId)) return null;
  const result = await applyPartnerReturnUpdate(
    {
      returns: db().collection('storefront_return_requests') as unknown as MinimalCollection,
      events: db().collection('storefront_order_events') as unknown as MinimalCollection,
      castId: (id) => new mongoose.Types.ObjectId(id),
      // 22/10/2026 — `closed` ghi tiền hoàn + trạng thái thanh toán của đơn
      orders: db().collection('storefront_orders') as unknown as MinimalCollection,
      orderItems: db().collection('storefront_order_items'),
    },
    input,
  );
  // 16/12/2026 — yêu cầu trả hàng hoàn tất (đã ghi số tiền hoàn) → email cho khách (chỉ mốc closed — Thuận chốt).
  if (result?.applied && input.status === 'closed') void sendReturnCompletedEmail(db(), new mongoose.Types.ObjectId(input.returnId));
  return result;
}
