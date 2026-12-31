import { chargesPerParcel, type ChargeOrder } from '../../shipping/utils/cod.util';

/**
 * 25/12/2026 — TIỀN CỦA 1 NHÓM ĐƠN website (AURELLE, Chợ Phiên) thành từng dòng cộng / trừ. Hàm thuần, không đụng DB.
 * Tổng quan, chi tiết đơn và danh sách mở ra đều cộng từ các dòng này nên luôn khớp nhau.
 *
 * Quy tắc Thuận chốt 24–25/12/2026:
 *   Còn lại = Doanh thu sau hoàn trả + Chênh lệch ship − Ship hàng trả về và hàng đổi
 *             − Thùng và vật tư + Thùng thu hồi + Hãng bồi thường
 * - Doanh thu chỉ là tiền hàng khách đã nhận, trừ tiền đã hoàn.
 * - Chênh lệch ship = khách trả − hãng thu, chỉ chuyến giao đi.
 * - Ngày tính: đơn giao được và mọi phiếu trả / đổi của nó → ngày giao; giao thất bại → ngày kho nhận lại;
 *   kiện mất và tiền bồi thường → ngày xác nhận mất.
 */

export const MONEY_LINES = ['revenue', 'shipping_difference', 'return_shipping', 'packaging', 'box_recovered', 'compensation'] as const;
export type MoneyLine = (typeof MONEY_LINES)[number];

/** Vì sao có dòng này — màn hình đổi ra chữ. */
export type MoneyReason =
  | 'delivered'
  | 'merged' // gộp nhiều đơn 1 thùng: khách trả nhiều lần, hãng thu 1 lần
  | 'quote_mismatch' // hãng tính khác giá đã báo khách lúc đặt
  | 'free_shipping' // đơn được miễn ship
  | 'resend' // gửi lại hàng hãng làm mất, khách không phải trả ship
  | 'failed_delivery'
  | 'redelivery' // khách trả thêm phí vì lần giao trước hỏng do khách
  | 'return'
  | 'exchange'
  | 'lost';

export interface MoneyEntry {
  line: MoneyLine;
  /** Phần cộng vào "Còn lại": chi phí là số âm. */
  amountVnd: number;
  at: Date;
  reason: MoneyReason;
  groupId: string;
  orderIds: string[];
  returnId: string | null;
  /** Số thành phần để màn hình mở ra xem (tiền hàng, đã hoàn, khách trả, hãng thu…). */
  parts: Record<string, number>;
  estimated: boolean;
}

export type ParcelOutcome = 'delivered' | 'returned' | 'lost' | 'ignored';

export interface MoneyParcel {
  parcelNo: number;
  orderIds: string[];
  contents: { orderId: string; sku: string; quantity: number }[];
  outcome: ParcelOutcome;
  /** Hãng thu cho chuyến đi; null = không có số. */
  feeVnd: number | null;
  /** Phí lấy từ giá báo lúc tạo vận đơn, chưa phải số hãng thu thật. */
  feeEstimated?: boolean;
  packagingVnd: number;
  /** Phí các lần giao hỏng khách trả thêm, ngoài tiền đơn. */
  extraFeeVnd?: number;
  lostAt: Date | null;
  compensationVnd: number | null;
}

export interface MoneyOrder extends ChargeOrder {
  id: string;
  /** Tiền hàng khi kế hoạch cũ không ghi món trong kiện. */
  goodsVnd: number;
  isResend: boolean;
}

/** Phiếu trả đã có chi phí; `ready` = false khi chưa kiểm xong hoặc chưa đủ số. */
export interface MoneyReturn {
  id: string;
  failedDelivery: boolean;
  exchange: boolean;
  ready: boolean;
  sourceOrderId: string | null;
  refundedVnd: number;
  returnShippingVnd: number;
  exchangeShippingVnd: number;
  exchangePackagingVnd: number;
  recoveredVnd: number;
  estimated: boolean;
  /** Phiếu giao thất bại của riêng một kiện; không có = phiếu cũ, chung cho cả vận đơn. */
  parcelNo?: number | null;
  /** Ngày kho nhận kiện đó về. */
  at?: Date | null;
  /** Kiện đã được giao lại nguyên vẹn: chỉ mất phí chuyến đi và chuyến về. */
  redelivered?: boolean;
  outboundShippingVnd?: number;
}

