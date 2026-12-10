import { CARTON, ITEMS, poly, project, type Item, type P3 } from '../iso'

/**
 * Bản đồ của câu chuyện. Mọi cảnh nằm trên một trục x: điện thoại → kệ → thùng → xe máy → nhà.
 * Thùng đứng ở gốc toạ độ; 6 món luôn được vẽ ở chỗ của chúng trong thùng rồi dời đi.
 */

const { L, W, H } = CARTON

export const PHONE = { at: [-2700, 60, 0] as P3, size: [150, 16, 290] as P3 }

/** Hai phiếu đặt hàng, vẽ ở vị trí đã nhập làm một. */
export const SLIP_SIZE: P3 = [170, 105, 3]
export const SLIPS: { id: 'a' | 'b'; at: P3; items: string[] }[] = [
  { id: 'a', at: [-1900, 0, 6], items: ['shoe', 'polo', 'tee'] },
  { id: 'b', at: [-1900, 115, 6], items: ['jeans', 'jacket', 'sweater'] },
]
export const PICK_ORDER = SLIPS.flatMap((slip) => slip.items)

/** Sợi dây dẫn chuyện: hai nhánh từ điện thoại nhập lại rồi chạy tới tận cửa nhà. */
const LANE_Y = 110
/** `tail`: chỉ thấy một đoạn dây ngắn phía sau đầu dây, để dây không cắt ngang chữ (trên thang 1000). */
export const LANE = { from: -1950, to: 3000, tail: 85 }
export const TWINE = {
  a: poly([[-2540, -38, 0], [-2150, -38, 0], [LANE.from, LANE_Y, 0]]),
  b: poly([[-2540, 258, 0], [-2150, 258, 0], [LANE.from, LANE_Y, 0]]),
  lane: poly([[LANE.from, LANE_Y, 0], [LANE.to, LANE_Y, 0]]),
}

export const RACK = { x: -1500, y: -290, length: 560, depth: 230, tiers: [14, 144, 274] }
/** Món lấy ra khỏi kệ theo phương y cho tới khi hẳn ra ngoài. */
export const SLIDE_OUT = 235
export const SHELF: Record<string, { tier: number; x: number }> = {
  shoe: { tier: 0, x: 20 },
  jeans: { tier: 0, x: 245 },
  polo: { tier: 1, x: 20 },
  jacket: { tier: 1, x: 245 },
  tee: { tier: 2, x: 20 },
  sweater: { tier: 2, x: 245 },
}

export function findItem(id: string): Item {
  return ITEMS.find((item) => item.id === id)!
}

export function shelfPosition(item: Item): P3 {
  const spot = SHELF[item.id]!
  return [RACK.x + spot.x, RACK.y + RACK.depth - 5 - item.size[1], RACK.tiers[spot.tier]!]
}

/** Xe máy (đuôi xe, mặt baga, bán kính bánh, trục bánh sau/trước), thùng trên baga, quãng đường xe chạy và chỗ đặt thùng trước cửa. */
export const BIKE = { x: 600, rack: 150, wheel: 56, rearHub: 665, frontHub: 1150 }
export const ON_BIKE: P3 = [BIKE.x + 8, 0, BIKE.rack]
export const DRIVE = 2500
export const HOUSE = { x: 2960, y: -640, length: 700, depth: 400, height: 560 }
export const DOOR = { x: 3060, width: 240, height: 470 }
export const ON_STEP: P3 = [3330, -225, 14]

/** Nhãn dán trên vách trước của thùng: [x, z] trái-dưới và phải-trên. */
export const LABEL = { x0: 70, z0: 32, x1: 224, z1: 142 }

export type Flap = 'back' | 'front' | 'left' | 'right'

/** Nắp thùng xoay quanh mép. 0° là gập kín, 180° là mở ngang ra ngoài. */
export function flapPoints(side: Flap, degrees: number): string {
  const reach = 110 * Math.cos((degrees * Math.PI) / 180)
  const z = H + 110 * Math.sin((degrees * Math.PI) / 180)
  switch (side) {
    case 'back':
      return poly([[0, 0, H], [L, 0, H], [L, reach, z], [0, reach, z]])
    case 'front':
      return poly([[0, W, H], [L, W, H], [L, W - reach, z], [0, W - reach, z]])
    case 'left':
      return poly([[0, 0, H], [0, W, H], [reach, W, z], [reach, 0, z]])
    case 'right':
      return poly([[L, 0, H], [L, W, H], [L - reach, W, z], [L - reach, 0, z]])
  }
}

/** Băng keo chạy dọc nắp (0→1) rồi vuốt xuống vách bên (1→2). */
export function tapePoints(progress: number): string {
  const x = L * Math.min(progress, 1)
  const drop = 50 * Math.max(progress - 1, 0)
  return poly([[0, 94, H], [x, 94, H], [x, 94, H - drop], [x, 126, H - drop], [x, 126, H], [0, 126, H]])
}

/** Một phần cánh cửa mở ra phía người xem: u0, u1 là tỉ lệ bề ngang tính từ bản lề. */
export function doorQuad(degrees: number, u0: number, u1: number, z0: number, z1: number): string {
  const a = (degrees * Math.PI) / 180
  const at = (u: number, z: number): P3 => [
    DOOR.x + DOOR.width * u * Math.cos(a),
    HOUSE.y + HOUSE.depth + DOOR.width * u * Math.sin(a),
    z,
  ]
  return poly([at(u0, z0), at(u1, z0), at(u1, z1), at(u0, z1)])
}

/** Khung máy quay: tâm nhìn và vùng phải lọt vào khung, theo đơn vị của hình. */
export type Shot = { x: number; y: number; w: number; h: number }

function shot(center: P3, w: number, h: number): Shot {
  return { ...project(center), w, h }
}

const LABEL_CENTER: P3 = [
  ON_STEP[0] + (LABEL.x0 + LABEL.x1) / 2,
  ON_STEP[1] + W,
  ON_STEP[2] + (LABEL.z0 + LABEL.z1) / 2,
]

export const SHOTS = {
  carton: { x: 35, y: 0, w: 700, h: 640 },
  phone: { x: -2240, y: -1320, w: 600, h: 660 },
  merge: shot([-1850, 110, 0], 760, 520),
  rack: { x: -1070, y: -830, w: 1060, h: 1010 },
  exploded: { x: 35, y: -230, w: 640, h: 1080 },
  loading: { x: 640, y: 290, w: 1120, h: 900 },
  arriving: shot([820 + DRIVE, 60, 160], 1100, 900),
  home: shot([3330, -200, 300], 1080, 1240),
  label: shot(LABEL_CENTER, 22, 22),
} satisfies Record<string, Shot>
