import { Component, Suspense, useContext, useEffect, useMemo, useRef, type ReactNode } from 'react'
import { useFrame } from '@react-three/fiber'
import { Edges, useGLTF } from '@react-three/drei'
import { Box3, DoubleSide, Euler, MathUtils, Matrix4, Mesh, MeshLambertMaterial, Quaternion, Vector3, type Group, type Material } from 'three'
import type { BottomPad, PackingItemProfile, PackingMm, PackingPlacement, PadMaterialType } from '../../../types/packing-plan'
import {
  FOLD_CLIP_SHARE,
  MM,
  STEP_SECONDS,
  boxSize,
  cartonLidAt,
  countedAt,
  itemRole,
  workAreaFor,
  placementToThree,
  profileFor,
  type ItemRole,
  type PackStep,
  type PackStepKind,
  type Vec3,
  type WorkArea,
} from '../../../utils/packing-layout'
import { garmentPattern, layFlat, standRotation } from '../../../utils/garment-fold'
import { drawnAt, foldPoseAt, sideFoldAt, sideFoldAxis, stagedSpread } from '../../../utils/fold-pose'
import { MAILER_MODEL, ZIPBAG_ROOT_NODE, categoryColor, resolveItemModel, type ItemModel } from '../product-models'
import { CartonRig, ItemRig, MailerRig, StepClock, easeInOut, fitToBlock, orientedFit } from './model-rigs'
import { buildPrimitive, type PrimitiveSpec } from './primitives'
import { useMaterialLooks, type PackagingModelUrls } from '../use-packaging-models'
import { applyTint, tintOwned } from './material-look'
import { FOLD_SEGMENTS, densifyMeshes } from './densify'
import type { MaterialLook } from '../../../api/packaging-materials.api'

const NO_OVERRIDES: Partial<Record<string, string>> = {}
import { DrawnCarton } from './DrawnCarton'
import { DrawnGarment } from './DrawnGarment'
import { DrawnItem } from './DrawnItem'
import { illustrate } from './flat-style'
import { FloorShadow, StudioLight } from './StudioLight'
import { artFor } from './item-art'
import { BubbleSleeve, CloseMaterials, PrepareTray, WrapAnimation } from './MaterialsScene'
import { MaterialLooks, MaterialModelOverrides } from './material-model-overrides'
import { materialCounts, needsBubbleSleeve } from '../../../utils/packing-materials'

/** Lỗi tải 1 file GLB chỉ làm món đó thành khối màu, không làm hỏng cả cảnh. */
class ModelBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true }
  }

  render(): ReactNode {
    return this.state.failed ? this.props.fallback : this.props.children
  }
}

function Block({ size, color, wire = false }: { size: Vec3; color: string; wire?: boolean }): ReactNode {
  return (
    <mesh>
      <boxGeometry args={size} />
      <meshLambertMaterial color={color} transparent={wire} opacity={wire ? 0.25 : 1} />
      <Edges color="#5b6f74" />
    </mesh>
  )
}

/** Trạng thái clip khi xem bước `kind` của chính món đó (đã đặt/đang đặt = trạng thái cuối). */
/**
 * Bước chuẩn bị có clip (giày vào hộp, túi xách, kính vào hộp): clip chạy hết trong phần đầu của bước
 * ([0, PREP_SETTLE_FROM]); phần cuối là một động tác riêng — xoay món về đúng tư thế xếp và phóng về đúng cỡ khối.
 * Hai việc không chạy chồng nhau, nếu không món vừa xoay vừa còn đóng nắp / gập thì nhìn như hỏng.
 */
const PREP_SETTLE_FROM = 0.82

/**
 * Gập đôi thật: uốn hình học quanh một bản lề trong khung của món (vertex shader), áp cho mọi lưới của
 * mô hình — áo, túi zip — nên nửa bị gập mang đúng vải/túi chứ không phải tấm giả.
 * Khung món = group chuyển động; bản lề là đường thẳng (a = hingeA, y = hingeY) vuông góc trục gập.
 */
type BendUniforms = {
  uBendOn: { value: number }
  uBendAxis: { value: number }
  uHingeA: { value: number }
  uHingeY: { value: number }
  uAngle: { value: number }
  uToItem: { value: Matrix4 }
  uFromItem: { value: Matrix4 }
  /** Đợt 2 — gập hai mép (file áo trải phẳng): bản lề tại uSideC ± uSideHinge, lật trái uSideL / phải uSideR. */
  uSideOn: { value: number }
  uSideAxis: { value: number }
  uSideC: { value: number }
  uSideHinge: { value: number }
  uSideY: { value: number }
  uSideL: { value: number }
  uSideR: { value: number }
}

const BEND_DECL = `
uniform float uBendOn;
uniform float uBendAxis;
uniform float uHingeA;
uniform float uHingeY;
uniform float uAngle;
uniform mat4 uToItem;
uniform mat4 uFromItem;
uniform float uSideOn;
uniform float uSideAxis;
uniform float uSideC;
uniform float uSideHinge;
uniform float uSideY;
uniform float uSideL;
uniform float uSideR;
`

const BEND_PROJECT = `
vec4 bendWorld = modelMatrix * vec4( transformed, 1.0 );
if ( uBendOn > 0.5 || uSideOn > 0.5 ) {
  vec3 bp = ( uToItem * bendWorld ).xyz;
  vec3 bn = vec3( 0.0, 1.0, 0.0 );
  #ifdef BEND_NORMAL
    bn = mat3( uToItem ) * normalize( mat3( modelMatrix ) * objectNormal );
  #endif
  bool bent = false;
  if ( uSideOn > 0.5 ) {
    // Gập mép: soi gương nửa trái sang phải để dùng chung một công thức lật quanh bản lề.
    float sa = ( uSideAxis < 0.5 ? bp.x : bp.z ) - uSideC;
    float sg = sa >= 0.0 ? 1.0 : -1.0;
    float sm = sa * sg;
    float sAng = sa >= 0.0 ? uSideR : uSideL;
    if ( sm > uSideHinge && sAng > 0.0 ) {
      float c = cos( sAng );
      float s = sin( sAng );
      float ra = sm - uSideHinge;
      float ry = bp.y - uSideY;
      float na = uSideC + sg * ( uSideHinge + ra * c - ry * s );
      bp.y = uSideY + ra * s + ry * c + 0.0006 * ( sAng / 3.14159265 );
      if ( uSideAxis < 0.5 ) bp.x = na; else bp.z = na;
      float nA = ( uSideAxis < 0.5 ? bn.x : bn.z ) * sg;
      float nnA = sg * ( nA * c - bn.y * s );
      bn.y = nA * s + bn.y * c;
      if ( uSideAxis < 0.5 ) bn.x = nnA; else bn.z = nnA;
      bent = true;
    }
  }
  float ba = uBendAxis < 0.5 ? bp.x : bp.z;
  if ( uBendOn > 0.5 && ba > uHingeA ) {
    float bc = cos( uAngle );
    float bs = sin( uAngle );
    float ra = ba - uHingeA;
    float ry = bp.y - uHingeY;
    float na = uHingeA + ra * bc - ry * bs;
    // Nhích lên rất nhẹ để nửa gập không trùng mặt (z-fighting) với nửa nằm dưới.
    float ny = uHingeY + ra * bs + ry * bc + 0.0006 * ( uAngle / 3.14159265 );
    if ( uBendAxis < 0.5 ) bp.x = na; else bp.z = na;
    bp.y = ny;
    float bna = uBendAxis < 0.5 ? bn.x : bn.z;
    float nna = bna * bc - bn.y * bs;
    float nny = bna * bs + bn.y * bc;
    if ( uBendAxis < 0.5 ) bn.x = nna; else bn.z = nna;
    bn.y = nny;
    bent = true;
  }
  if ( bent ) {
    bendWorld = uFromItem * vec4( bp, 1.0 );
    #if defined( BEND_NORMAL ) && !defined( FLAT_SHADED )
      vNormal = normalize( mat3( viewMatrix ) * ( mat3( uFromItem ) * bn ) );
    #endif
  }
}
vec4 mvPosition = viewMatrix * bendWorld;
gl_Position = projectionMatrix * mvPosition;
`

