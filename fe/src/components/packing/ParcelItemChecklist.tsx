import type { ReactElement } from 'react'
import { Check, Undo2 } from 'lucide-react'
import type { ParcelOrderBlock } from '../../lib/parcel-item-lines'
import { Button } from '../ui/Button'

/**
 * Danh sách đối chiếu của một kiện: mỗi SKU một dòng với số đã quét / số cần, gom theo đơn.
 * `onUnscan` có thì dòng đã quét hiện nút gỡ 1 cái (lý do hỏi ở hộp xác nhận).
 */
export function ParcelItemChecklist({
  blocks,
  vi,
  disabled = false,
  showScanProgress = true,
  onUnscan,
}: {
  blocks: ParcelOrderBlock[]
  vi: boolean
  disabled?: boolean
  showScanProgress?: boolean
  onUnscan?: (line: { sku: string; itemKey: string }) => void
}): ReactElement | null {
  if (blocks.length === 0) return null
  return (
    <div className="overflow-hidden rounded-lg border border-line">
      {blocks.map((block) => (
        <section key={block.key} className="border-t border-line first:border-t-0">
          {block.heading ? (
            <p className="bg-surface-alt px-3 py-1.5 text-xs font-semibold text-ink">{block.heading}</p>
          ) : (
            <p className="bg-surface-alt px-3 py-1.5 text-xs text-ink-muted">
              {vi ? 'Chưa rõ mã đơn sàn' : 'Platform order code unavailable'}
            </p>
          )}
          <ul className="divide-y divide-line">
            {block.items.map((line) => {
              const done = line.scanned >= line.total
              const key = line.lastScannedKey
              return (
                <li key={line.sku} className="flex min-h-10 items-center gap-2 py-1 pr-1 pl-3">
                  {showScanProgress ? <span
                    aria-hidden
                    className={`flex size-4 shrink-0 items-center justify-center rounded-full ${
                      done ? 'bg-success text-white' : 'border border-line'
                    }`}
                  >
                    {done ? <Check className="size-3" /> : null}
                  </span> : null}
                  <span className={`min-w-0 flex-1 font-mono text-xs break-all ${done ? 'text-ink-muted' : 'text-ink'}`}>
                    {line.sku}
                  </span>
                  {showScanProgress ? <span
                    className={`shrink-0 text-sm tabular-nums ${done ? 'text-success' : 'font-semibold text-ink'}`}
                    aria-label={
                      vi
                        ? `Đã quét ${String(line.scanned)} trên ${String(line.total)}`
                        : `Scanned ${String(line.scanned)} of ${String(line.total)}`
                    }
                  >
                    {String(line.scanned)}/{String(line.total)}
                  </span> : <span className="pr-2 text-sm text-ink">×{String(line.total)}</span>}
                  {/* Giữ chỗ cho nút gỡ để cột số luôn thẳng hàng. */}
                  {showScanProgress ? <span className="flex size-8 shrink-0 items-center justify-center">
                    {onUnscan && key ? (
                      <Button
                        iconOnly
                        variant="ghost"
                        size="sm"
                        disabled={disabled}
                        icon={<Undo2 aria-hidden />}
                        aria-label={vi ? `Gỡ 1 cái ${line.sku}` : `Remove one ${line.sku}`}
                        onClick={() => onUnscan({ sku: line.sku, itemKey: key })}
                      />
                    ) : null}
                  </span> : null}
                </li>
              )
            })}
          </ul>
        </section>
      ))}
    </div>
  )
}
