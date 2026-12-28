import { useState } from 'react'
import { CircleCheck, Download, FileArchive } from 'lucide-react'
import type { ReportFormat, ReportSectionId } from '../../api/report.api'
import { formatApiError } from '../../lib/api'
import type { ReportSectionName } from '../../lib/report-sections'
import { Alert } from '../ui/Alert'
import { Button } from '../ui/Button'
import { Checkbox } from '../ui/Choice'
import { Modal } from '../ui/Modal'

const FORMATS: { id: ReportFormat; name: string; vi: string; en: string }[] = [
  { id: 'xlsx', name: 'Excel', vi: 'Mỗi mục một trang tính, số cộng trừ tiếp được', en: 'One sheet per section, numbers stay editable' },
  { id: 'pdf', name: 'PDF', vi: 'Trình bày sẵn để in hoặc gửi đi', en: 'Laid out for print or sharing' },
  { id: 'csv', name: 'CSV', vi: 'Bảng thô để đưa vào phần mềm khác', en: 'Raw tables for other software' },
]

/** Hình thu nhỏ của file: Excel là bảng ô, PDF là trang giấy, CSV là các dòng chữ. Có biểu đồ thì hình cũng có. */
const Thumb = ({ format, charts }: { format: ReportFormat; charts: boolean }) => (
  <span className="ov-thumb" data-format={format} aria-hidden>
    {format === 'csv' ? <>{['a,b,c', '12,8,40', '15,9,52'].map((line) => <em key={line}>{line}</em>)}</> : (
      <>
        {format === 'pdf' ? <u /> : null}
        {charts ? <span>{[45, 80, 60, 100, 70].map((height) => <i key={height} style={{ height: `${height}%` }} />)}</span> : null}
        <b />
      </>
    )}
  </span>
)

type State = { kind: 'choose' } | { kind: 'working' } | { kind: 'done'; file: string } | { kind: 'failed'; message: string }

