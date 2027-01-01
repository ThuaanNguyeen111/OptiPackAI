export const RAIL_WIDTH = 248

/** Khu lấy hàng còn phải rộng ra (dương) hay hẹp lại (âm) bao nhiêu px thì bảng Nhóm chờ mới thu, mở xong. */
export function railTravel(inside: Element): number {
  const rail = inside.closest('.pk-body')?.querySelector<HTMLElement>('.pk-rail')
  if (!rail) return 0
  return rail.getBoundingClientRect().width - (rail.hasAttribute('data-open') ? RAIL_WIDTH : 0)
}
