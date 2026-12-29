import { Fragment, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ArrowDown, ArrowUp, ChevronRight, History, Lock, Pencil, Plus, RotateCcw, Trash2 } from 'lucide-react'
import {
  listProcedureHistory,
  listProcedures,
  revertProcedure,
  saveProcedure,
  type Procedure,
  type ProcedureHistoryEntry,
  type ProcedureKind,
  type ProcedureReason,
  type ProcedureStep,
  type ProcedureWarehouse,
} from '../api/packing-procedure.api'
import { MyProposals } from '../components/packing/MyProposals'
import { PortalTopBar } from '../components/portal/PortalTopBar'
import { Alert } from '../components/ui/Alert'
import { Badge } from '../components/ui/Badge'
import { Button } from '../components/ui/Button'
import { Input, Textarea } from '../components/ui/Input'
import { PageHeader } from '../components/ui/PageHeader'
import { Select } from '../components/ui/Select'
import { LoadingSkeleton } from '../components/ui/Spinner'
import { Tabs, TabsList, TabsTrigger } from '../components/ui/Tabs'
import { useToast } from '../components/ui/toast-context'
import { useConfirm } from '../components/ui/use-confirm'
import { useAuth } from '../context/use-auth'
import { usePortal } from '../context/use-portal'
import { ApiError, formatApiError } from '../lib/api'
import { cn } from '../lib/cn'
import { UserRole } from '../types/auth'
import { formatDateTime } from '../utils/format'

const TEXT_MAX = 300

/** Bước đang sửa: `key` chỉ để React giữ đúng thẻ; bước mới thêm chưa có `code` (BE cấp khi lưu). */
type DraftStep = Omit<ProcedureStep, 'code'> & { key: string; code: string | null }

const REASONS: { value: ProcedureReason; vi: string; en: string }[] = [
  { value: 'faster', vi: 'Nhanh hơn', en: 'Faster' },
  { value: 'safer', vi: 'An toàn hơn', en: 'Safer' },
  { value: 'missing_step', vi: 'Thiếu bước', en: 'Missing step' },
  { value: 'wrong_in_practice', vi: 'Sai thực tế', en: 'Not how we work' },
  { value: 'other', vi: 'Khác', en: 'Other' },
]

/** Việc hay thêm: bấm là điền sẵn câu, sửa tiếp được. */
const PRESETS: { vi: string; en: string }[] = [
  { vi: 'Chèn giấy vào hai bên cho hàng không xê dịch.', en: 'Pad both sides with paper so nothing shifts.' },
  { vi: 'Bọc xốp hơi quanh món dễ móp trước khi đặt.', en: 'Bubble-wrap dent-prone items before placing.' },
  { vi: 'Dán băng keo chữ H ở đáy và nắp thùng.', en: 'Tape the bottom and lid in an H pattern.' },
  { vi: 'Kiểm tra lại tên người nhận trên phiếu trước khi đóng.', en: 'Check the recipient name on the slip before closing.' },
]

/** Tên ngắn của các bước có sẵn, dùng ở dải tóm tắt (câu đầy đủ nằm ở thẻ bên dưới). */
const SHORT_NAMES: Record<string, { vi: string; en: string }> = {
  fill: { vi: 'Chèn vật liệu', en: 'Fill the gaps' },
  slip: { vi: 'Đặt phiếu', en: 'Add the slip' },
  count: { vi: 'Đếm món', en: 'Count the items' },
  close: { vi: 'Gập nắp, dán thùng', en: 'Close and tape' },
  bagIn: { vi: 'Cho vào túi', en: 'Into the mailer' },
  seal: { vi: 'Dán miệng túi', en: 'Seal the mailer' },
  label: { vi: 'Dán tem', en: 'Apply the label' },
}
const SHORT_MAX = 28

