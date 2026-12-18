import { UserRole } from '@/features/auth/auth-models';
import { ApiError } from '@/lib/api/api-error';
import { sellerCanCancel, type MarketplaceOrderDetail, type MarketplaceOrderListItem } from '@optipack/ops-core/orders';

const record = (value: unknown): Record<string, unknown> | null =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;

const bad = (): ApiError => new ApiError('Máy chủ trả dữ liệu đơn hàng không đúng dạng.', { status: 0, errorCode: 'BAD_RESPONSE' });

/** `GET /orders` → `{ orders, nextCursor }`. BE trả đúng kiểu của web; chỉ bỏ dòng thiếu id. */
export function readOrderList(raw: unknown): { orders: MarketplaceOrderListItem[]; nextCursor: string | null } {
  const body = record(raw);
  if (!body || !Array.isArray(body.orders)) throw bad();
  const orders = body.orders.filter((row): row is MarketplaceOrderListItem => typeof record(row)?.id === 'string');
  return { orders, nextCursor: typeof body.nextCursor === 'string' && body.nextCursor ? body.nextCursor : null };
}

/** `GET /orders/:id` → chi tiết; thiếu mảng món thì coi như rỗng để màn không vỡ. */
export function readOrder(raw: unknown): MarketplaceOrderDetail {
  const body = record(raw);
  const order = record(body?.order) ?? body;
  if (!order || typeof order.id !== 'string') throw bad();
  return { ...(order as MarketplaceOrderDetail), items: Array.isArray(order.items) ? (order.items as MarketplaceOrderDetail['items']) : [] };
}

/** Hủy phía người bán: chỉ Admin + chủ shop (khớp `@Roles` BE), đơn website còn hủy được. */
export function canCancelOrder(order: MarketplaceOrderDetail, role: UserRole): boolean {
  return (role === UserRole.ADMIN || role === UserRole.STORE_OWNER) && sellerCanCancel(order);
}

export const CANCEL_REASONS = ['Khách đổi ý', 'Hết hàng', 'Sai giá / sai thông tin'];
