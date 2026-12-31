/**
 * 20/10/2026 — Phía AURELLE nhận cập nhật trạng thái đơn từ đối tác (OptiPack)
 * qua `POST /order/status/update` (AURELLE_MARKETPLACE_DESIGN.md mục 7.8).
 *
 * Hàm thuần theo giao diện collection tối thiểu để dùng chung cho mock Open API
 * (collection thô của MongoDB) và để test bằng đối tượng giả. Quy tắc:
 *  - Idempotent theo `idempotency_key`: gửi lại cùng khóa → trả kết quả cũ, không ghi gì thêm.
 *  - Sự kiện CŨ hơn trạng thái đã ghi (event_time nhỏ hơn) vẫn được lưu vào lịch sử nhưng
 *    không kéo trạng thái đơn lùi lại.
 *  - Đơn đã hủy không đổi trạng thái giao hàng nữa.
 *  - KHÔNG phát webhook ngược về OptiPack (tránh vòng lặp — mục 8.1).
 */

import {
  deductOrderStock,
  releaseOrderStock,
  releaseShortStock,
  restockReturnedOrder,
  type StockSettleCollections,
} from './storefront-stock.util';

export type PartnerStatus =
  // 23/10/2026 — chia nhỏ hành trình cho khách: kho bắt đầu lấy hàng; hãng đã lấy / đang giao tới khách.
  | 'processing'
  | 'packed'
  | 'shipped'
  | 'in_transit'
  | 'out_for_delivery'
  | 'delivered'
  | 'failed_delivery'
  | 'shipped_back'
  | 'returned'
  // 22/10/2026 — hành động của NGƯỜI BÁN (không phải mốc giao hàng):
  | 'short_shipped' // kho giao thiếu một số đơn vị (kèm items[])
  | 'canceled_by_seller' // người bán hủy đơn trước khi giao
  | 'backordered' // 27/11/2026 — một số SKU tạm hết, shop đang bổ sung (kèm missing_items[])
  // Hãng làm mất kiện: hỏi khách; đã có câu trả lời; mất hết và khách không nhận nữa.
  | 'parcel_lost'
  | 'parcel_lost_resolved'
  | 'lost_canceled';

export const PARTNER_STATUSES: readonly PartnerStatus[] = [
  'processing',
  'packed',
  'shipped',
  'in_transit',
  'out_for_delivery',
  'delivered',
  'failed_delivery',
  'shipped_back',
  'returned',
  'short_shipped',
  'canceled_by_seller',
  'backordered',
  'parcel_lost',
  'parcel_lost_resolved',
  'lost_canceled',
];

/** Nhãn tiếng Việt hiện cho khách trong hành trình đơn. */
export const PARTNER_STATUS_LABELS: Record<PartnerStatus, string> = {
  processing: 'Kho đang chuẩn bị hàng',
  packed: 'Đã đóng gói',
  // 23/10/2026 — `shipped` nay chỉ là "đã tạo vận đơn, chờ hãng lấy" (trước gộp cả chặng vận chuyển).
  shipped: 'Đã tạo vận đơn — chờ đơn vị vận chuyển lấy hàng',
  in_transit: 'Đơn vị vận chuyển đã lấy hàng — đang trung chuyển',
  out_for_delivery: 'Đang giao tới bạn',
  delivered: 'Đã giao hàng',
  failed_delivery: 'Giao hàng không thành công',
  shipped_back: 'Đang hoàn trả về người bán',
  returned: 'Người bán đã nhận lại hàng',
  short_shipped: 'Người bán giao thiếu hàng',
  canceled_by_seller: 'Người bán đã hủy đơn',
  backordered: 'Một số sản phẩm tạm hết — shop đang bổ sung hàng',
  parcel_lost: 'Đơn vị vận chuyển làm mất kiện hàng — chờ bạn chọn cách xử lý',
  parcel_lost_resolved: 'Đã ghi nhận lựa chọn của bạn về kiện bị mất',
  lost_canceled: 'Đơn kết thúc vì hàng bị mất và không gửi lại',
};

export function isPartnerStatus(value: unknown): value is PartnerStatus {
  return typeof value === 'string' && (PARTNER_STATUSES as readonly string[]).includes(value);
}

