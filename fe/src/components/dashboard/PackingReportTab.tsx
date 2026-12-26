import { useMemo } from 'react'
import { getPackingFeedback } from '../../api/packing-plan.api'
import type { Loaded } from '../../hooks/useLoad'
import { useLoad } from '../../hooks/useLoad'
import { formatPackDuration } from '../../lib/packing-report-display'
import { vnd } from '../../lib/packing-estimate-view'
import { categoryLabel } from '../packing/product-models'
import type { PackingFeedbackReport, PackingReport } from '../../types/packing-plan'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/Table'
import { LoadBlock } from './LoadBlock'
import { num } from './overview-format'

function formatPct(rate: number | null): string {
  return rate === null ? '—' : `${num(rate * 100, 1)}%`
}

/** Tab "Báo cáo đóng gói" của trang Tổng quan: theo khoảng ngày đang chọn, gồm mọi sàn. */
export function PackingReportTab({
  vi,
  from,
  to,
  days,
  report,
}: {
  vi: boolean
  from: string
  to: string
  /** Khoảng ngày đang xem, đã viết thành chữ. */
  days: string
  report: Loaded<PackingReport>
}) {
  const t = (viText: string, enText: string): string => (vi ? viText : enText)
  const query = useMemo(() => ({ from, to }), [from, to])
  const feedback = useLoad(getPackingFeedback, query)
  const data = report.data

  if (!data) {
    return (
      <section className="ov-card">
        <LoadBlock vi={vi} loading={report.loading} retry={report.retry} rows={8} detail={report.error}
          title={t('Chưa tải được báo cáo đóng gói', 'Could not load the packing report')} />
      </section>
    )
  }

  const mostParcels = Math.max(1, ...data.byStaff.map((row) => row.parcels))
  return (
    <>
      <section className="ov-card" aria-busy={report.loading}>
        <div className="ov-head">
          <h2>{t('Kết quả đóng gói', 'Packing results')}</h2>
          <span className="ov-muted">{days}, {t('mọi sàn', 'all platforms')}</span>
        </div>
        <div className="ov-packing">
          <div className="ov-carton">
            <div>
              <h3>{t('Kiện đã đóng', 'Parcels packed')}</h3>
              <strong>{num(data.parcels)}</strong>
              <p>{t(`của ${data.groups} nhóm, ${data.orders} đơn`, `from ${data.groups} groups, ${data.orders} orders`)}</p>
            </div>
          </div>
          {feedback.data ? (
            <Followed vi={vi} feedback={feedback.data} />
          ) : (
            <LoadBlock vi={vi} loading={feedback.loading} retry={feedback.retry} rows={4} detail={feedback.error}
              title={t('Chưa tải được phần gợi ý', 'Could not load the suggestions')} />
          )}
        </div>
      </section>

      <section className="ov-card" aria-busy={report.loading}>
        <div className="ov-head">
          <h2>{t('Nhân viên đóng gói', 'Packing staff')}</h2>
          <span className="ov-muted">
            {t(
              `Quét ${formatPct(data.scanRate)}, có ảnh ${formatPct(data.sealPhotoRate ?? null)}, trung bình đóng ${formatPackDuration(data.avgPackMinutes, true)}`,
              `Scanned ${formatPct(data.scanRate)}, with photo ${formatPct(data.sealPhotoRate ?? null)}, average ${formatPackDuration(data.avgPackMinutes, false)}`,
            )}
          </span>
        </div>
        {data.byStaff.length === 0 ? (
          <p className="ov-muted mt-3">{t(`Chưa có dữ liệu đóng gói ${days}.`, `No packing data for ${days}.`)}</p>
        ) : (
          <Table dense className="mt-3">
            <TableHeader>
              <TableRow>
                <TableHead>{t('Nhân viên', 'Staff')}</TableHead>
                <TableHead numeric>{t('Nhóm', 'Groups')}</TableHead>
                <TableHead numeric>{t('Kiện', 'Parcels')}</TableHead>
                <TableHead numeric>{t('TB đóng', 'Avg pack')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.byStaff.map((row) => (
                <TableRow key={row.staffId}>
                  <TableCell className="font-medium">
                    {row.name ?? row.staffId}
                    <span className="ov-meter mt-1" aria-hidden><i style={{ width: `${(row.parcels / mostParcels) * 100}%` }} /></span>
                  </TableCell>
                  <TableCell numeric>{num(row.groups)}</TableCell>
                  <TableCell numeric>{num(row.parcels)}</TableCell>
                  <TableCell numeric>{formatPackDuration(row.avgPackMinutes, vi)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </section>

      {data.byCategory && data.byCategory.length > 0 ? (
        <section className="ov-card" aria-busy={report.loading}>
          <div className="ov-head">
            <h2>{t('Tiền bao bì theo loại hàng', 'Packaging cost by product type')}</h2>
            <span className="ov-muted">
              {t(`Tổng ${vnd(data.packagingCostVnd, true)}; kiện nhiều loại chia theo thể tích món`, `Total ${vnd(data.packagingCostVnd, false)}; mixed parcels split by item volume`)}
            </span>
          </div>
          <Table dense className="mt-3">
            <TableHeader>
              <TableRow>
                <TableHead>{t('Loại hàng', 'Type')}</TableHead>
                <TableHead numeric>{t('Đơn', 'Orders')}</TableHead>
                <TableHead numeric>{t('Bao bì mỗi đơn', 'Per order')}</TableHead>
                <TableHead numeric>{t('Đi túi niêm phong', 'In mailers')}</TableHead>
                <TableHead numeric>{t('Tổng bao bì', 'Total')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.byCategory.map((row) => (
                <TableRow key={row.category}>
                  <TableCell className="font-medium">{categoryLabel(row.category, vi)}</TableCell>
                  <TableCell numeric>{num(row.orders)}</TableCell>
                  <TableCell numeric>{row.avgPerOrderVnd === null ? '—' : vnd(row.avgPerOrderVnd, vi)}</TableCell>
                  <TableCell numeric>{formatPct(row.mailerRate)}</TableCell>
                  <TableCell numeric>{vnd(row.packagingCostVnd, vi)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </section>
      ) : null}
    </>
  )
}

function Followed({ vi, feedback }: { vi: boolean; feedback: PackingFeedbackReport }) {
  const t = (viText: string, enText: string): string => (vi ? viText : enText)
  const { plans, followedRate, adjustedPlans, rejectedPlans, suggestions } = feedback
  const followed = Math.round((followedRate ?? 0) * plans)
  const parts = [
    { tone: 'good', label: t('Làm theo gợi ý', 'Followed'), value: followed },
    { tone: 'soft', label: t('Đã chỉnh', 'Adjusted'), value: adjustedPlans },
    { tone: 'rest', label: t('Đã từ chối', 'Rejected'), value: rejectedPlans },
  ]
  return (
    <div className="min-w-0">
      <h3>{t('Kế hoạch làm đúng theo hệ thống gợi ý', 'Plans followed as suggested')}</h3>
      <p className="ov-figure">
        {formatPct(followedRate)}{' '}
        <span className="ov-muted">{t(`${followed} trên ${plans} kế hoạch`, `${followed} of ${plans} plans`)}</span>
      </p>
      {plans > 0 ? (
        <div className="ov-stack ov-stack-tall" aria-hidden>
          {parts.map((part) => (part.value ? <i key={part.tone} data-tone={part.tone} style={{ flex: part.value }} /> : null))}
        </div>
      ) : null}
      <ul className="ov-stack-legend">
        {parts.map((part) => (
          <li key={part.tone}><i data-tone={part.tone} aria-hidden />{part.label} <b>{num(part.value)}</b></li>
        ))}
      </ul>
      {suggestions.slice(0, 5).map((item) => (
        <p key={`${item.reason}-${item.message}`} className="ov-note">{item.message}</p>
      ))}
    </div>
  )
}
