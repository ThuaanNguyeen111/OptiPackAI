import { useRef, useState, type ReactElement } from 'react'
import { Camera, X } from 'lucide-react'
import { uploadProofPhotos } from '../../api/proof-photos.api'
import { formatApiError } from '../../lib/api'
import { PhotoThumbs } from '../ui/PhotoThumbs'
import { Button } from '../ui/Button'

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
  const fileRef = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const room = MAX_PHOTOS - value.length

  async function pick(files: FileList | null) {
    if (!files || files.length === 0 || room <= 0) return
    setBusy(true)
    onBusyChange?.(true)
    setError(null)
    try {
      const urls = await uploadProofPhotos(Array.from(files).slice(0, room))
      onChange([...value, ...urls])
    } catch (err: unknown) {
      setError(formatApiError(err))
    } finally {
      setBusy(false)
      onBusyChange?.(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  return (
    <div
      id={id}
      className={`mt-2 space-y-1.5 ${problem ? 'rounded-lg border border-danger bg-danger-soft p-2' : ''}`}
    >
      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          capture="environment"
          multiple
          className="hidden"
          onChange={(e) => void pick(e.target.files)}
        />
        <Button
          variant="secondary"
          size="sm"
          className="text-xs"
          disabled={disabled || room <= 0}
          loading={busy}
          icon={<Camera />}
          onClick={() => fileRef.current?.click()}
        >
          {vi ? `Chụp ảnh kiện (${String(value.length)}/${String(MAX_PHOTOS)})` : `Parcel photo (${String(value.length)}/${String(MAX_PHOTOS)})`}
        </Button>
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
    </div>
  )
}
