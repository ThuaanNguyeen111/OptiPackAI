import { Component, Suspense, useContext, useEffect, useMemo, useRef, type ReactNode, type Ref } from 'react'
import { useFrame } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import {
  Box3,
  CanvasTexture,
  DoubleSide,
  FrontSide,
  Group as ThreeGroup,
  MathUtils,
  MeshLambertMaterial,
  RepeatWrapping,
  SRGBColorSpace,
  Vector3,
  type Group,
  type Mesh,
  type Object3D,
} from 'three'
import type { PackingMm, PackingPlacement } from '../../../types/packing-plan'
import { MM, STEP_SECONDS, type Vec3, type WorkArea } from '../../../utils/packing-layout'
import {
  dividerSpot,
  fillSlots,
  type FillKind,
  type FillSlot,
  type MaterialKind,
} from '../../../utils/packing-materials'
import { MATERIAL_MODELS, TAPE_ROLL_MODEL } from '../product-models'
import { StepClock, easeInOut } from './model-rigs'
import { MaterialLooks, MaterialModelOverrides, lookForMaterialType } from './material-model-overrides'
import { applyTint } from './material-look'
import { illustrate } from './flat-style'

/**
 * Vật tư chèn trong cảnh 3D (model tự dựng bằng Blender, xem fe/blender/make_packing_materials.py).
 * Vật tư chỉ minh hoạ, không chiếm thể tích trong tính toán xếp hàng của BE.
 *  - Bước chuẩn bị: bày trên khu chuẩn bị (`PrepareTray`).
 *  - Món dễ vỡ: bọc xốp hơi (`BubbleSleeve`).
 *  - Bước chèn: nhét gối hơi / giấy vò xuống khe trống cạnh hàng dàn đều dọc khe, giữ dáng thật (`fillSlots`), vách ngăn, giấy lót phủ trên cùng; gập nắp dán tem (`CloseMaterials`).
 */

/** Lỗi tải 1 file vật tư chỉ làm mất vật tư đó, không làm hỏng cả cảnh. */
class SilentBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true }
  }

  render(): ReactNode {
    return this.state.failed ? null : this.props.children
  }
}

/** Kích thước tự nhiên của từng model (m) — khớp script Blender. */
const NATURAL = {
  bubble_wrap: [0.3, 0.2],
  corrugated_divider: [0.3, 0.2],
  tissue_paper: [0.25, 0.18],
  air_pillow: [0.128, 0.08],
  fragile_tape: [0.08, 0.05],
  foam_corner: [0.05, 0.05],
  kraft_paper: [0.1, 0.1],
  tape_roll: [0.076, 0.076],
} as const

type ModelKey = keyof typeof NATURAL

function pathOf(key: ModelKey): string {
  return key === 'tape_roll' ? TAPE_ROLL_MODEL : (MATERIAL_MODELS[key] ?? '')
}

/**
 * Đặt model vào chỗ `fillSlots` đã tính (chỗ đã giữ tỉ lệ thật của món): tâm về gốc; dựng đứng thì mặt lớn
 * quay vào hàng (cạnh dài nằm ngang, hoặc dựng lên khi `turn`); giãn từng trục cho khít chỗ.
 */
function fitInto(model: Object3D, slot: FillSlot): Object3D {
  // Quay cạnh dài của món theo chiều kia (trên mặt lớn của món) khi `fillSlots` chọn chiều xoay đó.
  let obj = model
  if (slot.turn) {
    obj = new ThreeGroup()
    obj.add(model)
    obj.rotation.y = Math.PI / 2
  }
  const box = new Box3().setFromObject(obj)
  const b = box.getSize(new Vector3())
  obj.position.sub(box.getCenter(new Vector3()))
  const [sx, sy, sz] = slot.size.map((v) => v * 0.94) as Vec3
  const k = (target: number, natural: number): number => target / Math.max(natural, 1e-6)
  const outer = new ThreeGroup()
  if (slot.stand === 'z') {
    outer.add(obj)
    outer.rotation.x = Math.PI / 2
    outer.scale.set(k(sx, b.x), k(sz, b.y), k(sy, b.z))
  } else if (slot.stand === 'x') {
    // Khe chạy dọc z: dựng y như 'z' rồi quay 90° quanh trục đứng (dài → z, dày → x).
    const stood = new ThreeGroup()
    stood.add(obj)
    stood.rotation.x = Math.PI / 2
    stood.scale.set(k(sz, b.x), k(sx, b.y), k(sy, b.z))
    outer.add(stood)
    outer.rotation.y = Math.PI / 2
  } else {
    outer.add(obj)
    outer.scale.set(k(sx, b.x), k(sy, b.y), k(sz, b.z))
  }
  return outer
}

