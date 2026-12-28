import { useEffect, useRef, useState, type DragEvent, type ReactNode } from 'react'
import { AlertTriangle, Camera, Check, CheckCircle2, Images, Plus, RefreshCw, ScanText } from 'lucide-react'
import { Alert } from '../ui/Alert'
import { Button } from '../ui/Button'
import { CountInput } from '../ui/Input'
import { RemovablePhoto } from '../ui/RemovablePhoto'
import { Select } from '../ui/Select'
import { Spinner } from '../ui/Spinner'
import { CameraCapture } from '../proof/CameraCapture'
import { CAMERA_BUTTON_CLASS, PICK_BUTTON_CLASS, canUseCamera } from '../proof/camera'
import { cloudinaryThumb } from '../../lib/cloudinary-thumb'
import { listReceiptPhotos, scanReceipt, uploadReceiptPhotos, type StoredReceiptPhoto } from '../../api/receipt-evidence.api'
import { MAX_PROOF_PHOTOS } from '../../api/proof-photos.api'
import { ApiError, formatApiError, getApiErrorCode, getApiErrorDetailString, isUncertainWrite } from '../../lib/api'
import { cn } from '../../lib/cn'
import {
  EMPTY_RECEIPT_EVIDENCE,
  guessLine,
  MAX_LIBRARY_PICK,
  MAX_PHOTOS,
  sameReading,
  selectedLine,
  type ReceiptEvidenceState,
} from './receipt-evidence'
import { extraDocumentCount, MAX_RECEIPT_DRAFTS, primaryDocumentNo } from './receipt-form'
import { MISMATCH_REASONS } from '../../lib/reason-codes'
import { ReasonField } from '../ui/ReasonField'

/**
 * 16/11/2026 — một khối theo đúng thứ tự làm việc: ảnh phiếu → AI đọc → chọn dòng →
 * nhập số đếm thật → so với phiếu → lý do nếu lệch. Ô số lượng nằm trong panel để
 * số đếm luôn đứng cạnh số trên phiếu.
 */
const OCR_UNAVAILABLE = 'WH_RECEIPT_OCR_UNAVAILABLE'

/** Câu báo riêng cho từng kiểu lỗi đọc phiếu. */
function ocrErrorText(err: unknown, vi: boolean): string {
  const code = getApiErrorCode(err)
  if (code === 'WH_RECEIPT_OCR_NOT_A_SLIP') {
    return vi ? 'Ảnh không giống phiếu giao hàng' : 'This does not look like a delivery slip'
  }
  if (code === 'WH_RECEIPT_OCR_MIXED_SLIPS') {
    return vi ? 'Các ảnh thuộc phiếu khác nhau — mỗi phiếu chọn ảnh một lần' : 'These photos are different slips — add one slip at a time'
  }
  if (code === OCR_UNAVAILABLE) {
    return vi ? 'Chưa cấu hình AI đọc phiếu' : 'Slip reading is not set up'
  }
  if (code === 'WH_RECEIPT_PHOTO_REUSED') {
    return vi ? 'Ảnh này đã nhập kho rồi' : 'This photo was already used'
  }
  if (code === 'WH_RECEIPT_DOCUMENT_REUSED') {
    return formatApiError(err)
  }
  if (isUncertainWrite(err)) {
    return vi ? 'Chưa đọc được phiếu' : 'Could not read the slip'
  }
  return formatApiError(err)
}

function isReuseError(code: string | null | undefined): boolean {
  return code === 'WH_RECEIPT_PHOTO_REUSED' || code === 'WH_RECEIPT_DOCUMENT_REUSED'
}

