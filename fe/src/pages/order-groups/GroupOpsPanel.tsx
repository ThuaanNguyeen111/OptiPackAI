import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ExternalLink } from 'lucide-react'
import { splitOrderFromGroup } from '../../api/order-groups.api'
import { Alert } from '../../components/ui/Alert'
import { Button } from '../../components/ui/Button'
import { Textarea } from '../../components/ui/Input'
import { Select } from '../../components/ui/Select'
import { Spinner } from '../../components/ui/Spinner'
import { StatusBadge } from '../../components/ui/StatusBadge'
import { formatApiError } from '../../lib/api'
import { cn } from '../../lib/cn'
import { canAccessPath } from '../../lib/rbac'
import { useAuth } from '../../context/use-auth'
import { platformName } from '../../lib/platforms'
import { UserRole } from '../../types/auth'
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
  /** Ô chọn đơn cần tách — nút "Tách" cạnh từng đơn đưa người dùng tới đây. */
  const splitFormRef = useRef<HTMLDivElement | null>(null)
  const [error, setError] = useState<string | null>(null)
  const { session, features } = useAuth()
  const role = session?.role
  /** Link "Mở đơn": Admin vào trang đơn của Admin, vai trò khác vào trang đơn thường nếu được cấp. */
  const orderPath = (id: string): string | null => {
    if (role === undefined) return null
    const path = role === UserRole.ADMIN ? `/app/admin/orders/${id}` : `/app/orders/${id}`
    return canAccessPath(role, path, features) ? path : null
  }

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
          {detail.orders.map((order, index) => {
            const canceled = order.status === 'canceled'
            const path = orderPath(order.id)
            return (
              <li key={order.id} className={cn('text-xs', canceled && 'opacity-60')}>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-1.5 font-medium">
                      <span className="font-mono text-ink">
                        {order.platformOrderId || `${vi ? 'Đơn' : 'Order'} ${String(index + 1)}`}
                      </span>
                      <StatusBadge domain="order" status={order.status} locale={locale} />
                    </p>
                    <p className="mt-0.5 text-ink-muted">
                      {[platformName(order.platform), order.recipientName, order.recipientPhone, order.recipientCity]
                        .filter((part) => part && part !== 'N/A')
                        .join(' · ')}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    {path ? (
                      <Link
                        to={path}
                        className="inline-flex items-center gap-1 font-medium text-primary underline-offset-4 hover:underline"
                      >
                        {vi ? 'Mở đơn' : 'Open order'}
                        <ExternalLink aria-hidden className="size-3" />
                      </Link>
                    ) : null}
                    {regroupOpen && detail.orders.length > 1 && !canceled ? (
                      <Button
                        variant="link"
                        size="sm"
                        className="h-auto p-0 text-xs"
                        onClick={() => {
                          setSplitOrderId(order.id)
                          splitFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
                        }}
                      >
                        {vi ? 'Tách đơn này' : 'Split this order'}
                      </Button>
                    ) : null}
                  </div>
                </div>
                {order.items.length > 0 ? (
                  <ul className="mt-1.5 space-y-1 rounded-md bg-surface-alt px-2 py-1.5">
                    {order.items.map((line, lineIndex) => (
                      <li key={`${line.sku}-${String(lineIndex)}`} className="flex items-baseline justify-between gap-2">
                        <span className="min-w-0">
                          <span className="font-mono text-ink">{line.sku}</span>
                          {line.name ? <span className="text-ink-muted"> · {line.name}</span> : null}
                          {line.variation ? <span className="text-ink-subtle"> ({line.variation})</span> : null}
                        </span>
                        <span className="shrink-0 font-mono tabular-nums text-ink">×{line.quantity}</span>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </li>
            )
          })}
        </ul>
        {regroupOpen && detail.orders.length > 1 ? (
          <div ref={splitFormRef} className="mt-3 min-w-0 space-y-2 border-t border-line pt-3">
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
