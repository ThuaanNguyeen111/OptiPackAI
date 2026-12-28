import { Fragment, useEffect, useMemo, useState } from 'react'
import { Navigate } from 'react-router-dom'
import { ChevronDown, ChevronRight, Search } from 'lucide-react'
import { listSkuCosts, type PackingEstimate, type SkuCostQuery, type SkuCostRow } from '../api/packing-estimate.api'
import { categoryLabel, PRODUCT_CATEGORY_KEYS } from '../components/packing/product-models'
import { PortalTopBar } from '../components/portal/PortalTopBar'
import { Badge } from '../components/ui/Badge'
import { Button } from '../components/ui/Button'
import { EmptyState } from '../components/ui/EmptyState'
import { Input } from '../components/ui/Input'
import { PageHeader } from '../components/ui/PageHeader'
import { Pagination } from '../components/ui/Pagination'
import { Select } from '../components/ui/Select'
import { LoadingSkeleton } from '../components/ui/Spinner'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../components/ui/Table'
import { useAuth } from '../context/use-auth'
import { usePortal } from '../context/use-portal'
import { useLoad } from '../hooks/useLoad'
import { cn } from '../lib/cn'
import { canAccessPath } from '../lib/rbac'
import { UserRole } from '../types/auth'
import { estimateKindLabel, estimateParts, estimateReasonText, estimateWhy, vnd, type EstimatePart } from '../lib/packing-estimate-view'

const PAGE_SIZE = 20
const SEARCH_DELAY_MS = 350
const ALL = 'all'

/**
 * AOFP-763 — "gửi lẻ 1 cái sản phẩm này thì tốn bao nhiêu tiền bao bì, và vì sao". Mỗi dòng là một lượt bộ giải chạy thử ở BE
 * (có lưu tạm), nên số khớp lúc đóng thật. Chỉ tiền bao bì: chưa gồm cước và tiền công.
 */
export function PackagingCostsPage() {
  const { locale } = usePortal()
  const { session, features } = useAuth()
  const vi = locale === 'vi'
  const title = vi ? 'Chi phí bao bì theo sản phẩm' : 'Packaging cost by product'
  // AOFP-847 — chi phí là một tab của trang Vật liệu đóng gói (đơn giá ở đó là đầu vào). Đường dẫn cũ chuyển sang tab;
  // tài khoản chỉ được bật Chi phí mà không có trang Vật liệu thì vẫn xem ở trang riêng này.
  const materialsPath = session?.role === UserRole.ADMIN ? '/app/admin/packaging-materials' : '/app/packaging-materials'
  if (session && canAccessPath(session.role, materialsPath, features)) return <Navigate to={`${materialsPath}?tab=costs`} replace />
  return (
    <>
      <PortalTopBar breadcrumbs={[{ label: 'OptiPackAI', to: '/app' }, { label: title }]} />
      <main className="flex-1 overflow-auto portal-gutter py-6">
        <div className="mx-auto max-w-5xl space-y-4">
          <PageHeader title={title} />
          <PackagingCostsPanel vi={vi} />
        </div>
      </main>
    </>
  )
}

