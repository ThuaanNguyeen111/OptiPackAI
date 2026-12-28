import { useCallback, useState } from 'react'
import { ApiError, getApiErrorCode } from '../../lib/api'
import { formatVnd } from '../../lib/unit-cost'
import { Button } from '../ui/Button'
import { HelpLabel } from '../ui/HelpTip'
import { Modal } from '../ui/Modal'
import { warehouseHelp } from './warehouse-help'

/** Một mã có giá nhập khác lần trước (`details.changes` của lỗi WH_UNIT_COST_CHANGED). */
export type CostChange = {
  sku: string
  /** Vị trí trong `lines[]` đã gửi. */
  lineIndexes: number[]
  /** Chỉ Admin, Chủ cửa hàng nhận field này. */
  previousUnitCostVnd?: number
  /** Giá vừa gõ. Lấy từ form, không từ máy chủ. */
  typedUnitCostVnd?: number
}

/** null = lỗi khác. */
export function costChangesOf(err: unknown): CostChange[] | null {
  if (!(err instanceof ApiError) || getApiErrorCode(err) !== 'WH_UNIT_COST_CHANGED') return null
  const rows: unknown[] = Array.isArray(err.details?.changes) ? err.details.changes : []
  return rows.flatMap((row) => {
    const { sku, lineIndexes, previousUnitCostVnd } = (row ?? {}) as Record<string, unknown>
    if (typeof sku !== 'string') return []
    return [
      {
        sku,
        lineIndexes: Array.isArray(lineIndexes) ? lineIndexes.filter((i): i is number => typeof i === 'number') : [],
        ...(typeof previousUnitCostVnd === 'number' ? { previousUnitCostVnd } : {}),
      },
    ]
  })
}

type Request = {
  changes: CostChange[]
  confirmLabel: string
  /** Ô giá cần sửa: nhận con trỏ khi chọn "Sửa lại giá". */
  priceFieldId: string
}

/**
 * Hỏi lại khi giá nhập khác lần trước. `await askCostChange(...)` trả `true` khi giá đúng.
 * Nút nhận con trỏ sẵn là "Sửa lại giá": lỡ bấm Enter thì chưa lưu gì.
 */
export function useCostChange(vi: boolean) {
  const [request, setRequest] = useState<(Request & { resolve: (accepted: boolean) => void }) | null>(null)
  const askCostChange = useCallback(
    (next: Request) => new Promise<boolean>((resolve) => setRequest({ ...next, resolve })),
    [],
  )
  const answer = (accepted: boolean) => {
    request?.resolve(accepted)
    setRequest(null)
  }
  const showPrevious = request?.changes.some((change) => change.previousUnitCostVnd !== undefined) ?? false

  const costChangeDialog = request ? (
    <Modal
      open
      onClose={() => answer(false)}
      closeLabel={vi ? 'Đóng, sửa lại giá' : 'Close and edit the price'}
      title={vi ? 'Giá khác lần nhập trước' : 'Price differs from the last receipt'}
      description={vi ? 'Kiểm lại với phiếu nhà cung cấp.' : 'Check it against the supplier slip.'}
      returnFocusTo={request.priceFieldId}
      footer={
        <>
          <Button data-autofocus variant="secondary" onClick={() => answer(false)}>
            {vi ? 'Sửa lại giá' : 'Edit the price'}
          </Button>
          <Button onClick={() => answer(true)}>{request.confirmLabel}</Button>
        </>
      }
    >
      <div className="flex items-center justify-between gap-3 pb-2 text-xs text-ink-muted">
        <span>{vi ? 'Mã hàng' : 'SKU'}</span>
        <span className="text-right">
          {showPrevious ? (
            <HelpLabel help={warehouseHelp(vi).previousCost} label={vi ? undefined : 'About'}>
              {vi ? 'Lần trước → Lần này' : 'Last time → This time'}
            </HelpLabel>
          ) : vi ? (
            'Giá vừa nhập'
          ) : (
            'Price entered'
          )}
        </span>
      </div>
      <ul className="divide-y divide-line border-t border-line">
        {request.changes.map((change) => (
            <li key={change.sku} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 py-2 text-sm">
              <span className="min-w-0 font-medium break-words text-ink">{change.sku}</span>
              <span className="ml-auto whitespace-nowrap tabular-nums text-ink-muted">
                {change.previousUnitCostVnd !== undefined ? `${formatVnd(change.previousUnitCostVnd)} → ` : ''}
                <b className="text-ink">{change.typedUnitCostVnd === undefined ? '' : formatVnd(change.typedUnitCostVnd)}</b>
              </span>
            </li>
        ))}
      </ul>
    </Modal>
  ) : null

  return { askCostChange, costChangeDialog }
}
