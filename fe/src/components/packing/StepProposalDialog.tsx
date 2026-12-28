import { useMemo, useState, type ReactNode } from 'react'
import { ListOrdered, Pencil, RotateCcw } from 'lucide-react'
import { sendStepProposal, type ProposalReason } from '../../api/packing-plan.api'
import { formatApiError } from '../../lib/api'
import type { PackingPlanParcel } from '../../types/packing-plan'
import { sortedPlacements } from '../../utils/packing-layout'
import { describeOrderViolation, firstOrderViolation } from '../../utils/placement-order'
import { Button } from '../ui/Button'
import { Input, Textarea } from '../ui/Input'
import { Modal } from '../ui/Modal'
import { useToast } from '../ui/toast-context'
import { itemLabels } from '../../utils/item-label'

const REASONS: { value: ProposalReason; vi: string; en: string }[] = [
  { value: 'faster', vi: 'Nhanh hơn', en: 'Faster' },
  { value: 'safer', vi: 'An toàn hơn', en: 'Safer' },
  { value: 'missing_step', vi: 'Thiếu bước', en: 'Missing step' },
  { value: 'wrong_in_practice', vi: 'Sai thực tế', en: 'Not how we work' },
  { value: 'other', vi: 'Khác', en: 'Other' },
]

type Draft = { instruction: string; tip: string }

/**
 * AOFP-772 — đề xuất sửa các BƯỚC ĐẶT MÓN của một kiện: sửa câu, mẹo của từng bước và "làm lại từ đầu" thứ tự đặt.
 * Vị trí từng món giữ theo hệ thống tính, chỉ đổi thứ tự; món đỡ bên dưới phải đặt trước món nằm trên nó.
 * Kiện đang đóng không đổi: Admin duyệt thì AI mới áp cho các kiện cùng loại hàng.
 */
