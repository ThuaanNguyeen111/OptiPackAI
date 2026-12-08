import type { ReactNode } from 'react'
import { onPlane, poly, project, type Faces, type P3 } from '../iso'
import { IsoBlock } from '../IsoBlock'
import { DOOR, doorQuad, HOUSE } from './world'

/* Phố và nhà. Lớp `s-night` là phần chỉ sáng ban đêm, kịch bản tắt dần khi trời sáng. */

/** Bóng đổ mềm: ba lớp loe dần, rẻ hơn bộ lọc làm mờ. */
export function Shadow({ at: [x, y, z = 0], size: [dx, dy] }: { at: [number, number, number?]; size: [number, number] }): ReactNode {
  return (
    <g fill="rgba(8,24,29,0.1)">
      {[0, 10, 20].map((grow) => (
        <polygon
          key={grow}
          strokeLinejoin="round"
          stroke="rgba(8,24,29,0.05)"
          strokeWidth={8}
          points={poly([
            [x - grow / 3, y - grow / 3, z],
            [x + dx + grow, y - grow / 3, z],
            [x + dx + grow, y + dy + grow, z],
            [x - grow / 3, y + dy + grow, z],
          ])}
        />
      ))}
    </g>
  )
}

/** Trụ đứng: đường tròn trên sàn chiếu đẳng trắc thành elip nằm ngang. */
export function Cylinder({ at, r, h, top, side }: { at: P3; r: number; h: number; top: string; side: string }): ReactNode {
  const { x, y } = project(at)
  const rx = r * 1.2247
  const ry = r * 0.7071
  return (
    <g>
      <path d={`M${x - rx} ${y - h} V${y} A${rx} ${ry} 0 0 0 ${x + rx} ${y} V${y - h} Z`} fill={side} />
      <path
        d={`M${x + rx * 0.35} ${y - h} V${y + ry * 0.93} A${rx} ${ry} 0 0 0 ${x + rx} ${y} V${y - h} Z`}
        fill="rgba(21,45,53,0.16)"
      />
      <ellipse cx={x} cy={y - h} rx={rx} ry={ry} fill={top} />
    </g>
  )
}

function Plant({ at, size = 1 }: { at: P3; size?: number }): ReactNode {
  const { x, y } = project(at)
  return (
    <g>
      <Cylinder at={at} r={17 * size} h={26 * size} top="#6b3a25" side="#c8775a" />
      <g transform={`translate(${x} ${y - 26 * size}) scale(${size})`} fill="none" stroke="#3f7a70" strokeWidth={9} strokeLinecap="round">
        <path d="M0 2 C-4 -20 -20 -30 -30 -32 M0 2 C-2 -26 -8 -44 -12 -54 M0 2 C2 -24 12 -40 20 -50" />
        <path d="M0 2 C6 -14 20 -22 32 -24" stroke="#5f9a86" />
      </g>
    </g>
  )
}

function Tree({ at, size = 1 }: { at: P3; size?: number }): ReactNode {
  const { x, y } = project(at)
  return (
    <g>
      <ellipse cx={x + 8} cy={y + 4} rx={78 * size} ry={42 * size} fill="rgba(8,24,29,0.16)" />
      <Cylinder at={at} r={9 * size} h={96 * size} top="#7d5a38" side="#8e6a45" />
      <g transform={`translate(${x} ${y - 138 * size}) scale(${size})`}>
        <circle cx={-34} cy={22} r={40} fill="#2d6158" />
        <circle cx={36} cy={18} r={44} fill="#2d6158" />
        <circle cx={0} cy={-18} r={54} fill="#3f7a70" />
        <circle cx={-16} cy={-32} r={30} fill="#5a9483" />
        <path d="M14 4 q8 6 16 1 M-34 12 q8 6 16 1 M20 -34 q7 5 13 1" fill="none" stroke="#8fbfa9" strokeWidth={4} strokeLinecap="round" />
      </g>
    </g>
  )
}

function StreetLamp({ x, y }: { x: number; y: number }): ReactNode {
  const head = project([x, y + 70, 292])
  const pool = project([x, y + 80, 0])
  return (
    <g>
      <g className="s-night">
        <ellipse cx={pool.x} cy={pool.y} rx={170} ry={98} fill="#f6d88f" opacity={0.13} />
        <ellipse cx={pool.x} cy={pool.y} rx={104} ry={60} fill="#f6d88f" opacity={0.16} />
      </g>
      <Cylinder at={[x, y, 0]} r={8} h={14} top="#4d6b70" side="#3b565c" />
      <Cylinder at={[x, y, 0]} r={3.5} h={304} top="#4d6b70" side="#3b565c" />
      <IsoBlock at={[x - 3, y, 298]} size={[6, 74, 6]} top="#6a888c" left="#3b565c" right="#4d6b70" />
      <IsoBlock at={[x - 10, y + 48, 290]} size={[20, 38, 9]} top="#6a888c" left="#3b565c" right="#4d6b70" />
      <g className="s-night">
        <circle cx={head.x} cy={head.y} r={34} fill="#f9dfa0" opacity={0.22} />
        <circle cx={head.x} cy={head.y} r={15} fill="#fdeebf" opacity={0.75} />
      </g>
    </g>
  )
}