function makeBendUniforms(): BendUniforms {
  return {
    uBendOn: { value: 0 },
    uBendAxis: { value: 0 },
    uHingeA: { value: 0 },
    uHingeY: { value: 0 },
    uAngle: { value: 0 },
    uToItem: { value: new Matrix4() },
    uFromItem: { value: new Matrix4() },
    uSideOn: { value: 0 },
    uSideAxis: { value: 0 },
    uSideC: { value: 0 },
    uSideHinge: { value: 0 },
    uSideY: { value: 0 },
    uSideL: { value: 0 },
    uSideR: { value: 0 },
  }
}

/** Cập nhật uniform mỗi khung hình (null = tắt uốn). Đặt ngoài component để không đụng luật bất biến của React. */
function setBend(
  bend: BendUniforms,
  next: { axis: number; hingeA: number; hingeY: number; angle: number } | null,
  item: Group,
): void {
  bend.uBendOn.value = next ? 1 : 0
  if (next) {
    bend.uBendAxis.value = next.axis
    bend.uHingeA.value = next.hingeA
    bend.uHingeY.value = next.hingeY
    bend.uAngle.value = next.angle
  }
  // Gập mép (đợt 2) cũng cần khung món — cập nhật cả khi không gập đôi.
  if (!next && bend.uSideOn.value < 0.5) return
  bend.uFromItem.value.copy(item.matrixWorld)
  bend.uToItem.value.copy(item.matrixWorld).invert()
}

/** Đợt 2 — uniform gập mép. Ngoài component như setBend. */
function setSideFold(bend: BendUniforms, axis: 0 | 2, center: number, hinge: number, y: number, [left, right]: [number, number]): void {
  bend.uSideOn.value = 1
  bend.uSideAxis.value = axis === 0 ? 0 : 1
  bend.uSideC.value = center
  bend.uSideHinge.value = hinge
  bend.uSideY.value = y
  bend.uSideL.value = left
  bend.uSideR.value = right
}

function setOpacity(material: Material, opacity: number): void {
  material.opacity = opacity
}

function withBend(material: Material, bend: BendUniforms): Material {
  const patched = material.clone()
  patched.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, bend)
    // Vật liệu không có pháp tuyến (unlit / MeshBasic của file tải lên) thì chỉ uốn vị trí.
    const normals = shader.vertexShader.includes('#include <normal_vertex>') ? '#define BEND_NORMAL\n' : ''
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', `${normals}${BEND_DECL}\nvoid main() {`)
      .replace('#include <project_vertex>', BEND_PROJECT)
  }
  patched.customProgramCacheKey = () => `pack-fold-bend-${material.type}`
  return patched
}

function clipRange(
  rig: ItemRig,
  role: ItemRole,
  kind: PackStepKind | undefined,
  withZip: boolean,
): [number, number] {
  const { foldEnd, bagEnd, end } = rig.phases
  if (role !== 'staged') return [rig.finalTime, rig.finalTime]
  switch (kind) {
    case 'fold':
      return [0, foldEnd]
    case 'halfFold':
      // Có túi zip thì gập đôi diễn ra sau khi đã vào túi.
      return withZip ? [bagEnd, bagEnd] : [foldEnd, foldEnd]
    case 'zip':
      return [foldEnd, bagEnd]
    case 'zipFold':
      return [bagEnd, bagEnd]
    case 'bagPrep':
    case 'shoeBox':
    case 'caseIn':
      return [0, end]
    default:
      return [rig.finalTime, rig.finalTime]
  }
}

/** AOFP-352 — hình đại diện dựng trong khối đơn vị, xoay theo orientation rồi giãn khớp khối. */
function PrimitiveBody({ spec, size, orientation }: { spec: PrimitiveSpec; size: Vec3; orientation: string }): ReactNode {
  const object = useMemo(() => illustrate(buildPrimitive(spec)), [spec])
  useEffect(
    () => () => {
      object.traverse((o) => {
        if (o instanceof Mesh) {
          o.geometry.dispose()
          ;(o.material as Material).dispose()
        }
      })
    },
    [object],
  )
  const [sx, sy, sz] = size
  const fit = useMemo(
    () => orientedFit(new Box3(new Vector3(-0.5, -0.5, -0.5), new Vector3(0.5, 0.5, 0.5)), [sx, sy, sz], orientation),
    [sx, sy, sz, orientation],
  )
  return (
    <group scale={fit.scale}>
      <group quaternion={fit.quaternion}>
        <primitive object={object} />
      </group>
    </group>
  )
}

/** Số lần gập đôi (kể cả gập túi zip) của món — trục gập mép chọn theo dáng đã trải hết. */
function halfFoldCount(steps: PackStep[], item: number): number {
  return steps.filter((s) => s.item === item && (s.kind === 'halfFold' || s.kind === 'zipFold')).length
}

/**
 * Đợt 2 — file áo trải phẳng không có xương gập: dựng trong lớp dưới của khối (dày h/2, rộng gấp đôi trục gập mép),
 * shader lật hai mép vào giữa → đúng khối đo; gập đôi / gập tư sau đó dùng chung foldPoseAt.
 * Giãn từng trục theo số đo SKU (mô hình chỉ là dáng).
 */
