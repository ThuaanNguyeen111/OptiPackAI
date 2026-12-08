import type { ReactNode } from 'react'

/** Ánh sáng phẳng chung của cảnh đóng gói và các khung xem trước: mặt trên sáng nhất, mặt +x vừa, mặt +z tối hơn. */
export function StudioLight(): ReactNode {
  return (
    <>
      <ambientLight intensity={1.4} />
      <directionalLight position={[0.97, 1.74, 0.26]} intensity={2} />
    </>
  )
}
