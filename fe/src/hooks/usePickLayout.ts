import { useLayoutEffect, useState, type CSSProperties, type RefObject } from 'react'

export type PickLayout = {
  /** Khung đủ rộng: danh sách bên trái, một việc đang làm bên phải. Hẹp hơn thì giữ một cột như trên máy tính bảng. */
  wide: boolean
  /**
   * `bands`: khay cạnh món, ô quét trọn bề ngang. `cols`: khay là cột riêng tới đáy. `stack`: khay dưới món, cho mã ô không có hình kệ.
   * `done`: đã lấy xong, khay trọn bề ngang rồi tới món.
   */
  work: 'bands' | 'cols' | 'stack' | 'done'
  mapped: boolean
  /** Số tầng cao nhất trong kho. */
  tiers: number
  /** Kệ cao tới mức phải đứng cạnh mã ô; chỉ để khung chờ vẽ đúng dáng. */
  beside: boolean
  trayCols: number
  listWidth: number
  /** Còn chỗ dưới danh sách để mở sẵn các nhóm chờ lấy. */
  queue: boolean
  itemHeight: number
  /** Chiều cao một khay khi khay nằm thành lưới trọn bề ngang (`stack`, `done`). */
  trayHeight: number
  /** Khoảng cách giữa các khối. */
  gap: number
  /** Thấp hơn mức này thì khung cuộn thay vì chồng lên nhau. */
  minHeight: number
  /** Chiều cao mặt kệ khi kệ nằm dưới mã ô, bằng nhau cho mọi ô của nhóm. Cả dải cao thêm `PLACE_REST`. */
  faceHeight: number
}

export type PickLayoutInput = {
  items: number
  trays: number
  /** Số tầng cao nhất trong kho; 0 là không ô nào của nhóm vẽ được hình kệ. */
  tiers: number
  /** Ô đang lấy không có hình kệ (mã ô kiểu cũ, chưa gán ô). */
  plain: boolean
  /** Số món đang có dòng báo hỏng, thiếu (cao thêm một dòng). */
  issues: number
  /** Nhóm có món lấy ở nhiều ô hoặc khách đồng ý thiếu: thẻ món cao hơn. */
  longItem: boolean
  /** Bước này không quét được: chỗ của món chỉ chừa theo tên món đang xem (số ký tự). */
  viewing?: number
  /** Tên hàng kèm phân loại dài mấy chữ, mỗi món một số. */
  names: readonly number[]
  /** Đã lấy đủ hoặc đã bàn giao: không còn mã vạch, ô quét. */
  done?: boolean
}

type Frame = { width: number; height: number; rem: number }

const WIDE = 68.125
const WORK = 36.75
const TIGHT = 0.75
/** Mã ô, câu chỉ đường, chân kệ và lối đi, chưa tính mặt kệ. */
export const PLACE_REST = 8.7
/** Kệ đứng cạnh mã ô chỉ tốn thêm chân kệ và lối đi. */
const BESIDE_REST = 4.5
/** Dải mã ô không có hình kệ: cao vừa nội dung. */
const PLATE = 9.125
const BARCODE = 4
const STATUS = 2.125
/** Ô quét và nút xác nhận. */
const SCAN = 6.625
const TRAY_HEAD = 2.125
const TRAY = 2.625
const TRAY_GAP = 0.375
/** Món đang chọn khi đã lấy xong: một dòng tên, tối đa hai dòng số liệu. */
const DONE_ITEM = 4.25
/** Mặt kệ thấp nhất còn đọc được: kệ tới 4 tầng nằm dưới mã ô, kệ cao hơn đứng cạnh nên bớt được phần chữ. */
const minFaceFor = (tiers: number): number => (tiers <= 4 ? Math.max(4.5, tiers * 1.1875) : Math.max(4.75, tiers + BESIDE_REST - PLACE_REST))
const clamp = (value: number, min: number, max: number): number => Math.max(min, Math.min(max, value))

/**
 * Mọi số đo tính bằng rem để máy đặt chữ to vẫn chia đúng. Ô quét và nút xác nhận neo ở đáy, cách đáy đúng `gap`;
 * `gap`, bề ngang danh sách và kiểu cột chỉ phụ thuộc nhóm đơn và cỡ màn nên đổi món thì hai chỗ này đứng yên.
 */
