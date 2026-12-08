import { memo, type CSSProperties, type ReactNode } from 'react'
import { ItemBlock, ItemIcon } from '../Garments'
import { CARTON, ITEMS, onPlane, PAINT_ORDER, poly, project, type Faces, type P3 } from '../iso'
import { IsoBlock } from '../IsoBlock'
import { CartonBack, CartonFront, CartonSealedWalls } from '../PackedCartonIllustration'
import { Cylinder, House, Shadow, Street } from './Street'
import {
  findItem,
  flapPoints,
  LABEL,
  LANE,
  PHONE,
  RACK,
  SHELF,
  shelfPosition,
  SLIP_SIZE,
  SLIPS,
  tapePoints,
  TRUCK,
  TWINE,
} from './world'

/* Chỉ vẽ. Lớp `s-*` là móc cho story-timeline.ts, không dùng để tạo kiểu. */

const { L, W } = CARTON
const INK = '#152d35'
const KRAFT_EDGE = 'rgba(80,55,25,0.55)'
const STEEL: Faces = { top: '#8fb0a8', left: '#5c7f79', right: '#6f938c' }
const DARK_STEEL: Faces = { top: '#6a888c', left: '#3b565c', right: '#4d6b70' }
const WOOD: Faces = { top: '#b98a5b', left: '#8a6038', right: '#a07245' }
const CAB: Faces = { top: '#e08a6f', left: '#c8604a', right: '#b14f3b' }
const CHASSIS: Faces = { top: '#b9cdc8', left: '#7f9d98', right: '#94b0ab' }

/* ——— 1. Bàn đêm của khách ——— */

function PhonePage({ id, items }: { id: 'a' | 'b'; items: string[] }): ReactNode {
  return (
    <g className={`s-page-${id}`}>
      <rect width={134} height={270} fill="#f8faf9" />
      <path d="M18 30 l-6 6 l6 6" fill="none" stroke={INK} strokeWidth={2.6} strokeLinecap="round" />
      <rect x={30} y={32} width={52} height={8} rx={3} fill={INK} />
      <path d="M104 29 h4 l4 12 h12 l3 -9 h-17" fill="none" stroke={INK} strokeWidth={2.2} strokeLinejoin="round" />
      {items.map((item, i) => (
        <g key={item} transform={`translate(10 ${54 + i * 52})`}>
          <rect width={44} height={44} rx={6} fill="#e3eee8" />
          <g transform="translate(7 7) scale(1.25)">
            <ItemIcon item={findItem(item)} />
          </g>
          <rect x={53} y={7} width={56} height={6} rx={2} fill="#7b8f8c" />
          <rect x={53} y={18} width={38} height={5} rx={2} fill="#c3d0cc" />
          <rect x={53} y={31} width={26} height={7} rx={2} fill="#c8604a" />
        </g>
      ))}
      <path d="M10 212 H124" stroke="#dbe5df" strokeWidth={2} />
      <g className={`s-press-${id}`}>
        <rect x={10} y={222} width={114} height={36} rx={8} fill={INK} />
        <text x={67} y={245} textAnchor="middle" fill="#ffffff" fontSize={15} fontWeight={600}>
          Đặt hàng
        </text>
      </g>
      <g className={`s-done-${id}`} opacity={0}>
        <rect x={10} y={222} width={114} height={36} rx={8} fill="#3f7a70" />
        <path d="M56 240 l8 8 l16 -17" fill="none" stroke="#ffffff" strokeWidth={4} strokeLinecap="round" strokeLinejoin="round" />
      </g>
    </g>
  )
}

/** Vật có mặt trước bo góc: xếp nhiều lát mỏng theo phương y. */
function RoundedSlab({ at, size, r, edge, face }: { at: P3; size: P3; r: number; edge: string; face: string }): ReactNode {
  const [x, y, z] = at
  const [dx, dy, dz] = size
  const slices = 6
  return (
    <g>
      {Array.from({ length: slices + 1 }, (_, i) => (
        <rect
          key={i}
          transform={onPlane('front', [x, y + (dy * i) / slices, z + dz])}
          width={dx}
          height={dz}
          rx={r}
          fill={i === slices ? face : edge}
        />
      ))}
    </g>
  )
}

