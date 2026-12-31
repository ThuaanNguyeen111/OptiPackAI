import { useState } from 'react'
import type { ReturnRequest } from '@optipack/ops-core/returns'
import { formatApiError } from '../../lib/api'
import { missingLossText, returnCostLines, type ReturnCostLine } from '../../lib/return-cost'
import { money, vnd } from '../dashboard/overview-format'
import { Button } from '../ui/Button'
import { HelpLabel, HelpTip } from '../ui/HelpTip'
import { useToast } from '../ui/toast-context'
import { AmountForm } from './AmountForm'
import { EditHistory } from './EditHistory'
import { returnsHelp } from './returns-help'

const FEE_MAX = 10_000_000

/** Shop mất bao nhiêu cho phiếu này. Chỉ Admin và Chủ cửa hàng có `cost`; vai trò khác không gọi tới đây. */
export function ReturnCostSection({
  slip,
  vi,
  onSaveFee,
  onDirty,
}: {
  slip: ReturnRequest
  vi: boolean
  /** amount null = quay về số ước tính. */
  onSaveFee: (amount: number | null, note: string) => Promise<void>
  onDirty: (dirty: boolean) => void
}) {
  const [editing, setEditing] = useState(false)
  const [resetting, setResetting] = useState(false)
  const { toast } = useToast()
  const cost = slip.cost
  if (!cost) return null
  const lang = vi ? 'vi' : 'en'
  const help = returnsHelp(vi, slip)
  const title = <h3>{vi ? 'Chi phí của lần trả này' : 'Cost of this return'}</h3>
  const missing = missingLossText(cost)

  if (cost.status === 'not_applicable' || cost.status === 'no_cost' || slip.status !== 'closed') {
    const why =
      cost.status === 'not_applicable'
        ? vi ? 'Chỉ tính cho AURELLE và Chợ Phiên' : 'Only for AURELLE and Chợ Phiên'
        : cost.status !== 'no_cost'
          ? slip.status === 'waiting_decision'
            ? vi ? 'Có số khi giao lại xong hoặc kho kiểm xong' : 'Available once redelivered or inspected'
            : vi ? 'Có số khi kho kiểm xong' : 'Available once the warehouse has inspected the goods'
          : slip.status === 'rejected'
            ? vi ? 'Phiếu bị từ chối nên không phát sinh chi phí' : 'Rejected slip, no cost'
            : slip.status === 'canceled'
              ? vi ? 'Phiếu đã hủy nên không phát sinh chi phí' : 'Canceled slip, no cost'
              : vi ? 'Khách không gửi hàng về nên không phát sinh chi phí' : 'Nothing was sent back, no cost'
    return (
      <section>
        {title}
        <p className="flex flex-wrap items-baseline gap-x-2">
          <span><HelpLabel help={help.totalLoss} label={vi ? 'Giải thích' : 'Explain'}>{vi ? 'Tổng lỗ' : 'Total loss'}</HelpLabel></span>
          <b>{missing ? missing[lang] : vnd(cost.totalVnd ?? 0)}</b>
        </p>
        <p className="text-xs text-ink-subtle">{why}</p>
      </section>
    )
  }

  const lines = returnCostLines(slip)
  const done = (): void => {
    setEditing(false)
    onDirty(false)
  }

  const feeActions = (line: ReturnCostLine) => (
    <>
      {editing ? (
        <AmountForm
          vi={vi}
          label={vi ? 'Phí vận chuyển chuyến về (₫)' : 'Return shipping fee (₫)'}
          initial={line.amountVnd}
          max={FEE_MAX}
          notePlaceholder={vi ? 'Theo hóa đơn GHN' : 'Per the GHN invoice'}
          onDirty={onDirty}
          onCancel={done}
          onSave={async (amount, note) => {
            await onSaveFee(amount, note)
            done()
          }}
          preview={(amount) => {
            if (cost.totalVnd === null || line.amountVnd === null) return vi ? 'Tổng lỗ chưa tính nên chưa so được' : 'Total loss is not calculated yet'
            if (amount === null) return `${vi ? 'Tổng lỗ' : 'Total loss'} ${vnd(cost.totalVnd)}`
            const next = cost.totalVnd - line.amountVnd + amount
            return next === cost.totalVnd
              ? vi ? `Tổng lỗ ${vnd(next)}, chưa đổi` : `Total loss ${vnd(next)}, unchanged`
              : vi ? `Tổng lỗ ${vnd(cost.totalVnd)}, sau khi lưu ${vnd(next)}` : `Total loss ${vnd(cost.totalVnd)}, after saving ${vnd(next)}`
          }}
        />
      ) : (
        <div className="flex flex-wrap gap-x-4">
          <Button variant="link" size="sm" className="min-h-6 text-xs" onClick={() => setEditing(true)}>
            {vi ? 'Sửa phí vận chuyển chuyến về' : 'Edit return shipping fee'}
          </Button>
          {cost.returnShipping.source === 'manual' ? (
            <Button
              variant="link"
              size="sm"
              className="min-h-6 text-xs"
              loading={resetting}
              onClick={() => {
                setResetting(true)
                void onSaveFee(null, '').catch((err: unknown) => toast({ message: formatApiError(err), tone: 'danger' })).finally(() => setResetting(false))
              }}
            >
              {vi ? 'Quay về số ước tính' : 'Use the estimate again'}
            </Button>
          ) : null}
        </div>
      )}
      <EditHistory
        vi={vi}
        emptyText={vi ? 'Số ước tính' : 'Estimate'}
        edits={cost.returnShipping.edits.map((edit) => ({ ...edit, by: edit.byName }))}
      />
    </>
  )

  return (
    <section>
      {title}
      <div className="ov-carton ret-loss">
        <div>
          <h4><HelpLabel help={help.totalLoss} label={vi ? 'Giải thích' : 'Explain'}>{vi ? 'Tổng lỗ' : 'Total loss'}</HelpLabel></h4>
          {missing ? (
            <>
              <strong className="ret-loss-missing">{missing[lang]}<HelpTip help={help.notCalculated} label={vi ? 'Giải thích' : 'Explain'} /></strong>
              <p>{cost.status === 'missing_fee' ? (vi ? 'Có số khi hãng báo phí' : 'Available once the carrier reports the fee') : vi ? 'Có số khi hàng đổi đã gửi đi' : 'Available once the exchange is sent'}</p>
            </>
          ) : (
            <strong key={cost.totalVnd}>{vnd(cost.totalVnd ?? 0)}</strong>
          )}
        </div>
        <span className="ret-bar" aria-hidden>
          {lines.map((line) => (line.amountVnd ? <i key={line.key} data-part={line.key} style={{ flexGrow: line.amountVnd }} /> : null))}
        </span>
      </div>
      <ul className="ret-cost">
        {lines.map((line) => (
          <li key={line.key}>
            <i aria-hidden data-part={line.amountVnd ? line.key : undefined} />
            <div className="ret-cost-row">
              <span>
                {line.key === 'return' ? (
                  <HelpLabel help={help.returnFee} label={vi ? 'Giải thích' : 'Explain'}>{line.label[lang]}</HelpLabel>
                ) : line.key === 'packaging' ? (
                  <HelpLabel help={help.packaging} label={vi ? 'Giải thích' : 'Explain'}>{line.label[lang]}</HelpLabel>
                ) : (
                  line.label[lang]
                )}
              </span>
              <b>{line.amountVnd === null ? (vi ? 'Chưa có' : 'Not yet') : money(line.amountVnd)}</b>
            </div>
            {line.estimated || line.note ? (
              <p>
                {line.estimated ? (
                  <><span className="ov-estimate">{vi ? 'Ước tính' : 'Estimate'}</span><HelpTip help={help.estimated} label={vi ? 'Giải thích' : 'Explain'} /> </>
                ) : null}
                {line.note?.[lang]}
              </p>
            ) : null}
            {line.key === 'return' ? feeActions(line) : null}
          </li>
        ))}
      </ul>
    </section>
  )
}