export function pickLayout(frame: Frame, input: PickLayoutInput): PickLayout {
  const W = frame.width / frame.rem
  const H = frame.height / frame.rem
  const mapped = input.tiers > 0
  if (W < WIDE) {
    return { wide: false, work: 'cols', mapped: mapped && !input.plain, tiers: input.tiers, beside: input.tiers > 4, trayCols: 1, listWidth: 0, queue: false, itemHeight: 0, trayHeight: 0, gap: TIGHT, minHeight: 0, faceHeight: 0 }
  }
  const usual = clamp(W * 0.29, 19.5, 28)
  const roomy = W - usual >= 52
  const listWidth = roomy ? usual : clamp(W - WORK - 14.2, 17, 28)
  const rest = W - listWidth
  // Tên dài xuống dòng thì danh sách cao thêm, nhóm chờ chỉ mở khi thật sự còn chỗ.
  const wraps = input.names.reduce((sum, name) => sum + Math.max(0, Math.ceil((name * 0.5) / (listWidth - 5.5)) - 1), 0)
  const queue = H - (3.75 + input.items * 3.4 + wraps * 1.25 + input.issues * 2.6) >= 9.75

  const itemFor = (width: number): number => 3.5 + clamp(Math.ceil(((input.viewing ?? Math.max(0, ...input.names)) * 0.66) / width), 1, 3) * 1.75 + (input.longItem ? 3.5 : 0)
  const colsFor = (width: number): number => clamp(Math.floor(width / 15.5), 1, Math.max(1, input.trays))
  const traysFor = (cols: number): number => (input.trays > 0 ? TRAY_HEAD + Math.ceil(input.trays / cols) * (TRAY + TRAY_GAP) : 0)
  // Cột món đủ rộng cho mã vạch hai điểm ảnh mỗi vạch, phần còn lại là khay.
  const itemWidth = Math.max(WORK, rest / 2)

  const solve = (shelf: boolean, columns: boolean | null): PickLayout => {
    const minFace = shelf ? minFaceFor(input.tiers) : 0
    const easyFace = shelf ? Math.max(6.5, minFace, input.tiers > 4 ? input.tiers * 1.375 + BESIDE_REST - PLACE_REST : 0) - minFace : 0
    const maxFace = shelf ? Math.max(minFace + easyFace, Math.min(13, input.tiers * 5.5)) : 0
    const place = shelf ? PLACE_REST + minFace : PLATE
    const beside = (shelf ? BARCODE : 0) + STATUS + TIGHT
    const finish = (work: PickLayout['work'], trayCols: number, itemHeight: number, used: number): PickLayout => {
      // Phần cao dư: mặt kệ về cỡ thường, nới khoảng cách một chút, rồi cho mặt kệ, còn nữa mới nới tiếp.
      let spare = Math.max(0, H - used - 4 * TIGHT)
      const easy = Math.min(easyFace, spare)
      spare -= easy
      const first = Math.min(0.5, spare / 4)
      spare -= first * 4
      const face = Math.min(maxFace - minFace - easyFace, spare)
      spare -= face
      const height = minFace + easy + face
      return { wide: true, work, mapped: shelf, tiers: input.tiers, beside: input.tiers > 4 && height / input.tiers < 1.28, trayCols, listWidth, queue, itemHeight, trayHeight: TRAY, minHeight: used + 4 * TIGHT, gap: TIGHT + first + Math.min(shelf ? 1 : 1.75, spare / 4), faceHeight: height }
    }
    if (!shelf && (roomy ? columns !== true : columns === null)) {
      const trayCols = colsFor(rest - 3)
      const item = itemFor(rest - 3)
      const used = place + item + traysFor(trayCols) + STATUS + SCAN
      if (used + 4 * TIGHT <= H) return finish('stack', trayCols, item, used)
    }
    if (roomy && columns !== true) {
      const trayCols = colsFor(rest - itemWidth - 1.5)
      const item = itemFor(itemWidth - 3)
      const over = Math.max(0, traysFor(trayCols) - item - beside)
      const used = place + item + over + (shelf ? BARCODE : 0) + STATUS + SCAN
      const columnFits = 3 + input.trays * 2.9 <= item + beside + SCAN
      if (columns === false || (used + easyFace + 4 * TIGHT <= H && (over <= 2 || !columnFits))) return finish('bands', trayCols, item + over, used)
    }
    const item = itemFor(WORK - 2.75)
    return finish('cols', 1, item, place + item + (shelf ? BARCODE : 0) + STATUS + SCAN)
  }

  const group = solve(mapped, null)
  // Nhóm lẫn mã ô kiểu cũ: chỉ đổi phần phía trên, đáy và bề ngang ô quét giữ theo nhóm.
  const layout = mapped && input.plain ? { ...solve(false, group.work === 'cols'), gap: group.gap } : group
  const { gap } = layout
  const gapIn = Math.min(gap, layout.mapped ? 1.5 : 2)
  if (!input.done) {
    if (layout.work !== 'stack' || input.trays === 0) return layout
    // Mã ô không có hình kệ thì dải trên thấp: chỗ dư cho khay cao lên, còn lại chia đều ba khe.
    const rows = Math.ceil(input.trays / layout.trayCols)
    const spare = H - PLATE - layout.itemHeight - TRAY_HEAD - rows * (TRAY + TRAY_GAP) - STATUS - SCAN - 4 * gap
    return { ...layout, trayHeight: TRAY + clamp((spare * 0.35) / rows, 0, 1.375) }
  }
  // Lấy xong: giữ kệ, khoảng cách và chỗ nút như lúc đang lấy; khay và món nằm vào chỗ cũ của mã vạch, ô quét.
  const trayCols = colsFor(rest - 3)
  const rows = Math.max(1, Math.ceil(input.trays / trayCols))
  const room = H - (layout.mapped ? PLACE_REST + layout.faceHeight : PLATE) - STATUS - 3 - 3 * gap
  const least = (input.trays > 0 ? TRAY_HEAD + rows * (TRAY + TRAY_GAP) : 0) + gapIn + DONE_ITEM
  const lower = layout.mapped ? clamp(least - room, 0, Math.max(0, layout.faceHeight - minFaceFor(input.tiers))) : 0
  const spare = Math.max(0, room - least)
  return { ...layout, work: 'done', trayCols, faceHeight: layout.faceHeight - lower, trayHeight: TRAY + clamp((spare * 0.6) / rows, 0, layout.mapped ? 2.375 : 4), minHeight: H - room + least - Math.max(0, layout.faceHeight - lower - minFaceFor(input.tiers)) }
}