function Desk(): ReactNode {
  const [x, y] = PHONE.at
  const lamp: P3 = [x - 52, y - 46, 0]
  const bulb = project([x - 42, y + 40, 236])
  const mug = project([x + 8, y + 130, 0])
  return (
    <g className="s-phone">
      <g className="s-desk">
        <polygon points={poly([[x - 84, y - 90, -60], [x + 226, y - 90, -60], [x + 226, y + 206, -60], [x - 84, y + 206, -60]])} fill="rgba(8,24,29,0.28)" />
        <IsoBlock {...WOOD} at={[x - 100, y - 100, -20]} size={[290, 280, 20]} />
        <g transform={onPlane('floor', [x - 100, y - 100, 0])} fill="none" stroke="rgba(90,56,24,0.35)" strokeWidth={2}>
          <path d="M0 62 Q140 50 290 64 M0 126 Q90 138 290 120 M0 190 Q170 178 290 192 M0 242 Q110 252 290 240" />
          <path d="M196 158 q14 -8 28 0 q-14 8 -28 0" />
        </g>
        {/* vùng sáng của đèn bàn */}
        <g transform={onPlane('floor', [x - 100, y - 100, 0])}>
          <ellipse cx={84} cy={140} rx={82} ry={124} fill="#f9dfa0" opacity={0.2} />
          <ellipse cx={76} cy={140} rx={52} ry={82} fill="#f9dfa0" opacity={0.24} />
        </g>
        <Cylinder at={lamp} r={34} h={8} top="#e08a6f" side="#b14f3b" />
        <path
          d={`M${project([lamp[0], lamp[1], 8]).x} ${project([lamp[0], lamp[1], 8]).y} L${project([lamp[0] - 26, lamp[1] - 10, 150]).x} ${project([lamp[0] - 26, lamp[1] - 10, 150]).y} L${bulb.x - 4} ${bulb.y - 22}`}
          fill="none"
          stroke="#c8604a"
          strokeWidth={7}
          strokeLinejoin="round"
          strokeLinecap="round"
        />
        <circle cx={bulb.x} cy={bulb.y + 4} r={84} fill="#f9dfa0" opacity={0.08} />
        <circle cx={bulb.x} cy={bulb.y + 4} r={48} fill="#f9dfa0" opacity={0.16} />
        <ellipse cx={bulb.x} cy={bulb.y + 8} rx={34} ry={13} fill="#fff3cf" />
        <path d={`M${bulb.x - 36} ${bulb.y + 8} C${bulb.x - 34} ${bulb.y - 34} ${bulb.x + 34} ${bulb.y - 34} ${bulb.x + 36} ${bulb.y + 8} A36 13 0 0 0 ${bulb.x - 36} ${bulb.y + 8} Z`} fill="#c8604a" />
      </g>

      {/* điện thoại trên đế */}
      <Shadow at={[x - 6, y - 8]} size={[PHONE.size[0] + 14, 46]} />
      <IsoBlock {...DARK_STEEL} at={[x + 30, y - 22, 0]} size={[90, 62, 8]} />
      <RoundedSlab at={PHONE.at} size={PHONE.size} r={18} edge="#3a5a64" face="#0c1c22" />
      <g transform={onPlane('front', [x + 8, y + PHONE.size[1], PHONE.size[2] - 10])}>
        <clipPath id="story-phone-screen">
          <rect width={134} height={270} rx={12} />
        </clipPath>
        <g clipPath="url(#story-phone-screen)">
          <PhonePage id="b" items={SLIPS[1]!.items} />
          <PhonePage id="a" items={SLIPS[0]!.items} />
          <path d="M12 13 h16 M104 13 h18" stroke={INK} strokeWidth={4} strokeLinecap="round" />
          <rect x={50} y={7} width={34} height={11} rx={5.5} fill="#0c1c22" />
          <path d="M70 0 L134 0 V150 Z" fill="#ffffff" opacity={0.1} />
        </g>
      </g>

      {/* ly cà phê */}
      <g className="s-desk">
        <Shadow at={[x - 16, y + 106]} size={[50, 50]} />
        <Cylinder at={[x + 8, y + 130, 0]} r={34} h={5} top="#eef4f2" side="#b5c6c5" />
        <path d={`M${mug.x + 26} ${mug.y - 40} q26 2 20 20 q-6 14 -24 8`} fill="none" stroke="#dbe5df" strokeWidth={7} />
        <Cylinder at={[x + 8, y + 130, 5]} r={22} h={44} top="#f8faf9" side="#dbe5df" />
        <ellipse cx={mug.x} cy={mug.y - 48} rx={22} ry={12} fill="#5b3a22" />
        <g fill="none" stroke="#ffffff" strokeWidth={4} strokeLinecap="round" opacity={0.5}>
          <path className="s-steam" d={`M${mug.x - 8} ${mug.y - 58} q-10 -16 0 -30 t0 -32`} pathLength={1000} strokeDasharray="520 1000" strokeDashoffset={520} />
          <path className="s-steam" d={`M${mug.x + 8} ${mug.y - 60} q10 -16 0 -30 t0 -28`} pathLength={1000} strokeDasharray="520 1000" strokeDashoffset={520} />
        </g>
      </g>
    </g>
  )
}

