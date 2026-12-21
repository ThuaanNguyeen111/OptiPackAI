import { useEffect, useState } from 'react'
import { CircleCheck, CircleMinus, CircleX, TriangleAlert } from 'lucide-react'
import { getArrangementAlternatives } from '../../api/packing-plan.api'
import { formatApiError } from '../../lib/api'
import type { ArrangementAlternative, ArrangementAlternatives, ArrangementVerdict } from '../../types/packing-plan'
import { Button } from '../ui/Button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/Table'

const VERDICT: Record<ArrangementVerdict, { label: string; Icon: typeof CircleX; tone: string }> = {
  invalid: { label: 'Sai luật', Icon: CircleX, tone: 'text-danger' },
  worse: { label: 'Kém hơn', Icon: CircleMinus, tone: 'text-warning' },
  tie: { label: 'Ngang bằng', Icon: CircleCheck, tone: 'text-success' },
  better: { label: 'Tốt hơn — cần tính lại', Icon: TriangleAlert, tone: 'text-danger' },
}

/** Bỏ chữ "Sai luật:" / "Đúng luật nhưng kém hơn:" ở đầu — cột Kết luận đã ghi nhãn. */
function detail(reason: string): string {
  return reason.replace(/^(Sai luật|Đúng luật nhưng kém hơn|Tốt hơn cách đang chọn):\s*/, '')
}

function Group({ title, rows }: { title: string; rows: ArrangementAlternative[] }) {
  if (rows.length === 0) return null
  return (
    <>
      <TableRow className="hover:bg-transparent">
        <TableHead colSpan={2} scope="colgroup" className="h-8 text-ink-muted">
          {title}
        </TableHead>
      </TableRow>
      {rows.map((r, i) => {
        const v = VERDICT[r.verdict]
        return (
          <TableRow key={i}>
            <TableCell className="align-top text-ink">{r.title}</TableCell>
            <TableCell className="align-top">
              <span className={`inline-flex items-center gap-1 font-semibold ${v.tone}`}>
                <v.Icon className="size-4 shrink-0" aria-hidden />
                {v.label}
              </span>
              <span className="text-ink-muted">: {detail(r.reason)}</span>
            </TableCell>
          </TableRow>
        )
      })}
    </>
  )
}

/** Bảng cách xếp thay thế (thuần, để test): trong cùng thùng rồi tới đổi thùng. */
export function AlternativesList({ data }: { data: ArrangementAlternatives }) {
  if (data.unavailableReason) return <p className="text-sm text-ink-muted">{data.unavailableReason}</p>
  if (data.rows.length === 0) return <p className="text-sm text-ink-muted">Không có cách xếp khác để so.</p>
  const sameBox = data.rows.filter((r) => r.kind !== 'other_box')
  const otherBox = data.rows.filter((r) => r.kind === 'other_box')
  return (
    <>
      <Table containerClassName="overflow-x-auto rounded-md border border-line">
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead scope="col" className="w-2/5">Cách xếp khác</TableHead>
            <TableHead scope="col">Kết luận</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <Group title="Trong cùng thùng" rows={sameBox} />
          <Group title="Đổi sang thùng khác (đúng luật nhưng kém hơn)" rows={otherBox} />
        </TableBody>
      </Table>
      <p className="mt-2 text-xs text-ink-subtle">
        Mỗi cách được cho qua bộ kiểm tra luật rồi chấm theo đúng thứ tự ưu tiên của bộ giải. «Ngang bằng» nghĩa là cách xếp tốt nhất không chỉ có một.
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
