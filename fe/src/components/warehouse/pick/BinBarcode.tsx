import { useRef } from 'react'
import { code39Bars } from '../../../lib/code39'
import { useElementWidth } from '../../../hooks/useElementWidth'

const QUIET = 10

/**
 * AOFP-534 — Code39 thật: súng quét hay camera đọc được ngay trên màn hình. Mỗi vạch hẹp là số px nguyên (2 px,
 * màn điện thoại 1 px), không kéo giãn; nền luôn trắng, vạch luôn đậm kể cả chế độ tối.
 */
export function BinBarcode({ code, matched }: { code: string; matched: boolean }) {
  const box = useRef<HTMLDivElement>(null)
  const width = useElementWidth(box)
  const encoded = code39Bars(code)
  const units = encoded ? encoded.width + QUIET * 2 : 0
  // Lề trắng hai bên được phép lấn vào khoảng đệm của cột.
  const unit = width !== null && width < (units - QUIET * 2) * 2 ? 1 : 2
  return (
    <div ref={box} className="pk-barcode" data-matched={matched || undefined}>
      {encoded ? (
        <svg
          data-small={unit === 1 || undefined}
          width={units * unit}
          height={64}
          viewBox={`0 0 ${String(units)} 40`}
          preserveAspectRatio="none"
          shapeRendering="crispEdges"
          role="img"
          aria-label={`Code39 ${code}`}
        >
          <rect className="pk-barcode-paper" width={units} height={40} />
          {encoded.bars.map((bar) => (
            <rect key={bar.x} x={bar.x + QUIET} width={bar.w} height={40} />
          ))}
        </svg>
      ) : null}
    </div>
  )
}

