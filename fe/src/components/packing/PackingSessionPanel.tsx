import { useEffect, useRef, useState, type ReactElement } from 'react'
import { Check, CheckCheck, Printer, Tag } from 'lucide-react'
import { ApiError, formatApiError, getApiErrorCode } from '../../lib/api'
import { useDraft } from '../../lib/draft-store'
import {
  changeParcelBoxInSession,
  finishPackingSession,
  getPackingBoxSources,
  markSlipsPrinted,
  groupLabelPath,
  parcelSlipPath,
  reviewParcel,
  confirmAllParcelItems,
  scanParcelItem,
  sealParcel,
  startPackingSession,
  unpackParcel,
  unscanParcelItem,
  unsealParcel,
} from '../../api/packing-plan.api'
import { openShippingDocument } from '../../api/shipping.api'
import { parcelSlipLines } from '../../lib/parcel-order-display'
import { Alert } from '../ui/Alert'
import { Button } from '../ui/Button'
import { GroupLabelReprint } from './PrintLabelCard'
import { Radio } from '../ui/Choice'
import { ConfirmDialog } from '../ui/ConfirmDialog'
import { Input } from '../ui/Input'
import { Select } from '../ui/Select'
import {
  ADJUSTMENT_REASONS,
  boxCutNote,
  PACKING_REASON_LABELS,
  PARCEL_REVIEW_LABELS,
  PARCEL_REVIEW_REASONS,
  type AdjustmentReason,
  type PackingBoxSources,
  type PackingPlan,
  type ParcelReviewReason,
} from '../../types/packing-plan'
import {
  groupParcelsByOrder,
  parcelBorderClass,
  parcelOrderHeading,
} from '../../lib/parcel-order-display'
import { MailerBadge } from './MailerBadge'
import { SealPhotoPicker } from './SealPhotoPicker'
import { PhoneScanLink } from '../proof/PhoneScanLink'
import { boxSelectOption, boxSpecLine, type BoxSpec } from './box-option'
import { MissingPhotoDialog } from './MissingPhotoDialog'
import { focusSealField, openPhotoPicker, sealPhotoId, sealSlipId, sealWeightId } from '../../lib/seal-focus'
import { missingPhotoProblem, parseSealWeight, weightProblem } from '../../lib/seal-check'
import { ParcelItemChecklist } from './ParcelItemChecklist'
import { AllowedWeightLine, ParcelWeightNote } from './ParcelWeightNote'
import { weightPrefillValue } from '../../lib/parcel-weight'
import { groupParcelItems } from '../../lib/parcel-item-lines'
import { PhotoThumbs } from '../ui/PhotoThumbs'
import { useAuth } from '../../context/use-auth'
import { sessionUserId } from '../../lib/session-user'
import { formatKg, gToKg } from '../../utils/units'

type BoxOption = BoxSpec

/** Giá trị rỗng cố định cho bản nháp ảnh (đổi trang rồi quay lại vẫn còn ảnh đã thêm). */
const NO_SEAL_PHOTOS: Record<string, string[]> = {}

function newEventId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `scan-${String(Date.now())}`
}

/** AOFP-323 — nhãn trạng thái kế hoạch / kiện (không hiện mã tiếng Anh). */
const PLAN_STATUS_LABELS: Record<string, { vi: string; en: string }> = {
  approved: { vi: 'Đã duyệt – chờ đóng', en: 'Approved – ready to pack' },
  packing: { vi: 'Đang đóng', en: 'Packing' },
  packed: { vi: 'Đã đóng xong', en: 'Packed' },
}
const PARCEL_STATUS_LABELS: Record<string, { vi: string; en: string }> = {
  pending: { vi: 'Chờ niêm phong', en: 'Waiting to seal' },
  sealed: { vi: 'Đã niêm phong', en: 'Sealed' },
  held: { vi: 'Lệch cân – chờ xem lại', en: 'Weight off – awaiting review' },
  to_unpack: { vi: 'Cần tháo', en: 'Must unpack' },
  voided: { vi: 'Đã tháo', en: 'Unpacked' },
}
function statusLabel(labels: Record<string, { vi: string; en: string }>, status: string, vi: boolean): string {
  const label = labels[status]
  return label ? (vi ? label.vi : label.en) : status
}

/** Kiện còn hiệu lực (giống BE `isLiveParcel`): kiện cần tháo / đã tháo không tính. */
function isLiveParcel(parcel: { status: string }): boolean {
  return parcel.status !== 'to_unpack' && parcel.status !== 'voided'
}






