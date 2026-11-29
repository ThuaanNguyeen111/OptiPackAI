import { Color, Mesh, type Material, type Object3D } from 'three'
import { easeInOut } from './model-rigs'
import type { MaterialLook } from '../../../api/packaging-materials.api'

type Tintable = Material & { color?: Color; userData: { baseColor?: Color } }

/**
 * Đổi màu thân vật tư theo cấu hình (null = về màu gốc). Vật liệu được nhân bản một lần cho mỗi
 * mesh vì bản clone của useGLTF dùng chung vật liệu với file trong cache.
 * `only` = chỉ đổi vật liệu có tên bắt đầu bằng các tiền tố này (VD túi niêm phong giữ màu tem).
 */
export function applyTint(root: Object3D, color: string | null, only?: string[]): void {
  root.traverse((obj) => {
    if (!(obj instanceof Mesh)) return
    // Chưa từng đổi màu mà vẫn để màu gốc: khỏi nhân bản vật liệu.
    if (!color && !obj.userData.ownMaterial) return
    if (!obj.userData.ownMaterial) {
      obj.material = Array.isArray(obj.material) ? obj.material.map((m: Material) => m.clone()) : (obj.material as Material).clone()
      obj.userData.ownMaterial = true
    }
    const list = (Array.isArray(obj.material) ? obj.material : [obj.material]) as Tintable[]
    for (const m of list) {
      if (!m.color || (only && !only.some((p) => m.name.startsWith(p)))) continue
      m.userData.baseColor ??= m.color.clone()
      m.color.copy(color ? new Color(color) : m.userData.baseColor)
    }
  })
}

/** Một vòng 6 s ở tốc độ 1: đứng yên 1 s → chạy tới 2 s → giữ 1 s → chạy lùi 2 s. */
const LOOP_SECONDS = 6

export function loopProgress(t: number): number {
  const s = t % LOOP_SECONDS
  if (s < 1) return 0
  if (s < 3) return easeInOut((s - 1) / 2)
  if (s < 4) return 1
  return 1 - easeInOut((s - 4) / 2)
}

/** Tiến độ xem trước theo cấu hình: tắt chuyển động = đứng ở trạng thái cuối. */
export function previewProgress(look: MaterialLook, elapsed: number): number {
  return look.animate ? loopProgress(elapsed * look.speed) : 1
}

/** Cách "gập" thật của từng loại vật liệu chống sốc. */
export type CushionMotion = 'halfFold' | 'inflate' | 'crumple' | 'fitCorner' | 'stick'

export function cushionMotion(type: string): CushionMotion {
  switch (type) {
    case 'air_pillow':
      return 'inflate'
    case 'kraft_paper':
      return 'crumple'
    case 'foam_corner':
      return 'fitCorner'
    case 'fragile_tape':
      return 'stick'
    default:
      // Xốp hơi, giấy lụa, vách ngăn carton: gấp đôi tấm.
      return 'halfFold'
  }
}