/** Khung xuất báo cáo: chọn mục, chọn định dạng, thấy trước tên file. Lỗi thì giữ nguyên lựa chọn để thử lại. */
export function ExportDialog({
  vi, sections, initial, scope, fileScope, empty, onExport, onClose,
}: {
  vi: boolean
  sections: ReportSectionName[]
  /** Các mục đánh dấu sẵn. */
  initial: ReportSectionId[]
  /** Khoảng ngày và sàn của file, đã viết thành chữ. */
  scope: string
  fileScope: string
  /** Khoảng ngày đang xem không có đơn nào. */
  empty: boolean
  /** Tạo và tải file, trả về tên file máy chủ đặt. */
  onExport: (sections: ReportSectionId[], format: ReportFormat, charts: boolean) => Promise<string>
  onClose: () => void
}) {
  const t = (viText: string, enText: string): string => (vi ? viText : enText)
  const [chosen, setChosen] = useState<ReportSectionId[]>(initial)
  const [format, setFormat] = useState<ReportFormat>('xlsx')
  const [charts, setCharts] = useState(true)
  const [state, setState] = useState<State>({ kind: 'choose' })

  const withCharts = charts && format !== 'csv'
  const zipped = format === 'csv' && chosen.length > 1
  // Một mục CSV có thể gồm vài bảng, khi đó máy chủ cũng nén zip; tên cuối cùng lấy theo máy chủ.
  const file = `bao-cao_${fileScope}.${zipped ? 'zip' : format}`
  const make = async (): Promise<void> => {
    setState({ kind: 'working' })
    try {
      setState({ kind: 'done', file: await onExport(chosen, format, withCharts) })
    } catch (err) {
      setState({ kind: 'failed', message: formatApiError(err) })
    }
  }
  const toggle = (id: ReportSectionId): void =>
    setChosen((before) => sections.map((section) => section.id).filter((x) => (x === id ? !before.includes(x) : before.includes(x))))

  const working = state.kind === 'working'
  const title = t('Xuất báo cáo', 'Export report')

  if (empty) {
    return (
      <Modal open onClose={onClose} title={title} description={scope} closeLabel={t('Đóng', 'Close')}
        footer={<Button variant="secondary" onClick={onClose}>{t('Chọn lại khoảng ngày', 'Change the dates')}</Button>}>
        <p className="ov-none">{t('Không có đơn nào trong khoảng ngày và sàn này nên chưa có gì để xuất. Chọn khoảng ngày dài hơn hoặc xem tất cả sàn.', 'There are no orders for these days and platform, so there is nothing to export. Pick more days or all platforms.')}</p>
      </Modal>
    )
  }
  if (state.kind === 'done') {
    return (
      <Modal open onClose={onClose} title={t('Đã tạo xong file', 'Your file is ready')} closeLabel={t('Đóng', 'Close')}
        footer={<>
          <Button variant="secondary" onClick={() => setState({ kind: 'choose' })}>{t('Xuất file khác', 'Export another')}</Button>
          <Button onClick={onClose} data-autofocus>{t('Đóng', 'Close')}</Button>
        </>}>
        <div className="ov-export-done" role="status">
          <CircleCheck aria-hidden />
          <p><strong>{state.file}</strong><span>{t(`${chosen.length} mục. ${scope}`, `${chosen.length} sections. ${scope}`)}</span></p>
        </div>
        <p className="ov-note">{t('File nằm trong thư mục tải về của trình duyệt.', 'The file is in your browser download folder.')}</p>
      </Modal>
    )
  }
  return (
    <Modal
      open
      onClose={onClose}
      busy={working}
      title={title}
      description={scope}
      closeLabel={t('Đóng', 'Close')}
      footer={<>
        <Button variant="secondary" onClick={onClose} disabled={working}>{t('Đóng', 'Close')}</Button>
        <Button onClick={() => void make()} loading={working} disabled={chosen.length === 0} icon={<Download />}>
          {working ? t('Đang tạo file', 'Creating the file') : state.kind === 'failed' ? t('Thử lại', 'Try again') : t(`Tải ${chosen.length} mục`, `Download ${chosen.length} sections`)}
        </Button>
      </>}
    >
      <div className="ov-export" aria-busy={working}>
        {state.kind === 'failed' ? (
          <Alert tone="danger">{t('Chưa tạo được file.', 'The file was not created.')} {state.message}</Alert>
        ) : null}
        <fieldset disabled={working}>
          <legend>{t('Mục cần xuất', 'Sections')}</legend>
          <Button variant="ghost" className="ov-link" onClick={() => setChosen(chosen.length === sections.length ? [] : sections.map((section) => section.id))}>
            {chosen.length === sections.length ? t('Bỏ chọn hết', 'Clear all') : t('Chọn cả 5', 'Select all')}
          </Button>
          <ul>
            {sections.map((section) => (
              <li key={section.id}>
                <Checkbox checked={chosen.includes(section.id)} onChange={() => toggle(section.id)} disabled={working}
                  label={<><b>{section.name}</b><small>{section.about}</small></>} />
              </li>
            ))}
          </ul>
        </fieldset>
        <fieldset disabled={working}>
          <legend>{t('Định dạng', 'Format')}</legend>
          <div className="ov-formats" role="radiogroup" aria-label={t('Định dạng', 'Format')}
            onKeyDown={(event) => {
              const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key]
              if (!by) return
              event.preventDefault()
              const next = FORMATS[(FORMATS.findIndex((item) => item.id === format) + by + FORMATS.length) % FORMATS.length]!
              setFormat(next.id)
              event.currentTarget.querySelector<HTMLElement>(`[data-format="${next.id}"]`)?.focus()
            }}>
            {FORMATS.map(({ id, name, ...item }) => (
              <Button key={id} variant="ghost" role="radio" data-format={id} aria-checked={format === id} tabIndex={format === id ? 0 : -1} onClick={() => setFormat(id)}>
                <Thumb format={id} charts={charts && id !== 'csv'} /><b>{name}</b><small>{vi ? item.vi : item.en}</small>
              </Button>
            ))}
          </div>
          <div className="ov-export-charts">
            <Checkbox checked={withCharts} disabled={working || format === 'csv'} onChange={() => setCharts(!charts)} aria-describedby="xuat-bieu-do" label={<b>{t('Kèm biểu đồ', 'Include charts')}</b>} />
            <p id="xuat-bieu-do">{format === 'csv'
              ? t('File CSV chỉ chứa chữ và số nên không có biểu đồ. Chọn Excel hoặc PDF để kèm biểu đồ.', 'CSV files hold text and numbers only. Pick Excel or PDF to include charts.')
              : t('Biểu đồ đứng trước bảng số của từng mục.', 'Charts come before the tables of each section.')}</p>
          </div>
        </fieldset>
        <div className="ov-export-file" aria-live="polite">
          {zipped ? <FileArchive aria-hidden /> : <Download aria-hidden />}
          {chosen.length === 0 ? <p>{t('Chọn ít nhất một mục để xuất', 'Pick at least one section')}</p> : (
            <p>
              <strong>{file}</strong>
              {zipped ? <span>{t('Mỗi bảng là một file CSV, tất cả nằm trong một file nén .zip', 'One CSV file per table, all packed in one .zip')}</span> : null}
            </p>
          )}
        </div>
      </div>
    </Modal>
  )
}
