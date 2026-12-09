import { uploadProofPhotos } from '../../api/proof-photos.api'
import { useDraft } from '../../lib/draft-store'
import { ProofPhotoPicker } from '../proof/ProofPhotoPicker'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Alert } from '../ui/Alert'
import { Button } from '../ui/Button'
import { Card } from '../ui/Card'
import { Checkbox, Radio } from '../ui/Choice'
import { ConfirmDialog } from '../ui/ConfirmDialog'
import { Input, NumberInput } from '../ui/Input'
import { BinGridPicker, type BinGridOption } from '../ui/BinGridPicker'
import { Select } from '../ui/Select'
import { LoadingSkeleton } from '../ui/Spinner'
import { Tabs, TabsList, TabsTrigger } from '../ui/Tabs'
import { cn } from '../../lib/cn'
import { displayRef } from '../../utils/displayRef'
import {
  inspectReturn,
  listQuarantine,
  listReturns,
  receiveReturn,
  resolveQuarantine,
  type PackagingInspectInput,
} from '../../api/returns.api'
import { listShipments, receiveReturnedShipment } from '../../api/shipments.api'
import { GroupSealPhotos } from './GroupSealPhotos'
import type { Shipment } from '../../types/shipments'
import { listSkuBinAssignments, listWarehouseBinLocations, listWarehouseZones } from '../../api/warehouse.api'
import { toBinGridOptions } from '../../lib/bin-grid-options'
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
  type QuarantineLine,
  type ReturnRequest,
} from '../../types/returns'

type InspectDraft = {
  sellerSku: string
  quantity: number
  result: 'restock' | 'quarantine' | 'discard'
  binLocationId: string
}

type QueueMode = 'awaiting_receipt' | 'received' | 'quarantine'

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

