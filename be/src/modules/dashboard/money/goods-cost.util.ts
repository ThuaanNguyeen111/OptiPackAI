import { returnedParcelAt, type MoneyReason, type ParcelOutcome } from './order-money.util';

/**
 * GIÁ VỐN VÀ TIỀN LỜI của AURELLE, Chợ Phiên. Hàm thuần, không đụng DB.
 *
 * Một nguyên tắc cho mọi trường hợp: món rời kho thì tính giá vốn, món nhập lại kho được thì cộng lại.
 * Món bị bỏ không cộng lại và cũng không trừ thêm lần nữa.
 *
 * Để riêng khỏi MONEY_LINES: `totalsOf` cộng mọi dòng ở đó vào "Còn lại", mà "Còn lại" không được đổi.
 */
export const PROFIT_LINES = ['goods_cost', 'goods_restocked', 'warehouse_loss'] as const;
export type ProfitLine = (typeof PROFIT_LINES)[number];

export type ProfitReason =
  | MoneyReason
  | 'damaged_on_shelf' // hỏng khi còn trên kệ
  | 'damaged_after_pick' // hỏng sau khi đã quét lấy
  | 'rejected_at_packing'; // bị loại lúc đóng gói

export interface CostedLot {
  lotCode: string;
  quantity: number;
  /** null = lô chưa có giá, không phải hàng 0 đồng. */
  unitCostVnd: number | null;
  estimated: boolean;
}

/** Hàng của 1 SKU nhóm đơn thật sự lấy khỏi kho. `units` lớn hơn tổng các lô = có món không rõ lô. */
export interface PickedGoods {
  units: number;
  lots: CostedLot[];
}

export interface ProfitEntry {
  line: ProfitLine;
  /** Phần cộng vào tiền lời: chi phí là số âm. */
  amountVnd: number;
  /** Phần của `amountVnd` lấy từ giá ước tính, cùng dấu. */
  estimatedVnd: number;
  at: Date;
  reason: ProfitReason;
  groupId: string;
  orderIds: string[];
  returnId: string | null;
  sku: string;
  quantity: number;
  /** Số món chưa có giá nên chưa nằm trong `amountVnd`. */
  unitsWithoutCost: number;
  /** Giá bình quân của các món có giá; null = chưa món nào có giá. */
  unitCostVnd: number | null;
  lotCodes: string[];
}

export interface GoodsParcel {
  parcelNo?: number;
  orderIds: string[];
  contents: { orderId: string; sku: string; quantity: number }[];
  outcome: ParcelOutcome;
  lostAt: Date | null;
}

export interface GoodsReturn {
  id: string;
  failedDelivery: boolean;
  exchange: boolean;
  /** Phiếu của riêng một kiện, và ngày kho nhận kiện đó. */
  parcelNo?: number | null;
  at?: Date | null;
  /** Kho đã kiểm xong. */
  closed: boolean;
  /** Cùng điều kiện với phí ship và bao bì hàng đổi / hàng giao thất bại, để các khoản hiện cùng lúc. */
  ready: boolean;
  sourceOrderId: string | null;
  restocked: { sku: string; quantity: number }[];
  /** Món shop mất hẳn: đã hoàn tiền hoặc đổi mà không nhập lại được. Chỉ để tính ô lỗ, không trừ thêm. */
  gone?: { sku: string; quantity: number }[];
  /** Hàng lấy khỏi kho cho đơn đổi (EXC-…); null = không phải phiếu đổi, hoặc chưa có đơn đổi. */
  replacement: { picked: ReadonlyMap<string, PickedGoods>; ordered: { sku: string; quantity: number }[] } | null;
}

export interface GroupGoodsInput {
  groupId: string;
  /** Nhóm của đơn đổi: giá vốn ghi ở phiếu đổi sinh ra nó, nên ở đây không tính lại. */
  exchangeOrder: boolean;
  deliveredAt: Date | null;
  returnedAt: Date | null;
  parcels: GoodsParcel[];
  picked: ReadonlyMap<string, PickedGoods>;
  /** Số khách đặt, chỉ dùng khi không còn lượt lấy hàng nào để đọc. */
  ordered: { sku: string; quantity: number }[];
  returns: GoodsReturn[];
}

/** Giá vốn của món quay về mà phải bỏ. Đã nằm trong dòng giá vốn, ghi riêng để xem. */
export interface DiscardedGoods {
  returnId: string;
  at: Date;
  reason: ProfitReason;
  orderIds: string[];
  costVnd: number;
  estimatedVnd: number;
  unitsWithoutCost: number;
}

