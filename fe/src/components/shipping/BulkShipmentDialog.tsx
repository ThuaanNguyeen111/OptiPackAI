import { useEffect, useRef, useState } from 'react'
import { Printer, Truck } from 'lucide-react'
import { listPickupShifts } from '../../api/shipments.api'
import {
  planBulkShipments,
  runBulkShipments,
  summarizeBulk,
  type BulkBlocked,
  type BulkOutcome,
  type BulkPlan,
} from '../../lib/bulk-shipments'
import { shiftLabel } from '../../lib/pickup-schedule'
import type { OrderGroup } from '../../types/order-groups'
import type { Shipment } from '../../types/shipments'
import { displayRef } from '../../utils/displayRef'
import { formatCurrency } from '../../utils/format'
import { Alert } from '../ui/Alert'
import { Button } from '../ui/Button'
import { Modal } from '../ui/Modal'
import { Spinner } from '../ui/Spinner'

type Row = { group: OrderGroup; reason: string; shipment?: Shipment }

function GroupList({ title, rows, action }: { title: string; rows: Row[]; action?: (row: Row) => React.ReactNode }) {
  if (rows.length === 0) return null
  return (
    <section>
      <h4 className="text-sm font-bold text-ink">{title}</h4>
      <ul className="mt-1.5 max-h-52 divide-y divide-line overflow-y-auto rounded-lg border border-line">
        {rows.map((row) => (
          <li key={row.group.id} className="flex items-start justify-between gap-3 px-3 py-2">
            <div className="min-w-0">
              <p className="truncate text-xs text-ink">
                <span className="font-mono font-bold">{displayRef(row.group.groupCode)}</span>
                {row.group.recipientNames.length > 0 ? ` · ${row.group.recipientNames.join(', ')}` : ''}
              </p>
              <p className="text-xs text-ink-muted">{row.reason}</p>
            </div>
            {action?.(row)}
          </li>
        ))}
      </ul>
    </section>
  )
}

/**
 * Tạo vận đơn cho nhiều nhóm: hỏi giá trước, người dùng xác nhận một lần, rồi tạo lần lượt.
 * Mỗi nhóm vẫn là một vận đơn riêng; nhóm có vấn đề được để lại kèm lý do.
 * Mount lại (đổi `key`) cho mỗi lượt.
 */
