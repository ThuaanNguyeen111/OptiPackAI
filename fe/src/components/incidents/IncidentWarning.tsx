import { useEffect, useState } from 'react'
import { AlertTriangle, Images } from 'lucide-react'
import type { OpenIncident } from '../../api/order-groups.api'
import { Badge } from '../ui/Badge'
import { Button } from '../ui/Button'
import { Modal } from '../ui/Modal'
import { PhotoThumbs } from '../ui/PhotoThumbs'
import { cloudinaryThumb } from '../../lib/cloudinary-thumb'
import { cleanIncidentDetail } from '../../lib/incident-text'
import { formatDateTime } from '../../utils/format'

/** Xem ảnh bằng chứng cỡ lớn; bấm một ảnh mở ảnh gốc ở tab mới. */
export function EvidencePhotosDialog({ urls, title, vi, onClose }: { urls: string[]; title: string; vi: boolean; onClose: () => void }) {
  return (
    <Modal open onClose={onClose} title={title} closeLabel={vi ? 'Đóng' : 'Close'} size="lg" layer="system">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {urls.map((url, i) => (
          <a key={url} href={url} target="_blank" rel="noreferrer" title={vi ? 'Mở ảnh gốc' : 'Open original'}>
            <img
              src={cloudinaryThumb(url)}
              alt={`${vi ? 'Ảnh bằng chứng' : 'Evidence photo'} ${String(i + 1)}`}
              className="max-h-80 w-full rounded-md border border-line object-contain"
            />
          </a>
        ))}
      </div>
    </Modal>
  )
}

/** Nút "Xem ảnh bằng chứng (n)", chỉ đếm ảnh còn tải được. Không còn ảnh nào thì không hiện nút. */
export function EvidenceButton({ urls, label, vi }: { urls: string[]; label: string; vi: boolean }) {
  const [open, setOpen] = useState(false)
  const [broken, setBroken] = useState<readonly string[]>([])
  const urlsKey = urls.join('\n')
  useEffect(() => {
    const probes = urlsKey.split('\n').filter(Boolean).map((url) => {
      const image = new Image()
      image.onerror = () => setBroken((list) => [...list, url])
      image.src = cloudinaryThumb(url)
      return image
    })
    return () => {
      for (const image of probes) image.onerror = null
    }
  }, [urlsKey])
  const shown = urls.filter((url) => !broken.includes(url))
  if (shown.length === 0) return null
  return (
    <>
      <Button
        variant="secondary"
        size="sm"
        icon={<Images />}
        onClick={(event) => {
          event.stopPropagation()
          setOpen(true)
        }}
      >
        {vi ? 'Xem ảnh bằng chứng' : 'View evidence'} ({shown.length})
      </Button>
      {open ? <EvidencePhotosDialog urls={shown} title={label} vi={vi} onClose={() => setOpen(false)} /> : null}
    </>
  )
}

function whoText(item: OpenIncident, vi: boolean): string {
  const name = item.assigneeName
  if (item.waitingOn === 'picker') {
    return name
      ? vi ? `${name} (nhân viên lấy hàng) đang lấy món thay` : `${name} (picker) is picking the replacement`
      : vi ? 'Chưa giao nhân viên lấy hàng' : 'No picker assigned'
  }
  return vi
    ? `Chờ nhân viên lấy hàng lấy bổ sung, hoặc nhân viên đóng gói quyết định${name ? ` · nhân viên lấy hàng: ${name}` : ''}`
    : `Waiting for the picker to pick the missing part, or packaging staff to decide${name ? ` · picker: ${name}` : ''}`
}

/**
 * Cảnh báo sự cố của một nhóm đơn ở trang Đơn hàng: chip đỏ, bấm mở chi tiết gồm sự cố nào,
 * gặp ở bước nào, ai đang thực hiện bước đó và ảnh bằng chứng.
 */
