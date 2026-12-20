import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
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
  /** Tên khu hiện cạnh mã, ví dụ KA: Áo. */
  groupName?: string | null
}

type ParsedRack = {
  aisle: string
  aisleNo: number
  side: 'T' | 'P'
  bay: string
  bayNo: number
  face: string
}

type RackView = {
  key: string
  side: 'T' | 'P'
  bay: string
  bins: BinGridOption[]
}

type AisleView = {
  key: string
  aisle: string
  aisleNo: number
  left: RackView[]
  right: RackView[]
}

type ZoneView = {
  label: string
  name: string
  aisles: AisleView[]
  loose: BinGridOption[]
}

function zoneHeading(zone: ZoneView): string {
  return zone.name ? `${zone.label}: ${zone.name}` : zone.label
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

function binHaystack(bin: BinGridOption): string {
  return [bin.code, bin.sku ?? '', bin.group ?? '', bin.groupName ?? '', ...skuLines(bin).map((line) => line.sku)].join(' ')
}

/** Chữ cái khu: KA → A. Mã khác thì lấy chữ cái đầu. */
function zoneLetter(group: string): string {
  const token = group.trim().toUpperCase()
  const coded = /^K([A-Z])$/.exec(token)
  if (coded?.[1]) return coded[1]
  const first = token.charAt(0)
  return /[A-Z]/.test(first) ? first : ''
}

/**
 * Mã 5 phần `KHU-Dãy-BênKệ-Tầng-Ô`. Mã ngắn hơn không phải kệ chuẩn mới.
 */
function parseRack(code: string, zone: string): ParsedRack | null {
  const parts = code.split('-').filter((part) => part.length > 0)
  if (parts.length < 5) return null
  if (zone !== '' && parts[0] !== zone) return null
  const aisleToken = parts[1] ?? ''
  const bayToken = parts[2] ?? ''
  const aisleMatch = /^D(\d+)$/i.exec(aisleToken)
  const bayMatch = /^([TP])(\d+)$/i.exec(bayToken)
  if (!aisleMatch?.[1] || !bayMatch?.[1] || !bayMatch[2]) return null
  const side = bayMatch[1].toUpperCase() === 'T' ? 'T' : 'P'
  return {
    aisle: aisleToken.toUpperCase(),
    aisleNo: Number(aisleMatch[1]),
    side,
    bay: bayMatch[2].padStart(2, '0'),
    bayNo: Number(bayMatch[2]),
    face: parts.slice(3).join('-'),
  }
}

function rackKey(zone: string, parsed: ParsedRack): string {
  return `${zone}|${parsed.aisle}|${parsed.side}|${parsed.bay}`
}

function aisleTitle(aisleNo: number, vi: boolean): string {
  return vi ? `Lối đi ${String(aisleNo)}` : `Aisle ${String(aisleNo)}`
}

function sideWord(side: 'T' | 'P', vi: boolean): string {
  if (side === 'T') return vi ? 'Trái' : 'Left'
  return vi ? 'Phải' : 'Right'
}

function rackCaption(bay: string, vi: boolean): string {
  return vi ? `Kệ ${bay}` : `Bay ${bay}`
}

function sortRacks(rows: RackView[]): RackView[] {
  return [...rows].sort((a, b) => Number(a.bay) - Number(b.bay))
}

function buildZones(bins: BinGridOption[]): ZoneView[] {
  const zones: ZoneView[] = []
  const zoneIndex = new Map<string, ZoneView>()
  const aisleIndex = new Map<string, AisleView>()
  const rackIndex = new Map<string, RackView>()

  for (const bin of bins) {
    const zoneLabel = bin.group?.trim() ?? ''
    let zone = zoneIndex.get(zoneLabel)
    if (!zone) {
      zone = { label: zoneLabel, name: bin.groupName?.trim() ?? '', aisles: [], loose: [] }
      zoneIndex.set(zoneLabel, zone)
      zones.push(zone)
    } else if (!zone.name && bin.groupName?.trim()) {
      zone.name = bin.groupName.trim()
    }
    const parsed = parseRack(bin.code, zoneLabel)
    if (!parsed) {
      zone.loose.push(bin)
      continue
    }
    const aKey = `${zoneLabel}|${parsed.aisle}`
    let aisle = aisleIndex.get(aKey)
    if (!aisle) {
      aisle = { key: aKey, aisle: parsed.aisle, aisleNo: parsed.aisleNo, left: [], right: [] }
      aisleIndex.set(aKey, aisle)
      zone.aisles.push(aisle)
    }
    const rKey = rackKey(zoneLabel, parsed)
    let rack = rackIndex.get(rKey)
    if (!rack) {
      rack = { key: rKey, side: parsed.side, bay: parsed.bay, bins: [] }
      rackIndex.set(rKey, rack)
      if (parsed.side === 'T') aisle.left.push(rack)
      else aisle.right.push(rack)
    }
    rack.bins.push(bin)
  }

  for (const zone of zones) {
    zone.aisles.sort((a, b) => a.aisleNo - b.aisleNo)
    for (const aisle of zone.aisles) {
      aisle.left = sortRacks(aisle.left)
      aisle.right = sortRacks(aisle.right)
    }
  }
  return zones
}

function CellButton({
  bin,
  zone,
  draft,
  onPick,
}: {
  bin: BinGridOption
  zone: string
  draft: string
  onPick: (id: string) => void
}) {
  const lines = skuLines(bin)
  const assigned = lines.length > 0
  const picked = draft === bin.id
  const parsed = parseRack(bin.code, zone)
  const face = parsed?.face ?? bin.code
  const detail = lines
    .map((line) => (line.quantity === null ? line.sku : `${line.sku}, ${stockLabel(line.quantity)}`))
    .join('; ')
  return (
    <button
      type="button"
      aria-pressed={picked}
      aria-label={detail ? `${bin.code}, ${detail}` : bin.code}
      title={detail ? `${bin.code} · ${detail}` : bin.code}
      onClick={() => onPick(bin.id)}
      className={cn(
        'flex min-w-0 flex-col items-stretch gap-0.5 rounded border px-1.5 py-1 text-left',
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus',
        assigned ? 'border-primary/40 bg-primary-soft' : 'border-line bg-surface hover:bg-surface-alt',
        picked && 'ring-2 ring-primary',
      )}
    >
      <span className="truncate font-mono text-xs leading-tight text-ink-muted">{face}</span>
      {lines.map((line) => (
        <span key={line.sku} className="flex min-w-0 items-baseline gap-1">
          <span className="min-w-0 flex-1 truncate text-xs font-medium leading-tight text-primary">{line.sku}</span>
          {line.quantity === null ? null : (
            <span className="shrink-0 text-xs leading-tight text-ink tabular-nums">{stockLabel(line.quantity)}</span>
          )}
        </span>
      ))}
    </button>
  )
}

function CellGrid({
  bins,
  zone,
  draft,
  onPick,
}: {
  bins: BinGridOption[]
  zone: string
  draft: string
  onPick: (id: string) => void
}) {
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(11.5rem,1fr))] gap-1">
      {bins.map((bin) => (
        <CellButton key={bin.id} bin={bin} zone={zone} draft={draft} onPick={onPick} />
      ))}
    </div>
  )
}

