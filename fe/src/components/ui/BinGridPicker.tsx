import { useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { cn } from '../../lib/cn'
import { Button } from './Button'
import { Input } from './Input'
import { Modal } from './Modal'

export type BinGridSku = {
  sku: string
  /** Tồn còn lại. null khi nguồn dữ liệu không có số lượng. */
  quantity: number | null
}

export type BinGridOption = {
  id: string
  /** Mã kệ, hiện phía trên mỗi ô. */
  code: string
  /** SKU đã gán, nối bằng dấu phẩy khi một ô còn nhiều mã. Có giá trị thì ô đổi màu. */
  sku?: string | null
  /** Từng mã và số còn lại. Ưu tiên hơn `sku` khi vẽ ô. */
  skus?: BinGridSku[]
  /** Nhóm (mã khu) để chia lưới khi kho có nhiều ô. */
  group?: string | null
}

function stockLabel(quantity: number): string {
  return quantity.toLocaleString('vi-VN')
}

function skuLines(bin: BinGridOption): BinGridSku[] {
  if (bin.skus && bin.skus.length > 0) return bin.skus
  if (bin.sku) return [{ sku: bin.sku, quantity: null }]
  return []
}

function fold(value: string): string {
  return value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
}

/**
 * Mã 5 phần `KHU-Dãy-BênKệ-Tầng-Ô` tách thành nhãn kệ và mặt ô.
 * Mã ngắn hơn giữ nguyên, để khỏi cắt nhầm `KA-01-01`.
 */
function placeOf(
  code: string,
  zone: string,
  vi: boolean,
): { shelf: string; face: string } {
  const parts = code.split('-').filter((part) => part.length > 0)
  if (parts.length < 5 || (zone !== '' && parts[0] !== zone)) return { shelf: '', face: code }
  const aisle = parts[1] ?? ''
  const bay = parts[2] ?? ''
  return {
    shelf: `${aisleCaption(aisle, vi)} · ${bayCaption(bay, vi)}`,
    face: parts.slice(3).join('-'),
  }
}

function aisleCaption(token: string, vi: boolean): string {
  const match = /^D(\d+)$/i.exec(token)
  const number = match?.[1] ? String(Number(match[1])) : token
  return vi ? `Dãy ${number}` : `Aisle ${number}`
}

function bayCaption(token: string, vi: boolean): string {
  const match = /^([TP])(\d+)$/i.exec(token)
  if (!match?.[1] || !match[2]) return token
  const left = match[1].toUpperCase() === 'T'
  const side = left ? (vi ? 'Trái' : 'Left') : vi ? 'Phải' : 'Right'
  return `${side} ${match[2]}`
}

/**
 * Chọn một ô kệ bằng lưới. Ô đã gán SKU dùng màu nhấn; ô trống giữ nền thẻ.
 * Tìm kiếm ở đầu, đóng bằng nút X, chọn xong bấm Xác nhận mới ghi giá trị.
 */
export function BinGridPicker({
  bins,
  value,
  onChange,
  placeholder,
  title,
  confirmLabel,
  searchPlaceholder,
  emptyText,
  closeLabel = 'Đóng',
  vi = true,
  disabled = false,
  className,
  'aria-label': ariaLabel,
}: {
  bins: BinGridOption[]
  value: string
  onChange: (id: string) => void
  placeholder: string
  title: string
  confirmLabel: string
  searchPlaceholder: string
  emptyText: string
  closeLabel?: string
  /** Nhãn dãy / trái-phải. Mặc định tiếng Việt. */
  vi?: boolean
  disabled?: boolean
  className?: string
  'aria-label'?: string
}) {
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState(value)
  const [query, setQuery] = useState('')
  const selected = bins.find((bin) => bin.id === value)
  const needle = fold(query.trim())
  const visible = needle
    ? bins.filter((bin) =>
        [bin.code, bin.sku ?? '', bin.group ?? ''].some((part) => fold(part).includes(needle)),
      )
    : bins
  const zones: Array<{ label: string; shelves: Array<{ label: string; bins: BinGridOption[] }> }> = []
  for (const bin of visible) {
    const zoneLabel = bin.group?.trim() ?? ''
    let zone = zones.at(-1)
    if (!zone || zone.label !== zoneLabel) {
      zone = { label: zoneLabel, shelves: [] }
      zones.push(zone)
    }
    const shelfLabel = placeOf(bin.code, zoneLabel, vi).shelf
    let shelf = zone.shelves.at(-1)
    if (!shelf || shelf.label !== shelfLabel) {
      shelf = { label: shelfLabel, bins: [] }
      zone.shelves.push(shelf)
    }
    shelf.bins.push(bin)
  }

  function openDialog(): void {
    setDraft(value)
    setQuery('')
    setOpen(true)
  }

  function confirm(): void {
    if (!draft) return
    onChange(draft)
    setOpen(false)
  }

  return (
    <>
      <Button
        type="button"
        variant="secondary"
        aria-label={ariaLabel}
        aria-haspopup="dialog"
        disabled={disabled || bins.length === 0}
        className={cn('w-full justify-between font-normal', className)}
        onClick={openDialog}
      >
        <span className={cn('truncate font-mono', selected ? 'text-ink' : 'text-ink-tertiary')}>
          {selected ? selected.code : placeholder}
        </span>
        <ChevronDown className="text-ink-muted" />
      </Button>
      <Modal
        open={open}
        size="lg"
        title={title}
        closeLabel={closeLabel}
        onClose={() => setOpen(false)}
        footer={
          <Button className="w-full" disabled={!draft} onClick={confirm}>
            {confirmLabel}
          </Button>
        }
      >
        <div className="flex flex-col gap-3">
          <Input
            value={query}
            placeholder={searchPlaceholder}
            aria-label={searchPlaceholder}
            onChange={(event) => setQuery(event.target.value)}
          />
          <div className="max-h-[min(28rem,55vh)] overflow-x-hidden overflow-y-auto overscroll-y-contain">
            {zones.length === 0 ? (
              <p className="py-6 text-center text-sm text-ink-muted">{emptyText}</p>
            ) : (
              <div className="space-y-3">
                {zones.map((zone) => (
                  <section key={zone.label || 'bins'}>
                    {zone.label ? (
                      <p className="sticky top-0 z-10 mb-1.5 bg-surface py-1 text-sm font-semibold text-ink">
                        {zone.label}
                        <span className="ml-2 text-xs font-normal text-ink-muted">
                          {zone.shelves.reduce((sum, shelf) => sum + shelf.bins.length, 0)} ô
                        </span>
                      </p>
                    ) : null}
                    <div className="space-y-2">
                      {zone.shelves.map((shelf) => (
                        <div key={`${zone.label}:${shelf.label}`}>
                          {shelf.label ? (
                            <p className="mb-1 text-xs text-ink-muted">{shelf.label}</p>
                          ) : null}
                          <div className="grid grid-cols-[repeat(auto-fill,minmax(11.5rem,1fr))] gap-1">
                            {shelf.bins.map((bin) => {
                              const lines = skuLines(bin)
                              const assigned = lines.length > 0
                              const picked = draft === bin.id
                              const face = placeOf(bin.code, zone.label, vi).face
                              const detail = lines
                                .map((line) =>
                                  line.quantity === null ? line.sku : `${line.sku}, ${stockLabel(line.quantity)}`,
                                )
                                .join('; ')
                              return (
                                <button
                                  key={bin.id}
                                  type="button"
                                  aria-pressed={picked}
                                  aria-label={detail ? `${bin.code}, ${detail}` : bin.code}
                                  title={detail ? `${bin.code} · ${detail}` : bin.code}
                                  onClick={() => setDraft(bin.id)}
                                  className={cn(
                                    'flex min-w-0 flex-col items-stretch gap-0.5 rounded border px-1.5 py-1 text-left',
                                    'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus',
                                    assigned
                                      ? 'border-primary/40 bg-primary-soft'
                                      : 'border-line bg-surface hover:bg-surface-alt',
                                    picked && 'ring-2 ring-primary',
                                  )}
                                >
                                  <span className="truncate font-mono text-xs leading-tight text-ink-muted">
                                    {face}
                                  </span>
                                  {lines.map((line) => (
                                    <span key={line.sku} className="flex min-w-0 items-baseline gap-1">
                                      <span className="min-w-0 flex-1 truncate text-xs font-medium leading-tight text-primary">
                                        {line.sku}
                                      </span>
                                      {line.quantity === null ? null : (
                                        <span className="shrink-0 text-xs leading-tight text-ink tabular-nums">
                                          {stockLabel(line.quantity)}
                                        </span>
                                      )}
                                    </span>
                                  ))}
                                </button>
                              )
                            })}
                          </div>
                        </div>
                      ))}
                    </div>
                  </section>
                ))}
              </div>
            )}
          </div>
        </div>
      </Modal>
    </>
  )
}
