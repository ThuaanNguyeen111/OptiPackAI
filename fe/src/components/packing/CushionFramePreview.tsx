import { Suspense, useEffect, useLayoutEffect, useMemo, useRef, type ReactNode } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { OrbitControls, useGLTF } from '@react-three/drei'
import { Matrix4, Mesh, Vector3, type BufferAttribute, type Group, type Object3D } from 'three'
import { MATERIAL_MODELS } from './product-models'
import { StepClock, measureVisible } from './scene/model-rigs'
import { applyTint, cushionMotion, previewProgress, type CushionMotion } from './scene/material-look'
import { DEFAULT_MATERIAL_LOOK, type MaterialLook } from '../../api/packaging-materials.api'

type Sheet = { mesh: Mesh; rest: Float32Array; toRoot: Matrix4; fromRoot: Matrix4 }

const FOLD_ANGLE = Math.PI * 0.97
const _v = new Vector3()

/** Gập đôi tấm quanh đường giữa (trục z của khung gốc), làm trên CPU vì file không có xương. */
function foldSheets(sheets: Sheet[], hingeX: number, hingeY: number, angle: number): void {
  const c = Math.cos(angle)
  const s = Math.sin(angle)
  for (const { mesh, rest, toRoot, fromRoot } of sheets) {
    const pos = mesh.geometry.attributes.position as BufferAttribute
    for (let i = 0; i < pos.count; i++) {
      _v.fromArray(rest, i * 3).applyMatrix4(toRoot)
      if (_v.x > hingeX) {
        const dx = _v.x - hingeX
        const dy = _v.y - hingeY
        _v.set(hingeX + dx * c - dy * s, hingeY + dx * s + dy * c, _v.z)
      }
      _v.applyMatrix4(fromRoot)
      pos.setXYZ(i, _v.x, _v.y, _v.z)
    }
    pos.needsUpdate = true
  }
}

function Cushion({
  url,
  motion,
  look,
  onBaseColor,
}: {
  url: string
  motion: CushionMotion
  look: MaterialLook
  onBaseColor?: (hex: string) => void
}): ReactNode {
  const gltf = useGLTF(url)
  const { root, center, size, sheets } = useMemo(() => {
    const clone: Object3D = gltf.scene.clone(true)
    const box = measureVisible(clone)
    const list: Sheet[] = []
    if (motion === 'halfFold') {
      clone.updateMatrixWorld(true)
      const inv = new Matrix4().copy(clone.matrixWorld).invert()
      clone.traverse((obj) => {
        if (!(obj instanceof Mesh)) return
        // Hình học riêng để không làm méo file trong cache của useGLTF.
        obj.geometry = obj.geometry.clone()
        const toRoot = new Matrix4().multiplyMatrices(inv, obj.matrixWorld)
        list.push({ mesh: obj, rest: Float32Array.from(obj.geometry.attributes.position.array), toRoot, fromRoot: toRoot.clone().invert() })
      })
    }
    return { root: clone, center: box.getCenter(new Vector3()), size: box.getSize(new Vector3()), sheets: list }
  }, [gltf, motion])
  useEffect(() => {
    const base = applyTint(root, look.color)
    if (base) onBaseColor?.(base)
  }, [root, look.color, onBaseColor])
  // Khung nhìn theo cỡ thật của file; nới thêm vì vò giấy / lắp góc đi ra ngoài hộp bao lúc nghỉ.
  const getState = useThree((s) => s.get)
  useLayoutEffect(() => {
    const { camera } = getState()
    const controls = getState().controls as { target: Vector3; update: () => void } | null
    const radius = Math.max(1e-3, size.length() / 2) * 1.15
    const d = radius / Math.sin((40 * Math.PI) / 360)
    camera.position.copy(new Vector3(0.6, 0.7, 0.8).normalize().multiplyScalar(d))
    camera.near = d / 100
    camera.far = d * 10
    camera.lookAt(0, 0, 0)
    camera.updateProjectionMatrix()
    controls?.target.set(0, 0, 0)
    controls?.update()
  }, [getState, size])
  const move = useRef<Group>(null)
  const clock = useMemo(() => new StepClock(), [])
  useFrame((_, dt) => {
    const p = look.fold ? previewProgress(look, clock.tick(dt)) : motion === 'halfFold' ? 0 : 1
    const g = move.current
    if (!g) return
    g.scale.set(1, 1, 1)
    g.position.set(0, 0, 0)
    g.rotation.set(0, 0, 0)
    switch (motion) {
      case 'halfFold':
        foldSheets(sheets, center.x, center.y + size.y / 2, FOLD_ANGLE * p)
        break
      case 'inflate':
        // Bơm gối hơi: dẹt → phồng.
        g.scale.set(1.06 - 0.06 * p, 0.12 + 0.88 * p, 1.06 - 0.06 * p)
        break
      case 'crumple':
        // Vò giấy: tờ phẳng → cục giấy.
        g.scale.set(1.8 - 0.8 * p, 0.08 + 0.92 * p, 1.8 - 0.8 * p)
        break
      case 'fitCorner': {
        // Lắp xốp góc: trượt chéo vào góc thùng.
        const away = (1 - p) * Math.max(size.x, size.y, size.z) * 1.2
        g.position.set(away, away, away)
        break
      }
      case 'stick':
        // Dán tem: nghiêng lên rồi áp phẳng xuống.
        g.rotation.x = -(1 - p) * 1.1
        g.position.y = (1 - p) * size.z * 0.4
        break
    }
  })
  return (
    <group ref={move}>
      <group position={[-center.x, -center.y, -center.z]}>
        <primitive object={root} />
      </group>
    </group>
  )
}

/**
 * Vật liệu chống sốc: file theo loại (hoặc file Admin gắn), diễn cách dùng thật — gấp đôi tấm, bơm
 * gối hơi, vò giấy, lắp xốp góc, dán tem.
 */
export function CushionFramePreview({
  type,
  url,
  className = 'h-56',
  look = DEFAULT_MATERIAL_LOOK,
  onBaseColor,
}: {
  type: string
  url?: string
  className?: string
  look?: MaterialLook
  /** Báo màu gốc của file để ô chọn màu hiện đúng khi chưa chỉnh. */
  onBaseColor?: (hex: string) => void
}): ReactNode {
  const path = url ?? MATERIAL_MODELS[type]
  if (!path) return null
  return (
    <div className={`${className} w-full overflow-hidden rounded-md border border-hairline bg-surface-2`}>
      <Canvas
        key={path}
        camera={{ position: [0.3, 0.3, 0.3], fov: 40 }}
        dpr={[1, 1.5]}
      >
        <ambientLight intensity={0.8} />
        <directionalLight position={[2, 3, 2]} intensity={1.2} />
        <Suspense fallback={null}>
          <Cushion url={path} motion={cushionMotion(type)} look={look} onBaseColor={onBaseColor} />
        </Suspense>
        <OrbitControls makeDefault enablePan={false} target={[0, 0, 0]} />
      </Canvas>
    </div>
  )
}