function Piece({
  kind,
  position,
  scale = 1,
  rotation,
  fit,
}: {
  kind: ModelKey
  position: Vec3
  scale?: number | Vec3
  rotation?: Vec3
  /** Ép vào khe (position = tâm khe). */
  fit?: FillSlot
}): ReactNode {
  const override = useContext(MaterialModelOverrides)[kind]
  const gltf = useGLTF(override ?? pathOf(kind))
  const object = useMemo(() => {
    const clone = illustrate(gltf.scene.clone(true))
    if (!override) return fit ? fitInto(clone, fit) : clone
    // File tự tải lên có cỡ/gốc tuỳ ý: thu về đúng mặt bằng của file mặc định, đáy ở y = 0, tâm ở gốc.
    const box = new Box3().setFromObject(clone)
    if (box.isEmpty()) return clone
    const [nx, nz] = NATURAL[kind]
    const k = Math.max(nx, nz) / Math.max(box.max.x - box.min.x, box.max.z - box.min.z, 1e-6)
    clone.scale.multiplyScalar(k)
    clone.position.set(-((box.min.x + box.max.x) / 2) * k, -box.min.y * k, -((box.min.z + box.max.z) / 2) * k)
    return fit ? fitInto(clone, fit) : clone
  }, [gltf, override, kind, fit])
  // Màu Admin cấu hình cho loại vật liệu này (trang Vật liệu đóng gói).
  const color = lookForMaterialType(useContext(MaterialLooks), kind)?.color ?? null
  useEffect(() => {
    applyTint(object, color)
  }, [object, color])
  return (
    <group position={position} rotation={rotation} scale={scale}>
      <primitive object={object} />
    </group>
  )
}

/** Hiện dần + rơi nhẹ từ trên xuống sau `delay` giây của bước; `seconds` = thời gian trượt. */
function Drop({
  delay,
  index,
  children,
  height = 0.07,
  seconds = 0.45,
}: {
  delay: number
  index: number
  children: ReactNode
  height?: number
  seconds?: number
}): ReactNode {
  const ref = useRef<Group>(null)
  const clock = useMemo(() => new StepClock(), [])
  useEffect(() => {
    clock.reset()
  }, [clock, index])
  useFrame((_, dt) => {
    const elapsed = clock.tick(dt)
    const g = ref.current
    if (!g) return
    const p = Math.min(1, Math.max(0, (elapsed - delay) / seconds))
    g.visible = elapsed >= delay
    g.position.y = (1 - easeInOut(p)) * height
  })
  return <group ref={ref}>{children}</group>
}

// ---------------------------------------------------------------------------
// Bước chuẩn bị: bày vật tư trên khu chuẩn bị
// ---------------------------------------------------------------------------

type Slot = { kind: ModelKey; w: number; d: number; scale: number }

/** Xếp lần lượt từng hàng (shelf), co đều cả cụm nếu vượt khu chuẩn bị. */
function layoutTray(counts: Map<MaterialKind, number>, mailer: boolean): Slot[] {
  const slots: Slot[] = []
  const push = (kind: ModelKey, n: number): void => {
    const [w, d] = NATURAL[kind]
    for (let i = 0; i < n; i += 1) slots.push({ kind, w, d, scale: 1 })
  }
  if (counts.has('bubble_wrap')) push('bubble_wrap', 1)
  if (counts.has('corrugated_divider')) push('corrugated_divider', 1)
  if (counts.has('tissue_paper')) push('tissue_paper', 1)
  if (counts.has('air_pillow')) push('air_pillow', Math.min(counts.get('air_pillow') ?? 0, 4))
  if (counts.has('foam_corner')) push('foam_corner', Math.min(counts.get('foam_corner') ?? 0, 4))
  if (counts.has('kraft_paper')) push('kraft_paper', Math.min(counts.get('kraft_paper') ?? 0, 2))
  if (counts.has('fragile_tape')) push('fragile_tape', 1)
  if (!mailer) push('tape_roll', 1)
  return slots
}