export function StepProposalButton({ groupId, parcel, vi }: { groupId: string; parcel: PackingPlanParcel; vi: boolean }): ReactNode {
  const { toast } = useToast()
  const t = (a: string, b: string): string => (vi ? a : b)
  const placements = useMemo(() => sortedPlacements(parcel), [parcel])
  const guide = parcel.guide
  const [open, setOpen] = useState(false)
  const [drafts, setDrafts] = useState<Record<number, Draft>>({})
  const [editing, setEditing] = useState<number | null>(null)
  /** null = giữ thứ tự hiện tại; mảng = đang chọn lại từ đầu (có thể chưa đủ món). */
  const [order, setOrder] = useState<string[] | null>(null)
  const [orderError, setOrderError] = useState<string | null>(null)
  const [reason, setReason] = useState<ProposalReason | null>(null)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  if (!guide || placements.length === 0) return null

  const skuOf = (itemKey: string): string => placements.find((p) => p.itemKey === itemKey)?.sku ?? itemKey
  // Người đóng đọc "SKU · món 2", không đọc mã món của máy.
  const labels = itemLabels(placements.map((p) => p.itemKey), vi)
  const labelOf = (itemKey: string): string => labels.get(itemKey) ?? itemKey
  const stepText = (step: number): Draft => {
    const found = guide.steps.find((s) => s.step === step)
    return { instruction: found?.instruction ?? '', tip: found?.tip ?? '' }
  }
  const changedSteps = Object.entries(drafts)
    .map(([key, draft]) => ({ step: Number(key), draft }))
    .filter(({ step, draft }) => {
      const before = stepText(step)
      return draft.instruction.trim() !== before.instruction || draft.tip.trim() !== before.tip
    })
  const missingSku = changedSteps.find(({ step, draft }) => !draft.instruction.includes(placements[step - 1]?.sku ?? ''))
  const orderComplete = order !== null && order.length === placements.length
  const orderChanged = orderComplete && order.some((key, index) => key !== placements[index]?.itemKey)
  const hasChange = changedSteps.length > 0 || orderChanged
  const needsNote = reason === 'other' && note.trim() === ''
  const canSend = hasChange && !missingSku && (order === null || orderComplete) && reason !== null && !needsNote && !busy

  function reset(): void {
    setDrafts({})
    setEditing(null)
    setOrder(null)
    setOrderError(null)
    setReason(null)
    setNote('')
    setError(null)
  }

  function pick(itemKey: string): void {
    if (order === null || order.includes(itemKey)) return
    const next = [...order, itemKey]
    const violation = firstOrderViolation(placements, next)
    if (violation) {
      // Báo ngay ở bước sai, không nhận lượt chọn này.
      // Kiện có hai cái cùng SKU thì câu chỉ ghi SKU sẽ thành "X nằm trên X": khi đó ghi rõ "món n" (như BE).
      const nameOf = (key: string): string => (placements.filter((p) => p.sku === skuOf(key)).length > 1 ? labelOf(key) : skuOf(key))
      setOrderError(describeOrderViolation(violation, nameOf, vi))
      return
    }
    setOrderError(null)
    setOrder(next)
  }

  async function submit(): Promise<void> {
    if (reason === null) return
    setBusy(true)
    setError(null)
    try {
      await sendStepProposal(groupId, parcel.parcelNo, {
        steps: changedSteps.map(({ step, draft }) => ({ step, instruction: draft.instruction.trim(), tip: draft.tip.trim() || null })),
        order: orderChanged ? order : null,
        reason,
        note,
      })
      toast({ message: t('Đã gửi đề xuất. Xem kết quả ở mục Đề xuất của tôi, trang Quy trình đóng gói.', 'Proposal sent. Track it under My proposals on the Packing procedure page.'), tone: 'success' })
      reset()
      setOpen(false)
    } catch (err: unknown) {
      setError(formatApiError(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <Button variant="secondary" size="sm" className="text-xs" icon={<Pencil aria-hidden />} onClick={() => setOpen(true)}>
        {t('Đề xuất sửa bước', 'Propose step changes')}
      </Button>
      <Modal
        open={open}
        onClose={() => {
          if (!busy) setOpen(false)
        }}
        size="lg"
        dirty={hasChange}
        busy={busy}
        title={t(`Đề xuất sửa bước đặt món · kiện ${String(parcel.parcelNo)}`, `Propose placement step changes · parcel ${String(parcel.parcelNo)}`)}
        description={t(
          'Kiện đang đóng giữ nguyên. Quản trị viên duyệt thì AI áp cho các kiện cùng loại hàng sau này.',
          'This parcel stays as is. Once an admin approves, the AI applies it to later parcels with the same kinds of items.',
        )}
        closeLabel={t('Đóng', 'Close')}
        footer={
          <>
            <Button variant="secondary" disabled={busy} onClick={() => setOpen(false)}>
              {t('Hủy', 'Cancel')}
            </Button>
            <Button loading={busy} disabled={!canSend} onClick={() => void submit()}>
              {t('Gửi đề xuất', 'Send proposal')}
            </Button>
          </>
        }
      >
        <div className="space-y-5 text-sm">
          <section className="space-y-2">
            <h4 className="font-semibold text-ink">{t('Câu của từng bước', 'Wording of each step')}</h4>
            <ol className="space-y-2">
              {placements.map((p, index) => {
                const step = index + 1
                const draft = drafts[step] ?? stepText(step)
                const isEditing = editing === step
                const lostSku = !draft.instruction.includes(p.sku)
                return (
                  <li key={p.itemKey} className="rounded-lg border border-line p-3">
                    <div className="flex items-start justify-between gap-3">
                      <p className="text-xs font-medium text-ink-muted">
                        {t('Bước đặt món', 'Placement step')} {step} · <span className="font-mono">{p.sku}</span>
                      </p>
                      {!isEditing ? (
                        <Button variant="ghost" size="sm" className="h-7 text-xs" icon={<Pencil aria-hidden />} disabled={busy} onClick={() => setEditing(step)}>
                          {t('Sửa', 'Edit')}
                        </Button>
                      ) : null}
                    </div>
                    {isEditing ? (
                      <div className="mt-2 space-y-2">
                        <Textarea
                          label={t('Câu hướng dẫn', 'Instruction')}
                          rows={2}
                          maxLength={400}
                          value={draft.instruction}
                          error={lostSku ? t(`Câu phải giữ nguyên mã ${p.sku} để người đóng dò đúng hàng.`, `Keep the code ${p.sku} in the sentence.`) : undefined}
                          onChange={(e) => setDrafts((all) => ({ ...all, [step]: { ...draft, instruction: e.target.value } }))}
                        />
                        <Input
                          label={t('Lưu ý (không bắt buộc)', 'Note (optional)')}
                          maxLength={300}
                          value={draft.tip}
                          onChange={(e) => setDrafts((all) => ({ ...all, [step]: { ...draft, tip: e.target.value } }))}
                        />
                        <Button variant="secondary" size="sm" onClick={() => setEditing(null)}>
                          {t('Xong', 'Done')}
                        </Button>
                      </div>
                    ) : (
                      <>
                        <p className="mt-1 text-ink">{draft.instruction}</p>
                        {draft.tip ? (
                          <p className="mt-0.5 text-xs text-ink-muted">
                            <span className="font-semibold">{t('Lưu ý: ', 'Note: ')}</span>
                            {draft.tip}
                          </p>
                        ) : null}
                      </>
                    )}
                  </li>
                )
              })}
            </ol>
          </section>

          {placements.length > 1 ? (
            <section className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="font-semibold text-ink">{t('Thứ tự đặt món', 'Placing order')}</h4>
                <Button
                  variant="secondary"
                  size="sm"
                  className="text-xs"
                  icon={order === null ? <ListOrdered aria-hidden /> : <RotateCcw aria-hidden />}
                  disabled={busy}
                  onClick={() => {
                    setOrder([])
                    setOrderError(null)
                  }}
                >
                  {order === null ? t('Làm lại từ đầu', 'Start over') : t('Chọn lại', 'Pick again')}
                </Button>
              </div>
              <p className="text-xs text-ink-muted">
                {order === null
                  ? t('Đang giữ thứ tự hệ thống tính. Bấm Làm lại từ đầu rồi chạm lần lượt các món theo thứ tự bạn muốn đặt. Vị trí từng món không đổi.', 'Keeping the computed order. Press Start over, then tap items in the order you want to place them. Positions do not change.')
                  : t(`Chạm lần lượt các món theo thứ tự muốn đặt (${String(order.length)}/${String(placements.length)}).`, `Tap items in the order to place them (${String(order.length)}/${String(placements.length)}).`)}
              </p>
              <div className="flex flex-wrap gap-2" role="group" aria-label={t('Các món của kiện', 'Items of this parcel')}>
                {placements.map((p, index) => {
                  const position = order === null ? index + 1 : order.indexOf(p.itemKey) + 1
                  return (
                    <Button
                      key={p.itemKey}
                      variant={order !== null && position > 0 ? 'primary' : 'secondary'}
                      size="sm"
                      className="text-xs"
                      disabled={busy || order === null}
                      aria-pressed={order !== null && position > 0}
                      aria-label={position > 0 ? t(`${labelOf(p.itemKey)}, đặt thứ ${String(position)}`, `${labelOf(p.itemKey)}, placed ${String(position)}`) : t(`Chọn ${labelOf(p.itemKey)}`, `Pick ${labelOf(p.itemKey)}`)}
                      onClick={() => pick(p.itemKey)}
                    >
                      {position > 0 ? <span className="tabular-nums font-semibold">{position}</span> : null}
                      <span>{labelOf(p.itemKey)}</span>
                    </Button>
                  )
                })}
              </div>
              {orderError ? (
                <p role="alert" className="text-sm text-danger">
                  {orderError}
                </p>
              ) : null}
              {order !== null ? (
                <Button variant="link" size="sm" className="text-xs" disabled={busy} onClick={() => { setOrder(null); setOrderError(null) }}>
                  {t('Giữ thứ tự hệ thống tính', 'Keep the computed order')}
                </Button>
              ) : null}
            </section>
          ) : null}

          <section className="space-y-2">
            <p className="font-medium text-ink">{t('Vì sao sửa?', 'Why this change?')}</p>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label={t('Lý do', 'Reason')}>
              {REASONS.map((r) => (
                <Button key={r.value} variant={reason === r.value ? 'primary' : 'secondary'} size="sm" aria-pressed={reason === r.value} onClick={() => setReason(r.value)}>
                  {vi ? r.vi : r.en}
                </Button>
              ))}
            </div>
            <Input
              label={reason === 'other' ? t('Ghi rõ lý do', 'Describe the reason') : t('Ghi chú thêm (không bắt buộc)', 'Extra note (optional)')}
              maxLength={500}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </section>
          {error ? (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          ) : null}
        </div>
      </Modal>
    </>
  )
}
