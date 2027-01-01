/** Khớp response raw của BE `GET /notifications` (snake_case Document). */

export const NOTIFICATION_TYPES = [
  'missing_item',
  'abnormal_package',
  'sla_warning',
  'sla_breach',
  'connection_lost',
  'pending_approval',
  'sync_failed',
  'cancel_confirmation_required',
  'mfa_disabled',
  'packaging_rejected',
  'low_box_stock',
  'low_material_stock',
  'group_auto_canceled',
  'packaging_plan_invalidated',
  'delivery_failed',
  'delivery_returning',
  'parcel_waiting_decision',
  'carrier_incident',
  'delivery_overdue',
  'pickup_shift_missed',
  'pickup_unconfirmed',
  'return_requested',
  'stock_shortage',
  'picking_assigned',
  'packing_assigned',
  'packing_parcel_held',
  'packing_issue',
  'packing_proposal_reviewed',
  'unpack_required',
  'return_to_shelf',
  'packing_blocked',
  'consolidation_name_mismatch',
  'marketplace_confirm_required',
  'stock_receipt_mismatch',
  'carrier_booking_failed',
  'group_ready_to_ship',
  'bin_over_capacity',
  'replenishment_needed',
  'stock_count_increased',
  'receipt_review_summary',
  'receipt_ai_unverified',
  'receipt_retake_requested',
  'receipt_photo_resubmitted',
  'receipt_cancelled',
  'restock_needed',
  'receipt_rejected',
  'receipt_ai_misread',
  'unit_cost_changed',
  'rack_needed',
] as const

export type NotificationType = (typeof NOTIFICATION_TYPES)[number]

export type NotificationSeverity = 'info' | 'warning' | 'critical'

export type AppNotification = {
  id: string
  type: NotificationType | string
  severity: NotificationSeverity
  title: string
  message: string
  relatedEntityType: string | null
  relatedEntityId: string | null
  isRead: boolean
  createdAt: string | null
}

/** Payload thô từ BE (có `_id`, snake_case). */
export type NotificationApiRaw = {
  _id?: string
  id?: string
  type?: string
  severity?: string
  title?: string
  message?: string
  related_entity_type?: string | null
  related_entity_id?: string | null
  is_read?: boolean
  created_at?: string | Date | null
}

export const NOTIFICATION_TYPE_LABELS: Record<
  NotificationType,
  { vi: string; en: string }
