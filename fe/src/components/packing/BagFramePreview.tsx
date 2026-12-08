import { Suspense, useEffect, useMemo, useRef, type ReactNode } from 'react'
import { Canvas, useFrame } from '@react-three/fiber'
import { OrbitControls, useGLTF } from '@react-three/drei'
import type { Group, Mesh } from 'three'
import { MAILER_MODEL } from './product-models'
import { MailerRig, StepClock, measureVisible } from './scene/model-rigs'
import { StudioLight } from './scene/StudioLight'
import { illustrate } from './scene/flat-style'
import { applyTint, previewProgress } from './scene/material-look'
import { DEFAULT_MATERIAL_LOOK, type MaterialLook } from '../../api/packaging-materials.api'

/**
 * Túi niêm phong: file mailer.glb co theo khổ trải (rộng × dài).
 * Gập = phồng → gập nắp dán → dán tem; tắt gập thì chỉ phồng lên.
 */
function Mailer({
  url,
  widthM,
  lengthM,
  look,
  onBaseColor,
}: {
  url: string
  widthM: number
  lengthM: number
  look: MaterialLook
  onBaseColor?: (hex: string) => void
}): ReactNode {
  const gltf = useGLTF(url)
  const rig = useMemo(() => {
    const r = new MailerRig(gltf.scene, gltf.animations[0])
    illustrate(r.root)
    return r
  }, [gltf])
  const sx = widthM / rig.size.x
  const sz = lengthM / rig.size.z
  // Độ dày giữ tỉ lệ file gốc theo cạnh trung bình — API chỉ có khổ trải phẳng.
  const sy = (sx + sz) / 2
  const center = useMemo(() => measureVisible(rig.root).getCenter(rig.size.clone()), [rig])
  useEffect(() => {
    const base = applyTint(rig.root, look.color, ['pe_white'])
    if (base) onBaseColor?.(base)
  }, [rig, look.color, onBaseColor])
  const clock = useMemo(() => new StepClock(), [])
  useFrame((_, dt) => {
    const end = look.fold ? rig.end : rig.flapStart
    rig.setTime(end * previewProgress(look, clock.tick(dt)))
  })
  return (
    <group scale={[sx, sy, sz]}>
      <group position={[-center.x, -center.y, -center.z]}>
        <primitive object={rig.root} />
      </group>
    </group>
  )
}

const ZIP_BAND = 0.012
const ZIP_TRACK = 0.005
/** Gập đôi gần hết 180° để hai nửa không trùng mặt. */
const FOLD_ANGLE = Math.PI * 0.97

/**
 * Túi zip dựng bằng hình cơ bản (không có file riêng): hai lớp nilon theo khổ rộng × dài, đường khoá
 * gần miệng túi. Con trượt kéo kín khoá; bật gập thì sau đó nửa trên gập đôi xuống như khi gập túi
 * cho vào thùng.
 */
// eslint-disable-next-line no-restricted-syntax -- màu vật liệu Three.js là dữ liệu của cảnh, không phải màu giao diện
const ZIP_COLORS = { sheet: '#cfe6ea', track: '#b9dbe2', closed: '#5f9aa6', slider: '#3b7c8a' } as const

