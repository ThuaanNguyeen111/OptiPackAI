import { useEffect, useState } from 'react'
import { getShipmentByGroup } from '../../api/shipments.api'

const SHIPPED = new Set(['shipped', 'delivered', 'returning', 'returned'])

/** AOFP-771 — ca hãng tới lấy của nhóm đã giao vận (Chủ shop xem được). Không có ca thì không hiện gì. */
export function GroupPickupShift({ groupId, status, vi }: { groupId: string; status: string; vi: boolean }) {
  const [found, setFound] = useState<{ groupId: string; title: string } | null>(null)

  useEffect(() => {
    if (!SHIPPED.has(status)) return
    let active = true
    getShipmentByGroup(groupId)
      .then((shipment) => {
        const title = shipment?.pickupShift?.title
        if (active && title) setFound({ groupId, title })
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
    <p className="rounded-lg border border-line px-3 py-2 text-xs text-ink">
      {vi ? 'Ca hãng lấy hàng: ' : 'Carrier pickup shift: '}
      <span className="font-semibold">{found.title}</span>
    </p>
  )
}