function AutoFoldBody({ url, size, bend, axis }: { url: string; size: Vec3; bend: BendUniforms; axis: 0 | 2 }): ReactNode {
  const gltf = useGLTF(url)
  const root = useMemo(() => {
    const r = gltf.scene.clone(true)
    // Shader gập chỉ dời đỉnh: lưới thưa phải chia nhỏ trước, nếu không mặt bị kéo xiên thành tam giác.
    densifyMeshes(r)
    illustrate(r, { edges: false })
    r.traverse((o) => {
      if (!(o instanceof Mesh)) return
      o.material = Array.isArray(o.material) ? o.material.map((m) => withBend(m, bend)) : withBend(o.material, bend)
    })
    return r
  }, [gltf, bend])
  const [sx, sy, sz] = size
  const fit = useMemo(() => {
    const box = new Box3().setFromObject(gltf.scene)
    const b = box.getSize(new Vector3())
    const c = box.getCenter(new Vector3())
    const target: Vec3 = [sx * (axis === 0 ? 2 : 1), sy / 2, sz * (axis === 2 ? 2 : 1)]
    // Xoay 90° quanh Y khi cạnh dài của file nằm khác trục với cạnh dài của mặt trải.
    const turn = b.x >= b.z !== target[0] >= target[2]
    const [bx, bz] = turn ? [b.z, b.x] : [b.x, b.z]
    const scale: Vec3 = [target[0] / Math.max(bx, 1e-6), target[1] / Math.max(b.y, 1e-6), target[2] / Math.max(bz, 1e-6)]
    return { scale, turn, center: c }
  }, [gltf, sx, sy, sz, axis])
  return (
    <group position={[0, -sy / 4, 0]} scale={fit.scale}>
      <group rotation={[0, fit.turn ? Math.PI / 2 : 0, 0]}>
        <group position={[-fit.center.x, -fit.center.y, -fit.center.z]}>
          <primitive object={root} />
        </group>
      </group>
    </group>
  )
}

/**
 * Túi zip của mô hình gập tự động: khối trong suốt ôm món, hiện từ bước túi zip (mờ dần vào) và gập theo món.
 * shortcut: túi hộp đơn giản, chưa có clip kéo khoá như file theo loại — nâng cấp khi tách được file túi chung.
 */
function AutoZipSleeve({
  size,
  bend,
  axis,
  visible,
  fade,
  code,
}: {
  size: Vec3
  bend: BendUniforms
  axis: 0 | 2
  visible: boolean
  fade: { current: number }
  /** Mã túi zip của SKU — đọc màu / độ đục Admin cấu hình. */
  code: string
}): ReactNode {
  const look = useContext(MaterialLooks)[code]
  const color = look?.color ?? '#dbeafe'
  const opacity = look?.opacity ?? 0.3
  const material = useMemo(
    () => withBend(new MeshLambertMaterial({ color, transparent: true, opacity, depthWrite: false }), bend),
    [bend, color, opacity],
  )
  useEffect(() => () => material.dispose(), [material])
  useFrame(() => {
    setOpacity(material, opacity * fade.current)
  })
  // Trục gập mép không nới ra ngoài bản lề, nếu không mép túi bị lật theo áo.
  const dims: Vec3 = [size[0] * (axis === 0 ? 0.995 : 1.03), size[1] * 1.06, size[2] * (axis === 2 ? 0.995 : 1.03)]
  return (
    <mesh visible={visible} material={material}>
      {/* Đủ đoạn dọc hai trục gập — hộp 1 đoạn bị shader gập kéo thành tam giác. */}
      <boxGeometry args={[...dims, FOLD_SEGMENTS, 4, FOLD_SEGMENTS]} />
    </mesh>
  )
}

