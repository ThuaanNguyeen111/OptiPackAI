import { useState } from 'react'
import { MapPin, Minus, PackageX, Plus } from 'lucide-react'
import { Alert } from '../ui/Alert'
import { Button } from '../ui/Button'
import { Checkbox } from '../ui/Choice'
import { Textarea } from '../ui/Input'
import { Modal } from '../ui/Modal'
import { SealPhotoPicker } from '../packing/SealPhotoPicker'
import { cn } from '../../lib/cn'

/** BE cắt ghi chú ở 500 ký tự (order-group-picking.service.ts → reportDamaged). */
const NOTE_MAX = 500

const QUICK_NOTES = [
  { vi: 'Rách, thủng', en: 'Torn or punctured' },
  { vi: 'Ẩm mốc, ố bẩn', en: 'Damp, mouldy or stained' },
  { vi: 'Móp méo, biến dạng', en: 'Dented or deformed' },
  { vi: 'Lỗi từ nhà sản xuất', en: 'Manufacturing defect' },
]

/** Một dòng SKU trong danh sách lấy hàng — món hỏng thuộc một trong các dòng này. */
export type DamagedCandidate = {
  key: string
  groupId: string
  /** Mã nhóm rút gọn — chỉ truyền khi đang lấy chung nhiều nhóm. */
  groupLabel?: string
  sku: string
  binCode: string | null
  binLocationId: string | null
  ordered: number
  picked: number
}

export type DamagedLine = {
  candidate: DamagedCandidate
  quantity: number
  /** true = món hỏng đã quét; false = còn trên kệ (chưa quét). */
  alreadyScanned: boolean
  /** Ảnh tình trạng của riêng sản phẩm này (bắt buộc 1–3 ảnh). */
  photoUrls: string[]
}

export type DamagedSubmit = {
  lines: DamagedLine[]
  note: string
}

type Props = {
  vi: boolean
  candidates: DamagedCandidate[]
  initialKey: string
  busy: boolean
  canSubmit: boolean
  error: string | null
  /** Có nhóm đã lấy xong trong danh sách: báo hỏng sẽ đưa nhóm đó quay lại bước lấy hàng. */
  returnsToPicking: boolean
  onClose: () => void
  onSubmit: (input: DamagedSubmit) => void
}

type RowChoice = { scanned: boolean | null; typed: number | null }

/** Giới hạn từng dòng: số món đã quét, hoặc số còn cần lấy khi món hỏng còn trên kệ. */
function rowRules(row: DamagedCandidate, choice: RowChoice | undefined) {
  const stillNeeded = Math.max(0, row.ordered - row.picked)
  const canScanned = row.picked > 0
  const canShelf = stillNeeded > 0
  const wanted = choice?.scanned ?? (!canShelf && canScanned)
  const scanned = wanted ? canScanned : canShelf ? false : wanted
  const max = scanned ? row.picked : Math.max(1, stillNeeded)
  const quantity = Math.min(max, Math.max(1, choice?.typed ?? 1))
  return { canScanned, canShelf, scanned, max, quantity, usable: canScanned || canShelf }
}

/**
 * Chỉ mount khi mở: state đặt lại mỗi lần mở, giữ nguyên khi gửi lỗi.
 * Chọn được nhiều sản phẩm; mỗi sản phẩm có số lượng và vị trí (trên kệ / đã quét) riêng.
 * Món hỏng bị bỏ hẳn, nhân viên lấy món mới thay: mỗi món hỏng tốn 2 trong kho.
 */
