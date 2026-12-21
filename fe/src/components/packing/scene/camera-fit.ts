import { MathUtils, Vector3 } from 'three'
import type { Vec3 } from '../../../utils/packing-layout'

/** Các điểm phải nằm trọn trong khung hình; gốc = tâm đáy thùng, đơn vị mét. */
export type CameraFocus = Vec3[]

/** Nhìn đẳng trắc như hình minh hoạ: ba trục lệch đều, góc nhìn hẹp để cạnh song song gần như không chụm lại. */
const VIEW_DIRECTION = new Vector3(1, 1, 1).normalize()
const VIEW_RIGHT = new Vector3(1, 0, -1).normalize()
const VIEW_UP = new Vector3().crossVectors(VIEW_DIRECTION, VIEW_RIGHT).normalize()
export const FOV_DEGREES = 14
const MARGIN = 1.08

export function goalFor(focus: CameraFocus, aspect: number): { position: Vector3; target: Vector3 } {
  const tanHalf = Math.tan(MathUtils.degToRad(FOV_DEGREES / 2))
  const span = (axis: Vector3): { mid: number; half: number } => {
    const along = focus.map((p) => axis.x * p[0] + axis.y * p[1] + axis.z * p[2])
    const [low, high] = [Math.min(...along), Math.max(...along)]
    return { mid: (low + high) / 2, half: (high - low) / 2 }
  }
  const [right, up, near] = [span(VIEW_RIGHT), span(VIEW_UP), span(VIEW_DIRECTION)]
  const distance = (Math.max(right.half / Math.max(aspect, 0.1), up.half) / tanHalf) * MARGIN + near.half
  const target = new Vector3()
    .addScaledVector(VIEW_RIGHT, right.mid)
    .addScaledVector(VIEW_UP, up.mid)
    .addScaledVector(VIEW_DIRECTION, near.mid)
  return { target, position: target.clone().addScaledVector(VIEW_DIRECTION, distance) }
}
