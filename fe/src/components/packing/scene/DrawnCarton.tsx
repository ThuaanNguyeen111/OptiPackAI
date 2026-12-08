import { useEffect, useMemo, useRef, type ReactNode } from 'react'
import { useFrame } from '@react-three/fiber'
import { Line } from '@react-three/drei'
import {
  CanvasTexture,
  Color,
  DoubleSide,
  MathUtils,
  MeshBasicMaterial,
  RepeatWrapping,
  SRGBColorSpace,
  Vector3,
  type Group,
  type Mesh,
} from 'three'
import type { Vec3 } from '../../../utils/packing-layout'

/**
 * Thùng carton vẽ theo hình ở trang giới thiệu: vách khuất sau hàng tô đặc, vách phía người xem trong suốt để
 * thấy cách xếp. Xoay camera thì vách nào quay về phía người xem sẽ trong suốt. Gập nắp xong cả thùng đặc lại.
 */

export const CARTON_COLOR = '#c9a477'
const EDGE = '#6b4a22'
/** Nắp mở choãi: góc so với phương ngang. */
const FLAP_OPEN = MathUtils.degToRad(42)
const GHOST = 0.1

let flutes: CanvasTexture | null = null

/** Sóng giấy: sọc đứng rất nhạt, mỗi ô 9 mm. */
function fluteTexture(): CanvasTexture {
  if (flutes) return flutes
  const canvas = document.createElement('canvas')
  canvas.width = 32
  canvas.height = 2
  const ctx = canvas.getContext('2d')
  if (ctx) {
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, 32, 2)
    ctx.fillStyle = '#f3eee6'
    ctx.fillRect(14, 0, 5, 2)
  }
  flutes = new CanvasTexture(canvas)
  flutes.colorSpace = SRGBColorSpace
  flutes.wrapS = flutes.wrapT = RepeatWrapping
  flutes.anisotropy = 8
  return flutes
}

/** Ba ký hiệu in trên thùng: chiều đặt, tránh ướt, dễ vỡ. */
function marksTexture(): CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = 480
  canvas.height = 144
  const ctx = canvas.getContext('2d')
  if (ctx) {
    ctx.scale(3, 3)
    ctx.strokeStyle = '#4d3717'
    ctx.lineWidth = 3.2
    ctx.lineCap = ctx.lineJoin = 'round'
    for (const d of [
      'M11 36 V8 M4 16 L11 7 L18 16 M31 36 V8 M24 16 L31 7 L38 16 M2 43 H40',
      'M60 24 C62 12 72 8 80 8 C88 8 98 12 100 24 Z M80 24 V38 C80 45 71 45 71 38 M66 5 l-2 -3 M94 5 l2 -3',
      'M124 4 H150 C151 18 146 25 137 25 C128 25 123 18 124 4 Z M137 25 V41 M127 43 H147 M139 5 l-4 7 l6 4 l-4 6',
    ]) {
      ctx.stroke(new Path2D(d))
    }
  }
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  return texture
}

function shade(color: string, k: number): Color {
  return new Color(color).multiplyScalar(k)
}

function card(color: Color, widthM: number): MeshBasicMaterial {
  const map = fluteTexture().clone()
  map.needsUpdate = true
  map.repeat.set(Math.max(1, Math.round(widthM / 0.009)), 1)
  return new MeshBasicMaterial({ color, map, side: DoubleSide, transparent: true })
}

/** Đặc hẳn thì ghi chiều sâu như vật thường; trong suốt thì không che hàng phía sau. */
function setSolid(material: MeshBasicMaterial, opacity: number): void {
  const solid = opacity > 0.98
  material.opacity = solid ? 1 : opacity
  material.transparent = !solid
  material.depthWrite = solid
}

function setMarks(material: MeshBasicMaterial | null, opacity: number): void {
  if (material) material.opacity = opacity
}

