import { api } from '@/features/auth/auth-store';
import type { MarketplaceOrderDetail, MarketplaceOrderListItem } from '@optipack/ops-core/orders';
import { readOrder, readOrderList } from './orders-model';

export const orders = {
  /** `q`: mã đơn, mã nhóm, tên/SĐT người nhận (BE AOFP-302). `before`: con trỏ trang sau. `awaitingCancel`: chỉ đơn chờ xác nhận hủy. */
  async list(q: string, before: string | null, awaitingCancel = false): Promise<{ orders: MarketplaceOrderListItem[]; nextCursor: string | null }> {
    return readOrderList(await api.get('/orders', { query: { q: q.trim() || undefined, before: before ?? undefined, need_cancel_confirm: awaitingCancel ? 'true' : undefined, limit: 50 } }));
  },
  async get(id: string): Promise<MarketplaceOrderDetail> {
    return readOrder(await api.get(`/orders/${encodeURIComponent(id)}`));
  },
  /** Các đơn cùng nhóm (để chuyển nhanh sang đơn khác). */
  async siblings(groupId: string): Promise<MarketplaceOrderListItem[]> {
    return readOrderList(await api.get('/orders', { query: { consolidated_group_id: groupId, limit: 100 } })).orders;
  },
  async cancel(orderId: string, reason: string): Promise<void> {
    await api.post(`/order-groups/orders/${encodeURIComponent(orderId)}/seller-cancel`, { reason: reason.trim() });
  },
};