export interface StatusUpdateInput {
  publicOrderId: number;
  status: PartnerStatus;
  eventTime: Date;
  trackingCode?: string | null;
  tripCode?: string | null;
  /** (21/10/2026) Tên hãng vận chuyển (GHN...) — trước đây website luôn ghi "OptiPack". */
  carrier?: string | null;
  /** 29/10/2026 — hỏa tốc: tên + SĐT người giao cho khách liên hệ (01/12/2026: tài xế Ahamove). */
  shipperName?: string | null;
  shipperPhone?: string | null;
  reason?: string | null;
  idempotencyKey: string;
  /**
   * `short_shipped`: số đơn vị kho GIAO ĐƯỢC theo SKU (SKU không có = giao đủ).
   * `delivered` kèm `items`: khách chỉ nhận được bấy nhiêu, phần còn lại mất hoặc quay về.
   */
  items?: { sku: string; shipped_quantity: number }[];
  /** 27/11/2026 — `short_shipped`: có = shop CHỜ khách đồng ý / hủy tới mốc này rồi mới đóng gói. */
  confirmDeadline?: Date | null;
  /** 27/11/2026 — chỉ `backordered`: SKU tạm hết và số thiếu. */
  missingItems?: { sku: string; missing_quantity: number }[];
  /** `delivered` nhận một phần: số tiền khách đã trả. */
  collectedAmount?: number | null;
  /** `parcel_lost` / `parcel_lost_resolved`. */
  lostParcel?: { id: string; items?: { sku: string; quantity: number }[]; in_stock?: boolean; decision?: 'resend' | 'decline' } | null;
  /** Chỉ `shipped`: các đơn khác đi chung kiện và số tiền shipper thu một lần (null = không thu / chưa rõ). */
  sharedDelivery?: { orders: { number: string; shop: string }[]; collect_amount: number | null } | null;
  /**
   * Giao lại sau khi giao thất bại: `shipped` (giao lại nguyên kiện), `processing` (đơn mới sau khi hàng về shop),
   * `shipped_back` (hủy lần giao lại). `extra_fee` = tổng phí khách trả thêm ở kiện đó; `parcel_no` 0 = chốt cuối.
   */
  redelivery?: { parcel_no: number; trip_no: number; extra_fee: number; reason?: string | null; collect_amount?: number | null } | null;
}

export interface StatusUpdateResult {
  order_id: number;
  status: PartnerStatus;
  updated_at: string;
  /** false khi sự kiện bị bỏ qua (cũ hơn trạng thái hiện tại / đơn đã hủy) hoặc là lần gửi lại. */
  applied: boolean;
}

type Doc = Record<string, unknown>;

export interface MinimalCollection {
  findOne(filter: Doc): Promise<Doc | null>;
  updateOne(
    filter: Doc,
    update: Doc,
    options?: { upsert?: boolean },
  ): Promise<{ matchedCount: number; modifiedCount: number; upsertedCount?: number }>;
}

export interface StatusUpdateCollections {
  orders: MinimalCollection;
  shipments: MinimalCollection;
  events: MinimalCollection;
  /** (21/10/2026) Có thì trừ giữ chỗ tồn website khi hàng rời kho; thiếu (test cũ) thì bỏ qua. */
  stock?: StockSettleCollections;
  /** 22/10/2026 — dòng hàng của đơn (ghi `short_quantity` khi giao thiếu). Thiếu thì bỏ qua giao thiếu. */
  orderItems?: {
    find(filter: Doc): { toArray(): Promise<unknown[]> };
    updateOne(filter: Doc, update: Doc): Promise<unknown>;
  };
}

/** Không phải mốc giao hàng (không đổi `fulfillment_status`): việc của người bán / kiện bị mất. */
const SELLER_ACTIONS: readonly PartnerStatus[] = [
  'short_shipped', 'canceled_by_seller', 'backordered', 'parcel_lost', 'parcel_lost_resolved', 'lost_canceled',
];