/** Góc nắp quanh bản lề: mở choãi ra ngoài → nằm ngang đậy miệng thùng. Nắp ngắn gập trước. */
function flapAngle(close: number, short: boolean): number {
  const t = MathUtils.clamp(short ? close * 2 : close * 2 - 1, 0, 1)
  return MathUtils.lerp(FLAP_OPEN, Math.PI, t)
}

function Wall({
  width,
  height,
  distance,
  turn,
  thick,
  flap,
  short,
  color,
  marks,
  closeRef,
}: {
  width: number
  height: number
  /** Từ tâm thùng tới mặt ngoài vách. */
  distance: number
  /** Góc quay quanh trục đứng để vách hướng ra ngoài (0 = +z). */
  turn: number
  thick: number
  flap: number
  short: boolean
  color: string
  marks: CanvasTexture | null
  closeRef: { current: number }
}): ReactNode {
  const flapRef = useRef<Group>(null)
  const rimRef = useRef<Mesh>(null)
  const innerRef = useRef<Mesh>(null)
  const solid = useRef<number | null>(null)
  const facing = useMemo(() => new Vector3(), [])
  const alongX = Math.abs(Math.sin(turn)) > 0.5
  const mats = useMemo(
    () => ({
      outer: card(shade(color, alongX ? 1 : 0.8), width),
      inner: card(shade(color, alongX ? 0.66 : 0.97), width),
      flap: card(shade(color, alongX ? 0.8 : 1.12), width),
      rim: new MeshBasicMaterial({ color: new Color(color).lerp(new Color('#ffffff'), 0.5), side: DoubleSide }),
      marks: marks ? new MeshBasicMaterial({ map: marks, transparent: true, depthWrite: false }) : null,
    }),
    [color, alongX, width, marks],
  )
  useEffect(
    () => () => {
      for (const m of [mats.outer, mats.inner, mats.flap]) m.map?.dispose()
      for (const m of Object.values(mats)) m?.dispose()
    },
    [mats],
  )
  useFrame(({ camera }, dt) => {
    const close = closeRef.current
    facing.set(Math.sin(turn), 0, Math.cos(turn))
    const front = camera.position.dot(facing) > distance
    const target = front ? MathUtils.smoothstep(close, 0, 0.5) : 1
    solid.current = solid.current === null ? target : MathUtils.damp(solid.current, target, 10, dt)
    const s = solid.current
    setSolid(mats.outer, GHOST + (1 - GHOST) * s)
    setSolid(mats.inner, s)
    setSolid(mats.flap, s)
    setSolid(mats.rim, s)
    setMarks(mats.marks, MathUtils.smoothstep(close, 0.3, 0.7))
    if (innerRef.current) innerRef.current.visible = s > 0.02
    if (rimRef.current) rimRef.current.visible = s > 0.02 && close < 0.98
    if (flapRef.current) {
      flapRef.current.visible = s > 0.15
      flapRef.current.rotation.x = -flapAngle(close, short)
    }
  })
  const marksW = Math.min(width * 0.7, 0.16)
  return (
    <group rotation={[0, turn, 0]}>
      <group position={[0, height / 2, distance]}>
        <mesh material={mats.outer}>
          <planeGeometry args={[width, height]} />
        </mesh>
        <mesh ref={innerRef} material={mats.inner} position={[0, 0, -thick]}>
          <planeGeometry args={[width - thick * 2, height]} />
        </mesh>
        {mats.marks ? (
          <mesh material={mats.marks} position={[0, -height / 2 + marksW * 0.15 + height * 0.14, 0.0006]}>
            <planeGeometry args={[marksW, marksW * 0.3]} />
          </mesh>
        ) : null}
        <mesh ref={rimRef} material={mats.rim} position={[0, height / 2, -thick / 2]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[width, thick]} />
        </mesh>
        <Line
          points={[
            [-width / 2, height / 2, 0.0004],
            [-width / 2, -height / 2, 0.0004],
            [width / 2, -height / 2, 0.0004],
            [width / 2, height / 2, 0.0004],
          ]}
          color={EDGE}
          lineWidth={1.1}
          dashed
          dashSize={0.004}
          gapSize={0.003}
          transparent
          opacity={0.7}
        />
        <Line
          points={[
            [-width / 2, height / 2, 0.0004],
            [width / 2, height / 2, 0.0004],
          ]}
          color={EDGE}
          lineWidth={1.8}
          transparent
          opacity={0.75}
        />
        {/* Nắp: mặt phẳng trải từ bản lề ra ngoài (+z), xoay quanh mép trên của vách. */}
        <group ref={flapRef} position={[0, height / 2 - (short ? 0.0015 : 0), 0]}>
          <mesh material={mats.flap} position={[0, 0, flap / 2]} rotation={[-Math.PI / 2, 0, 0]}>
            <planeGeometry args={[width, flap]} />
          </mesh>
          <Line
            points={[
              [-width / 2, 0, 0],
              [-width / 2, 0, flap],
              [width / 2, 0, flap],
              [width / 2, 0, 0],
            ]}
            color={EDGE}
            lineWidth={1.1}
            transparent
            opacity={0.55}
          />
        </group>
      </group>
    </group>
  )
}

