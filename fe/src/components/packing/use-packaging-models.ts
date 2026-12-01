import { useEffect, useState } from 'react'
import { listMaterialLooks, listPackagingModelMap, type MaterialLookEntry, type PackagingModelEntry } from '../../api/packaging-materials.api'

/** Mô hình 3D gắn cho vật tư rút gọn cho cảnh: mã thùng/túi → URL, loại vật liệu chống sốc → URL. */
export type PackagingModelUrls = {
  byCode: Record<string, string>
  byMaterialType: Record<string, string>
}

export function toModelUrls(entries: PackagingModelEntry[], materialCodes: (string | null | undefined)[] = []): PackagingModelUrls {
  const byCode: Record<string, string> = {}
  const byMaterialType: Record<string, string> = {}
  const inParcel = new Set(materialCodes.filter((c): c is string => Boolean(c)))
  for (const e of entries) {
    // Chỉ file GLB: hình cơ bản (chai, hộp bo góc…) không thay được thùng/túi/vật liệu chèn có bước động.
    const url = e.model.url
    if (!url) continue
    byCode[e.code] = url
    // Vật liệu chống sốc vẽ theo loại: ưu tiên mã đúng của kiện, không thì mã đầu tiên cùng loại.
    if (e.kind === 'cushioning' && e.material_type && (inParcel.has(e.code) || !byMaterialType[e.material_type])) {
      byMaterialType[e.material_type] = url
    }
  }
  return { byCode, byMaterialType }
}

// shortcut: tải 1 lần mỗi lần mở trang; Admin đổi mô hình thì nhân viên tải lại trang mới thấy — đủ vì vật tư hiếm khi đổi hình.
let cached: Promise<PackagingModelEntry[]> | null = null

/** Trang Vật liệu gọi sau khi gắn / bỏ mô hình riêng để cảnh 3D cùng phiên đọc lại. */
export function resetPackagingModels(): void {
  cached = null
}

export function usePackagingModels(): PackagingModelEntry[] | null {
  const [entries, setEntries] = useState<PackagingModelEntry[] | null>(null)
  useEffect(() => {
    let alive = true
    cached ??= listPackagingModelMap().catch(() => {
      cached = null
      return []
    })
    void cached.then((list) => {
      if (alive) setEntries(list)
    })
    return () => {
      alive = false
    }
  }, [])
  return entries
}

// Dùng chung cho mọi cảnh trong trang; trang Vật liệu gọi resetMaterialLooks() sau khi lưu, tab khác tải lại khi được chọn lại.
let looksCache: Promise<MaterialLookEntry[]> | null = null

export function resetMaterialLooks(): void {
  looksCache = null
}

/** Cấu hình hình 3D đã lưu, theo mã vật tư. */
export function useMaterialLooks(): Record<string, MaterialLookEntry> {
  const [looks, setLooks] = useState<Record<string, MaterialLookEntry>>({})
  useEffect(() => {
    let alive = true
    const load = (): void => {
      looksCache ??= listMaterialLooks().catch(() => {
        looksCache = null
        return []
      })
      void looksCache.then((list) => {
        if (alive) setLooks(Object.fromEntries(list.map((l) => [l.code, l])))
      })
    }
    // Admin vừa lưu ở tab trang Vật liệu: quay lại tab hướng dẫn là thấy ngay, khỏi tải lại trang.
    const onVisible = (): void => {
      if (document.visibilityState !== 'visible') return
      looksCache = null
      load()
    }
    load()
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      alive = false
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [])
  return looks
}