/** Trạng thái nghĩa là hàng đã rời kho OptiPack — trừ hẳn phần giữ chỗ trên website. */
const LEFT_WAREHOUSE: readonly PartnerStatus[] = [
  'shipped',
  'in_transit',
  'out_for_delivery',
  'delivered',
  'failed_delivery',
  'shipped_back',
  'returned',
];

/** 23/10/2026 — các chặng "đang đi" (hàng đã giao cho hãng, chưa tới tay khách). */
const ON_THE_WAY: readonly PartnerStatus[] = ['shipped', 'in_transit', 'out_for_delivery'];

/**
 * 23/10/2026 — `fulfillment_status` của đơn website tương ứng (enum cũ giữ nguyên để không vỡ luật
 * hủy/trả hàng): chặng vận chuyển chi tiết đều là `shipped`; `processing` không đổi trạng thái giao
 * (vẫn `awaiting_packaging`; từ mốc này khách hết tự hủy — customer-cancel.util.ts). Chi tiết chặng nằm ở `tracking_stage`.
 */
function fulfillmentStatusFor(status: PartnerStatus): string | null {
  if (status === 'processing') return null;
  if (status === 'in_transit' || status === 'out_for_delivery') return 'shipped';
  return status;
}

/** Trạng thái vận đơn nội bộ của website tương ứng. */
function shipmentStatusFor(status: PartnerStatus): string | null {
  switch (status) {
    case 'shipped':
    case 'in_transit':
    case 'out_for_delivery':
      return 'in_transit';
    case 'delivered':
      return 'delivered';
    case 'returned':
    case 'shipped_back':
      return 'returned';
    default:
      return null;
  }
}