/** Tên ngắn của một bước: bước có sẵn dùng tên đã đặt, bước kho tự thêm lấy đầu câu. */
function shortStepName(step: Pick<ProcedureStep, 'type' | 'text'> & { code: string | null }, vi: boolean): string {
  if (step.type === 'placements') return vi ? 'Đặt từng món' : 'Place the items'
  const known = step.code ? SHORT_NAMES[step.code] : undefined
  if (known) return vi ? known.vi : known.en
  const text = step.text.trim()
  if (text === '') return vi ? 'Bước mới' : 'New step'
  return text.length > SHORT_MAX ? `${text.slice(0, SHORT_MAX - 1).trimEnd()}…` : text
}

const draftOf = (p: Procedure): DraftStep[] => p.steps.map((s) => ({ ...s, key: s.code }))
const sentOf = (steps: DraftStep[]): { code: string | null; text: string; tip: string | null }[] =>
  steps.map((s) => ({ code: s.code, text: s.text.trim(), tip: s.tip?.trim() ? s.tip.trim() : null }))

/**
 * AOFP-772 — quy trình mẫu: các việc chung của một kiện (đặt phiếu, đếm món, dán thùng, dán tem…), 2 bản Thùng / Túi niêm phong.
 * Lưu là áp ngay cho các kiện viết hướng dẫn sau đó; kiện đang đóng giữ nguyên. Thứ tự đặt món do bộ giải tính, không sửa ở đây.
 */
