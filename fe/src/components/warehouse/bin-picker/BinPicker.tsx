import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { AlertTriangle, Archive, ArrowLeft, CircleAlert, ExternalLink, Grid2x2, Info, Search, X } from 'lucide-react'
import type { ColorRecord } from '../../../api/catalog.api'
import type { BinLocationRecord, CategoryRecord, SkuBinAssignmentRecord, WarehouseZoneRecord } from '../../../types/warehouse-admin'
import { useElementWidth } from '../../../hooks/useElementWidth'
import { hardCategoryCodes } from '../../../lib/bin-capacity'
import { cn } from '../../../lib/cn'
import { Button } from '../../ui/Button'
import { Checkbox } from '../../ui/Choice'
import { HelpLabel } from '../../ui/HelpTip'
import { Input } from '../../ui/Input'
import { Modal } from '../../ui/Modal'
import { Spinner } from '../../ui/Spinner'
import { warehouseHelp } from '../warehouse-help'
import { BinMap } from './BinMap'
import { BinShelf, Dot } from './BinShelf'
import { lookOf } from './bin-look'
import { adviseSpace, buildCells, buildRacks, checkFit, isFree, isGoodFit, nearestFit, suggestBins, zoneForCategory, type BinPickMode, type BinPickSku, type Cell, type Fit, type FitContext, type SpaceAdvice } from './bin-rules'
import { adviceText, fitMessage, fmt, placeText, rackTitle, reasonText, type Names } from './bin-text'

export type BinPickerProps = {
  bins: BinLocationRecord[]
  zones: WarehouseZoneRecord[]
  assignments: SkuBinAssignmentRecord[]
  categories: CategoryRecord[]
  colors: ColorRecord[]
  value: string
  onChange: (binId: string) => void
  mode: BinPickMode
  sku: BinPickSku | null
  qty?: number
  sourceBinId?: string
  title: string
  placeholder: string
  vi: boolean
  disabled?: boolean
  loading?: boolean
  error?: string | null
  onRetry?: () => void
  /** Admin: mở Cấu hình kho với form điền sẵn. */
  onAddSpace?: (advice: SpaceAdvice) => void
  /** Cấu hình kho mở ở thẻ trình duyệt mới: giữ nguyên khung đang mở. */
  addSpaceInNewTab?: boolean
  /** Nhân viên kho: báo Admin. `false`: đã báo trong 30 phút qua. */
  onRequestSpace?: (zoneId: string, categoryCode: string) => Promise<boolean>
  /** Việc phải làm tiếp sau khi chọn ô, hiện dưới nút: chọn ô chưa phải là lưu. */
  nextStep?: string
  className?: string
  'aria-label'?: string
  defaultOpen?: boolean
  onClosed?: () => void
}

const plain = (text: string): string => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').replace(/đ/gi, 'd').toLowerCase()

function useModel(p: BinPickerProps) {
  const { bins, zones, assignments, categories, colors, mode, sku, sourceBinId } = p
  const qty = p.qty ?? 0
  const base = useMemo(() => {
    const cells = buildCells(bins, zones, assignments)
    const racks = buildRacks(cells)
    const parentOf = new Map(categories.map((row) => [row.code, row.parentCode]))
    const zoneCategories = new Map<string, Set<string>>()
    for (const cell of cells) {
      const code = cell.bin.designated?.categoryCode
      if (code) zoneCategories.set(cell.bin.zoneId, (zoneCategories.get(cell.bin.zoneId) ?? new Set()).add(code))
    }
    // Ô có khu không nằm trong danh sách khu vẫn phải chọn được.
    const lost = [...new Map(cells.filter((cell) => !cell.zone).map((cell) => [cell.bin.zoneId, cell.bin])).values()].map<WarehouseZoneRecord>((bin) => ({ id: bin.zoneId, warehouseId: bin.warehouseId, zoneCode: bin.binCode.split('-')[0] ?? '', zoneName: '', description: '', isActive: true }))
    const order = [...zones, ...lost].filter((zone) => zone.isActive && cells.some((cell) => cell.bin.zoneId === zone.id)).sort((a, b) => Number(cells.find((c) => c.bin.zoneId === a.id)?.isSystem) - Number(cells.find((c) => c.bin.zoneId === b.id)?.isSystem) || a.zoneCode.localeCompare(b.zoneCode, 'en', { numeric: true }))
    const tree = categories.filter((row) => !row.parentCode).map((row) => ({ ...row, children: categories.filter((child) => child.parentCode === row.code) }))
    return { cells, racks, byId: new Map(cells.map((cell) => [cell.bin.id, cell])), parentOf, zoneCategories, zones: order, hard: hardCategoryCodes(tree) }
  }, [bins, zones, assignments, categories])
  const colorMap = useMemo(() => new Map(colors.map((row) => [row.code, row])), [colors])
  const names = useMemo<Names>(() => {
    const type = new Map(categories.map((row) => [row.code, row.name]))
    return { category: (code) => (code ? (type.get(code) ?? code) : ''), color: (code) => (code ? (colorMap.get(code)?.name ?? code) : '') }
  }, [categories, colorMap])
  const ctx = useMemo<FitContext>(() => ({ mode, sku, qty, sourceBinId, hard: sku?.categoryCode ? base.hard.has(sku.categoryCode) : false, parentOf: base.parentOf, zoneCategories: base.zoneCategories }), [mode, sku, qty, sourceBinId, base])
  const fits = useMemo(() => new Map(base.cells.map((cell) => [cell.bin.id, checkFit(cell, ctx)])), [base, ctx])
  return { ...base, colorMap, names, ctx, fits }
}
type Model = ReturnType<typeof useModel>

