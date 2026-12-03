import { useThree } from '@react-three/fiber'
import { useMemo } from 'react'
import { PMREMGenerator, type Texture, type WebGLRenderer } from 'three'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'

// Một envMap cho mỗi renderer — dựng tại chỗ (không tải HDR từ mạng) để thuỷ tinh/kim loại có phản chiếu.
const cache = new WeakMap<WebGLRenderer, Texture>()

/** Chỉ gắn vào vật liệu hình cơ bản, không đặt scene.environment nên mô hình GLB giữ ánh sáng cũ. */
export function usePrimitiveEnvMap(): Texture {
  const gl = useThree((s) => s.gl)
  return useMemo(() => {
    const hit = cache.get(gl)
    if (hit) return hit
    const pmrem = new PMREMGenerator(gl)
    const texture = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
    pmrem.dispose()
    cache.set(gl, texture)
    return texture
  }, [gl])
}
