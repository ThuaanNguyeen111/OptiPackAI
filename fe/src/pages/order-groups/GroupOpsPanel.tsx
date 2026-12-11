import { useEffect, useState } from 'react'
import { Link2, Unlink } from 'lucide-react'
import {
  getStockAvailability,
  linkOrderGroups,
  listLinkedOrderGroups,
  listOrderGroups,
  listStockReservation,
  mergeOrderGroups,
  recheckStockReservation,
  releaseStockReservation,
  splitOrderFromGroup,
  unlinkOrderGroup,
} from '../../api/order-groups.api'
import { Alert } from '../../components/ui/Alert'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { ConfirmDialog } from '../../components/ui/ConfirmDialog'
import { Input, Textarea } from '../../components/ui/Input'
import { Select } from '../../components/ui/Select'
import { Spinner } from '../../components/ui/Spinner'
import { StatusBadge } from '../../components/ui/StatusBadge'
import { formatApiError, getApiErrorCode } from '../../lib/api'
import { displayRef } from '../../utils/displayRef'
import {
  canManuallyLinkGroup,
  canRegroup,
  type OrderGroup,
  type StockAvailability,
  type StockReservationLine,
} from '../../types/order-groups'
import { platformName } from '../../lib/platforms'

type GroupOpsPanelProps = {
  detail: OrderGroup
  vi: boolean
  canLink: boolean
  canRegroup: boolean
  canSeeStock: boolean
  canRecheck: boolean
  canRelease: boolean
  onChanged: () => Promise<void>
  onOpenGroup?: (groupId: string) => void
}

