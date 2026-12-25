import { useMemo, useState } from 'react'
import { listLostParcels, setParcelCompensation, type LostParcel } from '../../api/lost-parcels.api'
import { useLoad } from '../../hooks/useLoad'
import { formatApiError } from '../../lib/api'
import { platformName } from '../../lib/platforms'
import { vnDateTime } from '../../lib/vn-day'
import { displayRef } from '../../utils/displayRef'
import { LoadBlock } from '../dashboard/LoadBlock'
import { vnd } from '../dashboard/overview-format'
import { Button } from '../ui/Button'
import { EmptyState } from '../ui/EmptyState'
import { Pagination } from '../ui/Pagination'
import { useToast } from '../ui/toast-context'
import { AmountForm } from './AmountForm'
import { EditHistory } from './EditHistory'

const COMPENSATION_MAX = 100_000_000
const PAGE_SIZE = 20

const DECISIONS = {
  waiting: { vi: 'Chờ khách chọn', en: 'Waiting for the customer' },
  resending: { vi: 'Gửi lại', en: 'Resending' },
  declined: { vi: 'Không gửi lại', en: 'Not resending' },
}

function ParcelRow({ parcel, vi, onSaved }: { parcel: LostParcel; vi: boolean; onSaved: () => void }) {
  const [editing, setEditing] = useState(false)
  const [clearing, setClearing] = useState(false)
  const { toast } = useToast()
  const lang = vi ? 'vi' : 'en'
  const has = parcel.compensationVnd !== null
  const goods = parcel.losses.flatMap((loss) => loss.items)
  const orders = parcel.orders.map((order) => order.code).join(', ')

  async function save(amount: number | null, note: string): Promise<void> {
    await setParcelCompensation(parcel.shipmentId, parcel.parcelNo, { amount_vnd: amount, note: note || undefined })
    setEditing(false)
    toast({ message: vi ? 'Đã lưu Bồi thường từ hãng vận chuyển' : 'Carrier compensation saved', tone: 'success' })
    onSaved()
  }

  return (
    <article className="ret-lost">
      <div>
        <h3>{goods.length ? goods.map((item) => `${item.name || item.sku} × ${item.quantity}`).join(', ') : vi ? `Kiện ${parcel.parcelNo}` : `Parcel ${parcel.parcelNo}`}</h3>
        <p className="font-mono text-xs text-ink-subtle">{goods.map((item) => item.sku).join(', ')}</p>
        <p className="mt-2">
          {vi ? 'Hãng báo' : 'Carrier status'}: <b>{parcel.carrierStatusLabel ?? (vi ? 'Mất, hỏng' : 'Lost or damaged')}</b>
          {parcel.lostConfirmedAt ? `, ${vi ? 'xác nhận' : 'confirmed'} ${vnDateTime(parcel.lostConfirmedAt)}` : ''}
          {parcel.lostConfirmedBy ? `, ${parcel.lostConfirmedBy}` : ''}
        </p>
        {parcel.lostNote ? <p className="text-ink-muted">{parcel.lostNote}</p> : null}
        {parcel.losses.map((loss) => (
          <p key={loss.orderId} className="mt-1">
            <span className="text-ink-muted">{vi ? 'Khách' : 'Customer'}: </span>
            {DECISIONS[loss.state][lang]}
            {loss.resendOrderCode ? <>, <span className="font-mono text-xs">{loss.resendOrderCode}</span></> : null}
          </p>
        ))}
      </div>
      <dl className="ret-pairs">
        <div><dt>{vi ? 'Đơn' : 'Order'}</dt><dd className="font-mono text-xs">{orders}</dd></div>
        <div><dt>{vi ? 'Sàn' : 'Platform'}</dt><dd>{[...new Set(parcel.orders.map((order) => platformName(order.platform) || order.platform))].join(' + ')}</dd></div>
        <div><dt>{vi ? 'Nhóm đơn' : 'Group'}</dt><dd className="font-mono text-xs">{displayRef(parcel.orderGroupCode)}</dd></div>
        <div><dt>{vi ? 'Hãng' : 'Carrier'}</dt><dd>{parcel.carrierName} <span className="font-mono text-xs">{parcel.carrierOrderCode ?? parcel.shipmentCode}</span></dd></div>
        <div><dt>{vi ? 'Tiền hàng của đơn' : 'Goods value'}</dt><dd>{vnd(parcel.orders.reduce((sum, order) => sum + order.goodsVnd, 0))}</dd></div>
        <div><dt>{vi ? 'Bao bì và vật tư đóng gói' : 'Packaging and materials'}</dt><dd>{parcel.packagingVnd === null ? (vi ? 'Chưa có' : 'Not known') : vnd(parcel.packagingVnd)}</dd></div>
      </dl>
      <div>
        <h4>{vi ? 'Bồi thường từ hãng vận chuyển' : 'Carrier compensation'}</h4>
        <p className={has ? 'ret-money' : 'ret-money ret-money-empty'}>{parcel.compensationVnd === null ? (vi ? 'Chưa nhập' : 'Not entered') : vnd(parcel.compensationVnd)}</p>
        {has && parcel.compensationNote ? <p className="text-ink-muted">{parcel.compensationNote}</p> : null}
        {editing ? (
          <AmountForm
            vi={vi}
            label={vi ? 'Bồi thường từ hãng vận chuyển (₫)' : 'Carrier compensation (₫)'}
            initial={parcel.compensationVnd}
            max={COMPENSATION_MAX}
            notePlaceholder={vi ? 'GHN chuyển khoản ngày 24/12' : 'GHN transfer on 24/12'}
            onCancel={() => setEditing(false)}
            onSave={save}
          />
        ) : (
          <div className="mt-2 flex flex-wrap gap-2">
            <Button size="sm" variant={has ? 'secondary' : 'primary'} onClick={() => setEditing(true)}>
              {has ? (vi ? 'Sửa tiền bồi thường' : 'Edit compensation') : vi ? 'Nhập tiền bồi thường' : 'Enter compensation'}
            </Button>
            {has ? (
              <Button
                size="sm"
                variant="ghost"
                loading={clearing}
                onClick={() => {
                  setClearing(true)
                  save(null, '')
                    .catch((err: unknown) => toast({ message: formatApiError(err), tone: 'danger' }))
                    .finally(() => setClearing(false))
                }}
              >
                {vi ? 'Xóa số đã nhập' : 'Clear the amount'}
              </Button>
            ) : null}
          </div>
        )}
        <EditHistory vi={vi} edits={parcel.compensationHistory} emptyText={vi ? 'Chưa nhập' : 'Not entered'} />
      </div>
    </article>
  )
}

