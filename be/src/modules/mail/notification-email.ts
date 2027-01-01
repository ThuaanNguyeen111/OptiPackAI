import { UserRole } from '../../common/enums/user-role.enum';
import { renderOptiPackEmail, type MailTable, type MailSeverity } from './mail-layout';
import { notificationPageLabel, resolveNotificationEmailPath } from './notification-email-link';

/**
 * 16/12/2026 — email cho hệ thống thông báo (notifications/), cách B Thuận chốt: nơi tạo thông báo
 * truyền phần `email` có cấu trúc (thông tin chính, bảng chi tiết, việc cần làm) để email hiện rõ
 * ràng thay vì một đoạn chữ dài. Thiếu phần `email` thì vẫn dựng khung đẹp từ title + message.
 */
export interface NotificationEmailDetails {
  /** Đoạn mô tả chuyện gì đã xảy ra (1–2 câu). Thiếu thì dùng message của thông báo. */
  intro?: string;
  /** Cặp nhãn – giá trị: Kho, Mã nhóm, Mã đơn, Hãng... */
  facts?: [string, string][];
  table?: MailTable;
  /** Việc người nhận cần làm. Không cần làm gì thì ghi rõ "Không cần thao tác thêm." */
  action?: string;
  actionTone?: 'normal' | 'danger';
}

export const ROLE_LABEL_VI: Record<number, string> = {
  [UserRole.STORE_OWNER]: 'Chủ cửa hàng',
  [UserRole.WAREHOUSE_STAFF]: 'Nhân viên kho',
  [UserRole.PACKAGING_STAFF]: 'Nhân viên đóng gói',
  [UserRole.SHIPPING_COORDINATOR]: 'Điều phối vận chuyển',
  [UserRole.ADMIN]: 'Quản trị viên',
};

/** Nhãn ngắn sau mức độ trên email (VD "CẢNH BÁO · Cần nhập hàng"). */
export const NOTIFICATION_TYPE_LABEL: Record<string, string> = {
  missing_item: 'Thiếu hàng khi lấy',
  abnormal_package: 'Kiện bất thường',
  sla_warning: 'Sắp trễ hạn',
  sla_breach: 'Đã trễ hạn',
  connection_lost: 'Mất kết nối sàn',
  pending_approval: 'Chờ duyệt',
  sync_failed: 'Đồng bộ thất bại',
  cancel_confirmation_required: 'Cần xác nhận hủy',
  mfa_disabled: 'Bảo mật tài khoản',
  packaging_rejected: 'Phương án bị từ chối',
  low_box_stock: 'Sắp hết thùng',
  low_material_stock: 'Sắp hết vật liệu',
  group_auto_canceled: 'Nhóm đơn bị hủy',
  packaging_plan_invalidated: 'Phương án hết hiệu lực',
  delivery_failed: 'Giao hàng thất bại',
  delivery_returning: 'Đang hoàn hàng',
  parcel_waiting_decision: 'Kiện chờ quyết định',
  carrier_incident: 'Sự cố vận chuyển',
  delivery_overdue: 'Giao hàng quá hạn',
  pickup_shift_missed: 'Quá ca lấy hàng',
  pickup_unconfirmed: 'Hãng chưa xác nhận đã lấy',
  return_requested: 'Yêu cầu trả hàng',
  stock_shortage: 'Thiếu tồn kho',
  packing_blocked: 'Không thể đóng gói',
  packing_assigned: 'Việc đóng gói mới',
  picking_assigned: 'Việc lấy hàng mới',
  packing_parcel_held: 'Kiện bị giữ lại',
  packing_issue: 'Sự cố đóng gói',
  unpack_required: 'Cần mở kiện',
  return_to_shelf: 'Trả hàng về kệ',
  consolidation_name_mismatch: 'Lệch tên người nhận',
  marketplace_confirm_required: 'Cần xác nhận trên sàn',
  stock_receipt_mismatch: 'Lệch số phiếu nhập',
  carrier_booking_failed: 'Tạo vận đơn thất bại',
  group_ready_to_ship: 'Sẵn sàng giao',
  bin_over_capacity: 'Ô vượt sức chứa',
  replenishment_needed: 'Cần bổ sung ô',
  stock_count_increased: 'Kiểm kê tăng tồn',
  receipt_review_summary: 'Tổng hợp phiếu nhập',
  receipt_ai_unverified: 'Phiếu chưa xác minh',
  receipt_retake_requested: 'Cần chụp lại phiếu',
  receipt_photo_resubmitted: 'Đã chụp lại phiếu',
  receipt_cancelled: 'Phiếu nhập bị hủy',
  receipt_rejected: 'Lô bị từ chối',
  receipt_ai_misread: 'AI đọc sai phiếu',
  restock_needed: 'Cần nhập hàng',
  unit_cost_changed: 'Giá nhập thay đổi',
  rack_needed: 'Hết ô kệ',
};

const SEVERITY_MAP: Record<string, MailSeverity> = { info: 'info', warning: 'warning', critical: 'critical' };

