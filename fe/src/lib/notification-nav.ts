import { UserRole, type UserRole as Role } from '../types/auth'
import type { AppNotification } from '../types/notifications'
import { INCIDENTS_PATH } from './nav-config'

/**
 * Deep-link theo type + role — không đụng Admin OAuth / marketplace connect.
 */
export function resolveNotificationPath(
  notif: AppNotification,
  role: Role | null | undefined,
): string {
  const entityId = notif.relatedEntityId
  const type = notif.type

  // Tiki: sắp hết hạn xác nhận đủ hàng — mở chi tiết đơn (khối Giao qua sàn).
  if (type === 'marketplace_confirm_required') {
    return entityId ? `/app/orders/${entityId}` : '/app/orders'
  }
  // 11/11/2026 — nhập kho / nhập vật tư lệch số với phiếu NCC (entity: stock_receipt | packaging_material).
  if (type === 'stock_receipt_mismatch') {
    if (notif.relatedEntityType === 'packaging_material') {
      return role === UserRole.ADMIN ? '/app/admin/packaging-materials' : '/app/packaging-materials'
    }
    return '/app/inventory?view=receipts'
  }
  // 09/12/2026 — phiếu chưa xác minh ảnh: mở thẳng chi tiết phiếu để duyệt / chụp lại / huỷ.
  if (
    type === 'receipt_ai_unverified' ||
    type === 'receipt_retake_requested' ||
    type === 'receipt_photo_resubmitted' ||
    type === 'receipt_cancelled' ||
    type === 'receipt_rejected' ||
    type === 'receipt_ai_misread'
  ) {
    if (role !== UserRole.ADMIN && role !== UserRole.STORE_OWNER && role !== UserRole.WAREHOUSE_STAFF) return '/app'
    return entityId ? `/app/inventory?view=receipts&receipt=${entityId}` : '/app/inventory?view=receipts'
  }
  // Chủ cửa hàng xem được phiếu, lô, cần bổ sung nhưng không đọc được danh sách ô.
  if (
    type === 'bin_over_capacity' ||
    type === 'replenishment_needed' ||
    type === 'restock_needed' ||
    type === 'stock_count_increased' ||
    type === 'receipt_review_summary'
  ) {
    const owner = role === UserRole.STORE_OWNER
    if (!owner && role !== UserRole.ADMIN && role !== UserRole.WAREHOUSE_STAFF) return '/app'
    // Vượt sức chứa do kiểm kê trỏ vào dòng tồn; do phiếu nhập trỏ vào phiếu.
    const aboutBin = type === 'stock_count_increased' || notif.relatedEntityType === 'sku_bin_assignment'
    if (type === 'bin_over_capacity' && !aboutBin) return '/app/inventory?view=receipts'
    if (type === 'replenishment_needed') return '/app/inventory?view=replenish'
    // Mã ở Khu lưu trữ hết: cần nhập lô mới — mở thẳng màn Khu lưu trữ.
    if (type === 'restock_needed') return '/app/inventory/reserve'
    if (type === 'receipt_review_summary') return '/app/inventory?view=receipts&flagged=true'
    if (owner) return '/app/inventory?view=lots'
    return entityId ? `/app/inventory?assignment=${entityId}` : '/app/inventory'
  }
  // Khu hết ô: mở đúng khu ở tab Kệ để Admin thêm.
  if (type === 'rack_needed') {
    if (role !== UserRole.ADMIN) return '/app'
    return `/app/admin/warehouse?area=warehouse&warehouse=layout${entityId ? `&zone=${entityId}` : ''}`
  }
  // Giá nhập đổi: mở đúng phiếu; đổi lúc gán ô thì mở dòng tồn.
  if (type === 'unit_cost_changed') {
    if (notif.relatedEntityType === 'stock_receipt') {
      return entityId ? `/app/inventory?view=receipts&receipt=${entityId}` : '/app/inventory?view=receipts'
    }
    return role === UserRole.ADMIN && entityId ? `/app/inventory?assignment=${entityId}` : '/app/inventory?view=lots'
  }
  if (type === 'cancel_confirmation_required') {
    return entityId ? `/app/orders/${entityId}` : '/app/orders'
  }
  // relatedEntityId là id document marketplace_shops (không phải mã shop Lazada —
  // mã đó nằm trong title). Chỉ Admin kết nối lại được shop.
  if (type === 'sync_failed' || type === 'connection_lost') {
    return role === UserRole.ADMIN ? '/app/admin/marketplace' : '/app'
  }
  if (type === 'pending_approval' || type === 'abnormal_package') {
    if (role === UserRole.STORE_OWNER) return '/app/order-groups'
    // Admin + Packaging Staff: bàn đóng gói (BE tự tính kế hoạch, không còn trang chốt).
    return '/app/packing'
  }
  if (type === 'packaging_rejected') {
    return '/app/packing'
  }
  if (type === 'low_box_stock' || type === 'low_material_stock') {
    // BE: relatedEntityType = packaging_box | packaging_bag | packaging_material, relatedEntityId = mã vật liệu.
    const tab =
      type === 'low_box_stock' || notif.relatedEntityType === 'packaging_box'
        ? 'boxes'
        : notif.relatedEntityType === 'packaging_bag'
          ? 'bags'
          : 'cushions'
    const code = entityId ? `&code=${encodeURIComponent(entityId)}` : ''
    return role === UserRole.ADMIN
      ? `/app/admin/packaging-materials?tab=${tab}${code}`
      : `/app/packaging-materials?tab=${tab}${code}`
  }
  // Hãng báo hoàn hàng: không có bước duyệt, kho nhận và kiểm hàng ngay. Chủ shop / Admin chỉ theo dõi ở tab của trang Trả hàng.
  if (type === 'delivery_returning') {
    if (role === UserRole.WAREHOUSE_STAFF) return '/app/warehouse?tab=returns'
    if (role === UserRole.ADMIN) return '/app/admin/returns?status=carrier_returning'
    if (role === UserRole.STORE_OWNER) return '/app/returns?status=carrier_returning'
    return '/app/shipping'
  }
  if (
    type === 'delivery_failed' ||
    type === 'carrier_booking_failed' ||
    type === 'carrier_incident' ||
    type === 'delivery_overdue'
  ) {
    return '/app/shipping'
  }
  // AOFP-771 — quá ca / đã bàn giao mà hãng chưa xác nhận lấy: xem ở lịch bàn giao.
  if (type === 'pickup_shift_missed' || type === 'pickup_unconfirmed') return '/app/shipping/schedule'
  // AOFP-518 — nhóm đóng gói xong: mở thẳng nhóm ở tab Chờ tạo vận đơn.
  if (type === 'group_ready_to_ship') {
    return entityId ? `/app/shipping?groupId=${encodeURIComponent(entityId)}` : '/app/shipping'
  }
  // Kiện giao thất bại đã về kho: mở thẳng phiếu để chọn giao lại hay nhập kho.
  if (type === 'parcel_waiting_decision') {
    if (role !== UserRole.ADMIN && role !== UserRole.STORE_OWNER) return '/app'
    const base = role === UserRole.ADMIN ? '/app/admin/returns' : '/app/returns'
    return entityId ? `${base}?slip=${encodeURIComponent(entityId)}` : `${base}?status=waiting_decision`
  }
  if (type === 'return_requested') {
    return role === UserRole.ADMIN ? '/app/admin/returns' : '/app/returns'
  }
  if (type === 'packing_blocked') {
    if (role === UserRole.ADMIN) return '/app/admin/warehouse'
    if (role === UserRole.PACKAGING_STAFF) return '/app/packing'
    return '/app/order-groups'
  }
  if (type === 'consolidation_name_mismatch') {
    return '/app/order-groups'
  }
  // AOFP-772 — kết quả duyệt góp ý / đề xuất: mở "Đề xuất của tôi" ở trang Quy trình đóng gói.
  if (type === 'packing_proposal_reviewed') return '/app/packing-procedure'
  // Báo hỏng/thiếu lúc lấy/đóng: Admin mở trang Sự cố đúng nhóm (trang chỉ dành cho Admin).
  if (type === 'packing_issue' && role === UserRole.ADMIN) {
    return entityId ? `${INCIDENTS_PATH}?group=${encodeURIComponent(entityId)}` : INCIDENTS_PATH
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
    if (role === UserRole.WAREHOUSE_STAFF) {
      return entityId ? `/app/warehouse?groupId=${entityId}` : '/app/warehouse'
    }
    if (role === UserRole.PACKAGING_STAFF) return '/app/packing'
    if (role === UserRole.SHIPPING_COORDINATOR) return '/app/shipping'
    return type === 'stock_shortage' ? '/app/order-groups?shortage=1' : '/app/order-groups'
  }
  // 10/11/2026 (BE) — nhân viên kho vừa được giao một nhóm đơn: mở thẳng màn lấy hàng của nhóm đó.
  if (type === 'picking_assigned') {
    if (role === UserRole.WAREHOUSE_STAFF || role === UserRole.ADMIN) {
      return entityId ? `/app/warehouse?groupId=${entityId}` : '/app/warehouse'
    }
    return '/app/order-groups'
  }
  if (type === 'missing_item') {
    if (role === UserRole.WAREHOUSE_STAFF) {
      return entityId ? `/app/warehouse?groupId=${entityId}` : '/app/warehouse'
    }
    if (role === UserRole.PACKAGING_STAFF) return '/app/packing'
    if (role === UserRole.STORE_OWNER) return '/app/order-groups?shortage=1'
    return '/app'
  }
  if (type === 'sla_warning' || type === 'sla_breach') {
    if (role === UserRole.WAREHOUSE_STAFF) {
      return entityId ? `/app/warehouse?groupId=${entityId}` : '/app/warehouse'
    }
    if (role === UserRole.PACKAGING_STAFF) return '/app/packing'
    if (role === UserRole.SHIPPING_COORDINATOR) return '/app/shipping'
    if (role === UserRole.STORE_OWNER) return '/app/order-groups?express=1'
    return '/app'
  }
  if (notif.relatedEntityType === 'order_group' && entityId) {
    if (role === UserRole.WAREHOUSE_STAFF) {
      return `/app/warehouse?groupId=${entityId}`
    }
    if (role === UserRole.PACKAGING_STAFF) return '/app/packing'
    if (role === UserRole.STORE_OWNER) return '/app/order-groups'
  }
  if (notif.relatedEntityType === 'order' && entityId) {
    return `/app/orders/${entityId}`
  }
  return '/app'
}
