import type { ReactNode } from 'react'
import { onPlane, poly, type Item, type P3 } from './iso'
import { IsoBlock } from './IsoBlock'

/* Sáu món của kiện hàng. Mỗi món là một khối, chi tiết được vẽ thẳng lên ba mặt nhìn thấy. */

const SHADE = 'rgba(21,45,53,0.28)'
const LIGHT = 'rgba(255,255,255,0.35)'

type Size = { w: number; h: number }
type Details = { top: (s: Size) => ReactNode; front: (s: Size) => ReactNode; side: (s: Size) => ReactNode }

/** Mép vải xếp lớp ở cạnh món đã gập. */
function folds(layers: number) {
  return function Folds({ w, h }: Size): ReactNode {
    return Array.from({ length: layers - 1 }, (_, i) => {
      const v = (h * (i + 1)) / layers
      const bow = i % 2 ? 2.5 : -2.5
      return (
        <g key={i} fill="none" strokeLinecap="round">
          <path d={`M3 ${v} Q${w / 2} ${v + bow} ${w - 3} ${v}`} stroke={SHADE} strokeWidth={1.8} />
          <path d={`M5 ${v + 2.4} Q${w / 2} ${v + 2.4 + bow} ${w - 5} ${v + 2.4}`} stroke={LIGHT} />
        </g>
      )
    })
  }
}

/** Một hàng mũi đan chữ V. */
function knitRow(v: number, w: number): string {
  let d = ''
  for (let u = 8; u < w - 10; u += 10) d += `M${u} ${v} l5 6 l5 -6 `
  return d
}