export interface GroupGoodsCost {
  entries: ProfitEntry[];
  discarded: DiscardedGoods[];
  /** Không đủ dữ liệu để tính hết: kế hoạch cũ không ghi món trong kiện, hoặc món quay về không khớp món đã gửi. */
  notComputed: boolean;
}

/** Các cái thứ `from` đến trước `to` của SKU đã nằm trong một kiện. */
interface SentRange {
  from: number;
  to: number;
  orderId: string;
  outcome: ParcelOutcome;
}

interface Share {
  costVnd: number;
  estimatedVnd: number;
  missing: number;
}

/**
 * Chia giá vốn của 1 SKU cho từng cái. Không biết cái nào lấy từ lô nào nên chia theo bình quân.
 * Làm tròn trên số cộng dồn nên tổng các phần luôn đúng bằng tổng của nhóm; cái nào quay về thì cộng lại
 * đúng số đã trừ của chính nó.
 */
class CostPool {
  readonly unitCostVnd: number | null;
  readonly lotCodes: string[];
  readonly units: number;
  private readonly total: Share;
  private taken = 0;
  private readonly sent: SentRange[] = [];

  constructor(goods: PickedGoods | undefined, needed: number) {
    const lots = goods?.lots ?? [];
    const priced = lots.filter((lot) => lot.unitCostVnd !== null);
    const worth = (rows: readonly CostedLot[]): number => rows.reduce((sum, lot) => sum + (lot.unitCostVnd ?? 0) * lot.quantity, 0);
    const pricedUnits = priced.reduce((sum, lot) => sum + lot.quantity, 0);
    this.units = Math.max(goods?.units ?? 0, needed);
    this.total = { costVnd: worth(priced), estimatedVnd: worth(priced.filter((lot) => lot.estimated)), missing: Math.max(0, this.units - pricedUnits) };
    this.unitCostVnd = pricedUnits > 0 ? Math.round(this.total.costVnd / pricedUnits) : null;
    this.lotCodes = [...new Set(lots.map((lot) => lot.lotCode))];
  }

  /** Phần của `quantity` cái kế tiếp, gửi trong kiện nào của đơn nào. */
  send(quantity: number, orderId: string, outcome: ParcelOutcome): Share {
    const from = Math.min(this.taken, this.units);
    this.taken = Math.min(from + quantity, this.units);
    this.sent.push({ from, to: this.taken, orderId, outcome });
    return this.share(from, this.taken);
  }

  /** `quantity` cái quay về từ các kiện có kết quả `outcome`. `found` nhỏ hơn `quantity` = có cái không khớp món đã gửi. */
  giveBack(quantity: number, outcome: ParcelOutcome, orderId: string | null): Share & { found: number } {
    const out = { costVnd: 0, estimatedVnd: 0, missing: 0, found: 0 };
    for (const range of this.sent) {
      if (out.found === quantity) break;
      if (range.outcome !== outcome || (orderId && range.orderId && range.orderId !== orderId)) continue;
      const count = Math.min(quantity - out.found, range.to - range.from);
      const part = this.share(range.from, range.from + count);
      range.from += count;
      out.found += count;
      out.costVnd += part.costVnd;
      out.estimatedVnd += part.estimatedVnd;
      out.missing += part.missing;
    }
    return out;
  }

  all(): Share {
    return this.share(0, this.units);
  }

  private share(from: number, to: number): Share {
    const part = (value: number): number => (this.units === 0 ? 0 : Math.round((value * to) / this.units) - Math.round((value * from) / this.units));
    return { costVnd: part(this.total.costVnd), estimatedVnd: part(this.total.estimatedVnd), missing: part(this.total.missing) };
  }
}

function sumBySku(rows: readonly { sku: string; quantity: number }[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const row of rows) out.set(row.sku, (out.get(row.sku) ?? 0) + row.quantity);
  return out;
}

