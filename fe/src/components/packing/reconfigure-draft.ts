/** AOFP-772 — dựng / kiểm bản nháp "Cấu hình lại kế hoạch": mỗi kiện một thùng, mỗi món đúng một kiện. */
import type { MaterialInput, PadInput, ReconfigureInstruction, ReconfigureOptions, ReconfigureProposal } from '../../api/packing-plan.api'
import { PACKING_REASON_LABELS, PAD_LAYER_MM, type AdjustmentReason, type PackingPlan } from '../../types/packing-plan'

export type ReconfigureUnit = ReconfigureOptions['items'][number]
/**
 * `scope` = phạm vi được đóng chung kiện: một đơn, hoặc nhóm các đơn cùng người nhận đang đóng chung.
 * `order` = thứ tự đặt món người đóng tự chọn (khoá món); null = để hệ thống tính.
 */
/** `pad` = lớp lót đáy (AOFP-881); không có / null = không lót. */
/** `switchedFrom` = mã thùng người đóng đang chọn trước khi hệ thống tự chuyển sang "tự chọn" vì lớp lót làm thùng đó không còn đủ chỗ. */
/** `materials` = vật tư người đóng tự chọn (AOFP-881); không có / null = theo luật của hệ thống. */
export type ParcelDraft = { id: number; scope: string; boxCode: string; order: string[] | null; pad?: PadInput | null; switchedFrom?: string; materials?: MaterialInput[] | null }

/** AOFP-848 — kiện để hệ thống tự chọn bao bì nhỏ nhất còn trống chứa vừa. */
export const AUTO_BOX = 'auto'

export const scopeOf = (u: ReconfigureUnit): string => u.shareGroup ?? u.orderId
/** Mã món chỉ duy nhất trong 1 đơn nên khoá của món phải kèm đơn. */
export const unitId = (u: ReconfigureUnit): string => `${u.orderId}|${u.itemKey}`

