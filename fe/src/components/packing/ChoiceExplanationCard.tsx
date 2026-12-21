import { useEffect, useState } from 'react'
import { getChoiceExplanation } from '../../api/packing-plan.api'
import { formatApiError } from '../../lib/api'
import type { ChoiceExplanation } from '../../types/packing-plan'
import { ChevronDown } from 'lucide-react'
import { Button } from '../ui/Button'

/** "Nhãn: nội dung" — nhãn ngắn ở đầu dòng do BE viết ("Vì sao dừng:", "Bước 1 · số kiện (…):"). */
const LABELED = /^([^:]{2,60}):\s+(.+)$/
/** "Bước 4 · số kiện (tốt nhất 1 kiện): …" — bước của chuỗi loại dần (BE choice-explanation stepsStory). */
const STEP = /^Bước (\d+) · ([^:]{2,60}):\s+(.+)$/
/** Dòng chốt của một mục — tô nổi để mắt dừng ở đó. */
const VERDICT = /^(Kết quả|Kết luận|Còn 1)[:\s]/

interface Block {
  line: string
  children: string[]
}

/** Gom "- ý con" vào dòng đứng trên nó. */
function toBlocks(lines: string[]): Block[] {
  const out: Block[] = []
  for (const l of lines) {
    const last = out.at(-1)
    if (l.startsWith('- ') && last) last.children.push(l.slice(2))
    else out.push({ line: l.startsWith('- ') ? l.slice(2) : l, children: [] })
  }
  return out
}

function Labeled({ text }: { text: string }) {
  const m = LABELED.exec(text)
  if (!m) return <>{text}</>
  return (
    <>
      <span className="font-medium text-ink">{m[1]}:</span> {m[2]}
    </>
  )
}

/** Ý con (cách đếm, cách mồi…) thu gọn mặc định: dòng chính đọc liền mạch, ai cần mới mở. */
function Children({ items }: { items: string[] }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="mt-1">
      <Button
        variant="ghost"
        size="sm"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="h-auto gap-1 px-0 py-0.5 text-xs font-medium text-ink-subtle hover:bg-transparent hover:text-primary"
      >
        <ChevronDown className={`size-3.5 shrink-0 transition-transform ${open ? '' : '-rotate-90'}`} aria-hidden />
        {open ? 'Ẩn chi tiết' : `Xem chi tiết (${String(items.length)} ý)`}
      </Button>
      {open ? (
        <ul className="mt-1 space-y-1">
          {items.map((c, i) => (
            <li key={i} className="ml-4 list-disc text-xs leading-relaxed text-ink-muted marker:text-ink-subtle">
              <Labeled text={c} />
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}

/**
 * Mục viết sẵn: mỗi dòng một ý. Bước có số → cột "Bước N" bên trái để lướt theo thứ tự;
 * dòng "Kết quả/Kết luận" tô nền nhạt; ý con thu gọn. Bản AI là một đoạn liền → giữ đoạn văn.
 */
function PointBody({ body }: { body: string }) {
  const lines = body.split('\n').filter((l) => l.trim() !== '')
  if (lines.length <= 1) return <p className="mt-0.5 text-sm leading-relaxed text-ink-muted">{body}</p>
  return (
    <ul className="mt-1.5 space-y-2">
      {toBlocks(lines).map((b, i) => {
        const step = STEP.exec(b.line)
        if (step)
          return (
            <li key={i} className="grid grid-cols-[3.25rem_minmax(0,1fr)] gap-x-2 text-sm leading-relaxed">
              <span className="pt-px text-xs font-medium text-ink-subtle tabular-nums">Bước {step[1]}</span>
              <div className="min-w-0 text-ink-muted">
                <span className="font-medium text-ink first-letter:uppercase inline-block">{step[2]}</span> — {step[3]}
                {b.children.length > 0 ? <Children items={b.children} /> : null}
              </div>
            </li>
          )
        if (VERDICT.test(b.line))
          return (
            <li key={i} className="rounded-md bg-primary-soft px-3 py-2 text-sm leading-relaxed text-ink">
              <Labeled text={b.line} />
            </li>
          )
        return (
          <li key={i} className="text-sm leading-relaxed text-ink-muted">
            <Labeled text={b.line} />
            {b.children.length > 0 ? <Children items={b.children} /> : null}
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
    <section aria-busy={current == null} aria-label="Giải thích vì sao chọn">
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
          <ol className="mt-2 divide-y divide-line border-y border-line">
            {current.data.points.map((p, i) => (
              <li key={i} className="grid grid-cols-[1.5rem_minmax(0,1fr)] gap-x-2 py-2.5">
                <span className="text-sm font-semibold text-ink-subtle tabular-nums" aria-hidden>
                  {i + 1}
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-ink">{p.title}</p>
                  <PointBody body={p.body} />
                </div>
              </li>
            ))}
          </ol>
          <p className="mt-2 text-xs text-ink-subtle">
            {current.data.source === 'ai' ? (
              'AI diễn đạt lại từ số liệu bộ giải; mọi con số đã được đối chiếu với kế hoạch.'
            ) : (
              'Viết tự động từ số liệu bộ giải.'
            )}
          </p>
        </>
      )}
    </section>
  )
}
