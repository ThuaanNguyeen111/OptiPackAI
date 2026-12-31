import { useState, type ReactNode } from 'react'
import {
  FAILED_DELIVERY_REASONS,
  redeliveryCollect,
  type FailedDeliveryReason,
  type ReturnedParcel,
  type ReturnRequest,
} from '@optipack/ops-core/returns'
import type { PickupShift } from '@optipack/ops-core/shipments'
import { addressChanged, lastTrip, waitingText, type ParcelAddress, type ParcelDraft } from '../../lib/parcel-decision'
import { compactAddress } from '../../lib/shipping-display'
import { vnDateTime } from '../../lib/vn-day'
import { vnd } from '../dashboard/overview-format'
import { AddressAreaSelects } from '../shipping/AddressAreaSelects'
import { PickupShiftPicker } from '../shipping/PickupShiftPicker'
import { Button } from '../ui/Button'
import { Checkbox, Radio } from '../ui/Choice'
import { HelpTip } from '../ui/HelpTip'
import { Input } from '../ui/Input'
import { Select } from '../ui/Select'

const feeHelp = (vi: boolean) =>
  vi
    ? {
        title: 'Ai trả phí giao lại',
        text: 'Khách trả khi không nghe máy, hẹn ngày khác, từ chối nhận hoặc ghi sai địa chỉ. Shop trả khi hãng không vào được khu vực hoặc hãng có lỗi. Mỗi lần giao hỏng do khách cộng thêm một lượt phí.',
      }
    : {
        title: 'Who pays to redeliver',
        text: 'The customer pays when they did not answer, asked for another day, refused, or gave a wrong address. The shop pays when the carrier could not reach the area or was at fault. Each failed attempt caused by the customer adds one fee.',
      }

const reasonText = (code: FailedDeliveryReason, vi: boolean): string => FAILED_DELIVERY_REASONS.find((r) => r.code === code)?.[vi ? 'vi' : 'en'] ?? code

/** Vì sao kiện quay về: các lần giao, kiện nào, giao cho ai. */
export function ParcelFacts({ parcel, vi }: { parcel: ReturnedParcel; vi: boolean }) {
  const last = lastTrip(parcel)
  return (
    <section>
      <h3 className="flex flex-wrap items-baseline justify-between gap-x-3">
        {vi ? 'Giao chưa tới tay khách' : 'Not delivered to the customer'}
        <span className={parcel.waitingDays >= 3 ? 'text-sm font-semibold text-danger' : 'text-sm font-medium text-ink-muted'}>{waitingText(parcel.waitingDays, vi)}</span>
      </h3>
      {parcel.trips.length > 1 ? (
        <ol className="ret-steps gl-trips">
          {parcel.trips.map((trip) => (
            <li key={trip.no}>
              <b>{vi ? 'Lần' : 'Attempt'} {trip.no}: {reasonText(trip.code, vi)}</b>
              <span>{[trip.at ? vnDateTime(trip.at) : null].filter(Boolean).join('')}{trip.shipCode ? <>, <span className="font-mono text-xs">{trip.shipCode}</span></> : null}</span>
            </li>
          ))}
        </ol>
      ) : last ? (
        <p className="text-sm">
          <b className="font-semibold">{reasonText(last.code, vi)}</b>
          {last.at ? <span className="text-ink-muted">, {vi ? 'hãng báo' : 'reported'} {vnDateTime(last.at)}</span> : null}
        </p>
      ) : null}
      <dl className="ret-facts mt-3">
        <div>
          <dt>{vi ? 'Kiện trong kho' : 'Parcel in stock'}</dt>
          <dd>
            <span className="font-mono text-xs">{parcel.code ?? (vi ? 'Chưa có mã' : 'No code')}</span>
            {parcel.parcelCount > 1 ? (vi ? `, kiện ${parcel.parcelNo} trên ${parcel.parcelCount}` : `, parcel ${parcel.parcelNo} of ${parcel.parcelCount}`) : ''}
          </dd>
        </div>
        <div><dt>{vi ? 'Kho nhận lại' : 'Received back'}</dt><dd>{parcel.receivedAt ? vnDateTime(parcel.receivedAt) : vi ? 'Không ghi giờ' : 'Not recorded'}</dd></div>
        <div><dt>{vi ? 'Người nhận' : 'Recipient'}</dt><dd>{parcel.recipient}{parcel.phone ? <>, <span className="whitespace-nowrap">{parcel.phone}</span></> : null}</dd></div>
      </dl>
      {parcel.parcelCount > 1 ? (
        <p className="mt-2 text-sm text-ink-muted">{vi ? 'Đơn có nhiều kiện. Chỉ xử lý kiện này, các kiện khác không đổi.' : 'This order has several parcels. Only this one is handled here.'}</p>
      ) : null}
    </section>
  )
}

