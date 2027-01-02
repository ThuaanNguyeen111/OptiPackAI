import { uploadProofPhotos } from '../../api/proof-photos.api'
import { useDraft } from '../../lib/draft-store'
import { ProofPhotoPicker } from '../proof/ProofPhotoPicker'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Alert } from '../ui/Alert'
import { Badge } from '../ui/Badge'
import { Button } from '../ui/Button'
import { Card } from '../ui/Card'
import { Checkbox, Radio } from '../ui/Choice'
import { ConfirmDialog } from '../ui/ConfirmDialog'
import { CountInput, Input } from '../ui/Input'
import { SkuBinPicker } from './bin-picker/SkuBinPicker'
import { usePickCatalog, useRefreshOnReturn } from './bin-picker/use-bin-pick'
import { Select } from '../ui/Select'
import { LoadingSkeleton } from '../ui/Spinner'
import { ResultDialog } from '../ui/ResultDialog'
import { Tabs, TabsList, TabsTrigger } from '../ui/Tabs'
import { cn } from '../../lib/cn'
import { returnStatusTone } from '../../lib/stage-colors'
import { WaitingParcels } from './WaitingParcels'
import { displayRef } from '../../utils/displayRef'
import {
  inspectReturn,
  listReturns,
  receiveReturn,
  type PackagingInspectInput,
} from '../../api/returns.api'
import { listSingleUseMaterialCodes } from '../../api/packaging-catalog.api'
import { listShipments, receiveReturnedShipment } from '../../api/shipments.api'
import { GroupSealPhotos } from './GroupSealPhotos'
import { RefundSummary } from '../returns/RefundSummary'
import type { Shipment } from '../../types/shipments'
import { getPackingPlan } from '../../api/packing-plan.api'
import { listSkuBinAssignments, listWarehouseBinLocations, listWarehouseZones } from '../../api/warehouse.api'
import {
  preferredBinIdForSku,
  preferredReturnedPackaging,
  type ReturnedPackagingHint,
} from '../../lib/return-inspect-defaults'
import { formatApiError, getApiErrorCode, getApiErrorDetailList } from '../../lib/api'
import { describeBinPlacementBlock } from '../../lib/bin-placement'
import type {
  BinLocationRecord,
  SkuBinAssignmentRecord,
  WarehouseRecord,
  WarehouseZoneRecord,
} from '../../types/warehouse-admin'
import {
  RETURN_STATUS_LABELS,
  RETURN_TYPE_LABELS,
  type ReturnBoxState,
  type ReturnRequest,
} from '../../types/returns'

type InspectDraft = {
  sellerSku: string
  quantity: number
  result: 'restock' | 'discard'
  binLocationId: string
}

/** Tóm tắt kết quả vừa kiểm — hiện trong hộp "Đã lưu kết quả kiểm" (21/12/2026). */
type InspectSummary = {
  rmaCode: string
  restockQty: number
  discardQty: number
  packaging: { code: string; quantity: number; reused: boolean } | null
}

/** `waiting_decision` chỉ để xem: kiện để riêng, shop chưa chọn giao lại hay nhập kho. */
type QueueMode = 'awaiting_receipt' | 'waiting_decision' | 'received'

function otherBinMessage(err: unknown, vi: boolean): string | null {
  if (getApiErrorCode(err) !== 'WH_SKU_IN_OTHER_BIN') return null
  const codes = [
    ...getApiErrorDetailList(err, 'binCodes'),
    ...getApiErrorDetailList(err, 'bin_codes'),
  ]
  const listed = codes.length > 0 ? ` (${codes.join(', ')})` : ''
  return vi
    ? `SKU này đã nằm ở ô khác${listed}. Vẫn nhập vào ô đã chọn?`
    : `This SKU is already in another bin${listed}. Stock this bin anyway?`
}

const NO_INSPECT_PHOTOS: File[] = []
const NO_BINS: BinLocationRecord[] = []