/* ——— 2. Phiếu đặt hàng ——— */

function Clipboard(): ReactNode {
  return (
    <g className="s-clipboard">
      <g className="s-board">
        <Shadow at={[-1916, -16]} size={[204, 252]} />
        <IsoBlock at={[-1916, -16, 0]} size={[204, 252, 6]} top="#b98a5b" left="#8a6038" right="#a07245" />
      </g>
      {SLIPS.map((slip) => (
        <g key={slip.id} className={`s-slip-${slip.id}`}>
          <IsoBlock at={slip.at} size={SLIP_SIZE} top="#f8faf9" left="#c9d6cf" right="#dbe5df" />
          <g transform={onPlane('floor', [slip.at[0], slip.at[1], slip.at[2] + SLIP_SIZE[2]])}>
            <path d="M7 4 V101" stroke="#9fb3b0" strokeWidth={4} strokeDasharray="0.1 9" strokeLinecap="round" />
            {slip.items.map((item, i) => (
              <g key={item} transform={`translate(17 ${8 + i * 31})`}>
                <rect width={26} height={26} rx={4} fill="#e3eee8" />
                <g transform="translate(2.5 2.5) scale(0.88)">
                  <ItemIcon item={findItem(item)} />
                </g>
                <rect x={35} y={5} width={62} height={6} rx={2} fill="#7b8f8c" />
                <rect x={35} y={16} width={40} height={5} rx={2} fill="#c3d0cc" />
                <rect x={113} y={2} width={22} height={22} rx={4} fill="none" stroke="#9fb3b0" strokeWidth={2.4} />
                {i < 2 ? <path d="M0 28.5 H140" stroke="#e3eae7" strokeWidth={1.6} /> : null}
                <path
                  className={`s-tick-${item}`}
                  d="M117 13 l7 7 l15 -19"
                  pathLength={1000}
                  strokeDasharray="1000 1000"
                  strokeDashoffset={1000}
                  fill="none"
                  stroke="#2f7a5b"
                  strokeWidth={5}
                  strokeLinejoin="round"
                />
              </g>
            ))}
          </g>
        </g>
      ))}
      <g className="s-board">
        <IsoBlock {...STEEL} at={[-1926, 70, 6]} size={[26, 80, 9]} />
        <IsoBlock {...DARK_STEEL} at={[-1920, 92, 15]} size={[12, 36, 8]} />
      </g>
    </g>
  )
}

/* ——— 3. Kệ hàng ——— */

