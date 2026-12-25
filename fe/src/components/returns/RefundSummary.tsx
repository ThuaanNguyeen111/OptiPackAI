import { RETURN_REFUND_LABELS, type ReturnRequest } from '@optipack/ops-core/returns'
import { cn } from '../../lib/cn'
import { platformName } from '../../lib/platforms'
import { formatCurrency } from '../../utils/format'

/**
 * 23/12/2026 — tiền hoàn cho khách của phiếu trả: cùng số khách thấy trên website, không gồm phí vận chuyển.
 * Phiếu không hoàn tiền (đổi hàng, giao thất bại, từ chối, hủy) thì không hiện gì; hàng kiểm ra hỏng thì ghi rõ lý do.
 */
export function RefundSummary({ slip, vi, className }: { slip: ReturnRequest; vi: boolean; className?: string }) {
  if (slip.type === 'return_refund' && slip.status === 'closed' && slip.refundState === 'none') {
    return (
      <p className={cn('rounded-lg border border-line bg-surface-alt px-3 py-2.5 text-sm text-ink', className)}>
        {vi ? 'Không hoàn tiền cho khách: hàng về bị hỏng.' : 'No refund: the returned items were damaged.'}
      </p>
    )
  }
  if (typeof slip.refundAmount !== 'number' || !slip.refundState || slip.refundState === 'none') return null
  const done = slip.refundState === 'refunded'
  const store = platformName(slip.platform) || 'website'
  return (
    <div
      className={cn(
        'rounded-lg border px-3 py-2.5',
        done ? 'border-success/40 bg-success-soft' : 'border-line bg-surface-alt',
        className,
      )}
    >
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-sm font-medium text-ink">
          {RETURN_REFUND_LABELS[slip.refundState][vi ? 'vi' : 'en']} {vi ? 'cho khách' : 'to customer'}
        </span>
        <span className={cn('text-lg font-bold whitespace-nowrap tabular-nums', done ? 'text-success' : 'text-ink')}>
          {formatCurrency(slip.refundAmount)}
        </span>
      </div>
      <p className="mt-0.5 text-xs text-ink-muted">
        {done
          ? vi
            ? `Không gồm phí vận chuyển. Khách đã thấy số tiền này trên ${store}.`
            : `Shipping fee excluded. The customer sees this amount on ${store}.`
          : vi
            ? `Không gồm phí vận chuyển. ${slip.items.every((item) => item.shopFault) ? 'Lỗi của shop nên hoàn đủ dù hàng hỏng.' : 'Món kho kiểm hỏng sẽ không được hoàn.'}`
            : `Shipping fee excluded. ${slip.items.every((item) => item.shopFault) ? 'Shop at fault: refunded in full even if damaged.' : 'Items found damaged are not refunded.'}`}
      </p>
    </div>
  )
}