const FRONT = -230
const DEPTH = 230
const GROUND = 128
const STOREY = 104

const TUBE_HOUSES: { w: number; storeys: number; wall: Faces; awning: string }[] = [
  { w: 170, storeys: 3, wall: { top: '#efe3cc', left: '#e2cfaa', right: '#c5ae84' }, awning: '#c8604a' },
  { w: 150, storeys: 4, wall: { top: '#a9cbbd', left: '#86b0a0', right: '#6b9686' }, awning: '#e2b07a' },
  { w: 190, storeys: 2, wall: { top: '#e9b9a2', left: '#d79a80', right: '#b97d64' }, awning: '#3f7a70' },
  { w: 156, storeys: 4, wall: { top: '#c3d3dc', left: '#9fb5c2', right: '#8299a7' }, awning: '#c8604a' },
  { w: 176, storeys: 3, wall: { top: '#f1ddae', left: '#e3c686', right: '#c4a564' }, awning: '#4a6b89' },
  { w: 150, storeys: 2, wall: { top: '#a9cbbd', left: '#8db8a8', right: '#709c8c' }, awning: '#c8604a' },
  { w: 184, storeys: 4, wall: { top: '#efe3cc', left: '#dfcdab', right: '#c2ab83' }, awning: '#3f7a70' },
]

/** Nhà ống: tầng trệt cửa cuốn và mái hiên, các tầng trên có ban công, trên mái là bồn nước. */
function TubeHouse({ x, index }: { x: number; index: number }): ReactNode {
  const { w, storeys, wall, awning } = TUBE_HOUSES[index]!
  const height = GROUND + storeys * STOREY
  const y = FRONT - DEPTH
  return (
    <g>
      <IsoBlock {...wall} at={[x, y, 0]} size={[w, DEPTH, height]} />
      <IsoBlock {...wall} at={[x - 4, y - 4, height]} size={[w + 8, DEPTH + 8, 14]} />
      <g transform={onPlane('front', [x, FRONT, GROUND])}>
        <rect x={16} y={30} width={w - 32} height={98} fill="#5d7b80" />
        <path d={`M16 40 H${w - 16} M16 52 H${w - 16} M16 64 H${w - 16} M16 76 H${w - 16} M16 88 H${w - 16} M16 100 H${w - 16} M16 112 H${w - 16}`} stroke="#456268" strokeWidth={2} />
      </g>

      {Array.from({ length: storeys }, (_, floor) => {
        const base = GROUND + floor * STOREY
        const lit = (index + floor * 2) % 3 !== 0
        const windowW = w - 76
        return (
          <g key={floor}>
            <g transform={onPlane('front', [x, FRONT, base + STOREY])}>
              <rect x={38} y={18} width={windowW} height={82} fill="#3f626b" stroke="#f8f3e6" strokeWidth={5} />
              {lit ? <rect className="s-night" x={40} y={20} width={windowW - 4} height={78} fill="#f7d488" /> : null}
              <path d={`M${38 + windowW / 2} 18 V100 M38 44 H${38 + windowW}`} stroke="#f8f3e6" strokeWidth={4} />
            </g>
            <IsoBlock at={[x + 22, FRONT, base - 2]} size={[w - 44, 24, 7]} top="#e9e6da" left="#b9bdb0" right="#cfd1c4" />
            {(index + floor) % 2 === 0 ? <Plant at={[x + w - 44, FRONT + 12, base + 5]} size={0.62} /> : null}
            <g transform={onPlane('front', [x + 22, FRONT + 24, base + 37])} fill="none" stroke="#2c464c">
              <path d={`M0 0 H${w - 44}`} strokeWidth={4} />
              <path
                d={Array.from({ length: Math.floor((w - 44) / 12) + 1 }, (_, i) => `M${i * 12 + 1} 0 V32`).join(' ')}
                strokeWidth={1.8}
              />
            </g>
          </g>
        )
      })}

      {/* mái hiên sọc */}
      <g transform={onPlane('front', [x + 6, FRONT + 40, GROUND - 14])}>
        {Array.from({ length: 6 }, (_, i) => (
          <path
            key={i}
            d={`M${(i * (w - 12)) / 6} 0 h${(w - 12) / 6} v13 q${-(w - 12) / 12} 11 ${-(w - 12) / 6} 0 z`}
            fill={i % 2 ? '#f8f3e6' : awning}
          />
        ))}
      </g>
      <polygon
        points={poly([
          [x + 6, FRONT, GROUND + 6],
          [x + w - 6, FRONT, GROUND + 6],
          [x + w - 6, FRONT + 40, GROUND - 14],
          [x + 6, FRONT + 40, GROUND - 14],
        ])}
        fill={awning}
        stroke="rgba(21,45,53,0.25)"
      />

      {/* bồn nước trên mái */}
      <IsoBlock at={[x + 40, y + 70, height + 14]} size={[58, 58, 14]} top="#6a888c" left="#3b565c" right="#4d6b70" />
      <Cylinder at={[x + 69, y + 99, height + 28]} r={25} h={50} top="#eef4f2" side="#b5c6c5" />
    </g>
  )
}

