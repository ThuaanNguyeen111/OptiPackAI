import { createContext, useContext } from 'react'
import type { NoticeTone } from './tone-styles'

export type ToastOptions = {
  message: string
  tone?: NoticeTone
  /** Không tự tắt: người dùng đọc xong bấm «Đã hiểu». Dùng cho lỗi thao tác. */
  persistent?: boolean
}

export type ToastApi = {
  toast: (options: ToastOptions) => void
}

export const ToastContext = createContext<ToastApi | null>(null)

export function useToast(): ToastApi {
  const api = useContext(ToastContext)
  if (!api) throw new Error('useToast cần nằm trong <ToastProvider>')
  return api
}