export function BulkShipmentDialog({
  groups,
  precheck,
  vi,
  onFinished,
  onPrint,
  onOpenShipment,
  onClose,
}: {
  groups: OrderGroup[]
  /** Lý do không tạo được mà màn hình đã biết sẵn (chưa có cân nặng…); null = hỏi hãng. */
  precheck: (group: OrderGroup) => string | null
  vi: boolean
  /** Chạy xong (kể cả dừng giữa chừng), kèm các nhóm in nhãn được: tải lại hàng đợi, nhớ nhãn chưa in. */
  onFinished: (printableGroupIds: string[]) => void
  onPrint: (groupIds: string[]) => void
  onOpenShipment: (shipment: Shipment) => void
  onClose: () => void
}) {
  const [plan, setPlan] = useState<BulkPlan | null>(null)
  const [shift, setShift] = useState<string | null>(null)
  const [progress, setProgress] = useState(0)
  const [running, setRunning] = useState(false)
  const [stopping, setStopping] = useState(false)
  const [outcomes, setOutcomes] = useState<BulkOutcome[] | null>(null)
  const stopRef = useRef(false)

  // Hỏi giá đúng một lần khi mở: danh sách nhóm đã chốt lúc bấm nút.
  useEffect(() => {
    let cancelled = false
    const known: BulkBlocked[] = []
    const askable: OrderGroup[] = []
    for (const group of groups) {
      const reason = precheck(group)
      if (reason) known.push({ group, reason })
      else askable.push(group)
    }
    void planBulkShipments(askable, vi, (done) => {
      if (!cancelled) setProgress(done)
    }).then(async (next) => {
      if (cancelled) return
      const carrier = next.ready.find((row) => !row.group.requiresExpressCarrier && row.quote.isLive)?.quote.carrierCode
      const shifts = carrier ? await listPickupShifts(carrier).catch(() => []) : []
      if (cancelled) return
      setShift(shifts[0] ? shiftLabel(shifts[0]) : null)
      setPlan({ ready: next.ready, blocked: [...known, ...next.blocked] })
      setProgress(0)
    })
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const create = async () => {
    if (!plan || running) return
    setRunning(true)
    const result = await runBulkShipments(plan.ready, vi, {
      onProgress: setProgress,
      shouldStop: () => stopRef.current,
    })
    setOutcomes(result)
    setRunning(false)
    onFinished(result.flatMap((row) => (row.state === 'created' ? [row.group.id] : [])))
  }

  const closeButton = (
    <Button variant="secondary" onClick={onClose}>
      {vi ? 'Đóng' : 'Close'}
    </Button>
  )
  const shell = { open: true, onClose, icon: <Truck className="text-primary" />, closeLabel: vi ? 'Đóng' : 'Close' }

  if (!plan) {
    return (
      <Modal {...shell} title={vi ? 'Đang hỏi giá vận chuyển' : 'Getting shipping quotes'} footer={closeButton}>
        <p className="flex items-center gap-2 text-sm text-ink-muted" role="status">
          <Spinner label="" />
          {vi ? `Đã hỏi ${String(progress)}/${String(groups.length)} nhóm` : `Quoted ${String(progress)}/${String(groups.length)} groups`}
        </p>
      </Modal>
    )
  }

  if (running) {
    return (
      <Modal
        {...shell}
        busy
        title={vi ? 'Đang tạo vận đơn' : 'Creating shipments'}
        footer={
          <Button
            variant="secondary"
            disabled={stopping}
            onClick={() => {
              stopRef.current = true
              setStopping(true)
            }}
          >
            {stopping ? (vi ? 'Đang dừng…' : 'Stopping…') : vi ? 'Dừng lại' : 'Stop'}
          </Button>
        }
      >
        <p className="flex items-center gap-2 text-sm text-ink" role="status">
          <Spinner label="" />
          {vi ? `Đã xong ${String(progress)}/${String(plan.ready.length)} nhóm` : `${String(progress)}/${String(plan.ready.length)} groups done`}
        </p>
        <p className="mt-2 text-xs text-ink-muted">
          {vi ? 'Đừng đóng trang này cho tới khi chạy xong.' : 'Keep this page open until it finishes.'}
        </p>
      </Modal>
    )
  }

  if (outcomes) {
    const created = outcomes.filter((row) => row.state === 'created')
    const rejected = outcomes.filter((row) => row.state === 'rejected')
    const unknown = outcomes.filter((row) => row.state === 'unknown')
    const left: Row[] = [
      ...outcomes.flatMap((row): Row[] =>
        row.state === 'failed'
          ? [{ group: row.group, reason: row.reason }]
          : row.state === 'skipped'
            ? [{ group: row.group, reason: vi ? 'Chưa chạy tới' : 'Not reached' }]
            : [],
      ),
      ...plan.blocked,
    ]
    return (
      <Modal
        {...shell}
        title={vi ? `Đã tạo ${String(created.length)} vận đơn` : `${String(created.length)} shipments created`}
        footer={
          <>
            {closeButton}
            {created.length > 0 ? (
              <Button data-autofocus icon={<Printer aria-hidden />} onClick={() => onPrint(created.map((row) => row.group.id))}>
                {vi ? `In nhãn ${String(created.length)} vận đơn` : `Print ${String(created.length)} labels`}
              </Button>
            ) : null}
          </>
        }
      >
        <div className="space-y-4">
          {created.length > 0 ? (
            <p className="text-sm text-ink-muted">
              {vi ? 'Nhãn in chung một file, theo thứ tự hàng đợi.' : 'Labels print in one file, in queue order.'}
            </p>
          ) : null}
          <GroupList
            title={vi ? `Đã tạo nhưng hãng chưa nhận (${String(rejected.length)})` : `Created, not accepted by the carrier (${String(rejected.length)})`}
            rows={rejected}
            action={(row) =>
              row.shipment ? (
                <Button
                  size="sm"
                  variant="secondary"
                  className="shrink-0 whitespace-nowrap"
                  onClick={() => {
                    if (row.shipment) onOpenShipment(row.shipment)
                  }}
                >
                  {vi ? 'Mở để sửa' : 'Open'}
                </Button>
              ) : null
            }
          />
          <GroupList
            title={vi ? `Cần kiểm tra lại (${String(unknown.length)})` : `Check again (${String(unknown.length)})`}
            rows={unknown}
          />
          <GroupList title={vi ? `Để lại, chưa tạo (${String(left.length)})` : `Left for later (${String(left.length)})`} rows={left} />
        </div>
      </Modal>
    )
  }

  const services = summarizeBulk(plan.ready)
  const total = services.reduce((sum, row) => sum + row.costVnd, 0)
  const express = plan.ready.filter((row) => row.group.requiresExpressCarrier).length
  const assumed = plan.ready.filter((row) => row.quote.assumptions.length > 0).length
  const count = plan.ready.length
  return (
    <Modal
      {...shell}
      title={
        count > 0
          ? vi ? `Tạo ${String(count)} vận đơn?` : `Create ${String(count)} shipments?`
          : vi ? 'Chưa tạo được vận đơn nào' : 'No shipment can be created'
      }
      footer={
        count > 0 ? (
          <>
            <Button variant="secondary" onClick={onClose}>
              {vi ? 'Hủy' : 'Cancel'}
            </Button>
            <Button data-autofocus onClick={() => void create()}>
              {vi ? `Tạo ${String(count)} vận đơn` : `Create ${String(count)} shipments`}
            </Button>
          </>
        ) : (
          closeButton
        )
      }
    >
      <div className="space-y-4">
        {count > 0 ? (
          <dl className="space-y-1.5 rounded-lg border border-line bg-surface-alt p-3.5 text-sm">
            {services.map((row) => (
              <div key={row.key} className="flex justify-between gap-3">
                <dt className="text-ink-muted">{`${row.label} × ${String(row.count)}`}</dt>
                <dd className="tabular-nums text-ink">{formatCurrency(row.costVnd)}</dd>
              </div>
            ))}
            <div className="flex justify-between gap-3 border-t border-line pt-1.5">
              <dt className="font-bold text-ink">{vi ? 'Tổng phí hãng (ước tính)' : 'Total carrier fee (estimate)'}</dt>
              <dd className="font-bold tabular-nums text-ink">{formatCurrency(total)}</dd>
            </div>
            {shift ? (
              <div className="flex justify-between gap-3">
                <dt className="text-ink-muted">{vi ? 'Ca lấy hàng' : 'Pickup'}</dt>
                <dd className="text-right text-ink">{shift}</dd>
              </div>
            ) : null}
          </dl>
        ) : null}
        {express > 0 ? (
          <Alert
            tone="warning"
            title={vi ? `${String(express)} đơn hỏa tốc: Ahamove tới lấy ngay sau khi tạo` : `${String(express)} express: Ahamove comes right after booking`}
          />
        ) : null}
        {assumed > 0 ? (
          <p className="text-xs text-ink-muted">
            {vi
              ? `${String(assumed)} nhóm bị sàn che địa chỉ, hệ thống tự điền phần thiếu.`
              : `${String(assumed)} groups have masked addresses; missing parts were filled in.`}
          </p>
        ) : null}
        <GroupList
          title={vi ? `Để lại, chưa tạo (${String(plan.blocked.length)})` : `Left for later (${String(plan.blocked.length)})`}
          rows={plan.blocked}
        />
      </div>
    </Modal>
  )
}
