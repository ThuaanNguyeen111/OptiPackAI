import { useEffect, useMemo, type ReactNode, type Ref } from 'react'
import { MeshLambertMaterial, type Mesh } from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { MM, type Vec3 } from '../../../utils/packing-layout'
import { layFlat, standRotation } from '../../../utils/garment-fold'
import { categoryColor } from '../product-models'
import { artFor, sideTexture, topTexture } from './item-art'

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
    const plain = (): MeshLambertMaterial => new MeshLambertMaterial({ color: categoryColor(category) })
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

/** Món cứng có nét vẽ (hộp giày) đúng khối engine tính; `size` theo hệ three. */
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
  const { flat, thickAxis } = layFlat(size, orientation)
  return (
    <group rotation={standRotation(thickAxis)}>
      <DrawnBlock category={category} size={flat} zip={zip} meshRef={meshRef} />
    </group>
  )
}
