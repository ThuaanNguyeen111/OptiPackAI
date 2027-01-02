import { allowsOverCapacity, sizeKindForGroup } from './category-size'

/** Sức chứa tối đa một ô lấy hàng (BE `PICK_BIN_MAX_CAPACITY`). */
export const PICK_BIN_MAX_CAPACITY = 30

/** BE `SOFT_OVER_CAPACITY_RATIO` — hàng mềm được xếp vượt sức chứa tới +30% (phải xác nhận). */
export const SOFT_OVER_CAPACITY_RATIO = 0.3

export type BinFillCheck =
  | { kind: 'ok' }
  /** Ô chưa có sức chứa: BE chặn nhập. */
  | { kind: 'no_capacity' }
  /** Hàng mềm vượt sức chứa nhưng trong mức +30%: lưu được sau khi xác nhận. */
  | { kind: 'over_soft'; room: number; max: number }
  /** Hàng mềm vượt quá +30%: BE chặn. */
  | { kind: 'over_limit'; room: number; max: number }
  /** Hàng cứng (giày, dép, túi): BE chặn khi vượt sức chứa. */
  | { kind: 'over_hard'; room: number }

/** Cùng luật `assertBinCapacity` của BE, để báo trước khi bấm lưu. */
export function checkBinFill(input: {
  current: number
  incoming: number
  capacity: number | null
  hard: boolean
}): BinFillCheck {
  const { current, incoming, capacity, hard } = input
  if (incoming <= 0) return { kind: 'ok' }
  if (capacity === null) return { kind: 'no_capacity' }
  if (current + incoming <= capacity) return { kind: 'ok' }
  const room = Math.max(0, capacity - current)
  if (hard) return { kind: 'over_hard', room }
  const max = Math.floor(capacity * (1 + SOFT_OVER_CAPACITY_RATIO))
  if (current + incoming > max) return { kind: 'over_limit', room: Math.max(0, max - current), max }
  return { kind: 'over_soft', room, max }
}

/** Câu báo ngay dưới ô nhập; `null` = không có gì cần báo. */
export function binFillMessage(check: BinFillCheck, capacity: number | null, vi: boolean): string | null {
  switch (check.kind) {
    case 'ok':
      return null
    case 'no_capacity':
      return vi ? 'Ô chưa có sức chứa — Admin điền sức chứa ở Khu & kệ trước.' : 'This bin has no capacity set yet.'
    case 'over_hard':
      return vi
        ? `Vượt sức chứa ${capacity ?? ''}. Hàng cứng không xếp vượt được: chỉ nhập thêm tối đa ${check.room}.`
        : `Over capacity ${capacity ?? ''}. Hard goods cannot exceed it: at most ${check.room} more.`
    case 'over_limit':
      return vi
        ? `Vượt quá mức tối đa ${check.max} (sức chứa +30%): chỉ nhập thêm tối đa ${check.room}.`
        : `Above the ${check.max} limit (capacity +30%): at most ${check.room} more.`
    case 'over_soft':
      return vi
        ? `Vượt sức chứa ${capacity ?? ''} (còn chỗ ${check.room}). Hàng mềm xếp vượt được tới ${check.max}, sẽ hỏi lại khi nhập.`
        : `Over capacity ${capacity ?? ''} (room ${check.room}). Soft goods can go up to ${check.max}; you will be asked to confirm.`
  }
}

type CategoryNode = {
  code: string
  name?: string
  allowOverCapacity?: boolean
  children?: unknown[]
}

function isHardGroup(row: CategoryNode): boolean {
  return row.allowOverCapacity === false || !allowsOverCapacity(sizeKindForGroup({ code: row.code, name: row.name ?? row.code }))
}

/** Mã danh mục cứng: cờ `allowOverCapacity === false`, nhóm GIAY/PHUKIEN (nhãn «Hàng cứng»), và mọi loại con. */
export function hardCategoryCodes(tree: CategoryNode[]): Set<string> {
  const out = new Set<string>()
  const walk = (rows: CategoryNode[], parentHard: boolean) => {
    for (const row of rows) {
      const hard = parentHard || isHardGroup(row)
      if (hard) out.add(row.code)
      if (Array.isArray(row.children)) walk(row.children as CategoryNode[], hard)
    }
  }
  walk(tree, false)
  return out
}

/** Tiền tố danh mục của SKU nội bộ `DEP-008-XANHLA-28` → `DEP`. */
export function skuCategoryCode(sku: string | null | undefined): string {
  const raw = (sku ?? '').trim().toUpperCase()
  if (!raw) return ''
  const dash = raw.indexOf('-')
  return dash === -1 ? raw : raw.slice(0, dash)
}

export function skuIsHardCategory(sku: string | null | undefined, hard: ReadonlySet<string>): boolean {
  const code = skuCategoryCode(sku)
  return code.length > 0 && hard.has(code)
}
