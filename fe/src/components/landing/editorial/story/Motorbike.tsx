import type { ReactNode } from 'react'
import { onPlane, poly, project } from '../iso'
import { IsoBlock } from '../IsoBlock'
import { Shadow } from './Street'
import { BIKE } from './world'

/*
 * Anh shipper trên xe tay ga, thùng buộc sau baga. Xe và người vẽ trên mặt phẳng dọc (x, z) ở ba độ sâu:
 * bên xa tối hơn, giữa là thân xe, bên gần sáng hơn, nên ra khối mà không phải dựng hình.
 * Chia hai phần quanh thùng: phần sau vẽ trước thùng, người và đầu xe vẽ sau thùng.
 */

const INK = '#152d35'
const MID = 110 // trục giữa xe, trùng giữa thùng
const FAR = MID - 26
const NEAR = MID + 26

const BODY = '#6f8fae'
const BODY_DARK = '#4a6b89'
const JACKET = '#c8604a'
const JACKET_DARK = '#97402e'
const PANTS = '#2c4a5a'
const PANTS_DARK = '#1f3540'
const SKIN = '#e9b48c'
const HELMET = '#3f7a70'

/** Mặt phẳng dọc ở độ sâu y: toạ độ vẽ là (x, -z) của thế giới. */
const side = (y: number): string => onPlane('front', [0, y, 0])

const SPOKES = Array.from({ length: 5 }, (_, i) => {
  const a = (i * 2 * Math.PI) / 5
  return `M0 0 L${(Math.cos(a) * 30).toFixed(1)} ${(Math.sin(a) * 30).toFixed(1)}`
}).join(' ')

function Wheel({ hub }: { hub: number }): ReactNode {
  const r = BIKE.wheel
  return (
    <g>
      {/* mép lốp bên xa cho bánh có bề dày */}
      <g transform={onPlane('front', [hub, MID - 14, r])}>
        <circle r={r} fill="#0b1a20" />
      </g>
      <g transform={onPlane('front', [hub, MID + 8, r])}>
        <circle r={r} fill="#10222a" />
        <g className="s-wheel">
          <circle r={r - 16} fill="#c9d8d4" />
          <path d={SPOKES} stroke="#5c7f79" strokeWidth={7} strokeLinecap="round" />
          <circle r={9} fill="#3b565c" />
        </g>
      </g>
    </g>
  )
}

function Leg({ y, color }: { y: number; color: string }): ReactNode {
  return (
    <g transform={side(y)}>
      <path d="M948 -180 L1050 -208 L1040 -116" fill="none" stroke={color} strokeWidth={30} strokeLinecap="round" strokeLinejoin="round" />
      <path d="M1022 -112 H1066 Q1080 -112 1080 -102 V-98 H1022 Z" fill={INK} />
    </g>
  )
}

function Arm({ y, color }: { y: number; color: string }): ReactNode {
  return (
    <g transform={side(y)}>
      <path d="M990 -318 L1050 -272 L1104 -264" fill="none" stroke={color} strokeWidth={22} strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={1112} cy={-264} r={11} fill={SKIN} />
    </g>
  )
}

/** Đầu là khối cầu nên vẽ thẳng trên màn hình, không cần mặt phẳng. */
function Head(): ReactNode {
  const { x, y } = project([1006, MID, 390])
  // mặt quay về hướng xe chạy (+x): xuống-phải trên màn hình
  return (
    <g>
      <path d={`M${x - 8} ${y + 24} L${x - 4} ${y + 44}`} stroke={SKIN} strokeWidth={18} strokeLinecap="round" />
      <circle cx={x} cy={y} r={31} fill={SKIN} />
      <path d={`M${x - 33} ${y + 8} A34 34 0 1 1 ${x + 31} ${y - 2} Z`} fill={HELMET} />
      <path d={`M${x - 33} ${y + 8} A34 34 0 0 1 ${x - 20} ${y - 26} Q${x - 22} ${y - 4} ${x - 12} ${y + 10} Z`} fill="#2f5f57" />
      <path d={`M${x + 2} ${y - 10} L${x + 40} ${y + 4}`} stroke="#1b3038" strokeWidth={7} strokeLinecap="round" />
      <path d={`M${x - 6} ${y + 6} Q${x + 2} ${y + 22} ${x + 14} ${y + 28}`} fill="none" stroke="#f8f3e6" strokeWidth={2.4} />
      <circle cx={x + 18} cy={y + 6} r={2.6} fill={INK} />
    </g>
  )
}

