import type { ReactNode } from 'react'
import { poly, type Faces, type P3 } from './iso'

export function IsoBlock({ at: [x, y, z], size, top, left, right }: Faces & { at: P3; size: P3 }): ReactNode {
  const x1 = x + size[0]
  const y1 = y + size[1]
  const z1 = z + size[2]
  return (
    <g strokeWidth={0.9} stroke="rgba(21,45,53,0.35)" strokeLinejoin="round">
      <polygon points={poly([[x, y1, z], [x1, y1, z], [x1, y1, z1], [x, y1, z1]])} fill={left} />
      <polygon points={poly([[x1, y, z], [x1, y1, z], [x1, y1, z1], [x1, y, z1]])} fill={right} />
      <polygon points={poly([[x, y, z1], [x1, y, z1], [x1, y1, z1], [x, y1, z1]])} fill={top} />
    </g>
  )
}
