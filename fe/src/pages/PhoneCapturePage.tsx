import { useEffect, useRef, useState } from 'react'
import { useLocation, useParams } from 'react-router-dom'
import { Camera, Check, CheckCheck, CheckCircle2 } from 'lucide-react'
import { getHandoffInfo, sendHandoffPhoto, type PhotoHandoffInfo } from '../api/photo-handoff.api'
import { formatApiError, getApiErrorCode } from '../lib/api'
import { Alert } from '../components/ui/Alert'
import { Button } from '../components/ui/Button'
import { PageHeader } from '../components/ui/PageHeader'
import { Spinner } from '../components/ui/Spinner'
import { PhoneScanner } from '../components/proof/PhoneScanner'

const INFO_POLL_MS = 3000

/** AOFP-527 — lỗi điện thoại không tự sửa được: dừng trang, chỉ cách làm tiếp. */
function fatalText(err: unknown): string {
  if (getApiErrorCode(err) === 'PROOF_PHOTO_HANDOFF_EXPIRED') {
    return 'Mã này đã đóng: máy tính đã bấm Xong / Ngắt, hoặc đã quá hạn. Muốn làm tiếp, bấm lại nút trên máy tính để lấy mã mới.'
  }
  return formatApiError(err)
}

/**
 * AOFP-525 — trang mở trên điện thoại sau khi quét QR ở máy tính. Không cần đăng nhập: mã trong
 * đường dẫn sống 10 phút. Mỗi ảnh chụp xong gửi ngay; máy tính tự nhận sau vài giây.
 * AOFP-527 — 1 mã chỉ 1 điện thoại; hỏi lại máy chủ mỗi 3 giây để biết ảnh đã về máy tính (✓✓) hay mã đã đóng.
 */
export function PhoneCapturePage() {
  const { token = '' } = useParams()
  const scanLink = useLocation().pathname.startsWith('/quet-ma/')
  const inputRef = useRef<HTMLInputElement>(null)
  const [info, setInfo] = useState<PhotoHandoffInfo | null>(null)
  const [fatal, setFatal] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
  const [sent, setSent] = useState<string[]>([])

  useEffect(() => {
    let stop = false
    let loaded = false
    let timer = 0
    const load = (): void => {
      getHandoffInfo(token).then(
        (next) => {
          if (stop) return
          loaded = true
          setInfo(next)
        },
        (err: unknown) => {
          if (stop) return
          const code = getApiErrorCode(err)
          // Mất mạng chốc lát thì hỏi lại lần sau; mã đóng / bị máy khác giữ thì dừng hẳn.
          if (code?.startsWith('PROOF_PHOTO_HANDOFF_') || !loaded) {
            setFatal(fatalText(err))
            window.clearInterval(timer)
          }
        },
      )
    }
    load()
    timer = window.setInterval(load, INFO_POLL_MS)
    return () => {
      stop = true
      window.clearInterval(timer)
    }
  }, [token])

  const sentRef = useRef(sent)
  useEffect(() => {
    sentRef.current = sent
  }, [sent])
  useEffect(() => () => sentRef.current.forEach((url) => URL.revokeObjectURL(url)), [])

  async function send(file: File | undefined) {
    if (!file || !info) return
    setSending(true)
    setError(null)
    try {
      const res = await sendHandoffPhoto(token, file)
      setInfo((prev) => (prev ? { ...prev, count: res.count } : prev))
      setSent((prev) => [...prev, URL.createObjectURL(file)])
    } catch (err: unknown) {
      const code = getApiErrorCode(err)
      if (code === 'PROOF_PHOTO_HANDOFF_EXPIRED' || code === 'PROOF_PHOTO_HANDOFF_TAKEN') setFatal(fatalText(err))
      else setError(formatApiError(err))
    } finally {
      setSending(false)
      if (inputRef.current) inputRef.current.value = ''
    }
  }

  // AOFP-526 — mã nối loại quét: điện thoại làm máy quét mã vạch.
  if (info?.kind === 'scan' && !fatal) return <PhoneScanner token={token} label={info.label} />

  const full = info !== null && info.count >= info.max
  // Ảnh thứ i trên trang này là ảnh thứ (offset + i) của mã (tải lại trang thì `sent` mất ảnh cũ).
  const offset = info ? Math.max(info.count - sent.length, 0) : 0

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col gap-4 bg-surface p-4">
      <PageHeader
        eyebrow={scanLink ? 'OptiPack · Quét mã' : 'OptiPack · Chụp ảnh'}
        title={info?.label || (scanLink ? 'Quét hàng cho máy tính' : 'Ảnh cho máy tính')}
      />

      {fatal ? <Alert tone="danger">{fatal}</Alert> : null}
      {!info && !fatal ? (
        <div className="flex justify-center py-16">
          <Spinner size="md" />
        </div>
      ) : null}

      {info && !fatal ? (
        <>
          <input
            ref={inputRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={(e) => void send(e.target.files?.[0])}
          />
          <Button
            variant="secondary"
            className="h-auto w-full flex-col gap-2 border-dashed border-primary/70 py-10 text-primary hover:bg-primary-soft [&_svg]:size-10"
            disabled={sending || full}
            icon={sending ? undefined : <Camera />}
            onClick={() => inputRef.current?.click()}
          >
            {sending ? <Spinner size="md" label="" /> : null}
            <span className="text-lg font-semibold">{sending ? 'Đang gửi ảnh…' : full ? 'Đã đủ ảnh cho kiện này' : 'Chụp ảnh'}</span>
          </Button>
          {error ? <Alert tone="danger">{error}</Alert> : null}
          {info.count > 0 ? (
            <p className="flex items-center gap-2 text-sm font-medium text-success">
              <CheckCircle2 className="size-4" />
              {full
                ? `Đã gửi đủ ${String(info.count)}/${String(info.max)} ảnh. Có thể đóng trang này.`
                : `Đã gửi ${String(info.count)}/${String(info.max)} ảnh. Ảnh tự hiện trên máy tính sau vài giây.`}
            </p>
          ) : (
            <p className="text-sm text-ink-muted">Chụp xong ảnh được gửi ngay sang máy tính. Không cần đăng nhập.</p>
          )}
          {sent.length > 0 ? (
            <div className="grid grid-cols-3 gap-2">
              {sent.map((url, i) => {
                const onDesktop = offset + i < info.received
                return (
                  <figure key={url} className="relative">
                    <img src={url} alt={`Ảnh đã gửi ${String(i + 1)}`} className="aspect-square w-full rounded-md object-cover" />
                    <figcaption
                      className={`absolute inset-x-1 bottom-1 flex items-center justify-center gap-1 rounded bg-surface/90 px-1 py-0.5 text-xs text-ink ${onDesktop ? 'font-medium text-success' : ''}`}
                    >
                      {onDesktop ? <CheckCheck className="size-3.5" aria-hidden /> : <Check className="size-3.5" aria-hidden />}
                      {onDesktop ? 'Máy tính đã nhận' : 'Đã gửi'}
                    </figcaption>
                  </figure>
                )
              })}
            </div>
          ) : null}
          <p className="mt-auto text-xs text-ink-muted">
            Mã chỉ dùng cho điện thoại này, 10 phút kể từ lúc tạo. Trên máy tính bấm Xong là mã đóng lại.
          </p>
        </>
      ) : null}
    </main>
  )
}
