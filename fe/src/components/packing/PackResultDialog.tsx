import type { ReactElement } from 'react'
import { CircleCheck, Printer } from 'lucide-react'
import type { PackResult } from '../../lib/pack-result'
import { formatKg } from '../../utils/units'
import { PhotoThumbs } from '../ui/PhotoThumbs'
import { Button } from '../ui/Button'
import { Modal } from '../ui/Modal'

/**
 * Hộp giữa màn hình khi cả nhóm đã đóng xong. Phía sau hộp đã là tab "Đã đóng gói"
 * với đúng đơn này, nên đóng hộp là thấy ngay phần in vận đơn.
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
  if (!result) return null
  const count = String(result.parcels.length)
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
          ? `${result.label}: ${count} kiện đã niêm phong. Nhãn in được sau khi đơn có vận đơn.`
          : `${result.label}: ${count} parcel(s) sealed. Labels print once a shipment exists.`
      }
      footer={
        <>
          <Button variant="secondary" onClick={onPackNext}>
            {vi ? 'Đóng gói đơn tiếp' : 'Pack the next one'}
          </Button>
          <Button data-autofocus icon={<Printer aria-hidden />} onClick={onClose}>
            {vi ? 'Tới phần in vận đơn' : 'Go to labels'}
          </Button>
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
              <p className="text-sm tabular-nums text-ink">
                {parcel.weightKg == null ? '' : formatKg(parcel.weightKg)}
              </p>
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
    </Modal>
  )
}
