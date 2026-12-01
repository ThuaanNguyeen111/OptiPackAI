import { boxSourceNeedsReason, type BoxSourceInput, type PackingBoxSourceParcel } from '@/types/packing-plan'

/** Kiểm tra lựa chọn nguồn thùng trước khi gửi; trả câu báo lỗi hoặc null. */
export function boxSourceError(
  value: BoxSourceInput,
  info: PackingBoxSourceParcel | undefined,
  vi: boolean,
): string | null {
  if (!boxSourceNeedsReason(value.source, info?.planned)) return null
  if (!value.reason) return vi ? 'Chọn lý do vì sao dùng thùng khác gợi ý.' : 'Pick a reason for choosing a different box source.'
  if (value.reason === 'OTHER' && !value.note?.trim()) {
    return vi ? 'Lý do "Khác" cần ghi chú.' : 'Reason "Other" needs a note.'
  }
  return null
}
