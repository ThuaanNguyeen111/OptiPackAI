import type { ReportSectionId } from '../api/report.api'

export type ReportSectionName = { id: ReportSectionId; name: string; short: string; about: string }

/** 5 mục chọn được khi xuất file. Trang Báo cáo vận hành chỉ hiện 4 mục, kênh bán xem ở Tổng quan. */
export const reportSections = (vi: boolean): ReportSectionName[] =>
  vi
    ? [
        { id: 'channels', name: 'Kênh bán', short: 'Kênh bán', about: 'Đơn, số món và doanh thu từng sàn' },
        { id: 'handling', name: 'Hiệu suất xử lý đơn', short: 'Xử lý đơn', about: 'Tỷ lệ hoàn tất, thời gian từng chặng, hỏa tốc' },
        { id: 'shipping', name: 'Vận chuyển', short: 'Vận chuyển', about: 'Vận đơn, giao lần đầu, phí hãng thu' },
        { id: 'packaging', name: 'Chi phí bao bì', short: 'Bao bì', about: 'Tiền, số lượng theo loại, tái sử dụng' },
        { id: 'warehouse', name: 'Hiệu quả kho', short: 'Kho', about: 'Theo nhân viên, kết quả đóng gói, sự cố' },
      ]
    : [
        { id: 'channels', name: 'Sales channels', short: 'Channels', about: 'Orders, units and revenue by platform' },
        { id: 'handling', name: 'Order handling', short: 'Handling', about: 'Completion, time per stage, express' },
        { id: 'shipping', name: 'Shipping', short: 'Shipping', about: 'Shipments, first attempt, carrier fees' },
        { id: 'packaging', name: 'Packaging cost', short: 'Packaging', about: 'Cost, usage by material, reuse' },
        { id: 'warehouse', name: 'Warehouse', short: 'Warehouse', about: 'By staff, packing results, issues' },
      ]