function ZipBag({ widthM, lengthM, look }: { widthM: number; lengthM: number; look: MaterialLook }): ReactNode {
  const closed = useRef<Mesh>(null)
  const slider = useRef<Mesh>(null)
  const topHalf = useRef<Group>(null)
  const clock = useMemo(() => new StepClock(), [])
  const half = widthM / 2
  const halfLen = lengthM / 2
  // Toạ độ trong nửa trên (gốc ở nếp gập giữa túi).
  const zipY = halfLen - Math.min(0.025, lengthM * 0.12)
  const color = look.color ?? ZIP_COLORS.sheet
  const opacity = look.opacity ?? 0.35
  useFrame((_, dt) => {
    const p = previewProgress(look, clock.tick(dt))
    const zip = look.fold ? Math.min(1, p * 2) : p
    const fold = look.fold ? Math.max(0, p * 2 - 1) : 0
    const z = Math.max(0.001, zip)
    if (closed.current) {
      closed.current.scale.x = z
      closed.current.position.x = -half + (widthM * z) / 2
    }
    if (slider.current) slider.current.position.x = -half + widthM * z
    if (topHalf.current) topHalf.current.rotation.x = -FOLD_ANGLE * fold
  })
  const sheet = (y: number, key: string): ReactNode =>
    [-1, 1].map((side) => (
      <mesh key={`${key}${String(side)}`} position={[0, y, side * 0.0015]}>
        <boxGeometry args={[widthM, halfLen, 0.0006]} />
        <meshLambertMaterial color={color} transparent opacity={opacity} depthWrite={false} />
      </mesh>
    ))
  return (
    <group>
      {sheet(-halfLen / 2, 'bottom')}
      <group ref={topHalf}>
        {sheet(halfLen / 2, 'top')}
        {/* Rãnh khoá còn mở. */}
        <mesh position={[0, zipY, 0]}>
          <boxGeometry args={[widthM, ZIP_BAND, ZIP_TRACK]} />
          <meshLambertMaterial color={ZIP_COLORS.track} transparent opacity={0.6} />
        </mesh>
        {/* Phần đã kéo kín. */}
        <mesh ref={closed} position={[-half, zipY, 0]}>
          <boxGeometry args={[widthM, ZIP_BAND * 1.05, ZIP_TRACK * 1.4]} />
          <meshLambertMaterial color={ZIP_COLORS.closed} />
        </mesh>
        <mesh ref={slider} position={[-half, zipY, 0]}>
          <boxGeometry args={[ZIP_BAND * 1.6, ZIP_BAND * 2.2, ZIP_TRACK * 3]} />
          <meshLambertMaterial color={ZIP_COLORS.slider} />
        </mesh>
      </group>
    </group>
  )
}

/**
 * Khung túi dùng chung, co giãn theo khổ trải của mã (mm). Túi zip dựng đứng để thấy đường khoá;
 * túi niêm phong nằm như trong hướng dẫn đóng gói.
 */
export function BagFramePreview({
  kind,
  widthMm,
  lengthMm,
  url = MAILER_MODEL,
  className = 'h-56',
  look = DEFAULT_MATERIAL_LOOK,
  onBaseColor,
}: {
  kind: 'zip' | 'mailer'
  widthMm: number
  lengthMm: number
  /** Túi niêm phong: file Admin đã gắn cho mã; thiếu = túi chuẩn. */
  url?: string
  className?: string
  look?: MaterialLook
  /** Báo màu gốc của file để ô chọn màu hiện đúng khi chưa chỉnh. */
  onBaseColor?: (hex: string) => void
}): ReactNode {
  const widthM = Math.max(widthMm, 10) / 1000
  const lengthM = Math.max(lengthMm, 10) / 1000
  const d = (Math.hypot(widthM, lengthM) / 2 / Math.tan((40 * Math.PI) / 360)) * 0.95
  const dir: [number, number, number] = kind === 'zip' ? [0.35, 0.2, 1] : [0.5, 0.8, 0.6]
  const n = Math.hypot(...dir)
  return (
    <div className={`${className} w-full overflow-hidden rounded-md border border-hairline bg-surface-2`}>
      <Canvas
        flat
        key={`${kind}-${String(widthMm)}x${String(lengthMm)}`}
        camera={{ position: [(dir[0] / n) * d, (dir[1] / n) * d, (dir[2] / n) * d], fov: 40, near: d / 100, far: d * 10 }}
        dpr={[1, 1.5]}
      >
        <StudioLight />
        <Suspense fallback={null}>
          {kind === 'zip' ? (
            <ZipBag widthM={widthM} lengthM={lengthM} look={look} />
          ) : (
            <Mailer url={url} widthM={widthM} lengthM={lengthM} look={look} onBaseColor={onBaseColor} />
          )}
        </Suspense>
        <OrbitControls makeDefault enablePan={false} target={[0, 0, 0]} />
      </Canvas>
    </div>
  )
}
