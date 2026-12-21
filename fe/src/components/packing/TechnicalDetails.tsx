import type { ReactNode } from 'react'
import type { CpSatCheck, ProofLabel } from '../../types/packing-plan'

const seconds = (ms: number): string => (ms < 1000 ? `${String(ms)} ms` : `${(ms / 1000).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} giây`)

/**
 * Kết luận phần chứng minh bằng lời thường, đúng nghĩa 3 nhãn (BE solver/types.ts):
 * optimal_global = loại hết chỉ bằng phép đo; optimal_in_model = CP-SAT loại hết nhưng theo luật chồng chặt hơn
 * (packer/feasibility.py); heuristic = chưa kiểm xong.
 */
function proofSentences(proof: ProofLabel | undefined, cpSat: string | undefined, checks: CpSatCheck[], checked: number | undefined): string[] {
  const head =
    proof === 'optimal_global'
      ? 'Đã chứng minh là tốt nhất: mọi bộ thùng có thể cho kết quả tốt hơn đều bị loại chỉ bằng phép đo (thể tích, cân, kích thước) — đúng với mọi cách xếp.'
      : proof === 'optimal_in_model'
        ? 'Đã chứng minh là tốt nhất theo luật kiểm của CP-SAT: không bộ thùng nào có thể tốt hơn mà xếp vừa hàng.'
        : cpSat === 'done' && checks.length > 0
          ? 'Chưa chứng minh được là tốt nhất: máy hết thời gian kiểm trước khi xét xong mọi bộ thùng có thể tốt hơn — bấm Tính lại để kiểm lại.'
          : 'Chưa chứng minh được là tốt nhất: còn bộ thùng có thể tốt hơn mà máy chưa kiểm xong.'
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
  return [
    head,
    `Cách kiểm: máy dùng công cụ CP-SAT (Google OR-Tools) thử xếp hàng vào ${String(total)} bộ thùng có thể tốt hơn — ${result} (mất ${seconds(ms)}).`,
    ...(proof === 'optimal_in_model'
      ? [
          'Vì sao không ghi «tuyệt đối»: để kiểm cho nhanh, CP-SAT dùng luật chồng chặt hơn lúc xếp thật một chút (mỗi món chỉ kê trên tối đa 2 món, tính tải đè đủ cả khối). Một cách xếp lỏng hơn luật đó về lý thuyết vẫn có thể vừa, nên kết luận chỉ đúng trong luật kiểm này.',
        ]
      : []),
  ]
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
