import { useEffect, useRef, useState } from 'react'
import { useLocation, useParams } from 'react-router-dom'
import { Camera, CheckCircle2 } from 'lucide-react'
import { getHandoffInfo, sendHandoffPhoto, type PhotoHandoffInfo } from '../api/photo-handoff.api'
import { formatApiError } from '../lib/api'
import { Alert } from '../components/ui/Alert'
import { Button } from '../components/ui/Button'
import { PageHeader } from '../components/ui/PageHeader'
import { Spinner } from '../components/ui/Spinner'
import { PhoneScanner } from '../components/proof/PhoneScanner'

/**
 * AOFP-525 — trang mở trên điện thoại sau khi quét QR ở máy tính. Không cần đăng nhập: mã trong
 * đường dẫn sống 10 phút. Mỗi ảnh chụp xong gửi ngay; máy tính tự nhận sau vài giây.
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
    getHandoffInfo(token).then(setInfo, (err: unknown) => setFatal(formatApiError(err)))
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
      setInfo({ ...info, count: res.count })
      setSent((prev) => [...prev, URL.createObjectURL(file)])
    } catch (err: unknown) {
      setError(formatApiError(err))
    } finally {
      setSending(false)
      if (inputRef.current) inputRef.current.value = ''
    }
  }

  // AOFP-526 — mã nối loại quét: điện thoại làm máy quét mã vạch.
  if (info?.kind === 'scan') return <PhoneScanner token={token} label={info.label} />

  const full = info !== null && info.count >= info.max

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

      {info ? (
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
            <span className="text-lg font-semibold">{sending ? 'Đang gửi ảnh…' : full ? 'Đã đủ ảnh' : 'Chụp ảnh'}</span>
          </Button>
          {error ? <Alert tone="danger">{error}</Alert> : null}
          {info.count > 0 ? (
            <p className="flex items-center gap-2 text-sm font-medium text-success">
              <CheckCircle2 className="size-4" />
              Đã gửi {String(info.count)}/{String(info.max)} ảnh. Ảnh tự hiện trên máy tính sau vài giây.
            </p>
          ) : (
            <p className="text-sm text-ink-muted">Chụp xong ảnh được gửi ngay sang máy tính. Không cần đăng nhập.</p>
          )}
          {sent.length > 0 ? (
            <div className="grid grid-cols-3 gap-2">
              {sent.map((url, i) => (
                <img key={url} src={url} alt={`Ảnh đã gửi ${String(i + 1)}`} className="aspect-square w-full rounded-md object-cover" />
              ))}
            </div>
          ) : null}
          <p className="mt-auto text-xs text-ink-muted">Chụp xong có thể đóng trang này. Mã dùng được 10 phút kể từ lúc tạo.</p>
        </>
      ) : null}
    </main>
  )
}
