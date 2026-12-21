import type { OldestLot, OtherBin, PickPlanStep } from '../types/warehouse-admin'

/** Phần dòng lấy hàng cần để chia số theo ô (21/12/2026). */
export type PickPlanLine = {
  bin_location_id: string | null
  bin_code: string
  zone_code: string
  oldest_lot: OldestLot | null
  other_bins: OtherBin[]
  pick_plan: PickPlanStep[]
  pick_plan_shortfall: number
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
  const kept = { ...line, pick_plan: plan, other_bins: others }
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
