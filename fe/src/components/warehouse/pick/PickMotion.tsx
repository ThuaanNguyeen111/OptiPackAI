import type { CSSProperties, ReactNode } from 'react'

/** Một lượt vừa lấy xong. Có lượt thì ô mới chuyển động; mở trang, tải lại, đổi nhóm đều không có. */
export type PickedRun = {
  id: number
  /** Ô vừa lấy và ô tới tiếp (rỗng khi đã hết món). */
  bin: string
  next: string
  /** Chữ trên ô ngay trước khi lấy, ví dụ "Lấy 1". */
  text: string
  /** Phần còn phải lấy ở chính ô này, từ 0 tới dưới 1. */
  left: number
  /** Lượt trước chưa hết giờ giữ mà lượt này đã tới cùng ô: không chạy lại từ đầu. */
  chain: boolean
}
export type Rect = { x: number; y: number; w: number; h: number }

/**
 * Lớp chuyển động nằm trên cùng hình kệ, vẽ lại đúng tấm nâu vừa bị thay rồi cho mức hàng hạ xuống. Trạng thái
 * thật đã nằm bên dưới, nên tắt animation thì lớp này trong suốt. Nơi gọi đặt `key` theo lượt: mỗi lượt chạy một lần.
 */
export function PickMotion({ run, at, to, text, children }: { run: PickedRun; at: Rect; to: Rect | null; text: boolean; children: ReactNode }) {
  return (
    <g className="pk-motion" aria-hidden>
      {to ? <rect className="pk-motion-next" x={to.x + 1} y={to.y + 1} width={to.w - 2} height={to.h - 2} rx={3} /> : null}
      <Level rect={at} rx={3} left={run.left}>
        {text ? (
          <text x={at.x + at.w / 2 - 0.5} y={at.y + at.h / 2 + 0.5} dominantBaseline="central" textAnchor="middle">
            {run.text}
          </text>
        ) : null}
      </Level>
      {run.left > 0 ? children : null}
    </g>
  )
}

/** Mức hàng hạ xuống còn chữ đứng yên: khung cắt đi xuống, nội dung bên trong đi lên đúng bấy nhiêu. */
export function Level({ rect: r, rx, left, children }: { rect: Rect; rx: number; left: number; children: ReactNode }) {
  const box = { x: r.x, y: r.y, width: r.w, height: r.h }
  const clip = { ...box, viewBox: `${String(r.x)} ${String(r.y)} ${String(r.w)} ${String(r.h)}`, overflow: 'hidden' }
  const fall = r.h * (1 - left)
  return (
    <svg {...clip} data-left={left > 0 || undefined} style={{ '--fall': `${String(fall)}px`, '--rise': `${String(-fall)}px` } as CSSProperties}>
      <g className="pk-motion-level">
        <svg {...clip}>
          <g className="pk-motion-hold">
            <rect {...box} rx={rx} />
            {children}
          </g>
        </svg>
        <rect className="pk-motion-top" {...box} height={2.5} />
      </g>
    </svg>
  )
}
