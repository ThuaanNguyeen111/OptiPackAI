import { parseBinPlace } from '../../../lib/shelf-map'
import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react'

/** Một lượt vừa lấy xong. Có lượt thì mới có chuyển động; mở trang, tải lại, đổi nhóm đều không có. */
export type PickedRun = {
  id: number
  bin: string
  next: string
  text: string
  left: number
  /** Lượt trước chưa hết giờ giữ mà lượt này đã tới cùng ô. */
  chain: boolean
}
export type Flight = { tray: string; count: number }
export const LAND = 620
const calmMotion = (): boolean => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

/** Ô kế trên hình kệ. Ô kế ở mặt kệ khác thì không có: lúc đó câu "Tiếp theo" và sơ đồ trượt dẫn đường. */
function cellOf(root: HTMLElement, bin: string): Element | null {
  const at = parseBinPlace(bin)
  const face = at ? root.querySelector(`[data-face="${at.zone}-${String(at.aisle)}-${at.side}"]`) : null
  return root.querySelector(`[data-cell="${bin}"]`) ?? (at ? (face?.querySelector(`[data-at="${String(at.rack)}-${String(at.tier)}-${String(at.cell)}"]`) ?? null) : null)
}

/**
 * Lớp bay nằm trên cùng, ngoài phần trang đổi món, nên đoạn 900 đến 1.200 ms không bị cắt khi món kế lên.
 * Đo vị trí một lần lúc bắt đầu; chỉ đổi `transform` và `opacity`.
 */