/**
 * Kiện quay về tính vào ngày nào: ngày kho nhận kiện đó, sau khi kho đã kiểm xong. null = chưa tính
 * (kiện còn chờ quyết định, đang giao lại, hoặc kho chưa kiểm).
 */
export function returnedParcelAt(
  parcelNo: number,
  returns: readonly { failedDelivery: boolean; ready: boolean; parcelNo?: number | null; at?: Date | null; redelivered?: boolean }[],
  returnedAt: Date | null,
): Date | null {
  const failed = returns.filter((r) => r.failedDelivery);
  const own = failed.filter((r) => r.parcelNo === parcelNo);
  if (own.length > 0) {
    const last = own.filter((r) => !r.redelivered).at(-1);
    return last?.ready ? (last.at ?? returnedAt) : null;
  }
  const shared = failed.filter((r) => !r.parcelNo);
  return shared.length > 0 && shared.every((r) => r.ready) ? returnedAt : null;
}

export interface GroupMoneyInput {
  groupId: string;
  /** Nhóm của đơn hàng đổi (EXC-…): ship đi, bao bì đã tính ở phiếu đổi hàng nên không tính lại. */
  exchangeOrder: boolean;
  deliveredAt: Date | null;
  returnedAt: Date | null;
  parcels: MoneyParcel[];
  orders: MoneyOrder[];
  returns: MoneyReturn[];
}

export interface GroupMoney {
  entries: MoneyEntry[];
  /** Kiện đã giao mà không biết hãng thu bao nhiêu → chưa có dòng chênh lệch ship. */
  missingFee: boolean;
}

/** Tiền hàng và tiền ship khách trả của 1 đơn, chỉ ở các kiện khách nhận được. */
export function paidByCustomer(order: MoneyOrder, parcels: readonly MoneyParcel[]): { goodsVnd: number; shippingVnd: number } {
  const own = parcels.filter((p) => p.outcome !== 'ignored' && p.orderIds.includes(order.id));
  if (own.length === 0) return { goodsVnd: 0, shippingVnd: 0 };
  const charges = chargesPerParcel(own.map((p) => ({ parcelNo: p.parcelNo, orderIds: [order.id], contents: p.contents })), new Map([[order.id, order]]));
  const complete = own.every((p) => p.contents.some((c) => c.orderId === order.id));
  let goodsVnd = 0;
  let paid = 0;
  own.forEach((p, i) => {
    if (p.outcome !== 'delivered') return;
    paid += charges[i]?.codAmount ?? 0;
    if (complete) goodsVnd += charges[i]?.goodsValue ?? 0;
  });
  // Kế hoạch cũ không ghi món: tiền cả đơn nằm ở kiện nhỏ nhất, nên tiền hàng cũng tính cả đơn.
  if (!complete && paid > 0) goodsVnd = Math.min(order.goodsVnd, paid);
  return { goodsVnd, shippingVnd: Math.max(0, paid - goodsVnd) };
}

const sum = <T>(rows: readonly T[], pick: (row: T) => number): number => rows.reduce((total, row) => total + pick(row), 0);