function ocrErrorHint(
  value: ReceiptEvidenceState,
  photosOnly: boolean,
  vi: boolean,
): string | null {
  const t = (a: string, b: string) => (vi ? a : b)
  if (value.ocrErrorCode === 'WH_RECEIPT_OCR_NOT_A_SLIP') {
    return t('Chụp lại cho rõ mặt chữ, hoặc chọn ảnh khác.', 'Retake a clearer photo, or pick another.')
  }
  if (value.ocrErrorCode === OCR_UNAVAILABLE) {
    return t('Nhờ Admin nhập API key ở Cài đặt đóng gói & AI, rồi bấm Quét lại.', 'Ask an Admin to add an API key in Packaging & AI settings, then retry.')
  }
  if (value.ocrErrorCode === 'WH_RECEIPT_PHOTO_REUSED') {
    return t('Bỏ ảnh này. Chụp tờ phiếu của lần nhập này.', 'Remove it and photograph this delivery’s slip.')
  }
  if (value.ocrErrorCode === 'WH_RECEIPT_DOCUMENT_REUSED') {
    return t('Mỗi tờ phiếu chỉ nhập một lần. Chọn ảnh tờ khác.', 'Each supplier slip can be received once. Pick a different slip.')
  }
  if (value.ocrAttemptId) {
    return photosOnly
      ? t('Vẫn lưu được; phiếu ghi chưa đối chiếu AI.', 'You can still save; the receipt is marked unverified.')
      : t('Vẫn tự đếm và lưu được.', 'You can still count and save.')
  }
  if (!photosOnly) return t('Vẫn tự đếm và lưu được.', 'You can still count and save.')
  return t('Ảnh vẫn giữ. Bấm Quét lại.', 'Photos are kept. Tap Retry.')
}

