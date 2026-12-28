import { useEffect, useState } from 'react'
import { listWarehouseBinLocations } from '../api/warehouse.api'
import type { BinLocationRecord } from '../types/warehouse-admin'

const NONE: BinLocationRecord[] = []

/** Danh sách ô của kho để vẽ mặt kệ. Tải lỗi thì để trống: trang vẫn lấy hàng theo mã ô, chỉ không có hình kệ. */
export function useWarehouseBins(warehouseId: string): BinLocationRecord[] {
  const [loaded, setLoaded] = useState<{ warehouseId: string; bins: BinLocationRecord[] }>({ warehouseId: '', bins: NONE })
  useEffect(() => {
    if (!warehouseId) return
    let stale = false
    listWarehouseBinLocations(warehouseId).then(
      (bins) => {
        if (!stale) setLoaded({ warehouseId, bins })
      },
      () => {
        if (!stale) setLoaded({ warehouseId, bins: NONE })
      },
    )
    return () => {
      stale = true
    }
  }, [warehouseId])
  return loaded.warehouseId === warehouseId ? loaded.bins : NONE
}
