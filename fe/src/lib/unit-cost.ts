/** Khớp BE `MAX_UNIT_COST_VND` (stock-receipt.dto.ts): giá nhập 1 cái là số nguyên 1–50.000.000 đ. */
export const MAX_UNIT_COST_VND = 50_000_000

/** Chỉ Admin và Chủ cửa hàng nhận hai field này; thiếu field = không được xem giá. */
export type UnitCostView = {
  unitCostVnd?: number | null
  /** `estimated` = giá bổ sung sau, không phải giá ghi trên phiếu. */
  unitCostSource?: string | null
}

export function isValidUnitCost(value: number | undefined): value is number {
  return value !== undefined && Number.isInteger(value) && value >= 1 && value <= MAX_UNIT_COST_VND
}

/** Giữ khác biệt giữa "không gửi field" (undefined) và "lô chưa có giá" (null). */
export function mapUnitCost(row: Record<string, unknown>): UnitCostView {
  if (row.unitCostVnd === undefined) return {}
  return {
    unitCostVnd: typeof row.unitCostVnd === 'number' ? row.unitCostVnd : null,
    unitCostSource: typeof row.unitCostSource === 'string' ? row.unitCostSource : null,
  }
}

export function formatVnd(value: number): string {
  return `${value.toLocaleString('vi-VN')} đ`
}

/** null = không có quyền xem giá, không hiện gì. */
export function unitCostText(view: UnitCostView, vi: boolean): string | null {
  if (view.unitCostVnd === undefined) return null
  if (view.unitCostVnd === null) return vi ? 'Chưa có giá' : 'No cost'
  const estimated = view.unitCostSource === 'estimated' ? (vi ? ' (ước tính)' : ' (estimated)') : ''
  return `${formatVnd(view.unitCostVnd)}${estimated}`
}