/** Bảng chi phí bao bì theo sản phẩm: dùng ở tab "Chi phí theo sản phẩm" của trang Vật liệu đóng gói và ở trang riêng. */
export function PackagingCostsPanel({ vi }: { vi: boolean }) {
  const t = (viText: string, enText: string): string => (vi ? viText : enText)

  const [typed, setTyped] = useState('')
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState(ALL)
  const [page, setPage] = useState(1)
  const [open, setOpen] = useState<string | null>(null)

  // Gõ xong mới tìm, và tìm thì về trang 1.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSearch(typed)
      setPage(1)
    }, SEARCH_DELAY_MS)
    return () => window.clearTimeout(timer)
  }, [typed])

  const query = useMemo<SkuCostQuery>(() => ({ page, limit: PAGE_SIZE, category: category === ALL ? '' : category, search }), [page, category, search])
  const costs = useLoad(listSkuCosts, query)
  const data = costs.data
  const totalPages = data ? Math.max(1, Math.ceil(data.total / PAGE_SIZE)) : 1
  const filtered = search.trim() !== '' || category !== ALL

  const categoryOptions = [
    { value: ALL, label: t('Mọi loại hàng', 'All product types') },
    ...PRODUCT_CATEGORY_KEYS.map((code) => ({ value: code, label: categoryLabel(code, vi) })),
  ]

  return (
    <div className="space-y-4">
          <p className="max-w-4xl text-sm text-ink-muted">
            {t(
              'Gửi lẻ 1 cái của mỗi sản phẩm thì tốn bao nhiêu tiền bao bì, và vì sao. Tính chất của sản phẩm quyết định bao bì; bao bì và vật tư cộng lại thành tiền. Số lấy từ chính bộ giải đóng thử nên khớp lúc đóng thật. Chưa gồm cước và tiền công.',
              'What the packaging costs when one unit of each product ships alone, and why. The product traits decide the packaging; packaging and materials add up to the cost. The solver does a trial pack, so the figure matches real packing. Shipping and labour are not included.',
            )}
          </p>

          <div className="flex flex-wrap items-end gap-3">
            <Input
              wrapperClassName="w-full sm:w-64"
              prefix={<Search aria-hidden />}
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              placeholder={t('Tìm theo mã SKU', 'Search by SKU')}
              aria-label={t('Tìm theo mã SKU', 'Search by SKU')}
            />
            <Select
              className="w-full sm:w-56"
              value={category}
              onChange={(next) => {
                setCategory(next)
                setPage(1)
              }}
              options={categoryOptions}
              aria-label={t('Lọc theo loại hàng', 'Filter by product type')}
            />
          </div>

          <section className="rounded-lg border border-line bg-surface" aria-busy={costs.loading}>
            {!data ? (
              costs.error ? (
                <div className="space-y-3 p-5">
                  <p role="alert" className="text-sm text-danger">
                    {costs.error}
                  </p>
                  <Button variant="secondary" size="sm" onClick={costs.retry}>
                    {t('Thử lại', 'Try again')}
                  </Button>
                </div>
              ) : (
                <LoadingSkeleton label={t('Đang tính chi phí…', 'Estimating costs…')} rows={8} className="p-5" />
              )
            ) : data.items.length === 0 ? (
              <div className="p-5">
                <EmptyState
                  title={filtered ? t('Không có sản phẩm nào khớp bộ lọc', 'No product matches the filters') : t('Chưa có sản phẩm nào được đo', 'No product has been measured yet')}
                  description={
                    filtered
                      ? undefined
                      : t(
                          'Kho đo kích thước, cân nặng và xác nhận quy cách ở Cấu hình kho thì sản phẩm sẽ hiện ở đây.',
                          'Products appear here once the warehouse measures them and confirms their packaging spec in Warehouse setup.',
                        )
                  }
                />
              </div>
            ) : (
              <>
                <Table className={cn(costs.loading && 'opacity-60')}>
                  <TableHeader>
                    <TableRow>
                      {/* Đọc từ trái sang phải là trọn một lời giải thích: sản phẩm → tính chất → đóng bằng gì → gồm những khoản nào → tổng. */}
                      <TableHead>{t('Sản phẩm', 'Product')}</TableHead>
                      <TableHead>{t('Tính chất', 'Traits')}</TableHead>
                      <TableHead>{t('Đóng bằng', 'Packed in')}</TableHead>
                      <TableHead>{t('Tiền gồm', 'Made up of')}</TableHead>
                      <TableHead numeric>{t('Tiền bao bì', 'Packaging cost')}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.items.map((row) => (
                      <CostRow key={row.productId} row={row} vi={vi} open={open === row.productId} onToggle={() => setOpen(open === row.productId ? null : row.productId)} />
                    ))}
                  </TableBody>
                </Table>
                <Pagination
                  className="border-t border-line px-4 py-3"
                  locale={vi ? 'vi' : 'en'}
                  page={page}
                  totalPages={totalPages}
                  total={data.total}
                  rangeStart={(page - 1) * PAGE_SIZE + 1}
                  rangeEnd={(page - 1) * PAGE_SIZE + data.items.length}
                  onPageChange={setPage}
                  busy={costs.loading}
                />
              </>
            )}
          </section>
    </div>
  )
}

function CostRow({ row, vi, open, onToggle }: { row: SkuCostRow; vi: boolean; open: boolean; onToggle: () => void }) {
  const t = (viText: string, enText: string): string => (vi ? viText : enText)
  const estimate = row.estimate
  const packable = estimate !== null && estimate.parcelCount > 0
  const detailId = `cost-detail-${row.productId}`
  return (
    <Fragment>
      <TableRow>
        <TableCell>
          {packable ? (
            <Button
              variant="link"
              size="sm"
              className="px-0 font-mono text-sm whitespace-nowrap"
              icon={open ? <ChevronDown aria-hidden /> : <ChevronRight aria-hidden />}
              aria-expanded={open}
              aria-controls={detailId}
              onClick={onToggle}
            >
              {row.sku}
            </Button>
          ) : (
            <span className="font-mono whitespace-nowrap">{row.sku}</span>
          )}
          <p className="text-xs text-ink-muted">{[categoryLabel(row.category, vi), row.name].filter(Boolean).join(' · ')}</p>
        </TableCell>
        <TableCell>
          <span className="flex flex-wrap gap-1">
            {row.isFragile ? <Badge tone="warning">{t('Dễ vỡ', 'Fragile')}</Badge> : null}
            {row.hasBrandBox ? <Badge tone="primary">{t('Hộp hãng', 'Brand box')}</Badge> : null}
            {row.compressiblePct ? <Badge>{t(`Ép được ${String(row.compressiblePct)}%`, `Compresses ${String(row.compressiblePct)}%`)}</Badge> : null}
            {row.hasSharpEdges ? <Badge>{t('Cạnh sắc', 'Sharp edges')}</Badge> : null}
            {row.outerRequirement === 'box_required' && !row.isFragile && !row.hasBrandBox ? <Badge>{t('Bắt buộc thùng', 'Box required')}</Badge> : null}
            {row.outerRequirement === 'mailer_ok' ? <Badge>{t('Đi túi được', 'Mailer ok')}</Badge> : null}
          </span>
        </TableCell>
        <TableCell className="max-w-72 whitespace-normal">
          {packable ? (
            <>
              <p className="font-medium text-ink">{packagingText(estimate, vi)}</p>
              <p className="text-xs text-ink-muted">{estimateWhy(estimate, vi)}</p>
            </>
          ) : (
            <span className="text-ink-muted">{noEstimateText(estimate, vi)}</span>
          )}
        </TableCell>
        <TableCell className="max-w-72 whitespace-normal">
          {packable ? (
            <CostParts parts={estimateParts(estimate, vi)} vi={vi} />
          ) : null}
        </TableCell>
        <TableCell numeric className="font-semibold">
          {packable ? vnd(estimate.totalVnd, vi) : '—'}
        </TableCell>
      </TableRow>
      {open && packable ? (
        <TableRow id={detailId}>
          <TableCell colSpan={5}>
            <CostBreakdown estimate={estimate} vi={vi} />
          </TableCell>
        </TableRow>
      ) : null}
    </Fragment>
  )
}

