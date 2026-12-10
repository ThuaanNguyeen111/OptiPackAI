import { Boxes } from 'lucide-react'
import { formatPackDuration } from '../../lib/packing-report-display'
import { STAGE_COLOR } from '../../lib/stage-colors'
import type { PackingReport } from '../../types/packing-plan'
import { PackingReportsPanel } from '../packing/PackingSettingsReports'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/Table'

function formatPct(rate: number | null): string {
  if (rate === null) return '—'
  return `${(rate * 100).toFixed(1)}%`
}

/** Tab "Báo cáo đóng gói" của trang Tổng quan: theo khoảng ngày đang chọn. */
export function PackingReportTab({
  vi,
  from,
  to,
  report: packReport,
}: {
  vi: boolean
  from: string
  to: string
  report: PackingReport | null
}) {
  const qualityLine = packReport
    ? vi
      ? `Quét ${formatPct(packReport.scanRate)} · có ảnh ${formatPct(packReport.sealPhotoRate ?? null)} · TB đóng ${formatPackDuration(packReport.avgPackMinutes, true)}`
      : `Scan ${formatPct(packReport.scanRate)} · photo ${formatPct(packReport.sealPhotoRate ?? null)} · avg pack ${formatPackDuration(packReport.avgPackMinutes, false)}`
    : null

  return (
    <>
      <PackingReportsPanel vi={vi} from={from} to={to} report={packReport} />
      <section className="dash-card">
        <h3 className="dash-card-title">
          <Boxes className="h-4 w-4" style={{ color: STAGE_COLOR.pack }} aria-hidden />
          {vi ? 'Nhân viên đóng gói' : 'Packing staff'}
        </h3>
        {qualityLine ? <p className="dash-note mt-2">{qualityLine}</p> : null}
        {!packReport || packReport.byStaff.length === 0 ? (
          <p className="dash-empty mt-3">
            {vi ? 'Chưa có dữ liệu đóng gói trong kỳ.' : 'No packing data in this range.'}
          </p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <Table className="dash-table w-full text-left">
              <TableHeader>
                <TableRow>
                  <TableHead>{vi ? 'Nhân viên' : 'Staff'}</TableHead>
                  <TableHead className="text-right">{vi ? 'Nhóm' : 'Groups'}</TableHead>
                  <TableHead className="text-right">{vi ? 'Kiện' : 'Parcels'}</TableHead>
                  <TableHead className="text-right">{vi ? 'TB đóng' : 'Avg pack'}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {packReport.byStaff.map((row) => (
                  <TableRow key={row.staffId}>
                    <TableCell className="font-medium">{row.name ?? row.staffId}</TableCell>
                    <TableCell className="text-right">{row.groups}</TableCell>
                    <TableCell className="text-right">{row.parcels}</TableCell>
                    <TableCell className="text-right">{formatPackDuration(row.avgPackMinutes, vi)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </section>
    </>
  )
}