export function PrepareTray({
  counts,
  area,
  mailer,
}: {
  counts: Map<MaterialKind, number>
  area: WorkArea
  mailer: boolean
}): ReactNode {
  const placed = useMemo(() => {
    const slots = layoutTray(counts, mailer)
    const gap = 0.02
    const usable = area.size * 0.92
    const rows: Slot[][] = [[]]
    let rowWidth = 0
    for (const slot of slots) {
      if (rowWidth > 0 && rowWidth + slot.w + gap > usable) {
        rows.push([])
        rowWidth = 0
      }
      rows[rows.length - 1]?.push(slot)
      rowWidth += slot.w + gap
    }
    const rowDepth = rows.map((row) => Math.max(...row.map((s) => s.d)))
    const totalDepth = rowDepth.reduce((s, d) => s + d + gap, 0) - gap
    const out: { kind: ModelKey; x: number; z: number }[] = []
    let z = -totalDepth / 2
    rows.forEach((row, r) => {
      const width = row.reduce((s, slot) => s + slot.w + gap, 0) - gap
      let x = -width / 2
      const depth = rowDepth[r] ?? 0
      for (const slot of row) {
        out.push({ kind: slot.kind, x: x + slot.w / 2, z: z + depth / 2 })
        x += slot.w + gap
      }
      z += depth + gap
    })
    const widest = Math.max(...rows.map((row) => row.reduce((s, slot) => s + slot.w + gap, 0) - gap), 0.001)
    return { out, scale: Math.min(1, usable / widest, usable / Math.max(totalDepth, 0.001)) }
  }, [counts, area.size, mailer])

  return (
    <group position={[area.center[0], 0.0016, area.center[1]]} scale={placed.scale}>
      {placed.out.map((p, i) => (
        <SilentBoundary key={`${p.kind}-${String(i)}`}>
          <Suspense fallback={null}>
            <Piece kind={p.kind} position={[p.x, 0, p.z]} />
          </Suspense>
        </SilentBoundary>
      ))}
    </group>
  )
}

// ---------------------------------------------------------------------------
// Bọc xốp hơi quanh món dễ vỡ (vẽ bằng texture bong bóng, nhẹ cho điện thoại)
// ---------------------------------------------------------------------------

const BUBBLE_TILE_M = 0.064 // 4 bong bóng, mỗi bong bóng cách nhau 16 mm

function makeBubbleTexture(): CanvasTexture | null {
  if (typeof document === 'undefined') return null
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 128
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  // Màng nền mờ liền mạch: không để lỗ trong suốt giữa các bong bóng (trước đây nhìn thành lưới ô vuông).
  ctx.fillStyle = 'rgba(226,240,248,0.22)'
  ctx.fillRect(0, 0, 128, 128)
  // Bong bóng so le như xốp hơi thật; vẽ lặp ±128 px để texture nối liền khi lặp.
  for (let iy = 0; iy < 4; iy += 1) {
    for (let ix = 0; ix < 4; ix += 1) {
      const cy = 16 + iy * 32
      const cx = 16 + ix * 32 + (iy % 2) * 16
      for (const wrap of [-128, 0, 128]) {
        const x = cx + wrap
        const dome = ctx.createRadialGradient(x - 3, cy - 4, 1, x, cy, 12)
        dome.addColorStop(0, 'rgba(255,255,255,0.10)')
        dome.addColorStop(0.75, 'rgba(214,234,246,0.22)')
        dome.addColorStop(1, 'rgba(170,205,228,0.55)')
        ctx.fillStyle = dome
        ctx.beginPath()
        ctx.arc(x, cy, 12, 0, Math.PI * 2)
        ctx.fill()
        // Điểm sáng nhỏ trên đỉnh bong bóng.
        ctx.fillStyle = 'rgba(255,255,255,0.8)'
        ctx.beginPath()
        ctx.ellipse(x - 4, cy - 5, 2.6, 1.6, -0.6, 0, Math.PI * 2)
        ctx.fill()
      }
    }
  }
  const texture = new CanvasTexture(canvas)
  texture.wrapS = texture.wrapT = RepeatWrapping
  texture.colorSpace = SRGBColorSpace
  return texture
}

