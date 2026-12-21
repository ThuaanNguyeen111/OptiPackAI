import { Suspense, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { Canvas } from '@react-three/fiber'
import { OrbitControls } from '@react-three/drei'
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Package,
  Pause,
  Play,
  RotateCcw,
  RotateCcwSquare,
  RotateCwSquare,
  ZoomIn,
} from 'lucide-react'
import { Button } from '../ui/Button'
import { Spinner } from '../ui/Spinner'
import { usePortal } from '../../context/use-portal'
import type { PackingPlacement, PackingPlan, PackingPlanParcel } from '../../types/packing-plan'
import { boxCutNote } from '../../types/packing-plan'
import {
  STEP_SECONDS,
  packStepsForParcel,
  innerOf,
  orderColor,
  profileFor,
  sceneMode,
  selectParcel,
  sortedPlacements,
  stepLabel,
  actionNote,
  placementToThree,
  sceneCorners,
  type Vec3,
  MM,
  type SceneMode,
} from '../../utils/packing-layout'
import { closeNote, fillNote, packOptionsFor } from '../../utils/packing-materials'
import { formatDimsMmAsCm } from '../../utils/units'
import { categoryLabel } from './product-models'
import { PackingScene } from './scene/PackingScene'
import { toModelUrls, usePackagingModels } from './use-packaging-models'
import { FOV_DEGREES, type CameraFocus } from './scene/camera-fit'
import { StepCamera } from './scene/StepCamera'

function hasWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas')
    return Boolean(canvas.getContext('webgl2') ?? canvas.getContext('webgl'))
  } catch {
    return false
  }
}

