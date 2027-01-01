import { UserRole } from '../../common/enums/user-role.enum';

/**
 * 16/12/2026 — đường dẫn trang web nhân viên cho nút trong email thông báo.
 * CHÉP ĐÚNG logic fe/src/lib/notification-nav.ts (resolveNotificationPath) để bấm trong email và bấm
 * chuông thông báo trên web mở cùng một trang. FE đổi logic đó thì sửa cả file này.
 */
const INCIDENTS_PATH = '/app/admin/incidents';

export interface NotificationLinkInput {
  type: string;
  relatedEntityType?: string | null;
  relatedEntityId?: string | null;
}

export function resolveNotificationEmailPath(n: NotificationLinkInput, role: UserRole | null | undefined): string {
  const entityId = n.relatedEntityId ?? null;
  const type = n.type;

  if (type === 'marketplace_confirm_required') return entityId ? `/app/orders/${entityId}` : '/app/orders';
  if (type === 'stock_receipt_mismatch') {
    if (n.relatedEntityType === 'packaging_material') {
      return role === UserRole.ADMIN ? '/app/admin/packaging-materials' : '/app/packaging-materials';
    }
    return '/app/inventory?view=receipts';
  }
  if (
    type === 'receipt_ai_unverified' ||
    type === 'receipt_retake_requested' ||
    type === 'receipt_photo_resubmitted' ||
    type === 'receipt_cancelled'
  ) {
    if (role !== UserRole.ADMIN && role !== UserRole.STORE_OWNER && role !== UserRole.WAREHOUSE_STAFF) return '/app';
    return entityId ? `/app/inventory?view=receipts&receipt=${entityId}` : '/app/inventory?view=receipts';
  }
  if (
    type === 'bin_over_capacity' ||
    type === 'replenishment_needed' ||
    type === 'stock_count_increased' ||
    type === 'receipt_review_summary'
  ) {
    const owner = role === UserRole.STORE_OWNER;
    if (!owner && role !== UserRole.ADMIN && role !== UserRole.WAREHOUSE_STAFF) return '/app';
    const aboutBin = type === 'stock_count_increased' || n.relatedEntityType === 'sku_bin_assignment';
    if (type === 'bin_over_capacity' && !aboutBin) return '/app/inventory?view=receipts';
    if (type === 'replenishment_needed') return '/app/inventory?view=replenish';
    if (type === 'receipt_review_summary') return '/app/inventory?view=receipts&flagged=true';
    if (owner) return '/app/inventory?view=lots';
    return entityId ? `/app/inventory?assignment=${entityId}` : '/app/inventory';
  }
  // Khu hết ô: mở đúng khu ở tab Kệ để Admin thêm.
  if (type === 'rack_needed') {
    if (role !== UserRole.ADMIN) return '/app';
    return `/app/admin/warehouse?area=warehouse&warehouse=layout${entityId ? `&zone=${entityId}` : ''}`;
  }
  // Giá nhập đổi: mở đúng phiếu; đổi lúc gán ô thì mở dòng tồn.
  if (type === 'unit_cost_changed') {
    if (n.relatedEntityType === 'stock_receipt') return entityId ? `/app/inventory?view=receipts&receipt=${entityId}` : '/app/inventory?view=receipts';
    return role === UserRole.ADMIN && entityId ? `/app/inventory?assignment=${entityId}` : '/app/inventory?view=lots';
  }
  if (type === 'cancel_confirmation_required') return entityId ? `/app/orders/${entityId}` : '/app/orders';
  if (type === 'sync_failed' || type === 'connection_lost') return role === UserRole.ADMIN ? '/app/admin/marketplace' : '/app';
  if (type === 'pending_approval' || type === 'abnormal_package') {
    if (role === UserRole.STORE_OWNER) return '/app/order-groups';
    return '/app/packing';
  }
  if (type === 'packaging_rejected') return '/app/packing';
  if (type === 'low_box_stock' || type === 'low_material_stock') {
    const tab =
      type === 'low_box_stock' || n.relatedEntityType === 'packaging_box'
        ? 'boxes'
        : n.relatedEntityType === 'packaging_bag'
          ? 'bags'
          : 'cushions';
    const code = entityId ? `&code=${encodeURIComponent(entityId)}` : '';
    return role === UserRole.ADMIN
      ? `/app/admin/packaging-materials?tab=${tab}${code}`
      : `/app/packaging-materials?tab=${tab}${code}`;
  }
  if (
    type === 'delivery_failed' ||
    type === 'carrier_booking_failed' ||
    type === 'delivery_returning' ||
    type === 'carrier_incident' ||
    type === 'delivery_overdue'
  ) {
    return '/app/shipping';
  }
  if (type === 'pickup_shift_missed' || type === 'pickup_unconfirmed') return '/app/shipping/schedule';
  if (type === 'group_ready_to_ship') return entityId ? `/app/shipping?groupId=${encodeURIComponent(entityId)}` : '/app/shipping';
  if (type === 'parcel_waiting_decision') {
    if (role !== UserRole.ADMIN && role !== UserRole.STORE_OWNER) return '/app';
    const base = role === UserRole.ADMIN ? '/app/admin/returns' : '/app/returns';
    return entityId ? `${base}?slip=${encodeURIComponent(entityId)}` : `${base}?status=waiting_decision`;
  }
  if (type === 'return_requested') return role === UserRole.ADMIN ? '/app/admin/returns' : '/app/returns';
  if (type === 'packing_blocked') {
    if (role === UserRole.ADMIN) return '/app/admin/warehouse';
    if (role === UserRole.PACKAGING_STAFF) return '/app/packing';
    return '/app/order-groups';
  }
  if (type === 'consolidation_name_mismatch') return '/app/order-groups';
  if (type === 'packing_issue' && role === UserRole.ADMIN) {
    return entityId ? `${INCIDENTS_PATH}?group=${encodeURIComponent(entityId)}` : INCIDENTS_PATH;
  }
  if (
    type === 'group_auto_canceled' ||
    type === 'packaging_plan_invalidated' ||
    type === 'stock_shortage' ||
    type === 'return_to_shelf' ||
    type === 'unpack_required' ||
    type === 'packing_assigned' ||
    type === 'packing_parcel_held' ||
    type === 'packing_issue'
  ) {
    if (role === UserRole.WAREHOUSE_STAFF) return entityId ? `/app/warehouse?groupId=${entityId}` : '/app/warehouse';
    if (role === UserRole.PACKAGING_STAFF) return '/app/packing';
    if (role === UserRole.SHIPPING_COORDINATOR) return '/app/shipping';
    return type === 'stock_shortage' ? '/app/order-groups?shortage=1' : '/app/order-groups';
  }
  if (type === 'picking_assigned') {
    if (role === UserRole.WAREHOUSE_STAFF || role === UserRole.ADMIN) {
      return entityId ? `/app/warehouse?groupId=${entityId}` : '/app/warehouse';
    }
    return '/app/order-groups';
  }
  if (type === 'missing_item') {
    if (role === UserRole.WAREHOUSE_STAFF) return entityId ? `/app/warehouse?groupId=${entityId}` : '/app/warehouse';
    if (role === UserRole.PACKAGING_STAFF) return '/app/packing';
    if (role === UserRole.STORE_OWNER) return '/app/order-groups?shortage=1';
    return '/app';
  }
  if (type === 'sla_warning' || type === 'sla_breach') {
    if (role === UserRole.WAREHOUSE_STAFF) return entityId ? `/app/warehouse?groupId=${entityId}` : '/app/warehouse';
    if (role === UserRole.PACKAGING_STAFF) return '/app/packing';
    if (role === UserRole.SHIPPING_COORDINATOR) return '/app/shipping';
    if (role === UserRole.STORE_OWNER) return '/app/order-groups?express=1';
    return '/app';
  }
  if (n.relatedEntityType === 'order_group' && entityId) {
    if (role === UserRole.WAREHOUSE_STAFF) return `/app/warehouse?groupId=${entityId}`;
    if (role === UserRole.PACKAGING_STAFF) return '/app/packing';
    if (role === UserRole.STORE_OWNER) return '/app/order-groups';
  }
  if (n.relatedEntityType === 'order' && entityId) return `/app/orders/${entityId}`;
  return '/app';
}

/** Tên trang (đúng nhãn menu web nhân viên, fe/src/lib/nav-config.ts) để ghi trên nút email. */
export function notificationPageLabel(path: string): string {
  const p = path.split('?')[0] ?? path;
  const labels: [string, string][] = [
    ['/app/admin/incidents', 'Sự cố'],
    ['/app/admin/returns', 'Trả hàng'],
    ['/app/admin/packaging-materials', 'Vật liệu đóng gói'],
    ['/app/admin/marketplace', 'Kết nối sàn'],
    ['/app/admin/warehouse', 'Cấu hình kho'],
    ['/app/packaging-materials', 'Vật liệu đóng gói'],
    ['/app/inventory', 'Tình trạng kho'],
    ['/app/warehouse', 'Lấy hàng trong kho'],
    ['/app/packing', 'Đóng gói'],
    ['/app/shipping', 'Vận chuyển'],
    ['/app/order-groups', 'Nhóm đơn'],
    ['/app/orders', 'Đơn hàng'],
    ['/app/returns', 'Trả hàng'],
  ];
  for (const [prefix, label] of labels) if (p === prefix || p.startsWith(`${prefix}/`)) return `Mở trang ${label}`;
  return 'Mở OptiPackAI';
}
