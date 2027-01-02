import type { BinPickMode, BinPickSku, Cell, Fit, Rack, SpaceAdvice, SuggestReason } from './bin-rules'

export type Names = { category: (code: string | null | undefined) => string; color: (code: string | null | undefined) => string }

export const fmt = (value: number, vi: boolean): string => value.toLocaleString(vi ? 'vi-VN' : 'en-US')
export const aisleNo = (aisle: string): string => aisle.replace(/^D(?=\d)/, '')
export const sideName = (side: 'T' | 'P' | null, vi: boolean): string => (side === 'T' ? (vi ? 'Trái' : 'Left') : side === 'P' ? (vi ? 'Phải' : 'Right') : '')
export const bayNo = (no: number): string => String(no).padStart(2, '0')

export function rackTitle(rack: Pick<Rack, 'aisle' | 'side' | 'no' | 'legacy'>, vi: boolean): string {
  if (rack.legacy) return vi ? `Kệ ${rack.aisle}-${bayNo(rack.no)}` : `Rack ${rack.aisle}-${bayNo(rack.no)}`
  return vi ? `Lối ${aisleNo(rack.aisle)}, bên ${sideName(rack.side, vi)}, kệ ${bayNo(rack.no)}` : `Aisle ${aisleNo(rack.aisle)} ${sideName(rack.side, vi).toLowerCase()}, rack ${bayNo(rack.no)}`
}

export function placeText(cell: Cell, vi: boolean): string {
  if (cell.isSystem) return vi ? 'Khu lưu trữ' : 'Storage area'
  const rack = rackTitle({ aisle: cell.bin.aisle, side: cell.bin.side, no: cell.bin.rack, legacy: cell.bin.side === null }, vi)
  return vi ? `${rack}, tầng ${cell.tier}, ô ${cell.no}` : `${rack}, tier ${cell.tier}, bin ${cell.no}`
}

const VERB: Record<BinPickMode, [string, string]> = { assign: ['gán', 'assigning'], move: ['chuyển', 'moving'], return: ['nhập lại', 'restocking'] }

/** Câu hiện ở chân khung và dưới nút chọn ô. `null`: ô dùng được, không có gì cần nhắc. */
export function fitMessage(fit: Fit | undefined, cell: Cell, ctx: { sku: BinPickSku | null; mode: BinPickMode; qty: number }, names: Names, vi: boolean): { tone: 'danger' | 'warning' | 'info'; text: string } | null {
  if (!fit) return null
  const { sku, qty } = ctx
  const [vVi, vEn] = VERB[ctx.mode]
  const type = names.category(sku?.categoryCode)
  const n = (value: number | undefined): string => fmt(value ?? 0, vi)
  if (!fit.ok) {
    const danger = (text: string) => ({ tone: 'danger' as const, text })
    switch (fit.why) {
      case 'inactive': return danger(vi ? 'Ô này đã ngừng dùng.' : 'This bin is no longer in use.')
      case 'source': return danger(vi ? 'Hàng đang nằm ở chính ô này. Chọn một ô khác.' : 'The stock is already in this bin. Pick another one.')
      case 'category': return danger(vi ? `Ô này chỉ dành cho ${names.category(fit.category)}. Bạn đang ${vVi} ${type}.` : `This bin is reserved for ${names.category(fit.category)}. You are ${vEn} ${type}.`)
      case 'zone': return danger(vi ? `Khu ${cell.zone?.zoneName ?? ''} không dành cho ${type}.` : `Zone ${cell.zone?.zoneName ?? ''} does not take ${type}.`)
      case 'otherSku': return danger(vi ? `Ô này đang chứa ${fit.sku}. Mỗi ô chỉ để một mã hàng.` : `This bin holds ${fit.sku}. Each bin takes one SKU only.`)
      case 'noCapacity': return danger(vi ? 'Ô này chưa khai sức chứa. Admin cần điền sức chứa trước khi chuyển hàng vào.' : 'This bin has no capacity set. An admin must set it before stock can be moved in.')
      case 'hardFull': return danger(vi ? `Ô còn chỗ cho ${n(fit.room)} sản phẩm, bạn đang chuyển ${n(qty)}. ${type} không được xếp vượt sức chứa.` : `This bin has room for ${n(fit.room)}, you are moving ${n(qty)}. ${type} cannot exceed capacity.`)
      case 'overLimit': return danger(vi ? `Ô nhận thêm tối đa ${n(fit.room)} sản phẩm, đã tính phần vượt 30%. Bạn đang chuyển ${n(qty)}.` : `This bin can take ${n(fit.room)} more at most, including the 30% allowance. You are moving ${n(qty)}.`)
      case 'storageLimit': return danger(vi ? `Khu lưu trữ còn nhận ${n(fit.room)} sản phẩm của mã này. Bạn đang chuyển ${n(qty)}.` : `The storage area can take ${n(fit.room)} more of this SKU. You are moving ${n(qty)}.`)
    }
  }
  const d = cell.bin.designated
  if (fit.tagged) {
    const over = fit.note === 'over' || fit.note === 'overflow' ? fitMessage({ ...fit, tagged: undefined }, cell, ctx, names, vi)?.text : undefined
    return { tone: 'warning', text: [vi ? `Ô này đã gán cho ${fit.tagged}, đang không có hàng. Nên chọn ô khác.` : `This bin is assigned to ${fit.tagged} and holds no stock. Choose another bin if you can.`, over].filter(Boolean).join(' ') }
  }
  switch (fit.note) {
    case 'home': return { tone: 'info', text: vi ? 'Ô này đã gán cho đúng mã này, đang không có hàng.' : 'This bin is already assigned to this SKU and holds no stock.' }
    case 'over': return { tone: 'warning', text: vi ? `Sau khi chuyển, ô có ${n(cell.stock + qty)} sản phẩm, vượt sức chứa ${n(cell.bin.capacity ?? 0)}.` : `After the move this bin holds ${n(cell.stock + qty)}, above its capacity of ${n(cell.bin.capacity ?? 0)}.` }
    case 'overflow': return { tone: 'warning', text: fit.room === 0
      ? (vi ? `Ô đã đầy. Cả ${n(fit.extra)} sản phẩm sẽ vào Khu lưu trữ.` : `This bin is full. All ${n(fit.extra)} items go to the storage area.`)
      : (vi ? `Ô còn chỗ cho ${n(fit.room)} sản phẩm, ${n(fit.extra)} sản phẩm còn lại sẽ vào Khu lưu trữ.` : `This bin has room for ${n(fit.room)}. The other ${n(fit.extra)} go to the storage area.`) }
    case 'otherPlan': return { tone: 'warning', text: vi
      ? `Ô này dự kiến cho ${[names.color(d?.colorCode), d?.size].filter(Boolean).join(', ')}. Bạn đang ${vVi} ${[names.color(sku?.colorCode), sku?.size].filter(Boolean).join(', ')}.`
      : `This bin is planned for ${[names.color(d?.colorCode), d?.size].filter(Boolean).join(', ')}. You are ${vEn} ${[names.color(sku?.colorCode), sku?.size].filter(Boolean).join(', ')}.` }
    case 'sameFull': return { tone: 'warning', text: vi ? 'Ô này đang chứa đúng mã này và đã đầy.' : 'This bin already holds this SKU and is full.' }
    case 'room': return { tone: 'info', text: !Number.isFinite(fit.room ?? 0)
      ? (vi ? 'Ô đang chứa đúng mã này.' : 'This bin already holds this SKU.')
      : (vi ? `Ô đang chứa đúng mã này, còn chỗ cho ${n(fit.room)} sản phẩm.` : `This bin already holds this SKU and has room for ${n(fit.room)} more.`) }
    default: break
  }
  return null
}

