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
import { Textarea } from '../ui/Input'
import { Pagination } from '../ui/Pagination'
import { EmptyState } from '../ui/EmptyState'
import { LoadingSkeleton } from '../ui/Spinner'
import { SettingsCard } from './settings-ui'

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
        {items && items.length > 0 ? (
          <ul className="space-y-3">
            {visible.map((item) => {
              const open = openId === item.id
              return (
                <li key={item.id} className="rounded-lg border border-line p-3">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <Badge tone={item.reviewedAt ? 'default' : 'warning'}>{topicLabel(item.topic)}</Badge>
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
                  {item.decision === 'approved' && item.aiNote ? (
                    <p className="mt-2 text-xs text-ink-muted">
                      {vi ? 'AI viết hướng dẫn đang dùng lưu ý: ' : 'Guide AI uses the note: '}
                      <span className="text-ink">{item.aiNote}</span>
                    </p>
                  ) : null}
                  {canDecide && item.decision === null ? (
                    <div className="mt-3 space-y-2">
                      {item.topic !== 'box_choice' ? (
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
                          disabled={busyId === item.id}
                          onClick={() => void run(item.id, () => decideGuideFeedback(item.id, 'rejected'))}
                        >
                          {vi ? 'Từ chối' : 'Reject'}
                        </Button>
                        <Button
                          size="sm"
                          className="text-xs"
                          icon={<Check aria-hidden />}
                          loading={busyId === item.id}
                          disabled={item.topic === 'box_choice' && !item.suggestedBoxCode}
                          onClick={() => void run(item.id, () => decideGuideFeedback(item.id, 'approved', notes[item.id]))}
                        >
                          {vi ? 'Duyệt cho AI' : 'Approve for AI'}
                        </Button>
                      </div>
                    </div>
                  ) : null}
                  {canDecide && item.decision === 'approved' && item.topic === 'box_choice' ? (
                    <div className="mt-2 flex justify-end">
                      <Button
                        variant="secondary"
                        size="sm"
                        className="text-xs"
                        loading={busyId === item.id}
                        onClick={() => void run(item.id, () => setGuideFeedbackRule(item.id, !item.ruleActive))}
                      >
                        {item.ruleActive ? (vi ? 'Tắt luật thùng' : 'Turn rule off') : vi ? 'Bật lại luật thùng' : 'Turn rule on'}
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
    const ruleOff = item.topic === 'box_choice' && !item.ruleActive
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
