import { Component, Suspense, useEffect, useLayoutEffect, useMemo, useState, type ReactNode } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { OrbitControls, useGLTF } from '@react-three/drei'
import { AnimationMixer, LoopPingPong, Vector3, type Object3D } from 'three'
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { measureVisible } from './scene/model-rigs'
import {
  getModelSuggestions,
  listProductModels,
  distortion,
  modelFitsCategory,
  type ModelSuggestion,
  type ProductModelRow,
} from '../../api/product-models.api'
import { buildPrimitive, type PrimitiveSpec } from './scene/primitives'
import { illustrate } from './scene/flat-style'
import { FloorShadow, StudioLight } from './scene/StudioLight'
import { Select } from '../ui/Select'

/** AOFP-352 — ngưỡng méo (spec Q13): giãn lệch trục quá 35% thì nhắc kiểm tra hình. */
const DISTORTION_NOTE = 0.35

const REASON: Record<ModelSuggestion['reason'], { vi: string; en: string }> = {
  same_product: { vi: 'cùng hàng ở sàn khác', en: 'same product, other channel' },
  same_style: { vi: 'cùng mã mẫu', en: 'same style' },
  category: { vi: 'theo loại', en: 'by category' },
}

class PreviewBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true }
  }
  render(): ReactNode {
    return this.state.failed ? null : this.props.children
  }
}

const FOV = 40
const VIEW = new Vector3(0.6, 0.5, 0.7).normalize()

/** Khoảng cách camera gần nhất mà hộp `size` vẫn nằm trọn khung khi xoay quanh trục đứng. */
function orbitDistance(size: Vector3, aspect: number): number {
  const tan = Math.tan((FOV * Math.PI) / 360)
  const sin = VIEW.y
  const cos = Math.sqrt(1 - sin * sin)
  const r = Math.hypot(size.x, size.z) / 2
  const h = size.y / 2
  const vertical = [r, -r].flatMap((z) => [h, -h].map((y) => Math.abs(y * cos - z * sin) / tan + z * cos + y * sin))
  return Math.max(...vertical, r / (tan * aspect) + h * sin) * 1.06
}

/**
 * Đặt tâm hộp bao của vật trùng gốc toạ độ, camera nhìn vào gốc → vật nằm giữa khung và xoay quanh chính nó.
 * Không dùng Bounds/Center của drei: chúng đo lệch với file có nhiều mảnh / mesh có xương.
 */
function Framed({
  object,
  scale = [1, 1, 1],
  moving = false,
}: {
  object: Object3D
  scale?: [number, number, number]
  /** File có hoạt ảnh: chừa chỗ theo quả cầu bao vì lúc gập vật cao hơn lúc đứng yên. */
  moving?: boolean
}): ReactNode {
  const getState = useThree((s) => s.get)
  const box = useMemo(() => measureVisible(object), [object])
  const center = useMemo(() => (box.isEmpty() ? new Vector3() : box.getCenter(new Vector3())), [box])
  const [sx, sy, sz] = scale
  useLayoutEffect(() => {
    const { camera, size: canvas } = getState()
    const controls = getState().controls as { target: Vector3; update: () => void } | null
    const size = box.isEmpty() ? new Vector3(1, 1, 1) : box.getSize(new Vector3())
    size.multiply(new Vector3(sx, sy, sz))
    const radius = Math.max(1e-3, size.length() / 2)
    const d = moving ? (radius / Math.sin((FOV * Math.PI) / 360)) * 1.05 : Math.max(1e-3, orbitDistance(size, canvas.width / canvas.height))
    camera.position.copy(VIEW).multiplyScalar(d)
    camera.near = d / 100
    camera.far = d * 10
    camera.lookAt(0, 0, 0)
    camera.updateProjectionMatrix()
    controls?.target.set(0, 0, 0)
    controls?.update()
  }, [box, getState, moving, sx, sy, sz])
  const extent = box.isEmpty() ? new Vector3(1, 1, 1) : box.getSize(new Vector3()).multiply(new Vector3(sx, sy, sz))
  const longest = Math.max(extent.x, extent.y, extent.z)
  return (
    <>
      <FloorShadow y={-extent.y * 0.505} scale={longest * 2} far={longest} resolution={256} />
      <group scale={scale}>
        <group position={[-center.x, -center.y, -center.z]}>
          <primitive object={object} />
        </group>
      </group>
    </>
  )
}

