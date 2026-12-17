import type { BinLocationRecord, BinOccupancy } from '../types/warehouse-admin'

export const OCCUPANCY_LABEL: Record<BinOccupancy, [string, string]> = {
  empty: ['Trống', 'Empty'],
  in_use: ['Đang chứa', 'In use'],
  full: ['Đầy', 'Full'],
}

export function occupancyTone(occupancy: BinOccupancy): 'default' | 'success' | 'warning' {
  if (occupancy === 'in_use') return 'success'
  if (occupancy === 'full') return 'warning'
  return 'default'
}

/** Cùng quy tắc BE: đầy khi có sức chứa và tổng tồn đạt sức chứa; trống khi tổng = 0. */
export function deriveBinOccupancy(quantity: number, capacity: number | null): BinOccupancy {
  if (capacity !== null && quantity >= capacity) return 'full'
  if (quantity > 0) return 'in_use'
  return 'empty'
}

export function resolveBinOccupancy(
  bin: Pick<BinLocationRecord, 'occupancy' | 'capacity' | 'quantityOnHandTotal'>,
  assignmentQuantity: number,
): BinOccupancy {
  if (bin.occupancy) return bin.occupancy
  return deriveBinOccupancy(bin.quantityOnHandTotal ?? assignmentQuantity, bin.capacity)
}

/**
 * Danh sách ô sau khi chọn Ô trống / đang chứa / đầy.
 * BE đã lọc và gắn đúng `occupancy` thì dùng nguyên kết quả.
 * BE cũ bỏ qua query thì tự lọc theo tổng tồn của các dòng gán.
 */
export function binsMatchingOccupancy(
  all: readonly BinLocationRecord[],
  requested: BinOccupancy,
  fromServer: readonly BinLocationRecord[] | null,
  quantityOf: (binId: string) => number,
): BinLocationRecord[] | null {
  if (!fromServer) return null
  const honored = fromServer.every((bin) => bin.occupancy === requested)
  if (honored) return [...fromServer]
  return all.filter((bin) => resolveBinOccupancy(bin, quantityOf(bin.id)) === requested)
}

export function binCodeLabel(binCode: string, missingLabel: string): string {
  const code = binCode.trim()
  return code ? binDisplayCode(code) : missingLabel
}

/** Ô hệ thống chứa hàng của Khu lưu trữ — nằm ngoài kệ nên không hiện mã ô. */
export const STORAGE_BIN_CODE = 'LUU-TRU'

export function binDisplayCode(binCode: string): string {
  return binCode.trim().toUpperCase() === STORAGE_BIN_CODE ? 'Khu lưu trữ' : binCode
}

/** Tối đa 2 mã SKU, phần còn lại thành dấu ba chấm. */
export function skuLocationHint(skus: readonly string[], vi: boolean): string | null {
  const codes = skus.map((sku) => sku.trim()).filter(Boolean)
  if (codes.length === 0) return null
  const shown = codes.slice(0, 2).join(', ')
  const more = codes.length > 2 ? '…' : ''
  return vi ? `Vị trí của SKU ${shown}${more}` : `Location of ${shown}${more}`
}
