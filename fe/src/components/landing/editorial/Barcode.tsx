import type { ReactNode } from 'react'

/** Bề rộng xen kẽ vạch, khe, vạch, khe… */
const BARCODE = '3112213211312213112312112231131221321113122311213212113122131123121122311312213211131223112132121131'
const BARS = [...BARCODE].map(Number).reduce<{ x: number; width: number }[]>(
  (bars, width) => {
    const last = bars.at(-1)
    return [...bars, { x: last ? last.x + last.width : 0, width }]
  },
  [],
)
const BARCODE_WIDTH = BARS.at(-1)!.x + BARS.at(-1)!.width

/** Mã vạch trang trí ở cuối tờ nhãn. Co giãn theo bề ngang của khung. */
export function Barcode({ className }: { className?: string }): ReactNode {
  return (
    <svg className={className} viewBox={`0 0 ${BARCODE_WIDTH} 20`} preserveAspectRatio="none" aria-hidden>
      {BARS.filter((_, i) => i % 2 === 0).map((bar) => (
        <rect key={bar.x} x={bar.x} width={bar.width} height={20} />
      ))}
    </svg>
  )
}
