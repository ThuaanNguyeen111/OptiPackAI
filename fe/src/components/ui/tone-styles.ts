import { AlertTriangle, CheckCircle2, Info, XCircle } from 'lucide-react'

/** Màu + icon dùng chung cho Alert và Toast. */
export type NoticeTone = 'success' | 'info' | 'warning' | 'danger'

export const noticeTones: Record<NoticeTone, { icon: typeof Info; box: string; accent: string }> = {
  success: { icon: CheckCircle2, box: 'border-success/40 bg-success-soft', accent: 'text-success' },
  info: { icon: Info, box: 'border-info/40 bg-info-soft', accent: 'text-info' },
  warning: { icon: AlertTriangle, box: 'border-warning/40 bg-warning-soft', accent: 'text-warning' },
  danger: { icon: XCircle, box: 'border-danger/40 bg-danger-soft', accent: 'text-danger' },
}
