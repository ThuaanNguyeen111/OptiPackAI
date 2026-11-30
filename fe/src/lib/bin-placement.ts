import { ApiError, getApiErrorCode, getApiErrorDetailList, getApiErrorDetailString } from './api'

function detailNumber(err: ApiError, key: string): number | null {
  const value = err.details?.[key]
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

/**
 * Lỗi chặn xếp hàng: ô đã có mã khác, hoặc hàng cứng vượt sức chứa.
 * Trả câu có mã ô / số còn chỗ. Không hỏi "vẫn xếp" và không gửi `force`.
 */
export function describeBinPlacementBlock(err: unknown, vi: boolean): string | null {
  const code = getApiErrorCode(err)
  if (code !== 'WH_BIN_HAS_OTHER_SKU' && code !== 'WH_BIN_OVER_CAPACITY_HARD') return null
  if (!(err instanceof ApiError)) {
    return code === 'WH_BIN_HAS_OTHER_SKU'
      ? vi
        ? 'Ô này đang chứa mã khác. Mỗi ô chỉ chứa 1 mã — chọn ô trống.'
        : 'This bin already holds another SKU. Pick an empty bin.'
      : vi
        ? 'Hàng cứng không xếp vượt sức chứa. Nhập phần còn chỗ, phần còn lại sang ô khác.'
        : 'Rigid goods cannot exceed capacity. Enter only the remaining space.'
  }
  if (code === 'WH_BIN_HAS_OTHER_SKU') {
    const bin = getApiErrorDetailString(err, 'binCode') ?? getApiErrorDetailString(err, 'bin_code')
    const skus = [
      ...getApiErrorDetailList(err, 'currentSkus'),
      ...getApiErrorDetailList(err, 'current_skus'),
    ]
    const where = bin ? (vi ? `Ô ${bin}` : `Bin ${bin}`) : vi ? 'Ô này' : 'This bin'
    const holding = skus.length > 0 ? skus.join(', ') : vi ? 'một mã khác' : 'another SKU'
    return vi
      ? `${where} đang chứa mã ${holding}. Mỗi ô chỉ chứa 1 mã. Chọn ô trống.`
      : `${where} already holds ${holding}. One SKU per bin. Pick an empty bin.`
  }
  const bin = getApiErrorDetailString(err, 'binCode') ?? getApiErrorDetailString(err, 'bin_code')
  const remaining = detailNumber(err, 'remaining')
  const current = detailNumber(err, 'current')
  const capacity = detailNumber(err, 'capacity')
  const where = bin ? (vi ? `Ô ${bin}` : `Bin ${bin}`) : vi ? 'Ô này' : 'This bin'
  const counts =
    current != null && capacity != null
      ? vi
        ? ` Đang ${current}/${capacity}.`
        : ` Now ${current}/${capacity}.`
      : ''
  const left =
    remaining != null
      ? vi
        ? ` Chỉ còn chỗ cho ${remaining}.`
        : ` Only room for ${remaining}.`
      : ''
  return vi
    ? `${where} là hàng cứng, không xếp vượt sức chứa.${counts}${left} Phần còn lại sang ô khác.`
    : `${where} is rigid stock and cannot exceed capacity.${counts}${left} Put the rest in another bin.`
}
