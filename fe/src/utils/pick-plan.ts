import { binDisplayCode, STORAGE_BIN_CODE } from '../lib/bin-occupancy'
import { parseBinPlace } from '../lib/shelf-map'
import type { OldestLot, OtherBin, PickedBin, PickPlanStep } from '../types/warehouse-admin'

/** Phần dòng lấy hàng cần để chia số theo ô (21/12/2026). */
export type PickPlanLine = {
  bin_location_id: string | null
  bin_code: string
  zone_code: string
  oldest_lot: OldestLot | null
  other_bins: OtherBin[]
  pick_plan: PickPlanStep[]
  pick_plan_shortfall: number
  picked_bins: PickedBin[]
}

export type MovedToBin = {
  bin_code: string
  zone_type: 'pick' | 'reserve'
  quantity_on_hand: number
}

/** Mã khu = đoạn đầu của mã ô (KA-D1-P02-T01-1 → KA). */
function zoneOfBinCode(binCode: string, fallback: string): string {
  const head = binCode.split('-')[0]
  return head && head !== binCode ? head : fallback
}

/** Ghi thêm lượt lấy vừa xong: ô đã lấy trước đó thì cộng số, giữ nguyên tồn lúc đầu. */
function addPickedBin(line: PickPlanLine, binId: string, taken: number, remainingStock: number): PickedBin[] {
  if (taken <= 0) return line.picked_bins
  if (line.picked_bins.some((bin) => bin.bin_location_id === binId)) {
    return line.picked_bins.map((bin) =>
      bin.bin_location_id === binId ? { ...bin, quantity: bin.quantity + taken, stock_after: remainingStock } : bin,
    )
  }
  const code =
    line.bin_location_id === binId
      ? line.bin_code
      : ([...line.pick_plan, ...line.other_bins].find((bin) => bin.bin_location_id === binId)?.bin_code ?? '')
  return [
    ...line.picked_bins,
    { bin_location_id: binId, bin_code: code, quantity: taken, stock_before: remainingStock + taken, stock_after: remainingStock },
  ]
}

/** Ô mà lượt lấy vừa rồi đã trừ: ô có số đã lấy tăng thêm. Máy chủ không cho biết thì là ô chính trước khi lấy. */
export function lastPickedBin(before: PickPlanLine, now: PickPlanLine): string {
  const taken = (bin: PickedBin): number =>
    bin.quantity - (before.picked_bins.find((row) => row.bin_location_id === bin.bin_location_id)?.quantity ?? 0)
  return now.picked_bins.findLast((bin) => taken(bin) > 0)?.bin_code || before.bin_code
}

/**
 * Món đã lấy đủ thì mọi chỗ hiện ô ĐÃ lấy. Lấy cạn một ô xong, máy chủ trả `bin_code` là nơi còn hàng (thường là Khu
 * lưu trữ); hiện mã đó thì sai nơi đã lấy và trang mất luôn hình kệ. Lấy ở nhiều ô thì ưu tiên ô có trên kệ.
 */
export function atPickedBin<T extends PickPlanLine & { quantity: number; qtyPicked: number; zone_code: string }>(line: T): T {
  if (line.qtyPicked < line.quantity || line.picked_bins.length === 0) return line
  const bin = line.picked_bins.findLast((row) => parseBinPlace(row.bin_code)) ?? line.picked_bins.at(-1)!
  if (bin.bin_code === line.bin_code) return line
  return { ...heldBinLine(line, line, bin.bin_code), zone_code: parseBinPlace(bin.bin_code)?.zone ?? '' }
}

/**
 * Trong giờ giữ dấu tích, dòng tồn và số lô phải cùng của ô vừa lấy, không phải ô kế. Thường là chính dòng trước khi
 * lấy; lấy ở ô phụ thì đổi sang tồn và lô của ô phụ đó.
 */