/** null khi không tìm thấy đơn. */
export async function applyPartnerStatusUpdate(
  cols: StatusUpdateCollections,
  input: StatusUpdateInput,
): Promise<StatusUpdateResult | null> {
  const order = await cols.orders.findOne({ public_order_id: input.publicOrderId });
  if (!order) return null;

  // 1) Ghi lịch sử (idempotent). Đã có khóa này → lần gửi lại, không làm gì thêm.
  const inserted = await cols.events.updateOne(
    { idempotency_key: input.idempotencyKey },
    {
      $setOnInsert: {
        order_id: order._id,
        public_order_id: input.publicOrderId,
        status: input.status,
        label: labelOf(input),
        tracking_code: input.trackingCode ?? null,
        trip_code: input.tripCode ?? null,
        reason: input.reason ?? null,
        occurred_at: input.eventTime,
        source: 'partner',
        idempotency_key: input.idempotencyKey,
        created_at: new Date(),
      },
    },
    { upsert: true },
  );
  if ((inserted.upsertedCount ?? 0) === 0) {
    return {
      order_id: input.publicOrderId,
      status: input.status,
      updated_at: new Date().toISOString(),
      applied: false,
    };
  }

  // 1b) 22/10/2026 — hành động người bán: hủy đơn / giao thiếu (không phải mốc giao hàng).
  if (SELLER_ACTIONS.includes(input.status)) {
    const apply = {
      canceled_by_seller: applySellerCancel,
      backordered: applyBackordered,
      short_shipped: applyShortShipped,
      parcel_lost: applyParcelLost,
      parcel_lost_resolved: applyParcelLostResolved,
      lost_canceled: applyLostCanceled,
    }[input.status as 'short_shipped'];
    const applied = await apply(cols, order, input);
    return { order_id: input.publicOrderId, status: input.status, updated_at: new Date().toISOString(), applied };
  }

  // 2) Đơn đã hủy / sự kiện cũ hơn trạng thái đã ghi → chỉ giữ lịch sử.
  const lastAt = order.fulfillment_updated_at instanceof Date ? order.fulfillment_updated_at : null;
  const cancelled = order.status === 'cancelled';
  if (cancelled || (lastAt && input.eventTime.getTime() < lastAt.getTime())) {
    return {
      order_id: input.publicOrderId,
      status: input.status,
      updated_at: new Date().toISOString(),
      applied: false,
    };
  }

  // 3) Cập nhật đơn. Giao thành công = COD đã thu tiền → hoàn tất đơn.
  // Giao lại bằng đơn mới: hàng cũ đã về shop nhưng đơn chưa kết thúc, khách không tự hủy được nữa.
  const fulfillment = input.redelivery && input.status === 'processing' ? 'shipped' : fulfillmentStatusFor(input.status);
  const set: Doc = {
    ...(fulfillment ? { fulfillment_status: fulfillment } : {}),
    // 23/10/2026 — chặng mới nhất cho thanh tiến trình (storefront-order-progress.ts).
    tracking_stage: input.status,
    fulfillment_updated_at: input.eventTime,
    updated_at: new Date(),
  };
  // Tạo lại vận đơn thì ghi theo lần mới nhất: không còn chung kiện thì bỏ thông báo cũ.
  if (input.status === 'shipped') set.shared_delivery = input.sharedDelivery ?? null;
  if (input.redelivery) {
    set.redeliveries = nextRedeliveries(order.redeliveries as RedeliveryDoc[] | undefined, input.redelivery, input.status, input.eventTime);
  } else if (input.status === 'returned') {
    set.redeliveries = []; // không nhận được gì thì khách không phải trả phí nào
  }
  if (input.status === 'delivered') {
    set.status = 'completed';
    set.payment_status = 'paid';
    if (input.items?.length) {
      await markNotReceived(cols, order, input.items);
      const all = await receivedAll(cols, order, input.items);
      set.partial_delivery_reason = all ? null : (input.reason ?? 'Phần còn lại không giao được.');
      if (typeof input.collectedAmount === 'number') {
        set.short_refund_amount = Math.max(0, Number(order.total_amount ?? 0) - input.collectedAmount);
      }
    }
  }
  // 27/11/2026 — đơn đã đi tiếp (đóng gói / giao): hết "chờ bổ sung hàng"; đề nghị giao thiếu khách
  // chưa trả lời coi như đã chấp nhận (shop giao phần có sẵn sau khi hết hạn).
  if (input.status !== 'processing') set.backorder = null;
  const confirmation = order.short_ship_confirmation as { status?: string } | null | undefined;
  if (input.status !== 'processing' && confirmation?.status === 'pending') {
    set['short_ship_confirmation.status'] = 'auto_accepted';
    set['short_ship_confirmation.decided_at'] = input.eventTime;
  }
  await cols.orders.updateOne({ _id: order._id }, { $set: set });

  // 3b) (21/10/2026) Hàng đã rời kho → trừ hẳn giữ chỗ tồn (đúng 1 lần, xem storefront-stock.util.ts).
  if (cols.stock && LEFT_WAREHOUSE.includes(input.status)) {
    await deductOrderStock(cols.stock, order._id);
  }
  // 3c) 22/10/2026 — kiện hoàn về tới kho → cộng lại tồn website phần đã trừ (đúng 1 lần).
  if (cols.stock && input.status === 'returned') {
    await restockReturnedOrder(cols.stock, order._id);
  }

  // 4) Mã vận đơn / chuyến cho khách xem (vận đơn nội bộ của website).
  if (input.trackingCode || input.shipperName || ON_THE_WAY.includes(input.status) || input.status === 'delivered') {
    const shipSet: Doc = { updated_at: new Date() };
    if (input.trackingCode) shipSet.tracking_number = input.trackingCode;
    if (input.shipperName) shipSet.shipper_name = input.shipperName;
    if (input.shipperPhone) shipSet.shipper_phone = input.shipperPhone;
    if (input.tripCode) shipSet.trip_code = input.tripCode;
    if (input.carrier) shipSet.carrier = input.carrier;
    const shipStatus = shipmentStatusFor(input.status);
    if (shipStatus) shipSet.status = shipStatus;
    if (input.status === 'delivered') shipSet.delivered_at = input.eventTime;
    // Lúc hàng bắt đầu đi = mốc "đang đi" ĐẦU TIÊN nhận được (không dùng $min: shipped_at null
    // sẵn có trong document nhỏ hơn mọi ngày theo thứ tự BSON nên $min sẽ không ghi).
    if (ON_THE_WAY.includes(input.status)) {
      const existing = await cols.shipments.findOne({ order_id: order._id });
      if (!(existing?.shipped_at instanceof Date)) shipSet.shipped_at = input.eventTime;
    }
    await cols.shipments.updateOne(
      { order_id: order._id },
      {
        $set: shipSet,
        $setOnInsert: {
          order_id: order._id,
          // Không có tên hãng (tự giao / bản gửi cũ) → "OptiPack". Có thì nằm ở $set
          // (một field không được vừa $set vừa $setOnInsert).
          ...(input.carrier ? {} : { carrier: 'OptiPack' }),
          recipient_snapshot: order.shipping_address_snapshot ?? {},
          created_at: new Date(),
        },
      },
      { upsert: true },
    );
  }

  return {
    order_id: input.publicOrderId,
    status: input.status,
    updated_at: new Date().toISOString(),
    applied: true,
  };
}