function ModelBody({
  model,
  orientation,
  size,
  withZip,
  zipCode,
  role,
  kind,
  index,
  areaSize,
  bend,
}: {
  model: ItemModel
  /** Mã túi zip của SKU — đọc màu / độ đục Admin cấu hình cho túi có sẵn trong file. */
  zipCode?: string
  orientation: string
  bend: BendUniforms
  size: Vec3
  /** Cạnh khu chuẩn bị: hàng trải phẳng lớn hơn thì co lại, gấp xong về đúng cỡ. */
  areaSize: number
  withZip: boolean
  role: ItemRole
  kind: PackStepKind | undefined
  index: number
}): ReactNode {
  const gltf = useGLTF(model.path)
  const [sx, sy, sz] = size
  const zipLook = useContext(MaterialLooks)[zipCode ?? '']
  const zipColor = zipLook?.color ?? null
  const zipOpacity = zipLook?.opacity ?? null
  const rig = useMemo(() => {
    const r = new ItemRig(gltf.scene, gltf.animations[0], model.kind, withZip, Boolean(model.prepStep))
    // Đáy túi zip / rãnh khoá trong file chỉ 24 đỉnh: chia nhỏ trước khi shader gập uốn.
    densifyMeshes(r.root)
    // Món có bước gập dùng shader uốn lưới nên không thêm nét viền.
    illustrate(r.root, { edges: model.kind === 'rigid' })
    return r
  }, [gltf, model.kind, withZip, model.prepStep])
  useEffect(() => {
    rig.root.traverse((obj) => {
      if (!(obj instanceof Mesh)) return
      const mesh = obj as Mesh
      mesh.material = Array.isArray(mesh.material)
        ? mesh.material.map((m) => withBend(m, bend))
        : withBend(mesh.material, bend)
    })
    // withBend đã nhân bản vật liệu cho từng mesh nên đổi màu thẳng, không đụng file trong cache.
    const zip = rig.root.getObjectByName(ZIPBAG_ROOT_NODE)
    if (zip && (zipColor || zipOpacity != null)) tintOwned(zip, zipColor, zipOpacity)
  }, [rig, bend, zipColor, zipOpacity])
  // Độ lệch của gói lúc bắt đầu cho vào túi: giữ nguyên độ lệch này khi túi nằm yên, gói trượt vào.
  const zipStartDrift = useMemo(() => {
    rig.setTime(rig.phases.foldEnd)
    const v = rig.driftInto(new Vector3())
    rig.setTime(rig.finalTime)
    return v
  }, [rig])
  const fit = useMemo(
    () =>
      model.stretch
        ? orientedFit(rig.finalBox, [sx, sy, sz], orientation)
        : fitToBlock(rig.finalBox, [sx, sy, sz], model.kind === 'rigid'),
    [rig, sx, sy, sz, model.kind, model.stretch, orientation],
  )
  // Hàng cứng co đều nên thấp hơn khối được cấp: hạ xuống sát đáy khối để không lơ lửng giữa không trung.
  const sink = useMemo(() => {
    if (model.kind !== 'rigid' || model.stretch || rig.finalBox.isEmpty()) return 0
    const { min, max } = rig.finalBox
    const turned = new Box3()
    for (const x of [min.x, max.x]) {
      for (const y of [min.y, max.y]) {
        for (const z of [min.z, max.z]) {
          turned.expandByPoint(new Vector3(x, y, z).applyQuaternion(fit.quaternion).multiply(fit.scale))
        }
      }
    }
    const height = turned.getSize(new Vector3()).y
    return -Math.max(0, sy - height) / 2
  }, [model.kind, model.stretch, rig, fit, sy])
  const clock = useMemo(() => new StepClock(), [])
  useEffect(() => {
    clock.reset()
  }, [clock, index])

  const offsetRef = useRef<Group>(null)
  const stageRef = useRef<Group>(null)
  const turnRef = useRef<Group>(null)
  const upright = useMemo(() => new Quaternion(), [])
  const drift = useMemo(() => new Vector3(), [])
  const corner = useMemo(() => new Vector3(), [])
  const startScale = useMemo(() => {
    if (model.kind !== 'garment' || rig.flatBox.isEmpty()) return 1
    const flat = rig.flatBox.getSize(new Vector3()).applyQuaternion(fit.quaternion)
    const widest = Math.max(Math.abs(flat.x) * fit.scale.x, Math.abs(flat.z) * fit.scale.z)
    return Math.min(1, areaSize / Math.max(widest, 1e-6))
  }, [model.kind, rig, fit, areaSize])
  const flipAlongX = sx >= sz
  // Lúc đầu clip các món nằm trải rộng: thu cả cụm cho vừa khu chuẩn bị, sát sàn; cuối clip về đúng khối.
  // Clip luôn chạy ở tư thế gốc (đáy dưới, nắp trên), kể cả khi món được xếp nghiêng trong thùng.
  const prepFrame = useMemo(() => {
    if (rig.prepBox.isEmpty()) return null
    const area = new Box3()
    const { min, max } = rig.prepBox
    for (const x of [min.x, max.x]) {
      for (const y of [min.y, max.y]) {
        for (const z of [min.z, max.z]) {
          area.expandByPoint(
            new Vector3(x, y, z).add(fit.offset).multiply(fit.scale),
          )
        }
      }
    }
    const span = area.getSize(new Vector3())
    const scale = Math.min(1, areaSize / Math.max(span.x, span.z, 1e-6))
    return {
      scale,
      /** Điểm thấp nhất của cụm khi còn ở tư thế gốc (chưa nhân scale). */
      minY: area.min.y,
      x: -((area.min.x + area.max.x) / 2) * scale,
      z: -((area.min.z + area.max.z) / 2) * scale,
      y: -sy / 2 - area.min.y * scale,
    }
  }, [rig, fit, areaSize, sy])

  useFrame((_, dt) => {
    const elapsed = clock.tick(dt)
    const [from, to] = clipRange(rig, role, kind, withZip)
    const seconds = kind ? STEP_SECONDS[kind] : 0
    const folding = role === 'staged' && kind === 'fold'
    const clipSeconds = folding ? seconds * FOLD_CLIP_SHARE : seconds
    const p = clipSeconds > 0 ? Math.min(1, elapsed / clipSeconds) : 1
    const prepStep = role === 'staged' && (kind === 'bagPrep' || kind === 'shoeBox' || kind === 'caseIn')
    // Bước chuẩn bị: clip chỉ chạy trong phần đầu của bước, phần cuối dành cho xoay về tư thế xếp.
    const clipP = prepStep ? Math.min(1, p / PREP_SETTLE_FROM) : p
    rig.setTime(from + (to - from) * clipP)
    if (role === 'staged' && kind === 'zip') {
      // Túi zip nằm yên, gói trượt vào theo clip; vào xong (30% cuối) cả túi mới dời về giữa khu chuẩn bị.
      const settle = easeInOut((p - 0.7) / 0.3)
      drift.copy(zipStartDrift).multiplyScalar(1 - settle)
      offsetRef.current?.position.copy(fit.offset).sub(drift)
    } else {
      offsetRef.current?.position.copy(fit.offset).sub(rig.driftInto(drift))
    }

    const stage = stageRef.current
    if (!stage) return
    turnRef.current?.quaternion.copy(fit.quaternion)
    if (prepFrame && prepStep) {
      const settle = 1 - easeInOut(MathUtils.clamp((p - PREP_SETTLE_FROM) / (1 - PREP_SETTLE_FROM), 0, 1))
      const turn = turnRef.current
      turn?.quaternion.slerpQuaternions(upright, fit.quaternion, 1 - settle)
      stage.rotation.set(0, 0, 0)
      const s = MathUtils.lerp(1, prepFrame.scale, settle)
      stage.scale.setScalar(s)
      // Khi xoay, góc thấp nhất của món đổi: giữ nó chạm mặt bàn (không chìm xuống sàn, không lơ lửng) —
      // món lật quanh cạnh đáy thay vì xuyên qua mặt bàn.
      let low = prepFrame.minY
      if (turn && !rig.finalBox.isEmpty()) {
        const { min, max } = rig.finalBox
        let lowest = Number.POSITIVE_INFINITY
        for (const x of [min.x, max.x]) {
          for (const y of [min.y, max.y]) {
            for (const z of [min.z, max.z]) {
              corner.set(x, y, z).add(fit.offset).applyQuaternion(turn.quaternion).multiply(fit.scale)
              lowest = Math.min(lowest, corner.y)
            }
          }
        }
        low = MathUtils.lerp(lowest, prepFrame.minY, settle)
      }
      stage.position.set(prepFrame.x * settle, -sy / 2 - s * low, prepFrame.z * settle)
      return
    }
    if (!folding) {
      stage.rotation.set(0, 0, 0)
      stage.scale.setScalar(1)
      stage.position.set(0, sink, 0)
      return
    }
    // Áo gấp úp mặt: các nếp gập về phía sau lưng nên phải hướng lên, không xuyên sàn. Gấp xong lật lại.
    const flip = MathUtils.clamp((elapsed / seconds - FOLD_CLIP_SHARE) / (1 - FOLD_CLIP_SHARE), 0, 1)
    const angle = Math.PI * (1 - easeInOut(flip))
    const s = MathUtils.lerp(startScale, 1, easeInOut(p))
    stage.rotation.set(flipAlongX ? angle : 0, 0, flipAlongX ? 0 : angle)
    stage.scale.setScalar(s)
    stage.position.set(0, -(sy / 2) * (1 - s) + Math.sin(Math.PI * flip) * (Math.min(sx, sz) / 2), 0)
  })

  return (
    <group ref={stageRef}>
      <group scale={fit.scale}>
        <group ref={turnRef} quaternion={fit.quaternion}>
          <group ref={offsetRef} position={fit.offset}>
            <primitive object={rig.root} />
          </group>
        </group>
      </group>
    </group>
  )
}

function fadeMesh(mesh: Mesh, opacity: number): void {
  mesh.visible = opacity > 0
  for (const m of [mesh.material].flat()) {
    m.opacity = opacity
    m.transparent = opacity < 1
  }
}