/** Mặc định: giữ đúng các kiện của kế hoạch hiện tại; món chưa có kiện (kế hoạch tính lỗi) vào một kiện để hệ thống tự chọn thùng. */
export function initialDraft(plan: PackingPlan, units: ReconfigureUnit[]): { parcels: ParcelDraft[]; assign: Record<string, number> } {
  const parcels: ParcelDraft[] = []
  const assign: Record<string, number> = {}
  for (const u of units) {
    if (u.parcelNo === null) continue
    if (!parcels.some((p) => p.id === u.parcelNo)) {
      const current = plan.parcels.find((p) => p.parcelNo === u.parcelNo)
      const pad = current?.bottomPad ? { pad: { materialType: current.bottomPad.materialType, layers: current.bottomPad.layers } } : {}
      // Kiện đang mang vật tư người đóng tự chọn thì giữ đúng danh sách đó (trừ phần lót đáy, gửi riêng).
      const chosen = current?.materialsCustom
        ? {
            materials: current.materials.flatMap((m) => {
              const quantity = m.quantity - (current.bottomPad && m.code === current.bottomPad.code ? current.bottomPad.layers : 0)
              return m.code && quantity > 0 ? [{ code: m.code, quantity }] : []
            }),
          }
        : {}
      parcels.push({ id: u.parcelNo, scope: scopeOf(u), boxCode: current?.box.code ?? '', order: null, ...pad, ...chosen })
    }
    assign[unitId(u)] = u.parcelNo
  }
  for (const u of units) {
    if (assign[unitId(u)] !== undefined) continue
    let target = parcels.find((p) => p.scope === scopeOf(u) && p.boxCode === AUTO_BOX && !units.some((x) => x.parcelNo === p.id))
    if (!target) {
      target = { id: Math.max(0, ...parcels.map((p) => p.id)) + 1, scope: scopeOf(u), boxCode: AUTO_BOX, order: null }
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

/**
 * Các kiện sẽ gửi lên: chỉ kiện đang có món (kiện rỗng là trạng thái dở dang khi kéo thả, không phải lỗi), theo đúng
 * thứ tự hiển thị. Dùng chung cho xem thử và lưu để hai nơi luôn thấy cùng một bản.
 */
export function sentParcels(parcels: ParcelDraft[], units: ReconfigureUnit[], assign: Record<string, number>): { id: number; boxCode: string; items: { orderId: string; itemKey: string }[]; ordered: boolean; bottomPad?: PadInput; materials?: MaterialInput[] }[] {
  return parcels
    .map((p) => ({ id: p.id, boxCode: p.boxCode, items: itemsOfParcel(p, units, assign).map((u) => ({ orderId: u.orderId, itemKey: u.itemKey })), ordered: p.order !== null, ...(p.pad ? { bottomPad: p.pad } : {}), ...(p.materials ? { materials: p.materials } : {}) }))
    .filter((p) => p.items.length > 0)
}

/**
 * AOFP-881 — áp chỉ dẫn AI đã dịch vào bản nháp. `parcel_no` đếm theo các kiện đang có món (đúng số hiện trên màn);
 * null = mọi kiện. Kiện đi túi niêm phong (`isMailer`) không lót được nên bỏ qua. Trả số kiện đã đổi.
 */
export function applyInstruction(
  parcels: ParcelDraft[],
  liveIds: number[],
  instruction: ReconfigureInstruction,
  isMailer: (boxCode: string) => boolean,
  /** Cách đặt lớp lót cho một kiện (màn hình truyền `padParcel` để đổi thùng khi cần); mặc định chỉ gán lớp lót. */
  place: (parcel: ParcelDraft, pad: PadInput | null) => ParcelDraft = (parcel, pad) => ({ ...parcel, pad }),
): { parcels: ParcelDraft[]; changed: number } {
  if (instruction.action === 'none') return { parcels, changed: 0 }
  const only = instruction.parcel_no === null ? null : (liveIds[instruction.parcel_no - 1] ?? null)
  const pad: PadInput | null =
    instruction.action === 'set_bottom_pad' && instruction.material_type ? { materialType: instruction.material_type, layers: instruction.layers ?? 1 } : null
  let changed = 0
  const next = parcels.map((p) => {
    if (!liveIds.includes(p.id) || (only !== null && p.id !== only) || (pad && isMailer(p.boxCode))) return p
    changed += 1
    return place(p, pad)
  })
  return { parcels: next, changed }
}

/**
 * AOFP-881 — ước tỉ lệ lấp đầy của một thùng với các món của kiện, tính ngay trên màn hình (không gọi máy chủ):
 * thể tích món / thể tích lòng thùng sau khi trừ lớp lót đáy. `fits: false` = CHẮC CHẮN không vừa: thể tích vượt, hoặc
 * có món không lọt lòng thùng ở mọi hướng và mọi mức gập (VD áo khoác gập hết mức còn dài 22 cm, thùng dài 20 cm).
 * `fits: true` mới là "có thể vừa", xếp được hay không do lượt xếp thử quyết định. null = không ước được (túi niêm
 * phong, thiếu số đo, kiện chưa có món).
 */
/**
 * `ratio` = tỉ lệ lấp đầy để HIỂN THỊ: (hàng + lớp lót đáy) / lòng thùng thật — khớp con số máy chủ lưu cho kiện.
 * `usable` = hàng / phần lòng còn lại sau khi lót: dùng để xét "quá chật" (chỗ còn để xếp hàng).
 */
export type BoxFill = { ratio: number; usable: number; fits: boolean }

/** Độ dày cả lớp lót đáy của một kiện (mm): số lớp × độ dày một lớp theo danh mục; danh mục chưa có số thì mặc định theo loại. */
export function padThicknessMm(pad: PadInput | null | undefined, layerMm: ReconfigureOptions['padLayerMm']): number {
  return pad ? (layerMm?.[pad.materialType] ?? PAD_LAYER_MM[pad.materialType]) * pad.layers : 0
}

export function boxFill(box: ReconfigureOptions['boxes'][number], items: ReconfigureUnit[], padMm: number): BoxFill | null {
  const [l, w, h] = box.sizeCm.map((cm) => cm * 10)
  if (box.kind !== 'box' || l === undefined || w === undefined || h === undefined || items.length === 0) return null
  if (items.some((u) => u.volumeMm3 === undefined || u.shapesMm === undefined)) return null
  const height = h - padMm
  if (height <= 0) return { ratio: Number.POSITIVE_INFINITY, usable: Number.POSITIVE_INFINITY, fits: false }
  // Món dễ vỡ đặt đứng nằm ngay trên lớp lót không tính thêm đệm phía dưới (lớp lót làm thay) — cùng luật với máy chủ.
  const creditOf = (u: ReconfigureUnit): number => Math.min(padMm, u.padCreditMm ?? 0)
  const goods = items.reduce((sum, u) => {
    const [dx = 0, dy = 0] = u.shapesMm?.[0] ?? []
    return sum + (u.volumeMm3 ?? 0) - dx * dy * creditOf(u)
  }, 0)
  const usable = goods / (l * w * height)
  const everyItemGoesIn = items.every((u) => (u.shapesMm ?? []).some(([dx = 0, dy = 0, dz = 0]) => dx <= l && dy <= w && dz - creditOf(u) <= height))
  return { ratio: (goods + l * w * padMm) / (l * w * h), usable, fits: usable <= 1 && everyItemGoesIn }
}

/**
 * Thể tích hàng từ mức này trở lên của lòng thùng thì danh sách thùng ghi "quá chật" thay cho "đầy". User chốt 89% hôm
 * 29/12/2026, rồi nới về 85% cùng ngày sau ca thật CTN-027 (hàng chiếm 86%, xếp thử không vừa). Chỉ là nhãn gợi ý:
 * chọn thùng đó thì hệ thống vẫn xếp thử, và thùng nào lượt xếp thử đã chứng minh xếp được thì không mang nhãn này.
 * Dữ liệu thật (154 kiện thùng từ 2 món): trung vị đầy 80%, khoảng 1/5 xếp được trên 85%.
 */
export const TIGHT_FILL = 0.85

/**
 * AOFP-881 — đổi số lượng một vật tư trong danh sách của kiện. `current` = danh sách đang hiện (người đóng đã chọn,
 * hoặc danh sách hệ thống vừa tính nếu chưa chọn gì): sửa một dòng là kiện chuyển sang "bạn chọn" kể từ danh sách đó.
 * Số lượng 0 thì bỏ dòng; mã chưa có thì thêm vào cuối; dòng đang có giữ nguyên vị trí.
 */
export function setMaterial(current: MaterialInput[], code: string, quantity: number): MaterialInput[] {
  if (quantity <= 0) return current.filter((m) => m.code !== code)
  const line = { code, quantity: Math.min(99, Math.round(quantity)) }
  // Dòng đang có thì sửa tại chỗ (không nhảy xuống cuối danh sách); mã mới thì thêm vào cuối.
  return current.some((m) => m.code === code) ? current.map((m) => (m.code === code ? line : m)) : [...current, line]
}

/**
 * Đặt (hoặc bỏ) lớp lót đáy cho một kiện. Nếu lớp lót làm thùng người đóng đang chọn CHẮC CHẮN không còn đủ chỗ (VD
 * kính cao 70 mm trong thùng lòng cao 70 mm: lót 1 mm cũng không lọt) thì chuyển kiện sang "hệ thống tự chọn" để nó
 * lấy thùng nhỏ nhất còn chứa vừa khi có lót, và ghi lại mã thùng cũ để màn hình báo. Chỉ "có thể không vừa" thì giữ
 * nguyên thùng, để lượt xếp thử quyết định.
 */
export function padParcel(
  parcel: ParcelDraft,
  pad: PadInput | null,
  box: ReconfigureOptions['boxes'][number] | undefined,
  items: ReconfigureUnit[],
  layerMm: ReconfigureOptions['padLayerMm'],
): ParcelDraft {
  const next: ParcelDraft = { ...parcel, pad }
  if (!pad || !box || parcel.boxCode === AUTO_BOX) return next
  const fill = boxFill(box, items, padThicknessMm(pad, layerMm))
  return fill && !fill.fits ? { ...next, boxCode: AUTO_BOX, switchedFrom: parcel.boxCode } : next
}

/**
 * Vì sao kiện này buộc phải đi thùng carton (nên các lựa chọn túi niêm phong bị khoá); null = đi túi được.
 * Túi không lót đáy được, và hàng cứng / dễ vỡ không đi túi (cùng luật với máy chủ).
 */
export function cartonOnlyReason(items: ReconfigureUnit[], pad: PadInput | null | undefined, vi: boolean): string | null {
  if (pad) return vi ? 'kiện có lót đáy, phải đi thùng' : 'has a bottom layer, needs a carton'
  if (items.some((u) => u.mailerOk === false)) return vi ? 'kiện có hàng cứng / dễ vỡ, phải đi thùng' : 'has rigid or fragile items, needs a carton'
  return null
}

/**
 * Phần đuôi ghi sau mỗi thùng trong danh sách chọn thùng. Mỗi thùng chỉ một ý, nói thẳng lý do, để người đóng không
 * phải đoán ("đầy 97%" đi cạnh "không vừa" từng gây hiểu nhầm):
 *   · đầy ~62%                      dùng được
 *   · quá chật (đầy 97%)            hàng chiếm từ 85% phần lòng còn lại (sau khi trừ lớp lót) trở lên
 *   · có món không lọt              thể tích còn rộng nhưng một món dài / cao hơn lòng thùng
 *   · quá nhỏ                       thể tích hàng lớn hơn lòng thùng
 * `proven` = lượt xếp thử vừa xếp được kiện vào đúng thùng này: ghi "đầy ~N%" dù thể tích rất khít.
 */
export function boxFillLabel(fill: BoxFill | null, proven: boolean, vi: boolean): string {
  if (!fill) return ''
  const percent = String(Math.round(fill.ratio * 100))
  if (proven || (fill.fits && fill.usable < TIGHT_FILL)) return vi ? ` · đầy ~${percent}%` : ` · ~${percent}% full`
  if (fill.usable > 1) return vi ? ' · quá nhỏ' : ' · too small'
  if (!fill.fits) return vi ? ' · có món không lọt' : ' · an item does not go in'
  return vi ? ` · quá chật (đầy ${percent}%)` : ` · too tight (${percent}% full)`
}

/** Lỗi của riêng cách chia kiện (chưa xét lý do): món chưa vào kiện nào, kiện có món mà chưa chọn thùng. */
export function structureProblem(units: ReconfigureUnit[], parcels: ParcelDraft[], assign: Record<string, number>, vi: boolean): string | null {
  if (units.length === 0) return vi ? 'Nhóm không có món nào để đóng.' : 'No items to pack.'
  const missing = units.filter((u) => !parcels.some((p) => p.id === assign[unitId(u)] && p.scope === scopeOf(u)))
  if (missing.length > 0) {
    return vi ? `Còn ${String(missing.length)} món chưa nằm trong kiện nào.` : `${String(missing.length)} item(s) are not in any parcel.`
  }
  const live = parcels.filter((p) => units.some((u) => assign[unitId(u)] === p.id))
  for (const [index, p] of live.entries()) {
    if (!p.boxCode) return vi ? `Kiện ${String(index + 1)} chưa chọn thùng.` : `Parcel ${String(index + 1)} has no box.`
  }
  return null
}

/** Lỗi nhập trước khi lưu (BE vẫn kiểm lại): cách chia kiện chưa ổn, hoặc thiếu lý do. */
export function draftProblem(
  units: ReconfigureUnit[],
  parcels: ParcelDraft[],
  assign: Record<string, number>,
  reason: AdjustmentReason | '',
  note: string,
  vi: boolean,
): string | null {
  const structure = structureProblem(units, parcels, assign, vi)
  if (structure) return structure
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

/**
 * AOFP-772 — một dòng cho kế hoạch người đóng đã cấu hình lại: lý do, đã đổi gì, và bao bì chênh bao nhiêu so với
 * bản hệ thống tính. Kế hoạch do hệ thống tính → ''.
 */
export function editSummary(plan: Pick<PackingPlan, 'source' | 'edit'>, vi: boolean): string {
  const edit = plan.edit
  if (plan.source !== 'edited' || !edit) return ''
  const label = PACKING_REASON_LABELS[edit.reasonCode as AdjustmentReason] as { vi: string; en: string } | undefined
  const reason = label ? (vi ? label.vi : label.en) : (edit.reasonCode ?? '')
  const parts = [vi ? `Kế hoạch đã được cấu hình lại (${reason}${edit.note ? `: ${edit.note}` : ''})` : `This plan was reconfigured (${reason}${edit.note ? `: ${edit.note}` : ''})`]
  if (edit.changes.length > 0) parts.push(edit.changes.map((c) => c.detail).join('; '))
  const delta = edit.materialsDelta
  if (delta) {
    const cost = delta.after.packaging_cost_vnd - delta.before.packaging_cost_vnd
    const parcels = delta.after.parcels - delta.before.parcels
    const signed = (n: number): string => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n).toLocaleString('vi-VN')}`
    parts.push(
      vi
        ? `So với bản hệ thống tính: bao bì ${cost === 0 ? 'không đổi' : `${signed(cost)} đ`}${parcels === 0 ? '' : `, ${signed(parcels)} kiện`}`
        : `Versus the computed plan: packaging ${cost === 0 ? 'unchanged' : `${signed(cost)} VND`}${parcels === 0 ? '' : `, ${signed(parcels)} parcel(s)`}`,
    )
  }
  return `${parts.join('. ')}.`
}
