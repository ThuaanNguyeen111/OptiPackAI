import type { DashboardSummary, OrdersByDay } from '../api/dashboard.api'
import type { Operations } from '../api/operations.api'
import { materialTotals, perWorkDay, timeStages, type TimeStage } from './operations'
import { contributions, feeParts, issuesPer100, mergeCarriers, packagingParts, shipmentsOf, shippedInOrders, sumOf, type Contribution } from './report-operations'

/** Số đang xem và số của khoảng ngày trước; `before` null khi không so hoặc khoảng trước chưa có số đó. */
export type Figure = { now: number | null; before: number | null }

export type ReportSource = {
  orders: OrdersByDay
  summary: DashboardSummary
  ops: Operations
  /** Khoảng ngày liền trước, cùng độ dài. null khi xem "Tất cả" hoặc chưa tải được. */
  before: { summary: DashboardSummary; ops: Operations } | null
}

export type ReportModel = ReturnType<typeof reportModel>

const over = (value: number, by: number): number | null => (by ? value / by : null)

/** Mọi con số của trang, tính một lần. Tổng tiền lấy đúng số của khung "Tổng chi phí xử lý đơn" ở Tổng quan. */
export function reportModel({ orders, summary, ops, before }: ReportSource, unnamedCarrier: string) {
  const pair = (read: (source: { summary: DashboardSummary; ops: Operations }) => number | null): Figure => ({
    now: read({ summary, ops }), before: before ? read(before) : null,
  })
  const inOrders = shippedInOrders(ops)
  const time = timeStages(ops.completion)
  const oldTime = before ? timeStages(before.ops.completion) : null
  const stages: { key: TimeStage['key']; hours: Figure }[] = (time?.stages ?? []).map((stage) => ({
    key: stage.key, hours: { now: stage.hours, before: oldTime?.stages.find((old) => old.key === stage.key)?.hours ?? null },
  }))
  const shipments = pair((x) => x.summary.delivery.shipmentsCreated)
  const carriers = ops.shipping ? mergeCarriers(ops.shipping.byCarrier) : null
  const oldCarriers = before?.ops.shipping ? mergeCarriers(before.ops.shipping.byCarrier) : null
  const costs = summary.costs
  // Khoảng trước không gửi hoặc không đóng đơn nào thì không có gì để so, chỉ nói gồm những gì.
  const compareFee = Boolean(oldCarriers && shipmentsOf(oldCarriers))
  const comparePackaging = Boolean(before && before.summary.costs.ordersPacked)
  const feeRows: Contribution[] = carriers ? contributions(feeParts(carriers, unnamedCarrier), compareFee ? feeParts(oldCarriers ?? [], unnamedCarrier) : null) : []
  const packagingRows: Contribution[] = contributions(
    packagingParts(ops.materials, costs.ordersPacked),
    comparePackaging && before ? packagingParts(before.ops.materials, before.summary.costs.ordersPacked) : null,
  )
  return {
    compared: before !== null,
    inOrders,
    flow: {
      received: { now: orders.total.ordersReceived, before: before ? orders.previous.ordersReceived : null },
      packed: pair((x) => x.summary.costs.ordersPacked),
      shipped: inOrders ? pair((x) => x.summary.costs.ordersShipped) : shipments,
      delivered: { now: orders.total.ordersDelivered, before: before ? orders.previous.ordersDelivered : null },
    } satisfies Record<string, Figure>,
    canceled: { now: orders.total.whereNow.canceled, before: before ? orders.previous.whereNow.canceled : null } satisfies Figure,
    finished: {
      now: over(orders.total.progress.delivered, orders.total.ordersReceived),
      before: before ? over(orders.previous.progress.delivered, orders.previous.ordersReceived) : null,
    } satisfies Figure,
    lead: { now: time?.total ?? null, before: oldTime?.total ?? null } satisfies Figure,
    leadOrders: ops.completion?.orders ?? 0,
    stages,
    express: pair((x) => over(x.summary.express.onTime, x.summary.express.onTime + x.summary.express.late)),
    shipments,
    ordersShipped: pair((x) => x.summary.costs.ordersShipped),
    delivered: pair((x) => x.summary.delivery.shipmentsDelivered),
    firstTry: pair((x) => x.summary.delivery.firstAttemptSuccessRate),
    deliveryHours: pair((x) => x.summary.delivery.avgDeliveryHours),
    cameBack: pair((x) => x.summary.delivery.returnedToWarehouse),
    fee: pair((x) => x.summary.costs.shippingCostVnd),
    feeEach: pair((x) => over(x.summary.costs.shippingCostVnd, x.summary.delivery.shipmentsCreated)),
    carriers, oldCarriers, feeRows, compareFee,
    packaging: pair((x) => x.summary.costs.packagingCostVnd),
    ordersPacked: pair((x) => x.summary.costs.ordersPacked),
    packagingEach: pair((x) => over(x.summary.costs.packagingCostVnd, x.summary.costs.ordersPacked)),
    packagingRows, comparePackaging,
    materials: materialTotals(ops.materials),
    oldMaterials: before ? materialTotals(before.ops.materials) : null,
    reuse: pair((x) => { const sum = materialTotals(x.ops.materials); return over(sum.reused, sum.used) }),
    units: pair((x) => sumOf(x.ops.staff, (row) => row.units)),
    unitsEach: pair((x) => perWorkDay(x.ops.staff).units),
    parcels: pair((x) => x.ops.packing.parcels),
    parcelsEach: pair((x) => perWorkDay(x.ops.staff).parcels),
    packDays: sumOf(ops.staff, (row) => (row.id ? row.packDays : 0)),
    namedParcels: sumOf(ops.staff, (row) => (row.id ? row.parcels : 0)),
    pickMinutes: pair((x) => x.ops.pickMinutes),
    packMinutes: pair((x) => x.ops.packMinutes),
    followed: pair((x) => over(x.ops.packing.followed, x.ops.packing.plans)),
    issues: pair((x) => issuesPer100(x.ops)),
    scan: pair((x) => x.ops.packing.scanRate),
    photo: pair((x) => x.ops.packing.sealPhotoRate),
  }
}
