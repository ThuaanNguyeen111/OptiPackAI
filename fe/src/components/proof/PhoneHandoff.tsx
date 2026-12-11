import { useEffect, useRef, useState } from 'react'
import { Smartphone } from 'lucide-react'
import { createPhotoHandoff, getHandoffPhotos, type PhotoHandoff } from '../../api/photo-handoff.api'
import { formatApiError, getApiErrorCode } from '../../lib/api'
import { cloudinaryThumb } from '../../lib/cloudinary-thumb'
import { Alert } from '../ui/Alert'
import { Button } from '../ui/Button'
import { Modal } from '../ui/Modal'
import { Spinner } from '../ui/Spinner'
import { PICK_BUTTON_CLASS } from './camera'

const POLL_MS = 2500

/**
 * AOFP-525 — đang làm trên máy tính, chụp bằng điện thoại: hiện QR, điện thoại quét rồi chụp,
 * ảnh tự về đây sau vài giây (hỏi lại máy chủ mỗi 2,5 giây trong lúc hộp mở).
 */
export function PhoneHandoffButton({
  vi,
  label,
  disabled,
  onPhotos,
}: {
  vi: boolean
  /** Hiện trên trang chụp của điện thoại để người chụp biết đang chụp cho kiện nào. */
  label: string
  disabled?: boolean
  /** Ảnh mới điện thoại vừa gửi (link Cloudinary), chưa từng báo trước đó. */
  onPhotos: (urls: string[]) => void
}) {
  const [open, setOpen] = useState(false)
  const [handoff, setHandoff] = useState<PhotoHandoff | null>(null)
  const [received, setReceived] = useState<string[]>([])
  const [error, setError] = useState<string | null>(null)
  const [expired, setExpired] = useState(false)
  const onPhotosRef = useRef(onPhotos)
  useEffect(() => {
    onPhotosRef.current = onPhotos
  }, [onPhotos])

  async function start() {
    setOpen(true)
    setHandoff(null)
    setReceived([])
    setError(null)
    setExpired(false)
    try {
      setHandoff(await createPhotoHandoff(label))
    } catch (err: unknown) {
      setError(formatApiError(err))
    }
  }

  useEffect(() => {
    if (!open || !handoff || expired) return
    const controller = new AbortController()
    let seen: string[] = []
    const timer = window.setInterval(() => {
      getHandoffPhotos(handoff.token, controller.signal)
        .then((urls) => {
          const fresh = urls.filter((u) => !seen.includes(u))
          if (fresh.length === 0) return
          seen = urls
          setReceived(urls)
          onPhotosRef.current(fresh)
        })
        .catch((err: unknown) => {
          if (getApiErrorCode(err) === 'PROOF_PHOTO_HANDOFF_EXPIRED') setExpired(true)
        })
    }, POLL_MS)
    return () => {
      window.clearInterval(timer)
      controller.abort()
    }
  }, [open, handoff, expired])

  return (
    <>
      <Button
        variant="secondary"
        size="sm"
        className={PICK_BUTTON_CLASS}
        disabled={disabled}
        icon={<Smartphone />}
        onClick={() => void start()}
      >
        {vi ? 'Chụp bằng điện thoại' : 'Use my phone'}
      </Button>
      {open ? (
        <Modal
          open
          onClose={() => setOpen(false)}
          title={vi ? 'Chụp bằng điện thoại' : 'Take photos with your phone'}
          closeLabel={vi ? 'Đóng' : 'Close'}
          footer={
            <Button variant="secondary" className="w-full sm:w-auto" onClick={() => setOpen(false)}>
              {vi ? 'Xong' : 'Done'}
            </Button>
          }
        >
          {error ? <Alert tone="danger">{error}</Alert> : null}
          {!handoff && !error ? (
            <div className="flex justify-center py-10">
              <Spinner />
            </div>
          ) : null}
          {handoff ? (
            <div className="flex flex-col items-center gap-3 text-center sm:flex-row sm:items-start sm:text-left">
              <img
                src={handoff.qr}
                alt={vi ? 'Mã QR mở trang chụp ảnh' : 'QR code for the photo page'}
                className={`size-52 shrink-0 rounded-md border border-line bg-white p-1 ${expired ? 'opacity-30' : ''}`}
              />
              <div className="space-y-2 text-sm">
                <ol className="list-decimal space-y-1 pl-5 text-ink">
                  <li>{vi ? 'Mở camera điện thoại, quét mã này.' : 'Open your phone camera and scan this code.'}</li>
                  <li>{vi ? 'Chụp ảnh trên trang vừa mở.' : 'Take photos on the page that opens.'}</li>
                  <li>{vi ? 'Ảnh tự hiện ở đây sau vài giây. Giữ hộp này mở tới khi thấy ảnh.' : 'Photos appear here in a few seconds. Keep this open until they do.'}</li>
                </ol>
                {expired ? (
                  <Alert tone="warning">
                    {vi ? 'Mã đã hết hạn (10 phút). ' : 'This code expired (10 minutes). '}
                    <Button variant="link" size="sm" onClick={() => void start()}>
                      {vi ? 'Tạo mã mới' : 'New code'}
                    </Button>
                  </Alert>
                ) : (
                  <p className="text-xs text-ink-muted">{vi ? 'Mã dùng được 10 phút, không cần đăng nhập trên điện thoại.' : 'Valid for 10 minutes, no sign-in needed on the phone.'}</p>
                )}
                {received.length > 0 ? (
                  <div>
                    <p className="font-medium text-success">{vi ? `Đã nhận ${String(received.length)} ảnh` : `${String(received.length)} photo(s) received`}</p>
                    <div className="mt-1 flex flex-wrap gap-1.5">
                      {received.map((url) => (
                        <img key={url} src={cloudinaryThumb(url)} alt="" className="size-12 rounded object-cover" />
                      ))}
                    </div>
                  </div>
                ) : (
                  <p className="flex items-center gap-2 text-xs text-ink-muted">
                    <Spinner label="" /> {vi ? 'Đang chờ ảnh từ điện thoại…' : 'Waiting for photos…'}
                  </p>
                )}
              </div>
            </div>
          ) : null}
        </Modal>
      ) : null}
    </>
  )
}
