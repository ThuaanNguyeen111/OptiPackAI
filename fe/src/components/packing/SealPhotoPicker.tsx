import { useState, type ReactElement } from 'react'
import { Camera, X } from 'lucide-react'
import { uploadProofPhotos } from '../../api/proof-photos.api'
import { formatApiError } from '../../lib/api'
import { PhotoThumbs } from '../ui/PhotoThumbs'
import { Button } from '../ui/Button'
import { CameraCapture } from '../proof/CameraCapture'
import { canUseCamera } from '../proof/camera'

const MAX_PHOTOS = 3

/**
 * 13/11/2026 — Ảnh bằng chứng lúc niêm phong kiện. Chỉ để người xem đối chiếu khi có
 * khiếu nại; hệ thống không chấm ảnh. `required` theo cài đặt "bắt buộc ảnh khi niêm phong".
 */
export function SealPhotoPicker({
  value,
  onChange,
  required,
  vi,
  disabled,
  id,
  error: problem,
  onBusyChange,
}: {
  value: string[]
  onChange: (urls: string[]) => void
  required: boolean
  vi: boolean
  disabled?: boolean
  /** Để nơi gọi đưa người dùng tới đây khi thiếu ảnh. */
  id?: string
  /** Lỗi do nơi gọi phát hiện lúc bấm niêm phong. */
  error?: string | null
  /** Đang tải ảnh lên — nơi gọi khoá nút niêm phong để không gửi thiếu ảnh. */
  onBusyChange?: (busy: boolean) => void
}): ReactElement {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [cameraOpen, setCameraOpen] = useState(false)
  const room = MAX_PHOTOS - value.length

  async function uploadCapture(file: File) {
    setCameraOpen(false)
    setBusy(true)
    onBusyChange?.(true)
    setError(null)
    try {
      const urls = await uploadProofPhotos([file])
      onChange([...value, ...urls])
    } catch (err: unknown) {
      setError(formatApiError(err))
    } finally {
      setBusy(false)
      onBusyChange?.(false)
    }
  }

  return (
    <div
      id={id}
      tabIndex={-1}
      className={`mt-2 space-y-1.5 ${problem ? 'rounded-lg border border-danger bg-danger-soft p-2' : ''}`}
    >
      <div className="flex flex-wrap items-center gap-2">
        {canUseCamera() ? (
          <Button
            data-seal-camera
            variant="secondary"
            size="sm"
            className="text-xs"
            disabled={disabled || room <= 0}
            loading={busy}
            icon={<Camera />}
            onClick={() => setCameraOpen(true)}
          >
            {vi ? `Chụp ảnh kiện (${String(value.length)}/${String(MAX_PHOTOS)})` : `Take parcel photo (${String(value.length)}/${String(MAX_PHOTOS)})`}
          </Button>
        ) : (
          <span className="text-xs text-ink-muted">
            {vi ? 'Mở trang bằng HTTPS trên thiết bị có camera để chụp ảnh kiện.' : 'Open this page over HTTPS on a device with a camera to take parcel photos.'}
          </span>
        )}
        {required && value.length === 0 && !problem ? (
          <span className="text-xs text-ink-muted">{vi ? 'Bắt buộc ít nhất 1 ảnh.' : 'At least 1 photo required.'}</span>
        ) : null}
      </div>
      {value.length > 0 ? (
        <div className="flex items-start gap-1">
          <PhotoThumbs urls={value} alt={vi ? 'Ảnh kiện' : 'Parcel photo'} size="h-14 w-14" />
          <Button
            variant="ghost"
            size="sm"
            iconOnly
            aria-label={vi ? 'Bỏ ảnh vừa chụp' : 'Remove photos'}
            disabled={disabled || busy}
            onClick={() => onChange([])}
          >
            <X />
          </Button>
        </div>
      ) : null}
      {problem ? (
        <p role="alert" className="text-xs font-medium text-danger">
          {problem}
        </p>
      ) : null}
      {error ? <p className="text-xs text-danger">{error}</p> : null}
      {cameraOpen ? (
        <CameraCapture
          vi={vi}
          onCapture={(file) => void uploadCapture(file)}
          onClose={() => setCameraOpen(false)}
        />
      ) : null}
    </div>
  )
}
