import { useRef, useState, type FormEvent } from 'react'
import { Circle, CheckCircle2, CircleAlert } from 'lucide-react'
import { sendHandoffCode, type HandoffBoard } from '../../api/photo-handoff.api'
import { cn } from '../../lib/cn'
import { formatApiError } from '../../lib/api'
import { Alert } from '../ui/Alert'
import { Button } from '../ui/Button'
import { Input } from '../ui/Input'
import { PageHeader } from '../ui/PageHeader'
import { useBarcodeCamera } from './use-barcode-camera'

type Sent = { id: number; code: string; ok: boolean; note?: string }

/** AOFP-534 — camera còn thấy QR nối trên màn hình máy tính: không gửi link đó như mã hàng. */
function isHandoffLink(code: string): boolean {
  return /\/(quet-ma|chup-anh)\/[\w-]{20,40}\b/.test(code)
}

const NOTE_TONE = {
  success: 'border-success bg-success-soft text-success',
  danger: 'border-danger bg-danger-soft text-danger',
  info: 'border-line bg-surface-alt text-ink',
} as const

/**
 * AOFP-526 — điện thoại làm máy quét cho trang đóng gói trên máy tính. Camera đọc mã vạch bằng
 * BarcodeDetector của trình duyệt (Chrome Android); không có thì gõ tay. Mỗi mã gửi lần lượt.
 */
export function PhoneScanner({ token, label, board = null }: { token: string; label: string; board?: HandoffBoard | null }) {
  const [sent, setSent] = useState<Sent[]>([])
  const [manual, setManual] = useState('')
  const queue = useRef<Promise<void>>(Promise.resolve())
  const nextId = useRef(1)

  function send(code: string): void {
    const value = code.trim()
    if (!value || isHandoffLink(value)) return
    navigator.vibrate?.(60)
    const id = nextId.current++
    queue.current = queue.current.then(async () => {
      try {
        await sendHandoffCode(token, value)
        setSent((prev) => [{ id, code: value, ok: true }, ...prev].slice(0, 20))
      } catch (err: unknown) {
        setSent((prev) => [{ id, code: value, ok: false, note: formatApiError(err) }, ...prev].slice(0, 20))
      }
    })
  }
  const { videoRef, camera } = useBarcodeCamera(send)

  function submitManual(event: FormEvent) {
    event.preventDefault()
    send(manual)
    setManual('')
  }

  const okCount = sent.filter((s) => s.ok).length
  // AOFP-534 — có bảng từ máy tính thì chỉ còn hiện mã gửi lỗi; kết quả quét đọc ở bảng.
  const shown = board ? sent.filter((s) => !s.ok) : sent
  const doneCount = board ? board.items.filter((i) => i.total > 0 && i.done >= i.total).length : 0

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col gap-3 bg-surface p-4">
      <PageHeader eyebrow="OptiPack · Quét mã" title={label || 'Quét hàng cho máy tính'} />
      <div className="relative overflow-hidden rounded-lg bg-black">
        <video ref={videoRef} playsInline muted className="aspect-[4/3] w-full object-cover" />
        {camera === 'on' ? (
          <div aria-hidden className="pointer-events-none absolute inset-x-8 top-1/2 h-24 -translate-y-1/2 rounded-md border-2 border-white/80" />
        ) : (
          <p className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-white">
            {camera === 'starting'
              ? 'Đang mở camera…'
              : camera === 'blocked'
                ? 'Trình duyệt chặn camera. Cho phép camera cho trang này rồi tải lại, hoặc gõ mã bên dưới.'
                : 'Máy này chưa đọc được mã vạch bằng camera. Gõ mã bên dưới.'}
          </p>
        )}
      </div>
      <p className="text-sm text-ink-muted">
        {camera === 'on'
          ? 'Đưa mã vạch của từng món vào khung. Quét được sẽ rung nhẹ và hiện ngay trên máy tính.'
          : 'Gõ SKU từng món rồi bấm Gửi. Mã hiện ngay trên máy tính.'}
      </p>

      <form className="flex gap-2" onSubmit={submitManual}>
        <Input
          value={manual}
          onChange={(e) => setManual(e.target.value)}
          placeholder="Gõ SKU nếu không quét được"
          aria-label="Gõ mã SKU"
          wrapperClassName="flex-1"
        />
        <Button type="submit" variant="secondary" disabled={!manual.trim()}>
          Gửi
        </Button>
      </form>

      {board?.note ? (
        <p role="status" className={cn('rounded-md border-2 px-3 py-2.5 text-base font-semibold', NOTE_TONE[board.note.tone])}>
          {board.note.text}
        </p>
      ) : null}

      {board?.action ? (
        <Button size="lg" className="h-14 w-full text-base" icon={<CheckCircle2 />} onClick={() => board.action && send(board.action.code)}>
          {board.action.label}
        </Button>
      ) : null}

      {board ? (
        <section className="space-y-2" aria-label="Danh sách cần quét">
          <p className="text-sm font-semibold text-ink">
            Cần quét · xong {String(doneCount)}/{String(board.items.length)}
          </p>
          <ul className="space-y-2">
            {board.items.map((item, i) => {
              const done = item.total > 0 && item.done >= item.total
              return (
                <li
                  key={`${item.title}-${String(i)}`}
                  aria-current={item.active ? 'true' : undefined}
                  className={cn(
                    'flex items-start gap-2.5 rounded-md border px-3 py-2',
                    item.active ? 'border-2 border-primary bg-primary-soft' : done ? 'border-line bg-success-soft/50' : 'border-line bg-surface',
                  )}
                >
                  {done ? (
                    <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-success" aria-label="Đã đủ" />
                  ) : (
                    <Circle className="mt-0.5 size-5 shrink-0 text-ink-subtle" aria-label="Chưa đủ" />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="break-all font-mono text-sm font-bold text-ink">{item.title}</p>
                    {item.subtitle ? <p className="text-sm font-medium text-primary">{item.subtitle}</p> : null}
                    {item.detail ? <p className="text-xs text-ink-muted">{item.detail}</p> : null}
                  </div>
                  <span className={cn('shrink-0 font-mono text-sm font-bold', done ? 'text-success' : 'text-ink')}>
                    {String(item.done)}/{String(item.total)}
                  </span>
                </li>
              )
            })}
          </ul>
        </section>
      ) : null}

      {shown.length > 0 ? (
        <section className="space-y-1.5">
          <p className="text-xs font-semibold text-ink">{board ? 'Mã chưa gửi được' : `Đã gửi ${String(okCount)} mã`}</p>
          <ul className="space-y-1 text-sm">
            {shown.map((item) => (
              <li key={item.id} className="flex items-start gap-2">
                {item.ok ? (
                  <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" aria-label="Đã gửi" />
                ) : (
                  <CircleAlert className="mt-0.5 size-4 shrink-0 text-danger" aria-label="Lỗi" />
                )}
                <span className="min-w-0">
                  <span className="font-mono">{item.code}</span>
                  {item.note ? <span className="block text-xs text-danger">{item.note}</span> : null}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {sent.some((s) => !s.ok && /hết hạn/.test(s.note ?? '')) ? (
        <Alert tone="warning">Mã nối đã hết hạn. Trên máy tính bấm «Quét bằng điện thoại» để lấy mã mới.</Alert>
      ) : null}
    </main>
  )
}
