import type { ReportSectionId } from '../api/report.api'

export type ReportSectionName = { id: ReportSectionId; name: string; short: string; about: string }

/** 4 mục chọn được khi xuất file, đúng 4 phần của trang Báo cáo vận hành. File luôn có trang Tóm tắt ở đầu. */
export const reportSections = (vi: boolean): ReportSectionName[] =>
  vi
    ? [
        { id: 'handling', name: 'Xử lý đơn', short: 'Xử lý đơn', about: 'Tỷ lệ hoàn tất, thời gian từng chặng, hỏa tốc' },
        { id: 'shipping', name: 'Vận chuyển', short: 'Vận chuyển', about: 'Vận đơn, giao lần đầu, phí hãng thu' },
        { id: 'packaging', name: 'Chi phí bao bì', short: 'Bao bì', about: 'Tiền, số lượng theo loại, tái sử dụng' },
        { id: 'warehouse', name: 'Năng suất kho', short: 'Kho', about: 'Theo nhân viên, kết quả đóng gói, sự cố' },
      ]
    : [
        { id: 'handling', name: 'Order handling', short: 'Handling', about: 'Completion, time per stage, express' },
        { id: 'shipping', name: 'Shipping', short: 'Shipping', about: 'Shipments, first attempt, carrier fees' },
        { id: 'packaging', name: 'Packaging cost', short: 'Packaging', about: 'Cost, usage by material, reuse' },
        { id: 'warehouse', name: 'Warehouse output', short: 'Warehouse', about: 'By staff, packing results, issues' },
      ]