const DETAILS: Record<string, Details> = {
  shoe: {
    top: ({ w, h }) => (
      <g fill="none" stroke="rgba(94,58,22,0.55)" strokeWidth={2.4} strokeLinejoin="round">
        <g transform={`translate(${w / 2 - 46} ${h / 2 - 26})`}>
          <path d="M2 36 V16 C2 8 8 4 14 4 L28 18 C38 26 52 28 66 30 C80 32 90 34 90 42 V46 H2 Z" />
          <path d="M2 38 H90 M30 20 l6 -7 M39 25 l6 -7 M48 28 l5 -7" />
        </g>
      </g>
    ),
    front: ({ w }) => (
      <g>
        <rect width={w} height={26} fill="rgba(255,236,208,0.22)" />
        <path d={`M0 26 H${w}`} stroke="rgba(94,58,22,0.6)" strokeWidth={2} />
        <path d={`M0 29 H${w}`} stroke="rgba(94,58,22,0.25)" strokeWidth={3} />
        <circle cx={w / 2} cy={54} r={8} fill="rgba(70,42,14,0.65)" />
      </g>
    ),
    side: ({ w }) => (
      <g>
        <rect width={w} height={26} fill="rgba(255,236,208,0.22)" />
        <path d={`M0 26 H${w}`} stroke="rgba(94,58,22,0.6)" strokeWidth={2} />
        <rect x={w / 2 - 28} y={40} width={56} height={38} rx={2} fill="#f8faf9" />
        <path d={`M${w / 2 - 20} 49 h26 M${w / 2 - 20} 56 h18`} stroke="#7b8f8c" strokeWidth={3} />
        <path d={`M${w / 2 - 20} 67 h40`} stroke="#152d35" strokeWidth={10} strokeDasharray="2 2 4 2 1 2" />
      </g>
    ),
  },
  jeans: {
    top: ({ w, h }) => (
      <g fill="none">
        <rect width={w} height={20} fill="rgba(21,36,58,0.3)" />
        <path d={`M4 4 H${w - 4} M4 16 H${w - 4}`} stroke="#e2a45c" strokeWidth={1.4} strokeDasharray="5 3" />
        <path d={`M22 -1 v24 M${w - 22} -1 v24`} stroke="#3b5873" strokeWidth={6} />
        <path d="M24 52 H76 V92 L50 108 L24 92 Z" fill="rgba(21,36,58,0.16)" stroke="rgba(21,36,58,0.5)" strokeWidth={1.6} />
        <path d="M28 57 H72 V90 L50 103 L28 90 Z" stroke="#e2a45c" strokeWidth={1.4} strokeDasharray="5 3" />
        <path d="M30 72 Q50 84 70 72" stroke="#e2a45c" strokeWidth={1.4} strokeDasharray="5 3" />
        <path d={`M8 24 V${h} M12 24 V${h}`} stroke="#e2a45c" strokeWidth={1.2} strokeDasharray="5 3" opacity={0.8} />
      </g>
    ),
    front: folds(4),
    side: folds(4),
  },
  polo: {
    top: ({ w, h }) => (
      <g fill="none" strokeLinejoin="round" strokeLinecap="round">
        <path d={`M34 4 V${h - 3} M${w - 34} 4 V${h - 3}`} stroke={SHADE} strokeWidth={1.4} />
        <path d={`M4 ${h - 22} H${w - 4} M4 ${h - 13} H${w - 4}`} stroke="#3f7a70" strokeWidth={4} opacity={0.75} />
        <path d="M68 2 L100 30 L132 2 L122 -1 H78 Z" fill="#fff8e8" stroke={SHADE} strokeWidth={1.6} />
        <path d="M100 30 V58" stroke={SHADE} strokeWidth={9} opacity={0.35} />
        <path d="M100 38 v0.1 M100 50 v0.1" stroke="#8a7347" strokeWidth={4.5} />
      </g>
    ),
    front: folds(3),
    side: folds(3),
  },
  tee: {
    top: ({ w, h }) => (
      <g fill="none" strokeLinecap="round">
        <path d={`M32 16 V${h - 4} M${w - 32} 16 V${h - 4}`} stroke={SHADE} strokeWidth={1.2} opacity={0.7} />
        <path d="M70 16 Q100 48 130 16" stroke="#9fb6ad" strokeWidth={6} />
        <g transform={`translate(${w / 2 - 17} ${h / 2 + 2})`} stroke="#3f7a70" strokeWidth={3} strokeLinejoin="round">
          <path d="M2 9 L17 2 L32 9 V26 L17 33 L2 26 Z M2 9 L17 16 L32 9 M17 16 V33" />
        </g>
        {/* túi zip trong suốt */}
        <path d={`M3 8 H${w - 3} M3 12 H${w - 3}`} stroke="#8fbcc4" strokeWidth={1.8} />
        <path d={`M${w - 22} 5 v10`} stroke="#3b7c8a" strokeWidth={6} />
        <path d={`M16 ${h - 10} L74 22 H98 L40 ${h - 10} Z M54 ${h - 10} L112 22 H118 L60 ${h - 10} Z`} fill="#ffffff" opacity={0.6} />
      </g>
    ),
    front: folds(2),
    side: folds(2),
  },
  sweater: {
    top: ({ w, h }) => (
      <g fill="none" strokeLinecap="round" strokeLinejoin="round">
        <path
          d={Array.from({ length: Math.floor((h - 14) / 10) }, (_, i) => knitRow(8 + i * 10, w)).join('')}
          stroke="rgba(255,226,214,0.42)"
          strokeWidth={2}
        />
        <path d="M66 1 Q100 34 134 1" stroke="#97402e" strokeWidth={11} />
        <path d="M66 1 Q100 34 134 1" stroke="rgba(255,226,214,0.5)" strokeWidth={11} strokeDasharray="1.5 5" strokeLinecap="butt" />
      </g>
    ),
    front: ({ w, h }) => (
      <g>
        {folds(3)({ w, h })}
        <path d={`M2 ${h - 8} H${w - 2}`} stroke="rgba(255,226,214,0.3)" strokeWidth={14} strokeDasharray="2 5" />
      </g>
    ),
    side: folds(3),
  },
  jacket: {
    top: ({ w, h }) => (
      <g fill="none" strokeLinejoin="round">
        <path d={`M14 0 H${w - 14} L${w - 22} 28 H22 Z`} fill="#265149" stroke={SHADE} strokeWidth={1.6} />
        <path d={`M${w / 2} 2 V${h}`} stroke="#1d4640" strokeWidth={8} />
        <path d={`M${w / 2} 2 V${h}`} stroke="#d9e4df" strokeWidth={4} strokeDasharray="2 2.4" />
        <path d={`M${w / 2 - 4} 46 h8 v15 h-8 z`} fill="#e2b07a" />
        <path d={`M14 122 l20 34 M${w - 14} 122 l-20 34`} stroke="#1d4640" strokeWidth={4} strokeLinecap="round" />
        <path d={`M4 84 H${w / 2 - 6} M${w / 2 + 6} 84 H${w - 4}`} stroke={LIGHT} strokeWidth={1.6} />
      </g>
    ),
    front: folds(3),
    side: folds(3),
  },
}