/** Bảng tiền shipper thu của khách. `fresh` = tạo đơn mới sau khi đã nhập kho. */
function CollectSum({ parcel, reason, fresh = false, vi }: { parcel: ReturnedParcel; reason: FailedDeliveryReason; fresh?: boolean; vi: boolean }) {
  const { lines, before, total } = redeliveryCollect(parcel, reason)
  const part = parcel.parcelCount > 1
  const many = parcel.trips.length > 1
  const label = (line: (typeof lines)[number]): string => {
    if (line.kind === 'goods') return part ? (vi ? 'Tiền hàng trong kiện này' : 'Goods in this parcel') : vi ? 'Tiền hàng' : 'Goods'
    if (line.kind === 'shipping') {
      if (fresh) return vi ? 'Phí giao đơn mới' : 'Shipping for the new order'
      return part ? (vi ? 'Phí giao lúc đặt, phần của kiện này' : 'Checkout shipping, this parcel') : vi ? 'Phí giao lúc đặt' : 'Checkout shipping'
    }
    const nth = many ? ` ${vi ? 'lần ' : ''}${line.tripNo ?? ''}` : ''
    if (fresh) return many ? (vi ? `Phí giao hỏng${nth}` : `Failed attempt${nth}`) : vi ? 'Phí lần giao trước' : 'Previous attempt'
    return `${vi ? 'Phí giao lại' : 'Redelivery fee'}${nth}`
  }
  return (
    <div className="gl-sum" aria-live="polite">
      <dl>
        {lines.map((line, i) => (
          <div key={`${line.kind}-${String(line.tripNo)}`}>
            <dt>
              {label(line)}
              {line.kind === 'redelivery' ? <span className="gl-payer">{line.payer === 'customer' ? (vi ? 'khách trả' : 'customer pays') : vi ? 'shop trả' : 'shop pays'}</span> : null}
              {i === lines.length - 1 ? <HelpTip help={feeHelp(vi)} label={vi ? 'Giải thích' : 'Explain'} /> : null}
            </dt>
            <dd className={line.payer === 'shop' ? 'gl-off' : undefined}>
              {line.payer === 'shop' ? <><span className="sr-only">{vi ? 'Không thu của khách: ' : 'Not charged: '}</span><s>{vnd(line.amount)}</s></> : vnd(line.amount)}
            </dd>
          </div>
        ))}
      </dl>
      <p className="gl-total">
        <span>
          {vi ? 'Shipper thu của khách' : 'Collected on delivery'}
          <small>{total !== before ? `${vi ? 'Lần trước' : 'Last time'} ${vnd(before)}` : vi ? 'Bằng lần trước' : 'Same as last time'}</small>
        </span>
        <b>{vnd(total)}</b>
      </p>
    </div>
  )
}

