import { useEffect, useMemo, useRef, useState } from 'react'
import type { ColorRecord } from '../../api/catalog.api'
import type { AddRackCellsInput } from '../../api/warehouse.api'
import type { SpaceDraft } from '../../components/warehouse/bin-picker/space-link'
import { Button } from '../../components/ui/Button'
import { CountInput } from '../../components/ui/Input'
import { Select } from '../../components/ui/Select'
import { PICK_BIN_MAX_CAPACITY } from '../../lib/bin-capacity'
import type { BinLocationRecord, CategoryRecord } from '../../types/warehouse-admin'

const MAX_CELLS = 9
type NewCell = { size: string; color: string }

/** Giá trị gặp nhiều nhất, để điền sẵn giống các ô bên cạnh. */
function common<T>(values: T[]): T | undefined {
  const count = new Map<T, number>()
  for (const value of values) count.set(value, (count.get(value) ?? 0) + 1)
  return [...count].sort((a, b) => b[1] - a[1])[0]?.[0]
}

/** Thêm ô vào một tầng của kệ đã có. Ô mới nối tiếp sau ô cuối, mã ô cũ giữ nguyên. */
export function AddCellsForm({ vi, zoneCode, bins, categories, colors, draft, busy, onSubmit }: {
  vi: boolean
  zoneCode: string
  /** Ô của khu đang chọn. */
  bins: BinLocationRecord[]
  /** Loại hàng cấp 2 đang dùng. */
  categories: CategoryRecord[]
  colors: ColorRecord[]
  draft: SpaceDraft | null
  busy: boolean
  onSubmit: (input: AddRackCellsInput) => Promise<void>
}) {
  const racks = useMemo(() => {
    const map = new Map<string, { key: string; aisle: string; side: 'T' | 'P'; bay: number; tiers: Map<number, BinLocationRecord[]> }>()
    for (const bin of bins) {
      if (!bin.side) continue
      const key = `${bin.aisle}-${bin.side}${String(bin.rack).padStart(2, '0')}`
      const rack = map.get(key) ?? { key, aisle: bin.aisle, side: bin.side, bay: bin.rack, tiers: new Map<number, BinLocationRecord[]>() }
      rack.tiers.set(bin.level, [...(rack.tiers.get(bin.level) ?? []), bin])
      map.set(key, rack)
    }
    return [...map.values()].sort((a, b) => a.key.localeCompare(b.key, 'en', { numeric: true }))
  }, [bins])
  // Số thứ tự ô mới nối sau ô lớn nhất, kể cả khi giữa tầng có ô đã xóa.
  const lastOf = (row: BinLocationRecord[] | undefined): number => Math.max(0, ...(row ?? []).map((bin) => bin.cell ?? 0))

  const fromDraft = draft?.kind === 'cells' && draft.aisle && draft.side && draft.bay ? `${draft.aisle}-${draft.side}${String(draft.bay).padStart(2, '0')}` : ''
  const [rackKey, setRackKey] = useState(fromDraft)
  const rack = racks.find((row) => row.key === rackKey) ?? (rackKey ? undefined : racks.find((row) => [...row.tiers.values()].some((tier) => lastOf(tier) < MAX_CELLS)))
  const tiers = rack ? [...rack.tiers.keys()].sort((a, b) => a - b) : []
  const top = tiers.at(-1) ?? 0
  const tierOptions = top > 0 && top < MAX_CELLS ? [...tiers, top + 1] : tiers
  const [pickedTier, setPickedTier] = useState<number | null>(fromDraft ? (draft?.tier ?? null) : null)
  const tier = pickedTier && tierOptions.includes(pickedTier) ? pickedTier : (tierOptions.find((no) => lastOf(rack?.tiers.get(no)) < MAX_CELLS) ?? 0)
  const row = rack?.tiers.get(tier) ?? []
  const last = lastOf(row)
  const room = tier ? MAX_CELLS - last : 0
  const around = row.length > 0 ? row : rack ? [...rack.tiers.values()].flat() : []

  const [pickedCategory, setPickedCategory] = useState(draft?.category ?? '')
  const categoryCode = pickedCategory || (common(around.flatMap((bin) => bin.designated?.categoryCode ?? [])) ?? '')
  const category = categories.find((item) => item.code === categoryCode)
  const [cells, setCells] = useState<NewCell[]>(() => Array.from({ length: Math.max(1, fromDraft ? (draft?.room ?? 1) : 1) }, (_, index) => (index === 0 && fromDraft ? { size: draft?.size ?? '', color: draft?.color ?? '' } : { size: '', color: '' })))
  const shown = cells.slice(0, Math.max(1, room))
  const [typedCapacity, setTypedCapacity] = useState<string | null>(null)
  const capacity = typedCapacity ?? String(common(around.flatMap((bin) => bin.capacity ?? [])) ?? '')
  const capacityOk = Number.isInteger(Number(capacity)) && Number(capacity) >= 1 && Number(capacity) <= PICK_BIN_MAX_CAPACITY
  const ready = rack && tier > 0 && room > 0 && category && capacityOk
  const code = (no: number): string => `${zoneCode}-${rack?.key ?? ''}-T${String(tier).padStart(2, '0')}-${no}`

  const form = useRef<HTMLFormElement>(null)
  useEffect(() => { if (draft) form.current?.scrollIntoView?.({ block: 'center' }) }, [draft])

  if (racks.length === 0) return <p className="text-sm text-ink-muted">{vi ? 'Khu này chưa có kệ nào để thêm ô. Hãy tạo kệ mới trước.' : 'This zone has no rack to extend. Create a rack first.'}</p>
  const edit = (index: number, patch: Partial<NewCell>): void => setCells(shown.map((cell, at) => (at === index ? { ...cell, ...patch } : cell)))
  return (
    <form
      ref={form}
      className="space-y-4"
      aria-label={vi ? 'Thêm ô vào kệ có sẵn' : 'Add bins to a rack'}
      onSubmit={(event) => {
        event.preventDefault()
        if (!ready) return
        void onSubmit({
          aisle: rack.aisle, side: rack.side, bay: rack.bay, tier, category_code: category.code, capacity_per_cell: Number(capacity),
          cells: shown.map((cell) => ({ ...(category.sizeScale.includes(cell.size) ? { size: cell.size } : {}), ...(cell.color ? { color_code: cell.color } : {}) })),
        })
      }}
    >
      <div className="grid items-start gap-3 sm:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)]">
        <Select
          searchable
          label={vi ? 'Kệ' : 'Rack'}
          value={rack?.key ?? ''}
          onChange={(value) => { setRackKey(value); setPickedTier(null); setTypedCapacity(null) }}
          options={racks.map((item) => ({ value: item.key, label: vi ? `Lối ${item.aisle.replace(/^D/, '')}, ${item.side === 'T' ? 'Trái' : 'Phải'}, kệ ${String(item.bay).padStart(2, '0')}` : `Aisle ${item.aisle.replace(/^D/, '')}, ${item.side === 'T' ? 'Left' : 'Right'}, rack ${String(item.bay).padStart(2, '0')}` }))}
        />
        <Select
          label={vi ? 'Tầng' : 'Tier'}
          value={tier ? String(tier) : ''}
          onChange={(value) => setPickedTier(Number(value))}
          options={tierOptions.map((no) => {
            const count = rack?.tiers.get(no)?.length ?? 0
            return { value: String(no), label: count ? (vi ? `Tầng ${no}, đang có ${count} ô` : `Tier ${no}, ${count} bins`) : vi ? `Tầng ${no}, tầng mới` : `Tier ${no}, new` }
          })}
        />
        <Select
          searchable
          label={vi ? 'Loại hàng' : 'Product type'}
          placeholder={vi ? 'Chọn loại' : 'Choose type'}
          value={category?.code ?? ''}
          onChange={setPickedCategory}
          options={categories.map((item) => ({ value: item.code, label: `${item.code} · ${item.name}` }))}
        />
        <CountInput
          label={vi ? 'Số ô thêm' : 'New bins'}
          max={Math.max(1, room)}
          value={shown.length}
          onChange={(event) => {
            const count = Math.max(1, Math.min(Math.max(1, room), Math.trunc(Number(event.target.value)) || 1))
            setCells(Array.from({ length: count }, (_, index) => shown[index] ?? { size: '', color: '' }))
          }}
        />
        <CountInput
          label={vi ? 'Sức chứa mỗi ô' : 'Capacity per bin'}
          max={PICK_BIN_MAX_CAPACITY}
          required
          value={capacity}
          error={capacity !== '' && !capacityOk ? (vi ? `Từ 1 đến ${PICK_BIN_MAX_CAPACITY}.` : `1 to ${PICK_BIN_MAX_CAPACITY}.`) : undefined}
          onChange={(event) => setTypedCapacity(event.target.value)}
        />
      </div>
      {room > 0 ? (
        <fieldset className="space-y-2">
          <legend className="text-xs text-ink-muted">{vi ? 'Size và màu dự kiến của từng ô, để trống nếu chưa biết' : 'Planned size and color per bin, leave empty if unknown'}</legend>
          <div className="grid gap-3 lg:grid-cols-2">
            {shown.map((cell, index) => {
              const name = vi ? `Ô ${last + index + 1}` : `Bin ${last + index + 1}`
              return (
                <div key={index} className="grid grid-cols-[2.25rem_minmax(0,1fr)_minmax(0,1.5fr)] items-center gap-2">
                  <span className="text-sm text-ink">{name}</span>
                  <Select aria-label={`Size ${name}`} placeholder="Size" value={category?.sizeScale.includes(cell.size) ? cell.size : ''} onChange={(size) => edit(index, { size })} options={[{ value: '', label: 'Size' }, ...(category?.sizeScale ?? []).map((size) => ({ value: size, label: size }))]} />
                  <Select searchable aria-label={`${vi ? 'Màu' : 'Color'} ${name}`} placeholder={vi ? 'Màu' : 'Color'} value={colors.some((color) => color.code === cell.color) ? cell.color : ''} onChange={(color) => edit(index, { color })} options={[{ value: '', label: vi ? 'Màu' : 'Color' }, ...colors.map((color) => ({ value: color.code, label: color.name }))]} />
                </div>
              )
            })}
          </div>
        </fieldset>
      ) : null}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
        <p className="text-xs text-ink-muted">
          {room > 0 ? <>{vi ? 'Mã ô mới: ' : 'New codes: '}<span className="font-mono text-ink">{code(last + 1)}{shown.length > 1 ? ` … ${code(last + shown.length)}` : ''}</span></> : vi ? `Tầng này đã đủ ${MAX_CELLS} ô.` : `This tier already has ${MAX_CELLS} bins.`}
        </p>
        <Button type="submit" disabled={busy || !ready}>{vi ? 'Thêm ô' : 'Add bins'}</Button>
      </div>
    </form>
  )
}
