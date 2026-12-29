import { useEffect, useState } from 'react'
import { listShipments } from '../../api/shipments.api'
import { cn } from '../../lib/cn'
import type { Shipment } from '../../types/shipments'
import { SHIPMENT_STATUS_LABELS } from '../../types/shipments'
import { displayRef } from '../../utils/displayRef'
import { Button } from '../ui/Button'

/** Số điểm giao nằm cuối mã hãng của kiện (`26ABCDEF-2` → 2). */
const stopNo = (s: Shipment): number => Number(/-(\d+)$/.exec(s.carrierParcels?.[0]?.carrierOrderCode ?? '')?.[1] ?? 0)

/** AOFP-769 — các khách trong cùng chuyến hỏa tốc, theo thứ tự giao; bấm để mở vận đơn của khách đó. */
export function ExpressTripPanel({ shipment, vi, onOpen }: { shipment: Shipment; vi: boolean; onOpen: (shipment: Shipment) => void }) {
  const tripCode = shipment.tripCode ?? ''
  const [rows, setRows] = useState<{ tripCode: string; items: Shipment[] } | null>(null)
  // Vận đơn đang mở đổi trạng thái (webhook, đồng bộ) thì các khách khác cũng có thể đã đổi.
  useEffect(() => {
    let live = true
    listShipments({ trip_code: tripCode, limit: 20 })
      .then((res) => {
        if (live) setRows({ tripCode, items: [...res.items].sort((a, b) => stopNo(a) - stopNo(b)) })
      })
      .catch(() => undefined) // khối phụ: lỗi thì giữ danh sách đang có
    return () => {
      live = false
    }
  }, [tripCode, shipment.version])
  const items = rows?.tripCode === tripCode ? rows.items : []
  if (items.length < 2) return null
  return (
    <section className="space-y-1.5 rounded-lg border border-line p-3" aria-label={vi ? 'Khách cùng chuyến' : 'Customers on this trip'}>
      <p className="text-xs font-semibold text-ink">
        {vi ? `Chung chuyến ${tripCode}: ${String(items.length)} khách` : `Trip ${tripCode}: ${String(items.length)} customers`}
      </p>
      <ol className="space-y-0.5">
        {items.map((item, i) => {
          const current = item.id === shipment.id
          const label = SHIPMENT_STATUS_LABELS[item.status]
          return (
            <li key={item.id} className="flex items-center gap-2 text-xs">
              <span className="w-4 shrink-0 text-right tabular-nums text-ink-muted">{i + 1}.</span>
              {current ? (
                <span className="min-w-0 flex-1 truncate font-semibold text-ink">{item.recipientName ?? displayRef(item.orderGroupCode)}</span>
              ) : (
                <Button variant="link" size="sm" className="min-w-0 flex-1 justify-start truncate text-xs" onClick={() => onOpen(item)}>
                  {item.recipientName ?? displayRef(item.orderGroupCode)}
                </Button>
              )}
              <span className={cn('shrink-0', item.status === 'delivery_failed' ? 'font-medium text-danger' : 'text-ink-muted')}>{label ? (vi ? label.vi : label.en) : item.status}</span>
            </li>
          )
        })}
      </ol>
    </section>
  )
}
