/**
 * AOFP-699 — sơ đồ khối 3D (nhìn nghiêng đẳng trắc) cho các cách xếp: hàm thuần, không phụ thuộc React.
 * Gốc = góc trái-sau-đáy lòng thùng, đơn vị mm; trục x = dài, y = rộng, z = cao.
 */

export type Block = { key: string; x: number; y: number; z: number; dx: number; dy: number; dz: number }
export type Point = [number, number]

const COS30 = Math.cos(Math.PI / 6)

/** Xoay khối quanh trục đứng theo bước 90° (quarter 0–3) trong lòng thùng dài `length`, rộng `width`. */
export function rotateBlock<T extends Block>(b: T, length: number, width: number, quarter: number): T {
  let out = { ...b }
  let [l, w] = [length, width]
  for (let i = 0; i < ((quarter % 4) + 4) % 4; i += 1) {
    out = { ...out, x: w - (out.y + out.dy), y: out.x, dx: out.dy, dy: out.dx }
    ;[l, w] = [w, l]
  }
  return out
}

/** Kích thước lòng thùng sau khi xoay (dài/rộng đổi chỗ ở góc lẻ). */
export function rotatedSize(length: number, width: number, quarter: number): { length: number; width: number } {
  return ((quarter % 4) + 4) % 4 % 2 === 0 ? { length, width } : { length: width, width: length }
}

/** Chiếu đẳng trắc: x sang phải-xuống, y sang trái-xuống, z lên trên. */
export function project(x: number, y: number, z: number): Point {
  return [(x - y) * COS30, (x + y) / 2 - z]
}

/** Thứ tự vẽ: khối ở xa (tổng tâm x+y+z nhỏ) vẽ trước, khối gần đè lên sau. */
export function paintOrder<T extends Block>(blocks: T[]): T[] {
  const depth = (b: Block): number => b.x + b.dx / 2 + b.y + b.dy / 2 + b.z + b.dz / 2
  return [...blocks].sort((a, b) => depth(a) - depth(b))
}

/** Tầng = các món cùng độ cao đáy (làm tròn mm), đếm từ đáy. */
export function layerHeights(blocks: Block[]): number[] {
  return [...new Set(blocks.map((b) => Math.round(b.z)))].sort((a, b) => a - b)
}

/** Ba mặt thấy được của một khối: nóc, mặt phải (x lớn), mặt trước (y lớn). */
export function faces(b: Block): { top: Point[]; right: Point[]; front: Point[] } {
  const [x0, x1, y0, y1, z0, z1] = [b.x, b.x + b.dx, b.y, b.y + b.dy, b.z, b.z + b.dz]
  return {
    top: [project(x0, y0, z1), project(x1, y0, z1), project(x1, y1, z1), project(x0, y1, z1)],
    right: [project(x1, y0, z0), project(x1, y1, z0), project(x1, y1, z1), project(x1, y0, z1)],
    front: [project(x0, y1, z0), project(x1, y1, z0), project(x1, y1, z1), project(x0, y1, z1)],
  }
}

export function pointsAttr(points: Point[]): string {
  return points.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ')
}