function GlbPreview({
  url,
  animate,
  onHasClip,
}: {
  url: string
  animate: boolean
  onHasClip: (has: boolean) => void
}): ReactNode {
  const gltf = useGLTF(url)
  // SkeletonUtils.clone: clone(true) thường làm mesh có xương (áo có bước gập) mất liên kết khung xương.
  const scene = useMemo(() => illustrate(cloneSkinned(gltf.scene)), [gltf])
  const clip = gltf.animations[0]
  const mixer = useMemo(() => new AnimationMixer(scene), [scene])
  useEffect(() => {
    onHasClip(Boolean(clip))
    if (!animate || !clip) return
    // Chạy tới rồi chạy lùi (gập → mở → gập…) để vòng lặp không bị giật về đầu.
    const action = mixer.clipAction(clip).setLoop(LoopPingPong, Infinity)
    action.play()
    return () => {
      action.stop()
    }
  }, [animate, clip, mixer, onHasClip])
  useFrame((_, dt) => mixer.update(dt))
  return <Framed object={scene} moving={Boolean(clip)} />
}

function PrimitivePreview({ spec, dims }: { spec: PrimitiveSpec; dims: [number, number, number] }): ReactNode {
  const object = useMemo(() => illustrate(buildPrimitive(spec)), [spec])
  const [l, w, h] = dims.map((d) => (d > 0 ? d : 10))
  return <Framed object={object} scale={[l ?? 10, h ?? 10, w ?? 10]} />
}

export function ModelPreview({
  model,
  dimsCm,
  className = 'h-40',
  animate: animateProp = false,
}: {
  model: ProductModelRow
  dimsCm: [number, number, number]
  className?: string
  /** Phát clip có sẵn trong file (gập áo, cho vào hộp…); hình không có clip thì xoay chậm. */
  animate?: boolean
}): ReactNode {
  const snap = model.snapshot
  const [hasClip, setHasClip] = useState(false)
  const animate = animateProp && !window.matchMedia('(prefers-reduced-motion: reduce)').matches
  return (
    <div className={`${className} w-full overflow-hidden rounded-md border border-line bg-surface-alt`}>
      <PreviewBoundary key={`${model.id}:${String(model.version)}`}>
        <Canvas flat camera={{ position: [1.2, 1, 1.4], fov: FOV }} dpr={[1, 1.5]}>
          <StudioLight />
          <Suspense fallback={null}>
            {snap.primitive ? (
              <PrimitivePreview spec={snap.primitive} dims={dimsCm} />
            ) : snap.url ? (
              <GlbPreview url={snap.url} animate={animate} onHasClip={setHasClip} />
            ) : null}
          </Suspense>
          <OrbitControls makeDefault enablePan={false} autoRotate={animate && !hasClip} autoRotateSpeed={1.5} />
        </Canvas>
      </PreviewBoundary>
    </div>
  )
}

/** Loại hàng của mô hình "theo loại"; mô hình tải lên dùng chung nhiều loại → null. */
function ownCategory(model: ProductModelRow): string | null {
  return model.source === 'category' ? model.categoryKey : null
}

/**
 * AOFP-352 — chọn mô hình 3D cho SKU trong form hồ sơ đóng gói. Mô hình chỉ quyết định dáng;
 * kích thước luôn lấy theo số đo SKU. Quần áo chỉ chọn được mô hình có bước gập.
 */
