import { parseBinPlace, type ShelfRack } from '../../../lib/shelf-map'

/** Chỗ cho nhãn tầng bên trái kệ. */
export const LABEL = 40
export const clamp = (value: number, min: number, max: number): number => Math.max(min, Math.min(max, value))

/** Vẽ mấy kệ cạnh nhau. `base` là bề ngang lúc nhóm chờ đang mở, nên thu, mở không đổi số kệ. */
export function shelfFit(cells: number, rackCount: number, base: number): number {
  const need = base < 520 ? 40 : 104
  return clamp(Math.floor((base - LABEL + 18) / (cells * need + 7 + 18)), 1, Math.min(5, rackCount))
}

/** Ô đó có nằm trên các kệ đang vẽ không. */
export const onRacks = (bin: string, racks: readonly ShelfRack[]): boolean => racks.some((rack) => rack.rack === parseBinPlace(bin)?.rack)
