import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import type { Vector3 } from 'three'
import { goalFor, type CameraFocus } from './camera-fit'

const MOVE_SECONDS = 1.6

type Controls = {
  target: Vector3
  update: () => void
  addEventListener: (type: 'start', listener: () => void) => void
  removeEventListener: (type: 'start', listener: () => void) => void
}

/**
 * Đưa camera tới vùng của bước hiện tại, theo tỉ lệ khung thật nên khung hẹp vẫn thấy trọn.
 * Người dùng kéo xoay thì nhường lại ngay; sang bước khác mới chỉnh tiếp.
 */
export function StepCamera({ focus, resetKey, quarter = 0 }: { focus: CameraFocus; resetKey: number; quarter?: number }): null {
  const camera = useThree((state) => state.camera)
  const controls = useThree((state) => state.controls) as unknown as Controls | null
  const width = useThree((state) => state.size.width)
  const height = useThree((state) => state.size.height)
  const goal = useMemo(() => goalFor(focus, width / Math.max(height, 1), quarter), [focus, width, height, quarter])
  const remaining = useRef(0)
  const snap = useRef(true)

  useEffect(() => {
    remaining.current = MOVE_SECONDS
  }, [goal])

  useEffect(() => {
    snap.current = true
  }, [resetKey])

  useEffect(() => {
    if (!controls) return
    const release = (): void => {
      remaining.current = 0
    }
    controls.addEventListener('start', release)
    return () => controls.removeEventListener('start', release)
  }, [controls])

  useFrame((_, dt) => {
    if (!controls) return
    if (snap.current) {
      snap.current = false
      remaining.current = 0
      camera.position.copy(goal.position)
      controls.target.copy(goal.target)
      controls.update()
      return
    }
    if (remaining.current <= 0) return
    remaining.current -= dt
    const blend = 1 - Math.exp(-3.5 * dt)
    camera.position.lerp(goal.position, blend)
    controls.target.lerp(goal.target, blend)
    controls.update()
  })

  return null
}
