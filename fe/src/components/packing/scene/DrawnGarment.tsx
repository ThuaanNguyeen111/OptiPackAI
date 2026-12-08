import { useContext, useEffect, useMemo, useRef, type ReactNode } from 'react'
import { useFrame } from '@react-three/fiber'
import { Edges } from '@react-three/drei'
import { DoubleSide, ExtrudeGeometry, MathUtils, MeshLambertMaterial, Shape, type Group, type Mesh } from 'three'
import { MM, STEP_SECONDS, type PackStep, type PackStepKind, type Vec3 } from '../../../utils/packing-layout'
import { foldPoseAt } from '../../../utils/fold-pose'
import {
  garmentFoldAt,
  layerThickness,
  spreadOf,
  type GarmentPattern,
  type Outline,
} from '../../../utils/garment-fold'
import { categoryColor } from '../product-models'
import { DrawnBlock } from './DrawnItem'
import { artFor, collarOnSide, zipOverlayTexture } from './item-art'
import { MaterialLooks } from './material-model-overrides'
import { StepClock, easeInOut } from './model-rigs'

const EDGE = '#5b6f74'

function useStepProgress(index: number, seconds: number): { next: (dt: number) => number } {
  const clock = useMemo(() => new StepClock(), [])
  useEffect(() => {
    clock.reset()
  }, [clock, index])
  return { next: (dt) => Math.min(1, clock.tick(dt) / Math.max(seconds, 1e-6)) }
}

/** Mảnh vải phẳng: x ra ngoài từ bản lề (theo `dir`), z xuống gấu, mặt đáy ở y = 0. */
function Panel({ outline, dir, width, depth, thick, color }: {
  outline: Outline
  dir: 1 | -1
  width: number
  depth: number
  thick: number
  color: string
}): ReactNode {
  const geometry = useMemo(() => {
    const shape = new Shape()
    outline.forEach(([a, v], i) => {
      // Hình vẽ trong mặt phẳng xy rồi xoay nằm xuống: y của hình = z của món.
      if (i === 0) shape.moveTo(a * width * dir, v * depth)
      else shape.lineTo(a * width * dir, v * depth)
    })
    const g = new ExtrudeGeometry(shape, { depth: thick, bevelEnabled: false })
    g.rotateX(Math.PI / 2)
    g.translate(0, thick, 0)
    return g
  }, [outline, dir, width, depth, thick])
  useEffect(() => () => geometry.dispose(), [geometry])
  return (
    <mesh geometry={geometry}>
      <meshLambertMaterial color={color} />
      <Edges color={EDGE} threshold={20} />
    </mesh>
  )
}

/** Bước gấp: món trải úp → gấp mép, gập gấu → lật ngửa. */
function FoldingGarment({ category, pattern, size, index, areaSize }: {
  category: string
  pattern: GarmentPattern
  size: Vec3
  index: number
  areaSize: number
}): ReactNode {
  const turned = collarOnSide(size[0], size[2], artFor(category)?.shortEdge ?? false)
  // Hệ của món: cổ áo ở −z. Cổ nằm phía −x của gói thì xoay cả món 90°.
  const local: Vec3 = turned ? [size[2], size[1], size[0]] : size
  const [w, t, d] = local
  const e = layerThickness(pattern, t)
  const color = categoryColor(category)
  const spread = spreadOf(pattern, local)
  const startScale = Math.min(1, (areaSize * 0.94) / spread.span)
  const progress = useStepProgress(index, STEP_SECONDS.fold)
  const stage = useRef<Group>(null)
  const loose = useRef<Group>(null)
  const packed = useRef<Group>(null)
  const hem = useRef<Group>(null)
  const sides = useRef<(Group | null)[]>([])
  useFrame((_, dt) => {
    const f = garmentFoldAt(pattern, progress.next(dt))
    const s = MathUtils.lerp(startScale, 1, f.settle)
    const g = stage.current
    if (!g) return
    g.scale.setScalar(s)
    g.rotation.z = f.flip
    g.position.set(
      -spread.center[0] * s * (1 - f.settle),
      -(t / 2) * (1 - s) + Math.sin(f.flip) * (w / 2),
      -spread.center[1] * s * (1 - f.settle),
    )
    // Gấp xong mới lật: từ đây là gói liền khối, không còn khe giữa các mảnh.
    if (loose.current) loose.current.visible = f.settle < 1
    if (packed.current) packed.current.visible = f.settle >= 1
    if (hem.current) hem.current.rotation.x = -f.hem
    // Mỗi mảnh hông có một nhóm ở hàng trên và một nhóm ở hàng gấu, cùng góc.
    sides.current.forEach((side, i) => {
      const at = i % pattern.sides.length
      if (side) side.rotation.z = (f.sides[at] ?? 0) * (pattern.sides[at]?.dir ?? 1)
    })
  })
  const row = (part: 'top' | 'bottom', base: number): ReactNode =>
    pattern.sides.map((side, i) => {
      const outline = side[part]
      if (!outline) return null
      return (
        // Bản lề ở mép thân, ngang mặt trên của lớp thân.
        <group
          key={`${part}${String(side.dir)}`}
          position={[(side.dir * w) / 2, base + e, 0]}
          ref={(g) => {
            sides.current[(part === 'top' ? 0 : pattern.sides.length) + i] = g
          }}
        >
          <group position={[0, -e, 0]}>
            <Panel outline={outline} dir={side.dir} width={side.width * w * 0.99} depth={d} thick={e} color={color} />
          </group>
        </group>
      )
    })
  return (
    <group rotation={[0, turned ? Math.PI / 2 : 0, 0]}>
      <group ref={stage}>
        {/* Nằm úp: mặt có cổ áo quay xuống, lật lên là mặt trên của gói. */}
        <group ref={packed} visible={false}>
          <DrawnBlock category={category} size={local} zip={false} under={{ size: local, flipAxis: 'z' }} plainTop />
        </group>
        <group ref={loose}>
        <mesh position={[0, -t / 2 + e / 2, 0]}>
          <boxGeometry args={[w, e, d]} />
          <meshLambertMaterial color={color} />
          <Edges color={EDGE} />
        </mesh>
        <group position={[0, 0, -d / 2]}>{row('top', -t / 2)}</group>
        {pattern.rows === 2 ? (
          // Bản lề gập gấu: ngang mặt trên của hai lớp đã gấp.
          <group ref={hem} position={[0, -t / 2 + e * 2, d / 2]}>
            <mesh position={[0, -e * 1.5, d / 2]}>
              <boxGeometry args={[w, e, d]} />
              <meshLambertMaterial color={color} />
              <Edges color={EDGE} />
            </mesh>
            {row('bottom', -e * 2)}
          </group>
        ) : null}
        </group>
      </group>
    </group>
  )
}

