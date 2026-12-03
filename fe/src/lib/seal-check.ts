import { parseDecimal } from '../utils/units'

/** Giới hạn khớp DTO của BE (0,001 – 100 kg). Trả số kg, hoặc null khi chưa dùng được. */
export function parseSealWeight(raw: string): number | null {
  const weight = parseDecimal(raw)
  if (weight == null || weight < 0.001 || weight > 100) return null
  return weight
}

/** Câu báo lỗi cho ô cân; null = hợp lệ. */
export function weightProblem(raw: string, vi: boolean): string | null {
  if (parseSealWeight(raw) != null) return null
  if (raw.trim() === '') return vi ? 'Chưa nhập cân của kiện.' : 'Enter the parcel weight.'
  return vi ? 'Cân phải là số từ 0,001 đến 100 kg.' : 'Weight must be a number from 0.001 to 100 kg.'
}

export function missingPhotoProblem(vi: boolean): string {
  return vi ? 'Chưa có ảnh chứng minh đã đóng gói. Chụp ít nhất 1 ảnh.' : 'No packing photo yet. Take at least one.'
}
