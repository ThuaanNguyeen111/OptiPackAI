import { useEffect, useState } from 'react'
import { getShipmentByGroup } from '../../api/shipments.api'
import { shiftLabel } from '../../lib/pickup-schedule'

const SHIPPED = new Set(['shipped', 'delivered', 'returning', 'returned'])

/** AOFP-771 — ca hãng tới lấy của nhóm đã giao vận (Chủ shop xem được). Không có ca thì trả null. */
export function usePickupShift(groupId: string, status: string): string | null {
  const [found, setFound] = useState<{ groupId: string; label: string } | null>(null)

  useEffect(() => {
    if (!SHIPPED.has(status)) return
    let active = true
    getShipmentByGroup(groupId)
      .then((shipment) => {
        const shift = shipment?.pickupShift
        if (active && shift) setFound({ groupId, label: shiftLabel(shift).replace(' · ', ', ') })
      })
      .catch(() => {
        // Không có quyền hoặc nhóm chưa có vận đơn: ẩn dòng này.
      })
    return () => {
      active = false
    }
  }, [groupId, status])

  return found?.groupId === groupId ? found.label : null
}