function PlacedItem({
  placement,
  profile,
  inner,
  role,
  kind,
  index,
  tint,
  area,
  floorY,
  steps,
  item,
  bubble,
}: {
  placement: PackingPlacement
  profile: PackingItemProfile | undefined
  inner: PackingMm
  role: ItemRole
  kind: PackStepKind | undefined
  index: number
  /** Kiện gộp: màu của đơn chứa món này. */
  tint?: string
  area: WorkArea
  floorY: number
  /** Mọi bước của kiện + vị trí món — dáng gập tính bằng foldPoseAt (utils/fold-pose). */
  steps: PackStep[]
  item: number
  /** Món dễ vỡ: bọc xốp hơi. */
  bubble: boolean
}): ReactNode {
  const { size: placedSize, center } = placementToThree(placement, inner)
  const model = resolveItemModel(profile)
  const category = profile?.productCategory ?? ''
  // Quần áo theo loại vẽ trọn mọi bước: gấp nằm phẳng trên thảm, lúc cho vào thùng mới dựng theo hướng đã xếp.
  const pattern = model?.byCategory && model.kind === 'garment' ? garmentPattern(category) : null
  const size = pattern ? layFlat(placedSize, placement.orientation).flat : placedSize
  const { orientation } = placement
  const stand = useMemo(
    () => new Quaternion().setFromEuler(new Euler(...standRotation(layFlat([1, 1, 1], orientation).thickAxis))),
    [orientation],
  )
  const staged: Vec3 = [area.center[0], size[1] / 2 + 0.004 - floorY, area.center[1]]
  const motionRef = useRef<Group>(null)
  const squashRef = useRef<Group>(null)
  const drawnRef = useRef<Mesh>(null)
  const bend = useMemo(() => makeBendUniforms(), [])
  const drawn = !pattern && model?.byCategory === true && artFor(category) !== null
  // File 3D thu phóng đều (túi xách, hộp kính) nhỏ hơn khối: khung màu đơn thành cái hộp rỗng bao ngoài nên không vẽ.
  const loose = !drawn && model?.kind === 'rigid' && !model.stretch
  const sideAxis = sideFoldAxis(size, halfFoldCount(steps, item))
  const zipAt = steps.findIndex((s) => s.item === item && s.kind === 'zip')
  const zipFade = useRef(1)
  const clock = useMemo(() => new StepClock(), [])
  const from = useMemo(() => new Vector3(), [])
  const to = useMemo(() => new Vector3(), [])
  useEffect(() => {
    clock.reset()
  }, [clock, index])

  useFrame((_, dt) => {
    const elapsed = clock.tick(dt)
    const g = motionRef.current
    const s = squashRef.current
    if (!g || !s) return
    g.visible = role !== 'hidden'
    if (pattern) g.quaternion.identity().slerp(stand, role === 'placed' ? 1 : role === 'placing' ? easeInOut(elapsed / STEP_SECONDS.place) : 0)
    if (role === 'placing') {
      from.set(staged[0], staged[1], staged[2])
      to.set(center[0], center[1], center[2])
      const e = easeInOut(elapsed / STEP_SECONDS.place)
      g.position.lerpVectors(from, to, e)
      // Nhấc qua miệng thùng theo đường vòng, không cắt ngang vách và nắp.
      g.position.y += Math.sin(Math.PI * e) * area.clearance
    } else if (role === 'placed') {
      g.position.set(center[0], center[1], center[2])
    } else {
      g.position.set(staged[0], staged[1], staged[2])
    }
    const kind0 = steps[index]?.kind
    const e = kind0 ? easeInOut(elapsed / STEP_SECONDS[kind0]) : 1
    const pose = foldPoseAt(steps, index, item, size, e)
    if (drawn) {
      const seconds = kind0 ? STEP_SECONDS[kind0] : 0
      const shown = drawnAt(steps, index, item, seconds > 0 ? Math.min(1, elapsed / seconds) : 1)
      s.visible = shown < 1
      if (drawnRef.current) fadeMesh(drawnRef.current, shown)
    }
    s.scale.set(...pose.scale)
    s.position.set(...pose.position)
    if (model?.autoFold) {
      setSideFold(bend, sideAxis, pose.position[sideAxis], (size[sideAxis] * pose.scale[sideAxis]) / 2, pose.position[1], sideFoldAt(steps, index, item, e))
      zipFade.current = role === 'staged' && index === zipAt ? e : 1
    }
    if (pose.bend || model?.autoFold) g.updateWorldMatrix(true, false)
    setBend(bend, pose.bend, g)
  })

  const color = categoryColor(category)
  const initial = role === 'placed' ? center : staged
  // AOFP-350: ModelBody nằm TRONG khối đã trải (pose.scale) — khu chuẩn bị nó thấy phải chia cho hệ số trải,
  // nếu không áo/quần trải phẳng ở bước gấp to gấp 2–4 lần, tràn khỏi tấm thảm.
  const localArea = area.size / stagedSpread(foldPoseAt(steps, index, item, size, 0))

  return (
    <group ref={motionRef} position={initial} visible={role !== 'hidden'}>
      <group ref={squashRef}>
        {pattern ? null : model?.primitive ? (
          <PrimitiveBody spec={model.primitive} size={size} orientation={placement.orientation} />
        ) : model?.autoFold ? (
          <ModelBoundary fallback={<Block size={size} color={color} />}>
            <Suspense fallback={<Block size={size} color={color} wire />}>
              <AutoFoldBody url={model.path} size={size} bend={bend} axis={sideAxis} />
              {profile?.zipBagCode ? (
                <AutoZipSleeve
                  code={profile.zipBagCode}
                  size={size}
                  bend={bend}
                  axis={sideAxis}
                  fade={zipFade}
                  visible={role === 'placing' || role === 'placed' || (role === 'staged' && zipAt >= 0 && index >= zipAt)}
                />
              ) : null}
            </Suspense>
          </ModelBoundary>
        ) : model ? (
          <ModelBoundary fallback={<Block size={size} color={color} />}>
            <Suspense fallback={<Block size={size} color={color} wire />}>
              <ModelBody
                model={model}
                orientation={placement.orientation}
                size={size}
                withZip={Boolean(profile?.zipBagCode)}
                zipCode={profile?.zipBagCode ?? undefined}
                role={role}
                kind={kind}
                index={index}
                areaSize={localArea}
                bend={bend}
              />
            </Suspense>
          </ModelBoundary>
        ) : (
          <Block size={size} color={tint ?? color} />
        )}
      </group>
      {pattern ? (
        <DrawnGarment
          category={category}
          pattern={pattern}
          size={size}
          steps={steps}
          index={index}
          item={item}
          kind={role === 'staged' ? kind : undefined}
          areaSize={area.size}
          zipCode={profile?.zipBagCode ?? undefined}
        />
      ) : null}
      {drawn ? (
        <DrawnItem category={category} size={size} orientation={placement.orientation} zip={Boolean(profile?.zipBagCode)} meshRef={drawnRef} />
      ) : null}
      {/* Xốp và viền màu đơn ôm khối đã gấp xong nên nằm ngoài nhóm bị kéo giãn theo dáng gập. */}
        {bubble ? (
          role === 'staged' && (kind === 'wrap' || kind === 'tape') ? (
            <WrapAnimation size={size} index={index} mode={kind} />
          ) : role === 'placing' || role === 'placed' ? (
            // Xốp chỉ hiện ngoài bước bọc khi món đã qua bước dán (đang đặt / đã nằm trong thùng).
            // Các bước chuẩn bị TRƯỚC bước bọc (gấp, túi zip, cho kính vào hộp...) chưa có xốp: nếu vẽ ở đây,
            // khối xốp đứng nguyên tại chỗ trong khi món được dời sang khu chuẩn bị nên chồng lên món.
            <BubbleSleeve size={size} taped />
          ) : null
        ) : null}
        {tint && model && !loose && (role === 'placed' || role === 'placing') ? (
          <mesh>
            <boxGeometry args={size} />
            <meshBasicMaterial color={tint} transparent opacity={0.22} depthWrite={false} />
            <Edges color={tint} />
          </mesh>
        ) : null}
    </group>
  )
}

/** Bước gập nắp: nửa đầu dành cho lấp vật tư chèn, nắp chỉ bắt đầu gập sau đó. */
const LID_STARTS_AT = 0.45