export function groupGoodsCost(input: GroupGoodsInput): GroupGoodsCost {
  const entries: ProfitEntry[] = [];
  const parcels = unpackable(input);
  const discarded: DiscardedGoods[] = [];
  if (!parcels) return { entries, discarded, notComputed: true };

  const add = (
    line: 'goods_cost' | 'goods_restocked',
    pool: CostPool,
    row: Pick<ProfitEntry, 'at' | 'reason' | 'orderIds' | 'returnId' | 'sku' | 'quantity'>,
    share: Share,
  ): void => {
    const sign = line === 'goods_cost' ? -1 : 1;
    entries.push({
      ...row,
      line,
      groupId: input.groupId,
      amountVnd: signed(sign, share.costVnd),
      estimatedVnd: signed(sign, share.estimatedVnd),
      unitsWithoutCost: share.missing,
      unitCostVnd: pool.unitCostVnd,
      lotCodes: pool.lotCodes,
    });
  };

  const packed = sumBySku(parcels.flatMap((p) => p.contents));
  const skus = new Set([...input.picked.keys(), ...packed.keys()]);
  const pools = new Map([...skus].map((sku) => [sku, new CostPool(input.picked.get(sku), packed.get(sku) ?? 0)]));
  let notComputed = parcels.length === 0 && (input.deliveredAt ?? input.returnedAt) !== null;

  // Phiếu cũ chung cho cả vận đơn: phải đủ mọi phiếu. Phiếu theo kiện thì xét từng kiện.
  const failed = input.returns.filter((r) => r.failedDelivery && !r.parcelNo);
  const sharedReady = failed.length > 0 && failed.every((r) => r.ready);
  const backAtOf = (r: GoodsReturn): Date | null => (r.parcelNo ? (r.ready ? (r.at ?? input.returnedAt) : null) : sharedReady ? input.returnedAt : null);

  // ---- hàng rời kho. Kiện còn trên đường vẫn lấy phần của nó để các kiện khác không bị chia sai.
  for (const parcel of parcels) {
    const when = settledAt(parcel, input);
    for (const item of parcel.contents) {
      const pool = pools.get(item.sku);
      if (!pool) continue;
      const share = pool.send(item.quantity, item.orderId, parcel.outcome);
      if (!when || input.exchangeOrder) continue;
      add('goods_cost', pool, { ...when, orderIds: item.orderId ? [item.orderId] : parcel.orderIds, returnId: null, sku: item.sku, quantity: item.quantity }, share);
    }
  }

  // ---- hàng quay lại và hàng gửi đổi
  const allOrders = [...new Set(parcels.flatMap((p) => p.orderIds))];
  for (const r of input.returns) {
    const orderIds = r.sourceOrderId ? [r.sourceOrderId] : allOrders;
    const reason = r.failedDelivery ? ('failed_delivery' as const) : r.exchange ? ('exchange' as const) : ('return' as const);
    const restockedAt = r.failedDelivery ? backAtOf(r) : input.deliveredAt;
    if (r.closed && restockedAt) {
      for (const [sku, quantity] of sumBySku(r.restocked)) {
        const pool = pools.get(sku);
        const share = pool?.giveBack(quantity, r.failedDelivery ? 'returned' : 'delivered', r.sourceOrderId);
        // Quay về từ kiện không tính tiền (kiện hãng đã hủy): lúc đi chưa trừ giá vốn nên lúc về cũng không cộng.
        const uncharged = pool && share ? pool.giveBack(quantity - share.found, 'ignored', r.sourceOrderId).found : 0;
        if ((share?.found ?? 0) + uncharged < quantity) notComputed = true;
        if (pool && share && share.found > 0) add('goods_restocked', pool, { at: restockedAt, reason, orderIds, returnId: r.id, sku, quantity: share.found }, share);
      }
    }
    if (r.exchange && r.ready && r.replacement && input.deliveredAt) {
      const wanted = r.replacement.picked.size > 0 ? new Map<string, number>() : sumBySku(r.replacement.ordered);
      for (const sku of new Set([...r.replacement.picked.keys(), ...wanted.keys()])) {
        const pool = new CostPool(r.replacement.picked.get(sku), wanted.get(sku) ?? 0);
        add('goods_cost', pool, { at: input.deliveredAt, reason: 'exchange', orderIds, returnId: r.id, sku, quantity: pool.units }, pool.all());
      }
    }
  }
  // ---- món phải bỏ, xét sau cùng để phần cộng lại ở trên không đổi
  for (const r of input.returns) {
    const at = r.failedDelivery ? backAtOf(r) : input.deliveredAt;
    if (!r.closed || !at || !r.gone?.length) continue;
    const row: DiscardedGoods = {
      returnId: r.id, at, reason: r.failedDelivery ? 'failed_delivery' : r.exchange ? 'exchange' : 'return',
      orderIds: r.sourceOrderId ? [r.sourceOrderId] : allOrders, costVnd: 0, estimatedVnd: 0, unitsWithoutCost: 0,
    };
    for (const [sku, quantity] of sumBySku(r.gone)) {
      const share = pools.get(sku)?.giveBack(quantity, r.failedDelivery ? 'returned' : 'delivered', r.sourceOrderId);
      row.costVnd += share?.costVnd ?? 0;
      row.estimatedVnd += share?.estimatedVnd ?? 0;
      row.unitsWithoutCost += share?.missing ?? 0;
    }
    discarded.push(row);
  }
  return { entries, discarded, notComputed };
}