function skuLine(sku: BinPickSku, names: Names): string {
  const code = sku.masterSku ?? sku.sellerSku ?? ''
  return [sku.name ?? names.category(sku.categoryCode), names.color(sku.colorCode), sku.size].filter(Boolean).join(', ') + (code ? ` · ${code}` : '')
}

const toneIcon = { danger: CircleAlert, warning: AlertTriangle, info: Info }
function Note({ tone, children }: { tone: 'danger' | 'warning' | 'info'; children: ReactNode }) {
  const Icon = toneIcon[tone]
  return <p className="bp-note" data-tone={tone} role={tone === 'danger' ? 'alert' : 'status'}><Icon aria-hidden /><span>{children}</span></p>
}

/** Nút mở khung và lời nhắc về ô đã chọn. Lời nhắc tính lại mỗi khi số lượng hoặc mã đổi. */
export function BinPicker(props: BinPickerProps) {
  const { value, placeholder, vi, disabled, title, mode, sku } = props
  const [open, setOpen] = useState(props.defaultOpen ?? false)
  const close = (): void => { setOpen(false); props.onClosed?.() }
  const model = useModel(props)
  const cell = value ? model.byId.get(value) : undefined
  const note = cell && sku ? fitMessage(model.fits.get(cell.bin.id), cell, { sku, mode, qty: props.qty ?? 0 }, model.names, vi) : null
  return (
    <div className={cn('bp-field', props.className)}>
      {/* eslint-disable-next-line no-restricted-syntax -- nút hiện mã ô và vị trí trên hai dòng, Button chung ép cao 36px và chữ đậm */}
      <button type="button" className="bp-open" disabled={disabled} aria-label={props['aria-label'] && cell ? `${props['aria-label']}: ${cell.bin.binCode}` : props['aria-label']} aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <Grid2x2 aria-hidden />
        {cell ? <span><b>{cell.isSystem ? placeText(cell, vi) : cell.bin.binCode}</b>{cell.isSystem ? null : <small>{placeText(cell, vi)}</small>}</span> : <span data-empty>{placeholder}</span>}
      </button>
      {note ? <Note tone={note.tone}>{note.text}</Note> : null}
      {cell && sku && props.nextStep && note?.tone !== 'danger' ? <Note tone="info">{props.nextStep}</Note> : null}
      <Modal open={open} onClose={close} size="full" title={title} closeLabel={vi ? 'Đóng' : 'Close'}>
        {open ? <Panel key={sku?.masterSku ?? ''} {...props} model={model} onDone={(id) => { props.onChange(id); close() }} onCancel={close} {...(props.onAddSpace ? { onAddSpace: (advice: SpaceAdvice) => { if (!props.addSpaceInNewTab) close(); props.onAddSpace?.(advice) } } : {})} /> : null}
      </Modal>
    </div>
  )
}