export function RedeliverForm({ parcel, draft, set, onShift, vi }: {
  parcel: ReturnedParcel
  draft: ParcelDraft
  set: (changes: Partial<ParcelDraft>) => void
  onShift: (shift: PickupShift | null) => void
  vi: boolean
}) {
  const { address, reason, error } = draft
  const edit = (changes: Partial<ParcelAddress>) => set({ address: { ...address, ...changes }, error: null })
  const open = draft.editing || reason === 'wrong_address'
  return (
    <div className="gl-form">
      <Select
        label={vi ? 'Lý do giao chưa tới' : 'Why it was not delivered'}
        value={reason}
        onChange={(next) => set({ reason: next as FailedDeliveryReason, agreed: false, error: null })}
        options={FAILED_DELIVERY_REASONS.map((r) => ({
          value: r.code,
          label: vi ? r.vi : r.en,
          hint: r.payer === 'customer' ? (vi ? 'Khách trả phí' : 'Customer pays') : vi ? 'Shop trả phí' : 'Shop pays',
        }))}
        hint={
          reason === lastTrip(parcel)?.code
            ? vi ? 'Theo hãng báo. Gọi khách biết lý do khác thì chọn lại.' : 'As the carrier reported. Change it if the customer says otherwise.'
            : vi ? 'Đã đổi so với lý do hãng báo.' : 'Changed from what the carrier reported.'
        }
      />
      {open ? (
        <fieldset className="gl-address">
          <legend>{vi ? 'Địa chỉ giao' : 'Delivery address'}</legend>
          <Input
            label={vi ? 'Số nhà, đường' : 'Street'}
            value={address.street}
            maxLength={255}
            onChange={(e) => edit({ street: e.target.value })}
            error={error === 'address' ? (reason === 'wrong_address' && !addressChanged(parcel, address) ? (vi ? 'Địa chỉ này hãng đã giao không tới. Hỏi khách rồi sửa lại.' : 'The carrier already failed at this address. Ask the customer and correct it.') : vi ? 'Điền đủ số nhà, đường, phường và tỉnh.' : 'Fill in street, ward and province.') : undefined}
          />
          <Input
            label={vi ? 'Số điện thoại' : 'Phone'}
            value={address.phone}
            inputMode="tel"
            maxLength={10}
            onChange={(e) => edit({ phone: e.target.value })}
            error={error === 'phone' ? (vi ? 'Số điện thoại phải có 10 số, bắt đầu bằng 0.' : 'Enter 10 digits starting with 0.') : undefined}
          />
          <AddressAreaSelects labelled province={address.province} ward={address.ward} vi={vi} onProvince={(province) => edit({ province, ward: '' })} onWard={(ward) => edit({ ward })} />
        </fieldset>
      ) : (
        <div>
          <p className="text-sm font-medium">{vi ? 'Địa chỉ giao' : 'Delivery address'}</p>
          <p className="flex items-baseline justify-between gap-3 text-sm text-ink-muted">
            <span>{compactAddress(address.street, address.ward, address.province)}</span>
            <Button variant="link" size="sm" className="h-auto shrink-0 px-0" onClick={() => set({ editing: true })}>{vi ? 'Sửa' : 'Edit'}</Button>
          </p>
        </div>
      )}
      <div className="gl-two">
        {parcel.sharesPickup ? (
          <div>
            <p className="text-sm font-medium">{vi ? 'Ca hãng tới lấy' : 'Carrier pickup shift'}</p>
            <p className="text-sm text-ink-muted">{vi ? 'Đi cùng ca với kiện còn lại của đơn.' : 'Same shift as the other parcel.'}</p>
          </div>
        ) : parcel.carrierCode ? (
          <PickupShiftPicker carrierCode={parcel.carrierCode} vi={vi} onChange={onShift} />
        ) : null}
        <Input
          label={vi ? 'Khách hẹn nhận lúc' : 'Customer prefers'}
          placeholder={vi ? 'Không bắt buộc, vd sau 17h' : 'Optional, e.g. after 5 pm'}
          value={draft.when}
          maxLength={100}
          onChange={(e) => set({ when: e.target.value })}
        />
      </div>
      <CollectSum parcel={parcel} reason={reason} vi={vi} />
    </div>
  )
}

export function DecisionOption({ checked, onPick, title, children }: { checked: boolean; onPick: () => void; title: string; children: ReactNode }) {
  return (
    <label className="gl-option" data-on={checked || undefined}>
      <Radio name="parcel-decision" checked={checked} onChange={onPick} />
      <span><b>{title}</b><span>{children}</span></span>
    </label>
  )
}