> = {
  missing_item: { vi: 'Thiếu hàng', en: 'Missing item' },
  abnormal_package: { vi: 'Gói bất thường', en: 'Abnormal package' },
  sla_warning: { vi: 'Cảnh báo SLA', en: 'SLA warning' },
  sla_breach: { vi: 'Quá hạn SLA', en: 'SLA breach' },
  connection_lost: { vi: 'Mất kết nối sàn', en: 'Connection lost' },
  pending_approval: { vi: 'Chờ chấp nhận kế hoạch', en: 'Plan awaiting acceptance' },
  sync_failed: { vi: 'Đồng bộ thất bại', en: 'Sync failed' },
  cancel_confirmation_required: {
    vi: 'Cần xác nhận hủy',
    en: 'Cancel confirmation',
  },
  mfa_disabled: { vi: 'MFA đã tắt', en: 'MFA disabled' },
  packaging_rejected: {
    vi: 'Kế hoạch đóng gói bị từ chối',
    en: 'Packaging plan rejected',
  },
  low_box_stock: { vi: 'Thùng sắp hết', en: 'Low box stock' },
  low_material_stock: { vi: 'Vật tư sắp hết', en: 'Low material stock' },
  group_auto_canceled: { vi: 'Nhóm đơn đã huỷ', en: 'Group canceled' },
  packaging_plan_invalidated: {
    vi: 'Kế hoạch đóng gói hết hiệu lực',
    en: 'Packing plan invalidated',
  },
  delivery_failed: { vi: 'Giao thất bại', en: 'Delivery failed' },
  delivery_returning: { vi: 'Đang hoàn về kho', en: 'Returning to warehouse' },
  parcel_waiting_decision: { vi: 'Kiện chờ quyết định', en: 'Parcel needs a decision' },
  carrier_incident: { vi: 'Sự cố vận chuyển', en: 'Carrier incident' },
  delivery_overdue: { vi: 'Giao quá hạn', en: 'Delivery overdue' },
  pickup_shift_missed: { vi: 'Quá ca lấy hàng', en: 'Pickup shift missed' },
  pickup_unconfirmed: { vi: 'Hãng chưa xác nhận lấy', en: 'Pickup unconfirmed' },
  return_requested: { vi: 'Yêu cầu trả hàng', en: 'Return requested' },
  stock_shortage: { vi: 'Thiếu tồn để giữ chỗ', en: 'Stock shortage' },
  picking_assigned: { vi: 'Được giao lấy hàng', en: 'Picking assigned' },
  packing_assigned: { vi: 'Được giao đóng gói', en: 'Packing assigned' },
  packing_parcel_held: { vi: 'Kiện lệch cân', en: 'Parcel held' },
  packing_issue: { vi: 'Sự cố', en: 'Incident' },
  packing_proposal_reviewed: { vi: 'Kết quả duyệt đề xuất', en: 'Proposal reviewed' },
  unpack_required: { vi: 'Cần tháo kiện', en: 'Unpack required' },
  return_to_shelf: { vi: 'Trả hàng về ô', en: 'Return to shelf' },
  packing_blocked: { vi: 'Kẹt đóng gói — SKU chưa đo', en: 'Packing blocked — unmeasured SKU' },
  consolidation_name_mismatch: {
    vi: 'Nhóm gộp khác tên người nhận',
    en: 'Consolidated group has different recipient names',
  },
  marketplace_confirm_required: {
    vi: 'Sắp hết hạn xác nhận đủ hàng',
    en: 'Stock confirmation due soon',
  },
  stock_receipt_mismatch: { vi: 'Nhập hàng lệch phiếu NCC', en: 'Receipt differs from supplier slip' },
  carrier_booking_failed: { vi: 'Chưa tạo được vận đơn ở hãng', en: 'Carrier booking failed' },
  group_ready_to_ship: { vi: 'Nhóm đã đóng gói, chờ tạo vận đơn', en: 'Packed, waiting for a shipment' },
  bin_over_capacity: { vi: 'Phiếu nhập vượt sức chứa ô', en: 'Receipt over bin capacity' },
  replenishment_needed: { vi: 'Ô lấy hàng cần bổ sung', en: 'Pick bins need refilling' },
  stock_count_increased: { vi: 'Kiểm kê làm tồn tăng', en: 'Stock count increased' },
  receipt_review_summary: { vi: 'Phiếu nhập nên xem lại', en: 'Receipts to review' },
  receipt_ai_unverified: { vi: 'Phiếu nhập chưa xác minh ảnh', en: 'Receipt photo unverified' },
  receipt_retake_requested: { vi: 'Cần chụp lại ảnh phiếu', en: 'Slip photo retake requested' },
  receipt_photo_resubmitted: { vi: 'Phiếu nhập đã có ảnh mới', en: 'New slip photo sent' },
  receipt_cancelled: { vi: 'Phiếu nhập đã huỷ', en: 'Receipt cancelled' },
  receipt_rejected: { vi: 'Lô hàng bị từ chối nhận', en: 'Lot rejected' },
  receipt_ai_misread: { vi: 'Phiếu nhận theo số đếm tay (AI đọc sai)', en: 'Receipt received by hand count' },
  restock_needed: { vi: 'Khu lưu trữ hết hàng, cần nhập lô mới', en: 'Reserve stock empty, new lot needed' },
  rack_needed: { vi: 'Khu hết ô, cần thêm kệ', en: 'Zone is full, more racks needed' },
  unit_cost_changed: { vi: 'Giá nhập khác lần trước', en: 'Unit cost changed' },
}

export function mapNotificationRaw(raw: NotificationApiRaw): AppNotification | null {
  const id =
    (typeof raw._id === 'string' && raw._id) ||
    (typeof raw.id === 'string' && raw.id) ||
    ''
  if (!id) return null
  const severity =
    raw.severity === 'info' ||
    raw.severity === 'warning' ||
    raw.severity === 'critical'
      ? raw.severity
      : 'info'
  const relatedId = raw.related_entity_id
  return {
    id,
    type: typeof raw.type === 'string' ? raw.type : 'info',
    severity,
    title: typeof raw.title === 'string' ? raw.title : '',
    message: typeof raw.message === 'string' ? raw.message : '',
    relatedEntityType:
      typeof raw.related_entity_type === 'string'
        ? raw.related_entity_type
        : null,
    relatedEntityId:
      relatedId == null
        ? null
        : typeof relatedId === 'string'
          ? relatedId
          : String(relatedId),
    isRead: Boolean(raw.is_read),
    createdAt:
      raw.created_at == null
        ? null
        : typeof raw.created_at === 'string'
          ? raw.created_at
          : new Date(raw.created_at).toISOString(),
  }
}

export function formatNotificationTimeAgo(
  iso: string | null,
  locale: 'vi' | 'en' = 'vi',
): string {
  if (!iso) return ''
  const ms = Date.now() - new Date(iso).getTime()
  if (Number.isNaN(ms) || ms < 0) return ''
  const minutes = Math.floor(ms / 60_000)
  if (minutes < 1) return locale === 'vi' ? 'Vừa xong' : 'Just now'
  if (minutes < 60) {
    return locale === 'vi' ? `${minutes} phút trước` : `${minutes}m ago`
  }
  const hours = Math.floor(minutes / 60)
  if (hours < 24) {
    return locale === 'vi' ? `${hours} giờ trước` : `${hours}h ago`
  }
  const days = Math.floor(hours / 24)
  return locale === 'vi' ? `${days} ngày trước` : `${days}d ago`
}
