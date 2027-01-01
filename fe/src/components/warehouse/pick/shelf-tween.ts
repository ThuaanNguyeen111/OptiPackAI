/**
 * Kệ co giãn theo bề ngang chỗ chứa mà không vẽ lại React ở mỗi khung hình: React vẽ hình cuối đúng một lần,
 * còn ở giữa chỉ đổi số trong thuộc tính SVG, từ hình đầu tới hình cuối. Chữ giữ đúng dáng vì chỉ dời chỗ, không bị kéo.
 */
type Shot = { key: string; attrs: Record<string, string>; kids: Shot[] }
type Change = { el: Element; name: string; raw: string; from: number[]; to: number[]; parts: string[] }
export type ShelfTween = { from: number; to: number; at: (width: number) => void; done: () => void }

const NUMBER = /-?\d*\.?\d+(?:e-?\d+)?/g
const SKIP = new Set(['class', 'id', 'fill', 'role'])
/** Kệ nhiều ô: thùng trong ô không có chữ thì cả ô đi một khối, đỡ hàng nghìn thuộc tính mỗi khung hình. */
const MANY = 700

const attrsOf = (el: Element): Record<string, string> => {
  const out: Record<string, string> = {}
  for (const { name, value } of Array.from(el.attributes)) if (!SKIP.has(name) && !name.startsWith('data-') && !name.startsWith('aria-')) out[name] = value
  return out
}
export const shoot = (el: Element): Shot => ({ key: `${el.tagName}.${el.getAttribute('class') ?? ''}`, attrs: attrsOf(el), kids: Array.from(el.children, shoot) })

export function shelfTween(svg: Element, first: Shot, from: number, to: number): ShelfTween {
  const list: Change[] = []
  const blocks: { el: Element; a: number[]; b: number[] }[] = []
  const many = svg.getElementsByTagName('*').length > MANY
  const walk = (el: Element, was: Shot): void => {
    for (const { name, value } of Array.from(el.attributes)) {
      const old = was.attrs[name]
      if (old === undefined || old === value) continue
      const a = (old.match(NUMBER) ?? []).map(Number)
      const b = (value.match(NUMBER) ?? []).map(Number)
      if (a.length !== b.length) continue
      list.push({ el, name, raw: value, from: a, to: b, parts: value.split(NUMBER) })
    }
    // Khớp theo loại và thứ tự trong cùng loại, vì hình hẹp có thể thiếu vài nét nhỏ.
    const used = new Map<string, number>()
    for (const kid of Array.from(el.children)) {
      const key = `${kid.tagName}.${kid.getAttribute('class') ?? ''}`
      const n = used.get(key) ?? 0
      used.set(key, n + 1)
      const old = was.kids.filter((k) => k.key === key)[n]
      if (!old) continue
      if (many && key === 'g.' && el.getAttribute('class') === 'pk-rack') {
        const spot = kid.querySelector(':scope > [data-at]')
        const spotOld = old.kids.find((k) => k.key === 'rect.')
        if (spot && spotOld) {
          const nums = (get: (name: string) => string | null | undefined): number[] => ['x', 'width', 'y', 'height'].map((name) => Number(get(name)))
          blocks.push({ el: kid, a: nums((name) => spotOld.attrs[name]), b: nums((name) => spot.getAttribute(name)) })
          continue
        }
      }
      walk(kid, old)
    }
  }
  walk(svg, first)
  return {
    from,
    to,
    at(width) {
      const t = Math.max(0, Math.min(1, (width - from) / (to - from)))
      const mix = (a: number, b: number): number => a + (b - a) * t
      for (const c of list) {
        let text = c.parts[0]!
        for (let i = 0; i < c.to.length; i++) text += mix(c.from[i]!, c.to[i]!).toFixed(1) + c.parts[i + 1]!
        c.el.setAttribute(c.name, text)
      }
      for (const { el, a, b } of blocks) {
        const sx = mix(a[1]!, b[1]!) / b[1]!
        const sy = mix(a[3]!, b[3]!) / b[3]!
        el.setAttribute('transform', `matrix(${sx.toFixed(4)} 0 0 ${sy.toFixed(4)} ${(mix(a[0]!, b[0]!) - b[0]! * sx).toFixed(2)} ${(mix(a[2]!, b[2]!) - b[2]! * sy).toFixed(2)})`)
      }
    },
    done() {
      for (const c of list) c.el.setAttribute(c.name, c.raw)
      for (const { el } of blocks) el.removeAttribute('transform')
    },
  }
}
