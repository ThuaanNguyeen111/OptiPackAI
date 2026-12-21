import { useEffect, useRef, useState, type ReactElement } from 'react'
import { Camera, ImagePlus, Plus } from 'lucide-react'
import { uploadProofPhotos } from '../../api/proof-photos.api'
import { formatApiError } from '../../lib/api'
import { cloudinaryThumb } from '../../lib/cloudinary-thumb'
import { RemovablePhoto } from '../ui/RemovablePhoto'
import { Button } from '../ui/Button'
import { CameraCapture } from '../proof/CameraCapture'
import { CAMERA_BUTTON_CLASS, PICK_BUTTON_CLASS, canUseCamera, usesPhoneCamera } from '../proof/camera'
import { PhoneHandoffButton } from '../proof/PhoneHandoff'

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
  phoneLabel,
  compact,
  addMenu,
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
  /** AOFP-525 — nhãn trên trang chụp của điện thoại (vd "Kiện 2"). */
  phoneLabel?: string
  /** AOFP-526 — nằm trong khung các bước niêm phong: bước đã ghi số ảnh + bắt buộc, nút gọn một hàng. */
  compact?: boolean
  /** 21/12/2026 — hộp Báo hàng hỏng: ô ảnh + 1 nút «Thêm ảnh» mở 3 cách thêm (điện thoại / webcam / ảnh có sẵn). */
  addMenu?: boolean
}): ReactElement {
  const fileRef = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [cameraOpen, setCameraOpen] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const valueRef = useRef(value)
  useEffect(() => {
    valueRef.current = value
  }, [value])
  const room = MAX_PHOTOS - value.length

  async function pick(files: File[]) {
    const room = MAX_PHOTOS - valueRef.current.length
    if (files.length === 0 || room <= 0) return
    setBusy(true)
    onBusyChange?.(true)
    setError(null)
    try {
      const urls = await uploadProofPhotos(files.slice(0, room))
      valueRef.current = [...valueRef.current, ...urls]
      onChange(valueRef.current)
      setMenuOpen(false)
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
      className={`${compact ? 'mt-1.5' : 'mt-2'} space-y-1.5 ${problem ? 'rounded-lg border border-danger bg-danger-soft p-2' : ''}`}
    >
      {addMenu ? (
        <div className="flex flex-wrap items-center gap-2">
          {value.map((url, i) => (
            <RemovablePhoto
              key={url}
              src={cloudinaryThumb(url)}
              href={url}
              alt={`${vi ? 'Ảnh' : 'Photo'} ${String(i + 1)}`}
              imgClassName="size-16 rounded-md object-cover"
              disabled={disabled || busy}
              removeLabel={vi ? `Bỏ ảnh ${String(i + 1)}` : `Remove photo ${String(i + 1)}`}
              onRemove={() => {
                valueRef.current = value.filter((_, j) => j !== i)
                onChange(valueRef.current)
              }}
            />
          ))}
          {room > 0 ? (
            <Button
              variant="secondary"
              aria-expanded={menuOpen}
              disabled={disabled || busy}
              onClick={() => setMenuOpen((open) => !open)}
              className="size-16 h-16 flex-col gap-0.5 border-2 border-dashed px-1 text-xs text-ink-muted"
            >
              <Plus className="size-4" aria-hidden />
              {busy ? (vi ? 'Đang tải' : 'Uploading') : vi ? 'Thêm ảnh' : 'Add photo'}
            </Button>
          ) : null}
          <span className="text-xs text-ink-muted">
            {String(value.length)}/{String(MAX_PHOTOS)}
          </span>
        </div>
      ) : null}
      <div className={addMenu && !menuOpen ? 'hidden' : 'flex flex-wrap items-center gap-2'}>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={(e) => void pick(Array.from(e.target.files ?? []))}
        />
        {usesPhoneCamera() ? null : (
          <PhoneHandoffButton
            vi={vi}
            label={phoneLabel ?? (vi ? 'Ảnh kiện' : 'Parcel photo')}
            disabled={disabled || room <= 0 || busy}
            className={CAMERA_BUTTON_CLASS}
            max={room}
            onPhotos={(urls) => {
              valueRef.current = [...valueRef.current, ...urls].slice(0, MAX_PHOTOS)
              onChange(valueRef.current)
              setMenuOpen(false)
            }}
          />
        )}
        {canUseCamera() ? (
          <Button
            variant="secondary"
            size="sm"
            className={usesPhoneCamera() ? CAMERA_BUTTON_CLASS : PICK_BUTTON_CLASS}
            disabled={disabled || room <= 0}
            loading={busy}
            icon={<Camera />}
            onClick={() => setCameraOpen(true)}
          >
          {!usesPhoneCamera()
            ? 'Webcam'
            : compact
              ? (vi ? 'Chụp ảnh' : 'Take photo')
              : vi ? `Chụp ảnh kiện (${String(value.length)}/${String(MAX_PHOTOS)})` : `Parcel photo (${String(value.length)}/${String(MAX_PHOTOS)})`}
          </Button>
        ) : null}
        <Button
          variant="secondary"
          size="sm"
          className={PICK_BUTTON_CLASS}
          disabled={disabled || room <= 0 || busy}
          icon={<ImagePlus />}
          onClick={() => fileRef.current?.click()}
        >
          {vi ? 'Chọn ảnh có sẵn' : 'Choose photo'}
        </Button>
        {required && value.length === 0 && !problem && !compact && !addMenu ? (
          <span className="text-xs text-ink-muted max-sm:w-full">{vi ? 'Bắt buộc ít nhất 1 ảnh.' : 'At least 1 photo required.'}</span>
        ) : null}
      </div>
      {value.length > 0 && !addMenu ? (
        <div className="flex flex-wrap gap-2 pt-2">
          {value.map((url, i) => (
            <RemovablePhoto
              key={url}
              src={cloudinaryThumb(url)}
              href={url}
              alt={`${vi ? 'Ảnh kiện' : 'Parcel photo'} ${String(i + 1)}`}
              imgClassName="size-14 rounded-md object-cover"
              disabled={disabled || busy}
              removeLabel={vi ? `Bỏ ảnh ${String(i + 1)}` : `Remove photo ${String(i + 1)}`}
              onRemove={() => {
                valueRef.current = value.filter((_, j) => j !== i)
                onChange(valueRef.current)
              }}
            />
          ))}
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
          onCapture={(file) => void pick([file])}
          onClose={() => setCameraOpen(false)}
          hint={vi ? `Đã có ${String(value.length)}/${String(MAX_PHOTOS)} ảnh. Chụp xong bấm "Xong".` : `${String(value.length)}/${String(MAX_PHOTOS)} photos. Press "Done" when finished.`}
        />
      ) : null}
    </div>
  )
}
