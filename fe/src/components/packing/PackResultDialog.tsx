import { useState, type ReactElement } from 'react'
import { CircleCheck, Tag } from 'lucide-react'
import { groupLabelPath } from '../../api/packing-plan.api'
import { openShippingDocument } from '../../api/shipping.api'
import { formatApiError } from '../../lib/api'
import type { PackResult } from '../../lib/pack-result'
import { formatKg } from '../../utils/units'
import { PhotoThumbs } from '../ui/PhotoThumbs'
import { Button } from '../ui/Button'
import { Modal } from '../ui/Modal'

/**
 * Hộp giữa màn hình khi cả nhóm đã đóng xong — bước cuối của Đang đóng gói (AOFP-518): in tem mã nhóm
 * dán lên từng kiện, bấm Xong là thấy nhóm ở tab "Đã đóng gói" (đã chuyển sẵn phía sau hộp).
 */
export function PackResultDialog({
  result,
  vi,
  onClose,
  onPackNext,
}: {
  result: PackResult | null
  vi: boolean
  onClose: () => void
  /** Quay lại hàng đợi đang đóng để làm đơn tiếp theo. */
  onPackNext: () => void
}): ReactElement | null {
  const [busy, setBusy] = useState(false)
  const [printed, setPrinted] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  if (!result) return null
  const count = String(result.parcels.length)
  const groupId = result.groupId

  async function print(parcelNo?: number): Promise<void> {
    setBusy(true)
    setProblem(null)
    try {
      await openShippingDocument(groupLabelPath(groupId, parcelNo))
      if (parcelNo == null) setPrinted(true)
    } catch (err: unknown) {
      setProblem(formatApiError(err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal
      open
      onClose={onClose}
      size="md"
      closeLabel={vi ? 'Đóng' : 'Close'}
      icon={<CircleCheck aria-hidden className="text-success" />}
      title={vi ? 'Đã đóng gói xong' : 'Packing complete'}
      description={
        vi
          ? `${result.label}: ${count} kiện đã niêm phong. In tem mã nhóm, dán lên từng kiện rồi để ở khu chờ giao. Điều phối đã được báo.`
          : `${result.label}: ${count} parcel(s) sealed. Print the group label, stick it on each parcel and leave them at the handover area. The coordinator has been notified.`
      }
      footer={
        <>
          <Button variant="secondary" onClick={onPackNext}>
            {vi ? 'Đóng gói đơn tiếp' : 'Pack the next one'}
          </Button>
          {printed ? (
            <Button data-autofocus icon={<CircleCheck aria-hidden />} onClick={onClose}>
              {vi ? 'Xong, sang Đã đóng gói' : 'Done, go to Packed'}
            </Button>
          ) : (
            <Button data-autofocus icon={<Tag aria-hidden />} loading={busy} onClick={() => void print()}>
              {vi ? `In tem mã nhóm (${count} kiện)` : `Print group labels (${count})`}
            </Button>
          )}
        </>
      }
    >
      <ul className="divide-y divide-line rounded-lg border border-line">
        {result.parcels.map((parcel) => (
          <li key={parcel.parcelNo} className="space-y-2 px-3 py-2.5">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
              <p className="text-sm text-ink">
                <span className="font-semibold">
                  {vi ? 'Kiện' : 'Parcel'} {String(parcel.parcelNo)}
                </span>{' '}
                <span className="font-mono text-xs text-ink-muted">{parcel.boxCode}</span>
              </p>
              <div className="flex items-center gap-3">
                <p className="text-sm tabular-nums text-ink">
                  {parcel.weightKg == null ? '' : formatKg(parcel.weightKg)}
                </p>
                <Button
                  size="sm"
                  variant="ghost"
                  icon={<Tag aria-hidden />}
                  disabled={busy}
                  aria-label={vi ? `In lại tem kiện ${String(parcel.parcelNo)}` : `Reprint label for parcel ${String(parcel.parcelNo)}`}
                  onClick={() => void print(parcel.parcelNo)}
                >
                  {vi ? 'In tem' : 'Label'}
                </Button>
              </div>
            </div>
            {parcel.photoUrls.length > 0 ? (
              <div className="flex flex-wrap items-center gap-2">
                <PhotoThumbs urls={parcel.photoUrls} alt={vi ? 'Ảnh niêm phong' : 'Seal photo'} size="h-12 w-12" />
                <span className="text-xs text-ink-muted">
                  {String(parcel.photoUrls.length)} {vi ? 'ảnh đã lưu' : 'photo(s) saved'}
                </span>
              </div>
            ) : (
              <p className="text-xs font-medium text-warning">{vi ? 'Không có ảnh đóng gói' : 'No packing photo'}</p>
            )}
          </li>
        ))}
      </ul>
      {problem ? (
        <p role="alert" className="mt-3 rounded-md bg-warning-soft px-3 py-2 text-sm text-warning">
          {problem}
        </p>
      ) : null}
    </Modal>
  )
}
