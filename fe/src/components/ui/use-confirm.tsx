import { useCallback, useState, type ReactNode } from 'react'
import { ConfirmDialog } from './ConfirmDialog'

export type ConfirmOptions = {
  title: string
  message: ReactNode
  confirmLabel: string
  cancelLabel: string
  /** Thao tác không hoàn tác: nút xác nhận màu đỏ. */
  danger?: boolean
}

/**
 * Thay `window.confirm`: `await confirm(...)` trả `true` khi người dùng đồng ý.
 * Thành phần gọi hook phải render `confirmDialog`.
 */
export function useConfirm() {
  const [request, setRequest] = useState<(ConfirmOptions & { resolve: (accepted: boolean) => void }) | null>(null)

  const confirm = useCallback(
    (options: ConfirmOptions) => new Promise<boolean>((resolve) => setRequest({ ...options, resolve })),
    [],
  )

  const answer = (accepted: boolean) => {
    request?.resolve(accepted)
    setRequest(null)
  }

  const confirmDialog = request ? (
    <ConfirmDialog
      open
      title={request.title}
      description={request.message}
      confirmLabel={request.confirmLabel}
      cancelLabel={request.cancelLabel}
      danger={request.danger}
      onConfirm={() => answer(true)}
      onCancel={() => answer(false)}
    />
  ) : null

  return { confirm, confirmDialog }
}
