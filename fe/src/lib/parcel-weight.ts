import type { PackingPlanParcel } from '../types/packing-plan'
import { gToKg } from '../utils/units'

/** 1.2345 kg → "1,235" (chính xác tới gam). */
function kgInput(kg: number): string {
  return String(Math.round(kg * 1000) / 1000).replace('.', ',')
}

/**
 * Cân ước tính dùng để điền sẵn: cân của kiện ĐÃ ĐÓNG (hàng + vỏ thùng/túi + chèn lót).
 * Chỉ cho lần cân đầu: kiện đã từng cân (bị giữ rồi mở ra, hoàn tác niêm phong) phải cân lại thật,
 * nếu không thì bấm luôn là qua được kiểm tra lệch cân (AOFP-331).
 */
export function estimatedPrefill(parcel: PackingPlanParcel): string {
  if ((parcel.weighings?.length ?? 0) > 0 || parcel.estimatedWeightG <= 0) return ''
  return kgInput(gToKg(parcel.estimatedWeightG))
}

/** Giá trị ban đầu của ô cân: số đã cân thật nếu có, không thì ước tính (khi được phép). */
export function weightPrefillValue(parcel: PackingPlanParcel): string {
  const actual = parcel.actualWeightKg ?? 0
  return actual > 0 ? kgInput(actual) : estimatedPrefill(parcel)
}