let sharedBubbleTexture: CanvasTexture | null | undefined

function bubbleTexture(): CanvasTexture | null {
  if (sharedBubbleTexture === undefined) sharedBubbleTexture = makeBubbleTexture()
  return sharedBubbleTexture
}

/** Vật liệu xốp hơi cho 1 mặt kích thước u × v (m): lặp texture bong bóng theo cạnh thật. */
function makeBubbleMaterial(u: number, v: number, doubleSided = false): MeshLambertMaterial {
  const base = bubbleTexture()
  const map = base ? base.clone() : null
  if (map) {
    map.needsUpdate = true
    map.repeat.set(Math.max(1, u / BUBBLE_TILE_M), Math.max(1, v / BUBBLE_TILE_M))
  }
  // Độ đục lấy từ texture: màng mỏng nhìn xuyên thấy món bên trong, chỉ viền bong bóng đậm hơn.
  return new MeshLambertMaterial({
    color: '#ffffff',
    map,
    transparent: true,
    opacity: 1,
    depthWrite: false,
    side: doubleSided ? DoubleSide : FrontSide,
  })
}

const TAPE_COLOR = '#d9b36c'
const TAPE_WIDTH_M = 0.016

/**
 * Dải băng keo quấn ngang qua cạnh NGẮN của món: chạy trên mặt trên rồi rủ xuống hai bên.
 * Hoạt ảnh dán truyền ref để kéo dải dần; lớp xốp đã dán dùng bản tĩnh.
 */
function TapeBand({
  size,
  material,
  topRef,
  dropsRef,
}: {
  size: Vec3
  material: MeshLambertMaterial
  topRef?: Ref<Mesh>
  dropsRef?: Ref<Group>
}): ReactNode {
  const [sx, sy, sz] = size
  const alongX = sx < sz
  // Nằm trên lớp xốp dày nhất (BubbleSleeve chừa 4 mm) để không bị xốp che.
  const topLen = (alongX ? sx : sz) + 0.018
  const y = sy / 2 + 0.0058
  return (
    <group rotation={[0, alongX ? Math.PI / 2 : 0, 0]}>
      <mesh ref={topRef} rotation={[-Math.PI / 2, 0, 0]} position={[0, y, 0]} material={material}>
        <planeGeometry args={[TAPE_WIDTH_M, topLen]} />
      </mesh>
      <group ref={dropsRef} visible={!dropsRef}>
        {[1, -1].map((dir) => (
          <mesh key={dir} position={[0, y - (sy * 0.7) / 2, dir * (topLen / 2)]} material={material}>
            <planeGeometry args={[TAPE_WIDTH_M, sy * 0.7]} />
          </mesh>
        ))}
      </group>
    </group>
  )
}

function makeTapeMaterial(): MeshLambertMaterial {
  return new MeshLambertMaterial({ color: TAPE_COLOR, transparent: true, opacity: 0.85, side: DoubleSide })
}

/** Lớp xốp hơi bọc kín món (6 mặt, mỗi mặt lặp texture theo cạnh thật); `taped` giữ dải băng keo đã dán. */
export function BubbleSleeve({ size, taped = false }: { size: Vec3; taped?: boolean }): ReactNode {
  const tape = useMemo(() => (taped ? makeTapeMaterial() : null), [taped])
  useEffect(() => () => tape?.dispose(), [tape])
  const pad = 0.004
  const dims: Vec3 = [size[0] + pad * 2, size[1] + pad * 2, size[2] + pad * 2]
  const materials = useMemo(() => {
    const face = (u: number, v: number): MeshLambertMaterial => makeBubbleMaterial(u, v)
    const [x, y, z] = dims
    // Thứ tự mặt của BoxGeometry: +x, -x, +y, -y, +z, -z.
    return [face(z, y), face(z, y), face(x, z), face(x, z), face(x, y), face(x, y)]
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dims[0], dims[1], dims[2]])
  useEffect(
    () => () => {
      for (const m of materials) {
        m.map?.dispose()
        m.dispose()
      }
    },
    [materials],
  )
  return (
    <>
      <mesh material={materials}>
        <boxGeometry args={dims} />
      </mesh>
      {tape ? <TapeBand size={size} material={tape} /> : null}
    </>
  )
}

