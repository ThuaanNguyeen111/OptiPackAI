import { useCallback, useContext, useEffect, useRef, useState } from 'react'
import { ToastContext } from '../components/ui/toast-context'

/**
 * Lỗi thao tác hiện thành toast không tự tắt (ở góc màn hình, không phải cuộn lên đầu trang để đọc).
 * Báo lỗi được gom tới cuối lượt chạy hiện tại: `setError(khác)` thay lỗi trước, `setError(null)` huỷ —
 * nơi gọi kịp đổi sang câu rõ hơn, hoặc bỏ hẳn khi sẽ hỏi lại bằng hộp xác nhận.
 * Không có `ToastProvider` (test dựng riêng một panel) thì giữ lỗi trong `error` để hiện tại chỗ như cũ.
 */
export function useActionError(): { error: string | null; setError: (message: string | null) => void } {
  const toastApi = useContext(ToastContext)
  const [error, setErrorState] = useState<string | null>(null)
  const pending = useRef<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current)
    },
    [],
  )

  const setError = useCallback(
    (message: string | null) => {
      if (!toastApi) {
        setErrorState(message)
        return
      }
      pending.current = message
      if (!message || timer.current) return
      timer.current = setTimeout(() => {
        timer.current = null
        const next = pending.current
        pending.current = null
        if (next) toastApi.toast({ message: next, tone: 'danger', persistent: true })
      }, 0)
    },
    [toastApi],
  )

  return { error, setError }
}
