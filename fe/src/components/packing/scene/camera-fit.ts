import { MathUtils, Vector3 } from 'three'
import type { Vec3 } from '../../../utils/packing-layout'

/** Các điểm phải nằm trọn trong khung hình; gốc = tâm đáy thùng, đơn vị mét. */
export type CameraFocus = Vec3[]

/** Nhìn đẳng trắc như hình minh hoạ: ba trục lệch đều, góc nhìn hẹp để cạnh song song gần như không chụm lại. */
const UP_AXIS = new Vector3(0, 1, 0)
/** Hướng nhìn theo góc (0–3): mỗi góc xoay quanh trục đứng thêm 90° — nhìn đủ 4 phía của thùng. */
function viewAxes(quarter: number): { direction: Vector3; right: Vector3; up: Vector3 } {
  const turn = (((quarter % 4) + 4) % 4) * (Math.PI / 2)
  const direction = new Vector3(1, 1, 1).normalize().applyAxisAngle(UP_AXIS, turn)
  const right = new Vector3(1, 0, -1).normalize().applyAxisAngle(UP_AXIS, turn)
  return { direction, right, up: new Vector3().crossVectors(direction, right).normalize() }
}
export const FOV_DEGREES = 14
const MARGIN = 1.08

export function goalFor(focus: CameraFocus, aspect: number, quarter = 0): { position: Vector3; target: Vector3 } {
  const { direction: VIEW_DIRECTION, right: VIEW_RIGHT, up: VIEW_UP } = viewAxes(quarter)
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
