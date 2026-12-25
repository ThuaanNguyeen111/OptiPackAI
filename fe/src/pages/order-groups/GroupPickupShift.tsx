import { useEffect, useState } from 'react'
import { getShipmentByGroup } from '../../api/shipments.api'
import { shiftLabel } from '../../lib/pickup-schedule'

const SHIPPED = new Set(['shipped', 'delivered', 'returning', 'returned'])

/** AOFP-771 — ca hãng tới lấy của nhóm đã giao vận (Chủ shop xem được). Là một dòng của bảng thông tin nhóm; không có ca thì không hiện gì. */
export function GroupPickupShift({ groupId, status, vi }: { groupId: string; status: string; vi: boolean }) {
  const [found, setFound] = useState<{ groupId: string; label: string } | null>(null)

  useEffect(() => {
    if (!SHIPPED.has(status)) return
    let active = true
    getShipmentByGroup(groupId)
      .then((shipment) => {
        const shift = shipment?.pickupShift
        if (active && shift) setFound({ groupId, label: shiftLabel(shift) })
      })
      .catch(() => {
        // Không có quyền hoặc nhóm chưa có vận đơn: ẩn dòng này.
      })
    return () => {
      active = false
    }
  }, [groupId, status])

  if (found?.groupId !== groupId) return null
  return (
    <div className="flex items-start justify-between gap-2">
      <dt className="shrink-0 whitespace-nowrap text-ink-subtle">{vi ? 'Ca hãng lấy hàng' : 'Carrier pickup'}</dt>
      <dd className="text-right font-medium whitespace-nowrap tabular-nums text-ink">{found.label}</dd>
    </div>
  )
}