export function ReportDamagedDialog({
  vi,
  candidates,
  initialKey,
  busy,
  canSubmit,
  error,
  returnsToPicking,
  onClose,
  onSubmit,
}: Props) {
  const [selected, setSelected] = useState<string[]>(() => (candidates.some((row) => row.key === initialKey) ? [initialKey] : []))
  const [choices, setChoices] = useState<Record<string, RowChoice>>({})
  const [note, setNote] = useState('')
  /** Ảnh theo từng sản phẩm đã chọn: mỗi sản phẩm hỏng phải có ảnh riêng. */
  const [photos, setPhotos] = useState<Record<string, string[]>>({})
  const [uploadingKeys, setUploadingKeys] = useState<string[]>([])
  const uploading = uploadingKeys.length > 0
  const setUploadingFor = (key: string, on: boolean) =>
    setUploadingKeys((prev) => (on ? (prev.includes(key) ? prev : [...prev, key]) : prev.filter((k) => k !== key)))
  const t = (a: string, b: string) => (vi ? a : b)

  const picked = candidates.filter((row) => selected.includes(row.key))
  const lines: DamagedLine[] = picked.map((candidate) => {
    const rules = rowRules(candidate, choices[candidate.key])
    return { candidate, quantity: rules.quantity, alreadyScanned: rules.scanned, photoUrls: photos[candidate.key] ?? [] }
  })
  const missingPhoto = lines.filter((line) => line.photoUrls.length === 0)
  const totalUnits = lines.reduce((sum, line) => sum + line.quantity, 0)
  const patch = (key: string, next: Partial<RowChoice>) =>
    setChoices((prev) => ({ ...prev, [key]: { ...(prev[key] ?? { scanned: null, typed: null }), ...next } }))
  const toggle = (key: string) =>
    setSelected((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]))

  return (
    <Modal
      open
      onClose={onClose}
      busy={busy}
      closeLabel={t('Đóng', 'Close')}
      icon={<PackageX className="text-danger" />}
      title={t('Báo hàng hỏng', 'Report damaged items')}
      description={t(
        'Món hỏng bị bỏ hẳn khỏi kho. Bạn lấy món mới thay — mỗi món hỏng trừ 2 trong kho (1 món hỏng + 1 món thay).',
        'Damaged items are written off. Pick replacements — each damaged item costs 2 from stock (1 damaged + 1 replacement).',
      )}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            {t('Hủy', 'Cancel')}
          </Button>
          <Button
            variant="danger"
            onClick={() => onSubmit({ lines, note })}
            disabled={!canSubmit || lines.length === 0 || uploading || missingPhoto.length > 0}
            loading={busy}
          >
            {busy
              ? t('Đang gửi…', 'Sending…')
              : lines.length === 0
                ? t('Chọn sản phẩm bị hỏng', 'Pick damaged products')
                : t(`Báo hỏng ${String(lines.length)} sản phẩm · ${String(totalUnits)} món`, `Report ${String(lines.length)} products · ${String(totalUnits)} items`)}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <fieldset>
          <legend className="mb-1.5 flex w-full items-baseline justify-between gap-2 text-sm font-semibold">
            <span>{t('Sản phẩm bị hỏng', 'Damaged products')}</span>
            <span className="text-xs font-normal text-ink-muted">
              {t(`Đã chọn ${String(lines.length)}/${String(candidates.length)}`, `${String(lines.length)}/${String(candidates.length)} selected`)}
            </span>
          </legend>
          <ul className="max-h-[22rem] space-y-1.5 overflow-y-auto pr-0.5">
            {candidates.map((row) => {
              const on = selected.includes(row.key)
              const rules = rowRules(row, choices[row.key])
              return (
                <li key={row.key} className={cn('rounded-md border', on ? 'border-danger/40 bg-danger-soft' : 'border-line')}>
                  <label className={cn('flex items-center gap-2.5 px-3 py-2', rules.usable ? 'cursor-pointer' : 'cursor-not-allowed opacity-50')}>
                    <Checkbox checked={on} disabled={!rules.usable || busy} onChange={() => toggle(row.key)} />
                    <span className="min-w-0 flex-1">
                      <span className="block break-all font-mono text-sm font-semibold">{row.sku}</span>
                      <span className="flex flex-wrap items-center gap-x-2 text-xs text-ink-muted">
                        {row.groupLabel ? (
                          <span>
                            {t('Nhóm', 'Group')} {row.groupLabel}
                          </span>
                        ) : null}
                        {row.binCode ? (
                          <span className="inline-flex items-center gap-1">
                            <MapPin className="size-3" aria-hidden />
                            <span className="font-mono">{row.binCode}</span>
                          </span>
                        ) : null}
                      </span>
                    </span>
                    <span className="shrink-0 text-xs text-ink-muted">
                      {t('đã lấy', 'picked')} {row.picked}/{row.ordered}
                    </span>
                  </label>

                  {on ? (
                    <div className="space-y-2 border-t border-danger/20 px-3 py-2.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-medium text-ink-muted">{t('Món hỏng', 'Item is')}</span>
                        {[
                          { scanned: false, enabled: rules.canShelf, label: t('Còn trên kệ', 'On the shelf'), hint: t('Chưa quét: trừ 1 xuất hủy ngay, món thay trừ khi quét.', 'Not scanned: written off now, the replacement is deducted when scanned.') },
                          { scanned: true, enabled: rules.canScanned, label: t('Đã quét', 'Scanned'), hint: t('Đã quét: bỏ khỏi số đã lấy, không cộng lại kệ; món thay trừ khi quét.', 'Scanned: removed from the picked count, not returned to the shelf; the replacement is deducted when scanned.') },
                        ].map((option) => (
                          <Button
                            key={String(option.scanned)}
                            variant="secondary"
                            size="sm"
                            aria-pressed={rules.scanned === option.scanned}
                            disabled={!option.enabled || busy}
                            title={option.hint}
                            onClick={() => patch(row.key, { scanned: option.scanned, typed: null })}
                            className={cn(rules.scanned === option.scanned && 'border-danger bg-surface text-danger')}
                          >
                            {option.label}
                          </Button>
                        ))}
                        <span className="ml-auto flex items-center gap-1.5">
                          <Button
                            variant="secondary"
                            size="sm"
                            iconOnly
                            onClick={() => patch(row.key, { typed: rules.quantity - 1 })}
                            disabled={busy || rules.quantity <= 1}
                            aria-label={`${t('Giảm số lượng', 'Decrease')} ${row.sku}`}
                          >
                            <Minus />
                          </Button>
                          <span className="min-w-16 text-center font-mono text-base font-bold" aria-live="polite">
                            {rules.quantity}
                            <span className="text-xs font-normal text-ink-muted"> / {rules.max}</span>
                          </span>
                          <Button
                            variant="secondary"
                            size="sm"
                            iconOnly
                            onClick={() => patch(row.key, { typed: rules.quantity + 1 })}
                            disabled={busy || rules.quantity >= rules.max}
                            aria-label={`${t('Tăng số lượng', 'Increase')} ${row.sku}`}
                          >
                            <Plus />
                          </Button>
                        </span>
                      </div>
                      <div>
                        <p className="text-xs font-medium text-ink-muted">
                          {t('Ảnh tình trạng sản phẩm này', 'Photos of this product')}{' '}
                          <span className="text-danger">{t('(bắt buộc, tối đa 3 ảnh)', '(required, up to 3)')}</span>
                        </p>
                        <SealPhotoPicker
                          value={photos[row.key] ?? []}
                          onChange={(urls) => setPhotos((prev) => ({ ...prev, [row.key]: urls }))}
                          required
                          vi={vi}
                          disabled={busy}
                          onBusyChange={(on) => setUploadingFor(row.key, on)}
                        />
                      </div>
                    </div>
                  ) : null}
                </li>
              )
            })}
          </ul>
          {lines.length > 0 && missingPhoto.length > 0 ? (
            <p role="status" className="mt-2 text-xs font-medium text-danger">
              {t(`Còn ${String(missingPhoto.length)} sản phẩm chưa có ảnh — mỗi sản phẩm hỏng cần ảnh riêng.`, `${String(missingPhoto.length)} product(s) still need a photo — each damaged product needs its own.`)}
            </p>
          ) : null}
        </fieldset>

        <div>
          <label htmlFor="damaged-note" className="block text-sm font-semibold">
            {t('Ghi chú', 'Note')} <span className="font-normal text-ink-muted">{t('(không bắt buộc, áp cho cả lần báo)', '(optional, applies to the whole report)')}</span>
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
            id="damaged-note"
            value={note}
            maxLength={NOTE_MAX}
            onChange={(e) => setNote(e.target.value)}
            rows={2}
            placeholder={t('Mô tả thêm nếu cần', 'Add details if needed')}
            className="mt-2"
          />
          <p className="mt-0.5 text-right text-xs text-ink-subtle">
            {note.length}/{NOTE_MAX}
          </p>
        </div>

        <Alert tone="warning" title={t('Sau khi gửi', 'After sending')}>
          <ul className="list-disc space-y-0.5 pl-4">
            <li>{t('Admin và Chủ cửa hàng nhận thông báo kèm mã đơn.', 'Admins and the Store Owner are notified with the order code.')}</li>
            <li>
              {returnsToPicking
                ? t('Nhóm đã lấy xong sẽ quay lại bước «Đang lấy hàng» để đổi món.', 'A group that was already picked returns to picking so you can replace the items.')
                : t('Nhóm vẫn ở bước lấy hàng — quét món mới thay vào.', 'The group stays in picking — scan the replacements.')}
            </li>
            <li>{t('Nếu kệ không còn món thay, dừng món này — khi có hàng, tải lại rồi quét tiếp.', 'If the shelf has no replacement, stop this SKU — restock, then refresh and scan again.')}</li>
          </ul>
        </Alert>

        {error ? (
          <p role="alert" className="text-sm font-medium text-danger">
            {error}
          </p>
        ) : null}
      </div>
    </Modal>
  )
}