/** Khối vải: mép bo mềm thay vì cạnh sắc. */
function SoftBlock({ item, at }: { item: Item; at: P3 }): ReactNode {
  const r = 4
  const [x, y, z] = at.map((n) => n + r) as P3
  const [x1, y1, z1] = at.map((n, i) => n + item.size[i]! - r) as P3
  const face = (points: P3[], color: string): ReactNode => (
    <polygon points={poly(points)} fill={color} stroke={color} strokeWidth={r * 2} strokeLinejoin="round" />
  )
  return (
    <g>
      {face([[x, y1, z], [x1, y1, z], [x1, y1, z1], [x, y1, z1]], item.left)}
      {face([[x1, y, z], [x1, y1, z], [x1, y1, z1], [x1, y, z1]], item.right)}
      {face([[x, y, z1], [x1, y, z1], [x1, y1, z1], [x, y1, z1]], item.top)}
    </g>
  )
}

export function ItemBlock({ item, at = item.at }: { item: Item; at?: P3 }): ReactNode {
  const [x, y, z] = at
  const [dx, dy, dz] = item.size
  const details = DETAILS[item.id]!
  return (
    <g>
      {item.id === 'shoe' ? <IsoBlock {...item} at={at} /> : <SoftBlock item={item} at={at} />}
      <g transform={onPlane('front', [x, y + dy, z + dz])}>{details.front({ w: dx, h: dz })}</g>
      <g transform={onPlane('side', [x + dx, y + dy, z + dz])}>{details.side({ w: dy, h: dz })}</g>
      <g transform={onPlane('floor', [x, y, z + dz])}>{details.top({ w: dx, h: dy })}</g>
    </g>
  )
}

const ICONS: Record<string, string> = {
  shoe: 'M2 18 V8 L6 6 C8 10 11 11 15 12 C19 13 22 13.5 22 16 V18 Z',
  jeans: 'M6 2 H18 L20 22 H14 L12 9 L10 22 H4 Z',
  polo: 'M8 3 L2 7 L4.5 12 L7 10.5 V21 H17 V10.5 L19.5 12 L22 7 L16 3 L12 8 Z',
  tee: 'M8 3 L2 7 L4.5 12 L7 10.5 V21 H17 V10.5 L19.5 12 L22 7 L16 3 Q12 7.5 8 3 Z',
  sweater: 'M8 3 L4 6 L2 18 H6 L7 11 V21 H17 V11 L18 18 H22 L20 6 L16 3 Q12 6 8 3 Z',
  jacket: 'M8 2 L4 6 L2 18 H6 L7 11 V21 H17 V11 L18 18 H22 L20 6 L16 2 L12 5 Z M12 5 V21',
}

/** Hình món hàng thu nhỏ trên điện thoại và trên phiếu, khung 24 × 24. */
export function ItemIcon({ item }: { item: Item }): ReactNode {
  return (
    <path d={ICONS[item.id]} fill={item.top} stroke="rgba(21,45,53,0.6)" strokeWidth={1.2} strokeLinejoin="round" />
  )
}
