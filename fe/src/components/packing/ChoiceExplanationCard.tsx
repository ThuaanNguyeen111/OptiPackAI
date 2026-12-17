import { useEffect, useState } from 'react'
import { FileText, Sparkles } from 'lucide-react'
import { getChoiceExplanation } from '../../api/packing-plan.api'
import { formatApiError } from '../../lib/api'
import type { ChoiceExplanation } from '../../types/packing-plan'
import { Button } from '../ui/Button'

/** "Nhãn: nội dung" — nhãn ngắn ở đầu dòng do BE viết ("Vì sao dừng:", "Bước 1 · số kiện (…):"). */
const LABELED = /^([^:]{2,60}):\s+(.+)$/

/**
 * Mục viết sẵn: mỗi dòng một ý → danh sách, nhãn in đậm để mắt lướt được.
 * Bản AI là một đoạn liền → giữ đoạn văn như cũ.
 */
function PointBody({ body }: { body: string }) {
  const lines = body.split('\n').filter((l) => l.trim() !== '')
  if (lines.length <= 1) return <p className="mt-0.5 text-sm leading-relaxed text-ink-muted">{body}</p>
  return (
    <ul className="mt-1.5 space-y-1.5 border-l-2 border-line pl-3">
      {lines.map((line, i) => {
        // "- " đầu dòng = ý con của dòng trên (BE: chi tiết của một bước) → thụt vào, chữ nhỏ hơn.
        const child = line.startsWith('- ')
        const m = LABELED.exec(child ? line.slice(2) : line)
        return (
          <li
            key={i}
            className={child ? 'ml-4 list-disc text-xs leading-relaxed text-ink-muted marker:text-ink-subtle' : 'text-sm leading-relaxed text-ink-muted'}
          >
            {m ? (
              <>
                <span className="font-medium text-ink">{m[1]}:</span> {m[2]}
              </>
            ) : child ? (
              line.slice(2)
            ) : (
              line
            )}
          </li>
        )
      })}
    </ul>
  )
}

/**
 * AOFP-597 — "Vì sao chọn thùng này" bằng lời: tóm tắt + 3–4 ý theo thứ tự lập luận.
 * AI chỉ diễn đạt lại; BE đã đối chiếu mọi con số với số liệu bộ giải, sai thì trả bản viết sẵn.
 */
export function ChoiceExplanationCard({ groupId, planKey, parcelNo }: { groupId: string; planKey: string; parcelNo: number }) {
  const key = `${planKey}:${String(parcelNo)}`
  const [state, setState] = useState<{ key: string; data: ChoiceExplanation | null; error: string | null } | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let alive = true
    getChoiceExplanation(groupId, parcelNo).then(
      (data) => {
        if (alive) setState({ key, data, error: null })
      },
      (err: unknown) => {
        if (alive) setState({ key, data: null, error: formatApiError(err) })
      },
    )
    return () => {
      alive = false
    }
  }, [groupId, parcelNo, key, attempt])

  const current = state?.key === key ? state : null
  return (
    <section className="rounded-lg border border-line bg-surface p-4" aria-busy={current == null} aria-label="Giải thích vì sao chọn">
      {current == null ? (
        <div className="space-y-2.5" aria-hidden>
          <div className="h-4 w-11/12 animate-pulse rounded-md bg-surface-alt" />
          <div className="h-4 w-3/4 animate-pulse rounded-md bg-surface-alt" />
          <div className="mt-4 h-3.5 w-2/3 animate-pulse rounded-md bg-surface-alt" />
          <div className="h-3.5 w-5/6 animate-pulse rounded-md bg-surface-alt" />
        </div>
      ) : current.error || !current.data ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-ink-muted">Chưa tải được phần giải thích. {current.error}</p>
          <Button variant="secondary" size="sm" onClick={() => setAttempt((n) => n + 1)}>
            Thử lại
          </Button>
        </div>
      ) : (
        <>
          <p className="text-sm leading-relaxed font-medium text-ink">{current.data.summary}</p>
          <ol className="mt-3.5 space-y-3">
            {current.data.points.map((p, i) => (
              <li key={i} className="grid grid-cols-[1.5rem_minmax(0,1fr)] gap-x-2.5">
                <span className="mt-px grid size-6 place-items-center rounded-full bg-primary-soft text-xs font-semibold text-primary tabular-nums" aria-hidden>
                  {i + 1}
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-ink">{p.title}</p>
                  <PointBody body={p.body} />
                </div>
              </li>
            ))}
          </ol>
          <p className="mt-3.5 flex items-start gap-1.5 border-t border-line pt-2.5 text-xs text-ink-subtle">
            {current.data.source === 'ai' ? (
              <>
                <Sparkles className="mt-px size-3.5 shrink-0" aria-hidden />
                <span>AI diễn đạt lại từ số liệu bộ giải; mọi con số đã được đối chiếu với kế hoạch.</span>
              </>
            ) : (
              <>
                <FileText className="mt-px size-3.5 shrink-0" aria-hidden />
                <span>Viết tự động từ số liệu bộ giải.</span>
              </>
            )}
          </p>
        </>
      )}
    </section>
  )
}
