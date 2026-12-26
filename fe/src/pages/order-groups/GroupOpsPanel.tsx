import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ExternalLink } from 'lucide-react'
import { splitOrderFromGroup } from '../../api/order-groups.api'
import { Alert } from '../../components/ui/Alert'
import { Button } from '../../components/ui/Button'
import { Textarea } from '../../components/ui/Input'
import { StatusBadge } from '../../components/ui/StatusBadge'
import { formatApiError } from '../../lib/api'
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
  /** Mở khung tách thì đưa con trỏ vào ô lý do, đóng thì trả về đúng nút vừa bấm. */
  const splitInput = useRef<HTMLTextAreaElement | null>(null)
  const splitButtons = useRef(new Map<string, HTMLButtonElement>())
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

  // Khung nhập lý do nằm trong đúng đơn được bấm, nên không cần ô chọn đơn.
  const openSplit = (orderId: string): void => {
    setSplitOrderId(orderId)
    setSplitNote('')
    setError(null)
  }
  useEffect(() => {
    if (splitOrderId) splitInput.current?.focus()
  }, [splitOrderId])
  const closeSplit = (): void => {
    splitButtons.current.get(splitOrderId)?.focus()
    openSplit('')
  }
  const split = async (orderId: string): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      const res = await splitOrderFromGroup(detail.id, orderId, { expected_version: detail.version, note: splitNote })
      setSplitNote('')
      setSplitOrderId('')
      setSplitCreated(res.newGroup)
      await onChanged()
    } catch (err: unknown) {
      setError(formatApiError(err))
    } finally {
      setBusy(false)
    }
  }

  if (detail.orders.length === 0) return null

  return (
    <section className="nt-section">
      <h3>{vi ? 'Đơn trong nhóm' : 'Orders in this group'}</h3>
      {splitCreated ? (
        <div className="mt-2 flex flex-wrap items-center gap-2 rounded-md border border-line bg-surface-alt px-2 py-1.5 text-xs">
          <span>
            {vi ? 'Đã tách, nhóm mới:' : 'Split, new group:'}{' '}
            <span className="font-mono">{displayRef(splitCreated.groupCode)}</span>
          </span>
          {onOpenGroup ? (
            <Button variant="secondary" size="sm" onClick={() => onOpenGroup(splitCreated.id)}>
              {vi ? 'Mở nhóm mới' : 'Open new group'}
            </Button>
          ) : null}
        </div>
      ) : null}
      <ul className="nt-orders">
        {detail.orders.map((order, index) => {
          const canceled = order.status === 'canceled'
          const path = orderPath(order.id)
          const badge = (
            detail.fulfillmentStatus === 'returned' && order.status === 'delivered' ? (
              // Đơn giao thành công rồi khách trả, kho đã nhận hàng hoàn (nhóm Hoàn hàng):
              // sàn vẫn ghi "Đã giao" nên hiện theo nhóm.
              <StatusBadge domain="order" status="returned" locale={locale} label={vi ? 'Đã hoàn' : 'Returned'} />
            ) : (
              <StatusBadge domain="order" status={order.status} locale={locale} />
            )
          )
          const code = order.platformOrderId || `${vi ? 'Đơn' : 'Order'} ${String(index + 1)}`
          const who = [order.recipientName, order.recipientPhone, order.recipientCity].filter((part) => part && part !== 'N/A').join(', ')
          return (
            <li key={order.id} data-canceled={canceled || undefined}>
              <div className="nt-order-head">
                <div className="min-w-0">
                  <p className="font-mono font-semibold break-all text-ink">{code}</p>
                  <p className="text-ink-muted">{platformName(order.platform)}</p>
                </div>
                {badge}
              </div>
              {order.items.length > 0 ? (
                <ul className="nt-items">
                  {order.items.map((line, lineIndex) => (
                    <li key={`${line.sku}-${String(lineIndex)}`}>
                      <span className="nt-item-name">
                        {line.name || line.sku}
                        {line.variation ? ` (${line.variation})` : null}
                      </span>
                      <b>× {line.quantity}</b>
                      {line.name ? <span className="nt-sku">{line.sku}</span> : null}
                    </li>
                  ))}
                </ul>
              ) : null}
              {who ? <p className="break-words text-ink-muted">{vi ? 'Giao cho ' : 'To '}<span className="text-ink">{who}</span></p> : null}
              {path || (regroupOpen && detail.orders.length > 1 && !canceled) ? (
                <div className="flex items-center flex-wrap justify-between gap-x-4 gap-y-1">
                  {path ? (
                    <Link
                      to={path}
                      className="inline-flex items-center gap-1 font-medium text-primary underline-offset-4 hover:underline"
                    >
                      {vi ? 'Mở đơn' : 'Open order'}
                      <ExternalLink aria-hidden className="size-3" />
                    </Link>
                  ) : <span />}
                  {regroupOpen && detail.orders.length > 1 && !canceled ? (
                    <Button
                      ref={(node) => {
                        if (node) splitButtons.current.set(order.id, node)
                        else splitButtons.current.delete(order.id)
                      }}
                      variant="link"
                      size="sm"
                      aria-expanded={splitOrderId === order.id}
                      onClick={() => (splitOrderId === order.id ? closeSplit() : openSplit(order.id))}
                    >
                      {vi ? 'Tách đơn này' : 'Split this order'}
                    </Button>
                  ) : null}
                </div>
              ) : null}
              {splitOrderId === order.id && regroupOpen ? (
                <div className="nt-split">
                  <p>
                    {vi
                      ? 'Đơn thành nhóm riêng, giữ nguyên hàng. Lý do được ghi vào lịch sử.'
                      : 'The order becomes its own group with the same items. The reason goes to the history.'}
                  </p>
                  <Textarea
                    ref={splitInput}
                    rows={3}
                    label={vi ? 'Lý do tách' : 'Split reason'}
                    hint={vi ? '3–300 ký tự' : '3–300 characters'}
                    error={splitNoteError}
                    value={splitNote}
                    maxLength={300}
                    onChange={(event) => setSplitNote(event.target.value)}
                  />
                  {error ? <Alert tone="danger">{error}</Alert> : null}
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" loading={busy} disabled={splitLen < 3 || splitLen > 300} onClick={() => void split(order.id)}>
                      {vi ? 'Tách khỏi nhóm này' : 'Split from this group'}
                    </Button>
                    <Button variant="ghost" size="sm" className="px-2" disabled={busy} onClick={closeSplit}>
                      {vi ? 'Không tách nữa' : 'Keep in group'}
                    </Button>
                  </div>
                </div>
              ) : null}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