export function PackingSessionPanel({
  groupId,
  plan,
  boxes,
  vi,
  onPlan,
  onError,
  onFailure,
  requireSealPhoto = false,
  requireScan = false,
  platformOf,
}: {
  groupId: string
  plan: PackingPlan
  boxes: BoxOption[]
  vi: boolean
  requireSealPhoto?: boolean
  /** Cài đặt bắt buộc quét: ẩn nút "Đủ cả kiện". */
  requireScan?: boolean
  /** Sàn của đơn, hiện cạnh mã đơn trong danh sách món. */
  platformOf?: (orderId: string) => string
  onPlan: (plan: PackingPlan) => void
  onError: (err: unknown) => void
  /** Thao tác quan trọng thất bại: tiêu đề, lỗi và cách chạy lại. */
  onFailure?: (title: string, err: unknown, retry: () => void) => void
}): ReactElement {
  const { session } = useAuth()
  const me = sessionUserId(session?.accessToken)
  const [busy, setBusy] = useState(false)
  const [code, setCode] = useState('')
  const scanInputRef = useRef<HTMLInputElement>(null)
  /** Kết quả lần quét gần nhất (đã quét / quét sai kiện) — hiện ngay dưới ô quét. */
  const [scanNote, setScanNote] = useState<{ text: string; warn: boolean } | null>(null)
  // AOFP-323 — cân / cân lại / tình trạng thùng theo TỪNG kiện (khoá `${plan.id}:${parcelNo}`),
  // để cân kiện 1 không dính sang kiện 2.
  const [sealWeights, setSealWeights] = useState<Record<string, string>>({})
  const [reviewWeights, setReviewWeights] = useState<Record<string, string>>({})
  /** Kiện người dùng chọn làm; null / không còn chờ niêm phong → kiện chờ có số nhỏ nhất. */
  const [chosenNo, setChosenNo] = useState<number | null>(null)
  const [reviewReason, setReviewReason] = useState<ParcelReviewReason>('SCALE_ERROR')
  const [unscanReason, setUnscanReason] = useState('')
  const [unscanFor, setUnscanFor] = useState<{ parcelNo: number; sku: string; itemKey: string } | null>(null)
  const [boxCode, setBoxCode] = useState(boxes[0]?.code ?? '')
  const [boxReason, setBoxReason] = useState<AdjustmentReason>('BOX_TOO_TIGHT')
  const [oldOutcome, setOldOutcome] = useState<'unused' | 'damaged'>('unused')
  /** Kiện đang hỏi lại trước khi xác nhận đủ mà không quét. */
  const [confirmAllFor, setConfirmAllFor] = useState<number | null>(null)
  // AOFP-332 — tháo kiện / hoàn tác niêm phong qua hộp xác nhận.
  const [unpackFor, setUnpackFor] = useState<number | null>(null)
  const [unpackCondition, setUnpackCondition] = useState<'reusable' | 'damaged' | null>(null)
  const [recoverQty, setRecoverQty] = useState<Record<string, number>>({})
  const [unsealFor, setUnsealFor] = useState<number | null>(null)
  const [unsealReason, setUnsealReason] = useState<AdjustmentReason | ''>('')
  const [unsealNote, setUnsealNote] = useState('')
  const [unsealBoxCondition, setUnsealBoxCondition] = useState<'reusable' | 'damaged'>('reusable')
  const [sources, setSources] = useState<PackingBoxSources | null>(null)
  // Khoá theo kế hoạch + kiện: đổi kế hoạch thì ảnh cũ không dính sang.
  const [sealPhotos, setSealPhotos] = useDraft<Record<string, string[]>>(`packing-seal-photos:${groupId}`, NO_SEAL_PHOTOS)
  /** Kiện đã bấm Niêm phong khi còn thiếu — từ lúc đó lỗi hiện tại chỗ cho tới khi sửa xong. */
  const [tried, setTried] = useState<Record<string, boolean>>({})
  const [uploading, setUploading] = useState(false)
  const [noPhotoFor, setNoPhotoFor] = useState<{ parcelNo: number; weight: number } | null>(null)
  // AOFP-518 — kiện đã in tem mã nhóm trong phiên này (chỉ để đổi nút; BE không bắt buộc).
  const [labelPrinted, setLabelPrinted] = useState<Record<string, boolean>>({})

  useEffect(() => {
    if (plan.status !== 'packing') return
    let cancelled = false
    getPackingBoxSources(groupId)
      .then((data) => {
        if (!cancelled) window.setTimeout(() => setSources(data), 0)
      })
      .catch(() => {
        if (!cancelled) window.setTimeout(() => setSources(null), 0)
      })
    return () => {
      cancelled = true
    }
  }, [groupId, plan.status, plan.version])

  const unpackParcelRow = plan.parcels.find((p) => p.parcelNo === unpackFor)
  const unpackCut = unpackParcelRow?.box.cutFromInnerHeightMm != null
  const unpackChoice = unpackCut ? 'damaged' : unpackCondition
  const unsealNeedsNote = unsealReason === 'OTHER' && unsealNote.trim().length === 0

  function openUnpack(parcelNo: number): void {
    setUnpackFor(parcelNo)
    setUnpackCondition(null)
    setRecoverQty({})
  }

  function openUnseal(parcelNo: number): void {
    setUnsealFor(parcelNo)
    setUnsealReason('')
    setUnsealNote('')
    setUnsealBoxCondition('reusable')
  }

  const canStart = plan.status === 'approved'
  const liveParcels = plan.parcels.filter(isLiveParcel)
  const canFinish =
    plan.status === 'packing' &&
    liveParcels.length > 0 &&
    liveParcels.every((parcel) => parcel.status === 'sealed')
  const pendingNos = plan.parcels
    .filter((parcel) => parcel.status === 'pending')
    .map((parcel) => parcel.parcelNo)
    .sort((a, b) => a - b)
  const activeNo =
    plan.status !== 'packing'
      ? null
      : chosenNo != null && pendingNos.includes(chosenNo)
        ? chosenNo
        : (pendingNos[0] ?? null)
  const keyOf = (parcelNo: number): string => `${plan.id}:${String(parcelNo)}`

  /** `failTitle`: thao tác quan trọng — lỗi hiện hộp giữa màn hình có nút Thử lại thay vì dòng chữ nhỏ. */
  async function run(task: () => Promise<PackingPlan>, onDone?: () => void, failTitle?: string): Promise<void> {
    setBusy(true)
    try {
      onPlan(await task())
      onDone?.()
    } catch (err: unknown) {
      if (failTitle && onFailure) onFailure(failTitle, err, () => void run(task, onDone, failTitle))
      else onError(err)
    } finally {
      setBusy(false)
    }
  }

  function seal(parcelNo: number, weight: number, photos: string[]): void {
    const key = keyOf(parcelNo)
    void run(
      () => sealParcel(groupId, parcelNo, plan.version, weight, photos),
      () => {
        // Niêm phong xong: xoá cân + ảnh của kiện này; kiện chờ kế tiếp tự mở.
        setSealWeights((prev) => ({ ...prev, [key]: '' }))
        setSealPhotos((prev) => ({ ...prev, [key]: [] }))
        setTried((prev) => ({ ...prev, [key]: false }))
        setScanNote(null)
      },
      vi ? `Chưa niêm phong được kiện ${String(parcelNo)}` : `Could not seal parcel ${String(parcelNo)}`,
    )
  }

  /** AOFP-474 — mở PDF phiếu đơn hàng của kiện để in, rồi ghi nhận đã in (BE mới cho niêm phong). */
  function printSlips(parcelNo: number): void {
    void run(
      async () => {
        await openShippingDocument(parcelSlipPath(groupId, parcelNo))
        return markSlipsPrinted(groupId, plan.version, parcelNo)
      },
      undefined,
      vi ? `Chưa in được phiếu đơn hàng kiện ${String(parcelNo)}` : `Could not print order slips for parcel ${String(parcelNo)}`,
    )
  }

  /** AOFP-518 — tem mã nhóm cho kiện vừa niêm phong: dán lên nắp để Điều phối quét ở trang Vận chuyển. */
  async function printGroupLabel(parcelNo: number): Promise<void> {
    setBusy(true)
    try {
      await openShippingDocument(groupLabelPath(groupId, parcelNo))
      setLabelPrinted((prev) => ({ ...prev, [keyOf(parcelNo)]: true }))
    } catch (err: unknown) {
      const title = vi ? `Chưa in được tem mã nhóm kiện ${String(parcelNo)}` : `Could not print the group label for parcel ${String(parcelNo)}`
      if (onFailure) onFailure(title, err, () => void printGroupLabel(parcelNo))
      else onError(err)
    } finally {
      setBusy(false)
    }
  }

  /** Kiểm trước khi gửi: thiếu gì thì chỉ đúng chỗ đó; ảnh không bắt buộc thì hỏi lại. */
  function trySeal(parcelNo: number, rawWeight: string, photos: string[], missingItems: number, slipPrinted: boolean): void {
    if (missingItems > 0) {
      setTried((prev) => ({ ...prev, [keyOf(parcelNo)]: true }))
      scanInputRef.current?.focus()
      return
    }
    if (!slipPrinted) {
      setTried((prev) => ({ ...prev, [keyOf(parcelNo)]: true }))
      focusSealField(sealSlipId(parcelNo))
      return
    }
    const weight = parseSealWeight(rawWeight)
    const photoMissing = requireSealPhoto && photos.length === 0
    if (weight == null || photoMissing) {
      setTried((prev) => ({ ...prev, [keyOf(parcelNo)]: true }))
      focusSealField(photoMissing ? sealPhotoId(parcelNo) : sealWeightId(parcelNo))
      return
    }
    if (photos.length === 0) {
      setNoPhotoFor({ parcelNo, weight })
      return
    }
    seal(parcelNo, weight, photos)
  }

  const confirmParcel = plan.parcels.find((p) => p.parcelNo === confirmAllFor)
  const confirmLines = confirmParcel
    ? groupParcelItems(confirmParcel, plan.orders, platformOf)
        .map((block) => ({
          ...block,
          items: block.items
            .map((line) => ({ sku: line.sku, quantity: line.total - line.scanned }))
            .filter((line) => line.quantity > 0),
        }))
        .filter((block) => block.items.length > 0)
    : []
  const confirmCount = confirmLines.reduce((n, line) => n + line.items.reduce((m, it) => m + it.quantity, 0), 0)

  /** Ghi nhận 1 lần quét. `fromPhone` (AOFP-526): mã đến từ điện thoại nối, không đụng ô nhập trên web. */
  async function submitScan(parcelNo: number, value: string, fromPhone: boolean): Promise<void> {
    const prefix = fromPhone ? (vi ? 'Điện thoại · ' : 'Phone · ') : ''
    setBusy(true)
    try {
      const res = await scanParcelItem(groupId, parcelNo, { code: value, quantity: 1, clientEventId: newEventId() })
      onPlan(res.plan)
      if (!fromPhone) setCode('')
      setScanNote({
        text:
          prefix +
          (res.scan.duplicate
            ? vi ? `Đã ghi nhận ${res.scan.sku} trước đó (bỏ qua lần gửi lại)` : `${res.scan.sku} was already recorded`
            : vi
              ? `Đã quét ${res.scan.sku} · kiện ${String(res.scan.parcelNo)} còn ${String(res.scan.remainingInParcel)} món`
              : `Scanned ${res.scan.sku} · parcel ${String(res.scan.parcelNo)} has ${String(res.scan.remainingInParcel)} left`),
        warn: false,
      })
    } catch (err: unknown) {
      const belongs = err instanceof ApiError ? err.details?.belongsToParcels : null
      if (getApiErrorCode(err) === 'PACKING_SCAN_WRONG_PARCEL' && Array.isArray(belongs) && belongs.length > 0) {
        if (!fromPhone) setCode('')
        setScanNote({ text: prefix + (vi ? `Món này thuộc kiện ${belongs.join(', ')}` : `This item belongs to parcel ${belongs.join(', ')}`), warn: true })
      } else if (fromPhone) {
        setScanNote({ text: `${prefix}${value}: ${formatApiError(err)}`, warn: true })
      } else {
        setScanNote(null)
        onError(err)
        scanInputRef.current?.select() // giữ mã để sửa tay, nhưng lần bắn súng kế tiếp ghi đè thay vì nối vào
      }
    } finally {
      setBusy(false)
      if (!fromPhone) scanInputRef.current?.focus() // súng quét bắn liên tục — giữ focus cho lần quét sau
    }
  }

  async function scan(parcelNo: number): Promise<void> {
    const value = code.trim()
    if (!value || busy) return
    await submitScan(parcelNo, value, false)
  }

  // AOFP-526 — mã từ điện thoại nối: ghi lần lượt vào kiện đang làm (kiện có thể đổi giữa chừng sau niêm phong).
  const activeNoRef = useRef(activeNo)
  useEffect(() => {
    activeNoRef.current = activeNo
  }, [activeNo])
  const phoneQueue = useRef<Promise<void>>(Promise.resolve())
  function scanFromPhone(codes: string[]): void {
    for (const value of codes) {
      phoneQueue.current = phoneQueue.current.then(() => {
        const parcelNo = activeNoRef.current
        if (parcelNo == null) {
          setScanNote({ text: vi ? `Điện thoại · ${value}: chưa có kiện nào đang đóng.` : `Phone · ${value}: no parcel in progress.`, warn: true })
          return
        }
        return submitScan(parcelNo, value, true)
      })
    }
  }

  return (
    <div className="min-w-0 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-ink">
          {vi ? 'Phiên đóng gói' : 'Packing session'}
        </h3>
        <span className="text-xs text-ink-muted">{statusLabel(PLAN_STATUS_LABELS, plan.status, vi)}</span>
      </div>
      {canStart ? (
        <Alert
          tone="success"
          title={vi ? 'Đã chấp nhận kế hoạch' : 'Plan accepted'}
          actions={
            <Button
              autoFocus
              disabled={busy}
              onClick={() =>
                void run(
                  () => startPackingSession(groupId, plan.version),
                  undefined,
                  vi ? 'Chưa bắt đầu đóng được' : 'Could not start packing',
                )
              }
              loading={busy}
            >
              {vi ? 'Bắt đầu đóng' : 'Start packing'}
            </Button>
          }
        >
          {vi
            ? 'Xem hướng dẫn 3D bên cạnh, rồi bấm «Bắt đầu đóng» để quét hàng.'
            : 'Check the 3D guide, then tap «Start packing» to scan items.'}
        </Alert>
      ) : null}
      {plan.status === 'packing' ? (
        <PhoneScanLink vi={vi} label={vi ? 'Quét hàng để đóng kiện' : 'Scan items to pack'} onCodes={scanFromPhone} />
      ) : null}
      {groupParcelsByOrder(plan.parcels).groups.map((bucket) => {
        const layout = groupParcelsByOrder(plan.parcels)
        return (
          <div key={bucket.key} className="min-w-0 space-y-2">
            {layout.multi && layout.groups.length > 1 ? (
              <p className="text-xs font-semibold text-ink">{parcelOrderHeading(bucket, vi)}</p>
            ) : null}
            {bucket.parcels.map((parcel) => {
        const pending = parcel.status === 'pending'
        const held = parcel.status === 'held'
        // AOFP-331 — người niêm phong không tự chấp nhận / cân lại kiện lệch cân (BE trả 403).
        const sealedByMe = held && me !== null && parcel.sealedBy === me
        const sealed = parcel.status === 'sealed' || held
        const toUnpack = parcel.status === 'to_unpack'
        const sourceInfo = sources?.parcels.find((p) => p.parcelNo === parcel.parcelNo)
        const photoKey = keyOf(parcel.parcelNo)
        const photos = sealPhotos[photoKey] ?? []
        // AOFP-323 — chỉ kiện đang làm mở form; kiện chờ khác thu gọn, bấm "Làm kiện N" để chuyển.
        const working = pending && parcel.parcelNo === activeNo
        const collapsed = pending && plan.status === 'packing' && !working
        const scannedCount = parcel.scannedCount ?? parcel.scans?.length ?? 0
        const fullyScanned = parcel.itemCount == null || scannedCount >= parcel.itemCount
        const missingItems = fullyScanned ? 0 : (parcel.itemCount ?? 0) - scannedCount
        // Chưa sửa ô thì lấy giá trị điền sẵn; đã sửa (kể cả xoá trắng) thì giữ đúng điều người dùng nhập.
        const sealWeight = sealWeights[photoKey] ?? weightPrefillValue(parcel)
        const reviewWeight = reviewWeights[photoKey] ?? ''
        // Gõ sai thì báo ngay; để trống chỉ báo sau khi đã bấm Niêm phong.
        const weightError = tried[photoKey] || sealWeight.trim() !== '' ? weightProblem(sealWeight, vi) : null
        const photoError = tried[photoKey] && requireSealPhoto && photos.length === 0 ? missingPhotoProblem(vi) : null
        const slipPrinted = parcel.slipPrintedAt != null
        const slipLines = parcelSlipLines(parcel, platformOf)
        return (
          <div
            key={parcel.parcelNo}
            className={`min-w-0 rounded-lg border border-line p-3 text-sm ${parcelBorderClass(parcel.recipientName, layout.multi)}`}
          >
            <div className="flex flex-wrap items-baseline justify-between gap-x-2">
              <p className="font-semibold text-ink">
                {working
                  ? vi
                    ? `Kiện ${String(liveParcels.findIndex((p) => p.parcelNo === parcel.parcelNo) + 1)}/${String(liveParcels.length)} · đã quét ${String(scannedCount)}/${String(parcel.itemCount ?? '—')} món`
                    : `Parcel ${String(liveParcels.findIndex((p) => p.parcelNo === parcel.parcelNo) + 1)}/${String(liveParcels.length)} · scanned ${String(scannedCount)}/${String(parcel.itemCount ?? '—')} items`
                  : vi
                    ? `Kiện ${String(parcel.parcelNo)}`
                    : `Parcel ${String(parcel.parcelNo)}`}
              </p>
              {working ? null : (
                <p className="flex gap-2 text-xs text-ink-muted">
                  <span>{statusLabel(PARCEL_STATUS_LABELS, parcel.status, vi)}</span>
                  <span className="tabular-nums">
                    {String(scannedCount)}/{String(parcel.itemCount ?? '—')}
                  </span>
                </p>
              )}
            </div>
            <p className="mt-0.5 text-xs text-ink-muted">
              <span className="font-mono font-semibold text-ink">{parcel.box.code}</span>
              <MailerBadge parcel={parcel} vi={vi} />
            </p>
            {collapsed ? (
              <Button
                disabled={busy}
                onClick={() => {
                  setChosenNo(parcel.parcelNo)
                  setScanNote(null)
                }}
                variant="secondary"
                size="sm"
                className="mt-2 text-xs"
              >
                {vi ? `Làm kiện ${String(parcel.parcelNo)}` : `Work on parcel ${String(parcel.parcelNo)}`}
              </Button>
            ) : null}
            {collapsed ? null : <>
            {pending && parcel.box.cutFromInnerHeightMm != null ? (
              <p className="mt-2 rounded-md bg-warning-soft px-2 py-1.5 text-xs font-medium text-warning">
                {vi ? 'Cắt hạ thùng trước khi xếp hàng' : 'Cut the box down before packing'}
                {boxCutNote(parcel.box, vi)}
              </p>
            ) : null}
            {working ? (
              // Súng quét gõ mã rồi gửi Enter → submit form.
              <form
                className="mt-2 flex flex-wrap gap-2"
                onSubmit={(event) => {
                  event.preventDefault()
                  void scan(parcel.parcelNo)
                }}
              >
                <Input
                  ref={scanInputRef}
                  autoFocus
                  value={code}
                  onChange={(event) => setCode(event.target.value)}
                  placeholder={vi ? 'SKU sàn hoặc SKU nội bộ' : 'Seller or master SKU'}
                  aria-label={vi ? `Quét món kiện ${String(parcel.parcelNo)}` : `Scan item for parcel ${String(parcel.parcelNo)}`}
                  wrapperClassName="min-w-48 flex-1"
                />
                <Button
                  type="submit"
                  disabled={busy || code.trim().length === 0}
                >
                  {vi ? 'Quét' : 'Scan'}
                </Button>
                {!requireScan ? (
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={busy || fullyScanned}
                    icon={<CheckCheck aria-hidden />}
                    onClick={() => setConfirmAllFor(parcel.parcelNo)}
                  >
                    {vi ? 'Đủ cả kiện' : 'All items checked'}
                  </Button>
                ) : null}
                {scanNote ? (
                  <p
                    role="status"
                    className={`basis-full text-xs font-medium ${scanNote.warn ? 'text-warning' : 'text-success'}`}
                  >
                    {scanNote.text}
                  </p>
                ) : null}
              </form>
            ) : null}
            <div className="mt-2">
              {pending ? (
                <ParcelItemChecklist
                  blocks={groupParcelItems(parcel, plan.orders, platformOf)}
                  vi={vi}
                  disabled={busy}
                  onUnscan={(line) => {
                    setUnscanReason('')
                    setUnscanFor({ parcelNo: parcel.parcelNo, ...line })
                  }}
                />
              ) : (
                // Kiện đã đóng: danh sách chỉ để tra lại.
                <details className="min-w-0">
                  <summary className="cursor-pointer text-xs font-medium text-ink-muted hover:text-ink">
                    {vi ? 'Hàng trong kiện' : 'Items in this parcel'}
                  </summary>
                  <div className="mt-2">
                    <ParcelItemChecklist blocks={groupParcelItems(parcel, plan.orders, platformOf)} vi={vi} />
                  </div>
                </details>
              )}
            </div>
            {working && sourceInfo?.outOfStock ? (
              <p role="alert" className="mt-2 rounded-md bg-danger-soft px-2 py-1.5 text-xs font-medium text-danger">
                {vi
                  ? `Hết thùng ${parcel.box.code}. Nhập thêm hoặc đổi sang thùng khác.`
                  : `Box ${parcel.box.code} is out of stock. Restock or use another box.`}
              </p>
            ) : null}
            {sealed && (parcel.sealPhotoUrls ?? []).length > 0 ? (
              <div className="mt-2">
                <PhotoThumbs urls={parcel.sealPhotoUrls ?? []} alt={vi ? 'Ảnh niêm phong' : 'Seal photo'} size="h-14 w-14" />
              </div>
            ) : null}
            {sealed ? (
              <div className="mt-1">
                <GroupLabelReprint groupId={groupId} parcelNo={parcel.parcelNo} vi={vi} />
              </div>
            ) : null}
            {working ? (
              <div id={sealSlipId(parcel.parcelNo)} className="mt-2 rounded-md border border-line px-3 py-2">
                <p className="text-xs font-semibold text-ink">
                  {vi ? `Niêm phong kiện ${String(parcel.parcelNo)}` : `Seal parcel ${String(parcel.parcelNo)}`}
                </p>
                <p className="mt-1.5 flex gap-2 text-xs text-ink">
                  <StepNo n={1} done={slipPrinted} />
                  <span>
                    {vi
                      ? `In ${String(slipLines.length)} tờ phiếu đơn hàng, đặt lên trên hàng.`
                      : `Print ${String(slipLines.length)} order slip(s) and lay them on top of the items.`}
                  </span>
                </p>
                <ul className="mt-1 pl-7 font-mono text-xs text-ink">
                  {slipLines.map((line, i) => (
                    <li key={`${String(i)}-${line}`}>{line}</li>
                  ))}
                </ul>
                <div className="mt-2 flex flex-wrap items-center gap-2 pl-7">
                  <Button
                    size="sm"
                    variant={slipPrinted ? 'secondary' : 'primary'}
                    icon={<Printer aria-hidden />}
                    disabled={busy}
                    onClick={() => printSlips(parcel.parcelNo)}
                  >
                    {slipPrinted ? (vi ? 'In lại phiếu' : 'Reprint slips') : vi ? 'In phiếu đơn hàng' : 'Print order slips'}
                  </Button>
                </div>
                <p className="mt-3 flex gap-2 text-xs text-ink">
                  <StepNo n={2} done={labelPrinted[photoKey] === true} />
                  <span>
                    {vi
                      ? 'Gập nắp, in tem mã nhóm rồi dán ra mặt ngoài kiện.'
                      : 'Close the flaps, print the group label and stick it on the outside.'}
                  </span>
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-2 pl-7">
                  <Button
                    size="sm"
                    variant={slipPrinted && labelPrinted[photoKey] !== true ? 'primary' : 'secondary'}
                    icon={<Tag aria-hidden />}
                    disabled={busy}
                    onClick={() => void printGroupLabel(parcel.parcelNo)}
                  >
                    {labelPrinted[photoKey] === true ? (vi ? 'In lại tem' : 'Reprint label') : vi ? 'In tem mã nhóm' : 'Print group label'}
                  </Button>
                </div>
                {tried[photoKey] && !slipPrinted && missingItems === 0 ? (
                  <p role="alert" className="mt-1 text-xs font-medium text-danger">
                    {vi
                      ? 'Chưa in phiếu đơn hàng. In, đặt lên trên hàng rồi mới niêm phong.'
                      : 'Order slips not printed yet. Print them and lay them on top before sealing.'}
                  </p>
                ) : null}
                {/* AOFP-529 — dán băng keo + cân trước, chụp kiện ĐÃ niêm phong sau, rồi mới bấm xác nhận. */}
                <p className="mt-3 flex gap-2 text-xs text-ink">
                  <StepNo n={3} done={sealWeight.trim() !== '' && !weightError} />
                  <span>{vi ? 'Dán băng keo niêm phong, cân kiện.' : 'Tape the parcel shut and weigh it.'}</span>
                </p>
                <div className="mt-2 flex flex-wrap items-end gap-2 pl-7">
                  <Input
                    id={sealWeightId(parcel.parcelNo)}
                    label={vi ? `Cân kiện ${String(parcel.parcelNo)} (kg)` : `Parcel ${String(parcel.parcelNo)} weight (kg)`}
                    wrapperClassName="w-40"
                    aria-invalid={weightError ? true : undefined}
                    value={sealWeight}
                    onChange={(event) => setSealWeights((prev) => ({ ...prev, [photoKey]: event.target.value }))}
                    inputMode="decimal"
                  />
                  {weightError ? (
                    <p role="alert" className="w-full text-xs font-medium text-danger">
                      {weightError}
                    </p>
                  ) : null}
                  <ParcelWeightNote parcel={parcel} value={sealWeight} vi={vi} />
                </div>
                <p className="mt-3 flex gap-2 text-xs text-ink">
                  <StepNo n={4} done={photos.length > 0} />
                  <span>
                    {vi ? 'Chụp ảnh kiện đã niêm phong (thấy băng keo + tem), rồi xác nhận' : 'Photograph the sealed parcel (tape + label visible), then confirm'}
                    <span className="text-ink-muted">
                      {` · ${String(photos.length)}/3${requireSealPhoto ? (vi ? ' · ảnh bắt buộc' : ' · photo required') : vi ? ' · ảnh không bắt buộc' : ' · photo optional'}`}
                    </span>
                  </span>
                </p>
                <div className="pl-7">
                  <SealPhotoPicker
                    vi={vi}
                    id={sealPhotoId(parcel.parcelNo)}
                    error={photoError}
                    onBusyChange={setUploading}
                    required={requireSealPhoto}
                    disabled={busy}
                    value={photos}
                    onChange={(urls) => setSealPhotos((prev) => ({ ...prev, [photoKey]: urls }))}
                    phoneLabel={vi ? `Kiện ${String(parcel.parcelNo)} đã niêm phong` : `Sealed parcel ${String(parcel.parcelNo)}`}
                    compact
                  />
                </div>
                <div className="mt-2 flex flex-wrap items-end gap-2 pl-7">
                  <Button disabled={busy || uploading} onClick={() => trySeal(parcel.parcelNo, sealWeight, photos, missingItems, slipPrinted)}>
                    {vi ? `Xác nhận niêm phong kiện ${String(parcel.parcelNo)}` : `Confirm seal of parcel ${String(parcel.parcelNo)}`}
                  </Button>
                  {tried[photoKey] && missingItems > 0 ? (
                    <p role="alert" className="w-full text-xs font-medium text-danger">
                      {vi
                        ? `Còn ${String(missingItems)} món chưa quét. Quét tiếp${requireScan ? '' : ' hoặc bấm Đủ cả kiện'} rồi mới niêm phong.`
                        : `${String(missingItems)} item(s) not scanned yet. Scan them${requireScan ? '' : ' or confirm the whole parcel'} first.`}
                    </p>
                  ) : null}
                </div>
              </div>
            ) : null}
            {working ? (
              <details className="mt-2 min-w-0 rounded-lg border border-line">
                <summary className="cursor-pointer select-none px-3 py-2 text-sm font-medium text-ink">
                  {vi ? 'Đổi sang thùng khác' : 'Use a different box'}
                </summary>
                <div className="grid grid-cols-[repeat(auto-fit,minmax(11rem,1fr))] gap-2 border-t border-line p-3">
                  <Select searchable
                    label={vi ? 'Thùng thay thế' : 'New box'}
                    wrapperClassName="min-w-0"
                    value={boxCode}
                    onChange={setBoxCode}
                    hint={boxSpecLine(boxes.find((box) => box.code === boxCode), vi)}
                    options={boxes.map((box) => boxSelectOption(box, vi))}
                  />
                  <Select
                    label={vi ? 'Lý do đổi' : 'Reason'}
                    wrapperClassName="min-w-0"
                    value={boxReason}
                    onChange={(next) => setBoxReason(next as AdjustmentReason)}
                    options={ADJUSTMENT_REASONS.map((reason) => ({ value: reason, label: vi ? PACKING_REASON_LABELS[reason].vi : PACKING_REASON_LABELS[reason].en }))}
                  />
                  <Select
                    label={vi ? 'Thùng vừa bỏ ra' : 'Removed box'}
                    wrapperClassName="min-w-0"
                    value={oldOutcome}
                    onChange={(next) => setOldOutcome(next as 'unused' | 'damaged')}
                    options={[
                      { value: 'unused', label: vi ? 'Còn dùng được' : 'Still usable' },
                      { value: 'damaged', label: vi ? 'Bị hỏng' : 'Damaged' },
                    ]}
                  />
                  <Button
                    disabled={busy || boxCode.length === 0}
                    onClick={() =>
                      void run(() =>
                        changeParcelBoxInSession(groupId, parcel.parcelNo, {
                          expectedVersion: plan.version,
                          boxCode,
                          reason: boxReason,
                          oldBoxOutcome: oldOutcome,
                        }),
                      )
                    }
                    variant="secondary"
                    className="col-span-full justify-self-start"
                  >
                    {vi ? 'Đổi thùng lúc đóng' : 'Change box while packing'}
                  </Button>
                </div>
              </details>
            ) : null}
            {held ? (
              <div className="mt-2 flex flex-wrap items-end gap-2">
                <p className="w-full text-xs text-warning">
                  {weightOffCopy(parcel, vi)}
                  {sealedByMe
                    ? vi
                      ? ' Cần người khác xem lại kiện này.'
                      : ' Someone else must review this parcel.'
                    : ''}
                </p>
                <Select
                  aria-label={vi ? 'Lý do xem lại kiện' : 'Review reason'}
                  wrapperClassName="min-w-56"
                  className="min-w-56"
                  value={reviewReason}
                  onChange={(next) => setReviewReason(next as ParcelReviewReason)}
                  options={PARCEL_REVIEW_REASONS.map((reason) => ({ value: reason, label: vi ? PARCEL_REVIEW_LABELS[reason].vi : PARCEL_REVIEW_LABELS[reason].en }))}
                />
                {sealedByMe ? null : (
                  <>
                <Input
                  aria-label={vi ? 'Cân mới (kg)' : 'New weight (kg)'}
                  wrapperClassName="w-28"
                  value={reviewWeight}
                  onChange={(event) => setReviewWeights((prev) => ({ ...prev, [photoKey]: event.target.value }))}
                  placeholder={vi ? 'Cân mới (kg)' : 'New weight (kg)'}
                />
                <Button
                  disabled={busy}
                  onClick={() =>
                    void run(() =>
                      reviewParcel(groupId, parcel.parcelNo, {
                        expectedVersion: plan.version,
                        action: 'accept',
                        reason: reviewReason,
                      }),
                    )
                  }
                >
                  {vi ? 'Chấp nhận' : 'Accept'}
                </Button>
                <Button
                  disabled={busy || parseSealWeight(reviewWeight) == null}
                  onClick={() => {
                    const weight = parseSealWeight(reviewWeight)
                    if (weight == null) return
                    void run(() =>
                      reviewParcel(groupId, parcel.parcelNo, {
                        expectedVersion: plan.version,
                        action: 'reweigh',
                        reason: reviewReason,
                        weightKg: weight,
                      }),
                    )
                  }}
                  variant="secondary"
                >
                  {vi ? 'Cân lại' : 'Reweigh'}
                </Button>
                {reviewWeight.trim() !== '' && weightProblem(reviewWeight, vi) ? (
                  <p role="alert" className="w-full text-xs font-medium text-danger">
                    {weightProblem(reviewWeight, vi)}
                  </p>
                ) : null}
                <p className="w-full text-xs">
                  <AllowedWeightLine parcel={parcel} value={reviewWeight} vi={vi} />
                </p>
                  </>
                )}
                <Button
                  disabled={busy}
                  onClick={() =>
                    void run(() =>
                      reviewParcel(groupId, parcel.parcelNo, {
                        expectedVersion: plan.version,
                        action: 'reopen',
                        reason: reviewReason,
                      }),
                    )
                  }
                  variant="secondary"
                >
                  {vi ? 'Mở ra đóng lại' : 'Reopen'}
                </Button>
              </div>
            ) : null}
            {/* Panel chỉ hiện khi kế hoạch approved/packing — kế hoạch packed (Staff bị 403) không tới đây. */}
            {sealed && plan.status === 'packing' ? (
              <Button
                disabled={busy}
                onClick={() => openUnseal(parcel.parcelNo)}
                variant="secondary"
                className="mt-2"
              >
                {vi ? 'Mở niêm phong' : 'Unseal'}
              </Button>
            ) : null}
            {toUnpack ? (
              <Button
                disabled={busy}
                onClick={() => openUnpack(parcel.parcelNo)}
                variant="secondary"
                className="mt-2"
              >
                {vi ? 'Tháo kiện đơn hủy' : 'Unpack canceled order'}
              </Button>
            ) : null}
            </>}
          </div>
        )
            })}
          </div>
        )
      })}
      <MissingPhotoDialog
        parcelNos={noPhotoFor ? [noPhotoFor.parcelNo] : []}
        vi={vi}
        onClose={() => setNoPhotoFor(null)}
        onTakePhoto={() => {
          if (noPhotoFor) openPhotoPicker(sealPhotoId(noPhotoFor.parcelNo))
          setNoPhotoFor(null)
        }}
        onProceed={() => {
          const target = noPhotoFor
          setNoPhotoFor(null)
          if (target) seal(target.parcelNo, target.weight, [])
        }}
      />
      <ConfirmDialog
        open={unscanFor != null}
        title={vi ? 'Gỡ 1 món đã quét' : 'Remove one scanned item'}
        description={
          vi
            ? `Gỡ 1 cái ${unscanFor?.sku ?? ''} khỏi kiện ${String(unscanFor?.parcelNo ?? '')}.`
            : `Remove one ${unscanFor?.sku ?? ''} from parcel ${String(unscanFor?.parcelNo ?? '')}.`
        }
        confirmLabel={vi ? 'Gỡ món' : 'Remove'}
        cancelLabel={vi ? 'Hủy' : 'Cancel'}
        loading={busy}
        confirmDisabled={unscanReason.trim().length < 3}
        onCancel={() => setUnscanFor(null)}
        onConfirm={() => {
          const target = unscanFor
          if (!target) return
          void run(
            () =>
              unscanParcelItem(groupId, target.parcelNo, {
                expectedVersion: plan.version,
                itemKey: target.itemKey,
                reason: unscanReason.trim(),
              }),
            () => setUnscanReason(''),
          ).then(() => setUnscanFor(null))
        }}
      >
        <Input
          autoFocus
          wrapperClassName="mt-3"
          label={vi ? 'Lý do gỡ (tối thiểu 3 ký tự)' : 'Reason (at least 3 characters)'}
          value={unscanReason}
          maxLength={300}
          onChange={(event) => setUnscanReason(event.target.value)}
        />
      </ConfirmDialog>
      <ConfirmDialog
        open={confirmParcel != null}
        title={vi ? `Xác nhận đủ kiện ${String(confirmAllFor ?? '')}?` : `Confirm parcel ${String(confirmAllFor ?? '')}?`}
        description={
          vi
            ? `Bạn đã tự kiểm và cho đủ ${String(confirmCount)} món dưới đây vào thùng ${confirmParcel?.box.code ?? ''}. Hệ thống ghi là không quét.`
            : `You checked that these ${String(confirmCount)} items are in box ${confirmParcel?.box.code ?? ''}. They are recorded as not scanned.`
        }
        confirmLabel={vi ? `Đủ ${String(confirmCount)} món` : `All ${String(confirmCount)} items`}
        cancelLabel={vi ? 'Kiểm lại' : 'Check again'}
        loading={busy}
        onCancel={() => setConfirmAllFor(null)}
        onConfirm={() => {
          const parcelNo = confirmAllFor
          if (parcelNo == null) return
          void run(
            () => confirmAllParcelItems(groupId, parcelNo, plan.version),
            () => {
              setCode('')
              setScanNote(null)
            },
          ).then(() => setConfirmAllFor(null))
        }}
      >
        <div className="mt-3 max-h-72 space-y-3 overflow-y-auto">
          {confirmLines.map((line) => (
            <div key={line.key}>
              {line.heading ? <p className="text-xs font-semibold text-ink">{line.heading}</p> : null}
              <ul className="mt-1 divide-y divide-line rounded-md border border-line">
                {line.items.map((item) => (
                  <li key={item.sku} className="flex items-baseline justify-between gap-3 px-2.5 py-1.5 text-sm">
                    <span className="min-w-0 font-mono text-xs break-all text-ink">{item.sku}</span>
                    <span className="shrink-0 font-semibold tabular-nums text-ink">×{String(item.quantity)}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </ConfirmDialog>
      <ConfirmDialog
        open={unpackFor != null}
        title={vi ? `Tháo kiện #${String(unpackFor ?? '')}` : `Unpack parcel #${String(unpackFor ?? '')}`}
        description={
          vi
            ? 'Hàng trong kiện trả về kệ. Chọn tình trạng thùng và số vật tư chèn còn dùng lại được.'
            : 'Items go back to the shelf. Choose the box condition and how many fillers can be reused.'
        }
        confirmLabel={vi ? 'Tháo kiện' : 'Unpack'}
        cancelLabel={vi ? 'Huỷ' : 'Cancel'}
        loading={busy}
        confirmDisabled={unpackChoice == null}
        onCancel={() => setUnpackFor(null)}
        onConfirm={() => {
          if (unpackFor == null || unpackChoice == null) return
          const parcelNo = unpackFor
          const recoveredMaterials = Object.entries(recoverQty)
            .filter(([, quantity]) => quantity > 0)
            .map(([materialCode, quantity]) => ({ code: materialCode, quantity }))
          setUnpackFor(null)
          void run(() =>
            unpackParcel(groupId, parcelNo, {
              expectedVersion: plan.version,
              boxCondition: unpackChoice,
              recoveredMaterials,
            }),
          )
        }}
      >
        <fieldset className="mt-3 space-y-1 text-sm">
          <legend className="text-xs font-medium text-ink">{vi ? 'Tình trạng thùng' : 'Box condition'}</legend>
          {unpackCut ? (
            <p className="text-xs text-warning">
              {vi
                ? 'Thùng đã cắt hạ — không dùng lại như thùng nguyên cỡ, tính là thùng hỏng.'
                : 'Box was cut down — it cannot be reused as full size, counted as damaged.'}
            </p>
          ) : null}
          {(['reusable', 'damaged'] as const).map((value) => (
            <div key={value}>
              <Radio
                name="unpack-box-condition"
                checked={unpackChoice === value}
                disabled={unpackCut}
                onChange={() => setUnpackCondition(value)}
                label={value === 'reusable' ? (vi ? 'Thùng còn dùng được' : 'Box reusable') : vi ? 'Thùng hỏng' : 'Box damaged'}
              />
            </div>
          ))}
        </fieldset>
        {(unpackParcelRow?.materials ?? []).some((m) => m.code) ? (
          <div className="mt-3 space-y-1 text-sm">
            <p className="text-xs font-medium text-ink">{vi ? 'Vật tư chèn thu hồi' : 'Fillers recovered'}</p>
            {(unpackParcelRow?.materials ?? []).map((m) => {
              const materialCode = m.code
              if (!materialCode) return null
              return (
                <label key={materialCode} className="flex items-center justify-between gap-2 text-xs">
                  <span>
                    {m.name} ({vi ? 'tối đa' : 'max'} {String(m.quantity)})
                  </span>
                  <Input
                    controlSize="sm"
                    type="number"
                    min={0}
                    max={m.quantity}
                    value={recoverQty[materialCode] ?? 0}
                    onChange={(event) => {
                      const n = Math.max(0, Math.min(m.quantity, Math.floor(Number(event.target.value) || 0)))
                      setRecoverQty((prev) => ({ ...prev, [materialCode]: n }))
                    }}
                    wrapperClassName="w-20"
                    className="w-20"
                  />
                </label>
              )
            })}
          </div>
        ) : null}
      </ConfirmDialog>
      <ConfirmDialog
        open={unsealFor != null}
        title={vi ? `Mở niêm phong kiện #${String(unsealFor ?? '')}` : `Unseal parcel #${String(unsealFor ?? '')}`}
        description={
          vi
            ? 'Kiện quay về chưa niêm phong để đóng lại. Thùng hỏng thì ghi hao hụt, niêm phong lại sẽ lấy thùng mới.'
            : 'The parcel goes back to unsealed. A damaged box is written off and a new one is taken on reseal.'
        }
        confirmLabel={vi ? 'Mở niêm phong' : 'Unseal'}
        cancelLabel={vi ? 'Huỷ' : 'Cancel'}
        loading={busy}
        confirmDisabled={unsealReason === '' || unsealNeedsNote}
        onCancel={() => setUnsealFor(null)}
        onConfirm={() => {
          if (unsealFor == null || unsealReason === '' || unsealNeedsNote) return
          const parcelNo = unsealFor
          const reason = unsealReason
          setUnsealFor(null)
          void run(() =>
            unsealParcel(groupId, parcelNo, {
              expectedVersion: plan.version,
              reason,
              boxCondition: unsealBoxCondition,
              note: unsealNote.trim() || undefined,
            }),
          )
        }}
      >
        <div className="mt-3 space-y-2 text-sm">
          <Select
            label={vi ? 'Lý do' : 'Reason'}
            placeholder={vi ? '— Chọn lý do —' : '— Choose a reason —'}
            value={unsealReason}
            onChange={(next) => setUnsealReason(next as AdjustmentReason | '')}
            options={ADJUSTMENT_REASONS.map((reason) => ({ value: reason, label: vi ? PACKING_REASON_LABELS[reason].vi : PACKING_REASON_LABELS[reason].en }))}
          />
          <Select
            label={vi ? 'Thùng' : 'Box'}
            value={unsealBoxCondition}
            onChange={(next) => setUnsealBoxCondition(next as 'reusable' | 'damaged')}
            options={[
              { value: 'reusable', label: vi ? 'Thùng còn dùng được' : 'Box reusable' },
              { value: 'damaged', label: vi ? 'Thùng hỏng' : 'Box damaged' },
            ]}
          />
          <Input
            label={unsealReason === 'OTHER' ? (vi ? 'Ghi chú (bắt buộc)' : 'Note (required)') : vi ? 'Ghi chú' : 'Note'}
            value={unsealNote}
            onChange={(event) => setUnsealNote(event.target.value)}
            maxLength={500}
          />
        </div>
      </ConfirmDialog>
      {canFinish ? (
        <Button
          disabled={busy}
          onClick={() =>
            void run(
              () => finishPackingSession(groupId, plan.version),
              undefined,
              vi ? 'Chưa hoàn tất đóng gói được' : 'Could not finish packing',
            )
          }
        >
          {vi ? 'Hoàn tất đóng gói' : 'Finish packing'}
        </Button>
      ) : null}
    </div>
  )
}

/** "Kiện 2 lệch cân: cân 1,6 kg, ước tính 1,2 kg (lệch 33%)." */
function weightOffCopy(parcel: PackingPlan['parcels'][number], vi: boolean): string {
  const actual = parcel.actualWeightKg
  const estimatedKg = gToKg(parcel.estimatedWeightG)
  if (actual === null || estimatedKg <= 0) {
    return vi ? `Kiện ${String(parcel.parcelNo)} lệch cân.` : `Parcel ${String(parcel.parcelNo)} weight is off.`
  }
  const pct = Math.round((Math.abs(actual - estimatedKg) / estimatedKg) * 100)
  return vi
    ? `Kiện ${String(parcel.parcelNo)} lệch cân: cân ${formatKg(actual)}, ước tính ${formatKg(estimatedKg)} (lệch ${String(pct)}%).`
    : `Parcel ${String(parcel.parcelNo)} weight is off: ${formatKg(actual)} vs estimated ${formatKg(estimatedKg)} (${String(pct)}% off).`
}

/** Số bước tròn trong ô "Trước khi niêm phong"; xong thì thành dấu tích. */
function StepNo({ n, done }: { n: number; done: boolean }): ReactElement {
  return done ? (
    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-success text-on-primary">
      <Check aria-label="xong" className="h-3 w-3" />
    </span>
  ) : (
    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-line-strong text-xs font-semibold tabular-nums text-ink-muted">
      {String(n)}
    </span>
  )
}
