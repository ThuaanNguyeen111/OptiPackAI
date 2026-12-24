import { WAREHOUSE_STAFF_QUEUE_STATUSES } from './order-groups'

/** Khớp `UserRole` của BE. */
const WAREHOUSE_STAFF_ROLE = 1
const PACKAGING_STAFF_ROLE = 2

export type GroupStageId = 'wait' | 'pick' | 'pack' | 'ship' | 'closed'

export type GroupStage = {
  id: GroupStageId
  label: [string, string]
  /** Trạng thái xử lý thuộc chặng này, theo thứ tự của luồng. Nhãn ngắn dùng cho nút con. */
  statuses: { status: string; label: [string, string] }[]
}

/** 12 trạng thái xử lý nội bộ gom thành 5 chặng cho dễ nhìn; link cũ `?status=…` vẫn mở đúng chặng. */
export const GROUP_STAGES: GroupStage[] = [
  {
    id: 'wait',
    label: ['Chờ lấy hàng', 'To pick'],
    statuses: [{ status: 'awaiting_packaging', label: ['Đơn mới', 'New'] }],
  },
  {
    id: 'pick',
    label: ['Đang lấy', 'Picking'],
    statuses: [
      { status: 'picking', label: ['Đang lấy hàng', 'Picking'] },
      { status: 'partial_needs_review', label: ['Chờ quyết định', 'Partial review'] },
      { status: 'picked', label: ['Đã lấy xong', 'Picked'] },
    ],
  },
  {
    id: 'pack',
    label: ['Đóng gói', 'Packing'],
    statuses: [
      { status: 'pending_approval', label: ['Chờ chấp nhận', 'Plan to accept'] },
      { status: 'approved_for_packing', label: ['Đang đóng gói', 'Packing'] },
      { status: 'packed', label: ['Đã đóng gói', 'Packed'] },
    ],
  },
  {
    id: 'ship',
    label: ['Đã giao vận', 'Shipped'],
    statuses: [
      { status: 'shipped', label: ['Đã giao vận', 'Shipped'] },
      { status: 'delivered', label: ['Đã giao', 'Delivered'] },
    ],
  },
  {
    id: 'closed',
    label: ['Trả / Hủy', 'Return / canceled'],
    statuses: [
      { status: 'returning', label: ['Chờ duyệt trả', 'Return pending'] },
      { status: 'returned', label: ['Hoàn hàng', 'Returned'] },
      { status: 'canceled', label: ['Đã hủy', 'Canceled'] },
    ],
  },
]

export function isGroupStageId(value: string | null): value is GroupStageId {
  return GROUP_STAGES.some((stage) => stage.id === value)
}

export function isKnownGroupStatus(value: string | null): value is string {
  return GROUP_STAGES.some((stage) => stage.statuses.some((item) => item.status === value))
}

export function stageOfStatus(status: string | null): GroupStage | null {
  if (!status) return null
  return GROUP_STAGES.find((stage) => stage.statuses.some((item) => item.status === status)) ?? null
}

export function stageById(id: string | null): GroupStage | null {
  return GROUP_STAGES.find((stage) => stage.id === id) ?? null
}

export type NextStep = { label: [string, string]; path: string }

/** Trang làm việc tiếp theo của nhóm, theo trạng thái xử lý. Trả null khi không còn bước nào (đã hủy). */
export function nextStepFor(status: string, groupId: string, isAdmin: boolean): NextStep | null {
  const id = encodeURIComponent(groupId)
  switch (status) {
    case 'awaiting_packaging':
    case 'picking':
    case 'picked':
      return { label: ['Mở phiếu lấy hàng', 'Open pick list'], path: `/app/warehouse?groupId=${id}` }
    case 'partial_needs_review':
    case 'pending_approval':
    case 'approved_for_packing':
      // Trang Đóng gói mở thẳng nhóm này (đúng tab + chọn sẵn).
      return { label: ['Mở trạm đóng gói', 'Open packing'], path: `/app/packing?group=${id}` }
    case 'packed':
    case 'shipped':
    case 'delivered':
      return { label: ['Xem vận chuyển', 'View shipping'], path: `/app/shipping?groupId=${id}` }
    case 'returning':
    case 'returned':
      // Trang Trả hàng mở đúng phiếu của nhóm (đúng tab trạng thái phiếu); nhóm không có phiếu
      // (hãng hoàn về) thì trang đó chuyển sang Vận chuyển, đúng vận đơn.
      return {
        label: ['Mở trả hàng', 'Open returns'],
        path: `${isAdmin ? '/app/admin/returns' : '/app/returns'}?groupId=${id}`,
      }
    default:
      return null
  }
}

/** Trạng thái nhóm mà trang Đóng gói mở được (kể cả tab "Đã đóng"). */
const PACKING_PAGE_STATUSES = ['partial_needs_review', 'pending_approval', 'approved_for_packing', 'packed', 'shipped']

/** Nhân viên kho / đóng gói: nút mở trang làm việc của chính họ tại nhóm này; null khi trang đó không mở được nhóm. */
export function ownWorkPage(role: number, status: string, groupId: string): NextStep | null {
  const id = encodeURIComponent(groupId)
  if (role === WAREHOUSE_STAFF_ROLE) {
    return (WAREHOUSE_STAFF_QUEUE_STATUSES as readonly string[]).includes(status)
      ? { label: ['Mở trang lấy hàng', 'Open picking'], path: `/app/warehouse?groupId=${id}` }
      : null
  }
  if (role === PACKAGING_STAFF_ROLE) {
    return PACKING_PAGE_STATUSES.includes(status)
      ? { label: ['Mở trạm đóng gói', 'Open packing'], path: `/app/packing?group=${id}` }
      : null
  }
  return null
}
