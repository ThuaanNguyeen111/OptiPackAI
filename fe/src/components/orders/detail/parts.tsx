import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Check, Copy } from 'lucide-react'
import { cn } from '../../../lib/cn'
import { deliveryState } from '../../../lib/order-view'
import { recipientChipClass } from '../../../lib/recipient-color'
import type { MarketplaceOrderListItem } from '../../../types/marketplace-orders'
import { Badge } from '../../ui/Badge'
import { Button } from '../../ui/Button'
import { StatusBadge } from '../../ui/StatusBadge'
import { useToast } from '../../ui/toast-context'
import { deliveryLabel, sayIn } from './order-text'

const DONE_MS = 1500

/** Sao chép rồi báo ngay trên nút trong giây lát. */
function useCopy(vi: boolean): { copied: boolean; copy: (text: string) => void } {
  const [copied, setCopied] = useState(false)
  const timer = useRef<number | undefined>(undefined)
  const { toast } = useToast()
  useEffect(() => () => window.clearTimeout(timer.current), [])
  const copy = (text: string): void => {
    const failed = (): void => toast({ message: vi ? 'Không sao chép được. Chọn chữ rồi sao chép bằng tay.' : 'Could not copy. Select the text and copy it manually.', tone: 'danger' })
    // Trang không chạy qua HTTPS thì trình duyệt không có clipboard.
    const writing = (navigator.clipboard as Clipboard | undefined)?.writeText(text)
    if (!writing) {
      failed()
      return
    }
    void writing.then(() => {
      setCopied(true)
      window.clearTimeout(timer.current)
      timer.current = window.setTimeout(() => setCopied(false), DONE_MS)
    }, failed)
  }
  return { copied, copy }
}

export function CopyIcon({ value, name, vi }: { value: string; name: string; vi: boolean }) {
  const { copied, copy } = useCopy(vi)
  const label = copied ? (vi ? `Đã sao chép ${name}` : `Copied ${name}`) : vi ? `Sao chép ${name}` : `Copy ${name}`
  return (
    <Button variant="ghost" size="sm" iconOnly className="od-copy" aria-label={label} onClick={() => copy(value)}>
      {copied ? <Check className="text-success" /> : <Copy />}
    </Button>
  )
}

export function CopyButton({ text, label, done, vi, className, variant = 'primary' }: { text: string; label: string; done: string; vi: boolean; className?: string; variant?: 'primary' | 'secondary' }) {
  const { copied, copy } = useCopy(vi)
  return (
    <Button variant={variant} className={className} icon={copied ? <Check /> : <Copy />} onClick={() => copy(text)}>
      {/* Hai câu chồng lên nhau để nút không đổi bề ngang khi báo xong. */}
      <span className="od-stack" aria-live="polite">
        <span aria-hidden={copied} data-off={copied || undefined}>{label}</span>
        <span aria-hidden={!copied} data-off={!copied || undefined}>{done}</span>
      </span>
    </Button>
  )
}

export function PersonMark({ name, large }: { name: string; large?: boolean }) {
  const initials = name.includes('*') || !name ? '*' : name.split(/\s+/).slice(-2).map((word) => word.charAt(0)).join('').toUpperCase()
  return <span aria-hidden className={cn('od-mark border', recipientChipClass(name))} data-large={large || undefined}>{initials}</span>
}

const STATE_TONE = { canceled: 'danger', delivered: 'success', shipping: 'info', waiting: 'info' } as const

export function DeliveryBadge({ order, vi }: { order: Pick<MarketplaceOrderListItem, 'status' | 'fulfillmentStatus'>; vi: boolean }) {
  const state = deliveryState(order)
  if (state === 'other') return <StatusBadge domain="order" status={order.status} locale={vi ? 'vi' : 'en'} />
  return <Badge tone={STATE_TONE[state]}>{deliveryLabel(state, sayIn(vi))}</Badge>
}

/** Một dòng nhãn và giá trị của khung Giao hàng. */
export function Fact({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <div className="od-fact">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  )
}
