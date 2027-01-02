import { useState, type ReactNode } from 'react'
import * as DialogPrimitive from '@radix-ui/react-dialog'
import { X } from 'lucide-react'
import { cn } from '../../lib/cn'
import { Button } from './Button'

const SIZES = { sm: 'max-w-sm', md: 'max-w-lg', lg: 'max-w-3xl', xl: 'max-w-5xl', full: 'op-modal-full' } as const

type OverlayProps = {
  open: boolean
  onClose: () => void
  title: ReactNode
  description?: ReactNode
  children?: ReactNode
  /** Hàng nút cuối, căn phải. */
  footer?: ReactNode
  icon?: ReactNode
  size?: keyof typeof SIZES
  /** Form đang sửa dở: Esc / bấm nền / nút đóng sẽ hỏi trước khi đóng. */
  dirty?: boolean
  /** Đang gửi: không cho đóng. */
  busy?: boolean
  closeLabel?: string
  className?: string
  /** `false`: không có nút đóng, Esc và bấm nền không đóng — phải chọn một nút trong hộp. */
  dismissible?: boolean
  /** `system`: nằm trên mọi lớp phủ khác (hết phiên, cảnh báo bảo mật). */
  layer?: 'default' | 'system'
  role?: 'dialog' | 'alertdialog'
  /** id phần tử nhận con trỏ khi đóng, thay cho nút đã mở hộp. Phần tử không còn thì về nút đã mở. */
  returnFocusTo?: string
}

/**
 * B15 — khung chung của Modal và Drawer. Radix lo khoá cuộn nền, giữ focus
 * trong hộp, phím Esc và trả focus về nút đã mở.
 */
function Overlay({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  icon,
  size = 'md',
  dirty = false,
  busy = false,
  closeLabel = 'Đóng',
  className,
  dismissible = true,
  layer = 'default',
  role = 'dialog',
  returnFocusTo,
  side,
}: OverlayProps & { side: 'center' | 'right' | 'bottom' }) {
  const [asking, setAsking] = useState(false)
  // Đóng hộp (từ bất kỳ đâu) thì bỏ câu hỏi đang dở, lần mở sau không còn.
  if (!open && asking) setAsking(false)
  const zIndex = layer === 'system' ? 'z-[85]' : 'z-[60]'
  const requestClose = () => {
    if (busy || !dismissible) return
    if (dirty) {
      setAsking(true)
      return
    }
    onClose()
  }
  return (
    <DialogPrimitive.Root
      open={open}
      onOpenChange={(next) => {
        if (!next) requestClose()
      }}
    >
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className={cn('fixed inset-0 bg-overlay', zIndex)} />
        <DialogPrimitive.Content
          role={role}
          // Phần tử đánh dấu `data-autofocus` nhận focus khi mở; không có thì Radix chọn phần tử đầu.
          onOpenAutoFocus={(event) => {
            const target = (event.currentTarget as HTMLElement | null)?.querySelector<HTMLElement>('[data-autofocus]')
            if (!target) return
            event.preventDefault()
            target.focus({ preventScroll: size === 'full' })
          }}
          onCloseAutoFocus={(event) => {
            const target = returnFocusTo ? document.getElementById(returnFocusTo) : null
            if (!target) return
            event.preventDefault()
            target.focus({ preventScroll: size === 'full' })
          }}
          {...(description ? {} : { 'aria-describedby': undefined })}
          className={cn(
            'fixed flex w-full flex-col border-2 border-frame bg-surface text-ink shadow-lg',
            zIndex,
            // Canh giữa không dùng transform: transform sẽ giam mọi lớp `fixed` nằm bên trong.
            side === 'center'
              ? 'inset-0 m-auto h-fit max-h-[90svh] w-[calc(100%-2rem)] rounded-lg'
              : side === 'right'
                ? 'inset-y-0 right-0 rounded-l-lg'
                : 'inset-x-0 bottom-0 mx-auto max-h-[85svh] rounded-t-lg pb-[env(safe-area-inset-bottom)]',
            SIZES[size],
            className,
          )}
        >
          <div className="flex items-start gap-3 border-b-2 border-frame px-4 py-3">
            {icon ? <span className="mt-0.5 shrink-0 [&_svg]:size-5">{icon}</span> : null}
            <div className="min-w-0 flex-1">
              <DialogPrimitive.Title className="text-lg font-bold text-ink">{title}</DialogPrimitive.Title>
              {description ? (
                <DialogPrimitive.Description className="mt-0.5 text-sm text-ink-muted">
                  {description}
                </DialogPrimitive.Description>
              ) : null}
            </div>
            {dismissible ? (
              <Button variant="ghost" size="sm" iconOnly aria-label={closeLabel} onClick={requestClose} disabled={busy}>
                <X />
              </Button>
            ) : null}
          </div>
          {children ? <div className="min-h-0 flex-1 overflow-y-auto p-4">{children}</div> : null}
          {asking && dirty ? (
            <div role="alert" className="flex flex-wrap items-center justify-end gap-2 border-t border-line bg-warning-soft px-4 py-3">
              <p className="mr-auto text-sm text-ink">Bỏ các thay đổi chưa lưu?</p>
              <Button variant="secondary" size="sm" onClick={() => setAsking(false)}>
                Sửa tiếp
              </Button>
              <Button
                variant="danger"
                size="sm"
                onClick={() => {
                  setAsking(false)
                  onClose()
                }}
              >
                Bỏ thay đổi
              </Button>
            </div>
          ) : null}
          {footer ? <div className="flex flex-wrap justify-end gap-2 border-t border-frame px-4 py-3">{footer}</div> : null}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}

export function Modal(props: OverlayProps) {
  return <Overlay {...props} side="center" />
}

/** Ngăn từ dưới lên, dùng trên điện thoại. */
export function BottomSheet(props: OverlayProps) {
  return <Overlay {...props} side="bottom" />
}

/** Ngăn trượt bên phải cho chi tiết một bản ghi. */
export function Drawer(props: OverlayProps) {
  return <Overlay {...props} side="right" />
}