export function ReceiptEvidencePanel({
  vi,
  itemCodes,
  quantity,
  onQuantityChange,
  value,
  onChange,
  children,
  photosOnly = false,
  onQueue,
  queueRoom = 0,
  warehouseId,
  confirmRescan,
}: {
  vi: boolean
  /** Kho đang nhập: AI dò mã SKU và ô đang chứa theo kho này. */
  warehouseId?: string
  /** Mã của hàng đang nhập (SKU sàn, SKU nội bộ, mã vật tư) — để tự chọn dòng phiếu. */
  itemCodes: string[]
  /** Số đếm thực tế; 0 = chưa nhập. */
  quantity: number
  /** Nhân viên gõ số, hoặc AI vừa đọc xong / đổi dòng phiếu thì điền sẵn số trên phiếu. */
  onQuantityChange: (quantity: number) => void
  value: ReceiptEvidenceState
  onChange: (next: ReceiptEvidenceState) => void
  /** Ô bổ sung thuộc về phiếu (VD lý do khớp một phần). */
  children?: ReactNode
  /** Phiếu nhiều dòng: khung này chỉ lo ảnh + AI đọc, đối chiếu làm ở từng dòng. */
  photosOnly?: boolean
  /** Nhiều ảnh = nhiều tờ phiếu (NCC / số phiếu khác), không phải nhiều mặt cùng một tờ. */
  onQueue?: (items: ReceiptEvidenceState[]) => void
  /** Số phiếu nữa còn thêm được trên màn (kể cả phiếu đang mở nếu chưa có ảnh). */
  queueRoom?: number
  /** Hỏi trước khi quét lại (kết quả mới thay số đang có); false = thôi không quét. */
  confirmRescan?: () => Promise<boolean>
}) {
  const fileRef = useRef<HTMLInputElement>(null)
  /** replace = đổi ảnh phiếu đang mở; queue = thêm tờ phiếu khác. */
  const pickMode = useRef<'replace' | 'queue'>('replace')
  const [busy, setBusy] = useState<'upload' | 'scan' | null>(null)
  const [uploadError, setUploadError] = useState<string | null>(null)
  const [dragging, setDragging] = useState(false)
  /** Kết quả lần quét lại gần nhất, gắn với `scanId` để đổi phiếu là hết hiện. */
  const [rescanned, setRescanned] = useState<{ scanId: string; same: boolean } | null>(null)
  const [libraryOpen, setLibraryOpen] = useState(false)
  /** (13/11/2026) Ảnh chụp bằng webcam, gom tới khi bấm "Dùng ảnh" rồi mới tải + đọc phiếu. */
  const [cameraOpen, setCameraOpen] = useState(false)
  const [shots, setShots] = useState<File[]>([])
  const line = selectedLine(value)
  const diff = line && quantity > 0 ? quantity - line.quantity : 0
  const t = (a: string, b: string) => (vi ? a : b)

  async function readUrls(urls: string[]): Promise<ReceiptEvidenceState> {
    const base = { ...EMPTY_RECEIPT_EVIDENCE, photoUrls: urls }
    try {
      const scan = await scanReceipt(urls, warehouseId)
      return { ...base, scan, ocrLineIndex: guessLine(scan, itemCodes), ocrError: null, ocrErrorCode: null, pending: false }
    } catch (err: unknown) {
      const attempt = err instanceof ApiError ? getApiErrorDetailString(err, 'ocrAttemptId') : null
      return {
        ...base,
        scan: null,
        ocrLineIndex: null,
        ocrError: ocrErrorText(err, vi),
        ocrErrorCode: getApiErrorCode(err) ?? null,
        ocrAttemptId: attempt,
        pending: false,
      }
    }
  }

  async function read(photoUrls: string[], base: ReceiptEvidenceState) {
    setBusy('scan')
    onChange({ ...base, photoUrls, pending: true })
    try {
      onChange(await readUrls(photoUrls))
    } finally {
      setBusy(null)
    }
  }

  /** AI đọc xong nhưng sai: đọc lại đúng ảnh này. Lần này lỗi thì giữ kết quả cũ. */
  async function rescan() {
    const old = value.scan
    if (!old || busy !== null) return
    if (confirmRescan && !(await confirmRescan())) return
    setUploadError(null)
    setBusy('scan')
    onChange({ ...value, pending: true })
    const next = await readUrls(value.photoUrls)
    if (next.scan) {
      setRescanned({ scanId: next.scan.scanId, same: sameReading(old, next.scan) })
      onChange(next)
    } else {
      setUploadError(t(`${next.ocrError ?? 'Chưa đọc được phiếu'}. Vẫn giữ kết quả lần trước.`, `${next.ocrError ?? 'Could not read the slip'}. The previous result is kept.`))
      onChange({ ...value, pending: false })
    }
    setBusy(null)
  }

  async function pick(files: FileList | File[] | null, mode: 'replace' | 'queue' = pickMode.current) {
    if (!files || files.length === 0) return
    const images = Array.from(files).filter((f) => f.type.startsWith('image/') || f.type === 'application/pdf' || /\.(heic|heif)$/i.test(f.name))
    if (images.length === 0) {
      setUploadError(t('Chỉ nhận ảnh (JPG, PNG, WebP, HEIC) hoặc file PDF.', 'Images (JPG, PNG, WebP, HEIC) or PDF only.'))
      return
    }
    const canQueue = Boolean(onQueue) && (mode === 'queue' || (mode === 'replace' && value.photoUrls.length === 0 && images.length > 1))
    const room = canQueue ? Math.max(1, queueRoom || MAX_RECEIPT_DRAFTS) : MAX_PHOTOS
    const chosen = images.slice(0, room)
    setUploadError(
      images.length > room
        ? t(`Tối đa ${room} phiếu một lúc. Ảnh sau không dùng.`, `At most ${room} slips at once. Extra files were skipped.`)
        : null,
    )
    setBusy('upload')
    if (!canQueue) onChange({ ...value, pending: true })
    try {
      const uploaded: string[] = []
      for (let i = 0; i < chosen.length; i += MAX_PROOF_PHOTOS) {
        uploaded.push(...(await uploadReceiptPhotos(chosen.slice(i, i + MAX_PROOF_PHOTOS))))
      }
      if (canQueue && onQueue && uploaded.length > 0) {
        setBusy('scan')
        const results: ReceiptEvidenceState[] = []
        for (const url of uploaded) results.push(await readUrls([url]))
        onQueue(results)
        setBusy(null)
        return
      }
      const photoUrls = uploaded.slice(0, MAX_PHOTOS)
      await read(photoUrls, { ...EMPTY_RECEIPT_EVIDENCE, photoUrls })
    } catch (err: unknown) {
      setUploadError(formatApiError(err))
      onChange({ ...value, pending: false })
      setBusy(null)
    } finally {
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  function openFiles(mode: 'replace' | 'queue') {
    pickMode.current = mode
    fileRef.current?.click()
  }

  function openCamera(mode: 'replace' | 'queue') {
    pickMode.current = mode
    setShots([])
    setCameraOpen(true)
  }

  function addSlip() {
    if (queueRoom <= 0) return
    if (canUseCamera()) openCamera('queue')
    else openFiles('queue')
  }

  /** Bỏ riêng 1 ảnh: còn ảnh thì AI đọc lại trên các ảnh còn lại, hết ảnh thì về trạng thái trống. */
  function removePhoto(index: number) {
    const rest = value.photoUrls.filter((_, j) => j !== index)
    setUploadError(null)
    if (rest.length === 0) {
      onChange(EMPTY_RECEIPT_EVIDENCE)
      return
    }
    void read(rest, { ...EMPTY_RECEIPT_EVIDENCE, photoUrls: rest })
  }

  function onDrop(e: DragEvent<HTMLButtonElement>) {
    e.preventDefault()
    setDragging(false)
    if (busy === null) void pick(e.dataTransfer.files, value.photoUrls.length === 0 && onQueue ? 'queue' : 'replace')
  }

  const hasPhotos = value.photoUrls.length > 0

  return (
    <section className="space-y-3 rounded-lg border border-line bg-surface p-3" aria-label={t('Phiếu nhà cung cấp', 'Supplier slip')}>
      <div>
        <h3 className="text-xs font-semibold text-ink">{t('Phiếu nhà cung cấp', 'Supplier slip')}</h3>
        <p className="text-xs text-ink-muted">
          {t('Một ảnh một tờ. Khác nhà cung cấp thì thành phiếu khác.', 'One photo is one slip. A different supplier becomes another receipt.')}
        </p>
      </div>

      <input
        ref={fileRef}
        type="file"
        accept="image/*,application/pdf,.heic,.heif"
        multiple
        className="hidden"
        onChange={(e) => void pick(e.target.files)}
      />

      {hasPhotos ? (
        <div className="space-y-2">
          {value.photoUrls[0] ? (
            <RemovablePhoto
              src={thumbUrl(value.photoUrls[0])}
              href={value.photoUrls[0]}
              alt={t('Ảnh phiếu nhà cung cấp', 'Supplier slip photo')}
              imgClassName="aspect-[3/4] w-full max-w-[9.5rem] rounded-md bg-surface-alt object-cover object-top"
              disabled={busy !== null}
              removeLabel={t('Bỏ ảnh phiếu', 'Remove slip photo')}
              onRemove={() => removePhoto(0)}
            />
          ) : null}
          <div className="flex flex-wrap gap-x-3 gap-y-1">
            {canUseCamera() ? (
              <Button variant="ghost" size="sm" disabled={busy !== null} onClick={() => openCamera('replace')}>
                {t('Chụp lại', 'Retake')}
              </Button>
            ) : null}
            <Button
              variant="ghost"
              size="sm"
              loading={busy === 'upload'}
              disabled={busy !== null}
              onClick={() => openFiles('replace')}
            >
              {t('Từ máy', 'From files')}
            </Button>
            {onQueue && queueRoom > 0 ? (
              <Button variant="ghost" size="sm" disabled={busy !== null} onClick={addSlip} icon={<Plus />}>
                {t('Thêm phiếu khác', 'Add another slip')}
              </Button>
            ) : null}
          </div>
        </div>
      ) : (
        <Button
          variant="secondary"
          disabled={busy !== null}
          onClick={() => openFiles('replace')}
          onDragOver={(e) => {
            e.preventDefault()
            setDragging(true)
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
          className={cn(
            'h-auto w-full flex-col gap-1.5 border-dashed px-3 py-5 text-center whitespace-normal hover:border-primary [&_svg]:size-5',
            dragging && 'border-primary bg-primary-soft',
          )}
        >
          {busy === 'upload' ? <Spinner size="md" label="" className="text-primary" /> : <Camera className="text-primary" />}
          <span className="text-sm font-semibold text-ink">
            {busy === 'upload' ? t('Đang tải ảnh…', 'Uploading…') : t('Chọn ảnh hoặc PDF phiếu', 'Choose a slip photo or PDF')}
          </span>
          <span className="text-xs font-normal text-ink-muted">
            {t('Chọn nhiều ảnh một lúc: mỗi ảnh một phiếu, tab theo nhà cung cấp.', 'Pick several photos at once: each photo is a receipt, tabbed by supplier.')}
          </span>
        </Button>
      )}

      {libraryOpen ? (
        <StoredPhotoPicker
          vi={vi}
          onCancel={() => setLibraryOpen(false)}
          onPick={(photoUrls) => {
            setLibraryOpen(false)
            setUploadError(null)
            if (onQueue && photoUrls.length > 1) {
              setBusy('scan')
              void Promise.all(photoUrls.map((url) => readUrls([url]))).then((items) => {
                onQueue(items)
                setBusy(null)
              })
              return
            }
            const base = { ...EMPTY_RECEIPT_EVIDENCE, photoUrls: photoUrls.slice(0, MAX_PHOTOS) }
            void read(base.photoUrls, base)
          }}
          maxSelect={onQueue ? Math.min(MAX_LIBRARY_PICK, Math.max(1, queueRoom)) : MAX_PHOTOS}
        />
      ) : hasPhotos ? null : (
        <div className="flex flex-wrap gap-1.5">
          {canUseCamera() ? (
            <Button
              variant="secondary"
              size="sm"
              icon={<Camera />}
              disabled={busy !== null}
              onClick={() => {
                setLibraryOpen(false)
                openCamera('replace')
              }}
              className={cn('flex-auto whitespace-nowrap', CAMERA_BUTTON_CLASS)}
            >
              {t('Chụp phiếu', 'Take photo')}
            </Button>
          ) : null}
          <Button
            variant="secondary"
            size="sm"
            icon={<Images />}
            disabled={busy !== null}
            onClick={() => setLibraryOpen(true)}
            className={cn('flex-auto whitespace-nowrap', PICK_BUTTON_CLASS)}
          >
            {t('Ảnh 7 ngày qua', 'Last 7 days')}
          </Button>
        </div>
      )}

      {cameraOpen ? (
        <CameraCapture
          vi={vi}
          onCapture={(file) => {
            setCameraOpen(false)
            setShots([])
            void pick([file], pickMode.current)
          }}
          onClose={() => {
            setCameraOpen(false)
            if (shots.length > 0) void pick(shots, pickMode.current)
          }}
          hint={t('Chụp rõ cả tờ phiếu, gồm số phiếu và nhà cung cấp.', 'Capture the whole slip, including the number and supplier.')}
        />
      ) : null}

      {uploadError ? <Alert tone="warning">{uploadError}</Alert> : null}

      {busy === 'scan' ? (
        <p role="status" className="flex items-center gap-1.5 rounded-md bg-surface-alt px-2.5 py-2 text-xs text-ink-muted">
          <ScanText className="size-3.5 animate-pulse text-primary" />
          {t('AI đang đọc phiếu…', 'Reading the slip…')}
        </p>
      ) : null}

      {value.ocrError && busy === null ? (
        <Alert
          tone={isReuseError(value.ocrErrorCode) ? 'danger' : 'warning'}
          title={value.ocrError}
          actions={
            isReuseError(value.ocrErrorCode) ? undefined : (
              <Button variant="link" size="sm" icon={<RefreshCw />} onClick={() => void read(value.photoUrls, value)}>
                {t('Quét lại', 'Retry')}
              </Button>
            )
          }
        >
          {ocrErrorHint(value, photosOnly, vi)}
        </Alert>
      ) : null}

      {photosOnly && value.scan && busy === null ? (
        <p role="status" className="text-xs text-ink-muted">
          {t(
            `AI đọc ${value.scan.lines.length} dòng${value.scan.documentNo ? ` · ${primaryDocumentNo(value.scan.documentNo)}` : ''}${value.scan.supplier ? ` · ${value.scan.supplier}` : ''}${extraDocumentCount(value.scan.documentNo) > 1 ? ' · ảnh có nhiều số phiếu, chụp từng tờ rồi thêm phiếu' : ''}.`,
            `AI read ${value.scan.lines.length} line(s)${value.scan.documentNo ? ` · ${primaryDocumentNo(value.scan.documentNo)}` : ''}${value.scan.supplier ? ` · ${value.scan.supplier}` : ''}${extraDocumentCount(value.scan.documentNo) > 1 ? ' · several numbers in one photo; photograph each slip' : ''}.`,
          )}
        </p>
      ) : null}

      {value.scan && busy === null ? (
        <p className="flex flex-wrap items-center gap-x-1.5 text-xs text-ink-muted">
          {t('AI đọc sai?', 'Read wrong?')}
          <Button variant="link" size="sm" icon={<RefreshCw />} onClick={() => void rescan()}>
            {t('Quét lại', 'Scan again')}
          </Button>
        </p>
      ) : null}

      {rescanned && rescanned.scanId === value.scan?.scanId && busy === null ? (
        <p role="status" className="text-xs text-ink-muted">
          {rescanned.same
            ? t('Quét lại vẫn ra như lần trước. Nếu còn sai, chụp lại rõ hơn hoặc sửa tay.', 'The new scan gave the same result. If it is still wrong, retake a clearer photo or edit by hand.')
            : t('Đã thay bằng kết quả quét mới.', 'Replaced with the new scan.')}
        </p>
      ) : null}

      {!photosOnly && value.scan && busy === null ? (
        <Select
          label={t('Dòng trên phiếu ứng với hàng này', 'Slip line for this item')}
          hint={
            value.scan.lines.length === 0
              ? t('AI không đọc được dòng hàng nào — nhập số đếm tay.', 'No item lines were read — enter your count.')
              : value.ocrLineIndex === null
                ? t('Chưa khớp được mã hàng — chọn dòng để đối chiếu.', 'No code match — pick a line to check.')
                : undefined
          }
          value={value.ocrLineIndex === null ? '' : String(value.ocrLineIndex)}
          onChange={(next) => onChange({ ...value, ocrLineIndex: next === '' ? null : Number(next) })}
          options={[
            { value: '', label: t('— Không đối chiếu —', '— Do not check —') },
            // Nhập mù: chỉ hiện tên + mã hàng, không hiện số lượng trên phiếu.
            ...value.scan.lines.map((l) => ({
              value: String(l.index),
              label: `${l.index + 1}. ${l.text}${l.code ? ` (${l.code})` : ''}`,
            })),
          ]}
        />
      ) : null}

      {photosOnly ? null : (
        <>
      <CountInput
        label={t('Số lượng đếm thực tế', 'Counted quantity')}
        className="text-left"
        min={1}
        value={quantity > 0 ? quantity : ''}
        placeholder={t('Đếm hàng thật rồi nhập', 'Count the goods')}
        onChange={(e) => {
          const n = Math.floor(Number(e.target.value))
          onQuantityChange(Number.isFinite(n) && n > 0 ? n : 0)
        }}
      />

      {line && quantity > 0 && busy === null ? (
        <div
          className={cn(
            'grid grid-cols-3 gap-2 rounded-md px-3 py-2',
            diff === 0 ? 'bg-success-soft' : 'bg-danger-soft',
          )}
        >
          <div>
            <p className="text-xs text-ink-muted">{t('Phiếu ghi', 'On slip')}</p>
            <p className="text-base font-semibold text-ink tabular-nums">{line.quantity}</p>
          </div>
          <div>
            <p className="text-xs text-ink-muted">{t('Đếm được', 'Counted')}</p>
            <p className="text-base font-semibold text-ink tabular-nums">{quantity}</p>
          </div>
          <div>
            <p className="text-xs text-ink-muted">{t('Chênh lệch', 'Difference')}</p>
            <p
              className={cn(
                'flex items-center gap-1 text-base font-semibold tabular-nums',
                diff === 0 ? 'text-success' : 'text-danger',
              )}
            >
              {diff === 0 ? <CheckCircle2 className="h-4 w-4" /> : <AlertTriangle className="h-4 w-4" />}
              {diff === 0 ? t('Khớp', 'Match') : diff > 0 ? `+${diff}` : diff}
            </p>
          </div>
        </div>
      ) : null}

      {line && diff !== 0 && busy === null ? (
        <ReasonField
          vi={vi}
          label={t('Lý do lệch (bắt buộc)', 'Reason (required)')}
          hint={t('Phiếu sẽ gắn nhãn "Lệch phiếu" và báo chủ shop.', 'The receipt is flagged and the owner notified.')}
          options={MISMATCH_REASONS}
          value={value.mismatchReason}
          onChange={(mismatchReason) => onChange({ ...value, mismatchReason })}
        />
      ) : null}

        </>
      )}
      {children}
    </section>
  )
}

/** Ảnh nhỏ cắt sẵn trên Cloudinary (giữ phần đầu phiếu) để lưới tải nhanh. */
function thumbUrl(url: string): string {
  return cloudinaryThumb(url, 'c_fill,w_200,h_260,g_north')
}

function shortTime(iso: string | null, vi: boolean): string {
  if (!iso) return ''
  const d = new Date(iso)
  return Number.isNaN(d.getTime())
    ? ''
    : d.toLocaleString(vi ? 'vi-VN' : 'en-GB', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
}

/** 16/11/2026 — chọn lại ảnh phiếu đã tải lên trước đó (VD chụp bằng điện thoại, chọn trên máy tính). */
function StoredPhotoPicker({
  vi,
  onCancel,
  onPick,
  maxSelect = MAX_PHOTOS,
}: {
  vi: boolean
  onCancel: () => void
  onPick: (urls: string[]) => void
  maxSelect?: number
}) {
  const t = (a: string, b: string) => (vi ? a : b)
  const [photos, setPhotos] = useState<StoredReceiptPhoto[]>([])
  const [cursor, setCursor] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [selected, setSelected] = useState<string[]>([])

  async function load(next?: string) {
    setLoading(true)
    setError(null)
    try {
      const page = await listReceiptPhotos(next)
      setPhotos((prev) => (next ? [...prev, ...page.photos] : page.photos))
      setCursor(page.nextCursor)
    } catch (err: unknown) {
      setError(formatApiError(err))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    let alive = true
    listReceiptPhotos()
      .then((page) => {
        if (!alive) return
        setPhotos(page.photos)
        setCursor(page.nextCursor)
      })
      .catch((err: unknown) => {
        if (alive) setError(formatApiError(err))
      })
      .finally(() => {
        if (alive) setLoading(false)
      })
    return () => {
      alive = false
    }
  }, [])

  function toggle(url: string) {
    setSelected((cur) => (cur.includes(url) ? cur.filter((u) => u !== url) : cur.length >= maxSelect ? cur : [...cur, url]))
  }

  return (
    <div className="space-y-2 rounded-md border border-line bg-surface-alt p-2">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-semibold text-ink">{t('Ảnh phiếu đã tải lên', 'Uploaded slip photos')}</p>
        <span className="text-xs text-ink-muted tabular-nums">
          {t(`Đã chọn ${selected.length}/${maxSelect}`, `${selected.length}/${maxSelect} selected`)}
        </span>
      </div>

      {error ? (
        <Alert
          tone="danger"
          actions={
            <Button variant="secondary" size="sm" onClick={() => void load()}>
              {t('Thử lại', 'Retry')}
            </Button>
          }
        >
          {error}
        </Alert>
      ) : null}

      {!loading && !error && photos.length === 0 ? (
        <p className="py-4 text-center text-xs text-ink-muted">{t('Chưa có ảnh phiếu nào trên hệ thống.', 'No slip photos uploaded yet.')}</p>
      ) : null}

      {photos.length > 0 ? (
        <ul className="grid max-h-72 grid-cols-3 gap-2 overflow-y-auto pr-0.5">
          {photos.map((p, i) => {
            const order = selected.indexOf(p.url)
            const on = order >= 0
            return (
              <li key={p.url}>
                <Button
                  variant="secondary"
                  aria-pressed={on}
                  onClick={() => toggle(p.url)}
                  className={cn(
                    'relative flex h-auto w-full flex-col items-stretch gap-0 overflow-hidden p-0 text-left hover:border-primary',
                    on && 'border-primary ring-2 ring-primary',
                  )}
                >
                  <img
                    src={thumbUrl(p.url)}
                    alt={t(`Ảnh phiếu tải lúc ${shortTime(p.createdAt, vi) || i + 1}`, `Slip photo ${shortTime(p.createdAt, vi) || i + 1}`)}
                    loading="lazy"
                    className="aspect-[200/260] w-full bg-surface object-cover"
                  />
                  {on ? (
                    <span className="absolute top-1 right-1 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1 text-xs font-semibold text-on-primary tabular-nums">
                      {order + 1}
                    </span>
                  ) : null}
                  <span className="block truncate bg-surface px-1 py-0.5 text-xs text-ink-muted tabular-nums">
                    {shortTime(p.createdAt, vi)}
                  </span>
                </Button>
              </li>
            )
          })}
        </ul>
      ) : null}

      {loading ? (
        <p role="status" className="flex items-center justify-center gap-1.5 py-2 text-xs text-ink-muted">
          <Spinner label="" />
          {t('Đang tải danh sách ảnh…', 'Loading photos…')}
        </p>
      ) : cursor ? (
        <Button variant="link" size="sm" className="w-full" onClick={() => void load(cursor)}>
          {t('Xem thêm ảnh cũ hơn', 'Load older photos')}
        </Button>
      ) : null}

      <div className="flex justify-end gap-2 pt-1">
        <Button variant="ghost" size="sm" onClick={onCancel}>
          {t('Huỷ', 'Cancel')}
        </Button>
        <Button size="sm" icon={<Check />} disabled={selected.length === 0} onClick={() => onPick(selected)}>
          {selected.length > 0 ? t(`Dùng ${selected.length} ảnh`, `Use ${selected.length} photo(s)`) : t('Chọn ảnh', 'Select photos')}
        </Button>
      </div>
    </div>
  )
}
