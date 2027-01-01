import { useLayoutEffect, useState, type RefObject } from 'react'

export const RAIL = 248
export const WORK = 590

export type PickLayout = {
  /** Khung đủ rộng để nhóm chờ, kệ, khay và ô quét đứng cạnh nhau. */
  wide: boolean
  /** Chỗ của danh sách món: dải trên kệ, hoặc cả bảng dưới khu lấy khi mọi mã ô là kiểu cũ nên không có kệ để vẽ. */
  list: 'strip' | 'below'
  /** Bề ngang khối ô cần tới khi nhóm chờ đang mở: số kệ vẽ tính theo mức này nên thu, mở không đổi số kệ. */
  placeBase: number
  /** Chừa sẵn cho tên dài nhất của nhóm để đổi món không đẩy kệ. */
  itemHeight: number
}

type PickLayoutInput = {
  /** Số ký tự của tên từng món. */
  names: readonly number[]
  longItem: boolean
  /** Mọi mã ô của nhóm là kiểu cũ. */
  plain: boolean
}

export function pickLayout(width: number, input: PickLayoutInput): PickLayout {
  const wide = width >= 1090
  const list = wide && input.plain ? 'below' : 'strip'
  const placeBase = wide ? width - RAIL : width
  const room = Math.max(260, (wide ? placeBase - WORK : width) - 44)
  const lines = Math.min(3, Math.max(1, ...input.names.map((name) => Math.ceil((name * 8.4) / room))))
  return { wide, list, placeBase, itemHeight: lines * 24 + 40 + (input.longItem ? 40 : 0) }
}

/** Đo khung thật, không đo nội dung, nên đổi món không bao giờ đổi bố cục. */
export function usePickLayout(frame: RefObject<HTMLElement | null>, input: PickLayoutInput): PickLayout {
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    const element = frame.current
    if (!element || typeof ResizeObserver === 'undefined') return
    const measure = (): void => setWidth(element.clientWidth)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [frame])
  return pickLayout(width, input)
}
