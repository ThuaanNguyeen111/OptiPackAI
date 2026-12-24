import { useState } from 'react'
import type { ParcelLoss, Shipment } from '../../types/shipments'
import { formatCurrency } from '../../utils/format'
import { Badge } from '../ui/Badge'
import { Button } from '../ui/Button'
import { Textarea } from '../ui/Input'
import { useConfirm } from '../ui/use-confirm'

const NOTE_MIN = 5

type Props = {
  shipment: Shipment
  vi: boolean
  busy: boolean
  /** Điều phối và Admin; người khác chỉ xem. */
  canAct: boolean
  onConfirmLost: (parcelNo: number, note: string) => Promise<boolean>
  onAnswer: (lossId: string, decision: 'resend' | 'decline') => Promise<boolean>
}

function itemsText(loss: ParcelLoss): string {
  return loss.items.map((item) => `${item.sku} ×${String(item.quantity)}`).join(', ')
}

function stateBadge(loss: ParcelLoss, vi: boolean) {
  if (loss.state === 'waiting') return <Badge tone="warning">{vi ? 'Chờ khách chọn' : 'Waiting for the customer'}</Badge>
  if (loss.state === 'resending') return <Badge tone="info">{vi ? 'Gửi lại' : 'Resending'}</Badge>
  return <Badge>{vi ? 'Không gửi lại' : 'Not resending'}</Badge>
}