function Panel(p: BinPickerProps & { model: Model; onDone: (id: string) => void; onCancel: () => void }) {
  const { model, vi, sku, mode, value, loading, error } = p
  const qty = p.qty ?? 0
  const { racks, cells, byId, fits, names, colorMap, zones } = model
  const linked = !sku || sku.masterSku !== null
  // Chưa biết loại hàng thì không gọi ô nào là hợp, chỉ cho thấy ô trống.
  const shownFits = sku?.masterSku ? fits : null
  const suggestions = useMemo(() => (linked ? suggestBins(racks, fits, model.ctx) : []), [linked, racks, fits, model.ctx])
  const suggested = useMemo(() => new Map(suggestions.map((item, index) => [item.cell.bin.id, index + 1])), [suggestions])
  const home = useMemo(() => (sku?.masterSku && sku.categoryCode ? zoneForCategory(sku.categoryCode, racks, zones, model.parentOf) : null), [sku, racks, zones, model.parentOf])

  const first = (value ? byId.get(value) : undefined) ?? suggestions[0]?.cell
  const advice = useMemo(() => (sku?.masterSku && sku.categoryCode && suggestions.length === 0 ? adviseSpace(sku.categoryCode, home, racks) : null), [sku, suggestions, home, racks])
  const spaceRack = advice?.kind === 'cells' ? racks.find((row) => row.zoneId === advice.zone.id && row.aisle === advice.aisle && row.side === advice.side && row.no === advice.bay) : undefined
  const [zoneId, setZoneId] = useState<string | null>(first?.bin.zoneId ?? home?.id ?? zones[0]?.id ?? null)
  const [rackKey, setRackKey] = useState<string | null>(first && !first.isSystem ? first.rackKey : (spaceRack?.key ?? null))
  const [pinned, setPinned] = useState(Boolean(value))
  const [draftId, setDraftId] = useState<string | null>(sku && value ? value : null)
  const [hoverId, setHoverId] = useState<string | null>(null)
  const [spotId, setSpotId] = useState<string | null>(!sku && value ? value : null)
  const [emptyOnly, setEmptyOnly] = useState(false)
  const [pane, setPane] = useState<'map' | 'rack'>((first && !first.isSystem) || spaceRack ? 'rack' : 'map')

  const zone = zones.find((row) => row.id === zoneId) ?? zones[0]
  const zoneRacks = useMemo(() => racks.filter((rack) => rack.zoneId === zone?.id), [racks, zone])
  const storage = zone ? cells.find((cell) => cell.isSystem && cell.bin.zoneId === zone.id) : undefined
  const rack = zoneRacks.find((row) => row.key === rackKey) ?? zoneRacks[0]
  // Khu rất nhỏ: hiện luôn mọi kệ cạnh nhau, khỏi bấm từng kệ.
  const small = zoneRacks.length <= 4 && zoneRacks.reduce((sum, row) => sum + row.tiers.length, 0) <= 6 && zoneRacks.every((row) => row.columns <= 4)
  const wall = small ? zoneRacks : rack ? [rack] : []
  const draft = draftId ? byId.get(draftId) : undefined
  const draftFit = draft ? fits.get(draft.bin.id) : undefined
  const canConfirm = draft !== undefined && draftFit?.ok === true
  const shown = byId.get(hoverId ?? spotId ?? draftId ?? suggestions[0]?.cell.bin.id ?? '')

  const goto = useCallback((cell: Cell) => {
    setZoneId(cell.bin.zoneId)
    setHoverId(null)
    if (cell.isSystem) { setPane('rack'); return }
    setRackKey(cell.rackKey); setPinned(true); setPane('rack')
  }, [])
  const pick = useCallback((id: string) => {
    const cell = byId.get(id)
    if (!cell) return
    // Chưa có mã hàng thì chỉ xem ô, không đánh dấu đã chọn.
    if (sku) { setDraftId(id); setSpotId(null) } else setSpotId(id)
    goto(cell)
    if (!cell.isSystem) requestAnimationFrame(() => document.getElementById(`bp-${id}`)?.scrollIntoView?.({ block: 'nearest' }))
  }, [byId, goto, sku])
  const { onDone } = p
  const confirm = useCallback((id: string) => { if (sku && fits.get(id)?.ok) onDone(id) }, [sku, fits, onDone])
  const pickRack = useCallback((key: string) => { setRackKey(key); setPinned(true); setHoverId(null); setSpotId(null); setPane('rack') }, [])
  const preview = useCallback((key: string) => { if (!pinned) setRackKey(key) }, [pinned])

  const perZone = useMemo(() => {
    const out = new Map<string, { good: number; empty: number }>()
    for (const cell of cells) {
      const row = out.get(cell.bin.zoneId) ?? { good: 0, empty: 0 }
      if (!cell.isSystem && isFree(cell)) row.empty += 1
      if (shownFits && isGoodFit(shownFits.get(cell.bin.id), cell)) row.good += 1
      out.set(cell.bin.zoneId, row)
    }
    return out
  }, [cells, shownFits])

  if (loading) return <Blank vi={vi}><Spinner label={vi ? 'Đang tải sơ đồ kệ' : 'Loading racks'} /><p>{vi ? 'Đang tải sơ đồ kệ' : 'Loading racks'}</p></Blank>
  if (error) return <Blank vi={vi}><CircleAlert aria-hidden /><h3>{vi ? 'Chưa tải được sơ đồ kệ' : 'The racks could not be loaded'}</h3><p>{error}</p><Button size="sm" variant="secondary" onClick={p.onRetry}>{vi ? 'Tải lại' : 'Try again'}</Button></Blank>
  if (!zone) return <Blank vi={vi}><Grid2x2 aria-hidden /><h3>{vi ? 'Kho chưa có kệ' : 'This warehouse has no racks'}</h3><p>{vi ? 'Admin cần tạo khu và kệ ở Cấu hình kho trước khi chọn ô.' : 'An admin needs to create zones and racks in Warehouse setup first.'}</p></Blank>

  const guide = !sku
    ? <p className="bp-plain bp-mouse">{vi ? 'Đang xem kho. Chọn mã hàng trước để thấy ô hợp và chọn ô.' : 'Viewing only. Pick a SKU first to see matching bins and choose one.'}</p>
    : advice ? <NoSpace advice={advice} type={names.category(sku.categoryCode)} vi={vi} onAdd={p.onAddSpace} onRequest={p.onRequestSpace} newTab={p.addSpaceInNewTab} category={sku.categoryCode!} />
    : <Suggest list={suggestions} active={draftId} vi={vi} onPick={pick} />
  const unlinked = !linked ? <Note tone="info">{vi ? 'Chưa rõ SKU nội bộ của mã này nên chưa biết loại hàng.' : 'The internal SKU of this item is unknown, so its product type is unknown too.'}</Note> : null
  const message = draft ? fitMessage(draftFit, draft, { sku, mode, qty }, names, vi) : null
  const near = draft && draftFit && !draftFit.ok ? nearestFit(draft, cells, fits) : null
  const detail = <Detail cell={shown} picked={shown !== undefined && shown === draft} model={model} vi={vi} />

  return (
    <div className="bp" data-pane={pane}>
      <div className="bp-top">
        {sku ? <p className="bp-doing"><span>{mode === 'assign' ? (vi ? 'Đang gán' : 'Assigning') : mode === 'move' ? (vi ? `Đang chuyển ${fmt(qty, vi)} sản phẩm` : `Moving ${fmt(qty, vi)}`) : vi ? `Đang nhập lại ${fmt(qty, vi)} sản phẩm` : `Restocking ${fmt(qty, vi)}`}</span><b>{skuLine(sku, names)}</b></p> : null}
        <div className="bp-tools">
          <Finder model={model} vi={vi} onGo={(cell) => { goto(cell); setSpotId(cell.bin.id); requestAnimationFrame(() => document.getElementById(`bp-${cell.bin.id}`)?.scrollIntoView?.({ block: 'nearest' })) }} />
          <Checkbox checked={emptyOnly} onChange={(event) => setEmptyOnly(event.target.checked)} aria-label={vi ? 'Chỉ hiện ô trống' : 'Empty bins only'} label={<><span className="bp-wide">{vi ? 'Chỉ hiện ô trống' : 'Empty bins only'}</span><span className="bp-narrow">{vi ? 'Ô trống' : 'Empty'}</span></>} />
        </div>
      </div>
      <div className="bp-zones" role="group" aria-label={vi ? 'Khu' : 'Zones'}>
        {zones.map((row) => {
          const count = perZone.get(row.id)
          const system = cells.some((cell) => cell.isSystem && cell.bin.zoneId === row.id)
          return (
            // eslint-disable-next-line no-restricted-syntax -- tab khu có mã, tên và số ô trống, mỗi phần một cỡ chữ
            <button key={row.id} type="button" aria-pressed={row.id === zone.id} data-good={(count?.good ?? 0) > 0 || undefined} onClick={() => { setZoneId(row.id); setRackKey(null); setPinned(false); setHoverId(null); setSpotId(null); setPane(system ? 'rack' : 'map') }}>
              {system ? <Archive aria-hidden /> : <b>{row.zoneCode}</b>}
              <span>{system ? (vi ? 'Khu lưu trữ' : 'Storage area') : row.zoneName}</span>
              {system ? null : <i>{(count?.good ?? 0) > 0 ? (vi ? `${count!.good} ô hợp` : `${count!.good} match`) : vi ? `${count?.empty ?? 0} trống` : `${count?.empty ?? 0} empty`}</i>}
            </button>
          )
        })}
      </div>

      <div className="bp-main" data-storage={storage ? true : undefined}>
        {storage ? <Storage cell={storage} picked={draftId === storage.bin.id} vi={vi} onPick={pick} /> : (
          <>
            <div className="bp-left">
              <BinMap racks={zoneRacks} fits={shownFits} emptyOnly={emptyOnly} activeKey={rack?.key ?? null} pinned={pinned} draft={draft && !draft.isSystem ? draft : null} vi={vi} onPreview={preview} onPick={pickRack} />
              <Legend vi={vi} withFit={shownFits !== null} />
            </div>
            <div className="bp-right">
              <div className="bp-guide">{unlinked ?? guide}</div>
              <div className="bp-racks" data-wall={wall.length > 1 || undefined}>
                <div className="bp-racks-top">
                  <Button className="bp-back" size="sm" variant="secondary" icon={<ArrowLeft />} onClick={() => setPane('map')}>{vi ? 'Sơ đồ khu' : 'Zone map'}</Button>
                  <span className="bp-keys"><HelpLabel help={warehouseHelp(vi).binQuantity}>{vi ? 'Số lượng trên sức chứa' : 'Stock / capacity'}</HelpLabel></span>
                </div>
                {wall.map((row) => (
                  <section className="bp-rack" key={row.key} data-active={wall.length > 1 && row === rack ? true : undefined}>
                    <header><h3>{rackTitle(row, vi)}</h3><p>{rackSummary(row.cells, shownFits, vi)}</p></header>
                    <BinShelf rack={row} fits={shownFits} colors={colorMap} names={names} draftId={draftId} spotId={spotId} suggested={suggested} emptyOnly={emptyOnly} space={advice?.kind === 'cells' && row === spaceRack ? advice : null} vi={vi} onHover={setHoverId} onPick={pick} onConfirm={confirm} />
                  </section>
                ))}
              </div>
              {detail}
            </div>
          </>
        )}
      </div>

      <div className="bp-foot" data-note={message || near ? true : undefined}>
        <div className="bp-chosen" aria-live="polite">
          {draft ? <b>{draft.isSystem ? placeText(draft, vi) : draft.bin.binCode}</b> : <b data-empty>{sku ? (vi ? 'Chưa chọn ô' : 'No bin selected') : vi ? 'Chưa chọn mã hàng' : 'No SKU selected'}</b>}
          {message ? <Note tone={message.tone}>{message.text}</Note> : draft?.isSystem ? null : <p>{draft ? placeText(draft, vi) : !sku ? (vi ? 'Đóng khung, chọn mã hàng rồi mở lại để chọn ô.' : 'Close this, pick a SKU, then open it again to choose a bin.') : vi ? <>Bấm vào ô để chọn.<span className="bp-mouse"> Bấm đúp để chọn ngay.</span></> : <>Select a bin.<span className="bp-mouse"> Double-click to use it right away.</span></>}</p>}
        </div>
        {near ? <Button size="sm" variant="secondary" onClick={() => { goto(near); setDraftId(near.bin.id) }}>{vi ? 'Tới ô hợp gần nhất' : 'Go to nearest match'}</Button> : null}
        <div className="bp-actions">
          <Button variant="secondary" onClick={p.onCancel}>{vi ? 'Hủy' : 'Cancel'}</Button>
          <Button disabled={!canConfirm} onClick={() => draft && confirm(draft.bin.id)}>{vi ? 'Xác nhận' : 'Confirm'}</Button>
        </div>
      </div>
    </div>
  )
}