export function FlyLayer({ frame, run, flights, onLand }: { frame: RefObject<HTMLElement | null>; run: PickedRun | null; flights: readonly Flight[]; onLand: (id: number, tray: string) => void }) {
  const layer = useRef<HTMLDivElement>(null)
  const live = useRef<Animation[]>([])
  const land = useRef(onLand)
  useEffect(() => {
    land.current = onLand
  })
  const id = run?.id ?? 0
  useLayoutEffect(() => {
    const host = layer.current
    const root = frame.current
    if (!run || !host || !root) return
    // Lượt trước còn bay: cho tới đích ngay rồi chạy lượt này.
    live.current.forEach((a) => a.finish())
    live.current = []
    if (calmMotion() || typeof host.animate !== 'function') {
      flights.forEach((f) => land.current(run.id, f.tray))
      return
    }
    const view = root.getBoundingClientRect()
    const floor = Math.min(view.bottom, ...Array.from(root.querySelectorAll('.pk-scan-status')).map((e) => (getComputedStyle(e).position === 'sticky' ? e.getBoundingClientRect().top : Infinity)))
    const source = root.querySelector<SVGGElement>(`[data-fly-from="${run.bin}"]`)
    const from = source?.getBoundingClientRect()
    const time = run.chain ? 320 : LAND
    flights.forEach((flight, i) => {
      const target = root.querySelector<HTMLElement>(`[data-tray="${flight.tray}"] [data-drop]`)?.getBoundingClientRect()
      if (!from || from.width === 0 || !target) {
        land.current(run.id, flight.tray)
        return
      }
      const split = flights.length > 1 ? 0.74 : 1
      const w = from.width * split
      const h = from.height * split
      const x0 = from.left + (from.width - w) * (flights.length > 1 ? i / (flights.length - 1) : 0.5)
      const y0 = from.top + from.height - h
      const wantX = target.left + target.width / 2
      const wantY = target.top + target.height / 2
      // Khay ngoài màn hình: bay về mép gần khay rồi mờ.
      const x1 = Math.max(view.left + 20, Math.min(view.right - 20, wantX))
      const y1 = Math.max(view.top + 20, Math.min(floor - 16, wantY))
      const away = Math.abs(y1 - wantY) > 2 || Math.abs(x1 - wantX) > 2
      const end = Math.min(0.62, 40 / Math.max(w, h))
      const ghost = document.createElement('div')
      ghost.className = 'pk-ghost'
      ghost.style.cssText = `left:${String(x0)}px;top:${String(y0)}px;width:${String(w)}px;height:${String(h)}px`
      const art = source!.querySelector('.pk-c')!.cloneNode(true) as SVGGElement
      const b = source!.getBBox()
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
      svg.setAttribute('viewBox', `${String(b.x)} ${String(b.y)} ${String(b.width)} ${String(b.height)}`)
      svg.append(art)
      const count = document.createElement('b')
      count.textContent = String(flight.count)
      count.style.fontSize = h >= 50 ? '28px' : '14px'
      ghost.append(svg, count)
      host.append(ghost)
      const dx = x1 - (x0 + w / 2)
      const dy = y1 - (y0 + h / 2)
      const lift = run.chain ? 0.1 : 0.22
      const steps = 14
      const keys: Keyframe[] = [{ transform: 'translate(0,0) scale(1)', opacity: 1, offset: 0 }]
      for (let s = 0; s <= steps; s++) {
        const t = s / steps
        const e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2
        // Nhấc lên rồi đi cong: ngang đều, dọc rơi về cuối như hạ vào khay.
        const px = dx * e
        const py = -12 + (dy + 12) * (0.35 * e + 0.65 * e * e)
        const k = 1.03 + (end - 1.03) * Math.pow(e, 1.4)
        keys.push({ transform: `translate(${px.toFixed(1)}px,${py.toFixed(1)}px) scale(${k.toFixed(3)})`, opacity: t === 1 ? 0 : away && t > 0.7 ? 0.4 : 1, offset: lift + (1 - lift) * t })
      }
      const a = ghost.animate(keys, { duration: time, delay: i * 60, fill: 'both', easing: 'linear' })
      a.id = 'pk-fly'
      a.onfinish = () => {
        ghost.remove()
        land.current(run.id, flight.tray)
      }
      live.current.push(a)
    })
    // Dẫn mắt sang ô kế khi ô kế nằm trên cùng hình kệ.
    const next = run.next && run.next !== run.bin && !run.chain ? cellOf(root, run.next)?.getBoundingClientRect() : undefined
    const old = root.querySelector(`[data-cell="${run.bin}"]`)?.getBoundingClientRect()
    if (next && old && next.width > 0) {
      const guide = document.createElement('div')
      guide.className = 'pk-guide'
      guide.style.cssText = `left:${String(next.left)}px;top:${String(next.top)}px;width:${String(next.width)}px;height:${String(next.height)}px`
      host.append(guide)
      const at = `translate(${String(old.left - next.left)}px,${String(old.top - next.top)}px)`
      const a = guide.animate(
        [
          { transform: at, opacity: 0, offset: 0, easing: 'ease-out' },
          { transform: at, opacity: 1, offset: 0.1, easing: 'cubic-bezier(.45,0,.15,1)' },
          { transform: 'none', opacity: 1, offset: 0.62 },
          { transform: 'none', opacity: 1, offset: 0.78, easing: 'ease-out' },
          { transform: 'scale(1.05)', opacity: 0, offset: 1 },
        ],
        { duration: 650, delay: 550, fill: 'both' },
      )
      a.id = 'pk-guide'
      a.onfinish = () => guide.remove()
      live.current.push(a)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- mỗi lượt chạy đúng một lần
  }, [id])
  // Thu, mở nhóm chờ giữa lúc hàng đang bay: khay đổi chỗ nên cho hàng tới khay ngay, không bay vào chỗ cũ.
  useEffect(() => {
    const body = frame.current?.querySelector('.pk-body')
    const stop = (): void => {
      live.current.forEach((a) => a.finish())
      live.current = []
    }
    body?.addEventListener('pk-rail', stop)
    return () => body?.removeEventListener('pk-rail', stop)
  }, [frame])
  useEffect(
    () => () => {
      live.current.forEach((a) => {
        a.onfinish = null
        a.cancel()
      })
      live.current = []
    },
    [],
  )
  return <div ref={layer} className="pk-fly" aria-hidden />
}
