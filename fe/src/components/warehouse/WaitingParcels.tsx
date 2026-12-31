import { FAILED_DELIVERY_REASONS, type ReturnRequest } from '@optipack/ops-core/returns'
import { waitingText } from '../../lib/parcel-decision'
import { vnDateTime } from '../../lib/vn-day'
import { displayRef } from '../../utils/displayRef'

/** Kho chỉ xem: kiện để riêng, chưa mở, chờ shop chọn giao lại hay nhập kho. */
export function WaitingParcels({ slips, vi }: { slips: ReturnRequest[]; vi: boolean }) {
  if (slips.length === 0) return <p className="mt-4 text-sm text-ink-muted">{vi ? 'Không có kiện nào chờ quyết định.' : 'No parcel is waiting for a decision.'}</p>
  return (
    <div className="mt-4">
      <p className="text-sm">
        <b className="font-semibold">{vi ? 'Để riêng, chưa mở kiện.' : 'Keep aside, unopened.'}</b>{' '}
        <span className="text-ink-muted">
          {vi ? 'Chủ cửa hàng chọn giao lại hoặc nhập lại kho. Chọn nhập kho thì phiếu sang Chờ kiểm.' : 'The store owner decides to redeliver or restock. Restocked slips move to To inspect.'}
        </span>
      </p>
      <ul className="gl-waiting">
        {slips.map((slip) => {
          const parcel = slip.parcel
          const last = parcel?.trips[parcel.trips.length - 1]
          const reason = FAILED_DELIVERY_REASONS.find((r) => r.code === last?.code)
          return (
            <li key={slip.id}>
              <div>
                <b className="font-mono">{parcel?.code ?? displayRef(slip.rmaCode)}</b>
                <span>
                  {parcel && parcel.parcelCount > 1 ? (vi ? `Kiện ${parcel.parcelNo} trên ${parcel.parcelCount}, ` : `Parcel ${parcel.parcelNo} of ${parcel.parcelCount}, `) : ''}
                  <span className="font-mono">{displayRef(slip.rmaCode)}</span>
                </span>
              </div>
              <div>
                {slip.items.map((i) => `${i.name ?? i.sellerSku}${i.variation ? ` ${i.variation}` : ''} × ${i.quantity}`).join(', ')}
                <span>{reason ? (vi ? reason.vi : reason.en) : null}</span>
              </div>
              {parcel ? (
                <div className={parcel.waitingDays >= 3 ? 'font-semibold text-danger' : undefined}>
                  {waitingText(parcel.waitingDays, vi)}
                  {parcel.receivedAt ? <span>{vi ? 'Nhận' : 'Received'} {vnDateTime(parcel.receivedAt)}</span> : null}
                </div>
              ) : null}
            </li>
          )
        })}
      </ul>
    </div>
  )
}