interface RedeliveryDoc {
  parcel_no: number;
  trip_no: number;
  extra_fee: number;
  reason: string | null;
  collect_amount: number | null;
  at: Date;
}

function nextRedeliveries(
  current: RedeliveryDoc[] | undefined, r: NonNullable<StatusUpdateInput['redelivery']>, status: PartnerStatus, at: Date,
): RedeliveryDoc[] {
  const entry = { parcel_no: r.parcel_no, trip_no: r.trip_no, extra_fee: r.extra_fee, reason: r.reason ?? null, collect_amount: r.collect_amount ?? null, at };
  if (r.parcel_no === 0) return r.extra_fee > 0 ? [entry] : [];
  const others = (current ?? []).filter((x) => x.parcel_no !== r.parcel_no);
  // Hủy lần giao lại đầu tiên: khách không còn phải trả thêm gì.
  return status === 'shipped_back' && r.trip_no <= 1 && r.extra_fee === 0 ? others : [...others, entry];
}

/** Khách nhận đủ cả đơn (kiện hỏng trước đó đã được gửi lại bằng đơn mới). */
async function receivedAll(cols: StatusUpdateCollections, order: Doc, received: { sku: string; shipped_quantity: number }[]): Promise<boolean> {
  if (!cols.orderItems) return false;
  const lines = (await cols.orderItems.find({ order_id: order._id }).toArray()) as OrderLine[];
  return received.every(({ sku, shipped_quantity }) =>
    lines.filter((l) => sameSku(l.sku_snapshot, sku)).reduce((sum, l) => sum + l.quantity, 0) <= shipped_quantity);
}

function labelOf(input: StatusUpdateInput): string {
  if (input.redelivery && input.status === 'shipped') return `Đã tạo vận đơn giao lại lần ${String(input.redelivery.trip_no)}`;
  if (input.redelivery && input.status === 'processing') return 'Shop đang chuẩn bị gửi lại hàng cho bạn';
  if (input.redelivery && input.status === 'shipped_back') return 'Lần giao lại đã hủy, hàng còn ở cửa hàng';
  if (input.status === 'delivered' && input.items?.length && input.reason) return 'Đã giao một phần đơn hàng';
  if (input.status === 'parcel_lost_resolved') {
    return input.lostParcel?.decision === 'resend' ? 'Shop đang chuẩn bị gửi lại phần hàng bị mất' : 'Phần hàng bị mất sẽ không gửi lại';
  }
  return PARTNER_STATUS_LABELS[input.status];
}

/** Khách chỉ nhận được `received` (theo SKU): phần thiếu ghi vào `short_quantity` nên không tính tiền, không đòi trả. */
async function markNotReceived(cols: StatusUpdateCollections, order: Doc, received: { sku: string; shipped_quantity: number }[]): Promise<void> {
  if (!cols.orderItems) return;
  const lines = (await cols.orderItems.find({ order_id: order._id }).toArray()) as OrderLine[];
  for (const { sku, shipped_quantity } of received) {
    let left = Math.max(0, Math.floor(shipped_quantity));
    for (const line of lines.filter((l) => sameSku(l.sku_snapshot, sku))) {
      const got = Math.min(line.quantity, left);
      left -= got;
      await cols.orderItems.updateOne({ _id: line._id }, { $set: { short_quantity: line.quantity - got } });
    }
  }
}