export function groupMoney(input: GroupMoneyInput): GroupMoney {
  const entries: MoneyEntry[] = [];
  let missingFee = false;
  const add = (e: Omit<MoneyEntry, 'groupId' | 'estimated' | 'returnId'> & Partial<Pick<MoneyEntry, 'estimated' | 'returnId'>>): void => {
    entries.push({ estimated: false, returnId: null, ...e, groupId: input.groupId });
  };
  const ordersIn = (parcels: readonly MoneyParcel[]): MoneyOrder[] => input.orders.filter((o) => parcels.some((p) => p.orderIds.includes(o.id)));

  // ---- phần khách nhận được
  const delivered = input.parcels.filter((p) => p.outcome === 'delivered');
  const deliveredAt = input.deliveredAt;
  if (deliveredAt && delivered.length > 0 && !input.exchangeOrder) {
    const orders = ordersIn(delivered);
    let paidShipping = 0;
    for (const order of orders) {
      const { goodsVnd, shippingVnd } = paidByCustomer(order, input.parcels);
      paidShipping += shippingVnd;
      const refundedVnd = sum(
        input.returns.filter((r) => !r.failedDelivery && (r.sourceOrderId === null ? order === orders[0] : r.sourceOrderId === order.id)),
        (r) => r.refundedVnd,
      );
      add({ line: 'revenue', at: deliveredAt, reason: 'delivered', orderIds: [order.id], amountVnd: goodsVnd - refundedVnd, parts: { goodsVnd, refundedVnd } });
    }
    const orderIds = orders.map((o) => o.id);
    if (delivered.some((p) => p.feeVnd === null)) {
      missingFee = true;
    } else {
      const chargedVnd = sum(delivered, (p) => p.feeVnd ?? 0);
      add({
        line: 'shipping_difference',
        at: deliveredAt,
        reason: paidShipping === 0 ? (orders.every((o) => o.isResend) ? 'resend' : 'free_shipping') : orders.length > 1 ? 'merged' : 'quote_mismatch',
        orderIds,
        amountVnd: paidShipping - chargedVnd,
        parts: { customerPaidVnd: paidShipping, carrierChargedVnd: chargedVnd },
        estimated: delivered.some((p) => p.feeEstimated === true),
      });
    }
    const extraVnd = sum(delivered, (p) => p.extraFeeVnd ?? 0);
    if (extraVnd > 0) {
      add({ line: 'shipping_difference', at: deliveredAt, reason: 'redelivery', orderIds, amountVnd: extraVnd, parts: { customerPaidVnd: extraVnd, carrierChargedVnd: 0 } });
    }
    const packagingVnd = sum(delivered, (p) => p.packagingVnd);
    add({ line: 'packaging', at: deliveredAt, reason: 'delivered', orderIds, amountVnd: -packagingVnd, parts: { packagingVnd } });
  }

  // ---- phần giao thất bại quay về: chỉ tính khi kho đã kiểm xong
  const byDay = new Map<number, { returnedAt: Date; back: MoneyParcel[] }>();
  for (const p of input.exchangeOrder ? [] : input.parcels) {
    const returnedAt = p.outcome === 'returned' ? returnedParcelAt(p.parcelNo, input.returns, input.returnedAt) : null;
    if (!returnedAt) continue;
    const day = byDay.get(returnedAt.getTime()) ?? { returnedAt, back: [] };
    day.back.push(p);
    byDay.set(returnedAt.getTime(), day);
  }
  for (const { returnedAt, back } of byDay.values()) {
    const orderIds = ordersIn(back).map((o) => o.id);
    const chargedVnd = sum(back, (p) => p.feeVnd ?? 0);
    add({ line: 'shipping_difference', at: returnedAt, reason: 'failed_delivery', orderIds, amountVnd: -chargedVnd, parts: { customerPaidVnd: 0, carrierChargedVnd: chargedVnd }, estimated: back.some((p) => p.feeEstimated === true) });
    const packagingVnd = sum(back, (p) => p.packagingVnd);
    add({ line: 'packaging', at: returnedAt, reason: 'failed_delivery', orderIds, amountVnd: -packagingVnd, parts: { packagingVnd } });
  }

  // ---- kiện hãng làm mất: bao bì mất ngay, tiền bồi thường cùng ngày xác nhận mất
  for (const p of input.parcels) {
    if (p.outcome !== 'lost' || !p.lostAt) continue;
    if (!input.exchangeOrder) {
      add({ line: 'packaging', at: p.lostAt, reason: 'lost', orderIds: p.orderIds, amountVnd: -p.packagingVnd, parts: { packagingVnd: p.packagingVnd } });
    }
    if (p.compensationVnd !== null) {
      add({ line: 'compensation', at: p.lostAt, reason: 'lost', orderIds: p.orderIds, amountVnd: p.compensationVnd, parts: { compensationVnd: p.compensationVnd } });
    }
  }

  // ---- phiếu trả / đổi
  for (const r of input.returns) {
    const at = r.failedDelivery ? (r.at ?? input.returnedAt) : deliveredAt;
    if (!r.ready || !at) continue;
    const base = {
      at,
      returnId: r.id,
      reason: r.failedDelivery ? ('failed_delivery' as const) : r.exchange ? ('exchange' as const) : ('return' as const),
      orderIds: r.sourceOrderId ? [r.sourceOrderId] : input.orders.map((o) => o.id),
    };
    const shippingVnd = r.returnShippingVnd + r.exchangeShippingVnd;
    const wasted = r.redelivered && !input.exchangeOrder ? (r.outboundShippingVnd ?? 0) : 0;
    if (wasted > 0) {
      add({ ...base, line: 'shipping_difference', amountVnd: -wasted, parts: { customerPaidVnd: 0, carrierChargedVnd: wasted } });
    }
    if (shippingVnd > 0) {
      add({
        ...base,
        line: 'return_shipping',
        amountVnd: -shippingVnd,
        parts: { returnShippingVnd: r.returnShippingVnd, exchangeShippingVnd: r.exchangeShippingVnd },
        estimated: r.estimated,
      });
    }
    if (r.exchangePackagingVnd > 0) {
      add({ ...base, line: 'packaging', amountVnd: -r.exchangePackagingVnd, parts: { packagingVnd: r.exchangePackagingVnd } });
    }
    if (r.recoveredVnd > 0) add({ ...base, line: 'box_recovered', amountVnd: r.recoveredVnd, parts: { recoveredVnd: r.recoveredVnd } });
  }
  return { entries, missingFee };
}

