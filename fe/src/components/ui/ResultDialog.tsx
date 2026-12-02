import type { ReactElement, ReactNode } from 'react'
import { CircleCheck, RotateCcw, XCircle } from 'lucide-react'
import { Button } from './Button'
import { Modal } from './Modal'

export type ResultTone = 'success' | 'danger'

/**
 * Hộp kết quả của một thao tác quan trọng: thành công hoặc thất bại, không lẫn được.
 * Thất bại có vai trò `alertdialog`, nút chính là "Thử lại" nếu thao tác chạy lại được;
 * focus rơi vào nút Đóng để một lần bấm Enter dư (súng quét, bấm đúp) không gửi lại thao tác.
 */
export function ResultDialog({
  tone,
  title,
  message,
  children,
  onClose,
  onRetry,
  closeLabel = 'Đóng',
  retryLabel = 'Thử lại',
  okLabel = 'Đã rõ',
}: {
  tone: ResultTone
  title: ReactNode
  /** Câu nói rõ chuyện gì đã xảy ra; với lỗi: vấn đề và cách xử lý. */
  message: ReactNode
  children?: ReactNode
  onClose: () => void
  /** Chỉ có ở thất bại mà bấm lại được. */
  onRetry?: () => void
  closeLabel?: string
  retryLabel?: string
  okLabel?: string
}): ReactElement {
  const failed = tone === 'danger'
  const Icon = failed ? XCircle : CircleCheck
  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      role={failed ? 'alertdialog' : 'dialog'}
      closeLabel={closeLabel}
      icon={<Icon aria-hidden className={failed ? 'text-danger' : 'text-success'} />}
      title={title}
      description={message}
      footer={
        failed ? (
          <>
            {onRetry ? (
              <Button
                icon={<RotateCcw aria-hidden />}
                onClick={() => {
                  onClose()
                  onRetry()
                }}
              >
                {retryLabel}
              </Button>
            ) : null}
            <Button variant="secondary" data-autofocus onClick={onClose}>
              {closeLabel}
            </Button>
          </>
        ) : (
          <Button data-autofocus onClick={onClose}>
            {okLabel}
          </Button>
        )
      }
    >
      {children}
    </Modal>
  )
}