const ZIP_MARGIN = 0.008

/** Bước túi zip: túi trượt vào ôm gói, kéo khoá, rồi ôm sát thành gói có mép khoá. */
function ZippingGarment({ category, size, index, code }: { category: string; size: Vec3; index: number; code?: string }): ReactNode {
  const look = useContext(MaterialLooks)[code ?? '']
  const opacity = look?.opacity ?? 0.34
  const turned = collarOnSide(size[0], size[2], artFor(category)?.shortEdge ?? false)
  const [w, t, d]: Vec3 = turned ? [size[2], size[1], size[0]] : size
  const progress = useStepProgress(index, STEP_SECONDS.zip)
  const bag = useRef<Group>(null)
  const slider = useRef<Mesh>(null)
  const closed = useRef<Mesh>(null)
  const bw = w + ZIP_MARGIN * 2
  const bt = t + 0.004
  const bd = d + 0.03
  const film = useMemo(
    () => new MeshLambertMaterial({ color: look?.color ?? '#cfe6ea', transparent: true, opacity, depthWrite: false, side: DoubleSide }),
    [look?.color, opacity],
  )
  const mark = useMemo(
    () => new MeshLambertMaterial({ map: zipOverlayTexture(w / MM, d / MM), transparent: true, opacity: 0, depthWrite: false }),
    [w, d],
  )
  const mouth = useMemo(() => new MeshLambertMaterial({ visible: false }), [])
  useEffect(() => () => film.dispose(), [film])
  useEffect(() => () => mouth.dispose(), [mouth])
  useEffect(
    () => () => {
      mark.map?.dispose()
      mark.dispose()
    },
    [mark],
  )
  useFrame((_, dt) => {
    const p = progress.next(dt)
    const slide = easeInOut(p / 0.5)
    const zipped = easeInOut((p - 0.52) / 0.34)
    const settle = easeInOut((p - 0.88) / 0.12)
    if (bag.current) {
      bag.current.position.z = (1 - slide) * (d + 0.04)
      bag.current.visible = settle < 1
      bag.current.scale.set(MathUtils.lerp(1, w / bw, settle), 1, MathUtils.lerp(1, d / bd, settle))
    }
    fade(film, opacity * Math.min(1, p / 0.08) * (1 - settle))
    fade(mark, settle)
    if (slider.current) slider.current.position.x = MathUtils.lerp(-bw / 2, bw / 2 - 0.02, zipped)
    if (closed.current) {
      closed.current.scale.x = Math.max(0.001, zipped)
      closed.current.position.x = MathUtils.lerp(-bw / 2, 0, zipped)
    }
  })
  // Miệng túi quay về phía cổ áo (−z).
  const zipZ = -bd / 2 + 0.007
  return (
    <>
      <DrawnBlock category={category} size={size} zip={false} />
      <group rotation={[0, turned ? Math.PI / 2 : 0, 0]}>
        <mesh material={mark} position={[0, t / 2 + 0.0006, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[w, d]} />
        </mesh>
        <group ref={bag}>
          <mesh material={[film, film, film, film, film, mouth]}>
            <boxGeometry args={[bw, bt, bd]} />
            <Edges color="#6fa3ad" />
          </mesh>
          <mesh position={[0, bt / 2, zipZ]}>
            <boxGeometry args={[bw, 0.0016, 0.007]} />
            <meshLambertMaterial color="#b9dbe2" />
          </mesh>
          <mesh ref={closed} position={[0, bt / 2 + 0.0008, zipZ]}>
            <boxGeometry args={[bw, 0.002, 0.0055]} />
            <meshLambertMaterial color="#5f9aa6" />
          </mesh>
          <mesh ref={slider} position={[0, bt / 2 + 0.002, zipZ]}>
            <boxGeometry args={[0.01, 0.005, 0.014]} />
            <meshLambertMaterial color="#3b7c8a" />
            <Edges color={EDGE} />
          </mesh>
        </group>
      </group>
    </>
  )
}

function fade(material: MeshLambertMaterial, opacity: number): void {
  material.opacity = opacity
}

/** Gập đôi: nửa phía + lật lên đè nửa kia; mặt lật lên mang nét vẽ của gói sau khi gập. */
function HalfFoldingGarment({ category, steps, index, item, size, zip }: {
  category: string
  steps: PackStep[]
  index: number
  item: number
  size: Vec3
  zip: boolean
}): ReactNode {
  const start = foldPoseAt(steps, index, item, size, 0)
  const onX = start.bend?.axis === 0
  const before: Vec3 = [size[0] * start.scale[0], size[1] * start.scale[1], size[2] * start.scale[2]]
  const length = before[onX ? 0 : 2] / 2
  const thick = before[1]
  const half: Vec3 = onX ? [length, thick, before[2]] : [before[0], thick, length]
  const after: Vec3 = [half[0], thick * 2, half[2]]
  const along = (n: number, y: number): Vec3 => (onX ? [n, y, 0] : [0, y, n])
  const whole = useRef<Group>(null)
  const flap = useRef<Group>(null)
  const kind = steps[index]?.kind ?? 'halfFold'
  const progress = useStepProgress(index, STEP_SECONDS[kind])
  useFrame((_, dt) => {
    const pose = foldPoseAt(steps, index, item, size, easeInOut(progress.next(dt)))
    whole.current?.position.set(pose.position[0], pose.position[1] + thick / 2, pose.position[2])
    const angle = pose.bend?.angle ?? 0
    flap.current?.rotation.set(onX ? 0 : -angle, 0, onX ? angle : 0)
  })
  const crop = (from: number): { x: [number, number]; z: [number, number] } =>
    onX ? { x: [from, 0.5], z: [0, 1] } : { x: [0, 1], z: [from, 0.5] }
  return (
    <group ref={whole}>
      <DrawnBlock category={category} size={half} artSize={before} crop={crop(0)} zip={zip} position={along(-length / 2, -thick / 2)} />
      <group ref={flap}>
        <DrawnBlock
          category={category}
          size={half}
          artSize={before}
          crop={crop(0.5)}
          zip={zip}
          under={{ size: after, flipAxis: onX ? 'z' : 'x' }}
          position={along(length / 2, -thick / 2)}
        />
      </group>
    </group>
  )
}

/** Quần áo trong hướng dẫn: mọi bước đều vẽ, khung cuối bước này trùng khung đầu bước sau. `size` = gói nằm phẳng. */
export function DrawnGarment({ category, pattern, size, steps, index, item, kind, areaSize, zipCode }: {
  category: string
  pattern: GarmentPattern
  size: Vec3
  steps: PackStep[]
  index: number
  item: number
  /** Thao tác đang làm trên món này; không có = đang nằm trong thùng. */
  kind: PackStepKind | undefined
  areaSize: number
  zipCode?: string
}): ReactNode {
  const { scale, position } = foldPoseAt(steps, index, item, size, 0)
  const current: Vec3 = [size[0] * scale[0], size[1] * scale[1], size[2] * scale[2]]
  return (
    <>
      {kind === 'fold' ? (
        <group position={position}>
          <FoldingGarment category={category} pattern={pattern} size={current} index={index} areaSize={areaSize} />
        </group>
      ) : kind === 'zip' ? (
        <group position={position}>
          <ZippingGarment category={category} size={current} index={index} code={zipCode} />
        </group>
      ) : kind === 'halfFold' || kind === 'zipFold' ? (
        <HalfFoldingGarment category={category} steps={steps} index={index} item={item} size={size} zip={Boolean(zipCode)} />
      ) : (
        <DrawnBlock category={category} size={size} zip={Boolean(zipCode)} />
      )}
    </>
  )
}