const RACK_CARTONS: { tier: number; x: number; size: P3 }[] = [
  { tier: 0, x: 372, size: [160, 190, 88] },
  { tier: 1, x: 372, size: [80, 190, 62] },
  { tier: 1, x: 464, size: [76, 190, 84] },
  { tier: 2, x: 462, size: [80, 190, 56] },
]

function StockCarton({ at, size }: { at: P3; size: P3 }): ReactNode {
  const [dx, dy, dz] = size
  return (
    <g>
      <IsoBlock at={at} size={size} top="#a98b64" left="#7d6242" right="#927551" />
      <polygon
        points={poly([
          [at[0] + dx / 2 - 8, at[1], at[2] + dz],
          [at[0] + dx / 2 + 8, at[1], at[2] + dz],
          [at[0] + dx / 2 + 8, at[1] + dy, at[2] + dz],
          [at[0] + dx / 2 - 8, at[1] + dy, at[2] + dz],
        ])}
        fill="rgba(255,255,255,0.28)"
      />
      <g transform={onPlane('front', [at[0], at[1] + dy, at[2] + dz])}>
        <rect x={dx / 2 - 8} width={16} height={18} fill="rgba(255,255,255,0.28)" />
        <rect x={12} y={dz - 30} width={30} height={20} fill="#f1ece0" />
        <path d={`M16 ${dz - 20} h22`} stroke={INK} strokeWidth={9} strokeDasharray="2 2 3 1.5" />
      </g>
    </g>
  )
}

function Post({ x, y }: { x: number; y: number }): ReactNode {
  return (
    <g>
      <IsoBlock {...STEEL} at={[x, y, 0]} size={[11, 11, 392]} />
      <path
        transform={onPlane('front', [x, y + 11, 392])}
        d="M5.5 12 V384"
        stroke="#2c4a4a"
        strokeWidth={4}
        strokeDasharray="0.1 14"
        strokeLinecap="round"
      />
    </g>
  )
}

/** Cạnh trước của một tầng kệ: thanh đỡ và tem vị trí. */
function ShelfEdge({ z }: { z: number }): ReactNode {
  return (
    <g transform={onPlane('front', [RACK.x, RACK.y + RACK.depth, z])}>
      <rect width={RACK.length} height={15} fill="#c9733f" />
      <path d={`M0 15 H${RACK.length}`} stroke="rgba(80,36,14,0.5)" strokeWidth={2} />
      {[96, 276, 440].map((u) => (
        <g key={u} transform={`translate(${u} 1.5)`}>
          <rect width={44} height={12} rx={1.5} fill="#f8faf9" />
          <path d="M4 6 h20" stroke={INK} strokeWidth={7} strokeDasharray="1.5 1.5 3 1.5" />
          <path d="M29 6 h11" stroke="#7b8f8c" strokeWidth={4} />
        </g>
      ))}
    </g>
  )
}

