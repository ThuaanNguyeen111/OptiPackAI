import { platformName } from '../../lib/platforms'
import type { OrderGroup } from '../../types/order-groups'

/** Tên các sàn của nhóm: nhóm gộp đa sàn ghi "AURELLE + Chợ Phiên". */
export function groupPlatformsLabel(group: OrderGroup): string {
  const platforms = group.consolidation?.platforms.length ? group.consolidation.platforms : [group.platform]
  return platforms.map(platformName).join(' + ')
}
