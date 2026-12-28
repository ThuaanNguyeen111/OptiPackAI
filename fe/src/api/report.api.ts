import { apiRequestBlob } from '../lib/api'
import type { DashboardPlatform } from './dashboard.api'

export type ReportSectionId = 'channels' | 'handling' | 'shipping' | 'packaging' | 'warehouse'
export type ReportFormat = 'xlsx' | 'pdf' | 'csv'

/** Tên file trong `Content-Disposition`; máy chủ mới biết CSV ra một file hay một gói zip. */
export function filenameOf(disposition: string | null): string | null {
  return disposition?.match(/filename="?([^";]+)"?/)?.[1] ?? null
}

/** Tải file báo cáo về máy và trả về tên file đã lưu. */
export async function downloadReport({ from, to, platform, sections, format, charts }: {
  from: string; to: string; platform: DashboardPlatform | ''; sections: ReportSectionId[]; format: ReportFormat; charts: boolean
}): Promise<string> {
  const qs = new URLSearchParams({ from, to, format, sections: sections.join(','), charts: String(charts) })
  if (platform) qs.set('platform', platform)
  let name: string | null = null
  const blob = await apiRequestBlob(`/dashboard/report/export?${qs}`, {
    timeoutMs: 60_000,
    onResponse: (res) => { name = filenameOf(res.headers.get('Content-Disposition')) },
  })
  const filename = name ?? `bao-cao.${format}`
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  // Thu hồi sau một nhịp để trình duyệt kịp bắt đầu tải.
  setTimeout(() => URL.revokeObjectURL(url), 1000)
  return filename
}
