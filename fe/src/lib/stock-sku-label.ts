/**
 * Mã hiển thị của một dòng tồn kho: đã có mã OptiPack (SKU nội bộ) thì lấy làm mã chính, mã sàn là mã phụ.
 * Dòng tồn lưu mã sàn của lần nhập đầu tiên; đổi mã bên sàn sau này thì mã sàn đó không còn đúng,
 * nhưng số liệu vẫn tính theo mã OptiPack — nên màn kho không để mã sàn làm mã chính.
 */
export function stockSkuLabel(row: { masterSku: string | null; sellerSku: string }): {
  primary: string
  secondary: string | null
} {
  const master = row.masterSku?.trim() ?? ''
  if (!master) return { primary: row.sellerSku, secondary: null }
  return { primary: master, secondary: master === row.sellerSku ? null : row.sellerSku }
}