export function WarehouseReturnsPanel({
  vi,
  warehouses,
  warehouseId,
  refreshToken,
  onCounts,
}: {
  vi: boolean
  warehouses: WarehouseRecord[]
  warehouseId: string
  refreshToken: number
  onCounts: (count: number) => void
}) {
  const [mode, setMode] = useState<QueueMode>('awaiting_receipt')
  const [receiptSlips, setReceiptSlips] = useState<ReturnRequest[]>([])
  const [receivedSlips, setReceivedSlips] = useState<ReturnRequest[]>([])
  const [quarantine, setQuarantine] = useState<QuarantineLine[]>([])
  const [returning, setReturning] = useState<Shipment[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [bins, setBins] = useState<BinLocationRecord[]>([])
  const [zones, setZones] = useState<WarehouseZoneRecord[]>([])
  const [assignments, setAssignments] = useState<SkuBinAssignmentRecord[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  /** (13/11/2026) Ảnh tình trạng hàng hoàn, chưa tải lên. */
  const [inspectPhotos, setInspectPhotos] = useDraft<File[]>(`return-inspect-photos:${selectedId ?? ''}`, NO_INSPECT_PHOTOS)
  const [loading, setLoading] = useState(true)
  const [confirmRequest, setConfirmRequest] = useState<{
    message: string
    resolve: (accepted: boolean) => void
  } | null>(null)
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
      const [receipt, received, held, inbound] = await Promise.all([
        listReturns({ status: 'awaiting_receipt', limit: 100 }),
        listReturns({ status: 'received', limit: 100 }),
        listQuarantine(),
        listShipments({ status: 'returning_to_warehouse', limit: 50 }).catch(() => ({
          items: [] as Shipment[],
          total: 0,
          page: 1,
          limit: 50,
        })),
      ])
      void refreshToken
      setReceiptSlips(receipt.items)
      setReceivedSlips(received.items)
      setQuarantine(held)
      setReturning(inbound.items)
      onCounts(receipt.total + received.total + held.length)
      const next = mode === 'received' ? received.items : receipt.items
      setSelectedId((prev) => {
        if (mode === 'quarantine') return null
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

  const slips = mode === 'received' ? receivedSlips : receiptSlips
  const selected = slips.find((row) => row.id === selectedId) ?? null
  const binOptions = useMemo(
    () => (warehouseId ? toBinGridOptions(bins, zones, assignments) : []),
    [warehouseId, bins, zones, assignments],
  )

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
        photo_urls: photoUrls,
      })
    }
    setBusy(true)
    setError(null)
    try {
      await send(false)
      setInspectPhotos([])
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
          await load()
        } catch (retryErr: unknown) {
          setError(formatApiError(retryErr))
        }
      } else {
        setError(formatApiError(err))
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

  async function onResolve(
    line: QuarantineLine,
    action: 'restock' | 'discard',
    binLocationId: string,
  ): Promise<void> {
    if (action === 'restock' && !binLocationId) {
      setError(vi ? 'Nhập lại kho phải chọn ô.' : 'Restock needs a bin.')
      return
    }
    async function send(confirmOtherBin: boolean) {
      await resolveQuarantine(line.returnId, line.lineIndex, {
        action,
        ...(action === 'restock'
          ? {
              warehouse_id: warehouseId,
              bin_location_id: binLocationId,
              confirm_other_bin: confirmOtherBin || undefined,
            }
          : {}),
      })
    }
    setBusy(true)
    setError(null)
    try {
      await send(false)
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
          await load()
        } catch (retryErr: unknown) {
          setError(formatApiError(retryErr))
        }
      } else {
        setError(formatApiError(err))
      }
    } finally {
      setBusy(false)
    }
  }

  const modes: { id: QueueMode; vi: string; en: string; count: number }[] = [
    {
      id: 'awaiting_receipt',
      vi: 'Chờ nhận',
      en: 'To receive',
      count: receiptSlips.length,
    },
    {
      id: 'received',
      vi: 'Chờ kiểm',
      en: 'To inspect',
      count: receivedSlips.length,
    },
    {
      id: 'quarantine',
      vi: 'Cách ly',
      en: 'Quarantine',
      count: quarantine.length,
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
              ? 'Nhận hàng về kho, kiểm từng SKU, rồi xử lý hàng cách ly.'
              : 'Receive the parcel, inspect each SKU, then clear quarantine.'}
          </p>
        </div>
        <Tabs value={mode} onValueChange={(next) => setMode(next as QueueMode)}>
          <TabsList variant="segmented">
            {modes.map((item) => (
              <TabsTrigger key={item.id} value={item.id}>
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
      {returning.length > 0 ? (
        <ul className="mt-3 space-y-1">
          {returning.map((shipment) => (
            <li
              key={shipment.id}
              className="flex items-center justify-between gap-2 rounded-md border border-line px-3 py-2 text-sm"
            >
              <span className="font-mono">{displayRef(shipment.trackingCode, vi ? 'Chưa tạo vận đơn' : 'No tracking code')}</span>
              <Button size="sm" disabled={busy} onClick={() => void onReceiveShipment(shipment)}>
                {vi ? 'Nhận hàng hoàn' : 'Receive return'}
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      {loading ? null : mode === 'quarantine' ? (
        <ul className="mt-4 space-y-2">
          {quarantine.length === 0 ? (
            <li className="text-sm text-ink-muted">
              {vi ? 'Không có hàng cách ly.' : 'No quarantined lines.'}
            </li>
          ) : (
            quarantine.map((line) => (
              <QuarantineRow
                key={`${line.returnId}-${String(line.lineIndex)}`}
                vi={vi}
                line={line}
                bins={binOptions}
                busy={busy}
                onResolve={onResolve}
              />
            ))
          )}
        </ul>
      ) : slips.length === 0 ? (
        <p className="mt-4 text-sm text-ink-muted">
          {vi ? 'Không có phiếu ở bước này.' : 'No slips in this step.'}
        </p>
      ) : (
        <div className="mt-4 grid gap-4 lg:grid-cols-[240px_minmax(0,1fr)]">
          <ul className="space-y-1">
            {slips.map((row) => (
              <li key={row.id}>
                <Button
                  variant="ghost"
                  onClick={() => setSelectedId(row.id)}
                  aria-pressed={row.id === selectedId}
                  className={cn(
                    'h-auto w-full flex-col items-start gap-0 py-2 text-left text-ink',
                    row.id === selectedId && 'bg-primary-soft hover:bg-primary-soft',
                  )}
                >
                  <span className="font-mono text-sm font-semibold">
                    {displayRef(row.rmaCode)}
                  </span>
                  <span className="mt-0.5 block text-xs font-normal text-ink-muted">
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
          {selected ? (
            <div className="space-y-3">
              <p className="text-sm text-ink-muted">
                {RETURN_STATUS_LABELS[selected.status]
                  ? vi
                    ? RETURN_STATUS_LABELS[selected.status]?.vi
                    : RETURN_STATUS_LABELS[selected.status]?.en
                  : selected.status}
                {' · '}
                {displayRef(selected.orderGroupCode)}
              </p>
              <ul className="space-y-2">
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
              <GroupSealPhotos groupId={selected.orderGroupId} vi={vi} />
              {mode === 'awaiting_receipt' ? (
                <Button loading={busy} onClick={() => void onReceive()}>
                  {vi ? 'Đã nhận hàng về kho' : 'Mark received'}
                </Button>
              ) : (
                <div className="space-y-3">
                  <ProofPhotoPicker
                    vi={vi}
                    files={inspectPhotos}
                    onChange={setInspectPhotos}
                    disabled={busy}
                    label={vi ? 'Ảnh tình trạng hàng' : 'Item condition photo'}
                  />
                  <InspectForm
                    key={`${selected.id}:${String(selected.version)}`}
                    vi={vi}
                    items={selected.items}
                    bins={binOptions}
                    busy={busy}
                    onError={setError}
                    onSubmit={onInspect}
                  />
                </div>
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
    </Card>
  )
}

function InspectForm({
  vi,
  items,
  bins,
  busy,
  onError,
  onSubmit,
}: {
  vi: boolean
  items: ReturnRequest['items']
  bins: BinGridOption[]
  busy: boolean
  onError: (message: string) => void
  onSubmit: (drafts: InspectDraft[], packaging?: PackagingInspectInput[]) => Promise<void>
}) {
  const [materialCode, setMaterialCode] = useState('')
  const [materialQty, setMaterialQty] = useState(1)
  const [materialUsable, setMaterialUsable] = useState(true)
  const [labelRemoved, setLabelRemoved] = useState(false)
  const [drafts, setDrafts] = useState<InspectDraft[]>(() =>
    items.map((item) => ({
      sellerSku: item.sellerSku,
      quantity: item.quantity,
      result: 'restock',
      binLocationId: '',
    })),
  )

  return (
    <div className="space-y-2">
      {drafts.map((line, index) => (
        <div key={line.sellerSku} className="grid gap-2 sm:grid-cols-3">
          <p className="self-center font-mono text-xs">{line.sellerSku}</p>
          <Select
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
              { value: 'quarantine', label: vi ? 'Cách ly' : 'Quarantine' },
              { value: 'discard', label: vi ? 'Loại bỏ' : 'Discard' },
            ]}
          />
          {line.result === 'restock' ? (
            <BinGridPicker
              aria-label={`${vi ? 'Ô nhập lại' : 'Restock bin'} ${line.sellerSku}`}
              placeholder={vi ? 'Chọn ô' : 'Bin'}
              title={vi ? 'Chọn ô kệ' : 'Choose a bin'}
              confirmLabel={vi ? 'Xác nhận' : 'Confirm'}
              searchPlaceholder={vi ? 'Tìm mã kệ hoặc SKU' : 'Search bin code or SKU'}
              emptyText={vi ? 'Không có ô khớp.' : 'No matching bin.'}
              closeLabel={vi ? 'Đóng' : 'Close'}
              vi={vi}
              value={line.binLocationId}
              onChange={(value) =>
                setDrafts((current) =>
                  current.map((row, i) => (i === index ? { ...row, binLocationId: value } : row)),
                )
              }
              bins={bins}
            />
          ) : (
            <span />
          )}
        </div>
      ))}
      <div className="grid gap-2 rounded-md border border-line p-3">
        <p className="text-sm font-semibold">{vi ? 'Thùng / vật tư hoàn (tuỳ chọn)' : 'Returned packaging (optional)'}</p>
        <div className="flex flex-wrap items-center gap-2">
          <Input
            aria-label={vi ? 'Mã thùng hoặc vật tư' : 'Material code'}
            value={materialCode}
            onChange={(event) => setMaterialCode(event.target.value.toUpperCase())}
            placeholder="CTN-009"
            controlSize="sm"
            className="w-28 font-mono"
          />
          <NumberInput
            aria-label={vi ? 'Số lượng vật tư hoàn' : 'Material quantity'}
            min={1}
            value={materialQty}
            onChange={(event) => setMaterialQty(Number(event.target.value) || 1)}
            controlSize="sm"
            className="w-20"
          />
        </div>
        <fieldset className="space-y-1.5">
          <legend className="mb-1 text-xs font-medium text-ink-muted">
            {vi ? 'Còn dùng lại được không?' : 'Can it be used again?'}
          </legend>
          <div className="flex flex-wrap gap-x-5 gap-y-1.5">
            <Radio
              name="returned-packaging-usable"
              label={vi ? 'Dùng lại được, nhập vào tồn' : 'Usable, add to stock'}
              checked={materialUsable}
              onChange={() => setMaterialUsable(true)}
            />
            <Radio
              name="returned-packaging-usable"
              label={vi ? 'Không dùng được, bỏ' : 'Not usable, discard'}
              checked={!materialUsable}
              onChange={() => setMaterialUsable(false)}
            />
          </div>
          {materialUsable ? (
            <Checkbox
              label={vi ? 'Đã gỡ nhãn vận chuyển cũ' : 'Old shipping label removed'}
              checked={labelRemoved}
              onChange={(event) => setLabelRemoved(event.target.checked)}
            />
          ) : null}
        </fieldset>
      </div>
      <Button
        loading={busy}
        onClick={() => {
          if (drafts.some((line) => line.result === 'restock' && !line.binLocationId)) {
            onError(vi ? 'Nhập lại kho phải chọn ô.' : 'Restock needs a bin.')
            return
          }
          const code = materialCode.trim()
          if (code && materialUsable && !labelRemoved) {
            onError(
              vi
                ? 'Thùng dùng lại được phải xác nhận đã gỡ nhãn cũ.'
                : 'A reusable item needs the old label removed.',
            )
            return
          }
          const packaging = code
            ? [
                {
                  material_code: code,
                  quantity: materialQty,
                  // BE vẫn nhận mã hạng (app mobile dùng): A = dùng lại được, C = bỏ.
                  grade: materialUsable ? ('A' as const) : ('C' as const),
                  ...(materialUsable ? { old_label_removed: true } : {}),
                },
              ]
            : undefined
          void onSubmit(drafts, packaging)
        }}
      >
        {vi ? 'Lưu kết quả kiểm' : 'Save inspection'}
      </Button>
    </div>
  )
}

function QuarantineRow({
  vi,
  line,
  bins,
  busy,
  onResolve,
}: {
  vi: boolean
  line: QuarantineLine
  bins: BinGridOption[]
  busy: boolean
  onResolve: (
    line: QuarantineLine,
    action: 'restock' | 'discard',
    binLocationId: string,
  ) => Promise<void>
}) {
  const [binLocationId, setBinLocationId] = useState('')
  return (
    <li className="flex flex-wrap items-center gap-2 rounded-md border border-line px-3 py-2 text-sm">
      <span className="font-mono font-semibold">{displayRef(line.rmaCode)}</span>
      <span className="font-mono">{line.sellerSku}</span>
      <span>× {line.quantity}</span>
      <BinGridPicker
        aria-label={`${vi ? 'Ô nhập lại' : 'Restock bin'} ${line.sellerSku}`}
        placeholder={vi ? 'Ô nhập lại' : 'Restock bin'}
        title={vi ? 'Chọn ô kệ' : 'Choose a bin'}
        confirmLabel={vi ? 'Xác nhận' : 'Confirm'}
        searchPlaceholder={vi ? 'Tìm mã kệ hoặc SKU' : 'Search bin code or SKU'}
        emptyText={vi ? 'Không có ô khớp.' : 'No matching bin.'}
        closeLabel={vi ? 'Đóng' : 'Close'}
        vi={vi}
        className="w-44"
        value={binLocationId}
        onChange={setBinLocationId}
        bins={bins}
      />
      <Button size="sm" disabled={busy} onClick={() => void onResolve(line, 'restock', binLocationId)}>
        {vi ? 'Nhập lại' : 'Restock'}
      </Button>
      <Button variant="secondary" size="sm" disabled={busy} onClick={() => void onResolve(line, 'discard', '')}>
        {vi ? 'Loại bỏ' : 'Discard'}
      </Button>
    </li>
  )
}