export function Rack(): ReactNode {
  const { x, y, length, depth } = RACK
  return (
    <g className="s-rack">
      {/* vạch sơn trên sàn quanh kệ */}
      <polygon
        points={poly([[x - 40, y - 40, 0], [x + length + 40, y - 40, 0], [x + length + 40, y + depth + 48, 0], [x - 40, y + depth + 48, 0]])}
        fill="none"
        stroke="#e2b07a"
        strokeWidth={7}
        opacity={0.55}
      />
      <Shadow at={[x, y]} size={[length + 14, depth + 14]} />
      <Post x={x} y={y} />
      <Post x={x + length - 11} y={y} />
      <path
        d={`M${project([x, y, 14]).x} ${project([x, y, 14]).y} L${project([x, y + depth, 150]).x} ${project([x, y + depth, 150]).y} M${project([x, y, 270]).x} ${project([x, y, 270]).y} L${project([x, y + depth, 150]).x} ${project([x, y + depth, 150]).y}`}
        stroke="#5c7f79"
        strokeWidth={4}
      />
      {RACK.tiers.map((z, tier) => (
        <g key={z}>
          <IsoBlock {...STEEL} at={[x, y, z - 9]} size={[length, depth, 9]} />
          <g transform={onPlane('floor', [x, y, z])} stroke="rgba(44,74,74,0.28)" strokeWidth={2}>
            <path d={Array.from({ length: 13 }, (_, i) => `M${(i + 1) * 40} 0 V${depth}`).join(' ')} />
          </g>
          <ShelfEdge z={z} />
          {ITEMS.filter((item) => SHELF[item.id]!.tier === tier)
            .sort((a, b) => SHELF[a.id]!.x - SHELF[b.id]!.x)
            .map((item) => (
              <g key={item.id} className={`s-stock-${item.id}`}>
                <ItemBlock item={item} at={shelfPosition(item)} />
              </g>
            ))}
          {RACK_CARTONS.filter((f) => f.tier === tier).map((f) => (
            <StockCarton key={f.x} at={[x + f.x, y + 30, z]} size={f.size} />
          ))}
        </g>
      ))}
      {/* cột trước, vẽ sau hàng trên kệ */}
      <Post x={x} y={y + depth - 11} />
      <Post x={x + length - 11} y={y + depth - 11} />
    </g>
  )
}

/** Gạch nền trong kho, rất nhạt. */
function WarehouseFloor(): ReactNode {
  const line = (a: P3, b: P3): string => {
    const p = project(a)
    const q = project(b)
    return `M${p.x.toFixed(0)} ${p.y.toFixed(0)} L${q.x.toFixed(0)} ${q.y.toFixed(0)}`
  }
  const along = Array.from({ length: 13 }, (_, i) => line([-2400, -900 + i * 160, 0], [1400, -900 + i * 160, 0]))
  const across = Array.from({ length: 24 }, (_, i) => line([-2400 + i * 160, -900, 0], [-2400 + i * 160, 1020, 0]))
  return <path className="s-floor" d={[...along, ...across].join(' ')} stroke="rgba(212,236,221,0.07)" strokeWidth={3} opacity={0} />
}

/* ——— 4–5. Bàn đóng gói ——— */

function PackingStation(): ReactNode {
  const roll: P3 = [400, 96, -18]
  const center = project([roll[0], roll[1], roll[2] + 34])
  return (
    <g className="s-station">
      <Shadow at={[-34, -34, -18]} size={[368, 288]} />
      <IsoBlock {...STEEL} at={[-30, -30, -18]} size={[360, 280, 18]} />
      <g transform={onPlane('front', [-30, 250, 0])}>
        <path d="M0 9 H360" stroke="#c9733f" strokeWidth={5} />
      </g>
      {/* màn hình cân */}
      <IsoBlock {...DARK_STEEL} at={[-118, 176, -18]} size={[84, 34, 74]} />
      <g transform={onPlane('front', [-118, 210, 56])}>
        <rect x={9} y={9} width={66} height={36} rx={4} fill="#0c1c22" />
        <path d="M18 27 h10 m5 0 h10 m5 0 h10" stroke="#5c7f79" strokeWidth={4} />
        <g className="s-weight-ok" opacity={0}>
          <rect x={9} y={9} width={66} height={36} rx={4} fill="#2f7a5b" />
          <path d="M30 27 l8 8 l17 -17" fill="none" stroke="#ffffff" strokeWidth={5} strokeLinecap="round" strokeLinejoin="round" />
        </g>
        <path d="M18 58 h8 m6 0 h8 m6 0 h8" stroke="#8fb0a8" strokeWidth={6} strokeLinecap="round" />
      </g>
      {/* cuộn băng keo */}
      <Shadow at={[roll[0] - 34, roll[1] - 34, roll[2]]} size={[70, 70]} />
      <Cylinder at={roll} r={38} h={34} top="#e6c99c" side="#cda873" />
      <ellipse cx={center.x} cy={center.y} rx={40} ry={23} fill="none" stroke="rgba(94,58,22,0.3)" strokeWidth={1.6} />
      <ellipse cx={center.x} cy={center.y} rx={28} ry={16} fill="#f1e3c6" />
      <ellipse cx={center.x} cy={center.y} rx={23} ry={13} fill="#5b4a32" />
    </g>
  )
}

