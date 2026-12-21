import { describe, expect, it } from 'vitest'
import { PerspectiveCamera, Vector3 } from 'three'
import { sceneCorners } from '../../../utils/packing-layout'
import { FOV_DEGREES, goalFor } from './camera-fit'

const mm = (lengthMm: number, widthMm: number, heightMm: number) => ({ lengthMm, widthMm, heightMm })

describe('goalFor — khung toàn cảnh chứa đủ thùng, nắp mở và khu chuẩn bị', () => {
  it.each([
    ['thùng nhỏ', mm(156, 126, 86), false],
    ['thùng lớn', mm(606, 406, 406), false],
    ['túi niêm phong dọc', mm(250, 350, 60), true],
    ['túi niêm phong ngang', mm(350, 250, 60), true],
  ])('%s', (_, box, mailer) => {
    const corners = sceneCorners(box, box, mailer)
    for (const aspect of [0.6, 1, 1.8]) {
      const { position, target } = goalFor(corners, aspect)
      const camera = new PerspectiveCamera(FOV_DEGREES, aspect, 0.1, 100)
      camera.position.copy(position)
      camera.lookAt(target)
      camera.updateMatrixWorld(true)
      for (const corner of corners) {
        const p = new Vector3(...corner).project(camera)
        expect(Math.max(Math.abs(p.x), Math.abs(p.y)), `aspect ${String(aspect)}`).toBeLessThanOrEqual(1)
      }
    }
  })
})
