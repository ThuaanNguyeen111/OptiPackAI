import type { ReactNode } from 'react'
import { Button } from './Button'
import { Modal } from './Modal'

type ConfirmDialogProps = {
  open: boolean
  title: string
  description: ReactNode
  confirmLabel: string
  cancelLabel: string
  onConfirm: () => void
  onCancel: () => void
  loading?: boolean
  icon?: ReactNode
  /** Nội dung thêm dưới mô tả (VD ô nhập lý do). */
  children?: ReactNode
  confirmDisabled?: boolean
  /** Nút xác nhận màu đỏ (thao tác không hoàn tác). */
  danger?: boolean
}

/** B16 — hộp xác nhận, dựng trên `Modal`. */
export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  cancelLabel,
  onConfirm,
  onCancel,
  loading = false,
  icon,
  children,
  confirmDisabled = false,
  danger = false,
}: ConfirmDialogProps) {
  return (
    <Modal
      open={open}
      onClose={onCancel}
      title={title}
      icon={icon}
      size="sm"
      busy={loading}
      closeLabel={cancelLabel}
      footer={
        <div className="flex w-full flex-wrap items-center justify-end gap-2">
          <Button
            variant="secondary"
            className="shrink-0 whitespace-nowrap"
            data-autofocus={danger ? '' : undefined}
            onClick={onCancel}
            disabled={loading}
          >
            {cancelLabel}
          </Button>
          <Button
            variant={danger ? 'danger' : 'primary'}
            className="shrink-0 whitespace-nowrap"
            data-autofocus={danger ? undefined : ''}
            onClick={onConfirm}
            loading={loading}
            disabled={confirmDisabled}
          >
            {confirmLabel}
          </Button>
        </div>
      }
    >
      <div className="text-sm leading-relaxed text-ink-muted">{description}</div>
      {children}
    </Modal>
  )
}