export function PackingProcedurePage() {
  const { locale } = usePortal()
  const { session } = useAuth()
  const { toast } = useToast()
  const { confirm, confirmDialog } = useConfirm()
  const vi = locale === 'vi'
  const t = (viText: string, enText: string): string => (vi ? viText : enText)
  const isAdmin = session?.role === UserRole.ADMIN
  const title = t('Quy trình đóng gói', 'Packing procedure')

  const [kind, setKind] = useState<ProcedureKind>('carton')
  // Quy trình lưu theo từng kho; '' = bản dùng chung cho kho chưa có bản riêng. Mở từ màn đóng gói thì kèm ?warehouse=.
  const [params] = useSearchParams()
  const [warehouse, setWarehouse] = useState(params.get('warehouse') ?? '')
  const [warehouses, setWarehouses] = useState<ProcedureWarehouse[]>([])
  const [dragging, setDragging] = useState<string | null>(null)
  const scope = warehouse || null
  const [saved, setSaved] = useState<Record<ProcedureKind, Procedure> | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [draft, setDraft] = useState<DraftStep[]>([])
  const [editing, setEditing] = useState<string | null>(null)
  const [reason, setReason] = useState<ProcedureReason | null>(null)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [history, setHistory] = useState<ProcedureHistoryEntry[] | null>(null)
  const [newCount, setNewCount] = useState(0)

  const base = saved?.[kind] ?? null
  const dirty = base !== null && JSON.stringify(sentOf(draft)) !== JSON.stringify(sentOf(draftOf(base)))

  const apply = (next: Procedure): void => {
    setSaved((all) => (all ? { ...all, [next.kind]: next } : all))
    setDraft(draftOf(next))
    setEditing(null)
    setReason(null)
    setNote('')
  }

  useEffect(() => {
    let live = true
    listProcedures(scope)
      .then((all) => {
        if (!live) return
        setSaved(all.procedures)
        setWarehouses(all.warehouses)
        setDraft(draftOf(all.procedures[kind]))
        setEditing(null)
        setReason(null)
        setNote('')
      })
      .catch((err: unknown) => {
        if (live) setLoadError(formatApiError(err))
      })
    return () => {
      live = false
    }
    // Chỉ tải lại khi đổi kho; đổi tab Thùng / Túi dùng dữ liệu đã tải.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope])

  // Lịch sử chỉ Admin xem được; tải lại mỗi khi đổi tab hoặc vừa lưu (version đổi).
  const version = base?.version
  useEffect(() => {
    if (!isAdmin || version === undefined) return
    let live = true
    listProcedureHistory(kind, scope)
      .then((items) => {
        if (live) setHistory(items)
      })
      .catch(() => {
        if (live) setHistory([])
      })
    return () => {
      live = false
    }
  }, [isAdmin, kind, version, scope])

  /** Đang sửa dở thì hỏi trước khi rời sang quy trình / kho khác. */
  const canLeave = async (): Promise<boolean> =>
    !dirty ||
    confirm({
      title: t('Bỏ thay đổi chưa lưu?', 'Discard unsaved changes?'),
      message: t('Quy trình đang sửa chưa được lưu. Chuyển sang quy trình khác sẽ mất các thay đổi này.', 'This procedure has unsaved edits. Switching will discard them.'),
      confirmLabel: t('Bỏ thay đổi', 'Discard'),
      cancelLabel: t('Ở lại', 'Stay'),
      danger: true,
    })

  const switchKind = async (next: ProcedureKind): Promise<void> => {
    if (next === kind || !saved || !(await canLeave())) return
    setKind(next)
    setHistory(null)
    apply(saved[next])
  }

  const switchWarehouse = async (next: string): Promise<void> => {
    if (next === warehouse || !(await canLeave())) return
    setSaved(null)
    setHistory(null)
    setWarehouse(next)
  }

  /** Kéo thả (web): thả thẻ đang kéo vào chỗ của thẻ `targetKey`. Nút ↑↓ vẫn dùng được cho bàn phím và điện thoại. */
  const dropOn = (targetKey: string): void => {
    setDraft((steps) => {
      const from = steps.findIndex((s) => s.key === dragging)
      const to = steps.findIndex((s) => s.key === targetKey)
      const moved = steps[from]
      if (from < 0 || to < 0 || from === to || !moved) return steps
      const next = steps.filter((_, i) => i !== from)
      next.splice(to, 0, moved)
      return next
    })
    setDragging(null)
  }

  const move = (index: number, by: -1 | 1): void =>
    setDraft((steps) => {
      const target = index + by
      const a = steps[index]
      const b = steps[target]
      if (!a || !b) return steps
      const next = [...steps]
      next[index] = b
      next[target] = a
      return next
    })

  const patch = (key: string, change: Partial<DraftStep>): void => setDraft((steps) => steps.map((s) => (s.key === key ? { ...s, ...change } : s)))

  const addAt = (index: number): void => {
    const key = `new-${String(newCount)}`
    setNewCount((n) => n + 1)
    setDraft((steps) => [...steps.slice(0, index), { key, code: null, text: '', tip: null, type: 'custom', locked: false }, ...steps.slice(index)])
    setEditing(key)
  }

  const emptyStep = draft.find((s) => s.type !== 'placements' && s.text.trim() === '')
  const needsNote = reason === 'other' && note.trim() === ''
  const canSave = dirty && reason !== null && !needsNote && !emptyStep && !busy

  const save = async (): Promise<void> => {
    if (!base || reason === null) return
    setBusy(true)
    try {
      apply(await saveProcedure(kind, { expected_version: base.version, steps: sentOf(draft), reason, note: note.trim() || null }, scope))
      toast({ message: t('Đã lưu quy trình. Các kiện viết hướng dẫn từ giờ dùng bản mới.', 'Procedure saved. Guides written from now on use it.'), tone: 'success' })
    } catch (err: unknown) {
      // Người khác vừa lưu trước: BE trả kèm bản mới — nạp vào để sửa tiếp, không ghi đè của họ.
      const latest = err instanceof ApiError && err.status === 409 ? (err.details?.procedure as Procedure | undefined) : undefined
      if (latest) apply(latest)
      toast({ message: formatApiError(err), tone: latest ? 'warning' : 'danger', persistent: true })
    } finally {
      setBusy(false)
    }
  }

  const revert = async (toVersion: number): Promise<void> => {
    if (!base) return
    const ok = await confirm({
      title: toVersion === 0 ? t('Về quy trình mặc định?', 'Back to the default procedure?') : t(`Hoàn tác về bản ${String(toVersion)}?`, `Revert to version ${String(toVersion)}?`),
      message: t('Các bước của bản đó được lưu lại thành một bản mới. Lịch sử vẫn giữ nguyên.', 'That version’s steps are saved again as a new version. History is kept.'),
      confirmLabel: t('Hoàn tác', 'Revert'),
      cancelLabel: t('Huỷ', 'Cancel'),
    })
    if (!ok) return
    setBusy(true)
    try {
      apply(await revertProcedure(kind, toVersion, base.version, scope))
      toast({ message: t('Đã hoàn tác quy trình.', 'Procedure reverted.'), tone: 'success' })
    } catch (err: unknown) {
      toast({ message: formatApiError(err), tone: 'danger', persistent: true })
    } finally {
      setBusy(false)
    }
  }

  const reasonLabel = (value: ProcedureReason): string => {
    const found = REASONS.find((r) => r.value === value)
    return found ? (vi ? found.vi : found.en) : value
  }

  // Dấu + nằm trên đường nối giữa hai thẻ: thêm bước đúng chỗ đó, không chen thành một dòng chữ giữa mỗi cặp bước.
  const addButton = (index: number) => (
    <li className="flex items-center gap-2">
      <span aria-hidden className="h-px flex-1 bg-line" />
      <Button
        variant="ghost"
        size="sm"
        iconOnly
        className="size-7 rounded-full text-ink-subtle hover:text-primary"
        aria-label={t('Thêm bước ở đây', 'Add a step here')}
        title={t('Thêm bước ở đây', 'Add a step here')}
        disabled={busy}
        onClick={() => addAt(index)}
      >
        <Plus aria-hidden />
      </Button>
      <span aria-hidden className="h-px flex-1 bg-line" />
    </li>
  )

  return (
    <>
      <PortalTopBar breadcrumbs={[{ label: 'OptiPackAI', to: '/app' }, { label: title }]} />
      <main className="flex-1 overflow-auto portal-gutter py-6">
        <div className="mx-auto max-w-3xl space-y-4">
          <PageHeader
            title={title}
            description={t(
              'Các việc chung của mỗi kiện, ngoài phần đặt từng món do hệ thống tính. Lưu là áp cho các kiện viết hướng dẫn sau đó; kiện đang đóng giữ nguyên.',
              'The general tasks of every parcel, besides item placement which the system computes. Saving applies to guides written afterwards; parcels in progress keep theirs.',
            )}
          />

          <Tabs value={kind} onValueChange={(v) => void switchKind(v as ProcedureKind)}>
            <TabsList aria-label={t('Loại bao bì', 'Packaging type')}>
              <TabsTrigger value="carton">{t('Thùng', 'Carton')}</TabsTrigger>
              <TabsTrigger value="mailer">{t('Túi niêm phong', 'Mailer bag')}</TabsTrigger>
            </TabsList>
          </Tabs>

          {warehouses.length > 0 ? (
            <Select
              label={t('Áp cho kho', 'Applies to warehouse')}
              className="sm:w-80"
              value={warehouse}
              onChange={(next) => void switchWarehouse(next)}
              options={[
                { value: '', label: t('Mọi kho (dùng chung)', 'All warehouses (shared)') },
                ...warehouses.map((w) => ({ value: w.id, label: `${w.code} · ${w.name}` })),
              ]}
            />
          ) : null}

          {loadError ? <Alert tone="danger">{loadError}</Alert> : null}
          {!base && !loadError ? <LoadingSkeleton label={t('Đang tải quy trình', 'Loading the procedure')} rows={6} /> : null}

          {base ? (
            <>
              <p className="text-sm text-ink-muted">
                {base.inherited
                  ? t('Kho này chưa có quy trình riêng, đang dùng bản chung. Lưu ở đây sẽ tạo quy trình riêng cho kho này.', 'This warehouse has no procedure of its own and uses the shared one. Saving here creates its own.')
                  : base.version === 0
                    ? t('Đang dùng quy trình mặc định, chưa ai sửa.', 'Using the default procedure; nobody has edited it yet.')
                    : t(
                        `Bản ${String(base.version)} · ${base.updatedByName ?? ''} sửa lúc ${base.updatedAt ? formatDateTime(base.updatedAt) : ''}`,
                        `Version ${String(base.version)} · edited by ${base.updatedByName ?? ''} at ${base.updatedAt ? formatDateTime(base.updatedAt) : ''}`,
                      )}
              </p>

              <section className="rounded-lg border border-line bg-surface-alt px-4 py-3" aria-label={t('Tóm tắt quy trình', 'Procedure at a glance')}>
                <p className="text-sm text-ink">
                  {kind === 'carton'
                    ? t(`Một kiện đóng thùng đi qua ${String(draft.length)} bước theo thứ tự này:`, `A carton parcel goes through these ${String(draft.length)} steps in order:`)
                    : t(`Một kiện đóng túi niêm phong đi qua ${String(draft.length)} bước theo thứ tự này:`, `A mailer parcel goes through these ${String(draft.length)} steps in order:`)}
                </p>
                <ol className="mt-2.5 flex flex-wrap items-center gap-x-1 gap-y-2">
                  {draft.map((step, i) => (
                    <li key={step.key} className="flex items-center gap-1">
                      <span
                        className={cn(
                          'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs',
                          step.type === 'placements' ? 'border-dashed border-line-strong text-ink-muted' : 'border-line bg-surface text-ink',
                        )}
                      >
                        <span className="tabular-nums text-ink-subtle">{i + 1}</span>
                        {shortStepName(step, vi)}
                        {step.locked ? <Lock aria-hidden className="size-3 text-ink-subtle" /> : null}
                      </span>
                      {/* Mũi tên đi sau thẻ để khi xuống hàng không có dòng nào mở đầu bằng mũi tên. */}
                      {i < draft.length - 1 ? <ChevronRight aria-hidden className="size-3.5 shrink-0 text-ink-subtle" /> : null}
                    </li>
                  ))}
                </ol>
                <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1 border-t border-line pt-2.5 text-xs text-ink-muted">
                  <li className="flex items-center gap-1.5">
                    <span aria-hidden className="inline-block h-3 w-5 rounded-full border border-dashed border-line-strong" />
                    {t('Viền nét đứt: hệ thống tính riêng cho từng kiện', 'Dashed: computed by the system for each parcel')}
                  </li>
                  <li className="flex items-center gap-1.5">
                    <Lock aria-hidden className="size-3" />
                    {t('Bắt buộc: sửa câu được, không xoá được', 'Required: wording can change, it cannot be removed')}
                  </li>
                  <li>{t('Các bước còn lại: kho tự sửa, thêm, xoá, đổi chỗ', 'Everything else: the warehouse edits, adds, removes and reorders')}</li>
                </ul>
              </section>

              <ol className="space-y-1" aria-label={t('Các bước của quy trình', 'Procedure steps')}>
                {addButton(0)}
                {draft.map((step, i) => {
                  const isEditing = editing === step.key
                  const placements = step.type === 'placements'
                  return (
                    <Fragment key={step.key}>
                        <li
                          draggable={!isEditing && !busy}
                          onDragStart={() => setDragging(step.key)}
                          onDragEnd={() => setDragging(null)}
                          onDragOver={(event) => {
                            if (dragging !== null && dragging !== step.key) event.preventDefault()
                          }}
                          onDrop={(event) => {
                            event.preventDefault()
                            dropOn(step.key)
                          }}
                          className={cn(
                            'flex gap-3 rounded-lg border px-3 py-2.5',
                            placements ? 'border-dashed border-line bg-surface-alt' : 'border-line bg-surface',
                            !isEditing && 'cursor-grab',
                            dragging === step.key && 'opacity-50',
                          )}
                        >
                          <span className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full bg-surface-sunken text-xs font-semibold tabular-nums text-ink-muted">
                            {i + 1}
                          </span>
                          <div className="min-w-0 flex-1">
                            {placements ? (
                              <>
                                <p className="text-sm font-semibold text-ink">{t('Các bước đặt món · theo bộ giải', 'Item placement steps · from the solver')}</p>
                                <p className="mt-0.5 text-sm text-ink-muted">
                                  {t('Hệ thống tính thứ tự và vị trí từng món cho mỗi kiện. Ở đây chỉ chọn khối này đứng trước hay sau việc nào.', 'The system computes the order and position of each item per parcel. Here you only choose where this block sits.')}
                                </p>
                              </>
                            ) : isEditing ? (
                              <div className="space-y-2">
                                {step.type === 'custom' && step.text.trim() === '' ? (
                                  <div className="flex flex-wrap gap-1.5" role="group" aria-label={t('Việc hay thêm', 'Common tasks')}>
                                    {PRESETS.map((p) => (
                                      <Button key={p.vi} variant="secondary" size="sm" className="h-7 text-xs" onClick={() => patch(step.key, { text: vi ? p.vi : p.en })}>
                                        {vi ? p.vi : p.en}
                                      </Button>
                                    ))}
                                  </div>
                                ) : null}
                                <Textarea
                                  label={t('Câu hướng dẫn', 'Instruction')}
                                  rows={2}
                                  maxLength={TEXT_MAX}
                                  value={step.text}
                                  autoFocus
                                  onChange={(e) => patch(step.key, { text: e.target.value })}
                                />
                                <Input
                                  label={t('Lưu ý (không bắt buộc)', 'Note (optional)')}
                                  maxLength={TEXT_MAX}
                                  value={step.tip ?? ''}
                                  onChange={(e) => patch(step.key, { tip: e.target.value })}
                                />
                                <Button variant="secondary" size="sm" disabled={step.text.trim() === ''} onClick={() => setEditing(null)}>
                                  {t('Xong', 'Done')}
                                </Button>
                              </div>
                            ) : (
                              <>
                                <p className="text-sm text-ink">{step.text}</p>
                                {step.tip ? (
                                  <p className="mt-0.5 text-xs text-ink-muted">
                                    <span className="font-semibold">{t('Lưu ý: ', 'Note: ')}</span>
                                    {step.tip}
                                  </p>
                                ) : null}
                                {step.locked || step.type === 'custom' ? (
                                  <p className="mt-1.5 flex flex-wrap gap-1.5">
                                    {step.locked ? (
                                      <Badge className="gap-1">
                                        <Lock aria-hidden className="size-3" />
                                        {t('Bắt buộc', 'Required')}
                                      </Badge>
                                    ) : null}
                                    {step.type === 'custom' ? <Badge tone="info">{t('Kho tự thêm', 'Added by the warehouse')}</Badge> : null}
                                  </p>
                                ) : null}
                              </>
                            )}
                          </div>
                          <div className="flex shrink-0 items-start gap-0.5">
                            {!placements && !isEditing ? (
                              <Button variant="ghost" size="sm" iconOnly aria-label={t(`Sửa bước ${String(i + 1)}`, `Edit step ${String(i + 1)}`)} disabled={busy} onClick={() => setEditing(step.key)}>
                                <Pencil aria-hidden />
                              </Button>
                            ) : null}
                            <Button variant="ghost" size="sm" iconOnly aria-label={t(`Đưa bước ${String(i + 1)} lên`, `Move step ${String(i + 1)} up`)} disabled={busy || i === 0} onClick={() => move(i, -1)}>
                              <ArrowUp aria-hidden />
                            </Button>
                            <Button variant="ghost" size="sm" iconOnly aria-label={t(`Đưa bước ${String(i + 1)} xuống`, `Move step ${String(i + 1)} down`)} disabled={busy || i === draft.length - 1} onClick={() => move(i, 1)}>
                              <ArrowDown aria-hidden />
                            </Button>
                            {!placements && !step.locked ? (
                              <Button
                                variant="ghost"
                                size="sm"
                                iconOnly
                                className="text-danger hover:text-danger"
                                aria-label={t(`Xoá bước ${String(i + 1)}`, `Delete step ${String(i + 1)}`)}
                                disabled={busy}
                                onClick={() => setDraft((steps) => steps.filter((s) => s.key !== step.key))}
                              >
                                <Trash2 aria-hidden />
                              </Button>
                            ) : null}
                          </div>
                        </li>
                        {addButton(i + 1)}
                    </Fragment>
                  )
                })}
              </ol>

              {dirty ? (
                <section className="space-y-3 rounded-lg border border-line bg-surface p-3" aria-label={t('Lưu thay đổi', 'Save changes')}>
                  <div>
                    <p className="text-sm font-medium text-ink">{t('Vì sao sửa?', 'Why this change?')}</p>
                    <div className="mt-1.5 flex flex-wrap gap-1.5" role="group" aria-label={t('Lý do', 'Reason')}>
                      {REASONS.map((r) => (
                        <Button key={r.value} variant={reason === r.value ? 'primary' : 'secondary'} size="sm" aria-pressed={reason === r.value} onClick={() => setReason(r.value)}>
                          {vi ? r.vi : r.en}
                        </Button>
                      ))}
                    </div>
                  </div>
                  <Input
                    label={reason === 'other' ? t('Ghi rõ lý do', 'Describe the reason') : t('Ghi chú thêm (không bắt buộc)', 'Extra note (optional)')}
                    maxLength={500}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                  />
                  <div className="flex flex-wrap items-center justify-end gap-2">
                    {emptyStep ? <p className="mr-auto text-sm text-danger">{t('Còn bước chưa có câu hướng dẫn.', 'A step has no instruction yet.')}</p> : null}
                    <Button variant="ghost" disabled={busy} onClick={() => apply(base)}>
                      {t('Bỏ thay đổi', 'Discard')}
                    </Button>
                    <Button loading={busy} disabled={!canSave} onClick={() => void save()}>
                      {t('Lưu quy trình', 'Save procedure')}
                    </Button>
                  </div>
                </section>
              ) : null}

              <MyProposals vi={vi} />

              {isAdmin ? (
                <section className="space-y-2 pt-2">
                  <h2 className="flex items-center gap-2 text-sm font-semibold text-ink">
                    <History aria-hidden className="size-4" />
                    {t('Lịch sử sửa', 'Edit history')}
                  </h2>
                  {history === null ? (
                    <LoadingSkeleton label={t('Đang tải lịch sử', 'Loading history')} rows={2} />
                  ) : history.length === 0 ? (
                    <p className="text-sm text-ink-subtle">{t('Chưa có lần sửa nào.', 'No edits yet.')}</p>
                  ) : (
                    <ul className="divide-y divide-line rounded-lg border border-line bg-surface">
                      {history.map((h) => (
                        <li key={h.version} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm">
                          <span className="font-medium tabular-nums text-ink">{t(`Bản ${String(h.version)}`, `Version ${String(h.version)}`)}</span>
                          {h.active ? <Badge tone="success">{t('Đang dùng', 'In use')}</Badge> : null}
                          <span className="text-ink-muted">
                            {h.updatedByName} · {h.updatedAt ? formatDateTime(h.updatedAt) : ''} · {h.revertedFrom === null ? reasonLabel(h.reason) : (h.note ?? '')}
                            {h.revertedFrom === null && h.note ? ` — ${h.note}` : ''}
                          </span>
                          {!h.active ? (
                            <Button variant="ghost" size="sm" className="ml-auto" icon={<RotateCcw aria-hidden />} disabled={busy || dirty} onClick={() => void revert(h.version)}>
                              {t('Hoàn tác về bản này', 'Revert to this')}
                            </Button>
                          ) : null}
                        </li>
                      ))}
                      <li className="flex flex-wrap items-center gap-x-3 px-3 py-2 text-sm">
                        <span className="font-medium text-ink">{scope ? t('Quy trình dùng chung', 'Shared procedure') : t('Quy trình mặc định', 'Default procedure')}</span>
                        <Button variant="ghost" size="sm" className="ml-auto" icon={<RotateCcw aria-hidden />} disabled={busy || dirty} onClick={() => void revert(0)}>
                          {scope ? t('Về bản dùng chung', 'Back to shared') : t('Về mặc định', 'Back to default')}
                        </Button>
                      </li>
                    </ul>
                  )}
                </section>
              ) : null}
            </>
          ) : null}
        </div>
      </main>
      {confirmDialog}
    </>
  )
}