function rackFill(rack: RackView): { occupied: number; count: number; partial: boolean; full: boolean } {
  const count = rack.bins.length
  const occupied = rack.bins.filter((bin) => skuLines(bin).length > 0).length
  return {
    occupied,
    count,
    partial: occupied > 0 && occupied < count,
    full: count > 0 && occupied === count,
  }
}

function RackButton({
  rack,
  vi,
  open,
  selected,
  onToggle,
}: {
  rack: RackView
  vi: boolean
  open: boolean
  selected: boolean
  onToggle: () => void
}) {
  const { occupied, count, partial, full } = rackFill(rack)
  const unit = vi ? 'ô' : 'bins'
  const occupancyLabel = partial ? `${String(occupied)}/${String(count)} ${unit}` : `${String(count)} ${unit}`
  const fillPct = count === 0 ? 0 : (occupied / count) * 100
  return (
    <button
      type="button"
      aria-expanded={open}
      aria-controls={`rack-${rack.key}`}
      aria-label={`${sideWord(rack.side, vi)} ${rackCaption(rack.bay, vi)}, ${occupancyLabel}`}
      onClick={onToggle}
      className={cn(
        'relative flex w-full items-center justify-between gap-2 overflow-hidden rounded border px-2.5 py-2 text-left text-sm',
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus',
        full && 'border-primary/40 bg-primary-soft',
        partial && 'border-primary/40 bg-surface',
        !full && !partial && 'border-line bg-surface hover:bg-surface-alt',
        open && 'ring-2 ring-primary',
        selected && !open && 'ring-1 ring-primary/60',
      )}
    >
      {partial ? (
        <span
          aria-hidden
          data-rack-fill=""
          className="pointer-events-none absolute inset-y-0 left-0 bg-primary-soft"
          style={{ width: `${String(fillPct)}%` }}
        />
      ) : null}
      <span className="relative z-10 min-w-0">
        <span className="block font-medium text-ink">{rackCaption(rack.bay, vi)}</span>
        <span className="text-xs text-ink-muted">{occupancyLabel}</span>
      </span>
      <ChevronDown
        className={cn(
          'relative z-10 size-4 shrink-0 text-ink-muted transition-transform duration-150',
          open && 'rotate-180',
        )}
      />
    </button>
  )
}