export function WarehouseReturnsPanel({
  vi,
  warehouses,
  warehouseId,
  refreshToken,
  onCounts,
  isAdmin = false,
}: {
  vi: boolean
  warehouses: WarehouseRecord[]
  warehouseId: string
  refreshToken: number
  onCounts: (count: number) => void
  /** Admin thêm được ô ngay khi hết chỗ, người khác chỉ báo Admin. */
  isAdmin?: boolean
}) {
  const [mode, setMode] = useState<QueueMode>('awaiting_receipt')
  const [receiptSlips, setReceiptSlips] = useState<ReturnRequest[]>([])
  const [receivedSlips, setReceivedSlips] = useState<ReturnRequest[]>([])
  const [waitingSlips, setWaitingSlips] = useState<ReturnRequest[]>([])
  const [returning, setReturning] = useState<Shipment[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [bins, setBins] = useState<BinLocationRecord[]>([])
  const [zones, setZones] = useState<WarehouseZoneRecord[]>([])
  const [assignments, setAssignments] = useState<SkuBinAssignmentRecord[]>([])
  const [fetchedHint, setFetchedHint] = useState<{
    groupId: string
    hint: ReturnedPackagingHint | null
  } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Lỗi thùng / vật tư hoàn hiện ngay trong khối "Thùng / vật tư hoàn" (cạnh chỗ thao tác), không lên đầu trang.
  const [packagingError, setPackagingError] = useState<{ slipId: string; message: string } | null>(null)
  /** (13/11/2026) Ảnh tình trạng hàng hoàn, chưa tải lên. */
  const [inspectPhotos, setInspectPhotos] = useDraft<File[]>(`return-inspect-photos:${selectedId ?? ''}`, NO_INSPECT_PHOTOS)
  /** 23/12/2026 — mã vật liệu chỉ dùng một lần (VD túi niêm phong): kiểm hàng hoàn tự chọn "Không dùng được, bỏ". */
  const [singleUseCodes, setSingleUseCodes] = useState<ReadonlySet<string>>(new Set())
  const [loading, setLoading] = useState(true)
  const [confirmRequest, setConfirmRequest] = useState<{
    message: string
    resolve: (accepted: boolean) => void
  } | null>(null)
  const [inspected, setInspected] = useState<InspectSummary | null>(null)
  const askConfirm = (message: string) =>
    new Promise<boolean>((resolve) => setConfirmRequest({ message, resolve }))
  const answerConfirm = (accepted: boolean) => {
    confirmRequest?.resolve(accepted)
    setConfirmRequest(null)
  }

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [receipt, received, inbound, waiting] = await Promise.all([
        listReturns({ status: 'awaiting_receipt', limit: 100 }),
        listReturns({ status: 'received', limit: 100 }),
        listShipments({ status: 'returning_to_warehouse', limit: 50 }).catch(() => ({
          items: [] as Shipment[],
          total: 0,
          page: 1,
          limit: 50,
        })),
        listReturns({ status: 'waiting_decision', limit: 100 }),
      ])
      void refreshToken
      setWaitingSlips(waiting.items)
      setReceiptSlips(receipt.items)
      setReceivedSlips(received.items)
      setReturning(inbound.items)
      // Chờ nhận = phiếu awaiting_receipt + kiện đang hoàn về kho (cùng hàng đợi nhận).
      onCounts(receipt.total + inbound.items.length + received.total)
      const next = mode === 'received' ? received.items : receipt.items
      setSelectedId((prev) => {
        if (prev && next.some((row) => row.id === prev)) return prev
        return next[0]?.id ?? null
      })
    } catch (err: unknown) {
      setError(formatApiError(err))
    } finally {
      setLoading(false)
    }
  }, [mode, refreshToken, onCounts])

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void load()
    }, 0)
    return () => window.clearTimeout(timer)
  }, [load])

  useEffect(() => {
    let cancelled = false
    // Không tải được thì vẫn kiểm bình thường: máy chủ chặn lúc lưu và mã đó được thêm vào danh sách (reportError).
    void listSingleUseMaterialCodes()
      .then((codes) => {
        if (!cancelled) setSingleUseCodes((current) => new Set([...current, ...codes]))
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (!warehouseId) return
    let cancelled = false
    void Promise.all([
      listWarehouseBinLocations(warehouseId),
      listWarehouseZones(warehouseId),
      listSkuBinAssignments(warehouseId),
    ])
      .then(([binRows, zoneRows, assignmentRows]) => {
        if (cancelled) return
        setBins(binRows.filter((row) => row.isActive))
        setZones(zoneRows.filter((row) => row.isActive))
        setAssignments(assignmentRows)
      })
      .catch(() => {
        if (cancelled) return
        setBins([])
        setZones([])
        setAssignments([])
      })
    return () => {
      cancelled = true
    }
  }, [warehouseId])

  // Admin vừa thêm ô ở thẻ khác: tải lại ô, phần đang kiểm giữ nguyên.
  const refreshOnReturn = useRefreshOnReturn(() => {
    if (!warehouseId) return
    Promise.all([listWarehouseBinLocations(warehouseId), listWarehouseZones(warehouseId)])
      .then(([binRows, zoneRows]) => {
        setBins(binRows.filter((row) => row.isActive))
        setZones(zoneRows.filter((row) => row.isActive))
      })
      .catch(() => undefined)
  })

  const slips = mode === 'received' ? receivedSlips : receiptSlips
  const selected = slips.find((row) => row.id === selectedId) ?? null
  const inspectGroupId = mode === 'received' ? selected?.orderGroupId : undefined
  const packagingHint =
    inspectGroupId && fetchedHint?.groupId === inspectGroupId ? fetchedHint.hint : null

  useEffect(() => {
    if (!inspectGroupId) return
    let cancelled = false
    void getPackingPlan(inspectGroupId)
      .then((plan) => {
        if (cancelled) return
        setFetchedHint({
          groupId: inspectGroupId,
          hint: preferredReturnedPackaging(plan?.parcels),
        })
      })
      .catch(() => {
        if (!cancelled) setFetchedHint({ groupId: inspectGroupId, hint: null })
      })
    return () => {
      cancelled = true
    }
  }, [inspectGroupId])

  async function onReceive(): Promise<void> {
    if (!selected) return
    setBusy(true)
    setError(null)
    try {
      await receiveReturn(selected.id, { expected_version: selected.version })
      setMode('received')
    } catch (err: unknown) {
      setError(formatApiError(err))
    } finally {
      setBusy(false)
    }
  }

  async function onInspect(
    drafts: InspectDraft[],
    packaging?: PackagingInspectInput[],
    boxState?: ReturnBoxState,
  ): Promise<void> {
    if (!selected) return
    let photoUrls: string[] | null = null
    async function send(confirmOtherBin: boolean) {
      if (!selected) return
      // Tải ảnh 1 lần, gửi lại (xác nhận ô khác) thì dùng lại link cũ.
      photoUrls ??= await uploadProofPhotos(inspectPhotos)
      await inspectReturn(selected.id, {
        expected_version: selected.version,
        lines: drafts.map((line) => ({
          seller_sku: line.sellerSku,
          quantity: line.quantity,
          result: line.result,
          ...(line.result === 'restock'
            ? {
                warehouse_id: warehouseId,
                bin_location_id: line.binLocationId,
                confirm_other_bin: confirmOtherBin || undefined,
              }
            : {}),
        })),
        // AOFP-373 — thùng/vật tư thu hồi vào đúng kho đang nhận hàng hoàn.
        ...(packaging && packaging.length > 0 ? { packaging: packaging.map((p) => ({ ...p, warehouse_id: warehouseId || undefined })) } : {}),
        ...(boxState ? { box_state: boxState } : {}),
        photo_urls: photoUrls,
      })
    }
    const slipId = selected.id
    const summary: InspectSummary = {
      rmaCode: selected.rmaCode,
      restockQty: drafts.filter((d) => d.result === 'restock').reduce((sum, d) => sum + d.quantity, 0),
      discardQty: drafts.filter((d) => d.result === 'discard').reduce((sum, d) => sum + d.quantity, 0),
      packaging: packaging?.[0]
        ? { code: packaging[0].material_code, quantity: packaging[0].quantity, reused: packaging[0].grade === 'A' }
        : null,
    }
    const reportError = (err: unknown): void => {
      const code = packaging?.[0]?.material_code
      if (getApiErrorCode(err) === 'PKG_MATERIAL_NOT_REUSABLE' && code) {
        setSingleUseCodes((current) => new Set([...current, code]))
      } else if (getApiErrorCode(err)?.startsWith('PKG_') || getApiErrorCode(err) === 'RMA_BOX_STATE_MISMATCH') {
        setPackagingError({ slipId, message: formatApiError(err) })
      } else {
        setError(formatApiError(err))
      }
    }
    setBusy(true)
    setError(null)
    setPackagingError(null)
    try {
      await send(false)
      setInspectPhotos([])
      setInspected(summary)
      await load()
    } catch (err: unknown) {
      const blocked = describeBinPlacementBlock(err, vi)
      if (blocked) {
        setError(blocked)
        return
      }
      const prompt = otherBinMessage(err, vi)
      if (prompt && (await askConfirm(`${formatApiError(err)} ${prompt}`))) {
        try {
          await send(true)
          setInspectPhotos([])
          setInspected(summary)
          await load()
        } catch (retryErr: unknown) {
          reportError(retryErr)
        }
      } else {
        reportError(err)
      }
    } finally {
      setBusy(false)
    }
  }

  async function onReceiveShipment(shipment: Shipment): Promise<void> {
    setBusy(true)
    setError(null)
    try {
      await receiveReturnedShipment(shipment.id, shipment.version)
      await load()
    } catch (err: unknown) {
      setError(formatApiError(err))
    } finally {
      setBusy(false)
    }
  }

  const modes: { id: QueueMode; vi: string; en: string; count: number }[] = [
    {
      id: 'awaiting_receipt',
      vi: 'Chờ nhận',
      en: 'To receive',
      count: receiptSlips.length + returning.length,
    },
    { id: 'waiting_decision', vi: 'Chờ quyết định', en: 'On hold', count: waitingSlips.length },
    {
      id: 'received',
      vi: 'Chờ kiểm',
      en: 'To inspect',
      count: receivedSlips.length,
    },
  ]

  return (
    <Card padded>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold text-ink">
            {vi ? 'Phiếu trả hàng' : 'Return slips'}
          </h2>
          <p className="text-sm text-ink-muted">
            {vi
              ? 'Nhận kiện hoàn / phiếu trả về kho, rồi kiểm từng SKU: nhập lại ô bán hoặc loại bỏ.'
              : 'Receive return parcels and slips, then inspect each SKU: restock or discard.'}
          </p>
        </div>
        <Tabs value={mode} onValueChange={(next) => setMode(next as QueueMode)}>
          <TabsList variant="segmented" className="max-sm:gap-0">
            {modes.map((item) => (
              <TabsTrigger key={item.id} value={item.id} className="max-sm:!px-2 max-sm:text-xs">
                {vi ? item.vi : item.en}
                {` (${String(item.count)})`}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      </div>

      {warehouses.length > 0 && !warehouseId ? (
        <Alert tone="warning" className="mt-3">
          {vi
            ? 'Chọn kho ở thanh phía trên trước khi nhập lại ô.'
            : 'Pick a warehouse above before restocking a bin.'}
        </Alert>
      ) : null}
      {error ? (
        <Alert tone="danger" className="mt-3">
          {error}
        </Alert>
      ) : null}
      {loading ? (
        <LoadingSkeleton label={vi ? 'Đang tải phiếu…' : 'Loading slips…'} rows={4} className="mt-4" />
      ) : null}
      {!loading && mode === 'awaiting_receipt' && returning.length > 0 ? (
        <ul className="mt-3 space-y-1">
          {returning.map((shipment) => (
            <li
              key={shipment.id}
              className="flex items-center justify-between gap-2 rounded-md border border-line px-3 py-2 text-sm"
            >
              <span className="min-w-0">
                <span className="font-mono">
                  {displayRef(shipment.trackingCode, vi ? 'Chưa tạo vận đơn' : 'No tracking code')}
                </span>
                <span className="mt-0.5 block text-xs text-ink-muted">
                  {vi ? 'Kiện giao thất bại hoàn về kho' : 'Failed delivery returning to warehouse'}
                </span>
              </span>
              <Button size="sm" disabled={busy} onClick={() => void onReceiveShipment(shipment)}>
                {vi ? 'Nhận hàng hoàn' : 'Receive return'}
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      {loading ? null : mode === 'waiting_decision' ? <WaitingParcels slips={waitingSlips} vi={vi} /> : slips.length === 0 ? (
        mode === 'awaiting_receipt' && returning.length > 0 ? null : (
          <p className="mt-4 text-sm text-ink-muted">
            {mode === 'awaiting_receipt'
              ? vi
                ? 'Không có kiện hoặc phiếu chờ nhận.'
                : 'Nothing waiting to be received.'
              : vi
                ? 'Không có phiếu ở bước này.'
                : 'No slips in this step.'}
          </p>
        )
      ) : (
        <div className="mt-4 space-y-4">
          {slips.length > 1 ? (
            <ul className="flex gap-1 overflow-x-auto pb-0.5 [scrollbar-width:thin]">
              {slips.map((row) => (
                <li key={row.id} className="shrink-0">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setSelectedId(row.id)}
                    aria-pressed={row.id === selectedId}
                    className={cn(
                      'h-auto flex-col items-start gap-0 px-2.5 py-1.5 text-left text-ink',
                      row.id === selectedId && 'bg-primary-soft hover:bg-primary-soft',
                    )}
                  >
                    <span className="font-mono text-xs font-semibold">
                      {displayRef(row.rmaCode)}
                    </span>
                    <span className="text-xs font-normal text-ink-muted">
                      {RETURN_TYPE_LABELS[row.type]
                        ? vi
                          ? RETURN_TYPE_LABELS[row.type]?.vi
                          : RETURN_TYPE_LABELS[row.type]?.en
                        : row.type}
                    </span>
                  </Button>
                </li>
              ))}
            </ul>
          ) : null}
          {selected ? (
            <div className="space-y-4">
              <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-line pt-4">
                <p className="font-mono text-base font-semibold text-ink">
                  {displayRef(selected.rmaCode)}
                </p>
                <Badge tone={returnStatusTone(selected.status)}>
                  {RETURN_STATUS_LABELS[selected.status]
                    ? vi
                      ? RETURN_STATUS_LABELS[selected.status]?.vi
                      : RETURN_STATUS_LABELS[selected.status]?.en
                    : selected.status}
                </Badge>
                <p className="min-w-0 truncate text-sm text-ink-muted">
                  {RETURN_TYPE_LABELS[selected.type]
                    ? vi
                      ? RETURN_TYPE_LABELS[selected.type]?.vi
                      : RETURN_TYPE_LABELS[selected.type]?.en
                    : selected.type}
                  {' · '}
                  <span className="font-mono">{displayRef(selected.orderGroupCode)}</span>
                </p>
              </div>
              <RefundSummary slip={selected} vi={vi} className="max-w-md" />
              <GroupSealPhotos groupId={selected.orderGroupId} vi={vi} />
              {mode === 'awaiting_receipt' ? (
                <div className="space-y-3">
                  <ul className="space-y-1">
                    {selected.items.map((item) => (
                      <li key={item.sellerSku} className="text-sm">
                        <span className="font-mono font-semibold">{item.sellerSku}</span>
                        <span className="text-ink-muted"> × {item.quantity}</span>
                        {item.reasonLabel ? (
                          <span className="text-ink-muted"> · {item.reasonLabel}</span>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                  <Button loading={busy} onClick={() => void onReceive()}>
                    {vi ? 'Đã nhận hàng về kho' : 'Mark received'}
                  </Button>
                </div>
              ) : (
                <InspectForm
                  key={`${selected.id}:${String(selected.version)}`}
                  vi={vi}
                  items={selected.items}
                  refundable={selected.type === 'return_refund'}
                  warehouseId={warehouseId}
                  isAdmin={isAdmin}
                  bins={warehouseId ? bins : NO_BINS}
                  zones={zones}
                  onLeave={refreshOnReturn}
                  assignments={assignments}
                  packagingHint={packagingHint}
                  singleUseCodes={singleUseCodes}
                  busy={busy}
                  photos={
                    <ProofPhotoPicker
                      vi={vi}
                      files={inspectPhotos}
                      onChange={setInspectPhotos}
                      disabled={busy}
                      label={vi ? 'Ảnh tình trạng' : 'Condition photos'}
                    />
                  }
                  onError={setError}
                  packagingError={packagingError?.slipId === selected.id ? packagingError.message : null}
                  onPackagingEdit={() => setPackagingError(null)}
                  onSubmit={onInspect}
                />
              )}
            </div>
          ) : null}
        </div>
      )}
      <ConfirmDialog
        open={confirmRequest !== null}
        title={vi ? 'SKU đã nằm ở ô khác' : 'SKU already in another bin'}
        description={confirmRequest?.message ?? ''}
        confirmLabel={vi ? 'Vẫn nhập vào ô này' : 'Stock this bin'}
        cancelLabel={vi ? 'Hủy' : 'Cancel'}
        onConfirm={() => answerConfirm(true)}
        onCancel={() => answerConfirm(false)}
      />
      {inspected ? (
        <ResultDialog
          tone="success"
          title={vi ? 'Đã lưu kết quả kiểm' : 'Inspection saved'}
          message={
            vi
              ? `Phiếu ${displayRef(inspected.rmaCode)} đã kiểm xong.`
              : `Slip ${displayRef(inspected.rmaCode)} has been inspected.`
          }
          okLabel={vi ? 'Đã rõ' : 'OK'}
          closeLabel={vi ? 'Đóng' : 'Close'}
          onClose={() => setInspected(null)}
        >
          <ul className="space-y-1 text-sm text-ink">
            {inspected.restockQty > 0 ? (
              <li>
                {vi
                  ? `${String(inspected.restockQty)} cái nhập lại ô bán.`
                  : `${String(inspected.restockQty)} restocked.`}
              </li>
            ) : null}
            {inspected.discardQty > 0 ? (
              <li>
                {vi
                  ? `${String(inspected.discardQty)} cái loại bỏ.`
                  : `${String(inspected.discardQty)} discarded.`}
              </li>
            ) : null}
            {inspected.packaging ? (
              <li>
                {vi
                  ? `Thùng ${inspected.packaging.code} × ${String(inspected.packaging.quantity)}: ${inspected.packaging.reused ? 'nhập vào tồn' : 'bỏ'}.`
                  : `Carton ${inspected.packaging.code} × ${String(inspected.packaging.quantity)}: ${inspected.packaging.reused ? 'added to stock' : 'discarded'}.`}
              </li>
            ) : null}
          </ul>
        </ResultDialog>
      ) : null}
    </Card>
  )
}

function InspectForm({
  vi,
  items,
  refundable,
  warehouseId,
  isAdmin,
  bins,
  zones,
  onLeave,
  assignments,
  packagingHint,
  singleUseCodes,
  busy,
  photos,
  onError,
  packagingError,
  onPackagingEdit,
  onSubmit,
}: {
  vi: boolean
  items: ReturnRequest['items']
  /** Phiếu có hoàn tiền cho khách: báo rõ món loại bỏ có được hoàn không. */
  refundable: boolean
  warehouseId: string
  isAdmin: boolean
  bins: BinLocationRecord[]
  zones: WarehouseZoneRecord[]
  onLeave: () => void
  assignments: SkuBinAssignmentRecord[]
  packagingHint: ReturnedPackagingHint | null
  singleUseCodes: ReadonlySet<string>
  busy: boolean
  photos?: ReactNode
  onError: (message: string) => void
  packagingError: string | null
  onPackagingEdit: () => void
  onSubmit: (drafts: InspectDraft[], packaging?: PackagingInspectInput[], boxState?: ReturnBoxState) => Promise<void>
}) {
  const catalog = usePickCatalog()
  // Lỗi kiểm tra ngay trên form (chưa gửi lên máy chủ) cũng hiện trong khối thùng / vật tư, cạnh chỗ thao tác.
  const [localPackagingError, setLocalPackagingError] = useState<string | null>(null)
  const editPackaging = (): void => {
    setLocalPackagingError(null)
    onPackagingEdit()
  }
  const firstBoxRef = useRef<HTMLInputElement>(null)
  const [materialCode, setMaterialCode] = useState('')
  const [materialTouched, setMaterialTouched] = useState(false)
  const [materialQty, setMaterialQty] = useState(1)
  const [materialUsable, setMaterialUsable] = useState(true)
  const [labelRemoved, setLabelRemoved] = useState(false)
  // Thùng về có phải thùng của shop không (21/12/2026). Không phải (khách tự đóng) thì không nhập gì vào tồn.
  const [packagingMine, setPackagingMine] = useState(true)
  // Nhân viên đã tự chọn "Khách gửi về bằng". Có mã thùng thì tính là đã chọn; chưa có cả hai thì không cho lưu,
  // vì phiếu bỏ trống bị tính như mất thùng (lỗ dư tiền thùng, tồn thùng thiếu).
  const [boxChosen, setBoxChosen] = useState(false)
  const [drafts, setDrafts] = useState<InspectDraft[]>(() =>
    items.map((item) => ({
      sellerSku: item.sellerSku,
      quantity: item.quantity,
      result: 'restock',
      binLocationId: preferredBinIdForSku(item.sellerSku, assignments, new Set(bins.map((bin) => bin.id))),
    })),
  )
  const shownMaterialCode = materialTouched
    ? materialCode
    : materialCode || packagingHint?.materialCode || ''
  const shownMaterialQty = materialTouched ? materialQty : (packagingHint?.quantity ?? materialQty)
  // Vật liệu dùng một lần: luôn là "bỏ", không cho chọn dùng lại (đổi sang mã khác thì trở về lựa chọn trước).
  const singleUse = singleUseCodes.has(shownMaterialCode.trim())
  const usable = materialUsable && !singleUse
  // Cùng một câu trả lời với "Còn dùng lại được không?" bên dưới, nên đổi một bên thì bên kia đổi theo.
  const boxState: ReturnBoxState | undefined = !packagingMine
    ? 'other_packaging'
    : !boxChosen && !shownMaterialCode.trim()
      ? undefined
      : usable
        ? 'own_reusable'
        : 'own_damaged'
  const chooseBoxMessage = vi ? 'Chọn khách gửi về bằng gì.' : 'Choose how the customer sent it back.'
  // Mã thùng của kiện tải về trễ cũng tính là đã chọn, nên lỗi "chưa chọn" phải tắt theo.
  const missingChoice = localPackagingError === chooseBoxMessage && !boxState
  const shownPackagingError = (localPackagingError === chooseBoxMessage ? null : localPackagingError) ?? packagingError
  const chooseBox = (next: ReturnBoxState): void => {
    editPackaging()
    setBoxChosen(true)
    setPackagingMine(next !== 'other_packaging')
    if (next !== 'other_packaging') setMaterialUsable(next === 'own_reusable')
  }
  const filledDrafts = drafts.map((row) =>
    row.binLocationId
      ? row
      : { ...row, binLocationId: preferredBinIdForSku(row.sellerSku, assignments, new Set(bins.map((bin) => bin.id))) },
  )

  // Kho tự gõ mã thì không còn là mã lấy từ kiện đã đóng.
  const fromParcel = Boolean(shownMaterialCode) && !materialTouched && packagingMine
  const restockQty = filledDrafts.reduce((sum, line) => (line.result === 'restock' ? sum + line.quantity : sum), 0)
  const discardQty = filledDrafts.reduce((sum, line) => (line.result === 'discard' ? sum + line.quantity : sum), 0)

  return (
    <div className="space-y-5">
      <ul className="divide-y divide-line border-y border-line">
        {filledDrafts.map((line, index) => {
          const item = items[index]
          return (
            <li
              key={line.sellerSku}
              className="grid gap-x-6 gap-y-3 py-4 lg:grid-cols-[minmax(0,15rem)_minmax(0,16rem)_minmax(0,1fr)]"
            >
              <div className="min-w-0">
                {item?.name ? <p className="text-sm font-semibold text-ink">{item.name}{item.variation ? <span className="font-normal text-ink-muted"> · {item.variation}</span> : null}</p> : null}
                <p className={cn('font-mono text-sm break-all', item?.name ? 'mt-0.5 text-ink-muted' : 'font-semibold text-ink')}>{line.sellerSku}</p>
                <p className="mt-1 text-sm text-ink-muted">
                  <span className="font-medium tabular-nums text-ink">× {line.quantity}</span>
                  {item?.reasonLabel ? ` · ${item.reasonLabel}` : ''}
                </p>
              </div>
              <Select
                label={vi ? 'Kết quả kiểm' : 'Result'}
                aria-label={`${vi ? 'Kết quả kiểm' : 'Result'} ${line.sellerSku}`}
                value={line.result}
                onChange={(value) =>
                  setDrafts((current) =>
                    current.map((row, i) =>
                      i === index ? { ...row, result: value as InspectDraft['result'] } : row,
                    ),
                  )
                }
                options={[
                  { value: 'restock', label: vi ? 'Nhập lại ô bán' : 'Restock' },
                  { value: 'discard', label: vi ? 'Loại bỏ' : 'Discard' },
                ]}
              />
              {line.result === 'restock' ? (
                <div className="flex min-w-0 flex-col gap-1">
                  <span className="text-sm font-medium text-ink">
                    {vi ? 'Ô nhập lại' : 'Restock bin'}
                  </span>
                  <SkuBinPicker
                    aria-label={`${vi ? 'Ô nhập lại' : 'Restock bin'} ${line.sellerSku}`}
                    vi={vi}
                    warehouseId={warehouseId}
                    isAdmin={isAdmin}
                    item={{ sellerSku: line.sellerSku, name: item?.name }}
                    catalog={catalog}
                    mode="return"
                    qty={line.quantity}
                    value={line.binLocationId}
                    onChange={(value) =>
                      setDrafts((current) =>
                        current.map((row, i) =>
                          i === index ? { ...row, binLocationId: value } : row,
                        ),
                      )
                    }
                    bins={bins}
                    zones={zones}
                    assignments={assignments}
                    onLeave={onLeave}
                  />
                  <p className="text-xs text-ink-muted">
                    {line.binLocationId
                      ? vi
                        ? 'Ô đầy thì phần dư tự vào Khu lưu trữ.'
                        : 'Overflow goes to storage if the bin is full.'
                      : vi
                        ? 'SKU chưa gán ô — chọn ô trống hoặc ô đúng mã.'
                        : 'No home bin — pick an empty or matching bin.'}
                  </p>
                </div>
              ) : refundable ? (
                <p className="text-sm text-ink lg:pt-7">
                  {item?.shopFault
                    ? vi
                      ? 'Lỗi của shop: khách vẫn được hoàn tiền.'
                      : 'Shop at fault: the customer is still refunded.'
                    : vi
                      ? 'Hàng hỏng: khách không được hoàn tiền món này.'
                      : 'Damaged: the customer is not refunded for this item.'}
                </p>
              ) : null}
            </li>
          )
        })}
      </ul>
      <div className="grid gap-x-10 gap-y-6 lg:grid-cols-2">
        <div>{photos}</div>
        <section className="space-y-4" aria-label={vi ? 'Thùng / vật tư hoàn' : 'Returned packaging'}>
          <div>
            <h3 className="text-sm font-semibold text-ink">
              {vi ? 'Thùng / vật tư hoàn' : 'Returned packaging'}
            </h3>
            <p className="mt-0.5 text-xs text-ink-muted">
              {fromParcel
                ? vi
                  ? 'Từ kiện đã đóng — sửa nếu khác.'
                  : 'From the packed parcel — edit if different.'
                : vi
                  ? 'Chọn khách gửi về bằng gì. Mã thùng chỉ bắt buộc khi thùng còn tốt.'
                  : 'Choose how the customer sent it back. The carton code is only required when the carton is still good.'}
            </p>
          </div>
          <fieldset className="space-y-2" aria-describedby={missingChoice ? 'returned-box-error' : undefined}>
            <legend className="text-sm font-medium text-ink">
              {vi ? 'Khách gửi về bằng' : 'The customer sent it back in'}
            </legend>
            {/* Màn cảm ứng: mỗi dòng cao 44px cho dễ chạm. */}
            <div className="flex flex-col items-start sm:gap-2 [&_label]:min-h-11 sm:[&_label]:min-h-0">
              <Radio
                ref={firstBoxRef}
                name="returned-box-state"
                label={vi ? 'Thùng của shop, còn tốt' : 'Our carton, still good'}
                checked={boxState === 'own_reusable'}
                disabled={singleUse}
                onChange={() => chooseBox('own_reusable')}
              />
              <Radio
                name="returned-box-state"
                label={vi ? 'Thùng của shop, đã hỏng' : 'Our carton, damaged'}
                checked={boxState === 'own_damaged'}
                onChange={() => chooseBox('own_damaged')}
              />
              <Radio
                name="returned-box-state"
                label={vi ? 'Bao bì khác' : 'Other packaging'}
                checked={boxState === 'other_packaging'}
                onChange={() => chooseBox('other_packaging')}
              />
            </div>
            {missingChoice ? (
              <div id="returned-box-error">
                <Alert tone="danger">{chooseBoxMessage}</Alert>
              </div>
            ) : null}
          </fieldset>
          {!packagingMine ? (
            <p className="text-sm text-ink-muted">
              {vi
                ? 'Không nhập thùng nào vào tồn.'
                : 'No carton is added to stock.'}
            </p>
          ) : (
            <>
              <div className="flex flex-wrap items-end gap-3">
                <Input
                  label={vi ? 'Mã' : 'Code'}
                  aria-label={vi ? 'Mã thùng hoặc vật tư' : 'Material code'}
                  value={shownMaterialCode}
                  onChange={(event) => {
                    editPackaging()
                    setMaterialTouched(true)
                    setMaterialCode(event.target.value.toUpperCase())
                  }}
                  placeholder="CTN-009"
                  controlSize="sm"
                  className="w-40 font-mono sm:w-56"
                />
                <CountInput
                  label={vi ? 'Số lượng' : 'Qty'}
                  aria-label={vi ? 'Số lượng vật tư hoàn' : 'Material quantity'}
                  min={1}
                  value={shownMaterialQty}
                  onChange={(event) => {
                    setMaterialTouched(true)
                    setMaterialQty(Number(event.target.value) || 1)
                  }}
                  controlSize="sm"
                  className="w-20"
                />
              </div>
              <fieldset className="space-y-2">
                <legend className="text-sm font-medium text-ink">
                  {vi ? 'Còn dùng lại được không?' : 'Can it be used again?'}
                </legend>
                <div className="flex flex-col items-start gap-x-6 sm:flex-row sm:flex-wrap sm:gap-y-2 [&_label]:min-h-11 sm:[&_label]:min-h-0">
                  <Radio
                    name="returned-packaging-usable"
                    label={vi ? 'Dùng lại được, nhập vào tồn' : 'Usable, add to stock'}
                    checked={boxState === 'own_reusable'}
                    disabled={singleUse}
                    onChange={() => chooseBox('own_reusable')}
                  />
                  <Radio
                    name="returned-packaging-usable"
                    label={vi ? 'Không dùng được, bỏ' : 'Not usable, discard'}
                    checked={boxState === 'own_damaged'}
                    onChange={() => {
                      if (singleUse) return
                      chooseBox('own_damaged')
                    }}
                  />
                </div>
                {singleUse ? (
                  <Alert tone="warning">
                    <p className="font-semibold">
                      {vi
                        ? `${shownMaterialCode.trim()} không tái sử dụng được`
                        : `${shownMaterialCode.trim()} cannot be reused`}
                    </p>
                    <p className="mt-0.5">
                      {vi
                        ? 'Vật liệu này chỉ dùng một lần, nên hệ thống tự chọn "Không dùng được, bỏ" và không cộng vào tồn. Không thể chuyển sang "Dùng lại được".'
                        : 'This material is single-use, so it is set to "Not usable, discard" and not added to stock. It cannot be switched to "Usable".'}
                    </p>
                  </Alert>
                ) : null}
                {boxState === 'own_reusable' ? (
                  <div className="[&_label]:min-h-11 sm:[&_label]:min-h-0">
                    <Checkbox
                      label={vi ? 'Đã gỡ nhãn vận chuyển cũ' : 'Old shipping label removed'}
                      checked={labelRemoved}
                      onChange={(event) => {
                        editPackaging()
                        setLabelRemoved(event.target.checked)
                      }}
                    />
                  </div>
                ) : null}
              </fieldset>
            </>
          )}
          {shownPackagingError ? (
            <Alert tone="danger">{shownPackagingError}</Alert>
          ) : null}
        </section>
      </div>
      <div className="sticky bottom-0 z-10 flex flex-wrap items-center justify-between gap-3 border-t border-line bg-surface py-3">
        <p className="text-sm text-ink-muted">
          {vi ? 'Nhập lại ' : 'Restock '}
          <span className="font-medium tabular-nums text-ink">{restockQty}</span>
          {vi ? ' cái · Loại bỏ ' : ' · Discard '}
          <span className="font-medium tabular-nums text-ink">{discardQty}</span>
          {vi ? ' cái' : ''}
        </p>
        <Button
          loading={busy}
          onClick={() => {
            if (filledDrafts.some((line) => line.result === 'restock' && !line.binLocationId)) {
              onError(vi ? 'Nhập lại kho phải chọn ô.' : 'Restock needs a bin.')
              return
            }
            if (!boxState) {
              setLocalPackagingError(chooseBoxMessage)
              // Đưa về đúng câu còn thiếu: trên điện thoại khối này có thể nằm ngoài màn hình.
              firstBoxRef.current?.focus()
              return
            }
            const code = packagingMine ? shownMaterialCode.trim() : ''
            if (code && usable && !labelRemoved) {
              setLocalPackagingError(
                vi
                  ? 'Thùng dùng lại được phải xác nhận đã gỡ nhãn cũ.'
                  : 'A reusable item needs the old label removed.',
              )
              return
            }
            if (boxState === 'own_reusable' && !code) {
              setLocalPackagingError(
                vi
                  ? 'Thùng của shop còn tốt thì nhập mã thùng để cộng lại vào tồn.'
                  : 'Enter the carton code so a good carton goes back to stock.',
              )
              return
            }
            setLocalPackagingError(null)
            const packaging = code
              ? [
                  {
                    material_code: code,
                    quantity: shownMaterialQty,
                    // BE vẫn nhận mã hạng (app mobile dùng): A = dùng lại được, C = bỏ.
                    grade: usable ? ('A' as const) : ('C' as const),
                    ...(usable ? { old_label_removed: true } : {}),
                  },
                ]
              : undefined
            void onSubmit(filledDrafts, packaging, boxState)
          }}
        >
          {vi ? 'Lưu kết quả kiểm' : 'Save inspection'}
        </Button>
      </div>
    </div>
  )
}