export function ModelPicker({
  vi,
  productMasterId,
  category,
  dimsCm,
  value,
  onChange,
  onCategoryChange,
}: {
  vi: boolean
  productMasterId: string
  category: string
  dimsCm: [number, number, number]
  value: string | null
  onChange: (modelId: string | null) => void
  /** Chọn mô hình của loại khác thì loại hàng đổi theo. */
  onCategoryChange: (category: string) => void
}): ReactNode {
  const [models, setModels] = useState<ProductModelRow[]>([])
  const [suggestions, setSuggestions] = useState<ModelSuggestion[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    // Lấy cả mô hình đã ngừng dùng: SKU đang gắn mô hình đã ngừng phải giữ nguyên (AC11), không bị tự đổi.
    Promise.all([listProductModels({ status: 'all', usedFor: 'product' }), getModelSuggestions(productMasterId).catch(() => [])])
      .then(([list, sugg]) => {
        if (!alive) return
        setModels(list.items)
        setSuggestions(sugg)
      })
      .catch((e: unknown) => alive && setError(e instanceof Error ? e.message : String(e)))
      .finally(() => alive && setLoading(false))
    return () => {
      alive = false
    }
  }, [productMasterId])

  const fitting = useMemo(
    () => models.filter((m) => (modelFitsCategory(m, category) || ownCategory(m)) && (m.status === 'active' || m.id === value)),
    [models, category, value],
  )
  const fittingSuggestions = useMemo(() => suggestions.filter((s) => modelFitsCategory(s.model, category)), [suggestions, category])
  const selected = models.find((m) => m.id === value) ?? suggestions.find((s) => s.model.id === value)?.model ?? null
  const selectedFits = selected ? modelFitsCategory(selected, category) && (ownCategory(selected) ?? category) === category : false

  // Chưa chọn, hoặc đổi loại hàng → tự lấy mô hình đúng loại (gợi ý, theo loại, rồi hộp theo số đo); người dùng vẫn đổi được.
  useEffect(() => {
    if (loading || !category) return
    if (value && selectedFits) return
    const matched =
      fittingSuggestions.find((s) => (ownCategory(s.model) ?? category) === category)?.model ??
      fitting.find((m) => ownCategory(m) === category)
    // Loại chưa có mô hình riêng: giữ mô hình đang chọn nếu còn dùng được.
    if (!matched && selected && modelFitsCategory(selected, category)) return
    const auto = matched ?? fitting.find((m) => m.source === 'primitive' && modelFitsCategory(m, category))
    if ((auto?.id ?? null) !== value) onChange(auto?.id ?? null)
  }, [loading, value, selected, selectedFits, fittingSuggestions, fitting, category, onChange])

  const warp = selected && selected.source !== 'category' && selected.kind === 'rigid' ? distortion(selected.bboxM, dimsCm) : 0

  return (
    <section className="space-y-3">
      <h3 className="text-base font-semibold text-ink">{vi ? 'Mô hình 3D' : '3D model'}</h3>
      <Select
        label={vi ? 'Dáng sản phẩm' : 'Product shape'}
        hint={vi ? 'Tự chọn theo loại hàng.' : 'Picked from the category.'}
        value={value ?? ''}
        disabled={loading}
        onChange={(v) => {
          onChange(v || null)
          const picked = [...fitting, ...fittingSuggestions.map((s) => s.model)].find((m) => m.id === v)
          const own = picked ? ownCategory(picked) : null
          if (own && own !== category) onCategoryChange(own)
        }}
        // Select không có nhóm: nhãn nhóm (Gợi ý / Thư viện) đưa vào `hint` bên phải mỗi dòng.
        options={[
          { value: '', label: loading ? (vi ? 'Đang tải…' : 'Loading…') : vi ? '— Chọn mô hình —' : '— Pick a model —' },
          ...fittingSuggestions.map((s) => ({
            value: s.model.id,
            label: `${s.model.name} · ${vi ? REASON[s.reason].vi : REASON[s.reason].en}${s.sellerSku ? ` (${s.sellerSku})` : ''}`,
            hint: vi ? 'Gợi ý' : 'Suggested',
          })),
          ...fitting
            .filter((m) => !fittingSuggestions.some((s) => s.model.id === m.id))
            .map((m) => ({
              value: m.id,
              label: `${m.name} · ${m.sourceLabel}${m.status === 'retired' ? (vi ? ' · đã ngừng dùng' : ' · retired') : ''}`,
              hint: vi ? 'Thư viện' : 'Library',
            })),
        ]}
      />
      {selected ? <ModelPreview model={selected} dimsCm={dimsCm} className="h-64" /> : null}
      {selected && warp > DISTORTION_NOTE ? (
        <p className="text-xs text-warning">
          {vi
            ? `Mô hình bị kéo giãn ${String(Math.round(warp * 100))}% để khớp số đo — kiểm tra hình còn giống hàng thật không.`
            : `Model stretched ${String(Math.round(warp * 100))}% to match — check it still looks right.`}
        </p>
      ) : null}
      {selected?.status === 'retired' ? (
        <p className="text-xs text-warning">
          {vi
            ? 'Đang dùng mô hình đã ngừng dùng — SKU vẫn đóng gói được; nên chọn mô hình khác khi tiện.'
            : 'Using a retired model — still packable; pick another when convenient.'}
        </p>
      ) : null}
      {error ? <p className="text-xs text-danger">{error}</p> : null}
    </section>
  )
}