/** Hàng chip vừa một dòng; từ 9 chữ cái đổi sang chỉ mục dọc để 26 chữ không che bản đồ. */
const LETTER_CHIP_MAX = 8

function AlphabetFilter({
  alphabet,
  letter,
  vi,
  dense,
  onPick,
}: {
  alphabet: string[]
  letter: string
  vi: boolean
  dense: boolean
  onPick: (next: string) => void
}) {
  const letterRefs = useRef<Record<string, HTMLButtonElement | null>>({})
  const allLabel = vi ? 'Tất cả' : 'All'
  const groupLabel = vi ? 'Lọc khu theo chữ cái' : 'Filter zones by letter'

  useEffect(() => {
    if (!letter) return
    const node = letterRefs.current[letter]
    if (node && typeof node.scrollIntoView === 'function') {
      node.scrollIntoView({ inline: 'nearest', block: 'nearest', behavior: 'smooth' })
    }
  }, [letter])

  function letterButton(item: string, compact: boolean) {
    const selected = letter === item
    return (
      <button
        key={item}
        type="button"
        ref={(node) => {
          letterRefs.current[item] = node
        }}
        aria-pressed={selected}
        aria-label={vi ? `Khu ${item}` : `Zone ${item}`}
        className={cn(
          'shrink-0 font-mono font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus',
          compact
            ? 'flex h-5 w-full items-center justify-center rounded-sm text-xs leading-none'
            : 'h-auto min-w-8 rounded-md px-2.5 py-1.5 text-xs',
          selected ? 'bg-primary text-on-primary' : 'text-ink-muted hover:bg-surface-alt hover:text-ink',
        )}
        onClick={() => onPick(item)}
      >
        {item}
      </button>
    )
  }

  if (dense) {
    return (
      <div
        role="group"
        aria-label={groupLabel}
        className="flex max-h-[min(28rem,55vh)] w-10 shrink-0 flex-col overflow-y-auto overscroll-y-contain rounded-md border border-hairline py-0.5 [scrollbar-width:thin]"
      >
        <button
          type="button"
          aria-pressed={letter === ''}
          aria-label={allLabel}
          title={allLabel}
          className={cn(
            'mx-0.5 mb-0.5 rounded-sm px-0.5 py-1 text-center font-mono text-xs leading-none font-semibold',
            'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus',
            letter === '' ? 'bg-primary text-on-primary' : 'text-ink-muted hover:bg-surface-alt hover:text-ink',
          )}
          onClick={() => onPick('')}
        >
          A–Z
        </button>
        {alphabet.map((item) => letterButton(item, true))}
      </div>
    )
  }

  return (
    <div role="group" aria-label={groupLabel} className="flex max-w-full items-stretch overflow-hidden rounded-md border border-hairline">
      <div className="shrink-0 border-r border-hairline p-0.5">
        <Button
          type="button"
          variant={letter === '' ? 'primary' : 'ghost'}
          size="sm"
          aria-pressed={letter === ''}
          className="h-auto px-2.5 py-1.5 text-xs whitespace-nowrap"
          onClick={() => onPick('')}
        >
          {allLabel}
        </Button>
      </div>
      <div className="min-w-0 flex-1 overflow-x-auto overscroll-x-contain p-0.5 [scrollbar-width:thin]">
        <div className="flex w-max">
          {alphabet.map((item) => letterButton(item, false))}
        </div>
      </div>
    </div>
  )
}