/** Có chuyến giao nào đang lấy giá báo trước. Không xét ship trả về vì khoản đó luôn ước theo chuyến đi. */
export function hasQuotedShipping(entries: readonly MoneyEntry[]): boolean {
  return entries.some((e) => e.line === 'shipping_difference' && e.estimated);
}

export interface OperatingCost {
  /** Đơn đã giao trong kỳ, cùng số ở khung tiền. */
  deliveredOrders: number;
  /** Tiền hãng thu cho mọi chuyến: giao đi, trả về, gửi hàng đổi. Chưa trừ phần khách trả. */
  shippingVnd: number;
  /** Bao bì đã dùng trừ phần thu hồi dùng lại được. */
  packagingVnd: number;
  /** null = kỳ này chưa giao đơn nào. */
  shippingPerOrderVnd: number | null;
  packagingPerOrderVnd: number | null;
  perOrderVnd: number | null;
  /** Chi phí ÷ doanh thu sau hoàn trả; null khi doanh thu bằng 0 hoặc âm. */
  rate: number | null;
}

/** Chi phí vận hành của đúng các đơn trong khung tiền, nên cùng phạm vi với "Còn lại". */
export function operatingCostOf(entries: readonly MoneyEntry[], totals: MoneyTotals, deliveredOrders: number): OperatingCost {
  const outbound = sum(entries.filter((e) => e.line === 'shipping_difference'), (e) => e.parts.carrierChargedVnd ?? 0);
  const plain = (vnd: number): number => (vnd === 0 ? 0 : vnd); // −0 thành 0
  const shippingVnd = plain(outbound - totals.return_shipping);
  const packagingVnd = plain(-totals.packaging - totals.box_recovered);
  const perOrder = (vnd: number): number | null => (deliveredOrders === 0 ? null : Math.round(vnd / deliveredOrders));
  return {
    deliveredOrders, shippingVnd, packagingVnd,
    shippingPerOrderVnd: perOrder(shippingVnd), packagingPerOrderVnd: perOrder(packagingVnd), perOrderVnd: perOrder(shippingVnd + packagingVnd),
    rate: totals.revenue > 0 ? (shippingVnd + packagingVnd) / totals.revenue : null,
  };
}

export type MoneyTotals = Record<MoneyLine, number> & { remaining: number };

/** Cộng các dòng; chi phí giữ dấu âm để cộng thẳng ra "Còn lại". */
export function totalsOf(entries: readonly MoneyEntry[]): MoneyTotals {
  const totals: MoneyTotals = { revenue: 0, shipping_difference: 0, return_shipping: 0, packaging: 0, box_recovered: 0, compensation: 0, remaining: 0 };
  for (const e of entries) {
    totals[e.line] += e.amountVnd;
    totals.remaining += e.amountVnd;
  }
  return totals;
}
