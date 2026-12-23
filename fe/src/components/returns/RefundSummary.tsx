import { RETURN_REFUND_LABELS, type ReturnRequest } from '@optipack/ops-core/returns'
import { cn } from '../../lib/cn'
import { platformName } from '../../lib/platforms'
import { formatCurrency } from '../../utils/format'

/**
 * 23/12/2026 — tiền hoàn cho khách của phiếu trả: cùng số khách thấy trên website, không gồm phí vận chuyển.
 * Phiếu không hoàn tiền (đổi hàng, giao thất bại, từ chối, hủy) thì không hiện gì.
 */
export function RefundSummary({ slip, vi, className }: { slip: ReturnRequest; vi: boolean; className?: string }) {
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
            ? 'Không gồm phí vận chuyển. Ghi nhận khi kho lưu kết quả kiểm.'
            : 'Shipping fee excluded. Recorded once the warehouse saves the inspection.'}
      </p>
    </div>
  )
}
