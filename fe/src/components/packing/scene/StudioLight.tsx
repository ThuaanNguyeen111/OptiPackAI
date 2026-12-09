import type { ReactNode } from 'react'
import { ContactShadows } from '@react-three/drei'

/** Nền và ánh sáng phẳng chung của cảnh đóng gói và các khung xem trước: mặt trên sáng nhất, mặt +x vừa, mặt +z tối hơn. */
export function StudioLight(): ReactNode {
  return (
    <>
      {/* Cùng một nền ở giao diện sáng lẫn tối: màu hàng và nét mực chọn cho nền này. */}
      <color attach="background" args={['#d4ecdd']} />
      <ambientLight intensity={1.4} />
      <directionalLight position={[0.97, 1.74, 0.26]} intensity={2} />
    </>
  )
}

/** Bóng mềm dưới đáy vật, để vật đứng trên nền thay vì lơ lửng. */
export function FloorShadow(props: { y: number; scale: number; far: number; resolution: number }): ReactNode {
  const { y, ...rest } = props
  return <ContactShadows position={[0, y, 0]} opacity={0.3} blur={2.4} color="#1d4640" {...rest} />
}