export function GroupOpsPanel({
  detail,
  vi,
  canLink,
  canRegroup: canRegroupGroups,
  canSeeStock,
  canRecheck,
  canRelease,
  onChanged,
  onOpenGroup,
}: GroupOpsPanelProps) {
  const [linked, setLinked] = useState<OrderGroup[]>([])
  const [candidates, setCandidates] = useState<OrderGroup[]>([])
  const [reservations, setReservations] = useState<StockReservationLine[]>([])
  const [targetId, setTargetId] = useState('')
  const [note, setNote] = useState('')
  const [mergeSourceId, setMergeSourceId] = useState('')
  const [mergeNote, setMergeNote] = useState('')
  const [splitNote, setSplitNote] = useState('')
  const [splitOrderId, setSplitOrderId] = useState('')
  const [splitCreated, setSplitCreated] = useState<OrderGroup | null>(null)
  const [mergeQuery, setMergeQuery] = useState('')
  const [mergeHits, setMergeHits] = useState<OrderGroup[]>([])
  const [skuQuery, setSkuQuery] = useState('')
  const [availability, setAvailability] = useState<StockAvailability | null>(
    null,
  )
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirming, setConfirming] = useState<'unlink' | 'release' | null>(null)

  useEffect(() => {
    let cancelled = false
    void listLinkedOrderGroups(detail.id)
      .then((groups) => {
        if (!cancelled) setLinked(groups)
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(formatApiError(err))
      })
    if (canSeeStock) {
      void listStockReservation(detail.id)
        .then((lines) => {
          if (!cancelled) setReservations(lines)
        })
        .catch((err: unknown) => {
          if (!cancelled) setError(formatApiError(err))
        })
    }
    if (canLink || canRegroupGroups) {
      void listOrderGroups()
        .then((rows) => {
          if (!cancelled) setCandidates(rows)
        })
        .catch(() => undefined)
    }
    return () => {
      cancelled = true
    }
  }, [canLink, canRegroupGroups, canSeeStock, detail.id, detail.version, detail.manualLink?.linkId])

  useEffect(() => {
    const clear = window.setTimeout(() => {
      setSplitCreated(null)
      setSplitOrderId('')
      setSplitNote('')
    }, 0)
    return () => window.clearTimeout(clear)
  }, [detail.id])

  useEffect(() => {
    const q = mergeQuery.trim()
    if (!canRegroupGroups || q.length < 4) {
      const clear = window.setTimeout(() => setMergeHits([]), 0)
      return () => window.clearTimeout(clear)
    }
    let cancelled = false
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      void listOrderGroups({ q, limit: 30 }, { signal: controller.signal })
        .then((rows) => {
          if (!cancelled) setMergeHits(rows)
        })
        .catch(() => {
          if (!cancelled) setMergeHits([])
        })
    }, 300)
    return () => {
      cancelled = true
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [mergeQuery, canRegroupGroups])

  const linkable = candidates.filter(
    (group) =>
      group.id !== detail.id && canManuallyLinkGroup(group.fulfillmentStatus),
  )
  const regroupable = (() => {
    const byId = new Map<string, OrderGroup>()
    for (const group of [...candidates, ...linked, ...mergeHits]) {
      if (group.id === detail.id) continue
      if (group.platform !== detail.platform || group.shopId !== detail.shopId) continue
      if (!canRegroup(group.fulfillmentStatus)) continue
      byId.set(group.id, group)
    }
    return [...byId.values()]
  })()
  const locked = !canManuallyLinkGroup(detail.fulfillmentStatus)
  const regroupOpen = canRegroupGroups && canRegroup(detail.fulfillmentStatus)

  async function run(work: () => Promise<void>): Promise<void> {
    setBusy(true)
    setError(null)
    try {
      await work()
      await onChanged()
    } catch (err: unknown) {
      setError(formatApiError(err))
    } finally {
      setBusy(false)
    }
  }

  const locale = vi ? 'vi' : 'en'
  const recipientLabel = (group: OrderGroup) =>
    (group.recipientNames ?? []).filter((name) => name.trim().length > 0).join(', ') || '—'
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

  return (
    <div className="space-y-3">
      <section className="rounded-lg border border-line p-3">
        <div className="flex items-center justify-between gap-2">
          <p className="inline-flex items-center gap-1.5 text-sm font-semibold">
            <Link2 aria-hidden className="size-4" />
            {vi ? 'Đi cùng' : 'Ships with'}
            {(detail.linkedGroupCount || linked.length) > 0 ? (
              <span className="font-mono text-ink-muted">{detail.linkedGroupCount || linked.length}</span>
            ) : null}
          </p>
          {detail.manualLink ? <Badge tone="primary">{vi ? 'Liên kết tay' : 'Manual link'}</Badge> : null}
        </div>
        {detail.manualLink?.note ? <p className="mt-1 text-xs text-ink-subtle">{detail.manualLink.note}</p> : null}
        <p className="mt-1 text-xs text-ink-muted">
          {vi
            ? 'Đi cùng = lấy hàng chung lượt và giao chung chuyến. Mỗi nhóm vẫn đóng kiện riêng. Khác sàn được.'
            : 'Ships with = pick together and share the trip. Each group still packs its own parcels. Different channels are allowed.'}
        </p>
        {linked.length > 0 ? (
          <ul className="mt-2 space-y-1">
            {linked.map((group) => (
              <li key={group.id} className="flex items-center justify-between gap-2 text-xs">
                {onOpenGroup ? (
                  <button
                    type="button"
                    className="min-w-0 truncate text-left font-mono text-primary hover:underline"
                    onClick={() => onOpenGroup(group.id)}
                  >
                    {displayRef(group.groupCode)} · {platformName(group.platform)}
                  </button>
                ) : (
                  <span className="truncate font-mono">
                    {displayRef(group.groupCode)} · {platformName(group.platform)}
                  </span>
                )}
                <StatusBadge domain="group" status={group.fulfillmentStatus} locale={locale} />
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-1 text-xs text-ink-subtle">
            {vi ? 'Chưa gắn nhóm nào đi cùng.' : 'No other group is linked yet.'}
          </p>
        )}

        {canLink && detail.manualLink && !locked ? (
          <Button
            variant="ghost"
            size="sm"
            className="mt-2"
            icon={<Unlink />}
            disabled={busy}
            onClick={() => setConfirming('unlink')}
          >
            {vi ? 'Bỏ liên kết' : 'Unlink'}
          </Button>
        ) : null}

        {canLink && !locked ? (
          <div className="mt-3 min-w-0 space-y-2 border-t border-line pt-3">
            <Select searchable
              id="manual-link-target"
              controlSize="sm"
              wrapperClassName="min-w-0"
              label={vi ? 'Gắn nhóm đi cùng' : 'Link another group'}
              hint={vi ? 'Cùng người nhận. Không dồn đơn vào nhóm này.' : 'Same recipient. Does not merge orders.'}
              placeholder={vi ? 'Chọn nhóm…' : 'Choose a group…'}
              value={targetId}
              onChange={setTargetId}
              options={linkable.map((group) => ({
                value: group.id,
                label: `${displayRef(group.groupCode)} · ${platformName(group.platform)} · ${recipientLabel(group)}`,
              }))}
            />
            <Input
              controlSize="sm"
              aria-label={vi ? 'Ghi chú liên kết' : 'Link note'}
              placeholder={vi ? 'Ghi chú (tuỳ chọn)' : 'Note (optional)'}
              value={note}
              onChange={(event) => setNote(event.target.value)}
            />
            <Button
              variant="secondary"
              size="sm"
              disabled={busy || !targetId}
              onClick={() =>
                void run(async () => {
                  await linkOrderGroups(detail.id, targetId, note)
                  setNote('')
                  setTargetId('')
                })
              }
            >
              {vi ? 'Liên kết' : 'Link'}
            </Button>
          </div>
        ) : null}
        {canLink && locked ? (
          <p className="mt-2 text-xs text-ink-subtle">
            {vi ? 'Nhóm đã giao hoặc đã hủy — không liên kết tay được.' : 'This group is already shipped or closed.'}
          </p>
        ) : null}

        {regroupOpen ? (
          <div className="mt-3 min-w-0 space-y-2 border-t border-line pt-3">
            <p className="text-sm font-medium">{vi ? 'Gộp nhóm' : 'Merge groups'}</p>
            <p className="text-xs text-ink-muted">
              {vi
                ? 'Dồn đơn của nhóm nguồn vào nhóm này. Chỉ cùng kênh và cùng shop. Khác số điện thoại thì không gộp được — dùng Đi cùng.'
                : 'Move the source group’s orders into this one. Same channel and shop only. Different phone numbers cannot merge — use Ships with.'}
            </p>
            <Input
              controlSize="sm"
              aria-label={vi ? 'Tìm nhóm để gộp' : 'Search groups to merge'}
              placeholder={vi ? 'Tìm theo mã nhóm hoặc mã đơn' : 'Search by group or order code'}
              value={mergeQuery}
              onChange={(event) => setMergeQuery(event.target.value)}
            />
            <Select searchable
              controlSize="sm"
              wrapperClassName="min-w-0"
              aria-label={vi ? 'Nhóm nguồn' : 'Source group'}
              placeholder={vi ? 'Chọn nhóm nguồn…' : 'Choose source group…'}
              value={mergeSourceId}
              onChange={setMergeSourceId}
              options={regroupable.map((group) => ({
                value: group.id,
                label: `${displayRef(group.groupCode)} · ${group.orderCount} ${vi ? 'đơn' : 'orders'} · ${recipientLabel(group)}`,
              }))}
            />
            <Input
              controlSize="sm"
              label={vi ? 'Lý do gộp' : 'Merge reason'}
              hint={vi ? '3–300 ký tự' : '3–300 characters'}
              value={mergeNote}
              onChange={(event) => setMergeNote(event.target.value)}
              maxLength={300}
            />
            <Button
              variant="secondary"
              size="sm"
              disabled={busy || !mergeSourceId || mergeNote.trim().length < 3}
              onClick={() => {
                void (async () => {
                  setBusy(true)
                  setError(null)
                  try {
                    await mergeOrderGroups(detail.id, {
                      source_group_id: mergeSourceId,
                      expected_version: detail.version,
                      note: mergeNote,
                    })
                    setMergeSourceId('')
                    setMergeNote('')
                    await onChanged()
                  } catch (err: unknown) {
                    const code = getApiErrorCode(err)
                    if (code === 'ORD_GROUP_MERGE_RECIPIENT_MISMATCH') {
                      setError(
                        canLink
                          ? vi
                            ? 'Hai nhóm khác số điện thoại — không gộp được. Có thể liên kết tay nếu cùng người nhận.'
                            : 'Phone numbers differ — cannot merge. You can still link them manually if they are the same recipient.'
                          : vi
                            ? 'Hai nhóm khác số điện thoại — không gộp được. Nhờ Coordinator liên kết tay nếu cùng người nhận.'
                            : 'Phone numbers differ — cannot merge. Ask a coordinator to link them manually if they are the same recipient.',
                      )
                      if (canLink) setTargetId(mergeSourceId)
                    } else {
                      setError(formatApiError(err))
                    }
                  } finally {
                    setBusy(false)
                  }
                })()
              }}
            >
              {vi ? 'Gộp vào nhóm này' : 'Merge into this group'}
            </Button>
          </div>
        ) : null}
      </section>

      {canSeeStock ? (
        <section className="rounded-lg border border-line p-3">
          <p className="text-sm font-semibold">{vi ? 'Giữ chỗ tồn' : 'Stock reservation'}</p>
          <p className="mt-1 text-xs text-ink-muted">
            {vi
              ? 'Khóa số lượng trên kệ cho SKU của nhóm này để đơn khác không lấy mất. Cần / giữ / đã lấy / thiếu là số thật của nhóm.'
              : 'Holds on-hand stock for this group’s SKUs so other orders cannot take it. Need / held / picked / short are this group’s counts.'}
          </p>
          {reservations.length > 0 ? (
            <ul className="mt-2 space-y-1 break-all font-mono text-xs">
              {reservations.map((line) => {
                const mapped =
                  line.masterSku && line.masterSku !== line.sellerSku ? ` → ${line.masterSku}` : ''
                return (
                  <li key={`${line.stockKey}-${line.sellerSku}`}>
                    {line.sellerSku}
                    {mapped}: {vi ? 'cần' : 'need'} {line.quantityNeeded},{' '}
                    {vi ? 'giữ' : 'held'} {line.quantityReserved}, {vi ? 'đã lấy' : 'picked'} {line.quantityPicked}
                    {line.shortage > 0 ? ` · ${vi ? 'thiếu' : 'short'} ${line.shortage}` : ''}
                  </li>
                )
              })}
            </ul>
          ) : (
            <p className="mt-1 text-xs text-ink-subtle">{vi ? 'Chưa có dòng giữ chỗ.' : 'No reservation rows.'}</p>
          )}
          <div className="mt-2 flex flex-wrap gap-2">
            {canRecheck ? (
              <Button
                variant="secondary"
                size="sm"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    await recheckStockReservation(detail.id)
                  })
                }
              >
                {vi ? 'Tính lại giữ chỗ' : 'Recheck'}
              </Button>
            ) : null}
            {canRelease ? (
              <Button variant="ghost" size="sm" disabled={busy} onClick={() => setConfirming('release')}>
                {vi ? 'Nhả giữ chỗ' : 'Release'}
              </Button>
            ) : null}
          </div>
          {(canRecheck || canRelease) ? (
            <p className="mt-1 text-xs text-ink-subtle">
              {vi
                ? 'Tính lại = đối chiếu lại với đơn hiện tại và tồn trên kệ (sau khi nhập hàng, tách hoặc gộp). Nhả = trả số đã khóa về kho — chỉ Admin, khi nhóm hủy hoặc không còn lấy.'
                : 'Recheck = match current orders against on-hand stock (after a receipt, split, or merge). Release = return the hold to the warehouse — Admin only, when the group is canceled or no longer picking.'}
            </p>
          ) : null}
          <form
            className="mt-3 flex flex-wrap items-end gap-2 border-t border-line pt-3"
            onSubmit={(event) => {
              event.preventDefault()
              const sku = skuQuery.trim()
              if (!sku) return
              setBusy(true)
              setError(null)
              void getStockAvailability({ platform: detail.platform, shop_id: detail.shopId, seller_sku: sku })
                .then((row) => setAvailability(row))
                .catch((err: unknown) => setError(formatApiError(err)))
                .finally(() => setBusy(false))
            }}
          >
            <Input
              controlSize="sm"
              wrapperClassName="min-w-[10rem] flex-1"
              label={vi ? 'Tra tồn khả dụng theo SKU sàn' : 'Sellable stock by seller SKU'}
              value={skuQuery}
              onChange={(event) => setSkuQuery(event.target.value)}
            />
            <Button type="submit" variant="secondary" size="sm" disabled={busy || !skuQuery.trim()}>
              {vi ? 'Tra' : 'Look up'}
            </Button>
          </form>
          {availability ? (
            <p className="mt-2 font-mono text-xs">
              {vi ? 'Thực' : 'On hand'} {availability.onHand} · {vi ? 'giữ' : 'reserved'} {availability.reserved} ·{' '}
              {vi ? 'khả dụng' : 'available'} {availability.available}
              {availability.masterSku ? ` · ${availability.masterSku}` : ''}
            </p>
          ) : null}
        </section>
      ) : null}

      {error ? (
        <Alert
          tone="danger"
          actions={
            canLink && targetId && targetId === mergeSourceId ? (
              <Button
                variant="secondary"
                size="sm"
                disabled={busy}
                onClick={() => {
                  const linkField = document.getElementById('manual-link-target')
                  linkField?.scrollIntoView({ block: 'nearest' })
                  linkField?.focus()
                }}
              >
                {vi ? 'Liên kết thay thế' : 'Link instead'}
              </Button>
            ) : undefined
          }
        >
          {error}
        </Alert>
      ) : null}
      {busy ? (
        <p className="inline-flex items-center gap-1.5 text-xs text-ink-subtle">
          <Spinner label="" />
          {vi ? 'Đang xử lý…' : 'Working…'}
        </p>
      ) : null}

      {detail.orders.length > 0 ? (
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
            {detail.orders.map((order) => (
              <li key={order.id} className="text-xs">
                <p className="flex flex-wrap items-center gap-1.5 font-medium">
                  {displayRef(order.platformOrderId)}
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
                options={detail.orders.map((order) => ({
                  value: order.id,
                  label: `${displayRef(order.platformOrderId)} · ${order.recipientName || '—'}`,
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
      ) : null}

      <ConfirmDialog
        open={confirming !== null}
        title={
          confirming === 'release'
            ? vi ? 'Nhả giữ chỗ?' : 'Release reservations?'
            : vi ? 'Bỏ liên kết?' : 'Remove link?'
        }
        description={
          confirming === 'release'
            ? vi
              ? 'Trả toàn bộ số đã khóa của nhóm này về kho. Đơn khác có thể lấy các SKU đó ngay. Chỉ làm khi nhóm hủy hoặc không còn lấy hàng.'
              : 'Return every held unit on this group to the warehouse. Other orders can take those SKUs immediately. Use only when the group is canceled or no longer picking.'
            : vi
              ? 'Hai nhóm không còn lấy hàng chung hay giao chung chuyến. Đơn trong mỗi nhóm không đổi.'
              : 'The groups will no longer pick together or share a trip. Orders in each group stay put.'
        }
        confirmLabel={
          confirming === 'release' ? (vi ? 'Nhả giữ chỗ' : 'Release') : vi ? 'Bỏ liên kết' : 'Unlink'
        }
        cancelLabel={vi ? 'Hủy' : 'Cancel'}
        danger
        onCancel={() => setConfirming(null)}
        onConfirm={() => {
          const kind = confirming
          setConfirming(null)
          void run(async () => {
            if (kind === 'release') await releaseStockReservation(detail.id)
            else if (kind === 'unlink') await unlinkOrderGroup(detail.id)
          })
        }}
      />
    </div>
  )
}
