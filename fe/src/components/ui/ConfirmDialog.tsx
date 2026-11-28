import type { ReactNode } from 'react'
import { Button } from './Button'
import { Modal } from './Modal'

type ConfirmDialogProps = {
  open: boolean
  title: string
  description: string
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
        <>
          <Button variant="secondary" className="flex-1" onClick={onCancel} disabled={loading}>
            {cancelLabel}
          </Button>
          <Button
            variant={danger ? 'danger' : 'primary'}
            className="flex-1"
            onClick={onConfirm}
            loading={loading}
            disabled={confirmDisabled}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      <p className="text-sm leading-relaxed text-ink-muted">{description}</p>
      {children}
    </Modal>
  )
}