const sameSku = (a: string, b: string): boolean => a.trim().toUpperCase() === b.trim().toUpperCase();

interface LostParcelDoc {
  id: string;
  items: { sku: string; quantity: number }[];
  in_stock: boolean;
  state: string;
  reported_at: Date;
  decided_at: Date | null;
  decided_by: string | null;
}

/** Hãng làm mất kiện: ghi phần bị mất và chờ khách chọn gửi lại hay không nhận nữa. */
async function applyParcelLost(cols: StatusUpdateCollections, order: Doc, input: StatusUpdateInput): Promise<boolean> {
  const lost = input.lostParcel;
  const current = (order.lost_parcels as LostParcelDoc[] | undefined) ?? [];
  if (!lost?.items?.length || order.status === 'cancelled' || current.some((l) => l.id === lost.id)) return false;
  const entry: LostParcelDoc = {
    id: lost.id,
    items: lost.items,
    in_stock: lost.in_stock ?? true,
    state: 'waiting',
    reported_at: input.eventTime,
    decided_at: null,
    decided_by: null,
  };
  await cols.orders.updateOne({ _id: order._id }, { $set: { lost_parcels: [...current, entry], updated_at: new Date() } });
  return true;
}

/** Câu trả lời đã được OptiPack xử lý (khách tự chọn, hoặc shop ghi thay). Gửi lại → đơn quay về bước chuẩn bị hàng. */
async function applyParcelLostResolved(cols: StatusUpdateCollections, order: Doc, input: StatusUpdateInput): Promise<boolean> {
  const { id, decision } = input.lostParcel ?? {};
  const current = (order.lost_parcels as LostParcelDoc[] | undefined) ?? [];
  if (!decision || order.status === 'cancelled' || !current.some((l) => l.id === id)) return false;
  const next = current.map((l) =>
    l.id !== id || l.state === decision ? l : { ...l, state: decision, decided_at: input.eventTime, decided_by: 'shop' });
  const set: Doc = { lost_parcels: next, updated_at: new Date() };
  if (decision === 'resend') Object.assign(set, { tracking_stage: 'processing', fulfillment_status: 'shipped', fulfillment_updated_at: input.eventTime });
  await cols.orders.updateOne({ _id: order._id }, { $set: set });
  return true;
}

/** Mất hết hàng và khách không nhận nữa: đơn kết thúc, không thu tiền. Tồn website đã trừ lúc hàng rời kho nên không nhả. */
async function applyLostCanceled(cols: StatusUpdateCollections, order: Doc, input: StatusUpdateInput): Promise<boolean> {
  if (order.status === 'cancelled') return false;
  await cols.orders.updateOne({ _id: order._id }, {
    $set: {
      status: 'cancelled',
      cancel_source: 'customer',
      cancel_reason: input.reason ?? 'Đơn vị vận chuyển làm mất hàng và bạn không nhận gửi lại.',
      updated_at: new Date(),
    },
  });
  return true;
}

/** Trạng thái giao hàng còn hủy được (hàng chưa rời kho). */
const CANCELLABLE_FULFILLMENT = ['awaiting_packaging', 'packed', null, undefined];

/**
 * 22/10/2026 — Người bán (kho OptiPack) hủy đơn: hết hàng, sai địa chỉ… Chỉ khi hàng chưa
 * rời kho. Nhả giữ chỗ tồn, ghi nguồn + lý do để khách thấy; đã thanh toán thì đánh dấu hoàn tiền.
 */
async function applySellerCancel(cols: StatusUpdateCollections, order: Doc, input: StatusUpdateInput): Promise<boolean> {
  // Hàng giao không tới đã về shop, shop hết hàng để gửi lại: đơn kết thúc ở đây.
  if (order.status === 'cancelled' || ![...CANCELLABLE_FULFILLMENT, 'returned'].includes(order.fulfillment_status as string)) return false;
  const set: Doc = {
    status: 'cancelled',
    cancel_source: 'seller',
    cancel_reason: input.reason ?? 'Người bán không thể giao đơn này',
    updated_at: new Date(),
  };
  if (order.payment_status === 'paid') set.payment_status = 'refunded';
  await cols.orders.updateOne({ _id: order._id }, { $set: set });
  if (cols.stock) await releaseOrderStock(cols.stock, order._id);
  return true;
}

