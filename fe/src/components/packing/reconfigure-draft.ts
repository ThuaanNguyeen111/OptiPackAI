/** AOFP-772 — dựng / kiểm bản nháp "Cấu hình lại kế hoạch": mỗi kiện một thùng, mỗi món đúng một kiện. */
import type { ReconfigureOptions, ReconfigureProposal } from '../../api/packing-plan.api'
import type { AdjustmentReason, PackingPlan } from '../../types/packing-plan'

export type ReconfigureUnit = ReconfigureOptions['items'][number]
/**
 * `scope` = phạm vi được đóng chung kiện: một đơn, hoặc nhóm các đơn cùng người nhận đang đóng chung.
 * `order` = thứ tự đặt món người đóng tự chọn (khoá món); null = để hệ thống tính.
 */
export type ParcelDraft = { id: number; scope: string; boxCode: string; order: string[] | null }

export const scopeOf = (u: ReconfigureUnit): string => u.shareGroup ?? u.orderId
/** Mã món chỉ duy nhất trong 1 đơn nên khoá của món phải kèm đơn. */
export const unitId = (u: ReconfigureUnit): string => `${u.orderId}|${u.itemKey}`

/** Mặc định: giữ đúng các kiện của kế hoạch hiện tại; món chưa có kiện (kế hoạch tính lỗi) vào một kiện chờ chọn thùng. */
export function initialDraft(plan: PackingPlan, units: ReconfigureUnit[]): { parcels: ParcelDraft[]; assign: Record<string, number> } {
  const parcels: ParcelDraft[] = []
  const assign: Record<string, number> = {}
  for (const u of units) {
    if (u.parcelNo === null) continue
    if (!parcels.some((p) => p.id === u.parcelNo)) {
      parcels.push({ id: u.parcelNo, scope: scopeOf(u), boxCode: plan.parcels.find((p) => p.parcelNo === u.parcelNo)?.box.code ?? '', order: null })
    }
    assign[unitId(u)] = u.parcelNo
  }
  for (const u of units) {
    if (assign[unitId(u)] !== undefined) continue
    let target = parcels.find((p) => p.scope === scopeOf(u) && p.boxCode === '')
    if (!target) {
      target = { id: Math.max(0, ...parcels.map((p) => p.id)) + 1, scope: scopeOf(u), boxCode: '', order: null }
      parcels.push(target)
    }
    assign[unitId(u)] = target.id
  }
  return { parcels: parcels.sort((a, b) => a.id - b.id), assign }
}

/** Các món của kiện theo thứ tự gửi lên: thứ tự tự chọn trước (bỏ món đã chuyển đi), món mới chuyển vào đứng sau. */
export function itemsOfParcel(parcel: ParcelDraft, units: ReconfigureUnit[], assign: Record<string, number>): ReconfigureUnit[] {
  const mine = units.filter((u) => assign[unitId(u)] === parcel.id)
  if (parcel.order === null) return mine
  const rank = (u: ReconfigureUnit): number => {
    const at = parcel.order?.indexOf(unitId(u)) ?? -1
    return at === -1 ? Number.MAX_SAFE_INTEGER : at
  }
  return [...mine].sort((a, b) => rank(a) - rank(b))
}

/** `720000054/QUANDAI-006-DEN-M#1` → số thứ tự món trong cùng SKU (1). */
export function unitIndexOf(itemKey: string): string | null {
  const match = /#(\d+)$/.exec(itemKey)
  return match?.[1] ?? null
}

/** Lỗi nhập trước khi gửi (BE vẫn kiểm lại): món chưa vào kiện, kiện rỗng / chưa chọn thùng, thiếu lý do. */
export function draftProblem(
  units: ReconfigureUnit[],
  parcels: ParcelDraft[],
  assign: Record<string, number>,
  reason: AdjustmentReason | '',
  note: string,
  vi: boolean,
): string | null {
  if (units.length === 0) return vi ? 'Nhóm không có món nào để đóng.' : 'No items to pack.'
  const missing = units.filter((u) => !parcels.some((p) => p.id === assign[unitId(u)] && p.scope === scopeOf(u)))
  if (missing.length > 0) {
    return vi ? `Còn ${String(missing.length)} món chưa nằm trong kiện nào.` : `${String(missing.length)} item(s) are not in any parcel.`
  }
  for (const [index, p] of parcels.entries()) {
    if (!units.some((u) => assign[unitId(u)] === p.id)) {
      return vi ? `Kiện ${String(index + 1)} chưa có món nào. Xoá kiện hoặc chuyển món vào.` : `Parcel ${String(index + 1)} is empty.`
    }
    if (!p.boxCode) return vi ? `Kiện ${String(index + 1)} chưa chọn thùng.` : `Parcel ${String(index + 1)} has no box.`
  }
  if (reason === '') return vi ? 'Chọn lý do cấu hình lại.' : 'Choose a reason.'
  if (reason === 'OTHER' && note.trim().length < 3) return vi ? 'Lý do "Khác" phải ghi rõ (ít nhất 3 ký tự).' : 'Describe the "Other" reason (3+ characters).'
  return null
}

/**
 * AOFP-772 — báo cho người vừa lưu: cách sửa của họ đã lặp bao nhiêu lần và đã thành luật chưa, để không phải góp ý thêm.
 * Chỉ nói về đổi thùng / đổi thứ tự (chuyển món, số kiện không thành luật). Không có gì đáng báo → ''.
 */
export function learnedMessage(learned: readonly ReconfigureProposal[], vi: boolean): string {
  const rules = learned.filter((item) => item.canBecomeRule)
  const active = rules.find((item) => item.status === 'active')
  if (active) {
    return vi
      ? 'Cách sửa này đã thành luật: các kiện cùng loại hàng sau này sẽ được tính sẵn như vậy.'
      : 'This change is now a rule: later parcels with the same kinds of items are planned this way.'
  }
  const most = [...rules].sort((a, b) => b.count - a.count)[0]
  if (!most) return ''
  if (most.contested) {
    return vi ? 'Có người sửa ngược lại cách này, nên quản trị viên sẽ quyết.' : 'Someone made the opposite change, so an admin will decide.'
  }
  return most.count > 1
    ? vi
      ? `Đã có ${String(most.count)} lần sửa giống bạn. Đủ nhiều thì hệ thống tự áp cho các kiện sau.`
      : `${String(most.count)} people made the same change. Once frequent enough, the system applies it by itself.`
    : vi
      ? 'Hệ thống đã ghi lại cách sửa này để học. Bạn không cần góp ý thêm.'
      : 'The system recorded this change to learn from it. No extra feedback needed.'
}
