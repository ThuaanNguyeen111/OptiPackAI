import { useState, type ReactNode } from 'react'
import { ThumbsDown, ThumbsUp } from 'lucide-react'
import { getParcelGuideTrace, rateParcelGuide } from '../../api/packing-plan.api'
import { formatApiError } from '../../lib/api'
import { Button } from '../ui/Button'
import { Input } from '../ui/Input'
import { Modal } from '../ui/Modal'
import type { PackingGuide, PackingGuideTrace, PackingPlan } from '../../types/packing-plan'

function prettyJson(raw: string | null): string {
  if (!raw) return ''
  try {
    return JSON.stringify(JSON.parse(raw), null, 2)
  } catch {
    return raw
  }
}

/** 👍/👎 dưới hướng dẫn. Hướng dẫn AI được chấm hữu ích sẽ thành ví dụ mẫu cho lần viết sau. */
export function GuideRating({
  groupId,
  parcelNo,
  guide,
  vi,
  onPlan,
  onToast,
}: {
  groupId: string
  parcelNo: number
  guide: PackingGuide
  vi: boolean
  onPlan: (plan: PackingPlan) => void
  onToast: (message: string) => void
}): ReactNode {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [comment, setComment] = useState('')
  const [showComment, setShowComment] = useState(false)
  const current = guide.rating?.helpful

  async function rate(helpful: boolean): Promise<void> {
    setBusy(true)
    setError(null)
    try {
      const res = await rateParcelGuide(groupId, parcelNo, { helpful, comment })
      onPlan(res.plan)
      onToast(vi ? 'Đã ghi nhận đánh giá.' : 'Rating saved.')
    } catch (err: unknown) {
      setError(formatApiError(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="rounded-lg bg-surface-alt p-3 text-xs text-ink">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <p className="font-medium">
          {guide.source === 'ai'
            ? vi
              ? 'Hướng dẫn do AI viết'
              : 'AI-written guide'
            : vi
              ? 'Hướng dẫn mẫu'
              : 'Template guide'}
        </p>
        <div className="flex items-center gap-1.5">
          {([true, false] as const).map((helpful) => (
            <Button
              key={String(helpful)}
              variant={current === helpful ? 'primary' : 'secondary'}
              size="sm"
              className="text-xs"
              disabled={busy}
              aria-pressed={current === helpful}
              onClick={() => void rate(helpful)}
              icon={helpful ? <ThumbsUp aria-hidden /> : <ThumbsDown aria-hidden />}
            >
              {helpful ? (vi ? 'Dễ làm theo' : 'Helpful') : vi ? 'Khó hiểu' : 'Confusing'}
            </Button>
          ))}
        </div>
      </div>
      {showComment ? (
        <Input
          controlSize="sm"
          className="mt-2 text-xs"
          value={comment}
          maxLength={300}
          autoFocus
          onChange={(event) => setComment(event.target.value)}
          placeholder={vi ? 'Góp ý sẽ gửi kèm khi bạn chọn đánh giá' : 'Sent along with your rating'}
          aria-label={vi ? 'Góp ý thêm' : 'Comment'}
        />
      ) : (
        <Button variant="link" size="sm" className="mt-1.5 text-xs" onClick={() => setShowComment(true)}>
          {vi ? 'Thêm góp ý' : 'Add a comment'}
        </Button>
      )}
      {guide.rating?.comment ? (
        <p className="mt-1.5 text-ink-muted">
          {vi ? 'Góp ý đã gửi: ' : 'Last comment: '}
          {guide.rating.comment}
        </p>
      ) : null}
      {error ? <p className="mt-1.5 text-danger" role="alert">{error}</p> : null}
    </div>
  )
}

function TraceBlock({ title, body }: { title: string; body: string }): ReactNode {
  return (
    <section>
      <h4 className="text-xs font-semibold uppercase tracking-wide text-ink-subtle">{title}</h4>
      <pre className="mt-1 max-h-64 overflow-auto whitespace-pre-wrap rounded-lg bg-surface-alt p-3 font-mono text-xs text-ink">
        {body}
      </pre>
    </section>
  )
}

/** Admin: xem đúng những gì đã gửi cho mô hình và mô hình trả về. */
export function GuideTraceButton({
  groupId,
  parcelNo,
  vi,
}: {
  groupId: string
  parcelNo: number
  vi: boolean
}): ReactNode {
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [trace, setTrace] = useState<PackingGuideTrace | null>(null)

  function openDialog(): void {
    setOpen(true)
    setLoading(true)
    setError(null)
    setTrace(null)
    getParcelGuideTrace(groupId, parcelNo)
      .then(setTrace)
      .catch((err: unknown) => setError(formatApiError(err)))
      .finally(() => setLoading(false))
  }

  return (
    <>
      <Button variant="secondary" size="sm" className="text-xs" onClick={openDialog}>
        {vi ? 'Xem dữ liệu gửi AI' : 'View data sent to AI'}
      </Button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        size="lg"
        title={vi ? 'Dữ liệu đã gửi cho AI' : 'Data sent to the AI'}
        closeLabel={vi ? 'Đóng' : 'Close'}
      >
      <div className="space-y-4 text-sm">
        {loading ? (
          <p className="text-ink-muted">{vi ? 'Đang tải…' : 'Loading…'}</p>
        ) : null}
        {error ? <p className="text-danger">{error}</p> : null}
        {!loading && !error && !trace ? (
          <p className="text-ink-muted">
            {vi
              ? 'Không có dữ liệu. Nhật ký chỉ lưu 30 ngày, hoặc hướng dẫn chưa được viết.'
              : 'No data. Logs are kept for 30 days, or the guide has not been written yet.'}
          </p>
        ) : null}
        {trace ? (
          <details>
            <summary className="cursor-pointer font-medium">{vi ? 'Chi tiết kỹ thuật' : 'Technical details'}</summary>
            <div className="mt-3 space-y-4">
              <p className="text-xs text-ink-muted">
                {trace.source === 'ai'
                  ? `AI · ${trace.model ?? ''}`
                  : vi
                    ? `Câu mẫu${trace.fallbackReason ? ` (${trace.fallbackReason})` : ''}`
                    : `Template${trace.fallbackReason ? ` (${trace.fallbackReason})` : ''}`}
                {trace.latencyMs != null ? ` · ${String(trace.latencyMs)} ms` : ''}
                {' · '}
                {vi ? 'ví dụ mẫu' : 'examples'} {trace.examplesUsed}
              </p>
              <TraceBlock
                title={vi ? 'Luật viết (system prompt)' : 'System prompt'}
                body={trace.systemPrompt}
              />
              <TraceBlock
                title={vi ? 'Dữ kiện đã gửi (JSON)' : 'Facts sent (JSON)'}
                body={prettyJson(trace.userPayload)}
              />
              {trace.rawResponse ? (
                <TraceBlock
                  title={vi ? 'Phản hồi thô của mô hình' : 'Raw model response'}
                  body={prettyJson(trace.rawResponse)}
                />
              ) : (
                <p className="text-xs text-ink-muted">
                  {vi
                    ? 'Chưa có phản hồi từ mô hình.'
                    : 'No model response was recorded.'}
                </p>
              )}
            </div>
          </details>
        ) : null}
      </div>
      </Modal>
    </>
  )
}
