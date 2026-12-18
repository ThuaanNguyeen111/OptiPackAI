import { useEffect, useMemo, type ReactNode, type Ref } from 'react'
import { CylinderGeometry, MeshLambertMaterial, SphereGeometry, TorusGeometry, type BufferGeometry, type Mesh } from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { MM, type Vec3 } from '../../../utils/packing-layout'
import { layFlat, standRotation } from '../../../utils/garment-fold'
import { artColor, artFor, sideTexture, topTexture } from './item-art'

/** Phần mặt trên dùng cho mảnh này: [gốc, độ dài] theo x và z, tỉ lệ 0–1 của cả món. */
export type TopCrop = { x: [number, number]; z: [number, number] }

const WHOLE: TopCrop = { x: [0, 1], z: [0, 1] }

/** Khối nằm phẳng có nét vẽ trên mặt. `under` = vẽ mặt dưới để khi lật lên thành mặt trên của món `under.size`. */
export function DrawnBlock({
  category,
  size: [w, t, d],
  artSize,
  crop = WHOLE,
  zip,
  under,
  plainTop = false,
  meshRef,
  position,
}: {
  category: string
  size: Vec3
  /** Cỡ của cả món khi khối chỉ là một phần; thiếu = chính khối. */
  artSize?: Vec3
  crop?: TopCrop
  zip: boolean
  under?: { size: Vec3; flipAxis: 'x' | 'z' }
  /** Mặt trên là lưng áo: chỉ có màu vải. */
  plainTop?: boolean
  meshRef?: Ref<Mesh>
  position?: Vec3
}): ReactNode {
  const geometry = useMemo(() => {
    const radius = Math.min(artFor(category)?.hard ? 0.0008 : 0.004, Math.min(w, t, d) * 0.25)
    return new RoundedBoxGeometry(w, t, d, 3, radius)
  }, [category, w, t, d])
  const [aw, ad] = [artSize?.[0] ?? w, artSize?.[2] ?? d]
  const [x0, xs] = crop.x
  const [z0, zs] = crop.z
  const [uw, ud, flipAxis] = [under?.size[0] ?? 0, under?.size[2] ?? 0, under?.flipAxis]
  const materials = useMemo(() => {
    const side = new MeshLambertMaterial({ map: sideTexture(category, d / MM, t / MM) })
    const front = new MeshLambertMaterial({ map: sideTexture(category, w / MM, t / MM) })
    const plain = (): MeshLambertMaterial => new MeshLambertMaterial({ color: artColor(category) })
    let top = plain()
    if (!plainTop) {
      const map = topTexture(category, aw / MM, ad / MM, zip)
      map.repeat.set(xs, zs)
      map.offset.set(x0, 1 - z0 - zs)
      top = new MeshLambertMaterial({ map })
    }
    let bottom = plain()
    if (flipAxis) {
      const map = topTexture(category, uw / MM, ud / MM, zip)
      // Mặt dưới của hộp: lật quanh trục z thì ảnh phải xoay 180° để cổ áo nằm đúng phía.
      if (flipAxis === 'z') {
        map.center.set(0.5, 0.5)
        map.rotation = Math.PI
      }
      bottom = new MeshLambertMaterial({ map })
    }
    return [side, side, top, bottom, front, front]
  }, [category, w, t, d, aw, ad, x0, xs, z0, zs, zip, uw, ud, flipAxis, plainTop])
  useEffect(() => () => geometry.dispose(), [geometry])
  useEffect(
    () => () => {
      for (const m of new Set(materials)) {
        m.map?.dispose()
        m.dispose()
      }
    },
    [materials],
  )
  return <mesh ref={meshRef} geometry={geometry} material={materials} position={position} />
}

// Màu vật liệu của cảnh 3D, không theo giao diện sáng / tối.
const CORD = '#b9824a'

/**
 * Túi xách nằm trong túi chống bụi, trong khối `size` (m, hệ three, tâm khối ở gốc): dáng túi xách (thân hình thang,
 * quai cong) phủ vải mộc, dây rút thắt quanh miệng có nút và hai đuôi rủ xuống mặt trước. Một geometry nhiều nhóm vật liệu
 * (0 thân, 1 quai, 2 dây) để mờ dần cùng lúc như khối vẽ khác. Xuất ra để test giữ hình trong khối.
 */