function rackSummary(list: Cell[], fits: Map<string, Fit> | null, vi: boolean): string {
  const empty = list.filter(isFree).length
  const good = fits ? list.filter((cell) => isGoodFit(fits.get(cell.bin.id), cell)).length : 0
  return [vi ? `${list.length} ô` : `${list.length} bins`, vi ? `${empty} trống` : `${empty} empty`, fits ? (vi ? `${good} ô hợp` : `${good} match`) : ''].filter(Boolean).join(', ')
}

function Blank({ children }: { children: ReactNode; vi: boolean }) {
  return <div className="bp bp-blank">{children}</div>
}

function Swatch({ kind }: { kind: 'empty' | 'waiting' | 'part' | 'full' | 'over' | 'good' }) {
  return (
    <svg viewBox="0 0 10 10" aria-hidden data-kind={kind}>
      <path className="k-back" d="M.5.5h9v9h-9z" />
      {kind === 'waiting' ? null : <path className="k-fill" d={kind === 'part' ? 'M.5 5h9v4.5h-9z' : 'M.5.5h9v9h-9z'} />}
      {kind === 'over' ? <path className="k-top" d="M.5.5h9v2.6h-9z" /> : null}
    </svg>
  )
}

function Legend({ vi, withFit }: { vi: boolean; withFit: boolean }) {
  return (
    <ul className="bp-legend">
      {withFit ? <li><Swatch kind="good" /><span><HelpLabel help={warehouseHelp(vi).binFit}>{vi ? 'Ô hợp' : 'Match'}</HelpLabel></span></li> : null}
      <li><Swatch kind="empty" />{vi ? 'Trống' : 'Empty'}</li>
      <li><Swatch kind="waiting" /><span><HelpLabel help={warehouseHelp(vi).binWaiting}>{vi ? 'Đã gán' : 'Assigned'}</HelpLabel></span></li>
      <li><Swatch kind="part" />{vi ? 'Có hàng' : 'In use'}</li>
      <li><Swatch kind="full" /><span><HelpLabel help={warehouseHelp(vi).binStatus}>{vi ? 'Đầy' : 'Full'}</HelpLabel></span></li>
      <li><Swatch kind="over" /><span><HelpLabel help={warehouseHelp(vi).binOver}>{vi ? 'Vượt sức chứa' : 'Over capacity'}</HelpLabel></span></li>
    </ul>
  )
}