/** Giờ Việt Nam dạng "02:07, 15/12/2026". */
export function formatVnDateTime(at: Date): string {
  const parts = new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    hour: '2-digit',
    minute: '2-digit',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour12: false,
  }).formatToParts(at);
  const get = (t: string): string => parts.find((p) => p.type === t)?.value ?? '';
  return `${get('hour')}:${get('minute')}, ${get('day')}/${get('month')}/${get('year')}`;
}

export function notificationEmailTemplate(params: {
  type: string;
  severity: string;
  title: string;
  message: string;
  relatedEntityType?: string | null;
  relatedEntityId?: string | null;
  details?: NotificationEmailDetails;
  recipientRole?: UserRole | null;
  frontendUrl: string;
  occurredAt: Date;
  logoUrl?: string;
}): { subject: string; html: string } {
  const d = params.details ?? {};
  const path = resolveNotificationEmailPath(
    { type: params.type, relatedEntityType: params.relatedEntityType, relatedEntityId: params.relatedEntityId },
    params.recipientRole,
  );
  const base = params.frontendUrl.replace(/\/+$/, '');
  const intro = d.intro ?? params.message;
  const html = renderOptiPackEmail(
    {
      preheader: intro.length > 110 ? `${intro.slice(0, 107)}…` : intro,
      severity: SEVERITY_MAP[params.severity] ?? 'info',
      badgeLabel: NOTIFICATION_TYPE_LABEL[params.type],
      title: params.title,
      paragraphs: [intro],
      facts: [...(d.facts ?? []), ['Thời điểm', formatVnDateTime(params.occurredAt)]],
      table: d.table,
      action: d.action ? { text: d.action, tone: d.actionTone } : undefined,
      cta: { label: notificationPageLabel(path), url: `${base}${path}` },
    },
    params.logoUrl,
  );
  return { subject: params.title, html };
}

export interface DigestItem {
  type: string;
  severity: string;
  title: string;
  createdAt: Date;
}

/**
 * 16/12/2026 — email tổng hợp 08:00: thông báo Cảnh báo / Thông tin chưa đọc trong 24 giờ, gom theo loại.
 * Mỗi loại 1 dòng: số lượng + tiêu đề mới nhất. Nút mở trang Tổng quan để xem đầy đủ trong chuông thông báo.
 */
export function notificationDigestTemplate(params: {
  name: string;
  recipientRole?: UserRole | null;
  items: DigestItem[];
  frontendUrl: string;
  sentAt: Date;
  logoUrl?: string;
}): { subject: string; html: string } {
  const groups = new Map<string, { severity: string; count: number; latest: DigestItem }>();
  for (const it of params.items) {
    const g = groups.get(it.type);
    if (!g) groups.set(it.type, { severity: it.severity, count: 1, latest: it });
    else {
      g.count += 1;
      if (it.createdAt > g.latest.createdAt) g.latest = it;
      if (it.severity === 'warning') g.severity = 'warning';
    }
  }
  const rows = [...groups.entries()]
    .sort((a, b) => (a[1].severity === b[1].severity ? b[1].count - a[1].count : a[1].severity === 'warning' ? -1 : 1))
    .map(([type, g]) => [
      { text: NOTIFICATION_TYPE_LABEL[type] ?? type, bold: true },
      { text: g.severity === 'warning' ? 'Cảnh báo' : 'Thông tin', tone: g.severity === 'warning' ? ('danger' as const) : ('muted' as const) },
      { text: String(g.count) },
      { text: g.latest.title },
    ]);
  const total = params.items.length;
  const warnings = params.items.filter((i) => i.severity === 'warning').length;
  const day = formatVnDateTime(params.sentAt).split(', ')[1] ?? '';
  const html = renderOptiPackEmail(
    {
      preheader: `${String(total)} thông báo chưa đọc trong 24 giờ qua${warnings > 0 ? `, trong đó ${String(warnings)} cảnh báo` : ''}.`,
      severity: warnings > 0 ? 'warning' : 'info',
      badgeLabel: 'Tổng hợp hằng ngày',
      greeting: `Chào ${params.name},`,
      title: `Tổng hợp thông báo ngày ${day}`,
      paragraphs: [
        `Trong 24 giờ qua bạn có ${String(total)} thông báo chưa đọc${warnings > 0 ? `, trong đó ${String(warnings)} cảnh báo` : ''}. Bảng dưới gom theo từng loại, kèm thông báo mới nhất của mỗi loại.`,
      ],
      table: {
        columns: [{ label: 'Loại', width: 150, nowrap: true }, { label: 'Mức độ', nowrap: true }, { label: 'Số lượng', align: 'right', nowrap: true }, { label: 'Thông báo mới nhất' }],
        rows,
      },
      action: { text: 'Mở OptiPackAI, bấm biểu tượng chuông để xem chi tiết và xử lý từng thông báo.' },
      cta: { label: 'Mở OptiPackAI', url: `${params.frontendUrl.replace(/\/+$/, '')}/app` },
    },
    params.logoUrl,
  );
  return { subject: `Tổng hợp thông báo OptiPackAI ngày ${day} — ${String(total)} việc chưa đọc`, html };
}