/** Thời gian bước theo cấu hình vật tư: tắt chuyển động = nhảy thẳng tới cuối bước; tốc độ nhân thời gian. */
function lookTime(elapsed: number, look: MaterialLook | undefined): number {
  if (!look) return elapsed
  return look.animate ? elapsed * look.speed : Number.POSITIVE_INFINITY
}

function lidProgress(elapsed: number): number {
  return (elapsed / STEP_SECONDS.close - LID_STARTS_AT) / (1 - LID_STARTS_AT)
}

function CartonFromModel({
  path,
  outer,
  closing,
  closed,
  index,
  look,
}: {
  path: string
  outer: Vec3
  closing: boolean
  /** Đã gập nắp ở bước trước: giữ nắp đóng. */
  closed: boolean
  index: number
  look?: MaterialLook
}): ReactNode {
  const gltf = useGLTF(path)
  const [ox, oy, oz] = outer
  const rig = useMemo(() => {
    const r = new CartonRig(gltf.scene, [ox, oy, oz], 0.5)
    illustrate(r.root)
    return r
  }, [gltf, ox, oy, oz])
  const clock = useMemo(() => new StepClock(), [])
  useEffect(() => {
    clock.reset()
  }, [clock, index])
  useFrame((_, dt) => {
    const elapsed = clock.tick(dt)
    // Tắt gập (Admin cấu hình) = nắp để mở, giống xem trước ở trang Vật liệu.
    const fold = closing && look?.fold !== false
    rig.setClose(closed ? 1 : fold ? easeInOut(lidProgress(lookTime(elapsed, look))) : 0)
  })
  const color = look?.color ?? null
  useEffect(() => {
    applyTint(rig.root, color)
  }, [rig, color])
  return (
    <group scale={rig.scale}>
      <group position={rig.offset}>
        <primitive object={rig.root} />
      </group>
    </group>
  )
}

/** Thùng chuẩn: vẽ theo lòng và kích thước ngoài của mã thùng. */
function StandardCarton({
  inner,
  outer,
  closing,
  closed,
  index,
  look,
}: {
  inner: Vec3
  outer: Vec3
  closing: boolean
  /** Đã gập nắp ở bước trước: giữ nắp đóng. */
  closed: boolean
  index: number
  look?: MaterialLook
}): ReactNode {
  const clock = useMemo(() => new StepClock(), [])
  useEffect(() => {
    clock.reset()
  }, [clock, index])
  return (
    <DrawnCarton
      inner={inner}
      outer={outer}
      color={look?.color}
      nextClose={(dt) => {
        const elapsed = clock.tick(dt)
        if (closed) return 1
        return closing && look?.fold !== false ? easeInOut(lidProgress(lookTime(elapsed, look))) : 0
      }}
    />
  )
}

const MAILER_MARGIN_LONG = 0.05
const MAILER_MARGIN_SHORT = 0.024
const MAILER_MARGIN_THICK = 0.008

/** Túi niêm phong: nằm cạnh chồng hàng, trượt vào rồi phồng, dán nắp, dán tem. */
function MailerFromModel({
  inner,
  steps,
  index,
  url = MAILER_MODEL,
  look,
}: {
  inner: Vec3
  steps: PackStep[]
  index: number
  look?: MaterialLook
  /** 27/11/2026 — file Admin gắn cho mã túi niêm phong; thiếu = túi chuẩn. */
  url?: string
}): ReactNode {
  const gltf = useGLTF(url)
  const rig = useMemo(() => {
    const r = new MailerRig(gltf.scene, gltf.animations[0])
    illustrate(r.root)
    return r
  }, [gltf])
  const color = look?.color ?? null
  useEffect(() => {
    applyTint(rig.root, color, ['pe_white'])
  }, [rig, color])
  const sealEnd = look?.fold === false ? rig.flapStart : null
  const [ix, iy, iz] = inner
  const alongX = ix > iz
  // API chỉ trả kích thước sau nhồi, chưa có khổ túi trải phẳng: chừa lề để chồng hàng nằm lọt trong túi.
  const longSide = Math.max(ix, iz) + MAILER_MARGIN_LONG
  const shortSide = Math.min(ix, iz) + MAILER_MARGIN_SHORT
  const sy = (iy + MAILER_MARGIN_THICK) / rig.size.y
  const moveRef = useRef<Group>(null)
  const clock = useMemo(() => new StepClock(), [])
  useEffect(() => {
    clock.reset()
  }, [clock, index])
  const bagInAt = steps.findIndex((s) => s.kind === 'bagIn')
  const kind = steps[index]?.kind
  useFrame((_, dt) => {
    const elapsed = lookTime(clock.tick(dt), look)
    let time = 0
    let slide = 1
    if (kind === 'bagIn') {
      const p = easeInOut(elapsed / STEP_SECONDS.bagIn)
      time = rig.flapStart * p
      slide = 1 - p
    } else if (kind === 'seal') {
      time = rig.flapStart + (rig.flapEnd - rig.flapStart) * easeInOut(elapsed / STEP_SECONDS.seal)
      slide = 0
    } else if (kind === 'label') {
      time = rig.labelStart + (rig.end - rig.labelStart) * easeInOut(elapsed / STEP_SECONDS.label)
      slide = 0
    } else if (bagInAt >= 0 && index > bagInAt) {
      time = rig.end
      slide = 0
    }
    if (sealEnd != null && kind !== 'bagIn') time = Math.min(time, sealEnd)
    rig.setTime(time)
    const g = moveRef.current
    if (!g) return
    // Miệng túi ở phía -z của file: túi đứng phía + rồi trượt về tâm, chồng hàng lọt vào miệng.
    const away = (longSide + 0.06) * slide
    g.position.set(alongX ? away : 0, (rig.thickness() * sy) / 2, alongX ? 0 : away)
  })
  return (
    <group ref={moveRef}>
      <group rotation={[0, alongX ? Math.PI / 2 : 0, 0]}>
        <group scale={[shortSide / rig.size.x, sy, longSide / rig.size.z]}>
          <primitive object={rig.root} />
        </group>
      </group>
    </group>
  )
}

/** Thân túi phồng dạng gối, mép mỏng: ẩn chồng hàng khi túi gần trượt tới nơi để hàng không nhô qua mép. */
const STACK_HIDE_AT = 0.72

/** Nắp dài đã gần kín: cất hàng đi để lớp xốp, băng keo bọc món không lòi qua vách thùng. */
const LID_HIDES_AT = 0.9

function PackedStack({
  kind,
  index,
  lidLook,
  children,
}: {
  kind: PackStepKind | undefined
  index: number
  lidLook?: MaterialLook
  children: ReactNode
}): ReactNode {
  const ref = useRef<Group>(null)
  const clock = useMemo(() => new StepClock(), [])
  useEffect(() => {
    clock.reset()
  }, [clock, index])
  useFrame((_, dt) => {
    const elapsed = clock.tick(dt)
    if (!ref.current) return
    if (kind === 'close') ref.current.visible = lidLook?.fold === false || lidProgress(lookTime(elapsed, lidLook)) < LID_HIDES_AT
    else ref.current.visible = kind !== 'bagIn' || elapsed < STEP_SECONDS.bagIn * STACK_HIDE_AT
  })
  return <group ref={ref}>{children}</group>
}