/**
 * Chọn một ô kệ. Kệ chuẩn mới: khu → lối đi (trái/phải) → nhấn kệ mới hiện ô.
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
  filters,
  'aria-label': ariaLabel,
}: {
  bins: BinGridOption[]
  /** Bộ lọc thêm, đặt cạnh ô tìm trong hộp chọn. */
  filters?: ReactNode
  value: string
  onChange: (id: string) => void
  placeholder: string
  title: string
  confirmLabel: string
  searchPlaceholder: string
  emptyText: string
  closeLabel?: string
  /** Nhãn lối đi / trái-phải. Mặc định tiếng Việt. */
  vi?: boolean
  disabled?: boolean
  className?: string
  'aria-label'?: string
}) {
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState(value)
  const [query, setQuery] = useState('')
  const [letter, setLetter] = useState('')
  const [focusRack, setFocusRack] = useState<string | null | 'none'>(null)
  const selected = bins.find((bin) => bin.id === value)
  const needle = fold(query.trim())
  const alphabet = useMemo(() => {
    const letters = new Set<string>()
    for (const bin of bins) {
      const next = zoneLetter(bin.group ?? '')
      if (next) letters.add(next)
    }
    return [...letters].sort()
  }, [bins])
  const visible = useMemo(() => {
    return bins.filter((bin) => {
      if (needle && !fold(binHaystack(bin)).includes(needle)) return false
      if (letter && zoneLetter(bin.group ?? '') !== letter) return false
      return true
    })
  }, [bins, needle, letter])
  const zones = useMemo(() => buildZones(visible), [visible])
  const denseAlphabet = alphabet.length > LETTER_CHIP_MAX

  const draftBin = bins.find((bin) => bin.id === draft)
  const draftRackKey = draftBin
    ? (() => {
        const zone = draftBin.group?.trim() ?? ''
        const parsed = parseRack(draftBin.code, zone)
        return parsed ? rackKey(zone, parsed) : null
      })()
    : null

  const searchRackKeys = useMemo(() => {
    if (!needle) return new Set<string>()
    const keys = new Set<string>()
    for (const bin of visible) {
      const zone = bin.group?.trim() ?? ''
      const parsed = parseRack(bin.code, zone)
      if (parsed) keys.add(rackKey(zone, parsed))
    }
    return keys
  }, [needle, visible])

  function isRackOpen(key: string): boolean {
    if (searchRackKeys.has(key)) return true
    if (focusRack === 'none') return false
    if (focusRack === key) return true
    if (focusRack === null && draftRackKey === key) return true
    return false
  }

  function toggleRack(key: string): void {
    setFocusRack((current) => {
      const already =
        searchRackKeys.has(key) || current === key || (current === null && draftRackKey === key)
      if (already && !searchRackKeys.has(key)) return 'none'
      return key
    })
  }

  function openDialog(): void {
    setDraft(value)
    setQuery('')
    setLetter('')
    setFocusRack(null)
    setOpen(true)
  }

  function confirm(): void {
    if (!draft) return
    onChange(draft)
    setOpen(false)
  }

  function openAisleRacks(aisle: AisleView): RackView[] {
    return [...aisle.left, ...aisle.right].filter((rack) => isRackOpen(rack.key))
  }

  function pickLetter(next: string): void {
    setLetter((current) => (next === '' || current === next ? '' : next))
    setFocusRack(null)
  }

  return (
    <>
      <Button
        type="button"
        variant="secondary"
        aria-label={ariaLabel}
        aria-haspopup="dialog"
        disabled={disabled || (bins.length === 0 && !filters)}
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
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <Input
              wrapperClassName="min-w-48 flex-1"
              className="min-w-48 flex-1"
              value={query}
              placeholder={searchPlaceholder}
              aria-label={searchPlaceholder}
              onChange={(event) => setQuery(event.target.value)}
            />
            {filters}
          </div>
          {alphabet.length > 1 && !denseAlphabet ? (
            <AlphabetFilter alphabet={alphabet} letter={letter} vi={vi} dense={false} onPick={pickLetter} />
          ) : null}
          <div className={cn('flex min-h-0 gap-2', denseAlphabet && 'items-start')}>
            <div className="min-w-0 flex-1 max-h-[min(28rem,55vh)] overflow-x-hidden overflow-y-auto overscroll-y-contain">
            {zones.length === 0 ? (
              <p className="py-6 text-center text-sm text-ink-muted">{emptyText}</p>
            ) : (
              <div className="space-y-4">
                {zones.map((zone) => {
                  const binCount =
                    zone.loose.length +
                    zone.aisles.reduce(
                      (sum, aisle) =>
                        sum +
                        aisle.left.reduce((n, rack) => n + rack.bins.length, 0) +
                        aisle.right.reduce((n, rack) => n + rack.bins.length, 0),
                      0,
                    )
                  return (
                    <section key={zone.label || 'bins'}>
                      {zone.label ? (
                        <p className="sticky top-0 z-10 mb-2 bg-surface py-1 text-sm font-semibold text-ink">
                          {zoneHeading(zone)}
                          <span className="ml-2 text-xs font-normal text-ink-muted">
                            {binCount} {vi ? 'ô' : 'bins'}
                          </span>
                        </p>
                      ) : null}
                      <div className="space-y-3">
                        {zone.aisles.map((aisle) => {
                          const opened = openAisleRacks(aisle)
                          return (
                            <div key={aisle.key} className="rounded-md border border-line">
                              <p className="border-b border-line px-3 py-2 text-sm font-semibold text-ink">
                                {aisleTitle(aisle.aisleNo, vi)}
                                <span className="ml-2 font-mono text-xs font-normal text-ink-muted">{aisle.aisle}</span>
                              </p>
                              <div className="grid grid-cols-[minmax(0,1fr)_2.5rem_minmax(0,1fr)] gap-2 p-2">
                                <div className="space-y-1.5">
                                  <p className="text-xs font-medium text-ink-muted">{vi ? 'Trái' : 'Left'}</p>
                                  {aisle.left.length === 0 ? (
                                    <p className="text-xs text-ink-subtle">{vi ? 'Chưa có kệ' : 'No racks'}</p>
                                  ) : (
                                    aisle.left.map((rack) => (
                                      <RackButton
                                        key={rack.key}
                                        rack={rack}
                                        vi={vi}
                                        open={isRackOpen(rack.key)}
                                        selected={draftRackKey === rack.key}
                                        onToggle={() => toggleRack(rack.key)}
                                      />
                                    ))
                                  )}
                                </div>
                                <div
                                  aria-hidden
                                  className="flex items-center justify-center rounded-sm bg-surface-sunken font-mono text-[10px] font-semibold tracking-wide text-ink-subtle"
                                >
                                  {aisle.aisle}
                                </div>
                                <div className="space-y-1.5">
                                  <p className="text-xs font-medium text-ink-muted">{vi ? 'Phải' : 'Right'}</p>
                                  {aisle.right.length === 0 ? (
                                    <p className="text-xs text-ink-subtle">{vi ? 'Chưa có kệ' : 'No racks'}</p>
                                  ) : (
                                    aisle.right.map((rack) => (
                                      <RackButton
                                        key={rack.key}
                                        rack={rack}
                                        vi={vi}
                                        open={isRackOpen(rack.key)}
                                        selected={draftRackKey === rack.key}
                                        onToggle={() => toggleRack(rack.key)}
                                      />
                                    ))
                                  )}
                                </div>
                              </div>
                              {opened.map((rack) => (
                                <div key={rack.key} id={`rack-${rack.key}`} className="border-t border-line px-3 py-2">
                                  <p className="mb-1.5 text-xs font-medium text-ink">
                                    {sideWord(rack.side, vi)} · {rackCaption(rack.bay, vi)}
                                  </p>
                                  <CellGrid bins={rack.bins} zone={zone.label} draft={draft} onPick={setDraft} />
                                </div>
                              ))}
                            </div>
                          )
                        })}
                        {zone.loose.length > 0 ? (
                          <CellGrid bins={zone.loose} zone={zone.label} draft={draft} onPick={setDraft} />
                        ) : null}
                      </div>
                    </section>
                  )
                })}
              </div>
            )}
          </div>
          {alphabet.length > 1 && denseAlphabet ? (
            <AlphabetFilter alphabet={alphabet} letter={letter} vi={vi} dense onPick={pickLetter} />
          ) : null}
          </div>
        </div>
      </Modal>
    </>
  )
}
