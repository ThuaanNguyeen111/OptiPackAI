import { useEffect, useRef, type ReactNode } from 'react'
import { Printer, RefreshCw } from 'lucide-react'
import { cn } from '../../lib/cn'
import { Button } from '../ui/Button'
import type { PackingGuide, PackingItemProfile, PackingPlanParcel } from '../../types/packing-plan'
import { packStepsForParcel, stepLabel } from '../../utils/packing-layout'
import { generalStepNote, packOptionsFor, workMaterials } from '../../utils/packing-materials'

/** Mã món trong lời hướng dẫn (vd DEMO3D-QUAN-DAI#1) — tách ra để in đậm, dễ dò khi cầm hàng. */
const CODE = /([A-Z0-9]+(?:-[A-Z0-9]+)+(?:#\d+)?)/g

function withCodes(text: string): ReactNode[] {
  return text.split(CODE).map((part, i) =>
    i % 2 === 1 ? (
      <code key={i} className="rounded bg-surface-alt px-1 py-px font-mono text-[0.86em] font-medium whitespace-nowrap text-ink">
        {part}
      </code>
    ) : (
      part
    ),
  )
}

type Row = {
  key: string
  slip?: boolean
  title: string
  body: string | null
  tip: string | null
  /** Mã món cho các thao tác tiếp theo của cùng một món (lời đầy đủ nằm ở thao tác đầu). */
  sku: string | null
}

/**
 * Các bước đóng gói; dùng chung cho tab Hướng dẫn và hộp chi tiết.
 * Có `parcel` thì đánh số theo từng thao tác — cùng nguồn `packStepsForParcel` với hoạt ảnh 3D,
 * nên "Bước 4/9" ở hai bên luôn là một. Không có tọa độ xếp (kiện nhập tay) thì hiện lời theo món như cũ.
 */
export function GuideSteps({
  guide,
  vi,
  busy,
  onWrite,
  parcel,
  profiles,
  activeIndex,
  onSelect,
  showHeader = true,
  onPrintSlip,
}: {
  guide: PackingGuide | null | undefined
  vi: boolean
  busy: boolean
  onWrite?: () => void
  parcel?: PackingPlanParcel | null
  profiles?: PackingItemProfile[]
  /** Bước hoạt ảnh 3D đang phát (0-based). */
  activeIndex?: number
  /** Bấm một bước để hoạt ảnh nhảy tới đó. */
  onSelect?: (index: number) => void
  /** false: nơi gọi đã có tiêu đề + nút Viết lại (cột 3D) — bỏ hàng tiêu đề để nhường chỗ cho bước. */
  showHeader?: boolean
  /** AOFP-474 — có thì bước "Đặt phiếu đơn hàng" kèm nút in phiếu của kiện (chỉ khi kiện còn chờ niêm phong). */
  onPrintSlip?: () => void
}): ReactNode {
  const pack = parcel?.placements?.length ? packStepsForParcel(parcel, profiles, packOptionsFor(workMaterials(parcel))) : null
  const rows: Row[] = pack
    ? pack.steps.map((step, i) => {
        const placement = step.item != null ? pack.placements[step.item] : undefined
        const firstOfItem = placement != null && pack.steps.findIndex((s) => s.item === step.item) === i
        const text = placement ? guide?.steps.find((s) => s.step === placement.step) : undefined
        return {
          key: `${step.kind}-${String(i)}`,
          slip: step.kind === 'slip',
          title: stepLabel(step.kind, vi, pack.mailer, step.procedure?.code),
          body: step.kind === 'prepare' ? (guide?.summary ?? null) : firstOfItem ? (text?.instruction ?? null) : placement ? null : generalStepNote(step, parcel?.materials, vi),
          tip: firstOfItem ? (text?.tip || null) : (step.procedure?.tip ?? null),
          sku: placement && !firstOfItem ? placement.sku : null,
        }
      })
    : (guide?.steps ?? []).map((step) => ({
        key: String(step.step),
        title: '',
        body: step.instruction,
        tip: step.tip || null,
        sku: null,
      }))

  const listRef = useRef<HTMLOListElement>(null)
  useEffect(() => {
    if (activeIndex == null || !onSelect) return
    const el = listRef.current?.children[activeIndex]
    // Chỉ cuộn khung danh sách — scrollIntoView sẽ cuộn cả cột và đẩy khung 3D ra khỏi màn hình.
    const box = el instanceof HTMLElement ? el.closest<HTMLElement>('[data-guide-scroll]') : null
    if (!(el instanceof HTMLElement) || !box) return
    // Bước 1: về đầu danh sách (giữ tiêu đề "Các bước"); bước khác: chỉ cuộn khi bước ra ngoài khung, căn theo mép trên.
    if (activeIndex === 0) {
      box.scrollTo({ top: 0, behavior: 'smooth' })
      return
    }
    const top = el.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop
    const bottom = top + el.offsetHeight
    if (top < box.scrollTop || bottom > box.scrollTop + box.clientHeight)
      box.scrollTo({ top: Math.max(0, top - 8), behavior: 'smooth' })
  }, [activeIndex, onSelect])

  return (
    <section className="text-ink">
      {showHeader ? (
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-sm font-semibold">
          {vi ? 'Các bước' : 'Steps'}
          {rows.length > 0 ? <span className="ml-1 font-normal text-ink-subtle tabular-nums">({rows.length})</span> : null}
        </h3>
        {onWrite ? (
          <Button
            variant="ghost"
            size="sm"
            className="text-xs text-primary hover:text-primary"
            loading={busy}
            icon={<RefreshCw aria-hidden />}
            onClick={onWrite}
            // Dễ nhầm với "Cấu hình lại": nút này chỉ nhờ AI viết lại CÂU CHỮ của các bước, kế hoạch giữ nguyên.
            title={
              vi
                ? 'AI viết lại câu chữ của các bước. Thùng, vị trí và thứ tự đặt món không đổi; muốn đổi những thứ đó thì dùng "Cấu hình lại".'
                : 'The AI rewrites the wording of the steps. Box, positions and placing order stay the same; use "Reconfigure" to change those.'
            }
          >
            {guide ? (vi ? 'Viết lại lời hướng dẫn' : 'Rewrite wording') : vi ? 'Viết hướng dẫn' : 'Write guide'}
          </Button>
        ) : null}
      </div>
      ) : null}

      {!pack && guide?.summary ? (
        <p className="mt-2 rounded-lg bg-surface-alt px-3 py-2 text-sm leading-relaxed">{withCodes(guide.summary)}</p>
      ) : null}

      {rows.length > 0 ? (
        <ol ref={listRef} className={showHeader ? 'mt-2' : ''}>
          {rows.map((row, i) => {
            const active = pack != null && activeIndex === i
            const done = pack != null && activeIndex != null && i < activeIndex
            const content = (
              <>
                {i < rows.length - 1 ? (
                  <span className="absolute top-8 bottom-0 left-[1.3125rem] w-px bg-line" aria-hidden />
                ) : null}
                <span
                  className={`relative flex h-[1.625rem] w-[1.625rem] shrink-0 items-center justify-center rounded-full text-xs font-semibold tabular-nums transition-colors ${
                    active
                      ? 'bg-primary text-on-primary ring-4 ring-primary/20'
                      : done
                        ? 'bg-primary/15 text-primary'
                        : pack
                          ? 'border border-line bg-surface-sunken text-ink-muted'
                          : 'bg-primary text-on-primary'
                  }`}
                >
                  {i + 1}
                </span>
                <div className="min-w-0 pt-0.5">
                  {row.title ? (
                    <p className={`text-sm font-semibold ${active ? 'text-primary' : 'text-ink'}`}>
                      {row.title}
                      {row.sku ? <span className="ml-1.5 font-mono text-xs font-normal text-ink-subtle">{row.sku}</span> : null}
                    </p>
                  ) : null}
                  {row.body ? (
                    <p className={`text-sm leading-relaxed ${row.title ? 'mt-0.5 text-ink-muted' : ''}`}>{withCodes(row.body)}</p>
                  ) : null}
                  {row.tip ? (
                    <p className="mt-1 text-xs leading-relaxed text-ink-muted">
                      <span className="font-semibold">{vi ? 'Lưu ý: ' : 'Note: '}</span>
                      {withCodes(row.tip)}
                    </p>
                  ) : null}
                </div>
              </>
            )
            return (
              <li key={row.key} aria-current={active ? 'step' : undefined}>
                {pack && onSelect ? (
                  <Button
                    variant="ghost"
                    onClick={() => onSelect(i)}
                    className={cn(
                      'relative flex h-auto w-full items-start justify-start gap-3 px-2 pt-1.5 pb-3 text-left font-normal whitespace-normal text-ink [&_svg]:size-auto',
                      active && 'bg-primary/5',
                    )}
                  >
                    {content}
                  </Button>
                ) : (
                  <div className="relative flex gap-3 px-2 pt-1.5 pb-3">{content}</div>
                )}
                {row.slip && onPrintSlip ? (
                  <div className="pb-3 pl-[2.875rem]">
                    <Button variant={parcel?.slipPrintedAt ? 'secondary' : 'primary'} size="sm" loading={busy} icon={<Printer aria-hidden />} onClick={onPrintSlip}>
                      {parcel?.slipPrintedAt ? (vi ? 'In lại phiếu' : 'Reprint slips') : vi ? 'In phiếu đơn hàng' : 'Print order slips'}
                    </Button>
                  </div>
                ) : null}
              </li>
            )
          })}
        </ol>
      ) : (
        <p className="mt-2 text-sm text-ink-subtle">
          {vi ? 'Chưa có hướng dẫn từng bước.' : 'No step-by-step guide yet.'}
        </p>
      )}
    </section>
  )
}
