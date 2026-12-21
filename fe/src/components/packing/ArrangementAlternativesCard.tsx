import { useEffect, useState } from 'react'
import { CircleCheck, CircleMinus, CircleX, TriangleAlert } from 'lucide-react'
import { getArrangementAlternatives } from '../../api/packing-plan.api'
import { formatApiError } from '../../lib/api'
import type { ArrangementAlternatives, ArrangementVerdict } from '../../types/packing-plan'
import { Button } from '../ui/Button'

const VERDICT: Record<ArrangementVerdict, { label: string; Icon: typeof CircleX; tone: string }> = {
  invalid: { label: 'Sai luật', Icon: CircleX, tone: 'text-danger' },
  worse: { label: 'Kém hơn', Icon: CircleMinus, tone: 'text-warning' },
  tie: { label: 'Ngang bằng', Icon: CircleCheck, tone: 'text-success' },
  better: { label: 'Tốt hơn — cần tính lại', Icon: TriangleAlert, tone: 'text-danger' },
}

/** Danh sách cách xếp thay thế (thuần, để test). */
export function AlternativesList({ data }: { data: ArrangementAlternatives }) {
  if (data.unavailableReason) return <p className="text-sm text-ink-muted">{data.unavailableReason}</p>
  if (data.rows.length === 0) return <p className="text-sm text-ink-muted">Không có cách xếp khác để so.</p>
  return (
    <>
      <ul className="space-y-2">
        {data.rows.map((r, i) => {
          const v = VERDICT[r.verdict]
          return (
            <li key={i} className="grid grid-cols-[1.25rem_minmax(0,1fr)] gap-x-2">
              <v.Icon className={`mt-0.5 size-4 ${v.tone}`} aria-hidden />
              <div className="min-w-0">
                <p className="text-sm text-ink">
                  <span className={`font-semibold ${v.tone}`}>{v.label}</span> · {r.title}
                </p>
                <p className="text-xs leading-relaxed text-ink-muted">{r.reason}</p>
              </div>
            </li>
          )
        })}
      </ul>
      <p className="mt-2.5 border-t border-line pt-2 text-xs text-ink-subtle">
        Thử ngay trong thùng đang chọn, cho qua bộ kiểm tra luật và chấm theo đúng thứ tự ưu tiên của bộ giải. Đổi sang thùng khác: xem bảng so sánh thùng.
      </p>
    </>
  )
}

/** AOFP-699 — "vì sao xếp thế này mà không xếp thế kia": cách xếp khác trong cùng thùng và kết luận. */
export function ArrangementAlternativesCard({ groupId, planKey, parcelNo }: { groupId: string; planKey: string; parcelNo: number }) {
  const key = `${planKey}:${String(parcelNo)}`
  const [state, setState] = useState<{ key: string; data: ArrangementAlternatives | null; error: string | null } | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let alive = true
    getArrangementAlternatives(groupId, parcelNo).then(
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
    <section className="rounded-lg border border-line bg-surface p-4" aria-busy={current == null} aria-label="Cách xếp khác bị loại">
      {current == null ? (
        <div className="space-y-2.5" aria-hidden>
          <div className="h-4 w-11/12 animate-pulse rounded-md bg-surface-alt" />
          <div className="h-4 w-3/4 animate-pulse rounded-md bg-surface-alt" />
        </div>
      ) : current.error || !current.data ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-ink-muted">Chưa tải được các cách xếp khác. {current.error}</p>
          <Button variant="secondary" size="sm" onClick={() => setAttempt((n) => n + 1)}>
            Thử lại
          </Button>
        </div>
      ) : (
        <AlternativesList data={current.data} />
      )}
    </section>
  )
}
