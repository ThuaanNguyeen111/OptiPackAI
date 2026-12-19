import { useEffect, useState } from 'react'
import {
  approveReceipt,
  cancelReceipt,
  getReceiptActions,
  requestReceiptRetake,
  resubmitReceiptPhotos,
} from '../../api/warehouse.api'
import { uploadReceiptPhotos } from '../../api/receipt-evidence.api'
import { formatApiError } from '../../lib/api'
import { formatDateTime } from '../../utils/format'
import type { ReceiptActions, StockReceiptRecord } from '../../types/warehouse-admin'
import { Alert } from '../ui/Alert'
import { Button } from '../ui/Button'
import { Textarea } from '../ui/Input'
import { useConfirm } from '../ui/use-confirm'
import { ProofPhotoPicker } from '../proof/ProofPhotoPicker'

const MIN_CANCEL_REASON = 5

type Mode = 'idle' | 'retake' | 'cancel'

/**
 * Duyệt / yêu cầu chụp lại / huỷ phiếu (Admin, Chủ cửa hàng) và gửi ảnh mới (Admin, nhân viên kho).
 * Nút nào hiện do BE quyết định qua `GET .../actions`.
 */
export function ReceiptActionsPanel({
  vi,
  warehouseId,
  receipt,
  canDecide,
  canResubmit,
  onChanged,
}: {
  vi: boolean
  warehouseId: string
  receipt: StockReceiptRecord
  canDecide: boolean
  canResubmit: boolean
  onChanged: (next: StockReceiptRecord, message: string) => void
}) {
  const t = (a: string, b: string) => (vi ? a : b)
  const cancelled = receipt.status === 'cancelled'
  const awaitingRetake = Boolean(receipt.retakeRequestedAt)
  const [actions, setActions] = useState<{ id: string; value: ReceiptActions } | null>(null)
  const [mode, setMode] = useState<Mode>('idle')
  const [text, setText] = useState('')
  const [files, setFiles] = useState<File[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const current = actions?.id === receipt.id ? actions.value : null
  const { confirm, confirmDialog } = useConfirm()

  useEffect(() => {
    if (!canDecide || cancelled) return
    let alive = true
    getReceiptActions(warehouseId, receipt.id)
      .then((value) => {
        if (alive) setActions({ id: receipt.id, value })
      })
      .catch((err: unknown) => {
        if (alive) setError(formatApiError(err))
      })
    return () => {
      alive = false
    }
  }, [canDecide, cancelled, warehouseId, receipt.id, receipt.reviewedAt, receipt.retakeRequestedAt])

  async function run(task: () => Promise<StockReceiptRecord>, message: string) {
    setBusy(true)
    setError(null)
    try {
      const next = await task()
      setMode('idle')
      setText('')
      setFiles([])
      onChanged(next, message)
    } catch (err: unknown) {
      setError(formatApiError(err))
    } finally {
      setBusy(false)
    }
  }

  const code = receipt.receiptCode

  async function confirmApprove() {
    const ok = await confirm({
      title: t(`Duyệt phiếu ${code}?`, `Approve ${code}?`),
      message: t(
        'Phiếu được đánh dấu đã kiểm. Tồn kho không thay đổi.',
        'The receipt is marked as reviewed. Stock does not change.',
      ),
      confirmLabel: t('Duyệt phiếu', 'Approve'),
      cancelLabel: t('Xem lại', 'Review again'),
    })
    if (ok) await run(() => approveReceipt(warehouseId, receipt.id), t(`Đã duyệt phiếu ${code}.`, `Approved ${code}.`))
  }

  async function confirmCancel() {
    const reason = text.trim()
    const ok = await confirm({
      title: t(`Huỷ phiếu ${code}?`, `Cancel ${code}?`),
      message: t(
        `Tồn kho của phiếu sẽ bị trừ lại và nhân viên được báo lập lại phiếu. Không hoàn tác được. Lý do: ${reason}`,
        `The stock of this receipt will be removed and staff asked to redo it. This cannot be undone. Reason: ${reason}`,
      ),
      confirmLabel: t('Huỷ phiếu', 'Cancel receipt'),
      cancelLabel: t('Giữ phiếu', 'Keep receipt'),
      danger: true,
    })
    if (ok) await run(() => cancelReceipt(warehouseId, receipt.id, reason), t(`Đã huỷ phiếu ${code}.`, `Cancelled ${code}.`))
  }

  if (cancelled) {
    return (
      <Alert tone="danger">
        {t('Phiếu đã huỷ', 'Receipt cancelled')}
        {receipt.cancelledAt ? ` · ${formatDateTime(receipt.cancelledAt)}` : ''}
        {receipt.cancelReason ? `. ${t('Lý do', 'Reason')}: ${receipt.cancelReason}` : ''}
      </Alert>
    )
  }

  return (
    <div className="space-y-2">
      {confirmDialog}
      {awaitingRetake ? (
        <Alert tone="warning">
          {t('Đang chờ ảnh phiếu chụp lại', 'Waiting for a retaken slip photo')}
          {receipt.retakeNote ? `: ${receipt.retakeNote}` : '.'}
        </Alert>
      ) : receipt.retakeSubmittedAt && !receipt.reviewedAt ? (
        <Alert tone="info">
          {t(
            `Đã gửi ảnh mới lúc ${formatDateTime(receipt.retakeSubmittedAt)}, chờ duyệt.`,
            `New photo sent ${formatDateTime(receipt.retakeSubmittedAt)}, awaiting approval.`,
          )}
        </Alert>
      ) : null}

      {(receipt.previousPhotoUrls ?? []).length > 0 ? (
        <div>
          <p className="text-xs text-ink-muted">{t('Ảnh cũ đã thay', 'Replaced photos')}</p>
          <div className="mt-1 flex flex-wrap gap-2">
            {(receipt.previousPhotoUrls ?? []).map((url) => (
              <a key={url} href={url} target="_blank" rel="noreferrer">
                <img src={url} alt={t('Ảnh phiếu cũ', 'Old slip photo')} className="h-14 w-14 rounded border border-line object-cover opacity-70" />
              </a>
            ))}
          </div>
        </div>
      ) : null}

      {canResubmit && awaitingRetake ? (
        <div className="space-y-2 rounded-md border border-line p-3">
          <ProofPhotoPicker vi={vi} files={files} onChange={setFiles} label={t('Ảnh phiếu mới', 'New slip photos')} required disabled={busy} />
          <Button
            size="sm"
            loading={busy}
            disabled={busy || files.length === 0}
            onClick={() =>
              void run(
                async () => resubmitReceiptPhotos(warehouseId, receipt.id, await uploadReceiptPhotos(files)),
                t(`Đã gửi ảnh mới cho phiếu ${code}.`, `Sent new photos for ${code}.`),
              )
            }
          >
            {t('Gửi ảnh phiếu mới', 'Send new photos')}
          </Button>
        </div>
      ) : null}

      {canDecide && current ? (
        mode === 'idle' ? (
          <div className="flex flex-wrap gap-2">
            {current.canApprove ? (
              <Button
                size="sm"
                loading={busy}
                disabled={busy}
                onClick={() => void confirmApprove()}
              >
                {t('Duyệt', 'Approve')}
              </Button>
            ) : null}
            {current.canRequestRetake ? (
              <Button size="sm" variant="secondary" disabled={busy} onClick={() => setMode('retake')}>
                {t('Yêu cầu chụp lại', 'Request retake')}
              </Button>
            ) : null}
            {current.canCancel ? (
              <Button size="sm" variant="secondary" className="text-danger hover:text-danger" disabled={busy} onClick={() => setMode('cancel')}>
                {t('Huỷ phiếu', 'Cancel receipt')}
              </Button>
            ) : current.unitsOut > 0 ? (
              <p className="w-full text-xs text-ink-muted">
                {t(
                  `Không huỷ được: đã có ${current.unitsOut} cái của phiếu rời ô.`,
                  `Cannot cancel: ${current.unitsOut} items have already left the bin.`,
                )}
              </p>
            ) : null}
          </div>
        ) : (
          <div className="space-y-2 rounded-md border border-line p-3">
            <Textarea
              label={mode === 'cancel' ? t('Lý do huỷ', 'Cancel reason') : t('Ghi chú cho nhân viên', 'Note for staff')}
              hint={
                mode === 'cancel'
                  ? t('Huỷ sẽ trừ tồn của phiếu và báo nhân viên lập lại.', 'Removes the stock of this receipt and asks staff to redo it.')
                  : t('Tồn không đổi. Nhân viên được báo để chụp lại.', 'Stock is unchanged. Staff are notified.')
              }
              placeholder={mode === 'cancel' ? t('VD: Ảnh không phải phiếu giao hàng', 'e.g. Photo is not a delivery slip') : t('VD: Ảnh mờ, chụp rõ cả phiếu', 'e.g. Blurry, retake the whole slip')}
              required={mode === 'cancel'}
              maxLength={500}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
            <div className="flex gap-2">
              <Button
                size="sm"
                variant={mode === 'cancel' ? 'danger' : 'primary'}
                loading={busy}
                disabled={busy || (mode === 'cancel' && text.trim().length < MIN_CANCEL_REASON)}
                onClick={() =>
                  void (mode === 'cancel'
                    ? confirmCancel()
                    : run(
                        () => requestReceiptRetake(warehouseId, receipt.id, text.trim() || undefined),
                        t(`Đã yêu cầu chụp lại ảnh phiếu ${code}.`, `Requested a retake for ${code}.`),
                      ))
                }
              >
                {mode === 'cancel' ? t('Huỷ phiếu', 'Cancel receipt') : t('Gửi yêu cầu', 'Send request')}
              </Button>
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => setMode('idle')}>
                {t('Quay lại', 'Back')}
              </Button>
            </div>
          </div>
        )
      ) : null}

      {error ? <Alert tone="danger">{error}</Alert> : null}
    </div>
  )
}