function ModeMessage({
  mode,
  parcel,
  vi,
}: {
  mode: Exclude<SceneMode, 'scene'>
  parcel: PackingPlanParcel | undefined
  vi: boolean
}): ReactNode {
  const items = parcel ? sortedPlacements(parcel) : []
  const title =
    mode === 'no-plan'
      ? vi
        ? 'Chưa có kế hoạch đóng gói'
        : 'No packing plan yet'
      : mode === 'computing'
        ? vi
          ? 'Đang tính phương án đóng gói…'
          : 'Computing the packing plan…'
        : mode === 'failed'
          ? vi
            ? 'Không tính được phương án — kiểm tra hồ sơ SKU'
            : 'Plan failed — check SKU profiles'
          : vi
            ? 'Kiện xếp tay — không có hình 3D'
            : 'Manual parcel — no 3D layout'
  return (
    <div className="flex h-full w-full flex-col items-center justify-center gap-3 p-6 text-center">
      {mode === 'computing' ? (
        <Spinner size="lg" label="" className="size-8 text-stage-3d-muted" />
      ) : mode === 'failed' ? (
        <AlertTriangle className="h-8 w-8 text-warning" />
      ) : (
        <Package className="h-8 w-8 text-stage-3d-muted" />
      )}
      <p className="text-sm font-semibold text-stage-3d-ink">{title}</p>
      {mode === 'list' && items.length > 0 ? (
        <ul className="max-h-40 w-full max-w-xs overflow-y-auto text-left text-xs text-stage-3d-muted">
          {items.map((p) => (
            <li key={p.itemKey} className="border-b border-stage-3d-muted/20 py-1 font-mono">
              {p.sku}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}

/* eslint-disable-next-line no-restricted-syntax -- màu vật liệu của cảnh 3D */
const VIOLATION_TINT = '#dc2626'

/** Nút nổi trên cảnh 3D. */
const stageButton =
  'bg-stage-3d-control text-stage-3d-ink hover:bg-stage-3d-control-hover hover:text-stage-3d-ink focus-visible:outline-stage-3d-ink'

/** Trình phát hướng dẫn cho 1 kiện — đặt lại về bước đầu khi đổi kiện / kế hoạch (qua `key`). */
function ParcelGuidePlayer({
  plan,
  parcel,
  autoRotate,
  vi,
  onOpenDetail,
  stepIndex,
  onStepIndexChange,
  showCaption,
  highlightKeys,
  layered = false,
}: {
  plan: PackingPlan
  parcel: PackingPlanParcel
  highlightKeys?: string[]
  /** AOFP-699 — thanh chọn tầng: dựng hàng tới tầng N, giấu các tầng phía trên. */
  layered?: boolean
  autoRotate: boolean
  vi: boolean
  onOpenDetail?: () => void
  stepIndex?: number
  onStepIndexChange?: (index: number) => void
  showCaption: boolean
}): ReactNode {
  const { placements, steps, mailer } = useMemo(
    () => packStepsForParcel(parcel, plan.itemProfiles, packOptionsFor(parcel.materials)),
    [parcel, plan.itemProfiles],
  )
  const packagingModels = usePackagingModels()
  const modelUrls = useMemo(
    () => toModelUrls(packagingModels ?? [], parcel.materials.map((m) => m.code)),
    [packagingModels, parcel.materials],
  )
  const orderIds = parcel.orderIds
  const shared = (orderIds?.length ?? 0) >= 2
  // AOFP-474 — mọi kiện có bước đặt phiếu: mỗi đơn 1 tờ (dữ liệu cũ không có orderIds → 1 tờ).
  const slipColors = useMemo(
    () => Array.from({ length: Math.max(orderIds?.length ?? 0, 1) }, (_, i) => orderColor(i)),
    [orderIds],
  )
  const tintOf = useMemo(() => {
    // AOFP-699 — món vi phạm luật ở cách xếp bị loại: tô đỏ để thấy ngay món nào sai.
    if (highlightKeys?.length) {
      return (p: PackingPlacement): string | undefined => (highlightKeys.includes(p.itemKey) ? VIOLATION_TINT : undefined)
    }
    if (!shared) return undefined
    return (p: PackingPlacement): string | undefined => {
      const at = orderIds?.indexOf(p.orderId ?? parcel.orderId ?? '') ?? -1
      return at >= 0 ? orderColor(at) : undefined
    }
  }, [shared, orderIds, parcel.orderId, highlightKeys])
  const [localIndex, setLocalIndex] = useState(0)
  // Có onStepIndexChange thì bước do ngoài giữ (đồng bộ với danh sách bước chữ).
  const index = Math.min(steps.length - 1, Math.max(0, onStepIndexChange ? (stepIndex ?? 0) : localIndex))
  const setIndex = useCallback(
    (next: (i: number) => number): void => {
      const value = next(index)
      if (onStepIndexChange) onStepIndexChange(value)
      else setLocalIndex(value)
    },
    [index, onStepIndexChange],
  )
  const [playing, setPlaying] = useState(false)
  const [viewKey, setViewKey] = useState(0)
  // Góc nhìn 0–3: mỗi lần xoay thêm 90° quanh thùng để thấy đủ 4 phía.
  const [quarter, setQuarter] = useState(0)
  // Tầng = các món cùng độ cao đáy (làm tròn mm), đếm từ đáy.
  const layers = useMemo(() => [...new Set(placements.map((p) => Math.round(p.z)))].sort((a, b) => a - b), [placements])
  const lastPlace = steps.reduce((at, s, i) => (s.kind === 'place' ? i : at), -1)
  const [layer, setLayer] = useState<number | null>(null)
  // Bấm bước khác thì thôi xem theo tầng.
  const viewingLayer = layered && layer != null && index === lastPlace ? layer : null
  const hiddenKeys = useMemo(
    () =>
      viewingLayer == null
        ? undefined
        : new Set(placements.filter((p) => Math.round(p.z) > (layers[viewingLayer] ?? Infinity)).map((p) => p.itemKey)),
    [viewingLayer, placements, layers],
  )
  const showLayer = (n: number | null): void => {
    setPlaying(false)
    setLayer(n)
    if (n != null && lastPlace >= 0) setIndex(() => lastPlace)
  }

  const last = steps.length - 1
  const current = steps[index]

  useEffect(() => {
    if (!playing || !current) return
    if (index >= last) {
      const stop = window.setTimeout(() => setPlaying(false), 0)
      return () => window.clearTimeout(stop)
    }
    const wait = (STEP_SECONDS[current.kind] + 0.7) * 1000
    const timer = window.setTimeout(() => setIndex((i) => Math.min(last, i + 1)), wait)
    return () => window.clearTimeout(timer)
  }, [playing, index, last, current, setIndex])

  const placement = current?.item != null ? placements[current.item] : undefined
  const profile = placement ? profileFor(plan.itemProfiles, placement.sku) : undefined
  const guideStep = placement ? parcel.guide?.steps.find((s) => s.step === placement.step) : undefined
  const inner = innerOf(parcel)
  const outer = parcel.box.outerMm
  const span = Math.max(outer.lengthMm, outer.widthMm, outer.heightMm) * MM
  // AOFP-350: MỘT khung toàn cảnh (thùng/túi + khu chuẩn bị) cho mọi bước, bấm tiếp thì camera đứng yên.
  // Muốn nhìn gần thì người dùng tự kéo / dùng nút phóng to.
  // Khung hình ôm cả món lòi ra ngoài lòng thùng (cách xếp sai luật ở AOFP-699) — món nằm trong thùng không đổi khung.
  const focus = useMemo<CameraFocus>(
    () => [
      ...sceneCorners(outer, inner, mailer),
      ...placements.flatMap((p) => {
        const { size, center } = placementToThree(p, inner)
        return [-1, 1].flatMap((sx) =>
          [-1, 1].flatMap((sy) => [-1, 1].map((sz): Vec3 => [center[0] + (sx * size[0]) / 2, center[1] + (sy * size[1]) / 2, center[2] + (sz * size[2]) / 2])),
        )
      }),
    ],
    [outer, inner, mailer, placements],
  )
  const reach = Math.max(...focus.flat().map(Math.abs)) * 2
  const placementOrder = placement && shared ? tintOf?.(placement) : undefined
  const placementOrderAt =
    placement && shared ? (orderIds?.indexOf(placement.orderId ?? parcel.orderId ?? '') ?? -1) : -1

  const go = (delta: number): void => {
    setPlaying(false)
    setIndex((i) => Math.min(last, Math.max(0, i + delta)))
  }

  return (
    <div
      className="flex min-h-0 w-full flex-1 flex-col outline-none"
      tabIndex={0}
      onKeyDown={(event) => {
        if (event.key === 'ArrowRight') go(1)
        if (event.key === 'ArrowLeft') go(-1)
      }}
    >
      {/* Cảnh 3D chiếm trọn phần giữa; thông tin + điều khiển nằm ở hai dải trên/dưới, không đè lên hàng. */}
      <div className="relative min-h-0 w-full flex-1 cursor-grab active:cursor-grabbing">
        <Canvas flat camera={{ position: [reach * 3, reach * 3, reach * 3], fov: FOV_DEGREES, near: span * 2, far: reach * 20 }}>
          <Suspense fallback={null}>
            <PackingScene
              boxCode={parcel.box.code}
              innerMm={inner}
              outerMm={outer}
              placements={placements}
              profiles={plan.itemProfiles}
              steps={steps}
              index={index}
              mailer={mailer}
              tintOf={tintOf}
              slipColors={slipColors}
              materials={parcel.materials}
              modelUrls={modelUrls}
              hiddenKeys={hiddenKeys}
            />
          </Suspense>
          <StepCamera focus={focus} resetKey={viewKey} quarter={quarter} />
          <OrbitControls
            key={viewKey}
            makeDefault
            enablePan={false}
            minDistance={span * 4}
            maxDistance={reach * 12}
            maxPolarAngle={Math.PI / 2.05}
            autoRotate={autoRotate && !playing && (current?.kind === 'prepare' || current?.kind === 'close' || current?.kind === 'label')}
            autoRotateSpeed={1.2}
          />
        </Canvas>
      <div className="absolute top-2 right-2 z-20 flex items-center gap-1.5">
        {onOpenDetail ? (
          <Button
            variant="ghost"
            size="sm"
            iconOnly
            onClick={onOpenDetail}
            className={stageButton}
            title={vi ? 'Xem chi tiết' : 'View details'}
            aria-label={vi ? 'Xem chi tiết' : 'View details'}
          >
            <ZoomIn />
          </Button>
        ) : null}
        <Button
          variant="ghost"
          size="sm"
          iconOnly
          onClick={() => setQuarter((q) => q - 1)}
          className={stageButton}
          title={vi ? 'Xoay trái 90°' : 'Turn left 90°'}
          aria-label={vi ? 'Xoay trái 90°' : 'Turn left 90°'}
        >
          <RotateCcwSquare />
        </Button>
        <Button
          variant="ghost"
          size="sm"
          iconOnly
          onClick={() => setQuarter((q) => q + 1)}
          className={stageButton}
          title={vi ? 'Xoay phải 90°' : 'Turn right 90°'}
          aria-label={vi ? 'Xoay phải 90°' : 'Turn right 90°'}
        >
          <RotateCwSquare />
        </Button>
        <Button
            variant="ghost"
            size="sm"
            iconOnly
            onClick={() => {
              setQuarter(0)
              setViewKey((k) => k + 1)
            }}
            className={stageButton}
            title={vi ? 'Đặt lại góc nhìn' : 'Reset view'}
            aria-label={vi ? 'Đặt lại góc nhìn' : 'Reset view'}
          >
            <RotateCcw />
          </Button>
      </div>
      </div>

      <div className="shrink-0 border-t border-line bg-surface">
        {layered && layers.length > 1 && lastPlace >= 0 ? (
          <div className="flex flex-wrap items-center gap-1 border-b border-line px-3 py-1.5" role="group" aria-label={vi ? 'Xem theo tầng' : 'View by layer'}>
            <span className="mr-1 text-xs font-medium text-ink-muted">{vi ? 'Xếp tới tầng' : 'Up to layer'}</span>
            {layers.map((_, n) => (
              <Button
                key={n}
                variant={viewingLayer === n ? 'primary' : 'ghost'}
                size="sm"
                aria-pressed={viewingLayer === n}
                aria-label={vi ? `Tới tầng ${String(n + 1)}` : `Up to layer ${String(n + 1)}`}
                onClick={() => showLayer(n)}
                className="h-6 min-w-6 px-1.5 text-xs tabular-nums"
              >
                {n + 1}
              </Button>
            ))}
            <Button
              variant={viewingLayer == null ? 'secondary' : 'ghost'}
              size="sm"
              aria-pressed={viewingLayer == null}
              onClick={() => showLayer(null)}
              className="h-6 px-1.5 text-xs"
            >
              {vi ? 'Theo bước' : 'By step'}
            </Button>
          </div>
        ) : null}
        {/* Lời bước dài/ngắn khác nhau: giới hạn chiều cao + cuộn để thẻ không phình che cảnh 3D. */}
        {showCaption ? (
        // Cao CỐ ĐỊNH (chữ dài thì cuộn): dải này co giãn theo câu từng bước làm khung 3D đổi cỡ → camera tính lại, nhích zoom.
        <div className="h-24 shrink-0 overflow-y-auto overscroll-contain px-3 pt-2.5 pb-2" aria-live="polite">
            {current?.kind === 'prepare' ? (
              <p className="mt-1 text-sm text-ink">
                {parcel.box.code} · {vi ? 'lòng' : 'inner'} {formatDimsMmAsCm(inner.lengthMm, inner.widthMm, inner.heightMm)}{mailer ? (vi ? ' sau khi nhồi' : ' when filled') : ''}{boxCutNote(parcel.box, vi)}
                {parcel.materials.length > 0
                  ? ` · ${parcel.materials.map((m) => `${m.name} × ${String(m.quantity)}`).join(', ')}`
                  : ''}
              </p>
            ) : current?.kind === 'fill' ? (
              <p className="mt-1 text-sm text-ink">{fillNote(parcel.materials, vi)}</p>
            ) : current?.kind === 'close' ? (
              <p className="mt-1 text-sm text-ink">{closeNote(parcel.materials, vi)}</p>
            ) : current?.kind === 'slip' ? (
              <p className="mt-1 text-sm text-ink">
                {vi ? 'Đặt phiếu đơn hàng (mỗi đơn 1 tờ) lên trên chồng hàng' : 'Place each order\'s slip on top of the stack'}
              </p>
            ) : current && (current.kind === 'bagIn' || current.kind === 'seal' || current.kind === 'label') ? (
              <p className="mt-1 text-sm text-ink">{actionNote(current.kind, vi)}</p>
            ) : placement ? (
              <>
                <p className="mt-1 text-sm text-ink">
                  <span className="font-mono font-semibold">{placement.sku}</span>
                  {' · '}
                  {categoryLabel(profile?.productCategory, vi)}
                  {placement.folded ? ((placement.foldCount ?? 1) > 1 ? (vi ? ' · gập tư' : ' · folded in quarters') : vi ? ' · gập đôi' : ' · folded in half') : ''}
                  {profile?.zipBagCode ? ` · ${vi ? 'túi' : 'bag'} ${profile.zipBagCode}` : ''}
                  {placementOrderAt >= 0 ? (
                    <span className="font-semibold" style={{ color: placementOrder }}>
                      {' · '}
                      {vi ? 'đơn' : 'order'} {placementOrderAt + 1}
                    </span>
                  ) : null}
                </p>
                {current?.kind === 'wrap' ? (
                  <p className="mt-1 text-xs text-ink-muted">
                    {vi
                      ? 'Trải tấm xốp hơi, đặt món vào giữa, gập 2 mép dài lên rồi 2 mép ngắn phủ kín mặt trên.'
                      : 'Lay the bubble wrap flat, put the item in the middle, fold the long sides up, then the short sides over the top.'}
                  </p>
                ) : current?.kind === 'tape' ? (
                  <p className="mt-1 text-xs text-ink-muted">
                    {vi
                      ? 'Dán băng keo ngang mặt trên, kéo rủ xuống hai bên để giữ chặt lớp xốp.'
                      : 'Tape across the top and down both sides to hold the wrap.'}
                  </p>
                ) : null}
                {guideStep ? (
                  <p className="mt-1 text-xs text-ink-muted">
                    {guideStep.instruction}
                    {guideStep.tip ? ` — ${guideStep.tip}` : ''}
                  </p>
                ) : null}
              </>
            ) : null}
        </div>
        ) : null}
        {/* Thanh điều khiển neo đáy thẻ: nút không xê dịch khi đổi bước. */}
        <div className={`flex items-center justify-between gap-3 px-3 py-1.5 ${showCaption ? 'border-t border-line' : ''}`}>
          <p className="min-w-0 truncate text-xs font-semibold text-ink">
            <span className="tabular-nums">
              {vi ? 'Bước' : 'Step'} {index + 1}/{steps.length}
            </span>
            {current ? <span className="font-medium text-ink"> · {stepLabel(current.kind, vi, mailer)}</span> : null}
          </p>
          <div className="flex shrink-0 items-center gap-1">
            <Button
              variant="secondary"
              size="sm"
              iconOnly
              className="size-7"
              onClick={() => go(-1)}
              disabled={index === 0}
              aria-label={vi ? 'Bước trước' : 'Previous step'}
            >
              <ChevronLeft />
            </Button>
            <Button
              size="sm"
              iconOnly
              className="size-7"
              onClick={() => {
                if (index >= last) setIndex(() => 0)
                setPlaying((p) => !p)
              }}
              aria-label={playing ? (vi ? 'Tạm dừng' : 'Pause') : vi ? 'Tự chạy' : 'Play'}
            >
              {playing ? <Pause /> : <Play />}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              iconOnly
              className="size-7"
              onClick={() => go(1)}
              disabled={index >= last}
              aria-label={vi ? 'Bước sau' : 'Next step'}
            >
              <ChevronRight />
            </Button>
          </div>
        </div>
      </div>
    </div>
  )
}

export function Packing3DBoxViewer({
  plan,
  parcelNo,
  onParcelChange,
  className,
  autoRotate = false,
  onOpenDetail,
  stepIndex,
  onStepIndexChange,
  showCaption = true,
  highlightKeys,
  layered,
}: {
  plan: PackingPlan | null
  /** AOFP-699 — thanh chọn tầng trên cảnh 3D. */
  layered?: boolean
  /** AOFP-699 — itemKey các món tô đỏ (món sai luật ở cách xếp bị loại). */
  highlightKeys?: string[]
  /** Kiện đang xem; không truyền = kiện đầu tiên. */
  parcelNo?: number | null
  onParcelChange?: (parcelNo: number) => void
  /** Override chiều cao mặc định — dùng `h-full` khi đồng bộ với ô Hàng đợi */
  className?: string
  /** Xoay tự động ở bước chuẩn bị / gập nắp khi không tự chạy */
  autoRotate?: boolean
  /** Nút phóng to mở màn chi tiết */
  onOpenDetail?: () => void
  /** Bước đang xem do ngoài giữ — để danh sách bước chữ tô sáng và bấm nhảy tới. */
  stepIndex?: number
  onStepIndexChange?: (index: number) => void
  /** false khi bên cạnh đã có danh sách bước chữ: chỉ giữ thanh điều khiển, không che cảnh 3D. */
  showCaption?: boolean
}): ReactNode {
  const { locale } = usePortal()
  const vi = locale === 'vi'
  const [localNo, setLocalNo] = useState<number | null>(null)
  const webgl = useMemo(() => hasWebGL(), [])

  const activeNo = onParcelChange ? parcelNo : (localNo ?? parcelNo)
  const parcel = selectParcel(plan, activeNo)
  const mode = sceneMode(plan, parcel)
  const parcels = plan?.parcels ?? []

  const pick = (no: number): void => {
    if (onParcelChange) onParcelChange(no)
    else setLocalNo(no)
  }

  const inner = parcel ? innerOf(parcel) : null
  const label = parcel
    ? `${parcel.box.code}${inner ? ` · ${vi ? 'lòng' : 'inner'} ${formatDimsMmAsCm(inner.lengthMm, inner.widthMm, inner.heightMm)}` : ''}`
    : vi
      ? 'Hướng dẫn đóng gói 3D'
      : '3D packing guide'
  const sub = parcel
    ? `${vi ? 'Kiện' : 'Parcel'} ${String(parcel.parcelNo)}/${String(parcels.length)}${
        parcel.fillRatio != null ? ` · ${vi ? 'lấp đầy' : 'fill'} ${String(Math.round(parcel.fillRatio * 100))}%` : ''
      }`
    : ''
  // Thùng rộng hơn hàng vì danh mục thiếu cỡ — nói rõ lý do thay vì để con số "lấp đầy" thấp đứng một mình.
  const hint = parcel?.fillHint
  const hintDims = hint
    ? formatDimsMmAsCm(hint.suggestInnerMm.lengthMm, hint.suggestInnerMm.widthMm, hint.suggestInnerMm.heightMm)
    : ''
  const hintPct = hint ? String(Math.round(hint.suggestFill * 100)) : ''

  return (
    <div
      className={
        className ??
        'relative h-[380px] w-full select-none overflow-hidden rounded-lg border border-line-strong bg-stage-3d sm:h-[420px]'
      }
    >
      <div className="flex h-full flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-line bg-surface px-3 py-1.5">
        <p className="min-w-0 flex-1 truncate text-sm font-semibold text-ink" title={parcel ? `${label} — ${parcel.box.name}` : label}>
          {label}
          {sub ? <span className="ml-2 text-xs font-normal text-ink-muted">{sub}</span> : null}
        </p>
        {hint ? (
          <span
            className="shrink-0 whitespace-nowrap rounded bg-warning-soft px-1.5 py-0.5 text-xs font-medium text-warning"
            title={
              vi
                ? `Danh mục không có thùng nhỏ hơn chứa vừa kiện này. Thùng lòng ${hintDims} sẽ đầy ${hintPct}% — nên nhập thêm cỡ này.`
                : `No smaller box in the catalogue fits this parcel. A ${hintDims} box would be ${hintPct}% full — consider stocking that size.`
            }
          >
            {vi ? `Thiếu thùng sát hơn · vừa nhất ${hintDims}` : `No tighter box · best fit ${hintDims}`}
          </span>
        ) : null}
      {parcels.length > 1 ? (
        <div className="flex shrink-0 flex-wrap gap-1">
          {parcels.map((p) => (
            <Button
              key={p.parcelNo}
              variant={p.parcelNo === parcel?.parcelNo ? 'primary' : 'secondary'}
              size="sm"
              className="h-7 px-2 text-xs"
              aria-pressed={p.parcelNo === parcel?.parcelNo}
              onClick={() => pick(p.parcelNo)}
            >
              {vi ? 'Kiện' : 'Parcel'} {p.parcelNo}
            </Button>
          ))}
        </div>
      ) : null}
      </div>

      {mode === 'scene' && plan && parcel ? (
        webgl ? (
          <ParcelGuidePlayer
            key={`${plan.id}:${String(plan.version)}:${String(parcel.parcelNo)}`}
            plan={plan}
            parcel={parcel}
            autoRotate={autoRotate}
            vi={vi}
            onOpenDetail={onOpenDetail}
            stepIndex={stepIndex}
            onStepIndexChange={onStepIndexChange}
            showCaption={showCaption}
            highlightKeys={highlightKeys}
            layered={layered}
          />
        ) : (
          <div className="flex flex-1 items-center justify-center p-6 text-center text-sm text-stage-3d-ink">
            {vi
              ? 'Trình duyệt không hỗ trợ WebGL — xem các bước ở danh sách hướng dẫn.'
              : 'WebGL is not available — use the step list instead.'}
          </div>
        )
      ) : (
        <div className="min-h-0 flex-1">
          <ModeMessage mode={mode === 'scene' ? 'list' : mode} parcel={parcel} vi={vi} />
        </div>
      )}
      </div>
    </div>
  )
}
