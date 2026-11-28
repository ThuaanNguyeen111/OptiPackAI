import { useState } from 'react'
import { Flag, MapPin, Minus, Plus } from 'lucide-react'
import { Alert } from '../ui/Alert'
import { Button } from '../ui/Button'
import { Radio } from '../ui/Choice'
import { Input, Textarea } from '../ui/Input'
import { Modal } from '../ui/Modal'
import { cn } from '../../lib/cn'

/** BE cắt ghi chú ở 500 ký tự (order-group-picking.service.ts → reportMissing). */
const NOTE_MAX = 500

const QUICK_NOTES = [
  { vi: 'Kệ trống', en: 'Shelf is empty' },
  { vi: 'Trên kệ không đủ số lượng', en: 'Not enough on the shelf' },
  { vi: 'Hàng lỗi hoặc bẩn', en: 'Damaged or dirty item' },
  { vi: 'Không tìm thấy hàng ở ô này', en: 'Item not found in this bin' },
]

/** Một dòng SKU còn phải lấy — chỉ những dòng này mới báo thiếu được. */
export type MissingCandidate = {
  key: string
  groupId: string
  /** Mã nhóm rút gọn — chỉ truyền khi đang lấy chung nhiều nhóm. */
  groupLabel?: string
  sku: string
  binCode: string | null
  ordered: number
  picked: number
}

type Props = {
  vi: boolean
  candidates: MissingCandidate[]
  initialKey: string
  busy: boolean
  canSubmit: boolean
  error: string | null
  onClose: () => void
  onSubmit: (candidate: MissingCandidate, quantity: number, note: string) => void
}

function stillNeeded(row: MissingCandidate): number {
  return Math.max(0, row.ordered - row.picked)
}

