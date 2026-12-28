import { useCallback, useEffect, useState } from 'react'
import { Check, ChevronDown, X } from 'lucide-react'
import {
  type GuideFeedbackItem,
  decideGuideFeedback,
  listGuideFeedback,
  setGuideFeedbackRule,
} from '../../api/packing-plan.api'
import { categoryLabel } from '../packing/product-models'
import { formatApiError } from '../../lib/api'
import { cn } from '../../lib/cn'
import { GUIDE_FEEDBACK_TOPICS } from '../../lib/guide-feedback-topics'
import { Badge } from '../ui/Badge'
import { Button } from '../ui/Button'
import { Checkbox } from '../ui/Choice'
import { Input, Textarea } from '../ui/Input'
import { Pagination } from '../ui/Pagination'
import { EmptyState } from '../ui/EmptyState'
import { LoadingSkeleton } from '../ui/Spinner'
import { SettingsCard } from './settings-ui'
import { itemLabels } from '../../utils/item-label'

function formatTime(iso: string | null): string {
  if (!iso) return ''
  return new Date(iso).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' })
}

/**
 * Góp ý của nhân viên đóng gói. AOFP-490: Admin duyệt thì AI mới dùng —
 * góp ý về câu chữ thành lưu ý gửi kèm prompt viết hướng dẫn; góp ý "Có thùng hợp hơn" thành luật ưu tiên thùng.
 */
const PAGE_SIZE = 5