const FLAP_STYLE = { stroke: KRAFT_EDGE, strokeWidth: 1.8, strokeLinejoin: 'round' } as const

function Carton(): ReactNode {
  return (
    <g className="s-carton">
      <g className="s-bob">
        <CartonBack />
        <g className="s-flaps-open" {...FLAP_STYLE}>
          <polygon className="s-flap-left" points={flapPoints('left', 143)} fill="#b8925f" />
          <polygon className="s-flap-back" points={flapPoints('back', 143)} fill="#d4b083" />
        </g>

        {PAINT_ORDER.map((item) => (
          <g key={item.id} className={`s-item-${item.id}`}>
            <polygon className="st-hit" points={silhouette(item.at, item.size)} fill="transparent" />
            <g className="ed-drop" style={{ '--i': ITEMS.indexOf(item) } as CSSProperties}>
              <ItemBlock item={item} />
              <ScanBeam id={item.id} />
            </g>
          </g>
        ))}

        <CartonFront />
        <g className="s-walls" opacity={0}>
          <CartonSealedWalls />
        </g>
        <g className="s-flaps-closing" {...FLAP_STYLE} opacity={0}>
          <polygon className="s-flap-left" points={flapPoints('left', 143)} fill="#c9a477" />
          <polygon className="s-flap-right" points={flapPoints('right', 200)} fill="#c9a477" />
          <polygon className="s-flap-back" points={flapPoints('back', 143)} fill="#d4b083" />
          <polygon className="s-flap-front" points={flapPoints('front', 200)} fill="#d9b78b" />
        </g>
        <polygon className="s-tape" points={tapePoints(0)} fill="rgba(255,248,232,0.62)" />
        <ParcelLabel />
      </g>
    </g>
  )
}

/** Đường bao của khối, làm vùng rê chuột đứng yên khi món nhấc lên. */
function silhouette([x, y, z]: P3, [dx, dy, dz]: P3): string {
  return poly([
    [x, y, z + dz],
    [x + dx, y, z + dz],
    [x + dx, y, z],
    [x + dx, y + dy, z],
    [x, y + dy, z],
    [x, y + dy, z + dz],
  ])
}

/** Tia quét mã: vạch sáng kéo theo hai vệt mờ trên mặt trước của món. */
function ScanBeam({ id }: { id: string }): ReactNode {
  const { at, size } = findItem(id)
  return (
    <g className={`s-scan-${id}`} opacity={0}>
      <g transform={onPlane('front', [at[0], at[1] + size[1], at[2] + size[2]])} fill="#ff6b52">
        <rect width={26} height={size[2]} opacity={0.25} />
        <rect x={12} width={14} height={size[2]} opacity={0.35} />
        <rect x={22} y={-8} width={4} height={size[2] + 16} fill="#fff1ec" />
      </g>
    </g>
  )
}

/** Mã vạch: [vị trí, bề rộng]. */
const BARS = [
  [12, 4], [19, 2], [25, 2], [30, 5], [38, 3], [45, 2], [50, 6], [60, 2], [65, 3],
  [72, 4], [80, 2], [85, 5], [94, 2], [99, 3],
]

