import { useEffect, useRef, useState } from 'react'
import { useLocation, useParams } from 'react-router-dom'
import { Camera, Check, CheckCheck, CheckCircle2, Send } from 'lucide-react'
import { getHandoffInfo, sendHandoffPhoto, type PhotoHandoffInfo } from '../api/photo-handoff.api'
import { formatApiError, getApiErrorCode } from '../lib/api'
import { Alert } from '../components/ui/Alert'
import { Button } from '../components/ui/Button'
import { PageHeader } from '../components/ui/PageHeader'
import { RemovablePhoto } from '../components/ui/RemovablePhoto'
import { Spinner } from '../components/ui/Spinner'
import { PhoneScanner } from '../components/proof/PhoneScanner'

const INFO_POLL_MS = 3000
// AOFP-534 — máy quét cần thấy kết quả lấy hàng gần như ngay.
const SCAN_POLL_MS = 1000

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
  // AOFP-527 — chụp vào hàng chờ trên điện thoại, xoá được, bấm Gửi một lần; `progress` = đang gửi ảnh thứ mấy.
  const [drafts, setDrafts] = useState<{ file: File; url: string }[]>([])
  const [progress, setProgress] = useState<{ at: number; total: number } | null>(null)
  // Giờ của lần hỏi máy chủ gần nhất — để đếm số phút mã còn sống (không gọi Date.now() lúc vẽ).
  const [now, setNow] = useState(() => Date.now())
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
          setNow(Date.now())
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
    timer = window.setInterval(load, scanLink ? SCAN_POLL_MS : INFO_POLL_MS)
    return () => {
      stop = true
      window.clearInterval(timer)
    }
  }, [token, scanLink])

  const urlsRef = useRef<string[]>([])
  useEffect(() => {
    urlsRef.current = [...sent, ...drafts.map((d) => d.url)]
  }, [sent, drafts])
  useEffect(() => () => urlsRef.current.forEach((url) => URL.revokeObjectURL(url)), [])

  const sending = progress !== null
  const room = info ? info.max - info.count - drafts.length : 0

  function addDrafts(files: File[]): void {
    setError(null)
    const taken = files.slice(0, Math.max(room, 0)).map((file) => ({ file, url: URL.createObjectURL(file) }))
    setDrafts((prev) => [...prev, ...taken])
    if (files.length > taken.length) setError(`Kiện này chỉ nhận thêm ${String(Math.max(room, 0))} ảnh.`)
    if (inputRef.current) inputRef.current.value = ''
  }

  function removeDraft(url: string): void {
    URL.revokeObjectURL(url)
    setDrafts((prev) => prev.filter((d) => d.url !== url))
  }

  /** Gửi lần lượt từng ảnh; lỗi giữa chừng thì dừng, ảnh chưa gửi vẫn nằm trong hàng chờ để gửi lại. */
  async function sendAll(): Promise<void> {
    setError(null)
    const queue = [...drafts]
    for (const [i, draft] of queue.entries()) {
      setProgress({ at: i + 1, total: queue.length })
      try {
        const res = await sendHandoffPhoto(token, draft.file)
        setInfo((prev) => (prev ? { ...prev, count: res.count } : prev))
        setSent((prev) => [...prev, draft.url])
        setDrafts((prev) => prev.filter((d) => d.url !== draft.url))
      } catch (err: unknown) {
        const code = getApiErrorCode(err)
        if (code === 'PROOF_PHOTO_HANDOFF_EXPIRED' || code === 'PROOF_PHOTO_HANDOFF_TAKEN') setFatal(fatalText(err))
        else setError(`${formatApiError(err)} Ảnh chưa gửi vẫn còn ở dưới — bấm Gửi lại.`)
        break
      }
    }
    setProgress(null)
  }

  // AOFP-526 — mã nối loại quét: điện thoại làm máy quét mã vạch.
  if (info?.kind === 'scan' && !fatal) return <PhoneScanner token={token} label={info.label} board={info.board ?? null} />

  const full = info !== null && info.count >= info.max
  const minutesLeft = info ? Math.max(Math.ceil((Date.parse(info.expires_at) - now) / 60_000), 0) : 0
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
            multiple
            className="hidden"
            onChange={(e) => addDrafts(Array.from(e.target.files ?? []))}
          />
          <Button
            variant="secondary"
            className="h-auto w-full flex-col gap-2 border-dashed border-primary/70 py-8 text-primary hover:bg-primary-soft [&_svg]:size-10"
            disabled={sending || room <= 0}
            icon={<Camera />}
            onClick={() => inputRef.current?.click()}
          >
            <span className="text-lg font-semibold">
              {full ? 'Đã đủ ảnh cho kiện này' : room <= 0 ? 'Đã chụp đủ — bấm Gửi' : drafts.length > 0 ? 'Chụp thêm' : 'Chụp ảnh'}
            </span>
          </Button>
          {drafts.length > 0 ? (
            <section className="space-y-2" aria-label="Ảnh chờ gửi">
              <p className="text-sm text-ink">Chưa gửi · bấm X để bỏ ảnh không đạt</p>
              <div className="grid grid-cols-3 gap-2">
                {drafts.map((d, i) => (
                  <RemovablePhoto
                    key={d.url}
                    src={d.url}
                    alt={`Ảnh chờ gửi ${String(i + 1)}`}
                    imgClassName="aspect-square w-full rounded-md object-cover"
                    removeLabel={`Bỏ ảnh ${String(i + 1)}`}
                    disabled={sending}
                    onRemove={() => removeDraft(d.url)}
                  />
                ))}
              </div>
              <Button className="w-full" size="lg" icon={<Send />} loading={sending} onClick={() => void sendAll()}>
                {progress ? `Đang gửi ${String(progress.at)}/${String(progress.total)}…` : `Gửi ${String(drafts.length)} ảnh sang máy tính`}
              </Button>
            </section>
          ) : null}
          {error ? <Alert tone="danger">{error}</Alert> : null}
          {info.count > 0 ? (
            <p className="flex items-center gap-2 text-sm font-medium text-success">
              <CheckCircle2 className="size-4" />
              {full
                ? `Đã gửi đủ ${String(info.count)}/${String(info.max)} ảnh. Có thể đóng trang này.`
                : `Đã gửi ${String(info.count)}/${String(info.max)} ảnh. Ảnh tự hiện trên máy tính sau vài giây.`}
            </p>
          ) : (
            <p className="text-sm text-ink-muted">
              Chụp tối đa {String(info.max)} ảnh, xoá ảnh không đạt rồi bấm Gửi một lần. Không cần đăng nhập.
            </p>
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
          <p className={`mt-auto text-xs ${drafts.length > 0 && minutesLeft <= 2 ? 'font-medium text-danger' : 'text-ink-muted'}`}>
            Mã còn {String(minutesLeft)} phút, chỉ dùng cho điện thoại này. Ảnh chưa gửi khi mã hết hạn hoặc máy tính bấm Xong sẽ không gửi được.
          </p>
        </>
      ) : null}
    </main>
  )
}
