import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { listColors, listMasterSkus, type ColorRecord, type MasterSkuRecord } from '../../../api/catalog.api'
import { listCategories } from '../../../api/warehouse.api'
import type { CategoryRecord, SkuBinAssignmentRecord } from '../../../types/warehouse-admin'
import type { BinPickSku } from './bin-rules'

/** Mã hàng đang cần chỗ. `masterSku` để trống khi chỉ biết SKU sàn. */
export type PickedItem = { platform?: string; shopId?: string; sellerSku: string; masterSku?: string | null; name?: string | null }

/** SKU nội bộ ghép sẵn loại, số mẫu, màu, size: `AOTHUN-065-VANG-M`. */
export function readMasterSku(code: string): Pick<BinPickSku, 'categoryCode' | 'colorCode' | 'size'> {
  const match = /^([A-Z0-9]+)-\d{3,}-([A-Z0-9]+)-(.+)$/.exec(code.trim().toUpperCase())
  return { categoryCode: match?.[1] ?? null, colorCode: match?.[2] ?? null, size: match?.[3] ?? null }
}

/** Danh mục (danh sách phẳng) và màu. Tải lỗi thì khung vẫn chọn được, chỉ hiện mã thay cho tên. */
export function usePickCatalog(): { categories: CategoryRecord[]; colors: ColorRecord[] } {
  const [categories, setCategories] = useState<CategoryRecord[]>([])
  const [colors, setColors] = useState<ColorRecord[]>([])
  useEffect(() => {
    let live = true
    listCategories(true).then((tree) => { if (live) setCategories(tree.flatMap((root) => [root, ...(root.children ?? [])])) }).catch(() => undefined)
    listColors(true).then((rows) => { if (live) setColors(rows) }).catch(() => undefined)
    return () => { live = false }
  }, [])
  return { categories, colors }
}

const same = (a: string, b: string): boolean => a.trim().toUpperCase() === b.trim().toUpperCase()

/** Tìm SKU nội bộ của mã: theo dòng tồn trong kho, không có thì theo danh mục SKU nội bộ trùng mã. */
export function useBinPickSku(item: PickedItem | null, assignments: SkuBinAssignmentRecord[]): BinPickSku | null {
  const { platform, shopId, sellerSku = '', masterSku = null, name = null } = item ?? {}
  const row = useMemo(
    () => assignments.find((line) => (masterSku ? line.masterSku === masterSku : same(line.sellerSku, sellerSku) && (!shopId || line.shopId === shopId) && (!platform || line.platform === platform)))
      ?? (masterSku ? undefined : assignments.find((line) => line.masterSku && same(line.masterSku, sellerSku))),
    [assignments, masterSku, sellerSku, shopId, platform],
  )
  const known = masterSku ?? row?.masterSku ?? null
  const [found, setFound] = useState<{ key: string; master: MasterSkuRecord | null } | null>(null)
  const lookup = sellerSku && !known ? sellerSku : ''
  useEffect(() => {
    if (!lookup) return
    let live = true
    listMasterSkus({ search: lookup, limit: 50 })
      .then((res) => { if (live) setFound({ key: lookup, master: res.items.find((line) => same(line.masterSku, lookup)) ?? null }) })
      .catch(() => undefined)
    return () => { live = false }
  }, [lookup])
  const master = found?.key === lookup ? found.master : null
  return useMemo(() => {
    if (!sellerSku) return null
    const code = known ?? master?.masterSku ?? null
    return { platform, shopId, sellerSku, masterSku: code, name: name ?? row?.productName ?? master?.name ?? null, ...(code ? readMasterSku(code) : { categoryCode: null }) }
  }, [platform, shopId, sellerSku, name, known, master, row])
}

/** Sau khi mở thẻ khác (Cấu hình kho), quay lại trang thì tải lại ô. Trả về hàm gọi lúc mở thẻ. */
export function useRefreshOnReturn(refresh: () => void): () => void {
  const armed = useRef(false)
  const latest = useRef(refresh)
  useEffect(() => { latest.current = refresh }, [refresh])
  useEffect(() => {
    let last = 0
    const run = (): void => {
      if (!armed.current || document.visibilityState !== 'visible' || Date.now() - last < 1000) return
      last = Date.now()
      latest.current()
    }
    window.addEventListener('focus', run)
    document.addEventListener('visibilitychange', run)
    return () => { window.removeEventListener('focus', run); document.removeEventListener('visibilitychange', run) }
  }, [])
  return useCallback(() => { armed.current = true }, [])
}