export function DrawnCarton({
  inner,
  outer: [ox, oy, oz],
  color,
  nextClose,
}: {
  inner: Vec3
  outer: Vec3
  /** Màu Admin cấu hình cho mã thùng; null = màu bìa chuẩn. */
  color?: string | null
  /** Tiến độ gập nắp 0–1 của khung hình này. */
  nextClose: (dt: number) => number
}): ReactNode {
  const base = color ?? CARTON_COLOR
  const closeRef = useRef(0)
  const tapeRef = useRef<Mesh>(null)
  const marks = useMemo(() => marksTexture(), [])
  useEffect(() => () => marks.dispose(), [marks])
  // Ưu tiên -1: chạy trước các vách để mọi phần dùng cùng một tiến độ.
  useFrame((_, dt) => {
    closeRef.current = MathUtils.clamp(nextClose(dt), 0, 1)
    const tape = tapeRef.current
    if (!tape) return
    const p = MathUtils.clamp((closeRef.current - 0.97) / 0.03, 0, 1)
    tape.visible = p > 0
    tape.scale.x = Math.max(0.001, p)
  }, -1)
  const flap = Math.min(ox, oz) / 2
  const longX = ox >= oz
  const tx = Math.max(0.002, (ox - inner[0]) / 2)
  const tz = Math.max(0.002, (oz - inner[2]) / 2)
  const floor = Math.max(0.0005, (oy - inner[1]) / 2 - 0.0005)
  const wall = (turn: number, onX: boolean, withMarks: boolean): ReactNode => (
    <Wall
      key={turn}
      turn={turn}
      width={onX ? oz : ox}
      height={oy}
      distance={(onX ? ox : oz) / 2}
      thick={onX ? tx : tz}
      flap={flap}
      short={onX === longX}
      color={base}
      marks={withMarks ? marks : null}
      closeRef={closeRef}
    />
  )
  return (
    <group>
      <mesh position={[0, floor, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[ox - tx, oz - tz]} />
        <meshBasicMaterial color={new Color(base).lerp(new Color('#ffefd0'), 0.5)} />
      </mesh>
      {wall(0, false, false)}
      {wall(Math.PI, false, false)}
      {wall(Math.PI / 2, true, true)}
      {wall(-Math.PI / 2, true, false)}
      <mesh ref={tapeRef} visible={false} position={[0, oy + 0.0012, 0]} rotation={[-Math.PI / 2, 0, longX ? 0 : Math.PI / 2]}>
        <planeGeometry args={[Math.max(ox, oz), 0.045]} />
        <meshBasicMaterial color="#e3c48f" />
      </mesh>
    </group>
  )
}
