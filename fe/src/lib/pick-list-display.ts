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
