import { platformName } from '@/lib/platforms';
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

/**
 * Sàn của đơn; đơn thuộc nhóm gộp đa sàn thì ghi thêm sàn các đơn khác trong nhóm ("AURELLE + Chợ Phiên", khớp web AOFP-664/665).
 * `others` = các đơn đang có trong tay (trang danh sách, hoặc đơn cùng nhóm ở màn chi tiết); đơn khác nhóm bị bỏ qua.
 */
export function orderPlatformsLabel(
  order: { id: string; platform: string; consolidatedGroupId: string | null },
  others: { id: string; platform: string; consolidatedGroupId: string | null }[],
): string {
  const own = order.platform.trim().toLowerCase();
  const rest = order.consolidatedGroupId
    ? others.filter((row) => row.id !== order.id && row.consolidatedGroupId === order.consolidatedGroupId).map((row) => row.platform.trim().toLowerCase())
    : [];
  return [...new Set([own, ...rest].filter(Boolean))].map(platformName).join(' + ');
}
