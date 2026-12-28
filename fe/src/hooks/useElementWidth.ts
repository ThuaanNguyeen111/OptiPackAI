import { useLayoutEffect, useState, type RefObject } from 'react'

/**
 * Bề rộng thật của một khối, theo cả lúc đóng mở menu bên. Dùng khi màn hẹp phải đổi thứ tự khối trong trang
 * (CSS chỉ đổi được chỗ nhìn, phím Tab và trình đọc vẫn đi thứ tự cũ). Chưa đo được thì `null`.
 */
export function useElementWidth(ref: RefObject<HTMLElement | null>): number | null {
  const [width, setWidth] = useState<number | null>(null)
  useLayoutEffect(() => {
    const element = ref.current
    if (!element || typeof ResizeObserver === 'undefined') return
    const measure = (): void => setWidth(element.clientWidth || null)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [ref])
  return width
}