function Suggest({ list, active, vi, onPick }: { list: ReturnType<typeof suggestBins>; active: string | null; vi: boolean; onPick: (id: string) => void }) {
  if (list.length === 0) return <p className="bp-plain">{vi ? 'Chưa có ô nào hợp với số lượng này.' : 'No bin matches this quantity.'}</p>
  return (
    <div className="bp-suggest">
      <h4><HelpLabel help={warehouseHelp(vi).binSuggest}>{vi ? 'Ô gợi ý' : 'Suggested'}</HelpLabel></h4>
      <ol>
        {list.map((item, index) => (
          <li key={item.cell.bin.id}>
            {/* eslint-disable-next-line no-restricted-syntax -- thẻ gợi ý là một nút hai dòng chữ */}
            <button type="button" aria-pressed={active === item.cell.bin.id} onClick={() => onPick(item.cell.bin.id)}><em>{index + 1}</em><b>{item.cell.bin.binCode}</b><span>{reasonText(item.reason, vi)}</span></button>
          </li>
        ))}
      </ol>
    </div>
  )
}

function NoSpace({ advice, type, category, vi, onAdd, onRequest, newTab }: { newTab?: boolean; advice: SpaceAdvice; type: string; category: string; vi: boolean; onAdd?: (advice: SpaceAdvice) => void; onRequest?: (zoneId: string, categoryCode: string) => Promise<boolean> }) {
  const [sent, setSent] = useState<'no' | 'busy' | 'new' | 'old' | 'fail'>('no')
  const text = adviceText(advice, type, vi)
  const zone = advice.zone
  const say = { no: '', busy: '', new: vi ? 'Đã báo Admin.' : 'Admin notified.', old: vi ? 'Đã báo trong 30 phút qua, chờ Admin xử lý.' : 'Already reported in the last 30 minutes. Waiting for an admin.', fail: vi ? 'Chưa gửi được. Kiểm tra mạng rồi báo lại.' : 'Not sent. Check your connection and try again.' }[sent]
  return (
    <div className="bp-nospace">
      <div><h4><HelpLabel help={warehouseHelp(vi).binSpace}>{text.title}</HelpLabel></h4><p>{text.text}{!onAdd && !zone ? (vi ? ' Liên hệ Admin để tạo khu.' : ' Ask an admin to create one.') : ''}</p>{say ? <p role="status" className="bp-said">{say}</p> : null}</div>
      {onAdd ? <Button size="sm" icon={newTab ? <ExternalLink /> : undefined} title={newTab ? (vi ? 'Mở ở thẻ mới' : 'Opens in a new tab') : undefined} onClick={() => onAdd(advice)}>{text.action}</Button>
        : onRequest && zone && sent !== 'new' && sent !== 'old' ? <Button size="sm" loading={sent === 'busy'} onClick={() => { setSent('busy'); onRequest(zone.id, category).then((fresh) => setSent(fresh ? 'new' : 'old'), () => setSent('fail')) }}>{vi ? 'Báo Admin thêm kệ' : 'Ask admin for a rack'}</Button> : null}
    </div>
  )
}