// eslint-disable-next-line react-refresh/only-export-components
export function dustBagGeometry([w, h, d]: Vec3): BufferGeometry {
  // Quai chiếm phần trên khối; thân túi phần còn lại. Quai thấp hơn khi túi dẹt.
  const tube = Math.max(0.002, Math.min(d * 0.14, h * 0.05))
  const handleR = Math.min(w * 0.24, h * 0.26)
  const bodyH = h - handleR - tube
  const bodyTop = -h / 2 + bodyH
  const body = new RoundedBoxGeometry(w, bodyH, d, 6, Math.min(w, bodyH, d) * 0.3)
  body.translate(0, -h / 2 + bodyH / 2, 0)
  // Dáng túi xách: miệng hẹp hơn đáy (hình thang), vải phủ ngoài bo mềm.
  const taperFrom = -h / 2 + bodyH * 0.2
  const bodyPos = body.attributes.position
  if (bodyPos) {
    for (let i = 0; i < bodyPos.count; i++) {
      const t = Math.min(1, Math.max(0, (bodyPos.getY(i) - taperFrom) / (bodyTop - taperFrom)))
      bodyPos.setX(i, bodyPos.getX(i) * (1 - 0.16 * t))
      bodyPos.setZ(i, bodyPos.getZ(i) * (1 - 0.3 * t * t))
    }
    body.computeVertexNormals()
  }

  // Quai túi nhô lên dưới lớp vải: nửa vòng xuyến, chân quai cắm vào miệng túi.
  const handle = new TorusGeometry(handleR, tube, 10, 32, Math.PI)
  handle.translate(0, bodyTop - tube * 0.6, 0)

  // Dây rút thắt quanh miệng túi, nút ở giữa mặt trước, hai đuôi rủ xuống.
  const pinchY = bodyTop - bodyH * 0.08
  const cordR = Math.max(0.0012, Math.min(w, d) * 0.03)
  const t = Math.min(1, Math.max(0, (pinchY - taperFrom) / (bodyTop - taperFrom)))
  const halfX = (w / 2) * (1 - 0.16 * t)
  const halfZ = (d / 2) * (1 - 0.3 * t * t) + cordR * 0.5
  const ring = new TorusGeometry(1, cordR, 6, 48)
  ring.rotateX(Math.PI / 2)
  ring.scale(halfX * 0.97, 1, halfZ)
  ring.translate(0, pinchY, 0)
  const knot = new SphereGeometry(cordR * 2.2, 10, 8)
  knot.translate(0, pinchY, halfZ)
  const tail = (lean: number): BufferGeometry => {
    const len = bodyH * 0.32
    const g = new CylinderGeometry(cordR * 0.9, cordR * 0.9, len, 6)
    g.translate(0, -len / 2, 0)
    g.rotateZ(lean)
    g.translate(0, pinchY, halfZ + cordR)
    return g
  }
  const tails = [tail(0.3), tail(-0.2)]
  // RoundedBoxGeometry không có chỉ mục, các hình khác có: gộp phải cùng một kiểu.
  const flat = (gs: BufferGeometry[]): BufferGeometry[] => gs.map((g) => (g.index ? g.toNonIndexed() : g))
  const groups = [flat([body]), flat([handle]), flat([ring, knot, ...tails])]
  const parts = groups.map((g) => mergeGeometries(g))
  const merged = parts.every((g): g is BufferGeometry => g !== null) ? mergeGeometries(parts, true) : null
  for (const g of new Set([body, handle, ring, knot, ...tails, ...groups.flat(), ...parts])) if (g && g !== merged) g.dispose()
  if (!merged) throw new Error('dustBagGeometry: không gộp được hình túi')
  return merged
}

function DrawnDustBag({ size, meshRef }: { size: Vec3; meshRef?: Ref<Mesh> }): ReactNode {
  const [w, h, d] = size
  const geometry = useMemo(() => dustBagGeometry([w, h, d]), [w, h, d])
  const materials = useMemo(
    () => [
      new MeshLambertMaterial({ color: artColor('bag') }),
      new MeshLambertMaterial({ color: '#e9d8b4' }),
      new MeshLambertMaterial({ color: CORD }),
    ],
    [],
  )
  useEffect(() => () => geometry.dispose(), [geometry])
  useEffect(() => () => materials.forEach((m) => m.dispose()), [materials])
  return <mesh ref={meshRef} geometry={geometry} material={materials} />
}

/** Món cứng có nét vẽ (hộp giày) đúng khối engine tính; `size` theo hệ three. Túi xách: túi chống bụi dựng hình. */
export function DrawnItem({
  category,
  size,
  orientation,
  zip,
  meshRef,
}: {
  category: string
  size: Vec3
  orientation: string
  zip: boolean
  meshRef?: Ref<Mesh>
}): ReactNode {
  if (category === 'bag') return <DrawnDustBag size={size} meshRef={meshRef} />
  const { flat, thickAxis } = layFlat(size, orientation)
  return (
    <group rotation={standRotation(thickAxis)}>
      <DrawnBlock category={category} size={flat} zip={zip} meshRef={meshRef} />
    </group>
  )
}