/** Chỉ mount khi mở: state được đặt lại mỗi lần mở, giữ nguyên khi gửi lỗi. */
export function ReportMissingDialog({
  vi,
  candidates,
  initialKey,
  busy,
  canSubmit,
  error,
  onClose,
  onSubmit,
}: Props) {
  const [selectedKey, setSelectedKey] = useState(initialKey)
  const selected = candidates.find((row) => row.key === selectedKey) ?? candidates[0] ?? null
  const max = selected ? stillNeeded(selected) : 0
  // null = mặc định thiếu toàn bộ phần còn cần.
  const [typed, setTyped] = useState<number | null>(null)
  const quantity = Math.min(max, Math.max(1, typed ?? max))
  const [note, setNote] = useState('')

  function choose(key: string) {
    setSelectedKey(key)
    setTyped(null)
  }

  return (
    <Modal
      open
      onClose={onClose}
      busy={busy}
      closeLabel={vi ? 'Đóng' : 'Close'}
      icon={<Flag className="text-warning" />}
      title={vi ? 'Báo thiếu hàng' : 'Report missing item'}
      description={
        vi
          ? 'Dùng khi không lấy được đủ số lượng đơn yêu cầu.'
          : 'Use this when you cannot pick the ordered quantity.'
      }
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            {vi ? 'Hủy' : 'Cancel'}
          </Button>
          <Button
            onClick={() => (selected ? onSubmit(selected, quantity, note) : undefined)}
            disabled={!canSubmit || !selected || max <= 0}
            loading={busy}
          >
            {busy
              ? vi ? 'Đang gửi…' : 'Sending…'
              : vi
                ? `Gửi báo thiếu ${max > 0 ? quantity : 0} sản phẩm`
                : `Report ${max > 0 ? quantity : 0} missing`}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        {selected ? (
          <div className="space-y-3">
            {candidates.length > 1 ? (
              <fieldset className="space-y-1.5">
                <legend className="mb-1.5 text-sm font-semibold">
                  {vi ? 'Sản phẩm bị thiếu' : 'Missing product'}
                </legend>
                <div className="max-h-44 space-y-1.5 overflow-y-auto">
                  {candidates.map((row) => (
                    <label
                      key={row.key}
                      className={cn(
                        'flex cursor-pointer items-center gap-2.5 rounded-md border px-3 py-2',
                        row.key === selected.key
                          ? 'border-warning/40 bg-warning-soft'
                          : 'border-line hover:bg-surface-alt',
                      )}
                    >
                      <Radio
                        name="missing-line"
                        checked={row.key === selected.key}
                        onChange={() => choose(row.key)}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-mono text-sm font-semibold">{row.sku}</span>
                        {row.groupLabel ? (
                          <span className="block text-xs text-ink-muted">
                            {vi ? 'Nhóm' : 'Group'} {row.groupLabel}
                          </span>
                        ) : null}
                      </span>
                      <span className="shrink-0 text-xs text-ink-muted">
                        {vi ? 'còn cần' : 'needed'} {stillNeeded(row)}
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>
            ) : null}

            <div className="rounded-md border border-line bg-surface-alt p-3">
              <p className="break-all font-mono text-base font-bold">{selected.sku}</p>
              {selected.binCode ? (
                <p className="mt-1 flex items-center gap-1.5 text-xs text-ink-muted">
                  <MapPin className="h-3.5 w-3.5" />
                  <span className="font-mono">{selected.binCode}</span>
                  {selected.groupLabel ? <span>· {vi ? 'Nhóm' : 'Group'} {selected.groupLabel}</span> : null}
                </p>
              ) : null}
              <dl className="mt-3 grid grid-cols-3 gap-2 text-center">
                {[
                  { label: vi ? 'Đơn đặt' : 'Ordered', value: selected.ordered, strong: false },
                  { label: vi ? 'Đã lấy' : 'Picked', value: selected.picked, strong: false },
                  { label: vi ? 'Còn cần' : 'Still needed', value: max, strong: true },
                ].map((stat) => (
                  <div key={stat.label} className="rounded-lg bg-surface px-2 py-1.5">
                    <dt className="text-xs text-ink-muted">{stat.label}</dt>
                    <dd className={cn('font-mono text-lg font-bold', stat.strong && 'text-warning')}>
                      {stat.value}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>

            <div>
              <label htmlFor="missing-qty" className="block text-sm font-semibold">
                {vi ? 'Số lượng không lấy được' : 'Quantity you cannot pick'}
              </label>
              <div className="mt-1.5 flex flex-wrap items-center gap-2">
                <Button
                  variant="secondary"
                  size="lg"
                  iconOnly
                  onClick={() => setTyped(quantity - 1)}
                  disabled={busy || quantity <= 1}
                  aria-label={vi ? 'Giảm số lượng' : 'Decrease'}
                >
                  <Minus />
                </Button>
                <Input
                  id="missing-qty"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={max}
                  value={quantity}
                  onChange={(e) => setTyped(Math.trunc(Number(e.target.value)) || 1)}
                  controlSize="lg"
                  className="w-24 text-center font-mono text-xl font-bold [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none"
                />
                <Button
                  variant="secondary"
                  size="lg"
                  iconOnly
                  onClick={() => setTyped(quantity + 1)}
                  disabled={busy || quantity >= max}
                  aria-label={vi ? 'Tăng số lượng' : 'Increase'}
                >
                  <Plus />
                </Button>
                <span className="text-sm text-ink-muted">
                  / {max} {vi ? 'còn cần' : 'needed'}
                </span>
              </div>
            </div>

            <div>
              <label htmlFor="missing-note" className="block text-sm font-semibold">
                {vi ? 'Ghi chú' : 'Note'}{' '}
                <span className="font-normal text-ink-muted">{vi ? '(không bắt buộc)' : '(optional)'}</span>
              </label>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {QUICK_NOTES.map((item) => {
                  const text = vi ? item.vi : item.en
                  return (
                    <Button
                      key={item.en}
                      variant="secondary"
                      size="sm"
                      onClick={() => setNote(note === text ? '' : text)}
                      aria-pressed={note === text}
                      className={cn(note === text && 'border-primary bg-primary-soft text-primary')}
                    >
                      {text}
                    </Button>
                  )
                })}
              </div>
              <Textarea
                id="missing-note"
                value={note}
                maxLength={NOTE_MAX}
                onChange={(e) => setNote(e.target.value)}
                rows={2}
                placeholder={vi ? 'Mô tả thêm nếu cần' : 'Add details if needed'}
                className="mt-2"
              />
              <p className="mt-0.5 text-right text-xs text-ink-subtle">
                {note.length}/{NOTE_MAX}
              </p>
            </div>

            <div className="rounded-md border border-warning/40 bg-warning-soft px-3 py-2.5 text-xs text-warning">
              <p className="font-semibold">{vi ? 'Sau khi gửi' : 'After sending'}</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-4">
                <li>
                  {vi
                    ? 'Cả nhóm tạm dừng lấy hàng, chuyển sang «Thiếu hàng — cần duyệt».'
                    : 'The whole group pauses and moves to partial review.'}
                </li>
                <li>
                  {vi
                    ? 'Chủ shop và nhân viên đóng gói nhận thông báo.'
                    : 'Store Owner and Packaging Staff are notified.'}
                </li>
                <li>
                  {vi
                    ? 'Nhân viên đóng gói hoặc Admin chọn giao phần có sẵn hoặc cho lấy lại. Bạn không tự quyết định.'
                    : 'Packaging Staff or Admin decides to ship short or pick again.'}
                </li>
                {candidates.length > 1 ? (
                  <li>
                    {vi
                      ? 'Mỗi lần chỉ báo được 1 sản phẩm. Nếu còn sản phẩm khác bị thiếu, hãy ghi vào ghi chú.'
                      : 'Only one product per report. List other missing items in the note.'}
                  </li>
                ) : null}
              </ul>
            </div>
          </div>
        ) : (
          <p className="text-sm text-ink-muted">
            {vi ? 'Đã lấy đủ mọi sản phẩm, không còn gì để báo thiếu.' : 'Everything is picked.'}
          </p>
        )}

        {error ? <Alert tone="danger">{error}</Alert> : null}
      </div>
    </Modal>
  )
}
