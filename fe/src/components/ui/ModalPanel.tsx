import { useEffect, type ReactNode } from 'react'
import { Button } from './Button'

/**
 * Popup dùng chung cho trang quản trị: nền mờ, khung trượt lên (CSS .modal-panel-in), Esc / bấm nền để đóng.
 * Màn hẹp: khung bám đáy như bottom sheet.
 */
export function ModalPanel({
  title,
  onClose,
  children,
  size = 'md',
  closeLabel = 'Đóng',
}: {
  title: ReactNode
  onClose: () => void
  children: ReactNode
  /** md: form ngắn; lg: có xem trước 3D + nội dung hai cột. */
  size?: 'md' | 'lg'
  closeLabel?: string
}): ReactNode {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
      <button
        type="button"
        className="modal-backdrop-in absolute inset-0 bg-black/50"
        aria-label={closeLabel}
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        className={`modal-panel-in relative z-10 max-h-[90vh] w-full overflow-auto rounded-t-xl border border-hairline bg-surface-1 p-4 shadow-xl sm:rounded-xl ${size === 'lg' ? 'max-w-4xl' : 'max-w-lg'}`}
      >
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="min-w-0 text-sm font-semibold text-ink">{title}</h2>
          <Button variant="ghost" onClick={onClose}>
            {closeLabel}
          </Button>
        </div>
        {children}
      </div>
    </div>
  )
}