// ---------------------------------------------------------------------------
// Bọc xốp hơi + dán băng keo quanh món dễ vỡ (hoạt ảnh từng bước)
// ---------------------------------------------------------------------------

type FlapSpec = {
  key: string
  position: Vec3
  /** Quay quanh trục dọc để hướng +x cục bộ của nếp gập ra ngoài theo cạnh tương ứng. */
  rotY: number
  /** Chiều dài mép dọc theo bản lề (m). */
  edge: number
  /** Chiều dài đoạn phủ lên mặt trên (m). */
  top: number
  /** 0 = 2 nếp dọc (gập trước), 1 = 2 nếp ngang (gập sau, nằm đè lên). */
  group: 0 | 1
}

/**
 * Bọc món bằng 1 tấm xốp hơi: tấm trải phẳng dưới món, 2 mép dọc gập lên rồi phủ lên mặt trên, tiếp theo 2 mép
 * ngang. Bước dán băng keo giữ nguyên lớp bọc đã gập và kéo 1 dải băng keo ngang mặt trên.
 * Gốc toạ độ = tâm món (khối `size` theo hệ three: dài, cao, sâu).
 */
export function WrapAnimation({
  size,
  index,
  mode,
}: {
  size: Vec3
  index: number
  mode: 'wrap' | 'tape'
}): ReactNode {
  const [sx, sy, sz] = size
  const pad = 0.003
  const side = sy + pad * 2
  const bottom = -sy / 2 + 0.0004

  const flaps = useMemo<FlapSpec[]>(
    () => [
      { key: 'px', position: [sx / 2 + pad, bottom, 0], rotY: 0, edge: sz + pad * 2, top: sx / 2 + 0.006, group: 0 },
      { key: 'nx', position: [-sx / 2 - pad, bottom, 0], rotY: Math.PI, edge: sz + pad * 2, top: sx / 2 + 0.006, group: 0 },
      { key: 'pz', position: [0, bottom + 0.0012, sz / 2 + pad], rotY: -Math.PI / 2, edge: sx + pad * 2, top: sz / 2 + 0.006, group: 1 },
      { key: 'nz', position: [0, bottom + 0.0012, -sz / 2 - pad], rotY: Math.PI / 2, edge: sx + pad * 2, top: sz / 2 + 0.006, group: 1 },
    ],
    [sx, sz, pad, bottom],
  )

  const materials = useMemo(
    () => ({
      base: makeBubbleMaterial(sx + pad * 2, sz + pad * 2, true),
      side: flaps.map((f) => makeBubbleMaterial(side, f.edge, true)),
      top: flaps.map((f) => makeBubbleMaterial(f.top, f.edge, true)),
      tape: makeTapeMaterial(),
    }),
    [flaps, sx, sz, side],
  )
  useEffect(
    () => () => {
      materials.base.map?.dispose()
      materials.base.dispose()
      for (const m of [...materials.side, ...materials.top]) {
        m.map?.dispose()
        m.dispose()
      }
      materials.tape.dispose()
    },
    [materials],
  )

  const sideRefs = useRef<(Group | null)[]>([])
  const topRefs = useRef<(Group | null)[]>([])
  const tapeTop = useRef<Mesh>(null)
  const tapeDrops = useRef<Group>(null)
  const clock = useMemo(() => new StepClock(), [])
  useEffect(() => {
    clock.reset()
  }, [clock, index])

  useFrame((_, dt) => {
    const elapsed = clock.tick(dt)
    const wrapP = mode === 'wrap' ? Math.min(1, elapsed / STEP_SECONDS.wrap) : 1
    const tapeP = mode === 'tape' ? Math.min(1, elapsed / STEP_SECONDS.tape) : 0
    flaps.forEach((flap, i) => {
      const from = flap.group === 0 ? 0.1 : 0.52
      const t = easeInOut(MathUtils.clamp((wrapP - from) / 0.36, 0, 1))
      // Nửa đầu: mép dựng đứng quanh thân món; nửa sau: gập phủ lên mặt trên.
      const sideAngle = (Math.PI / 2) * Math.min(1, t * 2)
      const topAngle = (Math.PI / 2) * Math.max(0, t * 2 - 1)
      const s = sideRefs.current[i]
      const tp = topRefs.current[i]
      if (s) s.rotation.z = sideAngle
      if (tp) tp.rotation.z = topAngle
    })
    const strip = tapeTop.current
    if (strip) {
      strip.visible = tapeP > 0.01
      strip.scale.y = Math.max(0.001, easeInOut(Math.min(1, tapeP / 0.7)))
    }
    if (tapeDrops.current) tapeDrops.current.visible = tapeP > 0.7
  })

  return (
    <group>
      {/* Tấm xốp trải dưới món. */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, bottom, 0]} material={materials.base}>
        <planeGeometry args={[sx + pad * 2, sz + pad * 2]} />
      </mesh>
      {flaps.map((flap, i) => (
        <group key={flap.key} position={flap.position} rotation={[0, flap.rotY, 0]}>
          <group
            ref={(g) => {
              sideRefs.current[i] = g
            }}
          >
            <mesh rotation={[-Math.PI / 2, 0, 0]} position={[side / 2, 0, 0]} material={materials.side[i]}>
              <planeGeometry args={[side, flap.edge]} />
            </mesh>
            <group
              position={[side, 0, 0]}
              ref={(g) => {
                topRefs.current[i] = g
              }}
            >
              <mesh rotation={[-Math.PI / 2, 0, 0]} position={[flap.top / 2, 0, 0]} material={materials.top[i]}>
                <planeGeometry args={[flap.top, flap.edge]} />
              </mesh>
            </group>
          </group>
        </group>
      ))}
      {mode === 'tape' ? (
        <>
          <TapeBand size={size} material={materials.tape} topRef={tapeTop} dropsRef={tapeDrops} />
          <SilentBoundary>
            <Suspense fallback={null}>
              <Piece kind="tape_roll" position={[sx / 2 + 0.07, bottom, 0.02]} />
            </Suspense>
          </SilentBoundary>
        </>
      ) : null}
    </group>
  )
}