/** Thông tin đủ của ô đang rê hoặc đang chọn. Chỗ cố định nên rê chuột không làm khung đổi kích thước. */
function Detail({ cell, picked, model, vi }: { cell: Cell | undefined; picked: boolean; model: Model; vi: boolean }) {
  if (!cell || cell.isSystem) return <div className="bp-detail"><p className="bp-plain">{vi ? 'Rê chuột vào một ô để xem đủ thông tin.' : 'Point at a bin to see its full details.'}</p></div>
  const look = lookOf(cell, model.colorMap, model.names)
  const live = cell.rows.filter((row) => row.quantityOnHand > 0)
  const capacity = cell.bin.capacity
  return (
    <div className="bp-detail">
      <div className="bp-detail-name">
        <span className="bp-viewing">{picked ? (vi ? 'Ô đang chọn' : 'Selected bin') : vi ? 'Đang xem, chưa chọn' : 'Viewing, not selected'}</span>
        <strong>{look.plannedOnly ? (vi ? 'Ô trống' : 'Empty bin') : (look.name ?? (vi ? 'Chưa có tên sản phẩm' : 'No product name'))}</strong>
        {look.plannedOnly ? <p>{look.type ? (vi ? `Dành cho ${look.type}` : `For ${look.type}`) : vi ? 'Chưa khai loại hàng' : 'No product type set'}</p> : <p className="bp-mono">{look.code}</p>}
      </div>
      <dl>
        <div><dt>{look.plannedOnly ? <HelpLabel help={warehouseHelp(vi).binPlan}>{vi ? 'Màu, size dự kiến' : 'Planned variant'}</HelpLabel> : vi ? 'Màu, size' : 'Color, size'}</dt><dd>{look.color || look.size ? <><Dot hex={look.hex} />{[look.color, look.size].filter(Boolean).join(', ')}</> : vi ? 'Chưa khai' : 'Not set'}</dd></div>
        <div><dt>{vi ? 'Số lượng' : 'Quantity'}</dt><dd data-over={capacity !== null && cell.stock > capacity ? true : undefined}>{fmt(cell.stock, vi)}/{capacity === null ? (vi ? 'chưa khai sức chứa' : 'no capacity set') : fmt(capacity, vi)}{capacity !== null && cell.stock > capacity ? (vi ? `, vượt ${fmt(cell.stock - capacity, vi)}` : `, ${fmt(cell.stock - capacity, vi)} over`) : ''}{look.waiting ? <small>{vi ? 'Chưa có hàng' : 'No stock'}</small> : null}</dd></div>
        <div><dt>{vi ? 'Vị trí' : 'Location'}</dt><dd>{placeText(cell, vi)}<small>{cell.bin.binCode}</small></dd></div>
      </dl>
      {live.length > 1 ? <ul className="bp-many">{live.slice(1).map((row) => <li key={row.id}>{row.masterSku ?? row.sellerSku} <b>{fmt(row.quantityOnHand, vi)}</b></li>)}</ul> : null}
    </div>
  )
}