export function heldBinLine<T extends PickPlanLine>(before: T, now: PickPlanLine, binCode: string): T {
  if (binCode === before.bin_code) return before
  const picked = now.picked_bins.find((bin) => bin.bin_code === binCode)
  if (!picked) return before
  const id = picked.bin_location_id
  return {
    ...before,
    bin_location_id: id,
    bin_code: binCode,
    oldest_lot: before.other_bins.find((bin) => bin.bin_location_id === id)?.oldest_lot ?? null,
    pick_plan: before.pick_plan.filter((step) => step.bin_location_id !== id),
    picked_bins: [...before.picked_bins.filter((bin) => bin.bin_location_id !== id), picked],
  }
}

export type BinStockChange = { key: string; binCode: string; before: number; after: number }

/**
 * 23/12/2026 — tồn ô trước khi lấy → sau khi lấy. Ô đã lấy: số thật từ lượt quét. Ô đang đứng lấy: tồn hiện tại
 * trừ số sắp lấy ở ô đó (VD ô có 30, cần 1 → 30 → 29). Ô đã lấy dở thì vẫn giữ tồn lúc chưa lấy cái nào.
 */
export function binStockChanges(line: PickPlanLine): BinStockChange[] {
  const rows = line.picked_bins.map((bin) => ({
    key: bin.bin_location_id,
    binCode: binDisplayCode(bin.bin_code),
    before: bin.stock_before,
    after: bin.stock_after,
  }))
  const step = line.pick_plan.find((row) => row.bin_location_id === line.bin_location_id)
  if (!step) return rows
  const after = Math.max(0, step.quantity_on_hand - step.quantity)
  const started = rows.find((row) => row.key === step.bin_location_id)
  if (started) return rows.map((row) => (row === started ? { ...row, after } : row))
  return [...rows, { key: step.bin_location_id, binCode: binDisplayCode(step.bin_code), before: step.quantity_on_hand, after }]
}

/**
 * 23/12/2026 — chỉ khi ô đang lấy KHÔNG đủ số còn cần: tồn khu lưu trữ + các ô kệ khác còn hàng.
 * Ô đủ cho đơn → null (không hiện). VD cần 25, ô có 20, khu lưu trữ 200 → { storage: 200, others: [] }.
 */
export function extraStockWhenShort(
  line: PickPlanLine,
): { storage: number | null; others: { binCode: string; quantity: number }[] } | null {
  const need = line.pick_plan.reduce((sum, step) => sum + step.quantity, 0) + line.pick_plan_shortfall
  if (need <= 0) return null
  const here = line.pick_plan.find((step) => step.bin_location_id === line.bin_location_id)
  if (here && here.quantity >= need) return null
  const reserveIds = new Set(line.pick_plan.filter((step) => step.zone_type === 'reserve').map((step) => step.bin_location_id))
  const isReserve = (bin: OtherBin) =>
    bin.zone_type === 'reserve' || bin.bin_code.toUpperCase() === STORAGE_BIN_CODE || reserveIds.has(bin.bin_location_id)
  // Đang đứng lấy ngay ở khu lưu trữ thì số của khu này đã hiện ở dòng tồn trước / sau.
  const atStorage =
    here?.zone_type === 'reserve' || line.bin_code.toUpperCase() === STORAGE_BIN_CODE
  return {
    storage: atStorage ? null : line.other_bins.filter(isReserve).reduce((sum, bin) => sum + bin.quantity_on_hand, 0),
    others: line.other_bins
      .filter((bin) => !isReserve(bin) && bin.quantity_on_hand > 0)
      .map((bin) => ({ binCode: bin.bin_code, quantity: bin.quantity_on_hand })),
  }
}

/**
 * 21/12/2026 — sau một lần quét đã trừ `taken` cái ở ô `binId` (ô còn `remainingStock`):
 * trừ số đó khỏi kế hoạch lấy theo ô; ô chính vừa hết hàng thì ô chính chuyển sang ô kế
 * còn hàng (khu lấy hàng trước, rồi khu dự trữ). `movedTo` khác null khi ô chính đã đổi.
 */
