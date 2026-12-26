import type { ReturnCost } from '../../shipments/return-cost.util';
import type { DiscardedGoods, ProfitEntry, ProfitReason } from './goods-cost.util';
import type { MoneyEntry } from './order-money.util';

/**
 * Ô LỖ của AURELLE, Chợ Phiên: gom các khoản mất để xem một chỗ. Hàm thuần, không đụng DB.
 * Mọi khoản đã nằm sẵn trong "Còn lại" và tiền lời, nên CHỈ ĐỂ XEM, không trừ thêm lần nữa.
 */
export const LOSS_KINDS = [
  'discarded_goods', // khách trả hoặc giao thất bại, hàng không bán lại được
  'lost_goods', // hãng làm mất, sau khi trừ tiền bồi thường
  'warehouse_loss', // hỏng trong lúc lấy, đóng gói
  'return_shipping', // ship hàng trả về, ship gửi hàng đổi
  'failed_delivery', // ship đi và về của kiện giao thất bại
  'packaging', // thùng, vật tư không thu hồi được
] as const;
export type LossKind = (typeof LOSS_KINDS)[number];

export interface LossEntry {
  kind: LossKind;
  /** Số tiền mất, luôn dương. */
  lossVnd: number;
  at: Date;
  reason: ProfitReason;
  groupId: string;
  orderIds: string[];
  returnId: string | null;
  estimated: boolean;
  /** Món chưa có giá nhập nên chưa nằm trong `lossVnd`. */
  unitsWithoutCost: number;
}

export interface SettledReturn {
  id: string;
  at: Date;
  failedDelivery: boolean;
  exchange: boolean;
  orderIds: string[];
  cost: ReturnCost;
}

export interface GroupLossInput {
  groupId: string;
  money: readonly MoneyEntry[];
  profit: readonly ProfitEntry[];
  discarded: readonly DiscardedGoods[];
  /** Phiếu kho đã kiểm xong và đủ số. */
  returns: readonly SettledReturn[];
}

export function groupLoss(input: GroupLossInput): LossEntry[] {
  const out: LossEntry[] = [];
  const add = (row: Omit<LossEntry, 'groupId' | 'unitsWithoutCost'> & { unitsWithoutCost?: number }): void => {
    if (row.lossVnd > 0 || (row.unitsWithoutCost ?? 0) > 0) out.push({ unitsWithoutCost: 0, ...row, groupId: input.groupId });
  };
  for (const r of input.returns) {
    const c = r.cost;
    const base = { at: r.at, orderIds: r.orderIds, returnId: r.id, reason: r.failedDelivery ? ('failed_delivery' as const) : r.exchange ? ('exchange' as const) : ('return' as const) };
    const shipping = (c.outboundShipping.amountVnd ?? 0) + (c.returnShipping.amountVnd ?? 0) + (c.exchangeShipping.amountVnd ?? 0);
    add({ ...base, kind: r.failedDelivery ? 'failed_delivery' : 'return_shipping', lossVnd: shipping, estimated: c.estimated });
    add({ ...base, kind: 'packaging', lossVnd: c.box.costVnd + c.materials.costVnd + (c.exchangePackagingVnd ?? 0), estimated: false });
  }
  for (const d of input.discarded) {
    add({ kind: 'discarded_goods', at: d.at, reason: d.reason, orderIds: d.orderIds, returnId: d.returnId, lossVnd: d.costVnd, estimated: d.estimatedVnd > 0, unitsWithoutCost: d.unitsWithoutCost });
  }

  // Hãng làm mất: giá vốn trừ bồi thường, theo từng lần xác nhận. Bồi thường nhiều hơn giá vốn thì không có lỗ.
  const lost = new Map<number, { costVnd: number; paidVnd: number; estimatedVnd: number; missing: number; orderIds: string[] }>();
  const at = (e: { at: Date; orderIds: string[] }): NonNullable<ReturnType<typeof lost.get>> => {
    const row = lost.get(e.at.getTime()) ?? { costVnd: 0, paidVnd: 0, estimatedVnd: 0, missing: 0, orderIds: [] };
    row.orderIds = [...new Set([...row.orderIds, ...e.orderIds])];
    lost.set(e.at.getTime(), row);
    return row;
  };
  for (const e of input.profit) {
    if (e.line !== 'goods_cost' || e.reason !== 'lost') continue;
    const row = at(e);
    row.costVnd -= e.amountVnd;
    row.estimatedVnd -= e.estimatedVnd;
    row.missing += e.unitsWithoutCost;
  }
  for (const e of input.money) {
    if (e.reason !== 'lost') continue;
    if (e.line === 'compensation') at(e).paidVnd += e.amountVnd;
    if (e.line === 'packaging') add({ kind: 'packaging', at: e.at, reason: 'lost', orderIds: e.orderIds, returnId: null, lossVnd: -e.amountVnd, estimated: false });
  }
  for (const [time, row] of lost) {
    add({ kind: 'lost_goods', at: new Date(time), reason: 'lost', orderIds: row.orderIds, returnId: null, lossVnd: Math.max(0, row.costVnd - row.paidVnd), estimated: row.estimatedVnd > 0, unitsWithoutCost: row.missing });
  }
  return out;
}

/** Hàng hỏng trong kho đã có dòng riêng trong khối tiền lời; đổi sang cùng khuôn với các khoản mất khác. */
export function lossOfWarehouse(e: ProfitEntry): LossEntry {
  return {
    kind: 'warehouse_loss', lossVnd: Math.abs(e.amountVnd), at: e.at, reason: e.reason, groupId: e.groupId, orderIds: e.orderIds, returnId: null,
    estimated: e.estimatedVnd !== 0, unitsWithoutCost: e.unitsWithoutCost,
  };
}

export interface LossTotals {
  totalVnd: number;
  /** Có khoản nào lấy từ số ước tính. */
  estimated: boolean;
  unitsWithoutCost: number;
  /** Đủ mọi loại, loại không có khoản nào thì 0. */
  byKind: { kind: LossKind; lossVnd: number; count: number }[];
}

export function lossTotals(entries: readonly LossEntry[]): LossTotals {
  const sum = (rows: readonly LossEntry[], pick: (e: LossEntry) => number): number => rows.reduce((total, e) => total + pick(e), 0);
  return {
    totalVnd: sum(entries, (e) => e.lossVnd),
    estimated: entries.some((e) => e.estimated),
    unitsWithoutCost: sum(entries, (e) => e.unitsWithoutCost),
    byKind: LOSS_KINDS.map((kind) => {
      const rows = entries.filter((e) => e.kind === kind);
      return { kind, lossVnd: sum(rows, (e) => e.lossVnd), count: rows.length };
    }),
  };
}