export function reasonText(reason: SuggestReason, vi: boolean): string {
  const text: Record<SuggestReason, [string, string]> = {
    sameSku: ['Đang chứa đúng mã này, còn chỗ', 'Holds this SKU, has room'],
    home: ['Đã gán cho mã này, chưa có hàng', 'This SKU, no stock yet'],
    nextSameColor: ['Cạnh ô cùng sản phẩm, cùng màu', 'Next to same product, color'],
    sameRack: ['Cùng kệ với sản phẩm này', 'Same rack as this product'],
    planned: ['Đúng size và màu dự kiến', 'Planned for this size and color'],
    sameType: ['Ô trống cùng loại hàng', 'Empty bin for this type'],
    empty: ['Ô trống', 'Empty bin'],
  }
  return text[reason][vi ? 0 : 1]
}

export function adviceText(advice: SpaceAdvice, type: string, vi: boolean): { title: string; text: string; action: string } {
  const zone = advice.zone?.zoneName ?? ''
  const title = advice.zone ? (vi ? `Khu ${zone} hết ô cho ${type}` : `Zone ${zone} has no bins left for ${type}`) : vi ? `Chưa có khu nào dành cho ${type}` : `No zone takes ${type} yet`
  switch (advice.kind) {
    case 'cells': return { title, action: vi ? 'Thêm ô' : 'Add bins', text: vi
      ? `Tầng ${advice.tier} của kệ ${bayNo(advice.bay)}, bên ${sideName(advice.side, vi)}, lối ${aisleNo(advice.aisle)} còn lắp được ${advice.room} ô.`
      : `Tier ${advice.tier} of rack ${bayNo(advice.bay)}, ${sideName(advice.side, vi)} side, aisle ${aisleNo(advice.aisle)} has room for ${advice.room} more bins.` }
    case 'rack': return { title, action: vi ? 'Thêm kệ' : 'Add rack', text: vi
      ? `Các kệ đã đủ ô. Bên ${sideName(advice.side, vi)}, lối ${aisleNo(advice.aisle)} còn chỗ dựng kệ ${bayNo(advice.bay)}.`
      : `Current racks are complete. ${sideName(advice.side, vi)} side of aisle ${aisleNo(advice.aisle)} has room for rack ${bayNo(advice.bay)}.` }
    case 'aisle': return { title, action: vi ? 'Thêm kệ' : 'Add rack', text: vi ? `Các lối đang dùng đã đủ kệ. Nên mở lối ${aisleNo(advice.aisle)}.` : `Every aisle in use is full. Open aisle ${aisleNo(advice.aisle)} next.` }
    case 'zone': return { title, action: vi ? 'Thêm khu' : 'Add zone', text: advice.zone
      ? (vi ? 'Khu đã đủ 5 lối, mỗi bên 5 kệ. Cần tạo khu mới.' : 'The zone already has 5 aisles with 5 racks a side. Create a new zone.')
      : (vi ? 'Cần tạo khu và kệ cho loại hàng này.' : 'Create a zone and racks for this product type.') }
  }
}