// ---------------------------------------------------------------------------
// Bước gập nắp: lấp chỗ trống, vách ngăn, giấy lót, dán tem
// ---------------------------------------------------------------------------

export function CloseMaterials({
  settled = false,
  closing = true,
  closed = false,
  counts,
  placements,
  inner,
  innerSize,
  outerSize,
  floorY,
  index,
}: {
  counts: Map<MaterialKind, number>
  placements: PackingPlacement[]
  inner: PackingMm
  innerSize: Vec3
  outerSize: Vec3
  /** Độ dày đáy thùng: lòng thùng nằm cao hơn mặt bàn chừng đó. */
  floorY: number
  index: number
  /** Đã chèn ở bước trước: hiện nằm yên, không rơi lại. */
  settled?: boolean
  /** Đang gập nắp: lúc này mới dán tem dễ vỡ lên nắp. */
  closing?: boolean
  /** Nắp đã đóng từ bước trước (bước dán tem, bước kho tự thêm): tem dễ vỡ vẫn nằm trên nắp. */
  closed?: boolean
}): ReactNode {
  const stackTop = useMemo(
    () => placements.reduce((top, p) => Math.max(top, (p.z + p.dz) * MM), 0),
    [placements],
  )

  const fills = useMemo(() => {
    const pillows = Math.min(counts.get('air_pillow') ?? 0, 8)
    const kraft = Math.min(counts.get('kraft_paper') ?? 0, 3)
    // Giấy vò xen đều giữa các gối hơi (2 gối + 1 giấy → gối, giấy, gối).
    const wanted: FillKind[] = Array.from({ length: pillows + kraft }, () => 'air_pillow' as const)
    for (let j = 0; j < kraft; j++) wanted[Math.floor(((j + 0.5) * wanted.length) / kraft)] = 'kraft_paper'
    if (wanted.length === 0) return []
    const slots = fillSlots(placements, inner, wanted)
    return wanted.map((kind, i) => {
      const [nw] = NATURAL[kind]
      const slot = slots[i]
      // Nhét xuống khe: bắt đầu trên miệng thùng, trượt thẳng xuống tới đáy khe.
      if (slot) return { kind, position: slot.center, scale: 1, fit: slot, lift: innerSize[1] + 0.04 - (slot.center[1] - slot.size[1] / 2) }
      // Thùng không còn khe ≥ 15 mm: đặt lên mặt chồng hàng, dàn đều theo chiều dài thùng.
      const x = (((i % 4) + 0.5) / 4 - 0.5) * innerSize[0] * 0.8
      return { kind, position: [x, stackTop, 0] as Vec3, scale: Math.min(1, (innerSize[0] * 0.2) / nw), fit: undefined, lift: 0.07 }
    })
  }, [counts, placements, inner, innerSize, stackTop])

  const divider = useMemo(
    () => (counts.has('corrugated_divider') ? dividerSpot(placements, inner) : null),
    [counts, placements, inner],
  )

  // Giấy lót phủ sau cùng, trên cả hàng lẫn món vừa chèn (không để gối hơi lòi lên trên giấy).
  const tissueY = fills.reduce((y, f) => (f.fit ? Math.max(y, f.position[1] + f.fit.size[1] / 2) : y), stackTop)
  const tissueScale = Math.min(1, (innerSize[0] * 0.95) / NATURAL.tissue_paper[0], (innerSize[2] * 0.95) / NATURAL.tissue_paper[1])

  const labelRef = useRef<Group>(null)
  const clock = useMemo(() => new StepClock(), [])
  useEffect(() => {
    clock.reset()
  }, [clock, index])
  useFrame((_, dt) => {
    const elapsed = clock.tick(dt)
    if (labelRef.current) labelRef.current.visible = closed || (closing && elapsed / STEP_SECONDS.close > 0.7)
  })

  const labelScale = Math.min(1, (outerSize[0] * 0.4) / NATURAL.fragile_tape[0])

  return (
    <>
      {/* Vật tư nằm trong lòng thùng (hệ gốc = tâm đáy lòng thùng). */}
      <group position={[0, floorY, 0]}>
        {divider ? (
          <SilentBoundary>
            <Suspense fallback={null}>
              <Drop delay={settled ? -1 : 0.1} index={index}>
                <DividerPiece spot={divider} />
              </Drop>
            </Suspense>
          </SilentBoundary>
        ) : null}
        {fills.map((f, i) => (
          <SilentBoundary key={`${f.kind}-${String(i)}`}>
            <Suspense fallback={null}>
              <Drop delay={settled ? -1 : 0.15 + i * Math.min(0.25, (STEP_SECONDS.fill - 0.9) / Math.max(1, fills.length - 1))} index={index} height={f.lift} seconds={f.fit ? 0.6 : 0.45}>
                <Piece kind={f.kind} position={f.position} scale={f.scale} fit={f.fit} />
              </Drop>
            </Suspense>
          </SilentBoundary>
        ))}
        {counts.has('tissue_paper') ? (
          <SilentBoundary>
            <Suspense fallback={null}>
              <Drop delay={settled ? -1 : STEP_SECONDS.fill - 0.5} index={index}>
                <Piece kind="tissue_paper" position={[0, tissueY + 0.001, 0]} scale={tissueScale} />
              </Drop>
            </Suspense>
          </SilentBoundary>
        ) : null}
      </group>
      {/* Tem dán lên nắp thùng khi đã gập (hệ cảnh, không tính cao đáy). */}
      {counts.has('fragile_tape') ? (
        <group ref={labelRef} visible={false} position={[0, outerSize[1] + 0.0018, outerSize[2] * 0.2]}>
          <SilentBoundary>
            <Suspense fallback={null}>
              <Piece kind="fragile_tape" position={[0, 0, 0]} scale={labelScale} />
            </Suspense>
          </SilentBoundary>
        </group>
      ) : null}
    </>
  )
}

function DividerPiece({ spot }: { spot: NonNullable<ReturnType<typeof dividerSpot>> }): ReactNode {
  const [nw, nd] = NATURAL.corrugated_divider
  const [sx, sy, sz] = spot.size
  if (spot.facing === 'h') {
    return <Piece kind="corrugated_divider" position={spot.position} scale={[sx / nw, 1, sz / nd]} />
  }
  if (spot.facing === 'x') {
    // Tấm đứng, vuông góc trục x: cạnh dài của model chạy theo chiều cao.
    return (
      <Piece
        kind="corrugated_divider"
        position={spot.position}
        rotation={[0, 0, Math.PI / 2]}
        scale={[sy / nw, 1, sz / nd]}
      />
    )
  }
  return (
    <Piece
      kind="corrugated_divider"
      position={spot.position}
      rotation={[Math.PI / 2, 0, 0]}
      scale={[sx / nw, 1, sy / nd]}
    />
  )
}