/** Hãng làm mất kiện: Điều phối xác nhận, ghi câu trả lời của khách thay khi khách không chọn trên website. */
export function LostParcelPanel({ shipment, vi, busy, canAct, onConfirmLost, onAnswer }: Props) {
  const [editing, setEditing] = useState<number | null>(null)
  const [note, setNote] = useState('')
  const { confirm, confirmDialog } = useConfirm()
  const parcels = (shipment.carrierParcels ?? []).filter((parcel) => parcel.canConfirmLost || parcel.lostConfirmedAt)
  if (parcels.length === 0) return null

  const answer = async (loss: ParcelLoss, decision: 'resend' | 'decline') => {
    const accepted = await confirm(
      decision === 'resend'
        ? {
            title: vi ? 'Khách muốn gửi lại hàng?' : 'The customer wants a resend?',
            message: vi
              ? `Hệ thống tạo đơn gửi lại ${itemsText(loss)}. Kho sẽ lấy hàng và đóng gói như đơn thường.`
              : `A resend order for ${itemsText(loss)} is created and handled like a normal order.`,
            confirmLabel: vi ? 'Tạo đơn gửi lại' : 'Create resend order',
            cancelLabel: vi ? 'Quay lại' : 'Back',
          }
        : {
            title: vi ? 'Khách không nhận hàng nữa?' : 'The customer no longer wants it?',
            message: vi
              ? `${itemsText(loss)} sẽ không gửi lại và không tính tiền. Không đổi lại được sau khi lưu.`
              : `${itemsText(loss)} will not be resent or charged. This cannot be undone.`,
            confirmLabel: vi ? 'Không gửi lại' : 'Do not resend',
            cancelLabel: vi ? 'Quay lại' : 'Back',
            danger: true,
          },
    )
    if (accepted) await onAnswer(loss.id, decision)
  }

  return (
    <section
      aria-label={vi ? 'Kiện bị mất hoặc hỏng' : 'Lost or damaged parcels'}
      className="divide-y divide-line rounded-lg border border-danger/40 bg-surface text-xs"
    >
      {parcels.map((parcel) => (
        <div key={parcel.parcelNo} className="space-y-2 p-3">
          <p className="font-semibold text-danger">
            {vi ? `Kiện ${String(parcel.parcelNo)}: ` : `Parcel ${String(parcel.parcelNo)}: `}
            {parcel.lostConfirmedAt
              ? vi ? 'đã xác nhận mất' : 'confirmed lost'
              : vi ? `hãng báo ${(parcel.carrierStatusLabel ?? 'mất hàng').toLowerCase()}` : 'the carrier reported it lost or damaged'}
          </p>

          {parcel.canConfirmLost ? (
            !canAct ? null : editing === parcel.parcelNo ? (
              <div className="space-y-2">
                <label className="block space-y-1">
                  <span className="font-medium text-ink">{vi ? 'Hãng trả lời thế nào?' : 'What did the carrier say?'}</span>
                  <Textarea
                    rows={2}
                    maxLength={500}
                    value={note}
                    onChange={(event) => setNote(event.target.value)}
                    placeholder={vi ? 'VD: GHN xác nhận không tìm thấy kiện' : 'E.g. GHN confirmed the parcel cannot be found'}
                  />
                </label>
                <p className="text-ink-muted">
                  {vi
                    ? 'Sau khi xác nhận, Chủ cửa hàng nhận thông báo và khách được hỏi có muốn gửi lại không. Không đổi lại được.'
                    : 'The store owner is notified and the customer is asked about a resend. This cannot be undone.'}
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="danger"
                    disabled={busy || note.trim().length < NOTE_MIN}
                    onClick={() => {
                      void onConfirmLost(parcel.parcelNo, note.trim()).then((ok) => {
                        if (ok) {
                          setEditing(null)
                          setNote('')
                        }
                      })
                    }}
                  >
                    {vi ? 'Xác nhận mất kiện' : 'Confirm lost'}
                  </Button>
                  <Button size="sm" variant="secondary" disabled={busy} onClick={() => setEditing(null)}>
                    {vi ? 'Thôi' : 'Cancel'}
                  </Button>
                </div>
              </div>
            ) : (
              <Button size="sm" variant="secondary" disabled={busy} onClick={() => { setNote(''); setEditing(parcel.parcelNo) }}>
                {vi ? 'Xác nhận mất kiện' : 'Confirm lost'}
              </Button>
            )
          ) : null}

          {parcel.lostNote ? <p className="text-ink-muted">{vi ? 'Ghi chú: ' : 'Note: '}{parcel.lostNote}</p> : null}

          {(parcel.losses ?? []).map((loss) => (
            <div key={loss.id} className="space-y-2">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <p className="min-w-0 break-words text-ink">
                  {itemsText(loss)} · {formatCurrency(loss.amountVnd)}
                </p>
                {stateBadge(loss, vi)}
              </div>
              {loss.state === 'waiting' ? (
                <>
                  <p className="text-ink-muted">
                    {vi
                      ? 'Khách tự chọn trên website. Nếu khách trả lời qua điện thoại, ghi thay ở đây.'
                      : 'The customer chooses on the website. Record the answer here if they reply by phone.'}
                    {loss.inStock ? '' : vi ? ' Kho đang không đủ hàng để gửi lại.' : ' Not enough stock to resend right now.'}
                  </p>
                  {canAct ? (
                    <div className="flex flex-wrap gap-2">
                      <Button size="sm" variant="secondary" disabled={busy} onClick={() => void answer(loss, 'resend')}>
                        {vi ? 'Khách muốn gửi lại' : 'Wants a resend'}
                      </Button>
                      <Button size="sm" variant="ghost" disabled={busy} onClick={() => void answer(loss, 'decline')}>
                        {vi ? 'Khách không nhận nữa' : 'No longer wants it'}
                      </Button>
                    </div>
                  ) : null}
                </>
              ) : (
                <p className="text-ink-muted">
                  {loss.byCustomer ? (vi ? 'Khách tự chọn trên website.' : 'Chosen by the customer.') : (vi ? 'Điều phối ghi thay khách.' : 'Recorded by the coordinator.')}
                  {loss.state !== 'resending' ? null : loss.resendOrderCode ? (
                    <> {vi ? 'Đơn gửi lại: ' : 'Resend order: '}<span className="font-mono text-ink">{loss.resendOrderCode}</span></>
                  ) : (
                    vi ? ' Đang tạo đơn gửi lại.' : ' Creating the resend order.'
                  )}
                </p>
              )}
            </div>
          ))}
        </div>
      ))}
      {confirmDialog}
    </section>
  )
}
