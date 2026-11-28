import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { cn } from '../../lib/cn'
import { ToastContext, type ToastOptions } from './toast-context'
import { noticeTones } from './tone-styles'

const MAX_TOASTS = 3
const DURATION_MS = 4000
const ERROR_DURATION_MS = 6000

type Item = ToastOptions & { id: number }

function ToastCard({ item, onClose }: { item: Item; onClose: (id: number) => void }) {
  const tone = item.tone ?? 'success'
  const { icon: Icon, box, accent } = noticeTones[tone]
  useEffect(() => {
    const timer = setTimeout(() => onClose(item.id), tone === 'danger' ? ERROR_DURATION_MS : DURATION_MS)
    return () => clearTimeout(timer)
  }, [item.id, tone, onClose])
  return (
    // Nền đặc ở lớp ngoài: nền theo tone là màu nhạt.
    <div className="pointer-events-auto rounded-lg bg-surface shadow-lg">
      <div role={tone === 'danger' ? 'alert' : 'status'} className={cn('flex items-start gap-3 rounded-lg border px-3 py-2.5', box)}>
        <Icon aria-hidden className={cn('mt-0.5 size-4 shrink-0', accent)} />
        <p className="min-w-0 flex-1 text-sm font-medium text-ink">{item.message}</p>
        <button
          type="button"
          onClick={() => onClose(item.id)}
          aria-label="Đóng thông báo"
          className="cursor-pointer rounded-md p-0.5 text-ink-subtle hover:text-ink focus-visible:outline-2 focus-visible:outline-focus"
        >
          <X className="size-4" />
        </button>
      </div>
    </div>
  )
}

/** B17 — một chỗ duy nhất cho thông báo nổi: góc phải trên, tối đa 3 cái. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Item[]>([])
  const nextId = useRef(0)
  const toast = useCallback((options: ToastOptions) => {
    nextId.current += 1
    const item: Item = { ...options, id: nextId.current }
    setItems((prev) => [...prev, item].slice(-MAX_TOASTS))
  }, [])
  const close = useCallback((id: number) => setItems((prev) => prev.filter((i) => i.id !== id)), [])
  const api = useMemo(() => ({ toast }), [toast])

  return (
    <ToastContext.Provider value={api}>
      {children}
      {createPortal(
        <div className="pointer-events-none fixed top-4 right-4 z-[80] flex w-[min(24rem,calc(100vw-2rem))] flex-col gap-2">
          {items.map((item) => (
            <ToastCard key={item.id} item={item} onClose={close} />
          ))}
        </div>,
        document.body,
      )}
    </ToastContext.Provider>
  )
}
