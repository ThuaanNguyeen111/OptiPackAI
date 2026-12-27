import { useEffect, useState } from 'react'
import { listMyGuideFeedback, type GuideFeedbackItem } from '../../api/packing-plan.api'
import { formatApiError } from '../../lib/api'
import { GUIDE_FEEDBACK_TOPICS } from '../../lib/guide-feedback-topics'
import { formatDateTime } from '../../utils/format'
import { Badge } from '../ui/Badge'
import { LoadingSkeleton } from '../ui/Spinner'

/**
 * AOFP-772 — "Đề xuất của tôi": góp ý và đề xuất bước đặt món mà chính người đang đăng nhập đã gửi, kèm trạng thái
 * (chờ duyệt, đã duyệt, bị từ chối và lý do) để biết lần sau nên làm khác thế nào.
 */
export function MyProposals({ vi }: { vi: boolean }) {
  const t = (a: string, b: string): string => (vi ? a : b)
  const [items, setItems] = useState<GuideFeedbackItem[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let live = true
    listMyGuideFeedback()
      .then((loaded) => {
        if (live) setItems(loaded)
      })
      .catch((err: unknown) => {
        if (live) setError(formatApiError(err))
      })
    return () => {
      live = false
    }
  }, [])

  const topicLabel = (value: string): string => {
    const hit = GUIDE_FEEDBACK_TOPICS.find((topic) => topic.value === value)
    return hit ? (vi ? hit.vi : hit.en) : value
  }
  /** Phần nào của đề xuất đã được duyệt (Admin duyệt được từng phần). */
  const approvedParts = (item: GuideFeedbackItem): string => {
    if (item.topic !== 'step_edit') return ''
    const parts = [
      ...((item.approvedSteps ?? []).length > 0 ? [t(`câu bước ${(item.approvedSteps ?? []).join(', ')}`, `wording of step ${(item.approvedSteps ?? []).join(', ')}`)] : []),
      ...(item.orderApproved ? [t('thứ tự đặt', 'placing order')] : []),
    ]
    return parts.length > 0 ? t(`Được duyệt: ${parts.join('; ')}.`, `Approved: ${parts.join('; ')}.`) : ''
  }

  return (
    <section className="space-y-2 pt-2" aria-label={t('Đề xuất của tôi', 'My proposals')}>
      <h2 className="text-sm font-semibold text-ink">{t('Đề xuất của tôi', 'My proposals')}</h2>
      {error ? (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : items === null ? (
        <LoadingSkeleton label={t('Đang tải đề xuất', 'Loading proposals')} rows={2} />
      ) : items.length === 0 ? (
        <p className="text-sm text-ink-subtle">
          {t('Bạn chưa gửi góp ý hay đề xuất nào. Gửi từ tab Hướng dẫn ở màn đóng gói.', 'You have not sent any feedback or proposal yet. Send one from the Guide tab on the packing screen.')}
        </p>
      ) : (
        <ul className="divide-y divide-line rounded-lg border border-line bg-surface">
          {items.map((item) => (
            <li key={item.id} className="space-y-1 px-3 py-2 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium text-ink">{topicLabel(item.topic)}</span>
                <span className="text-xs text-ink-muted">
                  {t('Kiện', 'Parcel')} {item.parcelNo}
                  {item.stepNo ? ` · ${t('bước', 'step')} ${String(item.stepNo)}` : ''}
                  {item.createdAt ? ` · ${formatDateTime(item.createdAt)}` : ''}
                </span>
                <Badge className="ml-auto" tone={item.decision === 'approved' ? 'success' : item.decision === 'rejected' ? 'danger' : 'warning'}>
                  {item.decision === 'approved' ? t('Đã duyệt', 'Approved') : item.decision === 'rejected' ? t('Bị từ chối', 'Rejected') : t('Chờ duyệt', 'Awaiting approval')}
                </Badge>
              </div>
              <p className="whitespace-pre-wrap text-ink-muted">{item.comment}</p>
              {item.decision === 'approved' && approvedParts(item) ? <p className="text-xs text-ink-muted">{approvedParts(item)}</p> : null}
              {item.decision === 'rejected' && item.decisionNote ? (
                <p className="text-xs text-ink">
                  <span className="font-semibold">{t('Lý do: ', 'Reason: ')}</span>
                  {item.decisionNote}
                </p>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