/** Đã nhập kho mà khách đổi ý: tạo đơn mới đúng các món của kiện, đi qua lấy hàng và đóng gói như đơn thường. */
export function NewOrderSection({ slip, busy, vi, onCreate, onDecline, onRecheck }: {
  slip: ReturnRequest
  busy: boolean
  vi: boolean
  onCreate: (total: number) => void
  onDecline: () => void
  onRecheck: () => void
}) {
  const [open, setOpen] = useState(false)
  const [agreed, setAgreed] = useState(false)
  const [missing, setMissing] = useState(false)
  const parcel = slip.parcel
  const order = slip.newOrder
  const reason = parcel ? lastTrip(parcel)?.code : undefined
  if (!parcel || !order || !reason) return null
  if (order.code) {
    return (
      <section>
        <h3>{vi ? 'Đã tạo đơn mới cho khách' : 'New order created'}</h3>
        <p className="text-sm text-ink-muted">
          <span className="font-mono text-xs font-semibold text-ink">{order.code}</span>{vi ? ' đang đi luồng lấy hàng và đóng gói.' : ' is going through picking and packing.'}
        </p>
      </section>
    )
  }
  if (!order.inStock) {
    return (
      <section>
        <h3>{vi ? 'Khách muốn mua lại?' : 'Does the customer want it again?'}</h3>
        <p className="text-sm">
          <b className="font-semibold text-danger">{vi ? 'Kho không còn đủ hàng' : 'Not enough stock'}</b>
          {vi ? ' nên chưa tạo được đơn mới. Hàng về nhưng không đạt kiểm, và kho hết món cùng loại.' : ', so a new order cannot be created. The returned goods failed inspection and none are left.'}
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button variant="secondary" disabled={busy} onClick={onRecheck}>{vi ? 'Kiểm lại tồn kho' : 'Check stock again'}</Button>
          <Button variant="secondary" className="text-danger" disabled={busy} onClick={onDecline}>{vi ? 'Hủy phần hàng này' : 'Cancel these items'}</Button>
        </div>
        <p className="mt-2 text-xs text-ink-subtle">{vi ? 'Hủy thì khách nhận email báo. Khách chưa trả tiền nên không phải hoàn.' : 'The customer gets an email. Nothing was paid, so there is no refund.'}</p>
      </section>
    )
  }
  const { total } = redeliveryCollect(parcel, reason)
  return (
    <section>
      <h3>{vi ? 'Khách muốn mua lại?' : 'Does the customer want it again?'}</h3>
      <p className="text-sm text-ink-muted">{vi ? 'Kho lấy hàng và đóng gói như đơn thường. Trong kho còn đủ hàng.' : 'It is picked and packed like any order. There is enough stock.'}</p>
      {open ? (
        <div className="gl-form">
          <CollectSum parcel={parcel} reason={reason} fresh vi={vi} />
          <div>
            <Checkbox
              checked={agreed}
              aria-invalid={missing || undefined}
              onChange={(e) => { setAgreed(e.target.checked); setMissing(false) }}
              label={vi ? `Đã gọi khách, khách đồng ý trả ${vnd(total)}` : `Called the customer, they agreed to pay ${vnd(total)}`}
            />
            {missing ? <p role="alert" className="mt-1 text-xs text-danger">{vi ? 'Gọi khách báo số tiền trước khi tạo đơn mới.' : 'Tell the customer the amount first.'}</p> : null}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button loading={busy} onClick={() => (agreed ? onCreate(total) : setMissing(true))}>{vi ? `Tạo đơn mới, thu ${vnd(total)}` : `Create order, collect ${vnd(total)}`}</Button>
            <Button variant="secondary" disabled={busy} onClick={() => setOpen(false)}>{vi ? 'Thôi' : 'Back'}</Button>
          </div>
        </div>
      ) : (
        <Button variant="secondary" className="mt-3" onClick={() => setOpen(true)}>{vi ? 'Tạo đơn mới cho khách' : 'Create a new order'}</Button>
      )}
    </section>
  )
}
