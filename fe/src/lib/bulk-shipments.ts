import { getShipmentByGroup, startShipment } from '../api/shipments.api'
import { quoteShippingGroup, type ShippingServiceQuote } from '../api/shipping.api'
import type { OrderGroup } from '../types/order-groups'
import type { Shipment } from '../types/shipments'
import { formatApiError, getApiErrorCode, isUncertainWrite } from './api'
import { carrierBookingProblems, hasBookingError, humanCarrierError } from './carrier-display'
import { quoteUnavailableText } from './shipping-display'

/** Nhóm báo được giá, sẵn sàng tạo vận đơn. */
export type BulkReady = { group: OrderGroup; quote: ShippingServiceQuote }
export type BulkBlocked = { group: OrderGroup; reason: string }
export type BulkPlan = { ready: BulkReady[]; blocked: BulkBlocked[] }

export type BulkOutcome =
  | { group: OrderGroup; state: 'created'; shipment: Shipment }
  /** Vận đơn đã có trong hệ thống nhưng hãng chưa nhận kiện nào đó: chưa in nhãn được. */
  | { group: OrderGroup; state: 'rejected'; shipment: Shipment; reason: string }
  | { group: OrderGroup; state: 'failed'; reason: string }
  /** Không nhận được trả lời và cũng không tra lại được: có thể đã tạo. */
  | { group: OrderGroup; state: 'unknown'; reason: string }
  /** Chưa chạy tới vì dừng giữa chừng. */
  | { group: OrderGroup; state: 'skipped' }

const QUOTE_CONCURRENCY = 3

async function quoteOne(group: OrderGroup, vi: boolean): Promise<BulkReady | BulkBlocked> {
  try {
    const { quotes, recommended } = await quoteShippingGroup(group.id)
    const usable = quotes.filter((row) => !row.unavailableReason)
    const quote =
      usable.find((row) => row.carrierCode === recommended?.carrierCode && row.serviceCode === recommended.serviceCode) ??
      usable[0]
    if (quote) return { group, quote }
    const reason = quotes.find((row) => row.unavailableReason)?.unavailableReason
    return {
      group,
      reason: reason
        ? quoteUnavailableText(reason, vi)
        : vi ? 'Chưa có hãng nào nhận nhóm này' : 'No carrier accepts this group',
    }
  } catch (err: unknown) {
    return { group, reason: formatApiError(err) }
  }
}

/** Hỏi giá từng nhóm (vài nhóm một lúc), tách nhóm tạo được và nhóm phải để lại. Chỉ đọc, chưa tạo gì. */
export async function planBulkShipments(
  groups: OrderGroup[],
  vi: boolean,
  onProgress: (done: number) => void,
): Promise<BulkPlan> {
  const results: (BulkReady | BulkBlocked)[] = new Array<BulkReady | BulkBlocked>(groups.length)
  let next = 0
  let done = 0
  const worker = async () => {
    while (next < groups.length) {
      const index = next++
      results[index] = await quoteOne(groups[index], vi)
      onProgress(++done)
    }
  }
  await Promise.all(Array.from({ length: Math.min(QUOTE_CONCURRENCY, groups.length) }, worker))
  return {
    ready: results.filter((row): row is BulkReady => 'quote' in row),
    blocked: results.filter((row): row is BulkBlocked => 'reason' in row),
  }
}

function outcomeOf(group: OrderGroup, shipment: Shipment, vi: boolean): BulkOutcome {
  if (!hasBookingError(shipment)) return { group, state: 'created', shipment }
  return {
    group,
    state: 'rejected',
    shipment,
    reason:
      carrierBookingProblems(shipment, vi).join(' · ') ||
      humanCarrierError(shipment.carrierBookingError ?? '') ||
      (vi ? 'Hãng chưa nhận vận đơn' : 'The carrier did not accept the shipment'),
  }
}

async function createOne({ group, quote }: BulkReady, vi: boolean): Promise<BulkOutcome> {
  try {
    // Hỏa tốc: không gửi hãng, máy chủ tự gọi Ahamove (giống tạo từng đơn).
    const choice = group.requiresExpressCarrier
      ? undefined
      : { carrierCode: quote.carrierCode, serviceCode: quote.serviceCode }
    return outcomeOf(group, await startShipment(group.id, undefined, choice), vi)
  } catch (err: unknown) {
    // Có mã lỗi = máy chủ đã trả lời (kể cả 502 vì hãng đang lỗi): chắc chắn chưa tạo, đi tiếp nhóm sau.
    if (getApiErrorCode(err) || !isUncertainWrite(err)) return { group, state: 'failed', reason: formatApiError(err) }
    // Hết giờ chờ không có nghĩa là chưa tạo: hỏi lại máy chủ trước khi kết luận.
    const found = await getShipmentByGroup(group.id).catch(() => null)
    const booked = found && found.status !== 'cancelled' && (found.carrierParcels ?? []).every((p) => p.carrierOrderCode || p.bookingError)
    if (booked) return outcomeOf(group, found, vi)
    return {
      group,
      state: 'unknown',
      reason: vi ? 'Mất kết nối khi đang tạo, có thể vận đơn đã được tạo' : 'Connection lost; the shipment may exist',
    }
  }
}

/**
 * Tạo lần lượt từng nhóm; nhóm lỗi không chặn nhóm sau. Dừng khi người dùng bấm dừng
 * hoặc khi mất kết nối (chạy tiếp thì mọi nhóm sau đều phải chờ hết giờ).
 */
export async function runBulkShipments(
  rows: BulkReady[],
  vi: boolean,
  opts: { onProgress: (done: number) => void; shouldStop: () => boolean },
): Promise<BulkOutcome[]> {
  const out: BulkOutcome[] = []
  let halted = false
  for (const row of rows) {
    if (halted || opts.shouldStop()) {
      out.push({ group: row.group, state: 'skipped' })
      continue
    }
    const outcome = await createOne(row, vi)
    out.push(outcome)
    halted = outcome.state === 'unknown'
    opts.onProgress(out.length)
  }
  return out
}

/** Gom theo hãng + dịch vụ để hiện ở hộp xác nhận. */
export function summarizeBulk(ready: BulkReady[]): { key: string; label: string; count: number; costVnd: number }[] {
  const byService = new Map<string, { key: string; label: string; count: number; costVnd: number }>()
  for (const { quote } of ready) {
    const key = `${quote.carrierCode}|${quote.serviceCode}`
    const row = byService.get(key) ?? { key, label: `${quote.carrierName} · ${quote.serviceName}`, count: 0, costVnd: 0 }
    row.count += 1
    row.costVnd += quote.totalCostVnd
    byService.set(key, row)
  }
  return [...byService.values()]
}
