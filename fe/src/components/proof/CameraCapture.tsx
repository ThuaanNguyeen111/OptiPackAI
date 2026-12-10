import { useEffect, useRef, useState } from 'react'
import { Camera } from 'lucide-react'
import { Alert } from '../ui/Alert'
import { Button } from '../ui/Button'
import { Modal } from '../ui/Modal'
import { Spinner } from '../ui/Spinner'
import { isEmbedMode, sendToApp } from '../../lib/embed-session'
import { shrinkPhoto, usesPhoneCamera } from './camera'

function cameraErrorText(err: unknown, vi: boolean): string {
  const name = err instanceof DOMException ? err.name : ''
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return vi
      ? 'Trình duyệt chặn camera. Cho phép camera cho trang này rồi thử lại, hoặc dùng "Chọn ảnh".'
      : 'Camera access was blocked. Allow it for this site or use "Pick photo".'
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') {
    return vi ? 'Không tìm thấy camera. Dùng "Chọn ảnh" thay thế.' : 'No camera found. Use "Pick photo" instead.'
  }
  if (name === 'NotReadableError') {
    return vi
      ? 'Camera đang bị ứng dụng khác dùng. Đóng ứng dụng đó rồi thử lại.'
      : 'The camera is used by another app. Close it and try again.'
  }
  return vi ? 'Không mở được camera.' : 'Could not open the camera.'
}

type CaptureProps = {
  vi: boolean
  onCapture: (file: File) => void
  onClose: () => void
  /** Dòng nhắc dưới khung hình (VD "Đã chụp 1/3 ảnh"). */
  hint?: string
}

/**
 * Hộp chụp ảnh. Mỗi lần chụp trả về 1 ảnh JPG (≤ 1600 px cạnh dài); bấm "Xong" là đóng.
 * Điện thoại: mở ứng dụng camera của máy. Máy tính: khung webcam ngay trong hộp.
 */
export function CameraCapture(props: CaptureProps) {
  return usesPhoneCamera() ? <PhoneCamera {...props} /> : <WebcamCapture {...props} />
}

/** Điện thoại: mở camera của máy ngay khi hộp hiện (vẫn trong lượt bấm của người dùng), chụp xong quay lại hộp để chụp thêm hoặc bấm Xong. */
function PhoneCamera({ vi, onCapture, onClose, hint }: CaptureProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  const opened = useRef(false)
  const [taking, setTaking] = useState(false)

  useEffect(() => {
    if (opened.current) return
    opened.current = true
    // Trong app OptiPack, WebView không tự xin quyền camera: nhờ app xin (lần đầu hiện hộp hỏi quyền, sau đó bấm Mở camera).
    if (isEmbedMode()) sendToApp({ type: 'optipack:camera' })
    inputRef.current?.click()
  }, [])

  async function got(file: File | undefined) {
    if (!file) return
    setTaking(true)
    try {
      onCapture(await shrinkPhoto(file))
    } finally {
      setTaking(false)
      if (inputRef.current) inputRef.current.value = ''
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={vi ? 'Chụp ảnh' : 'Take a photo'}
      closeLabel={vi ? 'Đóng' : 'Close'}
      footer={
        <Button variant="secondary" className="w-full sm:w-auto" onClick={onClose}>
          {vi ? 'Xong' : 'Done'}
        </Button>
      }
    >
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => void got(e.target.files?.[0])}
      />
      <Button
        variant="secondary"
        disabled={taking}
        onClick={() => inputRef.current?.click()}
        className="h-auto w-full flex-col gap-2 border-dashed border-primary/70 py-8 text-primary hover:bg-primary-soft [&_svg]:size-8"
      >
        {taking ? <Spinner size="lg" label="" /> : <Camera />}
        <span className="text-base font-semibold">{taking ? (vi ? 'Đang xử lý ảnh…' : 'Processing…') : vi ? 'Mở camera' : 'Open camera'}</span>
      </Button>
      {hint ? <p className="mt-3 text-sm text-ink-muted">{hint}</p> : null}
    </Modal>
  )
}

/** Máy tính: khung webcam (`getUserMedia`) trong hộp. Đóng hộp là tắt camera. */
function WebcamCapture({ vi, onCapture, onClose, hint }: CaptureProps) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const [error, setError] = useState<string | null>(null)
  const [ready, setReady] = useState(false)
  const [taking, setTaking] = useState(false)

  useEffect(() => {
    let stream: MediaStream | null = null
    let cancelled = false
    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1920 } }, audio: false })
      .then((s) => {
        if (cancelled) {
          s.getTracks().forEach((t) => t.stop())
          return
        }
        stream = s
        const video = videoRef.current
        if (video) {
          video.srcObject = s
          void video.play().then(() => setReady(true))
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(cameraErrorText(err, vi))
      })
    return () => {
      cancelled = true
      stream?.getTracks().forEach((t) => t.stop())
    }
  }, [vi])

  function take() {
    const video = videoRef.current
    if (!video || !video.videoWidth) return
    setTaking(true)
    const scale = Math.min(1, 1600 / Math.max(video.videoWidth, video.videoHeight))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(video.videoWidth * scale)
    canvas.height = Math.round(video.videoHeight * scale)
    canvas.getContext('2d')?.drawImage(video, 0, 0, canvas.width, canvas.height)
    canvas.toBlob(
      (blob) => {
        setTaking(false)
        if (!blob) return
        onCapture(new File([blob], `anh-${Date.now()}.jpg`, { type: 'image/jpeg' }))
      },
      'image/jpeg',
      0.82,
    )
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={vi ? 'Chụp ảnh bằng camera' : 'Take a photo'}
      closeLabel={vi ? 'Đóng' : 'Close'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {vi ? 'Xong' : 'Done'}
          </Button>
          <Button icon={<Camera />} disabled={!ready || taking || error !== null} onClick={take}>
            {vi ? 'Chụp' : 'Capture'}
          </Button>
        </>
      }
    >
      {error ? (
        <Alert tone="danger">{error}</Alert>
      ) : (
        <div className="relative overflow-hidden rounded-md bg-black">
          <video ref={videoRef} playsInline muted className="aspect-video w-full object-contain" />
          {!ready ? (
            <div className="absolute inset-0 flex items-center justify-center text-white">
              <Spinner size="lg" />
            </div>
          ) : null}
        </div>
      )}
      {hint ? <p className="mt-2 text-xs text-ink-muted">{hint}</p> : null}
    </Modal>
  )
}
