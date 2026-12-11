import { useEffect, useState } from 'react'
import { splitOrderFromGroup } from '../../api/order-groups.api'
import { Alert } from '../../components/ui/Alert'
import { Button } from '../../components/ui/Button'
import { Textarea } from '../../components/ui/Input'
import { Select } from '../../components/ui/Select'
import { Spinner } from '../../components/ui/Spinner'
import { StatusBadge } from '../../components/ui/StatusBadge'
import { formatApiError } from '../../lib/api'
import { displayRef } from '../../utils/displayRef'
import { canRegroup, type OrderGroup } from '../../types/order-groups'

type GroupOpsPanelProps = {
  detail: OrderGroup
  vi: boolean
  canRegroup: boolean
  onChanged: () => Promise<void>
  onOpenGroup?: (groupId: string) => void
}

export function GroupOpsPanel({
  detail,
  vi,
  canRegroup: canRegroupGroups,
  onChanged,
  onOpenGroup,
}: GroupOpsPanelProps) {
  const [splitNote, setSplitNote] = useState('')
  const [splitOrderId, setSplitOrderId] = useState('')
  const [splitCreated, setSplitCreated] = useState<OrderGroup | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const clear = window.setTimeout(() => {
      setSplitCreated(null)
      setSplitOrderId('')
      setSplitNote('')
      setError(null)
    }, 0)
    return () => window.clearTimeout(clear)
  }, [detail.id])

  const locale = vi ? 'vi' : 'en'
  const regroupOpen = canRegroupGroups && canRegroup(detail.fulfillmentStatus)
  const splitLen = splitNote.trim().length
  const splitNoteError =
    splitLen > 0 && splitLen < 3
      ? vi
        ? 'Cần ít nhất 3 ký tự.'
        : 'At least 3 characters.'
      : splitLen > 300
        ? vi
          ? 'Tối đa 300 ký tự.'
          : 'At most 300 characters.'
        : undefined

  if (detail.orders.length === 0) return null

  return (
    <div className="space-y-3">
      <section className="rounded-lg border border-line p-3">
        <p className="text-sm font-semibold">{vi ? 'Đơn trong nhóm' : 'Orders in this group'}</p>
        {splitCreated ? (
          <div className="mt-2 flex flex-wrap items-center gap-2 rounded-md border border-line bg-surface-alt px-2 py-1.5 text-xs">
            <span>
              {vi ? 'Đã tách — nhóm mới' : 'Split — new group'}{' '}
              <span className="font-mono">{displayRef(splitCreated.groupCode)}</span>
            </span>
            {onOpenGroup ? (
              <Button variant="secondary" size="sm" onClick={() => onOpenGroup(splitCreated.id)}>
                {vi ? 'Mở nhóm mới' : 'Open new group'}
              </Button>
            ) : null}
          </div>
        ) : null}
        <ul className="mt-2 space-y-3">
          {detail.orders.map((order, index) => (
            <li key={order.id} className="text-xs">
              <p className="flex flex-wrap items-center gap-1.5 font-medium">
                {vi ? 'Đơn' : 'Order'} {index + 1}
                <StatusBadge domain="order" status={order.status} locale={locale} />
              </p>
              <p className="text-ink-muted">
                {order.recipientName || '—'} · {order.recipientPhone || '—'} · {order.recipientCity || '—'}
              </p>
              {order.items.length > 0 ? (
                <p className="break-all font-mono text-ink-subtle">
                  {order.items.map((line) => `${line.sku}×${line.quantity}`).join(', ')}
                </p>
              ) : null}
            </li>
          ))}
        </ul>
        {regroupOpen && detail.orders.length > 1 ? (
          <div className="mt-3 min-w-0 space-y-2 border-t border-line pt-3">
            <p className="text-sm font-medium">{vi ? 'Tách một đơn khỏi nhóm' : 'Split one order out'}</p>
            <p className="text-xs text-ink-muted">
              {vi
                ? 'Đơn được tách thành nhóm riêng, giữ nguyên SKU. Cần lý do để ghi lịch sử.'
                : 'The order becomes its own group with the same SKUs. A reason is stored on the history.'}
            </p>
            <Select
              controlSize="sm"
              wrapperClassName="min-w-0"
              label={vi ? 'Đơn cần tách' : 'Order to split'}
              placeholder={vi ? 'Chọn đơn…' : 'Choose an order…'}
              value={splitOrderId}
              onChange={setSplitOrderId}
              options={detail.orders.map((order, index) => ({
                value: order.id,
                label: `${vi ? 'Đơn' : 'Order'} ${String(index + 1)} · ${order.recipientName || '—'}`,
              }))}
            />
            <Textarea
              rows={3}
              label={vi ? 'Lý do tách' : 'Split reason'}
              hint={vi ? '3–300 ký tự' : '3–300 characters'}
              error={splitNoteError}
              value={splitNote}
              maxLength={300}
              onChange={(event) => setSplitNote(event.target.value)}
            />
            <Button
              variant="secondary"
              size="sm"
              disabled={busy || !splitOrderId || splitLen < 3 || splitLen > 300}
              onClick={() => {
                void (async () => {
                  setBusy(true)
                  setError(null)
                  try {
                    const res = await splitOrderFromGroup(detail.id, splitOrderId, {
                      expected_version: detail.version,
                      note: splitNote,
                    })
                    setSplitNote('')
                    setSplitOrderId('')
                    setSplitCreated(res.newGroup)
                    await onChanged()
                  } catch (err: unknown) {
                    setError(formatApiError(err))
                  } finally {
                    setBusy(false)
                  }
                })()
              }}
            >
              {vi ? 'Tách khỏi nhóm này' : 'Split from this group'}
            </Button>
          </div>
        ) : null}
      </section>

      {error ? <Alert tone="danger">{error}</Alert> : null}
      {busy ? (
        <p className="inline-flex items-center gap-1.5 text-xs text-ink-subtle">
          <Spinner label="" />
          {vi ? 'Đang xử lý…' : 'Working…'}
        </p>
      ) : null}
    </div>
  )
}
