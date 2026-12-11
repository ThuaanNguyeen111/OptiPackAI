import { ApiError, formatApiError, getApiErrorCode, getApiErrorDetailList, getApiErrorDetailString } from './api'

function detailNumber(err: ApiError, key: string): number | null {
  const value = err.details?.[key]
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

/** Câu hỏi khi ô vượt sức chứa nhưng BE còn cho xếp (`force`). */
export function overCapacityQuestion(err: unknown, vi: boolean, question: string): string {
  if (err instanceof ApiError) {
    const bin = getApiErrorDetailString(err, 'binCode')
    const capacity = detailNumber(err, 'capacity')
    const max = detailNumber(err, 'maxWithForce')
    const after = detailNumber(err, 'after')
    if (after != null && capacity != null) {
      const where = bin ? (vi ? `Ô ${bin}` : `Bin ${bin}`) : vi ? 'Ô này' : 'This bin'
      return vi
        ? `${where} chứa tối đa ${capacity}, sau kiểm kê là ${after}. ${question}`
        : `${where} holds ${capacity}; after the count it is ${after}. ${question}`
    }
    if (max != null) {
      const where = bin ? (vi ? `Ô ${bin}` : `Bin ${bin}`) : vi ? 'Ô này' : 'This bin'
      const size = capacity != null ? (vi ? ` có sức chứa ${capacity},` : ` holds ${capacity},`) : ''
      return vi
        ? `${where}${size} xếp vượt được tối đa ${max}. ${question}`
        : `${where}${size} can be overfilled up to ${max}. ${question}`
    }
  }
  return `${formatApiError(err)} ${question}`
}

/**
 * Lỗi chặn xếp hàng: ô đã có mã khác, hàng cứng vượt sức chứa, hoặc vượt quá mức cho phép (+30%).
 * Trả câu có mã ô / số còn chỗ. Không hỏi "vẫn xếp" và không gửi `force`.
 */
export function describeBinPlacementBlock(err: unknown, vi: boolean): string | null {
  const code = getApiErrorCode(err)
  if (code === 'WH_RESERVE_LIMIT') {
    const remaining = err instanceof ApiError ? detailNumber(err, 'remaining') : null
    const limit = err instanceof ApiError ? detailNumber(err, 'limit') : null
    const sku = getApiErrorDetailString(err, 'sku')
    if (remaining == null) return formatApiError(err)
    const who = sku ? (vi ? `Mã ${sku}` : sku) : vi ? 'Mã này' : 'This SKU'
    if (remaining <= 0) {
      const cap = limit ?? 500
      return vi
        ? `${who}: khu lưu trữ đã đủ ${cap} cái. Bỏ phần dư trên ô lấy hàng rồi lưu.`
        : `${who}: storage is full (${cap}). Remove pick-bin overflow and save.`
    }
    return vi
      ? `${who}: khu lưu trữ còn chỗ ${remaining} cái. Giảm phần dư rồi lưu.`
      : `${who}: storage has room for ${remaining}. Lower the overflow and save.`
  }
  if (code === 'WH_RESERVE_NEEDS_PICK_LEVELS' || code === 'WH_RESERVE_NO_FREE_BIN') return formatApiError(err)
  if (code === 'WH_BIN_OVER_CAPACITY_LIMIT') {
    const room = err instanceof ApiError ? detailNumber(err, 'remainingWithForce') : null
    const bin = getApiErrorDetailString(err, 'binCode')
    const where = bin ? (vi ? `Ô ${bin}` : `Bin ${bin}`) : vi ? 'Ô này' : 'This bin'
    const left =
      room != null ? (vi ? ` Chỉ xếp thêm được ${room}.` : ` Only ${room} more fit.`) : ''
    return vi
      ? `${where} vượt quá mức cho phép.${left} Phần còn lại chọn ô khác.`
      : `${where} is past the allowed overflow.${left} Put the rest in another bin.`
  }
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
