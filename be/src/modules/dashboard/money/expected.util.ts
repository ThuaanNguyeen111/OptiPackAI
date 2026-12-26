import type { PickedGoods, ProfitEntry } from './goods-cost.util';
import type { MoneyEntry } from './order-money.util';

/**
 * Ô DỰ KIẾN của AURELLE, Chợ Phiên: các đơn ĐẶT trong kỳ mà giao hết thì được bao nhiêu. Hàm thuần, không đụng DB.
 * Tính theo ngày đặt, còn khung lời lỗ tính theo ngày giao, nên hai chỗ có thể khác số.
 */
export interface UnitCost {
  /** null = chưa có giá, không phải 0 đồng. */
  unitCostVnd: number | null;
  estimated: boolean;
}

/** Đơn chưa giao xong. Số của cả nhóm được chia đều cho các đơn còn hiệu lực trong nhóm. */
export interface PendingOrder {
  /** Tiền hàng, đã trừ phần shop báo thiếu và phần hãng làm mất. */
  goodsVnd: number;
  shippingPaidVnd: number;
  items: { sku: string; quantity: number }[];
  ordersInGroup: number;
  picked: ReadonlyMap<string, PickedGoods>;
  /** Giá vốn ước tính khi chưa lấy hàng, theo SKU. */
  stock: ReadonlyMap<string, UnitCost>;
  /** Bao bì của cả nhóm; null = chưa có kế hoạch đóng gói. */
  packagingVnd: number | null;
  packed: boolean;
  /** Hãng thu cho cả nhóm; null = chưa tạo vận đơn. */
  carrierFeeVnd: number | null;
}

export interface ExpectedMoney {
  /** Đơn đặt trong kỳ, không gồm đơn hủy và chờ thanh toán. */
  ordersPlaced: number;
  ordersDelivered: number;
  /** Đơn đang chuẩn bị hoặc đang đi. Phần còn lại là đơn hoàn về, gặp sự cố. */
  ordersPending: number;
  revenue: { doneVnd: number; ifAllDeliveredVnd: number };
  profit: { doneVnd: number; ifAllDeliveredVnd: number };
  /** Phần của các đơn chưa giao; chi phí là số âm. */
  pending: { revenueVnd: number; shippingDifferenceVnd: number; packagingVnd: number; goodsCostVnd: number };
  /** Vì sao là số ước tính. */
  estimate: {
    /** Bao bì bình quân 1 đơn trong 30 ngày gần nhất, dùng cho đơn chưa có kế hoạch; null = chưa có đơn nào để lấy. */
    packagingPerOrderVnd: number | null;
    ordersWithoutPacking: number;
    ordersWithEstimatedCost: number;
    unitsWithoutCost: number;
  };
}

export interface ExpectedInput {
  /** Mọi đơn đặt trong kỳ, kể cả đơn hủy (đơn hủy vẫn có thể đã tốn tiền). */
  placedIds: ReadonlySet<string>;
  ordersPlaced: number;
  ordersDelivered: number;
  /** Các dòng tiền và dòng tiền lời đã ghi nhận. */
  entries: readonly (MoneyEntry | ProfitEntry)[];
  /** Đơn gửi lại hàng mất tính về đơn gốc của khách. */
  rootOf: (orderId: string) => string;
  pending: readonly PendingOrder[];
  packagingPerOrderVnd: number | null;
}

export function expectedMoney(input: ExpectedInput): ExpectedMoney {
  // Nhóm gộp có đơn của kỳ khác: chỉ lấy phần của các đơn đặt trong kỳ này.
  let revenueDone = 0;
  let profitDone = 0;
  for (const e of input.entries) {
    const roots = [...new Set(e.orderIds.map(input.rootOf))];
    const own = roots.filter((id) => input.placedIds.has(id)).length;
    if (own === 0) continue;
    const amount = (e.amountVnd * own) / roots.length;
    if (e.line === 'revenue') revenueDone += amount;
    profitDone += amount;
  }

  const pending = { revenueVnd: 0, shippingDifferenceVnd: 0, packagingVnd: 0, goodsCostVnd: 0 };
  let ordersWithoutPacking = 0;
  let ordersWithEstimatedCost = 0;
  let unitsWithoutCost = 0;
  for (const o of input.pending) {
    pending.revenueVnd += o.goodsVnd;
    // Chưa tạo vận đơn: khách trả đúng giá hãng báo lúc đặt, nên coi như không chênh.
    if (o.carrierFeeVnd !== null) pending.shippingDifferenceVnd += o.shippingPaidVnd - o.carrierFeeVnd / o.ordersInGroup;
    if (!o.packed) ordersWithoutPacking += 1;
    pending.packagingVnd -= o.packagingVnd !== null ? o.packagingVnd / o.ordersInGroup : (input.packagingPerOrderVnd ?? 0);
    let estimated = false;
    for (const item of o.items) {
      const cost = costOf(o.picked.get(item.sku)) ?? o.stock.get(item.sku);
      if (cost?.unitCostVnd == null) unitsWithoutCost += item.quantity;
      else pending.goodsCostVnd -= cost.unitCostVnd * item.quantity;
      if (cost?.estimated) estimated = true;
    }
    if (estimated) ordersWithEstimatedCost += 1;
  }
  const round = Math.round;
  const rounded = {
    revenueVnd: round(pending.revenueVnd), shippingDifferenceVnd: round(pending.shippingDifferenceVnd), packagingVnd: round(pending.packagingVnd), goodsCostVnd: round(pending.goodsCostVnd),
  };
  const revenue = round(revenueDone);
  const profit = round(profitDone);
  return {
    ordersPlaced: input.ordersPlaced,
    ordersDelivered: input.ordersDelivered,
    ordersPending: input.pending.length,
    revenue: { doneVnd: revenue, ifAllDeliveredVnd: revenue + rounded.revenueVnd },
    profit: { doneVnd: profit, ifAllDeliveredVnd: profit + rounded.revenueVnd + rounded.shippingDifferenceVnd + rounded.packagingVnd + rounded.goodsCostVnd },
    pending: rounded,
    estimate: { packagingPerOrderVnd: input.packagingPerOrderVnd, ordersWithoutPacking, ordersWithEstimatedCost, unitsWithoutCost },
  };
}

/** Giá bình quân của hàng đã lấy cho nhóm; chưa lấy món nào có giá thì undefined. */
function costOf(picked: PickedGoods | undefined): UnitCost | undefined {
  const priced = (picked?.lots ?? []).filter((lot) => lot.unitCostVnd !== null);
  const units = priced.reduce((sum, lot) => sum + lot.quantity, 0);
  if (units === 0) return undefined;
  return { unitCostVnd: priced.reduce((sum, lot) => sum + (lot.unitCostVnd ?? 0) * lot.quantity, 0) / units, estimated: priced.some((lot) => lot.estimated) };
}
