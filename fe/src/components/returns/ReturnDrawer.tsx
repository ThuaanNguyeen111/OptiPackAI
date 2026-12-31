import { useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { CheckCircle2, ChevronLeft, ChevronRight, Printer, XCircle } from 'lucide-react'
import {
  RETURN_REFUND_LABELS,
  RETURN_TYPE_LABELS,
  type RedeliverInput,
  type ReturnRequest,
  type ReturnStep,
  type ReturnTimelineEntry,
} from '@optipack/ops-core/returns'
import { platformName } from '../../lib/platforms'
import { BOX_STATE_LABELS, INSPECTION_LABELS } from '../../lib/return-words'
import { slipTitle } from '../../lib/returns-view'
import { vnDateTime } from '../../lib/vn-day'
import { displayRef } from '../../utils/displayRef'
import { vnd } from '../dashboard/overview-format'
import { Button } from '../ui/Button'
import { Textarea } from '../ui/Input'
import { Drawer } from '../ui/Modal'
import { StatusBadge } from '../ui/StatusBadge'
import { NewOrderSection } from './ParcelDecision'
import { ReturnCostSection } from './ReturnCostSection'
import { useParcelDecision } from './use-parcel-decision'

export type ReturnDecision = 'approve' | 'reject' | 'cancel'

const NOTE_MIN = 3
const NOTE_MAX = 500

const STEPS: Record<ReturnStep | 'refunded' | 'decided', { vi: string; en: string }> = {
  created: { vi: 'Tạo phiếu', en: 'Created' },
  approved: { vi: 'Duyệt', en: 'Approved' },
  rejected: { vi: 'Từ chối', en: 'Rejected' },
  canceled: { vi: 'Hủy phiếu', en: 'Canceled' },
  received: { vi: 'Kho nhận hàng', en: 'Received' },
  inspected: { vi: 'Kiểm hàng', en: 'Inspected' },
  refunded: { vi: 'Hoàn tiền', en: 'Refunded' },
  replacement_shipped: { vi: 'Gửi hàng đổi', en: 'Exchange sent' },
  decided: { vi: 'Chọn giao lại hoặc nhập kho', en: 'Redeliver or restock' },
  redelivered: { vi: 'Chọn giao lại', en: 'Redelivered' },
  restock: { vi: 'Chọn nhập lại kho', en: 'Sent to restock' },
}

type Moment = { step: keyof typeof STEPS; at: string | null; byName: string | null; done: boolean }

/** Bước đã làm lấy từ `timeline`; hoàn tiền lấy từ `refundState`, `closedAt`; bước còn lại suy từ trạng thái phiếu. */
function momentsOf(slip: ReturnRequest, timeline: ReturnTimelineEntry[]): Moment[] {
  const moments: Moment[] = timeline.map((entry) => ({ ...entry, done: true }))
  if (slip.refundState === 'refunded') {
    const after = moments.findIndex((moment) => moment.step === 'inspected') + 1 || moments.length
    moments.splice(after, 0, { step: 'refunded', at: slip.closedAt, byName: null, done: true })
  }
  const next: Array<Moment['step']> = []
  if (slip.status === 'waiting_decision') next.push('decided')
  if (slip.status === 'requested') next.push('approved')
  if (slip.status === 'requested' || slip.status === 'awaiting_receipt') next.push('received')
  if (slip.status === 'requested' || slip.status === 'awaiting_receipt' || slip.status === 'received') next.push('inspected')
  if (slip.refundState === 'expected') next.push('refunded')
  if (slip.type === 'exchange' && !['rejected', 'canceled'].includes(slip.status) && !timeline.some((entry) => entry.step === 'replacement_shipped')) {
    next.push('replacement_shipped')
  }
  return [...moments, ...next.map((step) => ({ step, at: null, byName: null, done: false }))]
}

function Refund({ slip, vi }: { slip: ReturnRequest; vi: boolean }) {
  if (slip.type === 'return_refund' && slip.status === 'closed' && slip.refundState === 'none') {
    return (
      <section>
        <h3>{vi ? 'Không hoàn tiền cho khách' : 'No refund'}</h3>
        <p className="text-sm text-ink-muted">{vi ? 'Hàng về bị hỏng, không do lỗi của shop' : 'Items came back damaged, not the shop’s fault'}</p>
      </section>
    )
  }
  if (typeof slip.refundAmount !== 'number' || !slip.refundState || slip.refundState === 'none') {
    return (
      <section>
        <h3>{vi ? 'Tiền hoàn khách' : 'Customer refund'}</h3>
        <p className="text-sm text-ink-muted">{RETURN_REFUND_LABELS.none[vi ? 'vi' : 'en']}</p>
      </section>
    )
  }
  const done = slip.refundState === 'refunded'
  const store = platformName(slip.platform) || 'website'
  const fault = slip.items.every((item) => item.shopFault)
  return (
    <section>
      <h3>{RETURN_REFUND_LABELS[slip.refundState][vi ? 'vi' : 'en']} {vi ? 'cho khách' : 'to customer'}</h3>
      <p className="text-2xl font-bold tracking-tight tabular-nums">{vnd(slip.refundAmount)}</p>
      <p className="text-xs text-ink-subtle">
        {vi ? 'Không gồm phí vận chuyển.' : 'Shipping fee excluded.'}{' '}
        {done
          ? vi ? `Khách đã thấy số tiền này trên ${store}.` : `The customer sees this amount on ${store}.`
          : fault
            ? vi ? 'Lỗi của shop nên hoàn đủ dù hàng hỏng.' : 'Shop at fault: refunded in full even if damaged.'
            : vi ? 'Món kho kiểm hỏng sẽ không được hoàn.' : 'Items found damaged are not refunded.'}
        {done && slip.cost ? (vi ? ' Đã trừ ở doanh thu, không cộng vào Tổng lỗ.' : ' Already deducted from revenue, not part of Total loss.') : ''}
      </p>
    </section>
  )
}

export function ReturnDrawer({
  slip,
  vi,
  loading,
  error,
  onRetry,
  canDecide,
  canOpenWarehouse,
  busy,
  note,
  onNote,
  position,
  onStep,
  onClose,
  onDecide,
  onRecreate,
  onRedeliver,
  onRestock,
  onNewOrder,
  onDeclineOrder,
  onOpenWarehouse,
  onPrint,
  onSaveFee,
  moreToDo,
  onNextToDo,
}: {
  slip: ReturnRequest
  vi: boolean
  loading: boolean
  error: string | null
  onRetry: () => void
  canDecide: boolean
  canOpenWarehouse: boolean
  busy: boolean
  note: string
  onNote: (note: string) => void
  /** Vị trí trong danh sách đang hiện; null = phiếu không nằm trong danh sách. */
  position: { index: number; count: number } | null
  onStep: (offset: -1 | 1) => void
  onClose: () => void
  onDecide: (decision: ReturnDecision) => void
  onRecreate: () => void
  onRedeliver: (input: RedeliverInput) => void
  onRestock: () => void
  onNewOrder: (total: number) => void
  onDeclineOrder: () => void
  onOpenWarehouse: () => void
  onPrint: (kind: 'slip' | 'label') => void
  onSaveFee: (amount: number | null, note: string) => Promise<void>
  /** Còn phiếu cần xử lý sau khi vừa quyết định xong phiếu này. */
  moreToDo: number
  onNextToDo: () => void
}) {
  const [feeDirty, setFeeDirty] = useState(false)
  const [noteError, setNoteError] = useState<string | null>(null)
  const body = useRef<HTMLDivElement>(null)
  const lang = vi ? 'vi' : 'en'
  const typeLabel = RETURN_TYPE_LABELS[slip.type]?.[lang] ?? slip.type
  const canPrev = position !== null && position.index > 0
  const canNext = position !== null && position.index < position.count - 1

  function step(offset: -1 | 1): void {
    if (offset === -1 ? !canPrev : !canNext) return
    setFeeDirty(false)
    setNoteError(null)
    onStep(offset)
    // Nút vừa bấm có thể bị khoá ở đầu hoặc cuối danh sách: giữ bàn phím trong ngăn.
    body.current?.focus()
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    if (event.target instanceof HTMLElement && event.target.closest('input, textarea, details')) return
    event.preventDefault()
    step(event.key === 'ArrowLeft' ? -1 : 1)
  }

  function decide(decision: ReturnDecision): void {
    if (decision !== 'approve' && note.trim().length < NOTE_MIN) {
      setNoteError(
        decision === 'reject'
          ? vi ? 'Từ chối cần ghi lý do, ít nhất 3 ký tự' : 'Reject requires a note (min 3 characters)'
          : vi ? 'Hủy phiếu cần ghi lý do, ít nhất 3 ký tự' : 'Cancel requires a reason (min 3 characters)',
      )
      return
    }
    setNoteError(null)
    onDecide(decision)
  }

  const noteBox = (label: string, placeholder: string) => (
    <Textarea
      label={label}
      rows={2}
      maxLength={NOTE_MAX}
      placeholder={placeholder}
      value={note}
      error={noteError ?? undefined}
      wrapperClassName="w-full"
      onChange={(event) => {
        onNote(event.target.value)
        setNoteError(null)
      }}
    />
  )

  const parcel = useParcelDecision({ slip, canDecide, busy, vi, onRedeliver, onRestock })
  let footer: ReactNode = parcel?.footer ?? null
  if (slip.status === 'requested') {
    footer = canDecide ? (
      <div className="ret-actions">
        {noteBox(vi ? 'Ghi chú duyệt hoặc lý do từ chối' : 'Approve note or reject reason', vi ? 'Duyệt thì không bắt buộc. Từ chối thì phải ghi lý do' : 'Optional when approving. Required to reject')}
        <div className="flex flex-wrap items-center gap-2">
          <Button size="lg" loading={busy} icon={<CheckCircle2 />} onClick={() => decide('approve')}>{vi ? 'Duyệt' : 'Approve'}</Button>
          <Button size="lg" variant="secondary" className="text-danger" disabled={busy} icon={<XCircle />} onClick={() => decide('reject')}>{vi ? 'Từ chối' : 'Reject'}</Button>
          <p className="min-w-0 flex-1 basis-48 text-xs text-ink-subtle">
            {vi ? 'Người tạo phiếu không tự duyệt được, cần chủ shop khác duyệt.' : 'The slip creator cannot approve it; another store owner must.'}
          </p>
        </div>
      </div>
    ) : (
      <p className="w-full text-sm text-ink-muted">
        {vi
          ? 'Chờ chủ shop duyệt. Bạn sẽ nhận hàng khi phiếu chuyển sang Chờ hàng về kho.'
          : 'Waiting for the store owner to decide. You receive the goods once the slip moves to Awaiting receipt.'}
      </p>
    )
  } else if (slip.status === 'awaiting_receipt' || slip.status === 'received' || moreToDo > 0) {
    const warehouse = slip.status === 'awaiting_receipt' || slip.status === 'received'
    footer = (
      <div className="ret-actions">
        {warehouse ? (
          <p className="text-sm">
            <b>{vi ? 'Bước tiếp theo' : 'Next step'}: </b>
            {slip.status === 'awaiting_receipt'
              ? vi ? 'kho nhận hàng ở tab Hoàn hàng, mục Chờ nhận.' : 'the warehouse receives the goods in Returns, To receive.'
              : vi ? 'kho kiểm hàng và thùng ở tab Hoàn hàng, mục Chờ kiểm.' : 'the warehouse inspects goods and packaging in Returns, To inspect.'}
          </p>
        ) : null}
        <div className="flex flex-wrap items-center gap-2">
          {moreToDo > 0 ? (
            <Button size="lg" onClick={onNextToDo}>{vi ? `Phiếu cần xử lý tiếp theo, còn ${moreToDo}` : `Next slip to handle, ${moreToDo} left`}</Button>
          ) : null}
          {warehouse && canOpenWarehouse ? (
            <Button size="lg" variant={moreToDo > 0 ? 'secondary' : 'primary'} onClick={onOpenWarehouse}>{vi ? 'Xác nhận hoàn hàng' : 'Confirm return'}</Button>
          ) : null}
        </div>
      </div>
    )
  }
  const replacementFailed = slip.type === 'exchange' && slip.status === 'closed' && slip.replacementStatus === 'failed'
  if (replacementFailed && canDecide) {
    footer = (
      <div className="ret-actions">
        <p className="text-sm font-semibold text-danger">
          {vi ? 'Chưa tạo được đơn thay thế' : 'The replacement order was not created'}
          {slip.replacementError ? `: ${slip.replacementError}` : ''}
        </p>
        <div>
          <Button size="lg" loading={busy} onClick={onRecreate}>{vi ? 'Tạo lại đơn thay thế' : 'Recreate replacement'}</Button>
        </div>
      </div>
    )
  }

  const items = (
    <section>
      <h3>{vi ? 'Sản phẩm' : 'Items'}</h3>
      <ul className="grid gap-3">
        {slip.items.map((item, index) => (
          <li key={`${item.sellerSku}-${item.reasonCode}-${index}`} className="text-sm">
            <p className="flex items-baseline justify-between gap-3 font-semibold">
              <span className="min-w-0 [overflow-wrap:anywhere]">{item.name ?? item.sellerSku}</span>
              {typeof item.refundAmount === 'number' ? <span className="shrink-0 tabular-nums">{vnd(item.refundAmount)}</span> : null}
            </p>
            <p className="text-ink-muted">
              {item.variation ? `${item.variation}, ` : ''}
              {typeof item.unitPrice === 'number' ? `${vnd(item.unitPrice)} ` : ''}× {item.quantity}
            </p>
            {item.name ? <p className="font-mono text-xs text-ink-subtle">{item.sellerSku}</p> : null}
            {item.reasonLabel ? <p className="mt-1 text-ink-muted">{vi ? 'Lý do' : 'Reason'}: <span className="font-medium text-ink">{item.reasonLabel}</span></p> : null}
          </li>
        ))}
      </ul>
      {slip.customerNote ? (
        <blockquote className="mt-3 rounded-md bg-surface-alt px-3 py-2 text-sm [overflow-wrap:anywhere]">
          <b>{vi ? 'Khách ghi: ' : 'Customer note: '}</b>{slip.customerNote}
        </blockquote>
      ) : null}
    </section>
  )

  const exchange =
    slip.exchangeItems.length > 0 || (slip.replacementStatus && slip.replacementStatus !== 'none') ? (
      <section>
        <h3>{vi ? 'Đổi sang' : 'Exchange for'}</h3>
        {slip.exchangeItems.map((item) => (
          <p key={item.sellerSku} className="text-sm"><span className="font-mono text-xs font-semibold">{item.sellerSku}</span> × {item.quantity}</p>
        ))}
        <p className={replacementFailed ? 'text-sm font-semibold text-danger' : 'text-sm text-ink-muted'}>
          {slip.replacementStatus === 'created'
            ? vi ? 'Đơn thay thế đã tạo' : 'Replacement order created'
            : replacementFailed
              ? `${vi ? 'Chưa tạo được đơn thay thế' : 'Replacement order not created'}${slip.replacementError ? `: ${slip.replacementError}` : ''}`
              : vi ? 'Đơn thay thế được tạo khi kho kiểm xong' : 'The replacement is created after inspection'}
          {slip.replacementGroupCode ? <>, <span className="font-mono text-xs">{displayRef(slip.replacementGroupCode)}</span></> : null}
        </p>
      </section>
    ) : null

  const inspection =
    slip.inspection.length > 0 ? (
      <section>
        <h3>{vi ? 'Kết quả kiểm' : 'Inspection'}</h3>
        <ul className="grid gap-1.5 text-sm">
          {slip.inspection.map((line, index) => (
            <li key={index}>
              {slip.items.length > 1 ? `${slip.items.find((item) => item.sellerSku === line.sellerSku)?.name ?? line.sellerSku} × ${line.quantity}: ` : ''}
              <span className="font-medium">{INSPECTION_LABELS[line.result]?.[lang] ?? line.result}</span>
              {line.binCode ? <span className="font-mono text-xs whitespace-nowrap text-ink-muted"> {line.binCode}</span> : null}
              {line.note ? <span className="block text-xs text-ink-subtle">{line.note}</span> : null}
            </li>
          ))}
          <li>
            <span className="text-ink-muted">{vi ? 'Khách gửi về bằng: ' : 'Sent back in: '}</span>
            {slip.boxState ? BOX_STATE_LABELS[slip.boxState]?.[lang] : vi ? 'Chưa ghi' : 'Not recorded'}
          </li>
        </ul>
      </section>
    ) : null

  const cost = slip.cost ? <ReturnCostSection key={slip.id} slip={slip} vi={vi} onSaveFee={onSaveFee} onDirty={setFeeDirty} /> : null
  // Phiếu đã có phép tính thì xem tiền trước; phiếu còn phải quyết định thì xem hàng và tiền hoàn trước.
  const costFirst = slip.status === 'closed' && (slip.cost?.status === 'ready' || slip.cost?.status === 'missing_fee' || slip.cost?.status === 'pending')
  const goods = (
    <div className="ret-pair">
      {items}
      <div>
        <Refund slip={slip} vi={vi} />
        {exchange}
        {inspection}
      </div>
    </div>
  )
  const timeline = slip.timeline ?? []

  return (
    <Drawer
      open
      onClose={onClose}
      dirty={feeDirty || (parcel?.dirty ?? false)}
      busy={busy}
      className="ret-drawer max-w-[40rem]"
      closeLabel={vi ? 'Đóng' : 'Close'}
      title={slipTitle(slip, vi)}
      description={
        <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
          <span className="font-mono text-xs font-semibold text-ink">{slip.rmaCode}</span>
          <StatusBadge domain="return" status={slip.status} locale={lang} />
          <span>{typeLabel}</span>
        </span>
      }
      footer={footer}
    >
      <div ref={body} tabIndex={-1} className="ret-body" onKeyDown={onKeyDown}>
        {position ? (
          <div className="flex flex-wrap items-center gap-2 whitespace-nowrap">
            <Button size="sm" variant="secondary" icon={<ChevronLeft />} disabled={!canPrev} onClick={() => step(-1)}>{vi ? 'Phiếu trước' : 'Previous'}</Button>
            <Button size="sm" variant="secondary" disabled={!canNext} onClick={() => step(1)}>{vi ? 'Phiếu sau' : 'Next'}<ChevronRight /></Button>
            <span className="ml-auto text-xs text-ink-subtle tabular-nums">{vi ? `${position.index + 1} trên ${position.count}` : `${position.index + 1} of ${position.count}`}</span>
          </div>
        ) : null}
        {error ? (
          <div role="alert" className="flex flex-wrap items-center gap-3 rounded-md bg-danger-soft px-3 py-2 text-sm text-danger">
            <span className="min-w-0 flex-1">{error}</span>
            <Button size="sm" variant="secondary" onClick={onRetry}>{vi ? 'Thử lại' : 'Try again'}</Button>
          </div>
        ) : null}
        {parcel?.body}
        {canDecide ? <NewOrderSection key={slip.id} slip={slip} busy={busy} vi={vi} onCreate={onNewOrder} onDecline={onDeclineOrder} onRecheck={onRetry} /> : null}
        {costFirst ? <>{cost}{goods}</> : <>{goods}{cost}</>}

        <section>
          <h3>{vi ? 'Dòng thời gian' : 'Timeline'}</h3>
          {timeline.length === 0 ? (
            <p className="text-sm text-ink-subtle">{loading ? (vi ? 'Đang tải…' : 'Loading…') : vi ? 'Chưa có dữ liệu' : 'No data'}</p>
          ) : (
            <ol className="ret-steps">
              {momentsOf(slip, timeline).map((moment) => (
                <li key={moment.step} data-todo={!moment.done || undefined}>
                  <b>{STEPS[moment.step][lang]}</b>
                  <span>
                    {moment.done
                      ? [moment.at ? vnDateTime(moment.at) : vi ? 'Không ghi giờ' : 'Time not recorded', moment.byName].filter(Boolean).join(', ')
                      : vi ? 'Chưa làm' : 'Not yet'}
                  </span>
                </li>
              ))}
            </ol>
          )}
          {slip.decisionNote ? (
            <p className="mt-2 text-sm [overflow-wrap:anywhere]"><b>{vi ? 'Ghi chú quyết định: ' : 'Decision note: '}</b>{slip.decisionNote}</p>
          ) : null}
        </section>

        <section>
          <h3>{vi ? 'Thông tin phiếu' : 'Slip details'}</h3>
          <dl className="ret-facts">
            <div><dt>{vi ? 'Đơn' : 'Order'}</dt><dd className="font-mono text-xs">{slip.orderCodes?.length ? slip.orderCodes.join(', ') : vi ? 'Chưa có mã' : 'No code'}</dd></div>
            <div><dt>{vi ? 'Nhóm đơn' : 'Group'}</dt><dd className="font-mono text-xs">{displayRef(slip.orderGroupCode)}</dd></div>
            <div><dt>{vi ? 'Sàn' : 'Platform'}</dt><dd>{platformName(slip.platform) || slip.platform || 'website'}</dd></div>
            {slip.source === 'marketplace' ? (
              <div><dt>{vi ? 'Khách tự yêu cầu' : 'Requested by customer'}</dt><dd>{slip.externalRef ? `#${slip.externalRef}` : vi ? 'Trên website' : 'On the website'}</dd></div>
            ) : null}
          </dl>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" icon={<Printer />} onClick={() => onPrint('slip')}>{vi ? 'In phiếu trả hàng' : 'Print RMA slip'}</Button>
            <Button size="sm" variant="secondary" icon={<Printer />} onClick={() => onPrint('label')}>{vi ? 'In nhãn trả hàng' : 'Print return label'}</Button>
          </div>
        </section>

        {canDecide && slip.status === 'awaiting_receipt' ? (
          <section>
            <h3>{vi ? 'Hủy phiếu' : 'Cancel slip'}</h3>
            {noteBox(vi ? 'Lý do hủy phiếu' : 'Cancel reason', vi ? 'Khách không gửi hàng về' : 'The customer did not send it back')}
            <Button variant="secondary" className="mt-2 text-danger" disabled={busy} icon={<XCircle />} onClick={() => decide('cancel')}>{vi ? 'Hủy phiếu' : 'Cancel slip'}</Button>
          </section>
        ) : null}
      </div>
    </Drawer>
  )
}
