import type { PackingPlanParcel } from '../types/packing-plan'

/**
 * AOFP-881 — tiền bao bì của MỘT kiện, đọc được như một phép cộng, kèm câu trả lời "đã tối ưu chưa" lấy từ bảng so
 * sánh thùng đã lưu của kiện (không tính lại gì ở màn hình).
 *
 * `lines` = thùng / túi + từng vật tư (gồm cả lớp lót đáy, vì nó nằm chung danh sách vật tư). Túi zip bọc món chưa có
 * số theo từng kiện nên không nằm ở đây.
 * `compare` = trong các thùng xếp vừa cả kiện trong MỘT thùng: có thùng nào tiền bao bì thấp hơn thùng đang dùng không,
 * và nếu có thì vì sao hệ thống không chọn (câu `rankReason` đã lưu). null = kiện không có bảng so sánh (kiện vừa cấu
 * hình lại, kiện nhập tay) hoặc bảng không có số tiền.
 */
export type ParcelCost = {
  lines: { label: string; costVnd: number }[]
  totalVnd: number
  compare: {
    /** Số thùng xếp vừa cả kiện trong một thùng (gồm thùng đang dùng). */
    fitting: number
    /** Các thùng rẻ hơn thùng đang dùng, rẻ nhất trước. */
    cheaper: { code: string; savesVnd: number; reason: string | null }[]
  } | null
}

export function parcelCost(parcel: PackingPlanParcel): ParcelCost | null {
  const box = parcel.box.priceVnd
  const priced = parcel.materials.filter((m) => typeof m.costVnd === 'number')
  // Không có số tiền nào (tài khoản không được xem tiền, hoặc dữ liệu cũ) thì không dựng khối này.
  if (typeof box !== 'number' && priced.length === 0) return null
  const lines = [
    ...(typeof box === 'number' ? [{ label: parcel.box.code, costVnd: box }] : []),
    ...priced.map((m) => ({ label: m.quantity > 1 ? `${m.name} ×${String(m.quantity)}` : m.name, costVnd: m.costVnd ?? 0 })),
  ]
  const rows = (parcel.boxComparison?.rows ?? []).filter((r) => r.eligible && (r.parcels ?? 1) === 1 && typeof r.packagingCostVnd === 'number')
  const chosen = rows.find((r) => r.isChosen)
  const compare = chosen
    ? {
        fitting: rows.length,
        cheaper: rows
          .filter((r) => !r.isChosen && (r.packagingCostVnd ?? 0) < (chosen.packagingCostVnd ?? 0))
          .sort((a, b) => (a.packagingCostVnd ?? 0) - (b.packagingCostVnd ?? 0))
          .map((r) => ({ code: r.boxCode, savesVnd: (chosen.packagingCostVnd ?? 0) - (r.packagingCostVnd ?? 0), reason: r.rankReason ?? null })),
      }
    : null
  return { lines, totalVnd: lines.reduce((sum, l) => sum + l.costVnd, 0), compare }
}