/** Phép cộng ra tiền bao bì. Hai khoản thì nằm một dòng; từ ba khoản trở lên mỗi khoản một dòng để không ngắt giữa chừng. */
function CostParts({ parts, vi }: { parts: EstimatePart[]; vi: boolean }) {
  const stacked = parts.length > 2
  return (
    <p className="text-sm">
      {parts.map((part, index) => (
        <span key={part.key} className={stacked ? 'block' : undefined}>
          {index > 0 ? <span className="text-ink-subtle">{stacked ? '+ ' : ' + '}</span> : null}
          <span className={stacked ? undefined : 'whitespace-nowrap'}>
            <span className="text-ink-muted">{part.label}</span> <span className="whitespace-nowrap tabular-nums text-ink">{vnd(part.costVnd, vi)}</span>
          </span>
        </span>
      ))}
    </p>
  )
}

/** "CTN-003" hoặc "2 kiện: CTN-003, MAILER-25X35" khi một cái phải tách kiện. */
function packagingText(estimate: PackingEstimate, vi: boolean): string {
  const codes = estimate.parcels.map((p) => p.boxCode).join(', ')
  return estimate.parcelCount === 1 ? codes : `${String(estimate.parcelCount)} ${vi ? 'kiện' : 'parcels'}: ${codes}`
}

function noEstimateText(estimate: PackingEstimate | null, vi: boolean): string {
  if (estimate && estimate.unplaced.length > 0) return vi ? 'Không thùng nào chứa vừa' : 'No box fits'
  return vi ? 'Chưa ước tính được' : 'No estimate'
}

/** Từng khoản tiền của một lần gửi lẻ, kèm lý do đóng như vậy. */
export function CostBreakdown({ estimate, vi }: { estimate: PackingEstimate; vi: boolean }) {
  const t = (viText: string, enText: string): string => (vi ? viText : enText)
  return (
    <div className="max-w-xl space-y-3 rounded-md bg-surface-alt px-4 py-3">
      {estimate.parcels.map((parcel, index) => (
        <div key={`${parcel.boxCode}-${String(index)}`}>
          {estimate.parcelCount > 1 ? (
            <p className="text-xs font-semibold text-ink-muted">
              {t('Kiện', 'Parcel')} {index + 1}
            </p>
          ) : null}
          <dl className="divide-y divide-line text-sm">
            {parcel.lines.map((line) => (
              <div key={`${line.kind}-${line.code}`} className="flex items-baseline justify-between gap-4 py-1.5">
                <dt className="min-w-0">
                  {/* Thùng / túi: tên trong danh mục thường đã có chữ "Thùng", "Túi", nên ghi mã cho khỏi lặp. */}
                  <span className="text-ink-muted">{estimateKindLabel(line.kind, vi)}</span>{' '}
                  {line.kind === 'material' ? line.name : line.code}
                  {line.quantity > 1 ? <span className="text-ink-muted"> × {line.quantity}</span> : null}
                </dt>
                <dd className="shrink-0 tabular-nums">{vnd(line.costVnd, vi)}</dd>
              </div>
            ))}
          </dl>
          {parcel.reasons.length > 0 ? (
            <p className="mt-1 text-xs text-ink-muted">
              {t('Vì sao: ', 'Why: ')}
              {estimateReasonText(parcel.reasons, vi)}.
            </p>
          ) : null}
        </div>
      ))}
      <p className="flex items-baseline justify-between gap-4 border-t border-line-strong pt-2 text-sm font-semibold">
        <span>{t('Bao bì khi gửi lẻ 1 cái', 'Packaging for one unit')}</span>
        <span className="tabular-nums">{vnd(estimate.totalVnd, vi)}</span>
      </p>
    </div>
  )
}
