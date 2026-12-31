import { useState, type ReactNode } from 'react'
import { FAILED_DELIVERY_REASONS, redeliveryCollect, type RedeliverInput, type ReturnRequest } from '@optipack/ops-core/returns'
import type { PickupShift } from '@optipack/ops-core/shipments'
import { addressChanged, newParcelDraft, type ParcelDraft } from '../../lib/parcel-decision'
import { vnd } from '../dashboard/overview-format'
import { Button } from '../ui/Button'
import { Checkbox } from '../ui/Choice'
import { DecisionOption, ParcelFacts, RedeliverForm } from './ParcelDecision'

/** Kiện giao thất bại đã về kho, còn nguyên: giao lại cả kiện hay nhập lại kho. null = phiếu không có việc này. */
export function useParcelDecision({ slip, canDecide, busy, vi, onRedeliver, onRestock }: {
  slip: ReturnRequest
  canDecide: boolean
  busy: boolean
  vi: boolean
  onRedeliver: (input: RedeliverInput) => void
  onRestock: () => void
}): { body: ReactNode; footer: ReactNode; dirty: boolean } | null {
  const parcel = slip.parcel
  const [draft, setDraft] = useState(() => newParcelDraft(slip))
  const [shift, setShift] = useState<PickupShift | null>(null)
  // Bấm sang phiếu khác, hoặc phiếu vừa tải thêm được kiện: bắt đầu lại từ dữ liệu của phiếu đó.
  const [seenParcel, setSeenParcel] = useState(Boolean(parcel))
  if (draft.slipId !== slip.id || seenParcel !== Boolean(parcel)) {
    setDraft(newParcelDraft(slip))
    setSeenParcel(Boolean(parcel))
  }
  if (!parcel || slip.status !== 'waiting_decision') return null
  const set = (changes: Partial<ParcelDraft>) => setDraft((before) => ({ ...before, ...changes }))

  const { choice, reason, agreed, address, error } = draft
  const { total } = redeliveryCollect(parcel, reason)
  const customerPays = FAILED_DELIVERY_REASONS.some((r) => r.code === reason && r.payer === 'customer') && parcel.redeliverFeeVnd > 0
  const moved = addressChanged(parcel, address)

  function redeliver(): void {
    if (reason === 'wrong_address' && !moved) return set({ error: 'address' })
    if (moved) {
      if (address.street.trim().length < 3 || !address.ward.trim() || !address.province.trim()) return set({ error: 'address' })
      if (!/^0\d{9}$/.test(address.phone.trim())) return set({ error: 'phone' })
    }
    if (customerPays && !agreed) return set({ error: 'agreed' })
    onRedeliver({
      expected_version: slip.version,
      reason_code: reason,
      customer_agreed: agreed,
      expected_total: total,
      ...(moved
        ? { to_location: { street: address.street.trim(), ward_name: address.ward.trim(), province_name: address.province.trim(), phone: address.phone.trim() } }
        : {}),
      ...(shift ? { pickup_shift_id: shift.id } : {}),
      ...(draft.when.trim() ? { delivery_note: draft.when.trim() } : {}),
    })
  }

  const body = (
    <>
      <ParcelFacts parcel={parcel} vi={vi} />
      {canDecide ? (
        <section>
          <h3>{vi ? 'Xử lý kiện này thế nào?' : 'What to do with this parcel?'}</h3>
          <div className="gl-options" role="radiogroup" aria-label={vi ? 'Cách xử lý kiện' : 'How to handle the parcel'}>
            <DecisionOption checked={choice === 'redeliver'} onPick={() => set({ choice: 'redeliver', error: null })} title={vi ? 'Giao lại nguyên kiện' : 'Redeliver as is'}>
              {vi ? 'Khách vẫn nhận, kiện còn nguyên. Không lấy hàng, đóng gói lại.' : 'The customer still wants it and the parcel is intact. No picking or packing.'}
            </DecisionOption>
            <DecisionOption checked={choice === 'restock'} onPick={() => set({ choice: 'restock', error: null })} title={vi ? 'Nhập lại kho' : 'Put back in stock'}>
              {vi ? 'Khách không nhận nữa, hoặc kiện móp, rách, đã mở.' : 'The customer no longer wants it, or the parcel is damaged or opened.'}
            </DecisionOption>
          </div>
          {choice === 'redeliver' ? <RedeliverForm parcel={parcel} draft={draft} set={set} onShift={setShift} vi={vi} /> : null}
          {choice === 'restock' ? (
            <ol className="gl-next">
              <li>{vi ? 'Kho mở kiện, kiểm từng món rồi nhập lại ô bán.' : 'The warehouse opens the parcel, inspects each item and restocks it.'}</li>
              <li>{vi ? 'Khách không phải trả gì. Website ghi hàng đã quay về shop.' : 'The customer pays nothing. The website shows the goods went back.'}</li>
              <li>{vi ? 'Khách đổi ý muốn mua lại thì tạo đơn mới từ phiếu này, sau khi kho kiểm xong.' : 'If the customer changes their mind, create a new order from this slip after inspection.'}</li>
            </ol>
          ) : null}
        </section>
      ) : null}
    </>
  )

  const footer = !canDecide ? (
    <p className="w-full text-sm text-ink-muted">{vi ? 'Chờ Chủ cửa hàng hoặc Admin chọn giao lại hay nhập lại kho.' : 'Waiting for the store owner or an admin to decide.'}</p>
  ) : choice === null ? (
    <p className="w-full text-sm text-ink-muted">{vi ? 'Chọn một cách xử lý. Kho giữ nguyên kiện, chưa mở.' : 'Pick one. The warehouse keeps the parcel unopened.'}</p>
  ) : (
    <div className="grid w-full gap-3">
      {choice === 'redeliver' && customerPays ? (
        <div>
          <Checkbox
            checked={agreed}
            aria-invalid={error === 'agreed' || undefined}
            onChange={(e) => set({ agreed: e.target.checked, error: null })}
            label={vi ? `Đã gọi khách, khách đồng ý trả ${vnd(total)}` : `Called the customer, they agreed to pay ${vnd(total)}`}
          />
          {error === 'agreed' ? <p role="alert" className="mt-1 text-xs text-danger">{vi ? 'Gọi khách báo số tiền mới trước khi giao lại.' : 'Tell the customer the new amount before redelivering.'}</p> : null}
        </div>
      ) : null}
      <div className="gl-foot">
        <Button size="lg" loading={busy} onClick={choice === 'redeliver' ? redeliver : onRestock}>
          {choice === 'redeliver' ? (vi ? `Giao lại, thu ${vnd(total)}` : `Redeliver, collect ${vnd(total)}`) : vi ? 'Chuyển kho kiểm hàng' : 'Send to inspection'}
        </Button>
        <p>
          {choice === 'redeliver'
            ? vi ? 'Tạo vận đơn mới. Điều phối in nhãn mới, kho dán đè nhãn cũ.' : 'Creates a new shipment. Print the new label and stick it over the old one.'
            : vi ? 'Phiếu chuyển sang Kho đã nhận, không quay lại giao nguyên kiện được.' : 'The slip moves to Received and the parcel can no longer be redelivered as is.'}
        </p>
      </div>
    </div>
  )
  return { body, footer, dirty: choice === 'redeliver' && (moved || Boolean(draft.when.trim())) }
}
