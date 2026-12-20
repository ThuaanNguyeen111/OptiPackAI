/** Gợi ý ô nhập lại và thùng hoàn lúc kiểm phiếu trả — điền sẵn, nhân viên chỉ xác nhận. */

export type AssignmentHint = {
  sellerSku: string
  binLocationId: string
  quantityOnHand?: number
}

export type ReturnedPackagingHint = {
  materialCode: string
  quantity: number
}

function skuKey(sku: string): string {
  return sku.trim().toLowerCase()
}

/**
 * Ô đang chứa đúng SKU trong kho nhận hàng. Nhiều ô thì lấy ô còn nhiều tồn hơn.
 * `selectableBinIds`: chỉ lấy ô nằm trong danh sách ô chọn được. Khu lưu trữ (ô hệ thống, 500 cái/mã)
 * thường còn nhiều tồn nhất nhưng không có trong danh sách ô — lấy nhầm thì ô nhập lại hiện trống.
 */
export function preferredBinIdForSku(
  sku: string,
  assignments: readonly AssignmentHint[],
  selectableBinIds?: ReadonlySet<string>,
): string {
  const key = skuKey(sku)
  if (!key) return ''
  const matches = assignments.filter(
    (row) =>
      skuKey(row.sellerSku) === key &&
      (!selectableBinIds || selectableBinIds.has(row.binLocationId)),
  )
  if (matches.length === 0) return ''
  const ranked = [...matches].sort(
    (a, b) => (b.quantityOnHand ?? 0) - (a.quantityOnHand ?? 0),
  )
  return ranked[0]?.binLocationId ?? ''
}

type ParcelHint = {
  box?: { code?: string | null; kind?: string | null } | null
  materials?: { code?: string | null; quantity?: number }[]
}

/** Thùng/túi đã dùng lúc đóng — đếm theo kiện, ưu tiên thùng (CTN) hơn túi. */
export function preferredReturnedPackaging(
  parcels: readonly ParcelHint[] | null | undefined,
): ReturnedPackagingHint | null {
  if (!parcels || parcels.length === 0) return null
  const counts = new Map<string, { quantity: number; carton: boolean }>()
  function add(code: string, quantity: number, carton: boolean) {
    const key = code.trim().toUpperCase()
    if (!key) return
    const current = counts.get(key) ?? { quantity: 0, carton }
    current.quantity += quantity
    current.carton = current.carton || carton
    counts.set(key, current)
  }
  for (const parcel of parcels) {
    const boxCode = parcel.box?.code?.trim() ?? ''
    if (boxCode) {
      const kind = parcel.box?.kind ?? 'box'
      add(boxCode, 1, kind !== 'mailer')
    }
    for (const material of parcel.materials ?? []) {
      const code = material.code?.trim() ?? ''
      if (!code) continue
      const qty = material.quantity && material.quantity > 0 ? material.quantity : 1
      add(code, qty, /^CTN[-_]/i.test(code))
    }
  }
  if (counts.size === 0) return null
  const ranked = [...counts.entries()].sort((a, b) => {
    if (a[1].carton !== b[1].carton) return a[1].carton ? -1 : 1
    return b[1].quantity - a[1].quantity
  })
  const top = ranked[0]
  if (!top) return null
  return { materialCode: top[0], quantity: top[1].quantity }
}