/** Phiếu đơn hàng (mỗi đơn 1 tờ) đặt lên chồng hàng — ở bước phiếu từng tờ hạ xuống lần lượt. */
function PackingSlips({ colors, inner, top, animate, index }: { colors: string[]; inner: Vec3; top: number; animate: boolean; index: number }): ReactNode {
  const w = Math.min(0.15, inner[0] * 0.6)
  const d = Math.min(0.21, inner[2] * 0.6)
  const refs = useRef<(Group | null)[]>([])
  const clock = useMemo(() => new StepClock(), [])
  useEffect(() => {
    clock.reset()
  }, [clock, index])
  useFrame((_, dt) => {
    const elapsed = clock.tick(dt)
    // Chia thời lượng bước cho các tờ: tờ sau bắt đầu khi tờ trước đã hạ được nửa đường.
    const each = STEP_SECONDS.slip / (colors.length / 2 + 0.5)
    refs.current.forEach((g, i) => {
      if (!g) return
      const p = animate ? easeInOut((elapsed - (i * each) / 2) / each) : 1
      g.visible = p > 0
      g.position.y = 0.001 + i * 0.0012 + (1 - p) * SLIP_DROP
      g.rotation.y = (1 - p) * 0.35
    })
  })
  return (
    <group position={[0, top, 0]}>
      {colors.map((c, i) => (
        <group
          key={c + String(i)}
          ref={(g) => {
            refs.current[i] = g
          }}
          position={[i * 0.012, 0.001 + i * 0.0012, i * 0.012]}
        >
          <mesh rotation={[-Math.PI / 2, 0, 0]}>
            <planeGeometry args={[w, d]} />
            <meshLambertMaterial color="#fffdf6" side={DoubleSide} />
            <Edges color={c} />
          </mesh>
        </group>
      ))}
    </group>
  )
}

/** Tờ phiếu bắt đầu hạ từ độ cao này (m) phía trên chồng hàng. */
const SLIP_DROP = 0.14

/** Màu tấm lót theo vật tư (kiểu minh hoạ phẳng như các vật tư khác). */
const PAD_COLORS: Record<PadMaterialType, string> = {
  bubble_wrap: '#cfe6f3',
  kraft_paper: '#c9a877',
  air_pillow: '#eef6fa',
  tissue_paper: '#f7f4ec',
}

/**
 * AOFP-881 — tấm lót đáy thùng: phủ kín lòng thùng, dày đúng `thicknessMm`, nằm trên sàn thùng. Ở bước lót tấm hạ
 * từ miệng thùng xuống đáy; các bước sau nằm yên. Mọi món được nâng lên đúng độ dày này (xem `padY` ở PackingScene).
 */
function BottomPadSlab({ pad, inner, animate, index }: { pad: BottomPad; inner: Vec3; animate: boolean; index: number }): ReactNode {
  const ref = useRef<Group>(null)
  const clock = useMemo(() => new StepClock(), [])
  useEffect(() => {
    clock.reset()
  }, [clock, index])
  const thick = pad.thicknessMm * MM
  useFrame((_, dt) => {
    if (!ref.current) return
    const p = animate ? easeInOut(Math.min(1, clock.tick(dt) / STEP_SECONDS.pad)) : 1
    ref.current.position.y = thick / 2 + (1 - p) * inner[1]
  })
  return (
    <group ref={ref} position={[0, thick / 2 + (animate ? inner[1] : 0), 0]}>
      <mesh>
        {/* Hụt mỗi cạnh 2 mm để mép tấm lót không trùng mặt trong của thùng (nháy hình). */}
        <boxGeometry args={[inner[0] - 0.004, thick, inner[2] - 0.004]} />
        <meshLambertMaterial color={PAD_COLORS[pad.materialType]} />
        <Edges color="#7c8f94" />
      </mesh>
    </group>
  )
}

/** Tem mã nhóm trên nắp thùng đã đóng: ở bước dán tem thì hạ xuống, các bước sau nằm yên. Nằm nửa nắp đối diện tem dễ vỡ. */
function CartonLabel({ outer, applying, index }: { outer: Vec3; applying: boolean; index: number }): ReactNode {
  const w = Math.min(0.1, outer[0] * 0.4)
  const d = Math.min(0.06, outer[2] * 0.3)
  const ref = useRef<Group>(null)
  const clock = useMemo(() => new StepClock(), [])
  useEffect(() => {
    clock.reset()
  }, [clock, index])
  useFrame((_, dt) => {
    const p = applying ? easeInOut(clock.tick(dt) / STEP_SECONDS.label) : 1
    if (!ref.current) return
    ref.current.position.y = outer[1] + 0.0022 + (1 - p) * SLIP_DROP
    ref.current.rotation.y = (1 - p) * 0.35
  })
  return (
    <group ref={ref} position={[0, outer[1] + 0.0022, -outer[2] * 0.2]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[w, d]} />
        <meshBasicMaterial color="#ffffff" side={DoubleSide} />
        <Edges color="#475569" />
      </mesh>
      {/* Vạch mã: ba vạch đậm để nhìn ra là tem có mã, không phải tờ giấy trắng. */}
      {[-0.28, 0, 0.28].map((x) => (
        <mesh key={x} rotation={[-Math.PI / 2, 0, 0]} position={[x * w, 0.0004, 0]}>
          <planeGeometry args={[w * 0.12, d * 0.6]} />
          <meshBasicMaterial color="#1e293b" side={DoubleSide} />
        </mesh>
      ))}
    </group>
  )
}

/** Bước đếm: mỗi món một dấu tròn trên mặt, hiện lần lượt theo thứ tự đặt; vẽ xuyên qua món nằm trên để đủ số dấu. */
function CountMarks({ placements, inner, index }: { placements: PackingPlacement[]; inner: PackingMm; index: number }): ReactNode {
  const refs = useRef<(Group | null)[]>([])
  const clock = useMemo(() => new StepClock(), [])
  useEffect(() => {
    clock.reset()
  }, [clock, index])
  useFrame((_, dt) => {
    const counted = countedAt(placements.length, clock.tick(dt) / STEP_SECONDS.count)
    refs.current.forEach((g, i) => {
      if (g) g.visible = i < counted
    })
  })
  return (
    <>
      {placements.map((p, i) => {
        const { center, size } = placementToThree(p, inner)
        const r = Math.max(0.006, Math.min(0.016, Math.min(size[0], size[2]) * 0.28))
        return (
          <group
            key={p.itemKey}
            ref={(g) => {
              refs.current[i] = g
            }}
            visible={false}
            position={[center[0], center[1] + size[1] / 2 + 0.002, center[2]]}
            rotation={[-Math.PI / 2, 0, 0]}
            renderOrder={10}
          >
            <mesh renderOrder={10}>
              <circleGeometry args={[r, 24]} />
              <meshBasicMaterial color="#16a34a" depthTest={false} side={DoubleSide} />
            </mesh>
            <mesh renderOrder={11}>
              <ringGeometry args={[r, r * 1.22, 24]} />
              <meshBasicMaterial color="#ffffff" depthTest={false} side={DoubleSide} />
            </mesh>
          </group>
        )
      })}
    </>
  )
}