function ParcelLabel({ shown = false }: { shown?: boolean }): ReactNode {
  const { x0, z0, x1, z1 } = LABEL
  return (
    <g className="s-label" opacity={shown ? 1 : 0}>
      <polygon points={poly([[x0, W, z0], [x1, W, z0], [x1, W, z1], [x0, W, z1]])} fill="#f8faf9" />
      <g className="s-label-print" transform={onPlane('front', [x0, W, z1])} fill={INK}>
        <path d="M5 5 H149 V105 H5 Z M5 30 H149 M5 58 H149 M108 58 V105" fill="none" stroke={INK} strokeWidth={1.6} />
        <path d="M12 12 L20 8.5 L28 12 V21 L20 25 L12 21 Z M12 12 L20 16 L28 12 M20 16 V25" fill="none" stroke={INK} strokeWidth={1.8} strokeLinejoin="round" />
        <rect x={35} y={13} width={48} height={8} />
        <rect x={122} y={10} width={20} height={14} rx={2} />
        <rect x={12} y={36} width={72} height={6} />
        <rect x={12} y={47} width={110} height={4} fill="#9fb3b0" />
        {BARS.map(([x, width]) => (
          <rect key={x} x={x} y={65} width={width} height={33} />
        ))}
        <path d="M116 66 h10 v10 h-10 z M132 66 h10 v10 h-10 z M116 86 h10 v10 h-10 z" fill="none" stroke={INK} strokeWidth={3} />
        <path d="M131 86 h5 v5 h-5 z M138 92 h5 v5 h-5 z M119.5 69.500 h3 v3 h-3 z M135.500 69.500 h3 v3 h-3 z M119.500 89.500 h3 v3 h-3 z" />
      </g>
    </g>
  )
}

/** Thùng đã dán kín và có nhãn, dùng ở Tổng quan. */
export function SealedCarton(): ReactNode {
  return (
    <g>
      <CartonSealedWalls />
      <g {...FLAP_STYLE}>
        <polygon points={flapPoints('back', 0)} fill="#d4b083" />
        <polygon points={flapPoints('front', 0)} fill="#d9b78b" />
      </g>
      <polygon points={tapePoints(2)} fill="rgba(255,248,232,0.62)" />
      <ParcelLabel shown />
    </g>
  )
}

/* ——— 6. Xe giao hàng ——— */

function Wheel({ at }: { at: P3 }): ReactNode {
  return (
    <g transform={onPlane('front', at)}>
      <path d="M-52 6 A52 52 0 0 1 52 6 Z" fill="#1b3038" />
      <g className="s-wheel">
        <circle r={40} fill="#10222a" />
        <circle r={33} fill="none" stroke="#2c464c" strokeWidth={3} strokeDasharray="9 5" />
        <circle r={23} fill="#c9d8d4" />
        <circle r={8} fill="#5c7f79" />
        <circle r={15.5} fill="none" stroke="#5c7f79" strokeWidth={5} strokeDasharray="0.1 19.4" strokeLinecap="round" />
      </g>
    </g>
  )
}

export function TruckBed(): ReactNode {
  const x = TRUCK.x
  return (
    <g className="s-truck">
      <Shadow at={[x - 6, -14]} size={[590, 252]} />
      {/* đèn pha hắt xuống đường */}
      <g className="s-night" fill="#f9dfa0">
        <polygon points={poly([[x + 590, 0, 0], [x + 1040, -90, 0], [x + 1040, 310, 0], [x + 590, 220, 0]])} opacity={0.1} />
        <polygon points={poly([[x + 590, 10, 0], [x + 860, -20, 0], [x + 860, 240, 0], [x + 590, 210, 0]])} opacity={0.14} />
      </g>
      <g className="s-bob">
        <IsoBlock {...DARK_STEEL} at={[x + 14, 10, 28]} size={[560, 200, 14]} />
        <IsoBlock {...CHASSIS} at={[x, -14, 42]} size={[410, 248, TRUCK.deck - 42]} />
        <g transform={onPlane('floor', [x, -14, TRUCK.deck])} stroke="rgba(44,74,74,0.35)" strokeWidth={2}>
          <path d="M0 41 H410 M0 83 H410 M0 124 H410 M0 165 H410 M0 207 H410" />
        </g>
        <g transform={onPlane('front', [x, 234, TRUCK.deck])}>
          <path d="M6 28 H404" stroke="#c8604a" strokeWidth={7} strokeDasharray="24 14" />
          <rect x={5} y={8} width={12} height={12} rx={2} fill="#c8604a" />
        </g>
      </g>
      <Wheel at={[x + 96, 234, 40]} />
    </g>
  )
}

