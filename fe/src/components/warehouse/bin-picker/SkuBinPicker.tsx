import type { ColorRecord } from '../../../api/catalog.api'
import { requestRack } from '../../../api/warehouse.api'
import type { BinLocationRecord, CategoryRecord, SkuBinAssignmentRecord, WarehouseZoneRecord } from '../../../types/warehouse-admin'
import { BinPicker } from './BinPicker'
import type { BinPickMode, BinPickSku, SpaceAdvice } from './bin-rules'
import { spaceParams } from './space-link'
import { useBinPickSku, type PickedItem } from './use-bin-pick'

export type SkuBinPickerProps = {
  vi: boolean
  warehouseId: string
  /** Admin được thêm ô, thêm kệ. Người khác chỉ báo Admin. */
  isAdmin: boolean
  item: PickedItem | null
  bins: BinLocationRecord[]
  zones: WarehouseZoneRecord[]
  assignments: SkuBinAssignmentRecord[]
  catalog: { categories: CategoryRecord[]; colors: ColorRecord[] }
  mode: BinPickMode
  qty?: number
  sourceBinId?: string
  value: string
  onChange: (binId: string) => void
  placeholder?: string
  className?: string
  disabled?: boolean
  loading?: boolean
  error?: string | null
  onRetry?: () => void
  defaultOpen?: boolean
  onClosed?: () => void
  'aria-label': string
  /** Đang ở Cấu hình kho: chuyển tab trong trang. Trang khác thì để trống, khung mở thẻ trình duyệt mới. */
  onAddSpace?: (advice: SpaceAdvice, sku: BinPickSku | null) => void
  /** Vừa mở thẻ mới để thêm chỗ: trang cần tải lại ô khi người dùng quay lại. */
  onLeave?: () => void
  nextStep?: string
}

/** Khung chọn ô kệ cho một mã hàng, dùng ở mọi màn gán, chuyển, nhập lại. */
export function SkuBinPicker({ item, catalog, warehouseId, isAdmin, onAddSpace, onLeave, placeholder, vi, ...rest }: SkuBinPickerProps) {
  const sku = useBinPickSku(item, rest.assignments)
  const openTab = (advice: SpaceAdvice): void => {
    window.open(`/app/admin/warehouse?${spaceParams(advice, sku).toString()}`, '_blank', 'noopener')
    onLeave?.()
  }
  return (
    <BinPicker
      {...rest}
      vi={vi}
      sku={sku}
      categories={catalog.categories}
      colors={catalog.colors}
      title={vi ? 'Chọn ô kệ' : 'Choose a bin'}
      placeholder={placeholder ?? (vi ? 'Chọn ô' : 'Choose bin')}
      addSpaceInNewTab={!onAddSpace}
      {...(isAdmin
        ? { onAddSpace: onAddSpace ? (advice: SpaceAdvice) => onAddSpace(advice, sku) : openTab }
        : { onRequestSpace: (zoneId: string, categoryCode: string) => requestRack(warehouseId, { zone_id: zoneId, category_code: categoryCode }) })}
    />
  )
}
