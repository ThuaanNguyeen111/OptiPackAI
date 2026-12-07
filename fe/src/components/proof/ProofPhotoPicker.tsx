import { useEffect, useMemo, useRef, useState } from 'react'
import { Camera, ImagePlus, X } from 'lucide-react'
import { MAX_PROOF_PHOTO_BYTES, MAX_PROOF_PHOTOS } from '../../api/proof-photos.api'
import { Button } from '../ui/Button'
import { CameraCapture } from './CameraCapture'
import { canUseCamera } from './camera'

/**
 * Chọn tối đa 3 ảnh bằng chứng: chụp bằng webcam, hoặc chọn file khi máy không có camera.
 * Ảnh chỉ giữ trên trình duyệt; màn hình gọi `uploadProofPhotos` lúc bấm xác nhận.
 */
export function ProofPhotoPicker({
  vi,
  files,
  onChange,
  label,
  required = false,
  disabled = false,
}: {
  vi: boolean
  files: File[]
  onChange: (files: File[]) => void
  label: string
  required?: boolean
  disabled?: boolean
}) {
  const fileRef = useRef<HTMLInputElement>(null)
  const [cameraOpen, setCameraOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const full = files.length >= MAX_PROOF_PHOTOS
  const previews = useMemo(() => files.map((f) => URL.createObjectURL(f)), [files])

  useEffect(() => () => previews.forEach((url) => URL.revokeObjectURL(url)), [previews])

  function add(next: File[]) {
    const tooBig = next.filter((f) => f.size > MAX_PROOF_PHOTO_BYTES)
    const ok = next.filter((f) => f.size <= MAX_PROOF_PHOTO_BYTES && (f.type.startsWith('image/') || /\.(heic|heif)$/i.test(f.name)))
    const room = MAX_PROOF_PHOTOS - files.length
    setError(
      tooBig.length > 0
        ? vi
          ? 'Ảnh lớn hơn 10 MB bị bỏ qua.'
          : 'Photos over 10 MB were skipped.'
        : ok.length > room
          ? vi
            ? `Chỉ giữ ${MAX_PROOF_PHOTOS} ảnh.`
            : `Only ${MAX_PROOF_PHOTOS} photos are kept.`
          : null,
    )
    if (room > 0 && ok.length > 0) onChange([...files, ...ok.slice(0, room)])
  }

  return (
    <div className="space-y-2">
      <p className={`text-sm font-semibold ${required && files.length === 0 ? 'text-warning' : 'text-ink-muted'}`}>
        {label} ({files.length}/{MAX_PROOF_PHOTOS}) — {required ? (vi ? 'bắt buộc' : 'required') : vi ? 'không bắt buộc' : 'optional'}
      </p>
      {files.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {previews.map((url, i) => (
            <div key={url} className="relative">
              <img src={url} alt={`${label} ${i + 1}`} className="size-16 rounded-md border border-line object-cover" />
              <Button
                variant="secondary"
                iconOnly
                disabled={disabled}
                aria-label={vi ? `Bỏ ảnh ${i + 1}` : `Remove photo ${i + 1}`}
                onClick={() => onChange(files.filter((_, j) => j !== i))}
                className="absolute -right-2 -top-2 size-6 rounded-full [&_svg]:size-3"
              >
                <X />
              </Button>
            </div>
          ))}
        </div>
      ) : null}
      <div className="flex flex-wrap gap-2">
        {canUseCamera() ? (
          <Button
            variant="secondary"
            size="sm"
            icon={<Camera />}
            disabled={disabled || full}
            onClick={() => setCameraOpen(true)}
          >
            {vi ? 'Chụp bằng camera' : 'Use camera'}
          </Button>
        ) : null}
        <Button
          variant="secondary"
          size="sm"
          icon={<ImagePlus />}
          disabled={disabled || full}
          onClick={() => fileRef.current?.click()}
        >
          {vi ? 'Chọn ảnh' : 'Pick photo'}
        </Button>
        <input
          ref={fileRef}
          type="file"
          accept="image/*,.heic,.heif"
          multiple
          className="hidden"
          onChange={(e) => {
            add(Array.from(e.target.files ?? []))
            e.target.value = ''
          }}
        />
      </div>
      {error ? <p className="text-xs text-danger">{error}</p> : null}
      {cameraOpen ? (
        <CameraCapture
          vi={vi}
          onCapture={(file) => add([file])}
          onClose={() => setCameraOpen(false)}
          hint={
            vi
              ? `Đã có ${String(files.length)}/${String(MAX_PROOF_PHOTOS)} ảnh. Chụp xong bấm "Xong".`
              : `${String(files.length)}/${String(MAX_PROOF_PHOTOS)} photos. Press "Done" when finished.`
          }
        />
      ) : null}
    </div>
  )
}