export function GuideFeedbackCard({ vi, canDecide = false }: { vi: boolean; canDecide?: boolean }) {
  const [items, setItems] = useState<GuideFeedbackItem[] | null>(null)
  const [unreviewed, setUnreviewed] = useState(0)
  const [onlyNew, setOnlyNew] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [page, setPage] = useState(1)
  const [notes, setNotes] = useState<Record<string, string>>({})
  // AOFP-772 — duyệt từng phần đề xuất bước đặt món, lý do từ chối, và chọn nhiều mục để duyệt / bỏ một lần.
  const [unticked, setUnticked] = useState<Record<string, { steps: number[]; order: boolean }>>({})
  const [rejectNotes, setRejectNotes] = useState<Record<string, string>>({})
  /** Admin sửa lại câu của một bước trước khi duyệt: khoá `<id góp ý>:<bước>`. */
  const [rewrites, setRewrites] = useState<Record<string, string>>({})
  const [picked, setPicked] = useState<string[]>([])
  const [bulkReason, setBulkReason] = useState('')
  const [bulkBusy, setBulkBusy] = useState(false)

  const load = useCallback(
    (unreviewedOnly: boolean) => {
      listGuideFeedback({ unreviewed: unreviewedOnly, limit: 100 })
        .then((res) => {
          setItems(res.items)
          setUnreviewed(res.unreviewed)
          setError(null)
        })
        .catch((err: unknown) => setError(formatApiError(err)))
    },
    [],
  )

  useEffect(() => {
    load(onlyNew)
  }, [load, onlyNew])

  const total = items?.length ?? 0
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const current = Math.min(page, totalPages)
  const visible = items?.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE) ?? []

  async function run(id: string, action: () => Promise<void>): Promise<void> {
    setBusyId(id)
    try {
      await action()
      load(onlyNew)
    } catch (err: unknown) {
      setError(formatApiError(err))
    } finally {
      setBusyId(null)
    }
  }

  const typesLabel = (types: string[]): string =>
    types.length === 0 ? (vi ? 'chưa rõ loại hàng' : 'unknown items') : types.map((t) => categoryLabel(t, vi)).join(' + ')

  /** Phần được tick của một đề xuất bước đặt món (mặc định tick hết). */
  const partsOf = (item: GuideFeedbackItem): { approveSteps: number[]; approveOrder: boolean; editedSteps?: { step: number; instruction: string; tip: string | null }[] } => {
    const off = unticked[item.id]
    const approveSteps = (item.stepEdits ?? []).map((e) => e.step).filter((step) => !off?.steps.includes(step))
    // Chỉ gửi câu Admin đã sửa khác bản nhân viên đề xuất, và chỉ cho bước được tick.
    const editedSteps = (item.stepEdits ?? [])
      .filter((e) => approveSteps.includes(e.step))
      .map((e) => ({ step: e.step, instruction: (rewrites[`${item.id}:${String(e.step)}`] ?? e.after.instruction).trim(), tip: e.after.tip, original: e.after.instruction }))
      .filter((e) => e.instruction !== '' && e.instruction !== e.original)
      .map(({ step, instruction, tip }) => ({ step, instruction, tip }))
    return {
      approveSteps,
      approveOrder: (item.orderItemKeys ?? []).length > 0 && off?.order !== true,
      ...(editedSteps.length > 0 ? { editedSteps } : {}),
    }
  }
  const approve = (item: GuideFeedbackItem): Promise<void> =>
    item.topic === 'step_edit' ? decideGuideFeedback(item.id, 'approved', undefined, partsOf(item)) : decideGuideFeedback(item.id, 'approved', notes[item.id])
  /** Lý do chỉ bắt buộc với đề xuất bước đặt món; góp ý thường từ chối như trước. */
  const reject = (item: GuideFeedbackItem, reason?: string): Promise<void> =>
    item.topic === 'step_edit' || reason?.trim() ? decideGuideFeedback(item.id, 'rejected', reason) : decideGuideFeedback(item.id, 'rejected')
  const pending = (items ?? []).filter((item) => item.decision === null)
  const pickedItems = pending.filter((item) => picked.includes(item.id))
  const bulkNeedsReason = pickedItems.some((item) => item.topic === 'step_edit') && bulkReason.trim() === ''

  /** Duyệt / bỏ lần lượt các mục đã chọn; mục lỗi thì dừng và báo, các mục trước đó đã xong. */
  async function runBulk(action: (item: GuideFeedbackItem) => Promise<void>): Promise<void> {
    setBulkBusy(true)
    try {
      for (const item of pickedItems) await action(item)
      setPicked([])
      setBulkReason('')
    } catch (err: unknown) {
      setError(formatApiError(err))
    } finally {
      setBulkBusy(false)
      load(onlyNew)
    }
  }

  const topicLabel = (value: string): string => {
    const hit = GUIDE_FEEDBACK_TOPICS.find((t) => t.value === value)
    return hit ? (vi ? hit.vi : hit.en) : value
  }

  return (
    <SettingsCard
      title={vi ? 'Góp ý về hướng dẫn AI' : 'Feedback on the AI guide'}
      description={
        vi
          ? 'Nhân viên đóng gói gửi từ nút "Góp ý cho AI" ở màn đóng gói. Dùng để sửa dữ liệu, cách xếp hoặc cách AI viết.'
          : 'Sent by packers from "Give AI feedback" on the packing screen.'
      }
      aside={
        <div className="flex items-center gap-2">
          <Badge tone={unreviewed > 0 ? 'warning' : 'default'}>
            {vi ? `${String(unreviewed)} chưa xem` : `${String(unreviewed)} unreviewed`}
          </Badge>
          <Button variant="secondary" size="sm" onClick={() => {
              setOnlyNew((value) => !value)
              setPage(1)
            }}>
            {onlyNew ? (vi ? 'Xem tất cả' : 'Show all') : vi ? 'Chỉ chưa xem' : 'Unreviewed only'}
          </Button>
        </div>
      }
    >
      <div className="py-4">
        {error ? (
          <p className="text-sm text-danger" role="alert">
            {error}
          </p>
        ) : null}
        {items === null && !error ? <LoadingSkeleton label={vi ? 'Đang tải góp ý…' : 'Loading feedback…'} /> : null}
        {items?.length === 0 ? (
          <EmptyState
            title={onlyNew ? (vi ? 'Không có góp ý chưa xem' : 'Nothing to review') : vi ? 'Chưa có góp ý nào' : 'No feedback yet'}
          />
        ) : null}
        {canDecide && pickedItems.length > 0 ? (
          <div className="mb-3 space-y-2 rounded-lg border border-line bg-surface-alt p-3" role="group" aria-label={vi ? 'Xử lý các mục đã chọn' : 'Handle selected items'}>
            <Input
              label={vi ? 'Lý do bỏ (bắt buộc khi có đề xuất bước đặt món)' : 'Reason for rejecting (required for step proposals)'}
              maxLength={300}
              value={bulkReason}
              onChange={(event) => setBulkReason(event.target.value)}
            />
            <div className="flex flex-wrap items-center justify-end gap-2">
              <span className="mr-auto text-sm text-ink-muted">{vi ? `Đã chọn ${String(pickedItems.length)} mục` : `${String(pickedItems.length)} selected`}</span>
              <Button variant="secondary" size="sm" icon={<X aria-hidden />} disabled={bulkBusy || bulkNeedsReason} onClick={() => void runBulk((item) => reject(item, bulkReason))}>
                {vi ? 'Bỏ các mục đã chọn' : 'Reject selected'}
              </Button>
              <Button size="sm" icon={<Check aria-hidden />} loading={bulkBusy} onClick={() => void runBulk(approve)}>
                {vi ? 'Duyệt các mục đã chọn' : 'Approve selected'}
              </Button>
            </div>
          </div>
        ) : null}
        {items && items.length > 0 ? (
          <ul className="space-y-3">
            {visible.map((item) => {
              const open = openId === item.id
              return (
                <li key={item.id} className="rounded-lg border border-line p-3">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    {canDecide && item.decision === null ? (
                      <Checkbox
                        aria-label={vi ? `Chọn góp ý của ${item.submittedByEmail}` : `Select feedback from ${item.submittedByEmail}`}
                        checked={picked.includes(item.id)}
                        onChange={(event) => setPicked((ids) => (event.target.checked ? [...ids, item.id] : ids.filter((id) => id !== item.id)))}
                      />
                    ) : null}
                    <Badge tone={item.reviewedAt ? 'default' : 'warning'}>{topicLabel(item.topic)}</Badge>
                    {(item.supportCount ?? 0) > 0 ? <Badge tone="info">{vi ? `${String(item.supportCount)} người +1` : `${String(item.supportCount)} +1`}</Badge> : null}
                    {item.stepNo ? <span className="text-ink-muted">{vi ? `Bước ${String(item.stepNo)}` : `Step ${String(item.stepNo)}`}</span> : null}
                    <span className="text-ink-muted">
                      {vi ? 'Kiện' : 'Parcel'} {item.parcelNo}
                      {item.boxCode ? ` · ${item.boxCode}` : ''} ·{' '}
                      {item.guideSource === 'ai'
                        ? `AI${item.aiModel ? ` (${item.aiModel})` : ''}`
                        : item.guideSource === 'template'
                          ? vi
                            ? 'Câu mẫu'
                            : 'Template'
                          : vi
                            ? 'Chưa có hướng dẫn'
                            : 'No guide yet'}
                    </span>
                    <span className="ml-auto text-ink-subtle">
                      {item.submittedByEmail} · {formatTime(item.createdAt)}
                    </span>
                  </div>
                  <p className="mt-2 whitespace-pre-wrap text-sm text-ink">{item.comment}</p>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    {item.steps.length > 0 ? (
                      <Button
                        variant="link"
                        size="sm"
                        className="text-xs"
                        aria-expanded={open}
                        onClick={() => setOpenId(open ? null : item.id)}
                        icon={<ChevronDown aria-hidden className={cn('transition-transform', open && 'rotate-180')} />}
                      >
                        {vi ? 'Xem hướng dẫn bị góp ý' : 'View the guide'}
                      </Button>
                    ) : null}
                    <DecisionBadge item={item} vi={vi} />
                  </div>
                  {item.topic === 'box_choice' && item.suggestedBoxCode ? (
                    <p className="mt-2 text-xs text-ink-muted">
                      {vi
                        ? `Luật nếu duyệt: kiện gồm ${typesLabel(item.productTypes)} → thử ${item.suggestedBoxCode} trước (đang dùng ${item.boxCode ?? '—'}); chỉ áp dụng khi vẫn xếp đủ món, không thêm kiện.`
                        : `Rule if approved: ${typesLabel(item.productTypes)} → try ${item.suggestedBoxCode} first (now ${item.boxCode ?? '—'}).`}
                    </p>
                  ) : null}
                  {item.topic === 'step_edit' ? (
                    <div className="mt-2 space-y-2 text-xs">
                      {(item.stepEdits ?? []).map((edit) => {
                        const decided = item.decision !== null
                        const ticked = decided ? (item.approvedSteps ?? []).includes(edit.step) : !unticked[item.id]?.steps.includes(edit.step)
                        return (
                          <label key={edit.step} className="flex items-start gap-2 rounded-md border border-line p-2">
                            <Checkbox
                              className="mt-0.5"
                              checked={ticked}
                              disabled={!canDecide || decided}
                              aria-label={vi ? `Duyệt câu bước ${String(edit.step)}` : `Approve wording of step ${String(edit.step)}`}
                              onChange={(event) =>
                                setUnticked((all) => {
                                  const cur = all[item.id] ?? { steps: [], order: false }
                                  return { ...all, [item.id]: { ...cur, steps: event.target.checked ? cur.steps.filter((n) => n !== edit.step) : [...cur.steps, edit.step] } }
                                })
                              }
                            />
                            <span className="min-w-0">
                              <span className="font-medium text-ink">{vi ? `Bước ${String(edit.step)} · ${edit.sku}` : `Step ${String(edit.step)} · ${edit.sku}`}</span>
                              <span className="mt-0.5 block text-ink-muted line-through">{edit.before.instruction}</span>
                              {canDecide && !decided ? (
                                <Textarea
                                  aria-label={vi ? `Câu duyệt cho bước ${String(edit.step)} (sửa được)` : `Wording to approve for step ${String(edit.step)} (editable)`}
                                  rows={2}
                                  maxLength={400}
                                  className="mt-1 text-xs"
                                  value={rewrites[`${item.id}:${String(edit.step)}`] ?? edit.after.instruction}
                                  onChange={(event) => setRewrites((all) => ({ ...all, [`${item.id}:${String(edit.step)}`]: event.target.value }))}
                                />
                              ) : (
                                <span className="block text-ink">{edit.after.instruction}</span>
                              )}
                              {edit.after.tip ? <span className="block text-ink-muted">{vi ? 'Lưu ý: ' : 'Note: '}{edit.after.tip}</span> : null}
                            </span>
                          </label>
                        )
                      })}
                      {(item.orderItemKeys ?? []).length > 0 ? (
                        <label className="flex items-start gap-2 rounded-md border border-line p-2">
                          <Checkbox
                            className="mt-0.5"
                            checked={item.decision !== null ? item.orderApproved === true : unticked[item.id]?.order !== true}
                            disabled={!canDecide || item.decision !== null}
                            aria-label={vi ? 'Duyệt thứ tự đặt mới' : 'Approve the new placing order'}
                            onChange={(event) => setUnticked((all) => ({ ...all, [item.id]: { steps: all[item.id]?.steps ?? [], order: !event.target.checked } }))}
                          />
                          <span className="min-w-0">
                            <span className="font-medium text-ink">{vi ? 'Thứ tự đặt mới' : 'New placing order'}</span>
                            <span className="block text-ink">{[...itemLabels(item.orderItemKeys ?? [], vi).values()].join(' → ')}</span>
                            <span className="block text-ink-muted">
                              {(item.orderTypes ?? []).length > 0
                                ? vi
                                  ? `Duyệt thì thành luật: kiện gồm ${typesLabel(item.productTypes)} đặt theo ${(item.orderTypes ?? []).map((c) => categoryLabel(c, true)).join(' → ')}. Chỉ áp khi món đỡ vẫn được đặt trước.`
                                  : `If approved it becomes a rule: ${typesLabel(item.productTypes)} placed as ${(item.orderTypes ?? []).map((c) => categoryLabel(c, false)).join(' → ')}.`
                                : vi
                                  ? 'Có món chưa phân loại nên thứ tự này không thành luật cho kiện khác được.'
                                  : 'Some items have no product type, so this order cannot become a rule.'}
                            </span>
                          </span>
                        </label>
                      ) : null}
                      {item.decision === 'rejected' && item.decisionNote ? (
                        <p className="text-ink-muted">{vi ? 'Lý do từ chối: ' : 'Rejected because: '}<span className="text-ink">{item.decisionNote}</span></p>
                      ) : null}
                    </div>
                  ) : null}
                  {item.decision === 'approved' && item.aiNote ? (
                    <p className="mt-2 text-xs text-ink-muted">
                      {vi ? 'AI viết hướng dẫn đang dùng lưu ý: ' : 'Guide AI uses the note: '}
                      <span className="text-ink">{item.aiNote}</span>
                    </p>
                  ) : null}
                  {canDecide && item.decision === null ? (
                    <div className="mt-3 space-y-2">
                      {item.topic === 'step_edit' ? (
                        <Input
                          label={vi ? 'Lý do từ chối (bắt buộc khi từ chối)' : 'Reason (required to reject)'}
                          maxLength={300}
                          value={rejectNotes[item.id] ?? ''}
                          onChange={(event) => setRejectNotes((current) => ({ ...current, [item.id]: event.target.value }))}
                        />
                      ) : item.topic !== 'box_choice' ? (
                        <Textarea
                          label={vi ? 'Lưu ý cho AI (sửa được trước khi duyệt)' : 'Note for the AI (editable)'}
                          hint={vi ? 'Bỏ trống = dùng nguyên nội dung góp ý. Tối đa 300 ký tự.' : 'Empty = use the feedback text.'}
                          value={notes[item.id] ?? item.comment}
                          maxLength={300}
                          rows={2}
                          onChange={(event) => setNotes((current) => ({ ...current, [item.id]: event.target.value }))}
                        />
                      ) : null}
                      <div className="flex flex-wrap justify-end gap-2">
                        <Button
                          variant="secondary"
                          size="sm"
                          className="text-xs"
                          icon={<X aria-hidden />}
                          disabled={busyId === item.id || (item.topic === 'step_edit' && !(rejectNotes[item.id] ?? '').trim())}
                          onClick={() => void run(item.id, () => reject(item, rejectNotes[item.id]))}
                        >
                          {vi ? 'Từ chối' : 'Reject'}
                        </Button>
                        <Button
                          size="sm"
                          className="text-xs"
                          icon={<Check aria-hidden />}
                          loading={busyId === item.id}
                          disabled={
                            (item.topic === 'box_choice' && !item.suggestedBoxCode) ||
                            (item.topic === 'step_edit' && partsOf(item).approveSteps.length === 0 && !partsOf(item).approveOrder)
                          }
                          onClick={() => void run(item.id, () => approve(item))}
                        >
                          {vi ? 'Duyệt cho AI' : 'Approve for AI'}
                        </Button>
                      </div>
                    </div>
                  ) : null}
                  {canDecide && item.decision === 'approved' && (item.topic === 'box_choice' || (item.topic === 'step_edit' && item.orderApproved === true)) ? (
                    <div className="mt-2 flex justify-end">
                      <Button
                        variant="secondary"
                        size="sm"
                        className="text-xs"
                        loading={busyId === item.id}
                        onClick={() => void run(item.id, () => setGuideFeedbackRule(item.id, !item.ruleActive))}
                      >
                        {item.topic === 'step_edit'
                          ? item.ruleActive
                            ? vi ? 'Tắt luật thứ tự' : 'Turn order rule off'
                            : vi ? 'Bật lại luật thứ tự' : 'Turn order rule on'
                          : item.ruleActive
                            ? vi ? 'Tắt luật thùng' : 'Turn rule off'
                            : vi ? 'Bật lại luật thùng' : 'Turn rule on'}
                      </Button>
                    </div>
                  ) : null}
                  {open ? (
                    <div className="mt-2 rounded-md bg-surface-alt p-3 text-xs text-ink">
                      <p className="font-medium">{item.guideSummary}</p>
                      <ol className="mt-2 list-decimal space-y-1 pl-4">
                        {item.steps.map((step) => (
                          <li key={step.step}>
                            {step.instruction}
                            {step.tip ? <span className="text-ink-muted"> — {step.tip}</span> : null}
                          </li>
                        ))}
                      </ol>
                    </div>
                  ) : null}
                </li>
              )
            })}
          </ul>
        ) : null}
      </div>
      {total > PAGE_SIZE ? (
        <Pagination
          rangeStart={(current - 1) * PAGE_SIZE + 1}
          rangeEnd={Math.min(current * PAGE_SIZE, total)}
          total={total}
          page={current}
          totalPages={totalPages}
          onPageChange={(next) => {
            setPage(next)
            setOpenId(null)
          }}
          locale={vi ? 'vi' : 'en'}
        />
      ) : null}
    </SettingsCard>
  )
}

function DecisionBadge({ item, vi }: { item: GuideFeedbackItem; vi: boolean }) {
  if (item.decision === 'approved') {
    const ruleOff = (item.topic === 'box_choice' || (item.topic === 'step_edit' && item.orderApproved === true)) && !item.ruleActive
    return (
      <Badge tone={ruleOff ? 'default' : 'success'} className="ml-auto">
        {ruleOff ? (vi ? 'Đã duyệt · luật đang tắt' : 'Approved · rule off') : vi ? 'AI đang dùng' : 'Used by AI'}
      </Badge>
    )
  }
  if (item.decision === 'rejected') {
    return (
      <Badge tone="default" className="ml-auto">
        {vi ? 'Đã từ chối' : 'Rejected'}
      </Badge>
    )
  }
  return (
    <Badge tone="warning" className="ml-auto">
      {vi ? 'Chờ duyệt' : 'Awaiting approval'}
    </Badge>
  )
}