interface OrderLine {
  _id: unknown;
  variant_id: unknown;
  sku_snapshot: string;
  quantity: number;
  line_total: number;
  short_quantity?: number | null;
}

/**
 * 22/10/2026 — Kho giao thiếu: `items[]` = số giao được theo SKU. Ghi `short_quantity` từng dòng
 * (đặt tuyệt đối → gửi lại không cộng dồn), nhả giữ chỗ phần thiếu, tính tiền giảm trừ
 * (đơn giá thực của dòng × số thiếu). Thiếu toàn bộ → coi như người bán hủy đơn.
 */
async function applyShortShipped(cols: StatusUpdateCollections, order: Doc, input: StatusUpdateInput): Promise<boolean> {
  if (!cols.orderItems || !input.items?.length || order.status === 'cancelled') return false;
  if (!CANCELLABLE_FULFILLMENT.includes(order.fulfillment_status as string)) return false;
  const lines = (await cols.orderItems.find({ order_id: order._id }).toArray()) as OrderLine[];
  const shippedBySku = new Map(input.items.map((i) => [i.sku.trim().toUpperCase(), Math.max(0, Math.floor(i.shipped_quantity))]));
  const releases: { variant_id: unknown; units: number }[] = [];
  let shortAmount = 0;
  let allShort = true;
  for (const [sku, shippedTotal] of shippedBySku) {
    const skuLines = lines.filter((l) => l.sku_snapshot.trim().toUpperCase() === sku);
    let remainingShipped = shippedTotal;
    for (const line of skuLines) {
      const shipped = Math.min(line.quantity, remainingShipped);
      remainingShipped -= shipped;
      const short = line.quantity - shipped;
      const delta = short - (line.short_quantity ?? 0);
      if (delta !== 0) {
        await cols.orderItems.updateOne({ _id: line._id }, { $set: { short_quantity: short } });
        if (delta > 0) releases.push({ variant_id: line.variant_id, units: delta });
      }
      line.short_quantity = short;
    }
  }
  for (const line of lines) {
    const short = line.short_quantity ?? 0;
    shortAmount += Math.round((line.line_total / line.quantity) * short);
    if (short < line.quantity) allShort = false;
  }
  if (cols.stock && order.stock_state !== 'released' && releases.length > 0) {
    await releaseShortStock(cols.stock, releases);
  }
  await cols.orders.updateOne(
    { _id: order._id },
    {
      $set: {
        short_refund_amount: shortAmount,
        backorder: null,
        // 27/11/2026 — có hạn = shop chờ khách đồng ý / hủy rồi mới đóng gói.
        ...(input.confirmDeadline && !allShort
          ? { short_ship_confirmation: { status: 'pending', deadline_at: input.confirmDeadline, decided_at: null } }
          : {}),
        updated_at: new Date(),
      },
    },
  );
  if (allShort) {
    await applySellerCancel(cols, { ...order, stock_state: 'released' }, { ...input, reason: input.reason ?? 'Kho không còn hàng cho đơn này' });
  }
  return true;
}

/**
 * 27/11/2026 — Kho lấy lại mà tồn không đủ: ghi `backorder` (SKU tạm hết) để trang đơn hiện khung
 * "shop đang bổ sung hàng" + nút hủy. Chỉ khi đơn chưa hủy và chưa đóng gói. Gửi lại thì ghi đè.
 */
async function applyBackordered(cols: StatusUpdateCollections, order: Doc, input: StatusUpdateInput): Promise<boolean> {
  if (!input.missingItems?.length || order.status === 'cancelled') return false;
  if (!CANCELLABLE_FULFILLMENT.includes(order.fulfillment_status as string)) return false;
  await cols.orders.updateOne(
    { _id: order._id },
    {
      $set: {
        backorder: {
          items: input.missingItems.map((i) => ({ sku: i.sku, missing_quantity: Math.max(1, Math.floor(i.missing_quantity)) })),
          since: input.eventTime,
        },
        updated_at: new Date(),
      },
    },
  );
  return true;
}
