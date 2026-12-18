/** Đóng gói: lý do điều chỉnh/từ chối, nhãn trạng thái, luật ô cân. Dùng chung web (fe) và app (mobile-rn). */

export const ADJUSTMENT_REASONS = [
  'PRODUCT_MORE_FRAGILE_THAN_EXPECTED',
  'RECOMMENDED_BOX_NOT_IN_STOCK',
  'ITEM_DIMENSION_WRONG',
  'ITEM_WEIGHT_WRONG',
  'BOX_TOO_TIGHT',
  'BOX_TOO_LOOSE',
  'BOX_SPEC_WRONG',
  'TOO_MANY_PARCELS',
  'ITEM_DAMAGED',
  'OTHER',
] as const

export type AdjustmentReason = (typeof ADJUSTMENT_REASONS)[number]

export const REJECT_REASONS = [
  ...ADJUSTMENT_REASONS,
  'SPECIAL_PACKING_NEEDED',
  'PLAN_UNREALISTIC',
] as const

export type RejectReason = (typeof REJECT_REASONS)[number]

export const PACKING_REASON_LABELS: Record<
  RejectReason,
  { vi: string; en: string }
> = {
  PRODUCT_MORE_FRAGILE_THAN_EXPECTED: {
    vi: 'Sản phẩm dễ vỡ hơn dự kiến',
    en: 'Product more fragile than expected',
  },
  RECOMMENDED_BOX_NOT_IN_STOCK: {
    vi: 'Thùng đề xuất không có trong kho',
    en: 'Recommended box not in stock',
  },
  ITEM_DIMENSION_WRONG: {
    vi: 'Số đo món hàng sai',
    en: 'Item dimensions are wrong',
  },
  ITEM_WEIGHT_WRONG: {
    vi: 'Cân nặng món hàng sai',
    en: 'Item weight is wrong',
  },
  BOX_TOO_TIGHT: { vi: 'Thùng quá chật', en: 'Box is too tight' },
  BOX_TOO_LOOSE: { vi: 'Thùng quá rộng', en: 'Box is too loose' },
  BOX_SPEC_WRONG: { vi: 'Quy cách thùng sai', en: 'Box spec is wrong' },
  TOO_MANY_PARCELS: { vi: 'Quá nhiều kiện', en: 'Too many parcels' },
  ITEM_DAMAGED: { vi: 'Hàng bị hỏng', en: 'Item is damaged' },
  OTHER: { vi: 'Khác', en: 'Other' },
  SPECIAL_PACKING_NEEDED: {
    vi: 'Cần cách đóng đặc biệt',
    en: 'Needs special packing',
  },
  PLAN_UNREALISTIC: {
    vi: 'Kế hoạch không làm được',
    en: 'Plan is unrealistic',
  },
}

/** Nhãn trạng thái kế hoạch (web PackagingWorkbench). */
export const PLAN_STATUS_LABELS: Record<string, { vi: string; en: string }> = {
  computing: { vi: 'Đang tính', en: 'Computing' },
  ready: { vi: 'Chờ chấp nhận', en: 'Awaiting acceptance' },
  approved: { vi: 'Đã chấp nhận', en: 'Accepted' },
  packing: { vi: 'Đang đóng', en: 'Packing' },
  packed: { vi: 'Đã đóng', en: 'Packed' },
  rejected: { vi: 'Bị từ chối', en: 'Rejected' },
  failed: { vi: 'Tính lỗi', en: 'Failed' },
  superseded: { vi: 'Đã thay', en: 'Superseded' },
}

/** Nhãn trạng thái kiện (web PackingSessionPanel). */
export const PARCEL_STATUS_LABELS: Record<string, { vi: string; en: string }> = {
  pending: { vi: 'Chờ niêm phong', en: 'Waiting to seal' },
  sealed: { vi: 'Đã niêm phong', en: 'Sealed' },
  held: { vi: 'Lệch cân – chờ xem lại', en: 'Weight off – awaiting review' },
  to_unpack: { vi: 'Cần tháo', en: 'Must unpack' },
  voided: { vi: 'Đã tháo', en: 'Unpacked' },
}

/** Kiện còn hiệu lực (giống BE `isLiveParcel`): kiện cần tháo / đã tháo không tính. */
export function isLiveParcel(parcel: { status: string }): boolean {
  return parcel.status !== 'to_unpack' && parcel.status !== 'voided'
}

/** "1,25" hoặc "1.25" → 1.25; chuỗi rỗng/lạ → null. */
export function parseDecimal(raw: string): number | null {
  const text = raw.trim().replace(',', '.')
  if (text === '') return null
  const value = Number(text)
  return Number.isFinite(value) ? value : null
}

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

type WeighedParcel = { weighings?: unknown[]; estimatedWeightG: number; actualWeightKg: number | null }

/** 1.2345 kg → "1,235" (chính xác tới gam). */
function kgInput(kg: number): string {
  return String(Math.round(kg * 1000) / 1000).replace('.', ',')
}

/**
 * Cân ước tính dùng để điền sẵn: cân của kiện ĐÃ ĐÓNG (hàng + vỏ thùng/túi + chèn lót).
 * Chỉ cho lần cân đầu: kiện đã từng cân (bị giữ rồi mở ra, hoàn tác niêm phong) phải cân lại thật,
 * nếu không thì bấm luôn là qua được kiểm tra lệch cân (AOFP-331).
 */
export function estimatedPrefill(parcel: WeighedParcel): string {
  if ((parcel.weighings?.length ?? 0) > 0 || parcel.estimatedWeightG <= 0) return ''
  return kgInput(parcel.estimatedWeightG / 1000)
}

/** Giá trị ban đầu của ô cân: số đã cân thật nếu có, không thì ước tính (khi được phép). */
export function weightPrefillValue(parcel: WeighedParcel): string {
  const actual = parcel.actualWeightKg ?? 0
  return actual > 0 ? kgInput(actual) : estimatedPrefill(parcel)
}
