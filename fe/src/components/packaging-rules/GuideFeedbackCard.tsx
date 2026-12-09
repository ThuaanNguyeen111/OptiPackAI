import { useCallback, useEffect, useState } from 'react'
import { Check, ChevronDown } from 'lucide-react'
import {
  type GuideFeedbackItem,
  listGuideFeedback,
  markGuideFeedbackReviewed,
} from '../../api/packing-plan.api'
import { formatApiError } from '../../lib/api'
import { cn } from '../../lib/cn'
import { GUIDE_FEEDBACK_TOPICS } from '../../lib/guide-feedback-topics'
import { Badge } from '../ui/Badge'
import { Button } from '../ui/Button'
import { Pagination } from '../ui/Pagination'
import { EmptyState } from '../ui/EmptyState'
import { LoadingSkeleton } from '../ui/Spinner'
import { SettingsCard } from './settings-ui'

function formatTime(iso: string | null): string {
  if (!iso) return ''
  return new Date(iso).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' })
}

/** Góp ý của nhân viên đóng gói về hướng dẫn AI — để Admin chỉnh cách AI viết. */
const PAGE_SIZE = 5

export function GuideFeedbackCard({ vi }: { vi: boolean }) {
  const [items, setItems] = useState<GuideFeedbackItem[] | null>(null)
  const [unreviewed, setUnreviewed] = useState(0)
  const [onlyNew, setOnlyNew] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [page, setPage] = useState(1)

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

  async function review(item: GuideFeedbackItem): Promise<void> {
    setBusyId(item.id)
    try {
      await markGuideFeedbackReviewed(item.id)
      load(onlyNew)
    } catch (err: unknown) {
      setError(formatApiError(err))
    } finally {
      setBusyId(null)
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
                        : vi
                          ? 'Câu mẫu'
                          : 'Template'}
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
                    {item.reviewedAt ? (
                      <span className="text-xs text-ink-subtle">
                        {vi ? 'Đã xem ' : 'Reviewed '}
                        {formatTime(item.reviewedAt)}
                      </span>
                    ) : (
                      <Button
                        variant="secondary"
                        size="sm"
                        className="ml-auto text-xs"
                        icon={<Check aria-hidden />}
                        loading={busyId === item.id}
                        onClick={() => void review(item)}
                      >
                        {vi ? 'Đánh dấu đã xem' : 'Mark reviewed'}
                      </Button>
                    )}
                  </div>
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
