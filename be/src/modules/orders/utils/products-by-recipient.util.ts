import { normalizeRecipientName } from '../../order-groups/utils/recipient-name.util';
import { summarizeOrderProducts, type OrderProductLine, type RawOrderItemForAggregation } from './aggregate-order-items.util';

/** 24/12/2026 — hàng của một người nhận trong nhóm đơn (trang Giao hàng, Lịch bàn giao). */
export interface RecipientProducts {
  /** null = đơn không có tên người nhận. */
  name: string | null;
  /** Các sàn người này đặt, theo thứ tự đơn về. */
  platforms: string[];
  products: OrderProductLine[];
}

interface OrderForRecipient {
  name: string | null | undefined;
  platform: string | null | undefined;
  items: readonly Pick<RawOrderItemForAggregation, 'sku' | 'name' | 'variation' | 'quantity' | 'status'>[];
}

// Chức năng: Chia hàng của nhóm đơn theo tên người nhận; cùng tên đặt ở nhiều sàn thì chung một phần.
export function productsByRecipient(orders: readonly OrderForRecipient[]): RecipientProducts[] {
  const byName = new Map<string, { name: string | null; platforms: string[]; items: OrderForRecipient['items'][number][] }>();
  for (const order of orders) {
    const name = order.name?.trim() ?? '';
    const key = normalizeRecipientName(name);
    const row = byName.get(key) ?? { name: name === '' ? null : name, platforms: [], items: [] };
    if (order.platform && !row.platforms.includes(order.platform)) row.platforms.push(order.platform);
    row.items.push(...order.items);
    byName.set(key, row);
  }
  return [...byName.values()].map((row) => ({
    name: row.name,
    platforms: row.platforms,
    products: summarizeOrderProducts(row.items),
  }));
}
