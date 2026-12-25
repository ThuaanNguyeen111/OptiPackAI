import { cn } from './cn'

export function pickProgressLabel(input: {
  vi: boolean
  pickedCount: number
  lineCount: number
  pickedUnits: number
  totalUnits: number
}): string {
  const units = `${input.pickedUnits}/${input.totalUnits} ${input.vi ? 'món' : 'units'}`
  if (input.lineCount <= 1 || input.pickedCount === input.lineCount) return units
  return input.vi
    ? `${units} · ${input.pickedCount}/${input.lineCount} SKU đủ số`
    : `${units} · ${input.pickedCount}/${input.lineCount} SKUs complete`
}

export function pickListRowClass(input: {
  done: boolean
  selected: boolean
  damaged: boolean
  missing: boolean
}): string {
  return cn(
    'overflow-hidden rounded-lg border',
    input.damaged
      ? 'border-danger/50 bg-danger-soft'
      : input.missing
        ? 'border-warning/60 bg-warning-soft'
        : input.done
          ? 'border-success/40 bg-success-soft'
          : input.selected
            ? 'border-primary/40 bg-primary-soft'
            : 'border-line bg-surface',
    input.selected && 'ring-2 ring-primary ring-offset-1 ring-offset-surface',
  )
}

/** Quét trúng: giữ dấu tích trên món vừa lấy chừng này rồi mới sang món kế. */
export const PICKED_HOLD_MS = 900

/** Dự phòng khi mất kênh đẩy tin (`listenGroupEvents`): vẫn hỏi lại số đã lấy định kỳ. */
export const PICK_LIVE_MS = 15_000

/**
 * Áp số đã lấy theo máy chủ lên danh sách đang hiện. Trả `bumped` là dòng tăng nhiều nhất
 * (để hiện dấu tích), và giữ nguyên mảng cũ khi không đổi gì để khỏi vẽ lại.
 */
export function applyServerPicked<L extends { key: string; qtyPicked: number }>(
  lines: L[],
  server: ReadonlyMap<string, number>,
): { lines: L[]; bumped: { line: L; count: number } | null } {
  let bumped: { line: L; count: number } | null = null
  let changed = false
  const next = lines.map((line) => {
    const picked = server.get(line.key)
    if (picked === undefined || picked === line.qtyPicked) return line
    changed = true
    const updated = { ...line, qtyPicked: picked }
    const count = picked - line.qtyPicked
    if (count > 0 && (!bumped || count > bumped.count)) bumped = { line: updated, count }
    return updated
  })
  return { lines: changed ? next : lines, bumped }
}

/** Phần ô / kế hoạch lấy theo ô của một dòng (máy chủ tính lại sau mỗi lần quét). */
export type ServerBinKeys = 'bin_location_id' | 'bin_code' | 'zone_code' | 'other_bins' | 'oldest_lot' | 'pick_plan' | 'pick_plan_shortfall' | 'picked_bins'

type BinLine = {
  key: string
  bin_location_id: string | null
  bin_code: string
  zone_code: string
  other_bins: unknown[]
  oldest_lot: unknown
  pick_plan: { bin_location_id: string; zone_type: 'pick' | 'reserve'; quantity_on_hand: number }[]
  pick_plan_shortfall: number
  picked_bins: unknown[]
}

/**
 * 21/12/2026 — quét ở app điện thoại làm ô chính hết hàng thì máy chủ đổi ô chính sang ô kế (khu lấy hàng trước,
 * rồi khu dự trữ). Trước đây web chỉ áp SỐ đã lấy (`applyServerPicked`) nên vẫn chỉ ô cũ đã hết. Hàm này áp luôn
 * ô chính + kế hoạch theo ô + các ô khác từ máy chủ. `moved` = các dòng vừa đổi ô chính (để báo "sang ô …").
 * Không đổi gì thì trả lại mảng cũ.
 */
export function applyServerBins<L extends BinLine>(
  lines: L[],
  server: ReadonlyMap<string, Pick<L, ServerBinKeys>>,
): { lines: L[]; moved: { line: L; fromBin: string }[] } {
  const moved: { line: L; fromBin: string }[] = []
  let changed = false
  const next = lines.map((line) => {
    const s = server.get(line.key)
    if (!s) return line
    const same =
      s.bin_location_id === line.bin_location_id &&
      s.bin_code === line.bin_code &&
      s.pick_plan_shortfall === line.pick_plan_shortfall &&
      JSON.stringify(s.pick_plan) === JSON.stringify(line.pick_plan) &&
      JSON.stringify(s.picked_bins) === JSON.stringify(line.picked_bins) &&
      JSON.stringify(s.other_bins) === JSON.stringify(line.other_bins)
    if (same) return line
    changed = true
    const updated: L = {
      ...line,
      bin_location_id: s.bin_location_id,
      bin_code: s.bin_code,
      zone_code: s.zone_code || line.zone_code,
      other_bins: s.other_bins,
      oldest_lot: s.oldest_lot,
      pick_plan: s.pick_plan,
      pick_plan_shortfall: s.pick_plan_shortfall,
      picked_bins: s.picked_bins,
    }
    if (s.bin_location_id && s.bin_location_id !== line.bin_location_id) moved.push({ line: updated, fromBin: line.bin_code })
    return updated
  })
  return { lines: changed ? next : lines, moved }
}