const ROW_START = 900
const ROW = TUBE_HOUSES.map((_, i) => ROW_START + TUBE_HOUSES.slice(0, i).reduce((sum, h) => sum + h.w + 6, 0))

export function Street(): ReactNode {
  return (
    <g className="s-street">
      {/* vỉa hè, bó vỉa, lòng đường */}
      <polygon points={poly([[-1400, -230, 0], [5400, -230, 0], [5400, -70, 0], [-1400, -70, 0]])} fill="rgba(255,255,255,0.1)" />
      <path
        d={Array.from({ length: 57 }, (_, i) => {
          const a = project([-1400 + i * 120, -230, 0])
          const b = project([-1400 + i * 120, -70, 0])
          return `M${a.x.toFixed(1)} ${a.y.toFixed(1)} L${b.x.toFixed(1)} ${b.y.toFixed(1)}`
        }).join(' ')}
        stroke="rgba(8,24,29,0.12)"
        strokeWidth={2}
      />
      <polygon points={poly([[-1400, -70, 0], [5400, -70, 0], [5400, 290, 0], [-1400, 290, 0]])} fill="rgba(8,24,29,0.26)" />
      <polyline points={poly([[-1400, -68, 0], [5400, -68, 0]])} stroke="rgba(248,243,230,0.5)" strokeWidth={5} />
      <polyline points={poly([[-1400, 288, 0], [5400, 288, 0]])} stroke="rgba(248,243,230,0.35)" strokeWidth={5} />
      {/* vạch qua đường trước nhà */}
      {Array.from({ length: 6 }, (_, i) => (
        <polygon
          key={i}
          points={poly([
            [2560, -44 + i * 54, 0],
            [2700, -44 + i * 54, 0],
            [2700, -18 + i * 54, 0],
            [2560, -18 + i * 54, 0],
          ])}
          fill="rgba(248,243,230,0.55)"
        />
      ))}

      {ROW.map((x, i) => (
        <TubeHouse key={x} x={x} index={i} />
      ))}
      {[860, 1250, 1660, 2060].map((x) => (
        <StreetLamp key={x} x={x} y={-160} />
      ))}
      {[1060, 1460, 1870, 2260].map((x, i) => (
        <Tree key={x} at={[x, -140, 0]} size={i % 2 ? 0.9 : 1.05} />
      ))}
      <Tree at={[2560, -330, 0]} size={1.35} />
      <Tree at={[2760, -420, 0]} size={1.1} />
    </g>
  )
}

