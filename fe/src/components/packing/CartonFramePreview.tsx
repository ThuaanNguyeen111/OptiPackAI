import { Suspense, useEffect, useMemo, type ReactNode } from 'react'
import { Canvas, useFrame } from '@react-three/fiber'
import { OrbitControls, useGLTF } from '@react-three/drei'
import { CartonRig, StepClock } from './scene/model-rigs'
import { applyTint, previewProgress } from './scene/material-look'
import { DEFAULT_MATERIAL_LOOK, type MaterialLook } from '../../api/packaging-materials.api'

function Carton({
  url,
  outerM,
  look,
  onBaseColor,
}: {
  url: string
  outerM: [number, number, number]
  look: MaterialLook
  onBaseColor?: (hex: string) => void
}): ReactNode {
  const gltf = useGLTF(url)
  const [x, y, z] = outerM
  const rig = useMemo(() => new CartonRig(gltf.scene, [x, y, z], 0.9), [gltf, x, y, z])
  const clock = useMemo(() => new StepClock(), [])
  useEffect(() => {
    const base = applyTint(rig.root, look.color)
    if (base) onBaseColor?.(base)
  }, [rig, look.color, onBaseColor])
  // Gập = 4 nắp gập vào; tắt gập thì thùng đứng mở.
  useFrame((_, dt) => rig.setClose(look.fold ? previewProgress(look, clock.tick(dt)) : 0))
  return (
    <group scale={rig.scale}>
      <group position={rig.offset}>
        <primitive object={rig.root} />
      </group>
    </group>
  )
}

/**
 * Khung thùng dùng chung, co giãn theo kích thước NGOÀI của mã thùng (mm) — đúng hình sẽ thấy
 * trong hướng dẫn đóng gói 3D. Nắp gập lặp lại để Admin thấy thùng có nắp.
 */
export function CartonFramePreview({
  url,
  outerMm,
  className = 'h-56',
  look = DEFAULT_MATERIAL_LOOK,
  onBaseColor,
}: {
  url: string
  outerMm: [number, number, number]
  className?: string
  look?: MaterialLook
  /** Báo màu gốc của file để ô chọn màu hiện đúng khi chưa chỉnh. */
  onBaseColor?: (hex: string) => void
}): ReactNode {
  const outerM: [number, number, number] = [outerMm[0] / 1000, outerMm[2] / 1000, outerMm[1] / 1000]
  // Không dùng Center/Bounds: chúng đo hộp bao lúc nắp đang mở nên tâm xoay lệch khỏi thùng.
  // Rig đặt đáy thùng ở y=0, tâm x/z ở 0 → hạ nửa chiều cao để tâm thùng trùng gốc toạ độ.
  const reach = Math.hypot(...outerM)
  const d = (reach / 2 / Math.tan((40 * Math.PI) / 360)) * 1.25
  const dir: [number, number, number] = [0.6, 0.5, 0.7]
  const n = Math.hypot(...dir)
  return (
    <div className={`${className} w-full overflow-hidden rounded-md border border-hairline bg-surface-2`}>
      <Canvas
        key={outerM.join('x')}
        camera={{ position: [(dir[0] / n) * d, (dir[1] / n) * d, (dir[2] / n) * d], fov: 40, near: d / 100, far: d * 10 }}
        dpr={[1, 1.5]}
      >
        <ambientLight intensity={0.8} />
        <directionalLight position={[2, 3, 2]} intensity={1.2} />
        <Suspense fallback={null}>
          <group position={[0, -outerM[1] / 2, 0]}>
            <Carton url={url} outerM={outerM} look={look} onBaseColor={onBaseColor} />
          </group>
        </Suspense>
        <OrbitControls makeDefault enablePan={false} target={[0, 0, 0]} />
      </Canvas>
    </div>
  )
}
