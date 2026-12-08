import type { ReactNode } from 'react'
import { ItemBlock } from './Garments'
import { CARTON, onPlane, PAINT_ORDER, poly } from './iso'

const { L, W, H } = CARTON
const FLAP = 60
const EDGE = 'rgba(80,55,25,0.55)'

/** Sóng giấy: các đường đứng rất nhạt trên mặt carton. */
function flutes(width: number): string {
  let d = ''
  for (let u = 9; u < width; u += 9) d += `M${u} 0 V${H} `
  return d
}

/** Sàn và 2 vách sau của thùng. */
export function CartonBack(): ReactNode {
  const mouth = poly([[0, W, H - 3], [0, 0, H - 3], [L, 0, H - 3]])
  return (
    <g fill="none">
      <g stroke={EDGE}>
        <polygon points={poly([[0, 0, 0], [L, 0, 0], [L, W, 0], [0, W, 0]])} fill="#e7d3b6" />
        <polygon points={poly([[0, 0, 0], [0, W, 0], [0, W, H], [0, 0, H]])} fill="#a8834f" />
        <polygon points={poly([[0, 0, 0], [L, 0, 0], [L, 0, H], [0, 0, H]])} fill="#c9a477" />
      </g>
      <g stroke="rgba(80,55,25,0.1)" strokeWidth={1.4}>
        <path d={flutes(L)} transform={onPlane('front', [0, 0, H])} />
        <path d={flutes(W)} transform={onPlane('side', [0, W, H])} />
      </g>
      <polyline points={poly([[0, W / 2, 0], [L, W / 2, 0]])} stroke="rgba(80,55,25,0.35)" strokeWidth={1.6} />
      {/* bề dày miếng bìa ở miệng thùng */}
      <polyline points={mouth} stroke="#ecd9b8" strokeWidth={4} />
      <polyline points={mouth} stroke="rgba(80,55,25,0.5)" strokeWidth={3} strokeDasharray="1.4 3" />
    </g>
  )
}

/** 2 vách trước, trong suốt để thấy cách xếp. */
export function CartonFront(): ReactNode {
  return (
    <g stroke={EDGE}>
      <polygon points={poly([[0, W, 0], [L, W, 0], [L, W, H], [0, W, H]])} fill="rgba(201,164,119,0.14)" strokeDasharray="4 3" />
      <polygon points={poly([[L, 0, 0], [L, W, 0], [L, W, H], [L, 0, H]])} fill="rgba(201,164,119,0.1)" strokeDasharray="4 3" />
      <polyline points={poly([[0, W, H], [L, W, H], [L, 0, H]])} fill="none" strokeWidth={2} />
    </g>
  )
}

/** 2 vách trước khi đã đóng kín: sóng giấy và ký hiệu in trên thùng. */
export function CartonSealedWalls(): ReactNode {
  return (
    <g>
      <g stroke={EDGE}>
        <polygon points={poly([[0, W, 0], [L, W, 0], [L, W, H], [0, W, H]])} fill="#b8925f" />
        <polygon points={poly([[L, 0, 0], [L, W, 0], [L, W, H], [L, 0, H]])} fill="#c9a477" />
      </g>
      <g stroke="rgba(80,55,25,0.1)" strokeWidth={1.4} fill="none">
        <path d={flutes(L)} transform={onPlane('front', [0, W, H])} />
        <path d={flutes(W)} transform={onPlane('side', [L, W, H])} />
      </g>
      <g transform={`${onPlane('side', [L, W, H])} translate(30 98)`}>
        <HandlingMarks />
      </g>
    </g>
  )
}

/** Ba ký hiệu in trên thùng: chiều đặt, tránh ướt, dễ vỡ. Khung 160 × 48. */
export function HandlingMarks(): ReactNode {
  return (
    <g fill="none" stroke="#4d3717" strokeWidth={3.2} strokeLinecap="round" strokeLinejoin="round">
      <path d="M11 36 V8 M4 16 L11 7 L18 16 M31 36 V8 M24 16 L31 7 L38 16 M2 43 H40" />
      <path d="M60 24 C62 12 72 8 80 8 C88 8 98 12 100 24 Z M80 24 V38 C80 45 71 45 71 38 M66 5 l-2 -3 M94 5 l2 -3" />
      <path d="M124 4 H150 C151 18 146 25 137 25 C128 25 123 18 124 4 Z M137 25 V41 M127 43 H147 M139 5 l-4 7 l6 4 l-4 6" />
    </g>
  )
}

/** Hai nắp sau mở ra ngoài. */
function OpenFlaps(): ReactNode {
  return (
    <g stroke={EDGE}>
      <polygon points={poly([[0, 0, H], [0, W, H], [-FLAP, W, H + 45], [-FLAP, 0, H + 45]])} fill="#b8925f" />
      <polygon points={poly([[0, 0, H], [L, 0, H], [L, -FLAP, H + 45], [0, -FLAP, H + 45]])} fill="#d4b083" />
    </g>
  )
}

/** Thùng trống, dùng cho danh sách rỗng. Chữ bên cạnh đã nói đủ nên ẩn với trình đọc màn hình. */
export function EmptyCartonSvg({ className }: { className?: string }): ReactNode {
  return (
    <svg viewBox="-249 -252 567 518" className={className} aria-hidden>
      <CartonBack />
      <OpenFlaps />
      <CartonFront />
    </svg>
  )
}

/** Thùng mở nắp, đồ xếp khít bên trong. */
export function PackedCarton(): ReactNode {
  return (
    <g>
      <CartonBack />
      <OpenFlaps />
      {PAINT_ORDER.map((item) => (
        <ItemBlock key={item.id} item={item} />
      ))}
      <CartonFront />
    </g>
  )
}

/** Hình tĩnh thùng đã xếp, dùng ở trang đăng nhập. */
export function PackedCartonSvg({ className }: { className?: string }): ReactNode {
  return (
    <svg
      viewBox="-249 -252 567 518"
      className={className}
      role="img"
      aria-label="Thùng carton mở nắp, quần áo và hộp giày xếp khít bên trong"
    >
      <PackedCarton />
    </svg>
  )
}