/** Đo khung thật (không đo nội dung) nên đổi món không bao giờ đổi bố cục. */
export function usePickLayout(frame: RefObject<HTMLElement | null>, input: PickLayoutInput): PickLayout {
  const [box, setBox] = useState<Frame>({ width: 0, height: 0, rem: 16 })
  useLayoutEffect(() => {
    const element = frame.current
    if (!element || typeof ResizeObserver === 'undefined') return
    const measure = (): void => {
      let used = 0
      for (const child of element.children) if (!child.hasAttribute('data-frame')) used += child.getBoundingClientRect().height
      const next = { width: element.clientWidth, height: element.clientHeight - used, rem: parseFloat(getComputedStyle(document.documentElement).fontSize) || 16 }
      setBox((prev) => (prev.width === next.width && Math.abs(prev.height - next.height) < 1 && prev.rem === next.rem ? prev : next))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    for (const child of element.children) if (!child.hasAttribute('data-frame')) observer.observe(child)
    return () => observer.disconnect()
  })
  return pickLayout(box, input)
}

export function layoutProps(layout: PickLayout): { 'data-frame': string; 'data-work'?: string; 'data-nomap'?: string; style?: CSSProperties } {
  if (!layout.wide) return { 'data-frame': '' }
  return {
    'data-frame': '',
    'data-work': layout.work,
    'data-nomap': layout.mapped ? undefined : '',
    style: {
      '--tray-cols': layout.trayCols,
      '--frame-min': `${String(layout.minHeight)}rem`,
      '--list-width': `${String(layout.listWidth)}rem`,
      '--tray-height': `${String(layout.trayHeight)}rem`,
      '--item-height': `${String(layout.itemHeight)}rem`,
      '--face': `${String(layout.faceHeight)}rem`,
      '--gap': `${String(layout.gap)}rem`,
    } as CSSProperties,
  }
}
