import type { ReactNode } from 'react'
import type { CpSatCheck, ProofLabel } from '../../types/packing-plan'

/** Trạng thái theo số thật: OPTIMAL chỉ khi đã loại hết mọi tổ hợp thùng có thể tốt hơn (optimal_global). */
function cpSatLine(proof: ProofLabel | undefined, cpSat: string | undefined, checks: CpSatCheck[], checked: number | undefined): string {
  const head =
    proof === 'optimal_global'
      ? 'OPTIMAL · gap 0% — mọi tổ hợp thùng có thể tốt hơn đều đã bị loại.'
      : 'FEASIBLE — phương án hợp lệ; chưa loại hết mọi tổ hợp có thể tốt hơn.'
  if (cpSat === 'pending') return `${head} CP-SAT đang kiểm nốt ở nền.`
  if (checks.length === 0) return head
  const infeasible = checks.filter((c) => c.status === 'infeasible').length
  const feasible = checks.filter((c) => c.status === 'feasible').length
  const ms = checks.reduce((t, c) => t + c.wallMs, 0)
  return `${head} CP-SAT kiểm ${String(checked ?? checks.length)} tổ hợp (${String(infeasible)} không xếp được, ${String(feasible)} xếp được) trong ${ms.toLocaleString('vi-VN')} ms.`
}

/** AOFP-699 — phần cho người hỏi sâu: trạng thái CP-SAT, BRKGA làm gì, từng bước loại dần. */
export function TechnicalDetails({
  proof,
  cpSat,
  cpSatChecks = [],
  cpSatChecked,
  brkga,
  children,
}: {
  proof: ProofLabel | undefined
  cpSat: string | undefined
  cpSatChecks?: CpSatCheck[]
  cpSatChecked?: number
  brkga: boolean
  children?: ReactNode
}) {
  return (
    <div className="space-y-3">
      <p className="text-sm text-ink">{cpSatLine(proof, cpSat, cpSatChecks, cpSatChecked)}</p>
      {brkga ? (
        <ul className="list-disc space-y-0.5 pl-5 text-xs text-ink-muted">
          <li>
            Mỗi cách xếp BRKGA thử là một dãy số quyết định: thứ tự đặt món, chỗ đặt mỗi món trong vài chỗ tốt nhất, và loại thùng ưu tiên khi phải mở
            kiện mới.
          </li>
          <li>Gập theo luật cố định, không do dãy số: để nguyên trước, hết chỗ mới gập đôi, rồi mới gập tư.</li>
          <li>Mỗi thế hệ giữ 15% cách tốt nhất, thêm 15% cách ngẫu nhiên, còn lại lai từ cách tốt; dừng khi 30 thế hệ liền không hơn.</li>
        </ul>
      ) : null}
      {children}
    </div>
  )
}