function Storage({ cell, picked, vi, onPick }: { cell: Cell; picked: boolean; vi: boolean; onPick: (id: string) => void }) {
  return (
    <div className="bp-storage">
      <Archive aria-hidden />
      <h3><HelpLabel help={warehouseHelp(vi).binStorage}>{vi ? 'Khu lưu trữ' : 'Storage area'}</HelpLabel></h3>
      <p>{vi ? `Đang chứa ${fmt(cell.stock, vi)} sản phẩm của ${fmt(cell.rows.filter((row) => row.quantityOnHand > 0).length, vi)} mã hàng.` : `Holds ${fmt(cell.stock, vi)} items across ${fmt(cell.rows.filter((row) => row.quantityOnHand > 0).length, vi)} SKUs.`}</p>
      <Button variant="secondary" aria-pressed={picked} onClick={() => onPick(cell.bin.id)}>{picked ? (vi ? 'Đã chọn Khu lưu trữ' : 'Storage area selected') : vi ? 'Chọn Khu lưu trữ' : 'Use storage area'}</Button>
    </div>
  )
}

const MAX_HITS = 8
function Finder({ model, vi, onGo }: { model: Model; vi: boolean; onGo: (cell: Cell) => void }) {
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(false)
  const [at, setAt] = useState(0)
  const box = useRef<HTMLDivElement>(null)
  const narrow = (useElementWidth(box) ?? 999) < 300
  const words = plain(useDeferredValue(q)).trim()
  const index = useMemo(() => model.cells.filter((cell) => !cell.isSystem).sort((a, b) => a.bin.binCode.localeCompare(b.bin.binCode, 'vi', { numeric: true })).map((cell) => ({ cell, text: plain([cell.bin.binCode, ...cell.rows.map((row) => `${row.masterSku ?? ''} ${row.sellerSku} ${row.productName ?? ''}`)].join(' ')) })), [model.cells])
  const hits = useMemo(() => { if (words.length < 2) return null; const parts = words.split(/\s+/); return index.filter((row) => parts.every((part) => row.text.includes(part))).map((row) => row.cell) }, [words, index])
  useEffect(() => {
    if (!open) return
    const esc = (event: globalThis.KeyboardEvent): void => { if (event.key === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); setOpen(false) } }
    window.addEventListener('keydown', esc, true)
    return () => window.removeEventListener('keydown', esc, true)
  }, [open])
  const list = hits?.slice(0, MAX_HITS) ?? []
  const go = (cell: Cell | undefined): void => { if (cell) { onGo(cell); setOpen(false) } }
  return (
    <div className="bp-find" ref={box} onBlur={(event) => { if (!box.current?.contains(event.relatedTarget)) setOpen(false) }}>
      <Input
        controlSize="sm" prefix={<Search aria-hidden />} value={q} aria-label={vi ? 'Tìm ô' : 'Find a bin'} role="combobox" aria-expanded={open && hits !== null} aria-controls="bp-hits" aria-activedescendant={open && list[at] ? `bp-hit-${at}` : undefined} autoComplete="off"
        placeholder={narrow ? (vi ? 'Tên, mã SKU, mã ô' : 'Name, SKU, bin') : vi ? 'Tên sản phẩm, mã SKU hoặc mã ô' : 'Product name, SKU or bin code'}
        suffix={q ? <Button variant="ghost" size="sm" iconOnly className="bp-clear" aria-label={vi ? 'Xóa tìm kiếm' : 'Clear search'} onClick={() => { setQ(''); setOpen(false) }}><X /></Button> : undefined}
        onChange={(event) => { setQ(event.target.value); setAt(0); setOpen(true) }} onFocus={() => { if (q) setOpen(true) }}
        onKeyDown={(event) => { if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); setAt((now) => Math.max(0, Math.min(list.length - 1, now + (event.key === 'ArrowDown' ? 1 : -1)))) } else if (event.key === 'Enter') { event.preventDefault(); go(list[at]) } }}
      />
      {open && hits ? (
        <div className="bp-hits">
          <ul id="bp-hits" role="listbox">
            {list.map((cell, index_) => {
              const row = cell.rows[0]
              return <li key={cell.bin.id} id={`bp-hit-${index_}`} role="option" aria-selected={index_ === at} onPointerDown={(event) => event.preventDefault()} onClick={() => go(cell)}><span><b>{row?.productName ?? row?.masterSku ?? row?.sellerSku ?? (vi ? 'Ô trống' : 'Empty bin')}</b>{row?.productName ? <small>{row.masterSku ?? row.sellerSku}</small> : null}</span><span><b>{cell.bin.binCode}</b><small>{vi ? 'Khu' : 'Zone'} {cell.zone?.zoneName}</small></span></li>
            })}
          </ul>
          <p>{hits.length === 0 ? (vi ? 'Không tìm thấy. Thử gõ mã SKU hoặc mã ô.' : 'Nothing found. Try a SKU or bin code.') : hits.length > MAX_HITS ? (vi ? `${MAX_HITS} trong ${hits.length} ô. Gõ thêm để thu hẹp.` : `${MAX_HITS} of ${hits.length} bins. Type more to narrow down.`) : vi ? `${hits.length} ô` : `${hits.length} bins`}</p>
        </div>
      ) : null}
    </div>
  )
}
