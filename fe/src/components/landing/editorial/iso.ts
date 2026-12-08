/** Hình học đẳng trắc và các khối dùng chung cho hình vẽ ở trang chủ, trang đăng nhập. */

export type P3 = [number, number, number]

const COS = Math.cos(Math.PI / 6)
const SIN = 0.5

export function project([x, y, z]: P3): { x: number; y: number } {
  return { x: (x - y) * COS, y: (x + y) * SIN - z }
}

export function poly(points: P3[]): string {
  return points
    .map(project)
    .map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`)
    .join(' ')
}

/**
 * Hệ toạ độ phẳng để vẽ chi tiết lên một mặt. `at` là góc trái-trên của mặt đó trên màn hình.
 * Vách trước và vách bên: u sang phải, v xuống dưới. Mặt trên, sàn: u theo x, v theo y.
 */
export function onPlane(plane: 'front' | 'side' | 'floor', at: P3): string {
  const { x, y } = project(at)
  const u = plane === 'side' ? `${COS} ${-SIN}` : `${COS} ${SIN}`
  const v = plane === 'floor' ? `${-COS} ${SIN}` : '0 1'
  return `matrix(${u} ${v} ${x} ${y})`
}

export type Faces = { top: string; left: string; right: string }

export type Item = Faces & { id: string; at: P3; size: P3 }

export const CARTON = { L: 300, W: 220, H: 170 }

/** Theo đúng thứ tự cho vào thùng. */
export const ITEMS: Item[] = [
  { id: 'shoe', at: [0, 0, 0], size: [200, 125, 95], top: '#e2b07a', left: '#b9824a', right: '#cf9659' },
  { id: 'jeans', at: [200, 0, 0], size: [100, 220, 58], top: '#5d7f9e', left: '#3b5873', right: '#4a6b89' },
  { id: 'polo', at: [0, 125, 0], size: [200, 95, 46], top: '#f1e3c6', left: '#cdb88f', right: '#e0cca5' },
  { id: 'tee', at: [0, 0, 95], size: [200, 125, 34], top: '#f4f7f5', left: '#c9d6cf', right: '#dbe5df' },
  { id: 'sweater', at: [0, 125, 46], size: [200, 95, 75], top: '#c8604a', left: '#97402e', right: '#b14f3b' },
  { id: 'jacket', at: [200, 0, 58], size: [100, 220, 80], top: '#3f7a70', left: '#265149', right: '#32665d' },
]

/** Vẽ từ xa tới gần; khác với thứ tự cho vào thùng. */
export const PAINT_ORDER = [...ITEMS].sort(
  (a, b) => a.at[0] + a.at[1] + a.at[2] - (b.at[0] + b.at[1] + b.at[2]),
)
