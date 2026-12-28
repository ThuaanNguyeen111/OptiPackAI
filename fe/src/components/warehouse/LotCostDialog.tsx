import { useState } from 'react'
import { updateLotUnitCost } from '../../api/warehouse.api'
import { formatApiError } from '../../lib/api'
import { formatVnd, isValidUnitCost, unitCostText } from '../../lib/unit-cost'
import type { StockLotRecord } from '../../types/warehouse-admin'
import { formatDateTime } from '../../utils/format'
import { Alert } from '../ui/Alert'
import { Button } from '../ui/Button'
import { FormActions } from '../ui/Field'
import { HelpLabel, HelpTip } from '../ui/HelpTip'
import { MoneyInput, Textarea } from '../ui/Input'
import { Modal } from '../ui/Modal'
import { warehouseHelp } from './warehouse-help'

const REASON_MIN = 5
const REASON_MAX = 300

/** Lịch sử giá của một lô, mới trước. Không hiện mã tài khoản đã sửa. */
function CostHistory({ lot, vi }: { lot: StockLotRecord; vi: boolean }) {
  const rows = [...(lot.costHistory ?? [])].sort((a, b) => b.at.localeCompare(a.at))
  const price = (value: number | null): string => (value === null ? (vi ? 'chưa có giá' : 'no price') : formatVnd(value))
  return (
    <section>
      <h3 className="text-sm font-semibold text-ink">{vi ? 'Lịch sử sửa giá' : 'Price history'}</h3>
      {rows.length === 0 ? (
        <p className="mt-1 text-sm text-ink-subtle">{vi ? 'Lô này chưa sửa giá lần nào' : 'The price of this lot has never been changed'}</p>
      ) : (
        <ol className="mt-1 max-h-56 divide-y divide-line overflow-y-auto pb-1">
          {rows.map((row, i) => (
            <li key={`${row.at}-${row.toVnd ?? 0}`} className="py-2 text-sm">
              <p className="flex flex-wrap items-baseline justify-between gap-x-3">
                <span className="tabular-nums text-ink">
                  {vi ? 'Từ' : 'From'} {price(row.fromVnd)} {vi ? 'thành' : 'to'} <b>{price(row.toVnd)}</b>
                </span>
                <span className="text-xs text-ink-subtle">{formatDateTime(row.at)}</span>
              </p>
              <p className="break-words text-ink-muted">{row.reason}</p>
              {row.followsSourceLot ? (
                <p className="text-xs text-ink-subtle">
                  {vi ? 'Đổi theo lô gốc' : 'Changed with the source lot'}
                  {rows.findIndex((other) => other.followsSourceLot) === i ? <HelpTip help={warehouseHelp(vi).followsSourceLot} /> : null}
                </p>
              ) : null}
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}

/** Sửa giá nhập 1 cái của lô (chỉ Admin). Chủ cửa hàng mở được để xem lịch sử. */
export function LotCostDialog({
  lot,
  warehouseId,
  vi,
  canEdit,
  onClose,
  onSaved,
}: {
  lot: StockLotRecord
  warehouseId: string
  vi: boolean
  canEdit: boolean
  onClose: () => void
  onSaved: (message: string) => void
}) {
  const [price, setPrice] = useState<number | undefined>(undefined)
  const [reason, setReason] = useState('')
  const [checked, setChecked] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const length = reason.trim().length
  const priceError = !isValidUnitCost(price)
    ? vi ? 'Nhập giá từ 1 đến 50.000.000 đ' : 'Enter a price from 1 to 50,000,000 đ'
    : price === lot.unitCostVnd && lot.unitCostSource !== 'estimated'
      ? vi ? 'Giá mới đang giống giá cũ' : 'The new price equals the current one'
      : undefined
  const reasonError = length < REASON_MIN || length > REASON_MAX
    ? vi ? `Ghi lý do từ ${REASON_MIN} đến ${REASON_MAX} ký tự` : `Write a reason of ${REASON_MIN} to ${REASON_MAX} characters`
    : undefined

  async function save(): Promise<void> {
    setChecked(true)
    if (priceError || reasonError || price === undefined) return
    setBusy(true)
    setError(null)
    try {
      const changed = await updateLotUnitCost(warehouseId, lot.id, price, reason.trim())
      onSaved(vi
        ? `Đã đổi giá lô ${lot.lotCode} thành ${formatVnd(price)}, áp cho ${changed.length} dòng tồn.`
        : `Lot ${lot.lotCode} now costs ${formatVnd(price)}, applied to ${changed.length} stock rows.`)
    } catch (err: unknown) {
      setError(formatApiError(err))
      setBusy(false)
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      busy={busy}
      dirty={price !== undefined || reason !== ''}
      closeLabel={vi ? 'Đóng' : 'Close'}
      title={canEdit ? (vi ? 'Sửa giá nhập' : 'Edit purchase price') : vi ? 'Lịch sử giá nhập' : 'Purchase price history'}
      description={vi ? `Lô ${lot.lotCode}, ${lot.masterSku || lot.sellerSku}` : `Lot ${lot.lotCode}, ${lot.masterSku || lot.sellerSku}`}
    >
      <div className="space-y-4">
        <p className="text-sm text-ink-muted">
          <HelpLabel help={warehouseHelp(vi).lotCost}>{vi ? 'Giá đang dùng cho 1 cái' : 'Current price per unit'}</HelpLabel>{' '}
          <b className="tabular-nums text-ink">{unitCostText(lot, vi)}</b>
        </p>
        {canEdit ? (
          <form
            noValidate
            className="space-y-4"
            onSubmit={(event) => {
              event.preventDefault()
              void save()
            }}
          >
            <MoneyInput
              data-autofocus
              required
              label={vi ? 'Giá mới cho 1 cái' : 'New price per unit'}
              value={price}
              onValueChange={setPrice}
              error={checked ? priceError : undefined}
            />
            <Textarea
              required
              label={vi ? 'Lý do sửa giá' : 'Reason'}
              placeholder={vi ? 'Ví dụ: gõ nhầm thừa một số 0' : 'Example: one zero too many'}
              maxLength={REASON_MAX}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              hint={`${length}/${REASON_MAX}`}
              error={checked ? reasonError : undefined}
            />
            <Alert tone="warning" title={vi ? 'Trước khi lưu' : 'Before you save'}>
              <ul className="list-disc space-y-1 pl-4">
                <li>{vi ? 'Giá mới áp cho mọi ô đang chứa hàng của cùng lần nhập này, kể cả phần đã bán.' : 'The new price applies to every bin holding goods from this receipt, including units already sold.'}</li>
                <li>{vi ? 'Tiền lời của các ngày trước sẽ đổi theo giá mới.' : 'Profit of past days changes with it.'}</li>
              </ul>
            </Alert>
            {error ? <Alert tone="danger">{error}</Alert> : null}
            <FormActions>
              <Button type="button" variant="secondary" disabled={busy} onClick={onClose}>{vi ? 'Đóng' : 'Close'}</Button>
              <Button type="submit" loading={busy}>{vi ? 'Lưu giá mới' : 'Save price'}</Button>
            </FormActions>
          </form>
        ) : null}
        <CostHistory lot={lot} vi={vi} />
      </div>
    </Modal>
  )
}
