import type { ReactNode } from 'react'
import type { CpSatCheck, ProofLabel } from '../../types/packing-plan'

const seconds = (ms: number): string => (ms < 1000 ? `${String(ms)} ms` : `${(ms / 1000).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} giây`)

/** Kết luận phần chứng minh bằng lời thường. "Tốt nhất" chỉ khi đã loại hết mọi bộ thùng có thể tốt hơn (optimal_global). */
function proofSentences(proof: ProofLabel | undefined, cpSat: string | undefined, checks: CpSatCheck[], checked: number | undefined): string[] {
  const head =
    proof === 'optimal_global'
      ? 'Đã chứng minh là tốt nhất: mọi bộ thùng có thể cho kết quả tốt hơn đều đã bị loại.'
      : 'Cách đang chọn hợp lệ, nhưng chưa chứng minh được là tốt nhất tuyệt đối — còn bộ thùng chưa loại hết.'
  if (cpSat === 'pending') return [head, 'Máy đang kiểm thêm ở nền (công cụ CP-SAT của Google OR-Tools).']
  if (checks.length === 0) return [head]
  const infeasible = checks.filter((c) => c.status === 'infeasible').length
  const feasible = checks.filter((c) => c.status === 'feasible').length
  const ms = checks.reduce((t, c) => t + c.wallMs, 0)
  const total = checked ?? checks.length
  const result =
    feasible === 0
      ? `cả ${String(infeasible)} bộ đều không xếp vừa hàng`
      : `${String(infeasible)} bộ không xếp vừa, ${String(feasible)} bộ xếp vừa nhưng không hơn cách đang chọn`
  return [head, `Để kiểm, máy dùng công cụ CP-SAT (Google OR-Tools) thử xếp hàng vào ${String(total)} bộ thùng có thể tốt hơn: ${result} (mất ${seconds(ms)}).`]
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
      <div className="space-y-1 text-sm text-ink">
        {proofSentences(proof, cpSat, cpSatChecks, cpSatChecked).map((t) => (
          <p key={t}>{t}</p>
        ))}
      </div>
      {brkga ? (
        <div className="space-y-1 text-xs text-ink-muted">
          <p className="font-semibold text-ink">Thuật toán di truyền BRKGA chạy thế nào</p>
          <ul className="list-disc space-y-0.5 pl-5">
            <li>Mỗi cách xếp được ghi thành một dãy số. Dãy này quyết định món nào đặt trước, mỗi món vào chỗ trống nào, và mở thùng loại nào khi cần thêm kiện.</li>
            <li>Gập đồ không do dãy số mà theo luật cố định: để nguyên trước, hết chỗ mới gập đôi, rồi mới gập tư.</li>
            <li>Mỗi vòng giữ 15% cách tốt nhất, thêm 15% cách ngẫu nhiên, phần còn lại ghép từ các cách tốt. 30 vòng liền không tìm được cách hơn thì dừng.</li>
          </ul>
        </div>
      ) : null}
      {children}
    </div>
  )
}