export function TruckCab(): ReactNode {
  const x = TRUCK.x + 410
  return (
    <g className="s-truck">
      <g className="s-bob">
        <IsoBlock {...CAB} at={[x, -14, 34]} size={[170, 248, 236]} />
        <IsoBlock at={[x + 16, 6, 270]} size={[120, 208, 12]} top="#f0a68e" left="#c8604a" right="#b14f3b" />
        {/* cửa bên, kính, tay nắm, biểu tượng thùng */}
        <g transform={onPlane('front', [x, 234, 270])}>
          <path d="M24 16 H150 V222 H24 Z" fill="none" stroke="rgba(80,24,14,0.45)" strokeWidth={2.4} />
          <path d="M34 26 H140 V108 H34 Z" fill="#cfe6e4" stroke="#7c2f20" strokeWidth={4} strokeLinejoin="round" />
          <path d="M48 106 L92 28 H116 L72 106 Z" fill="#ffffff" opacity={0.4} />
          <path d="M34 130 h22" stroke="#f8f3e6" strokeWidth={7} strokeLinecap="round" />
          <g transform="translate(72 136)" fill="none" stroke="#f8f3e6" strokeWidth={4.5} strokeLinejoin="round">
            <path d="M0 12 L22 0 L44 12 V38 L22 50 L0 38 Z M0 12 L22 24 L44 12 M22 24 V50" />
          </g>
        </g>
        {/* mặt trước: kính lái, gạt nước, lưới tản nhiệt, đèn, cản */}
        <g transform={onPlane('side', [x + 170, 234, 270])}>
          <path d="M14 18 H234 V112 H14 Z" fill="#cfe6e4" stroke="#7c2f20" strokeWidth={4} strokeLinejoin="round" />
          <path d="M40 110 L96 20 H140 L84 110 Z M112 110 L168 20 H180 L124 110 Z" fill="#ffffff" opacity={0.4} />
          <path d="M70 110 L112 82 M140 110 L182 82" stroke="#152d35" strokeWidth={4} strokeLinecap="round" />
          <path d="M78 140 H170 M78 152 H170 M78 164 H170" stroke="#7c2f20" strokeWidth={5} strokeLinecap="round" />
          <rect x={14} y={142} width={42} height={30} rx={8} fill="#fff3cf" stroke="#7c2f20" strokeWidth={3} />
          <rect x={192} y={142} width={42} height={30} rx={8} fill="#fff3cf" stroke="#7c2f20" strokeWidth={3} />
          <rect x={-2} y={196} width={252} height={30} rx={6} fill="#3b565c" />
          <rect x={92} y={200} width={64} height={20} rx={3} fill="#f8f3e6" />
        </g>
        <IsoBlock {...DARK_STEEL} at={[x + 150, 234, 176]} size={[9, 30, 52]} />
      </g>
      <Wheel at={[x + 88, 234, 40]} />
    </g>
  )
}

function Twine({ name, points, length = 1000 }: { name: string; points: string; length?: number }): ReactNode {
  return (
    <polyline
      className={`s-twine-${name}`}
      points={points}
      pathLength={1000}
      strokeDasharray={`${length} 2000`}
      strokeDashoffset={length}
      fill="none"
      stroke="#d2ae80"
      strokeWidth={7}
      strokeLinejoin="round"
    />
  )
}

export const StoryScene = memo(function StoryScene(): ReactNode {
  return (
    <svg className="st-scene" aria-hidden focusable="false">
      <g className="s-camera">
        <Street />
        <WarehouseFloor />
        <Twine name="a" points={TWINE.a} />
        <Twine name="b" points={TWINE.b} />
        <Twine name="lane" points={TWINE.lane} length={LANE.tail} />
        <Desk />
        <Rack />
        <Clipboard />
        <House />
        <TruckBed />
        <PackingStation />
        <g className="s-carton-shadow">
          <Shadow at={[0, 0]} size={[L, W]} />
        </g>
        <Carton />
        <TruckCab />
      </g>
    </svg>
  )
})
