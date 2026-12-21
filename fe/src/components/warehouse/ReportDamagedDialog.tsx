import { useState } from 'react'
import { AlertTriangle, MapPin, Minus, PackageX, Plus } from 'lucide-react'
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
        'Món hỏng bị bỏ khỏi kho; lấy món mới thay vào.',
        'Damaged items are written off; pick replacements.',
      )}
      footer={
        <>
          {/* 21/12/2026 — tóm tắt ở chân hộp: mỗi món hỏng trừ 2 trong kho (1 món hỏng + 1 món thay). */}
          <span className="mr-auto self-center text-sm text-ink-muted">
            {lines.length === 0
              ? t('Chưa chọn sản phẩm', 'No product selected')
              : t(
                `${String(lines.length)} sản phẩm · ${String(totalUnits)} món · kho trừ ${String(totalUnits * 2)}`,
                `${String(lines.length)} products · ${String(totalUnits)} items · stock −${String(totalUnits * 2)}`,
              )}
          </span>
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
              : t('Gửi báo hỏng', 'Send report')}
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
          <ul className="max-h-[26rem] space-y-1.5 overflow-y-auto pr-0.5">
            {candidates.map((row) => {
              const on = selected.includes(row.key)
              const rules = rowRules(row, choices[row.key])
              const rowPhotos = photos[row.key] ?? []
              return (
                <li key={row.key} className={cn('rounded-lg border', on ? 'border-danger/50 bg-surface shadow-sm' : 'border-line')}>
                  <label
                    className={cn(
                      'flex items-center gap-2.5 px-3 py-2',
                      on && 'rounded-t-lg bg-danger-soft',
                      rules.usable ? 'cursor-pointer' : 'cursor-not-allowed opacity-50',
                    )}
                  >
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
                    // 21/12/2026 — 3 bước rõ ràng (Thuận chọn): ① ở đâu ② bao nhiêu ③ ảnh; lỗi thiếu ảnh báo ngay trong thẻ.
                    <ol className="divide-y divide-line border-t border-danger/20">
                      <li className="space-y-1.5 px-3 py-2.5">
                        <p className="text-sm font-medium">
                          <span className="mr-1.5 text-danger">①</span>
                          {t('Món hỏng đang ở đâu?', 'Where is the damaged item?')}
                        </p>
                        <div className="grid grid-cols-2 gap-2">
                          {[
                            { scanned: false, enabled: rules.canShelf, label: t('Còn trên kệ', 'On the shelf'), sub: t('chưa quét', 'not scanned') },
                            { scanned: true, enabled: rules.canScanned, label: t('Đã quét vào khay', 'Already scanned'), sub: t('đã tính vào số đã lấy', 'counted as picked') },
                          ].map((option) => {
                            const active = rules.scanned === option.scanned
                            return (
                              <Button
                                key={String(option.scanned)}
                                variant="secondary"
                                aria-label={option.label}
                                aria-pressed={active}
                                disabled={!option.enabled || busy}
                                onClick={() => patch(row.key, { scanned: option.scanned, typed: null })}
                                className={cn(
                                  'h-auto flex-col items-start gap-0 px-3 py-2 text-left',
                                  active && 'border-danger bg-danger-soft text-danger',
                                )}
                              >
                                <span className={cn('block text-sm', active && 'font-semibold')}>{option.label}</span>
                                <span className={cn('block text-xs font-normal', active ? 'text-danger/80' : 'text-ink-muted')}>{option.sub}</span>
                              </Button>
                            )
                          })}
                        </div>
                        <p className="text-xs text-ink-muted">
                          {rules.scanned
                            ? t('Bỏ khỏi số đã lấy, không cộng lại kệ. Quét món mới thay vào.', 'Removed from the picked count, not returned to the shelf. Scan a replacement.')
                            : t('Trừ 1 món hỏng khỏi kho ngay. Món thay trừ khi quét.', 'Written off now. The replacement is deducted when scanned.')}
                        </p>
                      </li>
                      <li className="flex items-center justify-between gap-3 px-3 py-2.5">
                        <p className="text-sm font-medium">
                          <span className="mr-1.5 text-danger">②</span>
                          {t('Số món hỏng', 'Damaged quantity')}
                        </p>
                        <span className="flex items-center gap-1.5">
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
                      </li>
                      <li className="px-3 py-2.5">
                        <p className="text-sm font-medium">
                          <span className="mr-1.5 text-danger">③</span>
                          {t('Ảnh tình trạng', 'Condition photos')}{' '}
                          <span className="text-xs font-normal text-ink-muted">{t('(bắt buộc, tối đa 3)', '(required, up to 3)')}</span>
                        </p>
                        <SealPhotoPicker
                          value={rowPhotos}
                          onChange={(urls) => setPhotos((prev) => ({ ...prev, [row.key]: urls }))}
                          required
                          addMenu
                          vi={vi}
                          disabled={busy}
                          phoneLabel={`${t('Hàng hỏng', 'Damaged')} ${row.sku}`}
                          onBusyChange={(on) => setUploadingFor(row.key, on)}
                        />
                        {rowPhotos.length === 0 ? (
                          <p role="status" className="mt-1.5 inline-flex items-center gap-1 text-xs font-medium text-warning">
                            <AlertTriangle className="size-3.5" aria-hidden />
                            {t('Cần ít nhất 1 ảnh', 'At least 1 photo required')}
                          </p>
                        ) : null}
                      </li>
                    </ol>
                  ) : null}
                </li>
              )
            })}
          </ul>
        </fieldset>

        <div>
          <label htmlFor="damaged-note" className="block text-sm font-semibold">
            {t('Ghi chú', 'Note')} <span className="font-normal text-ink-muted">{t('(không bắt buộc)', '(optional)')}</span>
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

        <p className="rounded-md bg-surface-alt px-3 py-2 text-xs text-ink-muted">
          {returnsToPicking
            ? t('Gửi xong: Admin và Chủ cửa hàng được báo; nhóm đã lấy xong quay lại bước lấy hàng để quét món thay.', 'After sending: Admins and the Store Owner are notified; the picked group returns to picking to scan replacements.')
            : t('Gửi xong: Admin và Chủ cửa hàng được báo; nhóm vẫn ở bước lấy hàng — quét món thay vào. Kệ hết món thay thì dừng món này.', 'After sending: Admins and the Store Owner are notified; keep picking and scan the replacements. If the shelf has none, stop this SKU.')}
        </p>

        {error ? (
          <p role="alert" className="text-sm font-medium text-danger">
            {error}
          </p>
        ) : null}
      </div>
    </Modal>
  )
}