export function applyPickToLine<T extends PickPlanLine>(
  line: T,
  binId: string,
  taken: number,
  remainingStock: number,
): { line: T; movedTo: MovedToBin | null } {
  const plan = line.pick_plan.flatMap((step) => {
    if (step.bin_location_id !== binId) return [step]
    const left = step.quantity - taken
    return left > 0 && remainingStock > 0
      ? [{ ...step, quantity: left, quantity_on_hand: remainingStock }]
      : []
  })
  const others = line.other_bins.flatMap((bin) => {
    if (bin.bin_location_id !== binId) return [bin]
    return remainingStock > 0 ? [{ ...bin, quantity_on_hand: remainingStock }] : []
  })
  const kept = {
    ...line,
    pick_plan: plan,
    other_bins: others,
    picked_bins: addPickedBin(line, binId, taken, remainingStock),
  }
  if (remainingStock > 0 || line.bin_location_id !== binId) return { line: kept, movedTo: null }

  const nextStep = plan[0]
  const nextOther = nextStep
    ? others.find((bin) => bin.bin_location_id === nextStep.bin_location_id)
    : others.find((bin) => bin.quantity_on_hand > 0)
  const nextId = nextStep?.bin_location_id ?? nextOther?.bin_location_id
  const nextCode = nextStep?.bin_code ?? nextOther?.bin_code
  if (!nextId || !nextCode) return { line: kept, movedTo: null }
  return {
    line: {
      ...kept,
      bin_location_id: nextId,
      bin_code: nextCode,
      zone_code: zoneOfBinCode(nextCode, line.zone_code),
      oldest_lot: nextOther?.oldest_lot ?? null,
      other_bins: others.filter((bin) => bin.bin_location_id !== nextId),
    },
    movedTo: {
      bin_code: nextCode,
      zone_type: nextStep?.zone_type ?? 'pick',
      quantity_on_hand: nextStep?.quantity_on_hand ?? nextOther?.quantity_on_hand ?? 0,
    },
  }
}

/** "KA-D1-P02-T01-1: 20 · KR-D1-P01-T01-1 (dự trữ): 5". */
export function formatPickPlan(plan: PickPlanStep[], vi: boolean): string {
  return plan
    .map((step) => {
      const zone = step.zone_type === 'reserve' ? (vi ? ' (dự trữ)' : ' (reserve)') : ''
      return `${step.bin_code}${zone}: ${String(step.quantity)}`
    })
    .join(' · ')
}

/** Câu báo sau khi ô không đủ số cần lấy. */
export function partialPickMessage(
  input: { emptiedBin: string; taken: number; shortBy: number; movedTo: MovedToBin | null },
  vi: boolean,
): string {
  const { emptiedBin, taken, shortBy, movedTo } = input
  if (movedTo) {
    const zone = movedTo.zone_type === 'reserve' ? (vi ? ' (khu dự trữ)' : ' (reserve zone)') : ''
    return vi
      ? `Ô ${emptiedBin} chỉ còn ${String(taken)} cái — đã trừ hết. Còn ${String(shortBy)} cái: sang ô ${movedTo.bin_code}${zone} rồi quét tiếp.`
      : `Bin ${emptiedBin} only had ${String(taken)} — all taken. ${String(shortBy)} more: go to bin ${movedTo.bin_code}${zone} and scan again.`
  }
  return vi
    ? `Ô ${emptiedBin} chỉ còn ${String(taken)} cái — đã trừ hết. Còn thiếu ${String(shortBy)} cái mà kho không còn ô nào có hàng: hãy báo thiếu hàng.`
    : `Bin ${emptiedBin} only had ${String(taken)} — all taken. ${String(shortBy)} still missing and no other bin has stock: report the shortage.`
}