export function PackingScene({
  boxCode,
  innerMm,
  outerMm,
  placements,
  profiles,
  steps,
  index,
  mailer = false,
  tintOf,
  slipColors,
  materials,
  pad,
  modelUrls,
}: {
  boxCode: string
  innerMm: PackingMm
  outerMm: PackingMm
  placements: PackingPlacement[]
  profiles: PackingItemProfile[] | undefined
  steps: PackStep[]
  index: number
  /** Kiện là túi niêm phong: không vẽ thùng, không có bước gập nắp. */
  mailer?: boolean
  /** Kiện gộp: màu theo đơn của từng món. */
  tintOf?: (placement: PackingPlacement) => string | undefined
  /** Kiện gộp: mỗi đơn 1 phiếu đóng gói. */
  slipColors?: string[]
  /** Vật tư của kiện (gối hơi, xốp hơi, tem…) để vẽ minh hoạ. */
  materials?: { name: string; quantity: number; code?: string | null }[]
  /** AOFP-881 — lớp lót đáy thùng: vẽ tấm lót và nâng mọi món lên đúng độ dày. */
  pad?: BottomPad | null
  /** 27/11/2026 — mô hình 3D Admin gắn cho thùng / túi / vật liệu chống sốc (trang Vật liệu đóng gói). */
  modelUrls?: PackagingModelUrls
}): ReactNode {
  const counts = useMemo(() => materialCounts(materials), [materials])
  const looks = useMaterialLooks()
  const boxLook = looks[boxCode]
  const inner = boxSize(innerMm)
  const outer = boxSize(outerMm)
  const boardY = Math.max(0, (outer[1] - inner[1]) / 2)
  // Toạ độ z của món tính từ MẶT TRÊN lớp lót: sàn đặt món cao hơn sàn thùng đúng độ dày lớp lót, lòng còn lại thấp đi.
  const padMm = !mailer && pad ? pad.thicknessMm : 0
  const floorY = boardY + padMm * MM
  const usableMm = padMm > 0 ? { ...innerMm, heightMm: innerMm.heightMm - padMm } : innerMm
  const padAt = steps.findIndex((s) => s.kind === 'pad')
  const current = steps[index]
  const lid = cartonLidAt(steps, index)
  const closing = !mailer && lid.closing
  // Admin tắt gập nắp cho mã thùng này thì thùng để mở suốt, hàng vẫn thấy được.
  const shut = !mailer && lid.closed && boxLook?.fold !== false
  const customUrl = modelUrls?.byCode[boxCode]
  const area = useMemo(() => workAreaFor(outerMm, innerMm, mailer), [outerMm, innerMm, mailer])
  const sealedAt = steps.findIndex((s) => s.kind === 'seal')
  // Từ lúc dán nắp, hàng đã nằm kín trong túi.
  const itemsHidden = (sealedAt >= 0 && index >= sealedAt) || shut
  const slipAt = steps.findIndex((s) => s.kind === 'slip')
  const fillAt = steps.findIndex((s) => s.kind === 'fill')
  const showSlips = slipAt >= 0 && index >= slipAt && !itemsHidden && !closing
  const stackTop = placements.reduce((top, p) => Math.max(top, (p.z + p.dz) * MM), 0)
  const standardCarton = <StandardCarton inner={inner} outer={outer} closing={closing} closed={shut} index={index} look={boxLook} />
  const carton = mailer ? (
    <ModelBoundary fallback={<Block size={[inner[0], Math.max(inner[1], 0.01), inner[2]]} color="#f1f5f9" />}>
      <Suspense fallback={null}>
        <MailerFromModel inner={inner} steps={steps} index={index} url={customUrl} look={boxLook} />
      </Suspense>
    </ModelBoundary>
  ) : customUrl ? (
    <ModelBoundary fallback={standardCarton}>
      <Suspense fallback={standardCarton}>
        <CartonFromModel path={customUrl} outer={outer} closing={closing} closed={shut} index={index} look={boxLook} />
      </Suspense>
    </ModelBoundary>
  ) : (
    standardCarton
  )

  return (
    <MaterialLooks.Provider value={looks}>
    <MaterialModelOverrides.Provider value={modelUrls?.byMaterialType ?? NO_OVERRIDES}>
      <StudioLight />
      <FloorShadow y={0.0005} scale={Math.max(outer[0], outer[2]) * 4} far={Math.max(outer[1], 0.2) * 2} resolution={512} />
      {/* Khu chuẩn bị: gấp, cho vào túi zip ở đây rồi mới đặt vào thùng. */}
      <group position={[area.center[0], 0.001, area.center[1]]} rotation={[-Math.PI / 2, 0, 0]}>
        <mesh>
          <planeGeometry args={[area.size, area.size]} />
          <meshBasicMaterial color="#a9d0bd" />
          <Edges color="#6fa48f" />
        </mesh>
      </group>
      {current?.kind === 'prepare' && counts.size > 0 ? <PrepareTray counts={counts} area={area} mailer={mailer} /> : null}
      {carton}
      {shut && lid.label !== 'none' ? <CartonLabel outer={outer} applying={lid.label === 'applying'} index={index} /> : null}
      {!mailer && counts.size > 0 && (closing || shut || (fillAt >= 0 && index >= fillAt)) ? (
        <CloseMaterials
          closed={shut}
          // Rơi vào ở bước chèn; các bước sau (phiếu, gập nắp) vật liệu đã nằm yên. Không có bước chèn thì rơi lúc gập.
          settled={shut || (fillAt >= 0 && index > fillAt)}
          closing={closing}
          counts={counts}
          placements={placements}
          inner={usableMm}
          innerSize={padMm > 0 ? boxSize(usableMm) : inner}
          outerSize={outer}
          floorY={floorY}
          index={index}
        />
      ) : null}
      {pad && padMm > 0 && padAt >= 0 && index >= padAt ? (
        <group position={[0, boardY, 0]}>
          <BottomPadSlab pad={pad} inner={inner} animate={index === padAt} index={index} />
        </group>
      ) : null}
      <group position={[0, floorY, 0]}>
        <PackedStack kind={current?.kind} index={index} lidLook={boxLook}>
        {showSlips && slipColors ? (
          <PackingSlips colors={slipColors} inner={inner} top={stackTop} animate={current?.kind === 'slip'} index={index} />
        ) : null}
        {current?.kind === 'count' ? <CountMarks placements={placements} inner={innerMm} index={index} /> : null}
        {placements.map((placement, item) => {
          const role = itemsHidden ? 'hidden' : itemRole(steps, index, item)
          return (
            <PlacedItem
              key={placement.itemKey}
              placement={placement}
              profile={profileFor(profiles, placement.sku)}
              inner={innerMm}
              role={role}
              kind={current?.item === item ? current.kind : undefined}
              index={index}
              tint={tintOf?.(placement)}
              area={area}
              floorY={floorY}
              steps={steps}
              item={item}
              bubble={needsBubbleSleeve(profileFor(profiles, placement.sku), counts.has('bubble_wrap'))}
            />
          )
        })}
        </PackedStack>
      </group>
    </MaterialModelOverrides.Provider>
    </MaterialLooks.Provider>
  )
}