export function IncidentChip({ incidents, vi }: { incidents: OpenIncident[] | undefined; vi: boolean }) {
  const [open, setOpen] = useState(false)
  if (!incidents || incidents.length === 0) return null
  const label = vi ? `Sự cố${incidents.length > 1 ? ` (${String(incidents.length)})` : ''}` : `Incident${incidents.length > 1 ? ` (${String(incidents.length)})` : ''}`
  return (
    <>
      <Button
        variant="ghost"
        size="sm"
        icon={<AlertTriangle />}
        className="mt-1 h-6 min-h-6 bg-danger-soft px-2 text-xs font-semibold text-danger hover:bg-danger-soft"
        title={vi ? 'Xem sự cố của đơn này' : 'See this order’s incident'}
        onClick={(event) => {
          event.stopPropagation()
          setOpen(true)
        }}
      >
        {label}
      </Button>
      {open ? (
        <Modal
          open
          onClose={() => setOpen(false)}
          title={vi ? 'Sự cố đang xảy ra' : 'Open incidents'}
          description={`${vi ? 'Nhóm đơn' : 'Group'} ${incidents[0]?.groupCode ?? incidents[0]?.groupId.slice(-8) ?? ''}`}
          icon={<AlertTriangle className="text-danger" />}
          closeLabel={vi ? 'Đóng' : 'Close'}
          size="lg"
        >
          <ul className="space-y-4">
            {incidents.map((item) => {
              const { detail, note } = cleanIncidentDetail(item.detail, item.reporterName, item.note)
              return (
                <li key={`${item.kind}:${item.groupId}`} className="space-y-2 rounded-lg border border-line p-3 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={item.kind === 'missing' ? 'warning' : 'danger'}>
                      {item.kind === 'missing' ? (vi ? 'Thiếu hàng' : 'Missing') : (vi ? 'Hàng hỏng' : 'Damaged')}
                    </Badge>
                    <span className="font-semibold text-ink">{detail}</span>
                  </div>
                  {note ? <p className="text-ink-muted">{vi ? 'Ghi chú: ' : 'Note: '}{note}</p> : null}
                  <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
                    <dt className="text-ink-muted">{vi ? 'Gặp ở bước' : 'Step'}</dt>
                    <dd className="font-medium text-ink">{item.stepLabel}</dd>
                    <dt className="text-ink-muted">{vi ? 'Đang thực hiện' : 'In charge'}</dt>
                    <dd className="text-ink">{whoText(item, vi)}</dd>
                    <dt className="text-ink-muted">{vi ? 'Người báo' : 'Reported by'}</dt>
                    <dd className="text-ink">
                      {item.reporterName ?? '—'}
                      {item.reportedAt ? ` · ${formatDateTime(item.reportedAt)}` : ''}
                    </dd>
                  </dl>
                  {item.kind === 'damaged' ? (
                    <div className="space-y-2">
                      {item.reports.length > 1 ? (
                        <ul className="space-y-2 border-t border-line pt-2">
                          {item.reports.map((report, index) => (
                            <li key={`${report.at}:${String(index)}`} className="space-y-1">
                              <p className="text-xs text-ink-muted">
                                <span className="font-medium text-ink">{vi ? `Lần ${String(index + 1)}` : `Report ${String(index + 1)}`}</span>
                                {' · '}{report.reporterName ?? '—'} · {formatDateTime(report.at)}
                              </p>
                              {report.photoUrls.length > 0 ? (
                                <PhotoThumbs urls={report.photoUrls} alt={vi ? 'Ảnh hàng hỏng' : 'Damaged item'} size="h-14 w-14" />
                              ) : null}
                            </li>
                          ))}
                        </ul>
                      ) : null}
                      {item.photoUrls.length > 0 ? (
                        <EvidenceButton urls={item.photoUrls} label={vi ? 'Ảnh bằng chứng hàng hỏng' : 'Damage evidence'} vi={vi} />
                      ) : (
                        <p className="text-xs text-ink-subtle">{vi ? 'Không kèm ảnh.' : 'No photos attached.'}</p>
                      )}
                    </div>
                  ) : null}
                </li>
              )
            })}
          </ul>
        </Modal>
      ) : null}
    </>
  )
}