/** Bóng, đèn pha hắt xuống đường, bánh sau, thân sau, baga: nằm dưới thùng. */
export function BikeRear(): ReactNode {
  const { x, rack } = BIKE
  return (
    <g className="s-bike">
      <Shadow at={[x, 40]} size={[600, 140]} />
      <g className="s-night" fill="#f9dfa0">
        <polygon points={poly([[1200, 70, 0], [1620, -20, 0], [1620, 260, 0], [1200, 150, 0]])} opacity={0.1} />
        <polygon points={poly([[1200, 80, 0], [1420, 40, 0], [1420, 200, 0], [1200, 140, 0]])} opacity={0.14} />
      </g>
      <Wheel hub={BIKE.rearHub} />
      <g className="s-bob">
        <g transform={side(MID)}>
          <path
            d="M612 -112 C618 -146 650 -152 700 -152 H966 C986 -152 996 -140 1000 -122 L1004 -98 H770 C736 -98 716 -108 700 -120 C680 -134 640 -134 612 -112 Z"
            fill={BODY}
            stroke="rgba(21,45,53,0.35)"
            strokeWidth={1.5}
          />
          <rect x={604} y={-128} width={16} height={12} rx={3} fill={JACKET} />
        </g>
        {/* ống xả bên gần */}
        <g transform={side(NEAR + 8)}>
          <path d="M650 -64 H772 Q790 -64 790 -78 Q790 -92 772 -92 H650 Z" fill="#8fa5a2" />
          <path d="M790 -80 L860 -96" stroke="#5c7f79" strokeWidth={8} strokeLinecap="round" />
        </g>
        <IsoBlock top="#3b565c" left="#22363d" right="#2c464c" at={[x + 40, MID - 50, rack - 8]} size={[230, 100, 8]} />
      </g>
    </g>
  )
}

/** Bánh trước, đầu xe và người lái: vẽ đè lên thùng. */
export function BikeFront(): ReactNode {
  return (
    <g className="s-bike">
      <Wheel hub={BIKE.frontHub} />
      <g className="s-bob">
        <Leg y={FAR} color={PANTS_DARK} />
        <Arm y={FAR} color={JACKET_DARK} />

        <g transform={side(MID)}>
          {/* sàn để chân, yếm, chắn bùn, phuộc, đầu xe, gương */}
          <path d="M986 -98 H1098 L1092 -84 H990 Z" fill={BODY_DARK} />
          <path d="M1080 -98 C1090 -150 1098 -205 1100 -252 L1126 -252 C1130 -200 1128 -146 1114 -98 Z" fill={BODY} stroke="rgba(21,45,53,0.35)" strokeWidth={1.5} />
          <path d="M1118 -236 L1150 -56" stroke="#3b565c" strokeWidth={10} strokeLinecap="round" />
          <path d="M1098 -96 C1106 -126 1194 -128 1208 -86 L1192 -86 C1180 -112 1122 -112 1114 -92 Z" fill={BODY_DARK} />
          <path d="M1094 -266 L1138 -272 L1142 -246 L1098 -242 Z" fill={BODY_DARK} />
          <ellipse cx={1142} cy={-238} rx={7} ry={11} fill="#fff3cf" stroke={BODY_DARK} strokeWidth={2} />
          <path d="M1104 -270 L1092 -306" stroke="#3b565c" strokeWidth={3.5} strokeLinecap="round" />
          <ellipse cx={1090} cy={-312} rx={9} ry={6} fill="#3b565c" />
        </g>
        <IsoBlock top="#2a3f47" left="#1b3038" right="#22363d" at={[912, MID - 40, 148]} size={[118, 80, 16]} />

        <g transform={side(MID)}>
          <path
            d="M926 -168 C920 -236 932 -300 958 -336 C978 -356 1016 -352 1026 -330 C1034 -292 1018 -226 1006 -168 Z"
            fill={JACKET}
          />
          <path d="M926 -168 C920 -236 932 -300 958 -336 C950 -290 946 -230 952 -168 Z" fill={JACKET_DARK} opacity={0.55} />
          {/* dải phản quang trên áo */}
          <path d="M927 -244 C958 -250 990 -250 1021 -242" fill="none" stroke="#f8f3e6" strokeWidth={9} />
        </g>
        <Head />

        <Leg y={NEAR} color={PANTS} />
        <Arm y={NEAR} color={JACKET} />
      </g>
    </g>
  )
}
