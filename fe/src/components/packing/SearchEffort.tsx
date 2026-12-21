import type { SolverSearch } from '../../types/packing-plan'

const n = (v: number): string => v.toLocaleString('vi-VN')

/** AOFP-699 — "máy đã thử đủ chưa?": một câu có số, kèm dải đã tìm ra / thử thêm không hơn. */
export function SearchEffort({ search, strategy }: { search: SolverSearch | null | undefined; strategy: string | undefined }) {
  if (!search) return <p className="text-xs text-ink-subtle">Kế hoạch tính trước khi bộ giải lưu vết — tính lại để xem số lần thử.</p>
  if (strategy === 'exhaustive')
    return (
      <p className="text-sm text-ink">
        Đơn ít món: máy đã thử <span className="font-semibold">hết</span> {n(search.evaluations)} cách xếp có thể, rồi giữ cách tốt nhất.
      </p>
    )
  const total = search.evaluations
  const at = search.bestAt
  if (at == null || total <= 0) return <p className="text-sm text-ink">Máy đã thử {n(total)} cách xếp và giữ cách tốt nhất.</p>
  const after = Math.max(0, total - at)
  return (
    <div className="space-y-1.5">
      <p className="text-sm text-ink">
        Máy đã thử <span className="font-semibold">{n(total)}</span> cách xếp. Cách tốt nhất tìm thấy ở lần thử thứ{' '}
        <span className="font-semibold">{n(at)}</span>
        {after > 0 ? `; ${n(after)} lần thử sau đó không tìm được cách nào tốt hơn.` : '.'}
      </p>
      <div
        className="flex h-2 overflow-hidden rounded-full bg-surface-sunken"
        role="img"
        aria-label={`Tìm ra ở lần ${n(at)} trên ${n(total)} lần thử`}
      >
        <div className="bg-primary" style={{ width: `${String((at / total) * 100)}%` }} />
        <div className="bg-primary-soft" style={{ width: `${String((after / total) * 100)}%` }} />
      </div>
      <p className="text-xs text-ink-subtle">Đậm: tới lúc tìm ra cách tốt nhất · nhạt: thử thêm để chắc không còn cách hơn.</p>
    </div>
  )
}
