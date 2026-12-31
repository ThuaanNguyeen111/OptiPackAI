export type ReturnsStatusFilter =
  | 'waiting_decision'
  | 'requested'
  | 'carrier_returning'
  | 'awaiting_receipt'
  | 'received'
  | 'closed'
  | 'rejected'
  | 'canceled'
  | 'all'

export type ReturnsEmptyAction = 'clear-search' | 'show-all' | null

const FILTER_TITLE: Record<
  Exclude<ReturnsStatusFilter, 'all'>,
  { vi: string; en: string }
> = {
  waiting_decision: { vi: 'Không có kiện nào chờ quyết định', en: 'No parcel is waiting for a decision' },
  requested: { vi: 'Không có phiếu chờ duyệt', en: 'No slips pending approval' },
  carrier_returning: {
    vi: 'Không có vận đơn nào đang hoàn về',
    en: 'No shipments are being returned',
  },
  awaiting_receipt: {
    vi: 'Không có phiếu chờ hàng về kho',
    en: 'No slips awaiting receipt',
  },
  received: { vi: 'Không có phiếu kho đã nhận', en: 'No received slips' },
  closed: { vi: 'Không có phiếu đã đóng', en: 'No closed slips' },
  rejected: { vi: 'Không có phiếu đã từ chối', en: 'No rejected slips' },
  canceled: { vi: 'Không có phiếu đã hủy', en: 'No canceled slips' },
}

/** Empty-state copy for Admin / portal Phiếu trả hàng — names the active filter and the next click. */
export function returnsEmptyCopy(input: {
  statusFilter: ReturnsStatusFilter
  query: string
  vi: boolean
}): { title: string; description: string; action: ReturnsEmptyAction } {
  const q = input.query.trim()
  if (q) {
    return {
      title: input.vi
        ? `Không có phiếu khớp «${q}».`
        : `No slip matches “${q}”.`,
      description: input.vi
        ? 'Thử mã RMA hoặc SKU khác, hoặc xóa tìm kiếm để xem lại danh sách.'
        : 'Try another RMA or SKU, or clear the search to see the list again.',
      action: 'clear-search',
    }
  }
  if (input.statusFilter === 'carrier_returning') {
    return {
      title: input.vi ? 'Không có vận đơn nào đang hoàn về' : 'No shipments are being returned',
      description: input.vi
        ? 'Khi hãng báo hoàn hàng, vận đơn hiện ở đây cho tới lúc kho nhận hàng.'
        : 'When the carrier reports a return, the shipment shows here until the warehouse receives it.',
      action: null,
    }
  }
  if (input.statusFilter !== 'all') {
    const title = FILTER_TITLE[input.statusFilter]
    return {
      title: input.vi ? title.vi : title.en,
      description: input.vi
        ? 'Tab này chỉ hiện phiếu đúng trạng thái. Phiếu đã xử lý nằm ở tab khác — mở Tất cả để xem toàn bộ.'
        : 'This tab only shows slips in this status. Open All to see every request.',
      action: 'show-all',
    }
  }
  return {
    title: input.vi ? 'Chưa có phiếu trả hàng' : 'No return requests yet',
    description: input.vi
      ? 'Phiếu mới từ cửa hàng sẽ xuất hiện ở đây để chủ shop duyệt.'
      : 'New storefront requests will appear here for the store owner to review.',
    action: null,
  }
}