/** Kiện hãng làm mất hoặc hỏng, và tiền hãng bồi thường. Chỉ Admin, Chủ cửa hàng. */
export function LostParcelsTab({ vi, reloadKey }: { vi: boolean; reloadKey: number }) {
  const [page, setPage] = useState(1)
  const query = useMemo(() => ({ page, limit: PAGE_SIZE, reloadKey }), [page, reloadKey])
  const { data, error, loading, retry } = useLoad(listLostParcels, query)
  if (!data) {
    return <LoadBlock vi={vi} loading={loading} retry={retry} title={vi ? 'Chưa tải được kiện mất, hỏng' : 'Could not load lost parcels'} detail={error} />
  }
  if (data.items.length === 0) {
    return (
      <EmptyState
        className="border-0 py-16"
        title={vi ? 'Không có kiện mất, hỏng' : 'No lost or damaged parcels'}
        description={vi ? 'Kiện hiện ở đây khi điều phối xác nhận hãng làm mất hoặc hỏng.' : 'Parcels show here once a coordinator confirms the carrier lost or damaged them.'}
      />
    )
  }
  const { totals } = data
  return (
    <div aria-busy={loading}>
      {data.items.map((parcel) => (
        <ParcelRow key={`${parcel.shipmentId}-${parcel.parcelNo}`} parcel={parcel} vi={vi} onSaved={retry} />
      ))}
      <div className="ret-totals">
        <p>
          <span>{vi ? `Bồi thường từ hãng vận chuyển, ${totals.parcels} kiện` : `Carrier compensation, ${totals.parcels} parcels`}</span>
          <b>{vnd(totals.compensatedVnd)}</b>
        </p>
        {totals.withoutCompensation > 0 ? <p><span>{vi ? `${totals.withoutCompensation} kiện chưa nhập tiền` : `${totals.withoutCompensation} without an amount`}</span></p> : null}
      </div>
      {data.total > PAGE_SIZE ? (
        <Pagination
          locale={vi ? 'vi' : 'en'}
          page={page}
          totalPages={Math.ceil(data.total / PAGE_SIZE)}
          total={data.total}
          rangeStart={(page - 1) * PAGE_SIZE + 1}
          rangeEnd={Math.min(page * PAGE_SIZE, data.total)}
          onPageChange={setPage}
          busy={loading}
        />
      ) : null}
    </div>
  )
}