/** Món hỏng, thiếu, sai trong lúc lấy và đóng gói: ghi vào ngày báo, không trộn vào giá vốn hàng bán. */
export function warehouseLoss(row: { groupId: string; orderIds: string[]; at: Date; reason: ProfitReason; sku: string; goods: PickedGoods }): ProfitEntry {
  const pool = new CostPool(row.goods, 0);
  const share = pool.all();
  return {
    line: 'warehouse_loss',
    at: row.at,
    reason: row.reason,
    groupId: row.groupId,
    orderIds: row.orderIds,
    returnId: null,
    sku: row.sku,
    quantity: pool.units,
    amountVnd: signed(-1, share.costVnd),
    estimatedVnd: signed(-1, share.estimatedVnd),
    unitsWithoutCost: share.missing,
    unitCostVnd: pool.unitCostVnd,
    lotCodes: pool.lotCodes,
  };
}

export interface ProfitTotals {
  goodsCostVnd: number;
  goodsRestockedVnd: number;
  warehouseLossVnd: number;
  /** remaining + ba khoản trên. */
  totalVnd: number;
  /** Phần của goodsCostVnd lấy từ giá ước tính. */
  estimatedCostVnd: number;
  /** Món đã rời kho mà chưa có giá: có món nào thì tiền lời đang cao hơn thật. */
  unitsWithoutCost: number;
  /** Nhóm đơn chưa tính đủ giá vốn vì thiếu dữ liệu cũ. */
  groupsWithoutGoodsCost: number;
}

export function profitOf(remaining: number, entries: readonly ProfitEntry[], groupsWithoutGoodsCost: number): ProfitTotals {
  const sum = (line: ProfitLine, pick: (e: ProfitEntry) => number): number => entries.filter((e) => e.line === line).reduce((total, e) => total + pick(e), 0);
  const goodsCostVnd = sum('goods_cost', (e) => e.amountVnd);
  const goodsRestockedVnd = sum('goods_restocked', (e) => e.amountVnd);
  const warehouseLossVnd = sum('warehouse_loss', (e) => e.amountVnd);
  return {
    goodsCostVnd,
    goodsRestockedVnd,
    warehouseLossVnd,
    totalVnd: remaining + goodsCostVnd + goodsRestockedVnd + warehouseLossVnd,
    estimatedCostVnd: sum('goods_cost', (e) => e.estimatedVnd),
    unitsWithoutCost: sum('goods_cost', (e) => e.unitsWithoutCost) + sum('warehouse_loss', (e) => e.unitsWithoutCost),
    groupsWithoutGoodsCost,
  };
}

const signed = (sign: 1 | -1, value: number): number => (value === 0 ? 0 : sign * value);

/** Kiện này kết thúc lúc nào; null = chưa tính (còn trên đường, hoặc quay về mà kho chưa kiểm). */
function settledAt(parcel: GoodsParcel, input: GroupGoodsInput): { at: Date; reason: ProfitReason } | null {
  if (parcel.outcome === 'delivered') return input.deliveredAt ? { at: input.deliveredAt, reason: 'delivered' } : null;
  if (parcel.outcome === 'returned') {
    const at = returnedParcelAt(parcel.parcelNo ?? 0, input.returns, input.returnedAt);
    return at ? { at, reason: 'failed_delivery' } : null;
  }
  if (parcel.outcome === 'lost') return parcel.lostAt ? { at: parcel.lostAt, reason: 'lost' } : null;
  return null;
}

/** Kế hoạch cũ không ghi món: mọi kiện cùng kết quả thì coi như một kiện chứa cả nhóm; khác nhau thì null. */
function unpackable(input: GroupGoodsInput): GoodsParcel[] | null {
  const { parcels } = input;
  const [first] = parcels;
  if (!first || parcels.every((p) => p.contents.length > 0)) return parcels;
  if (parcels.some((p) => p.outcome !== first.outcome)) return null;
  const goods = input.picked.size > 0 ? [...input.picked].map(([sku, g]) => ({ sku, quantity: g.units })) : [...sumBySku(input.ordered)].map(([sku, quantity]) => ({ sku, quantity }));
  return [{ ...first, orderIds: [...new Set(parcels.flatMap((p) => p.orderIds))], contents: goods.map((g) => ({ orderId: '', ...g })) }];
}