export function House(): ReactNode {
  const { x, y, length, depth, height } = HOUSE
  const front = y + depth
  return (
    <g className="s-house">
      <Shadow at={[x, y]} size={[length + 10, depth + 10]} />
      <IsoBlock at={[x, y, 0]} size={[length, depth, height]} top="#f4ead8" left="#eddfc4" right="#d2bf99" />
      {/* chân tường */}
      <polygon points={poly([[x, front, 0], [x + length, front, 0], [x + length, front, 54], [x, front, 54]])} fill="#c8775a" />
      <polygon points={poly([[x + length, y, 0], [x + length, front, 0], [x + length, front, 54], [x + length, y, 54]])} fill="#a95f45" />

      {/* mái ngói */}
      <IsoBlock at={[x - 30, y - 30, height]} size={[length + 60, depth + 64, 30]} top="#3f7a70" left="#265149" right="#32665d" />
      <g transform={onPlane('floor', [x - 30, y - 30, height + 30])} fill="none" stroke="rgba(20,60,53,0.45)" strokeWidth={3}>
        <path
          d={Array.from({ length: 11 }, (_, row) => {
            const v = 20 + row * 40
            let d = ''
            for (let u = row % 2 ? 19 : 0; u < length + 22; u += 38) d += `M${u} ${v} q19 18 38 0 `
            return d
          }).join('')}
        />
      </g>

      <g transform={onPlane('front', [x, front, height])}>
        {/* cửa sổ, rèm, bồn hoa */}
        <rect x={424} y={96} width={200} height={170} fill="#f8f3e6" />
        <rect x={436} y={108} width={176} height={146} fill="#7fa9a6" />
        <path d="M436 108 H492 C490 160 474 200 436 214 Z M612 108 H556 C558 160 574 200 612 214 Z" fill="#f4d9b4" />
        <path d="M448 110 C448 150 444 185 438 208 M466 110 C466 150 458 180 446 204 M600 110 C600 150 604 185 610 208 M582 110 C582 150 590 180 602 204" stroke="#d9b98c" strokeWidth={3} fill="none" />
        <path d="M524 108 V254 M436 178 H612" stroke="#f8f3e6" strokeWidth={7} />
        {/* khung cửa */}
        <rect x={DOOR.x - x - 14} y={height - DOOR.height - 14} width={DOOR.width + 28} height={DOOR.height} fill="#f8f3e6" />
      </g>
      <IsoBlock at={[x + 430, front, height - 290]} size={[188, 30, 26]} top="#6b3a25" left="#a95f45" right="#c8775a" />
      <g transform={onPlane('front', [x + 430, front + 16, height - 262])}>
        {[14, 46, 78, 110, 142, 172].map((u, i) => (
          <g key={u}>
            <path d={`M${u} 4 q-8 -14 -4 -24 M${u} 4 q8 -12 8 -20`} stroke="#3f7a70" strokeWidth={5} fill="none" strokeLinecap="round" />
            <circle cx={u - 4} cy={-24} r={9} fill={i % 2 ? '#e2b07a' : '#c8604a'} />
            <circle cx={u - 4} cy={-24} r={3} fill="#f8f3e6" />
          </g>
        ))}
      </g>

      {/* bậc thềm, thảm chùi chân */}
      <IsoBlock at={[x + 60, front, 0]} size={[650, 260, 14]} top="#e3e9e2" left="#a9bab4" right="#bccbc5" />
      <g stroke="rgba(21,45,53,0.14)" strokeWidth={2}>
        {[1, 2, 3, 4].map((i) => (
          <polyline key={i} points={poly([[x + 60 + i * 130, front, 14], [x + 60 + i * 130, front + 260, 14]])} />
        ))}
        <polyline points={poly([[x + 60, front + 130, 14], [x + 710, front + 130, 14]])} />
      </g>

      {/* trong nhà: ánh đèn, sàn gỗ, khung tranh */}
      <polygon points={doorQuad(0, 0, 1, 14, DOOR.height)} fill="#f8d48b" />
      <g transform={onPlane('front', [DOOR.x, front, DOOR.height])}>
        <path d={`M0 ${DOOR.height - 14} V${DOOR.height - 96} L${DOOR.width} ${DOOR.height - 60} V${DOOR.height - 14} Z`} fill="#d99a58" />
        <path d="M128 0 V64" stroke="#8e6a45" strokeWidth={4} />
        <path d="M96 100 L112 62 H144 L160 100 Z" fill="#fff3cf" />
        <circle cx={128} cy={110} r={62} fill="#fff3cf" opacity={0.35} />
        <rect x={150} y={170} width={62} height={78} fill="#f8f3e6" stroke="#b0723b" strokeWidth={6} />
        <path d="M158 238 l18 -30 l14 18 l8 -10 l8 22 z" fill="#5a9483" />
      </g>
      <polygon
        className="s-spill"
        points={poly([
          [DOOR.x, front, 14.5],
          [DOOR.x + DOOR.width, front, 14.5],
          [DOOR.x + DOOR.width + 70, front + 250, 14.5],
          [DOOR.x - 10, front + 250, 14.5],
        ])}
        fill="#fbe0a2"
        opacity={0}
      />
      <polygon
        points={poly([
          [DOOR.x + 26, front + 16, 15],
          [DOOR.x + 214, front + 16, 15],
          [DOOR.x + 214, front + 96, 15],
          [DOOR.x + 26, front + 96, 15],
        ])}
        fill="#b0723b"
        stroke="#7c4e26"
        strokeWidth={5}
        strokeDasharray="5 3"
      />
      <Plant at={[x + length - 30, front + 40, 14]} size={1.5} />

      {/* cánh cửa, kịch bản tính lại toạ độ khi mở */}
      <polygon className="s-door" points={doorQuad(0, 0, 1, 14, DOOR.height)} fill="#32665d" stroke="#1d4640" strokeWidth={3} />
      <polygon className="s-door-panel-top" points={doorQuad(0, 0.16, 0.84, 260, 430)} fill="#3f7a70" stroke="#1d4640" strokeWidth={3} />
      <polygon className="s-door-panel-bottom" points={doorQuad(0, 0.16, 0.84, 54, 210)} fill="#3f7a70" stroke="#1d4640" strokeWidth={3} />
      <polygon className="s-door-knob" points={doorQuad(0, 0.88, 0.94, 222, 250)} fill="#f3d9a4" />
    </g>
  )
}
