import { useId, useRef, useState, type CSSProperties, type ReactNode, type TouchEvent } from 'react'
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, ChevronsUpDown, Table2 } from 'lucide-react'
import type { Figure } from '../../lib/report-model'
import { changeOf } from '../../lib/report-operations'
import { Button } from '../ui/Button'
import { HelpLabel, type HelpContent } from '../ui/HelpTip'
import { Drawer } from '../ui/Modal'
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '../ui/Table'
import { Skeleton } from '../ui/Spinner'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../ui/Tabs'
import { num } from './overview-format'

export type Show = (value: number) => string

/** So với khoảng ngày trước. `good`: tăng là tốt (1), giảm là tốt (-1), chỉ ghi mức thay đổi (0). Không có gì để so thì không hiện. */
export function Delta({ vi, figure, show, good = 1, points = false, beside = false }: { vi: boolean; figure: Figure; show: Show; good?: 1 | -1 | 0; points?: boolean; /** Số trước đã đứng ngay bên cạnh, không nhắc lại. */ beside?: boolean }) {
  if (figure.now === null || figure.before === null) return null
  const change = changeOf(figure.now, figure.before, points)
  const huge = !change || change.amount >= 1000
  const mood = good === 0 || figure.now === figure.before ? undefined : (figure.now > figure.before) === (good > 0) ? 'good' : 'bad'
  if (huge && !beside) return <span className="rp-delta" data-was={mood ?? ''}>{vi ? 'trước' : 'was'} {show(figure.before)}</span>
  const way = huge ? (figure.now === figure.before ? null : figure.now > figure.before ? 'up' : 'down') : change.way
  if (!way) return <span className="rp-delta">{vi ? 'không đổi' : 'no change'}</span>
  const Arrow = way === 'up' ? ArrowUp : ArrowDown
  const word = way === 'up' ? (vi ? 'tăng' : 'up') : vi ? 'giảm' : 'down'
  return (
    <span className="rp-delta" data-mood={mood}>
      <Arrow aria-hidden />{word} {huge ? show(Math.abs(figure.now - figure.before)) : `${num(change.amount, 1)}${points ? (vi ? ' điểm %' : ' pts') : '%'}`}
    </span>
  )
}

/** Tên kèm "?" nếu có lời giải thích. */
export const Name = ({ vi, help, children }: { vi: boolean; help?: HelpContent | null; children: string }): ReactNode =>
  help ? <HelpLabel help={help} label={vi ? 'Giải thích' : 'About'}>{children}</HelpLabel> : children

/** Khối con trong một mục: tên, ghi chú bên phải, nội dung. */
export function Block({ title, aside, children, grow = false }: { title: ReactNode; aside?: ReactNode; children: ReactNode; /** Khối này nhận phần chiều cao còn thừa của cột. */ grow?: boolean }) {
  return (
    <div className="rp-block" data-grow={grow || undefined}>
      <div className="rp-block-head"><h3>{title}</h3>{aside}</div>
      {children}
    </div>
  )
}

/** Một thanh chia đoạn kèm chú thích có số. */
export function Split({ parts }: { parts: [tone: string, name: string, value: number][] }) {
  return (
    <>
      <div className="ov-stack ov-stack-tall" aria-hidden>
        {parts.map(([tone, , value]) => (value ? <i key={tone} data-tone={tone} style={{ flex: value }} /> : null))}
      </div>
      <ul className="ov-stack-legend">
        {parts.map(([tone, name, value]) => <li key={tone}><i data-tone={tone} aria-hidden />{name} <b>{num(value)}</b></li>)}
      </ul>
    </>
  )
}

export type FactRow = { name: string; help?: HelpContent; note?: string; value: ReactNode; delta?: ReactNode }
export function Facts({ vi, rows }: { vi: boolean; rows: FactRow[] }) {
  return (
    <dl className="rp-facts">
      {rows.map((row) => (
        <div key={row.name}>
          <dt><Name vi={vi} help={row.help}>{row.name}</Name>{row.note ? <small>{row.note}</small> : null}</dt>
          <dd>{row.delta}<b>{row.value}</b></dd>
        </div>
      ))}
    </dl>
  )
}

/* ——— Bảng số đầy đủ ——— */

/** Nút ở đầu mục, mở khung lớn bên phải với hai tab. Trang phía dưới không bị đẩy dài. */
export function FullTables({ vi, section, dates, compare, detail }: { vi: boolean; section: string; dates: { now: string; before: string | null }; compare: ReactNode; detail: ReactNode }) {
  const [open, setOpen] = useState(false)
  const name = vi ? 'Bảng số đầy đủ' : 'Full tables'
  return (
    <>
      <Button variant="secondary" size="sm" className="rp-open" icon={<Table2 />} onClick={() => setOpen(true)} aria-label={`${name}: ${section}`}>{name}</Button>
      <Drawer open={open} onClose={() => setOpen(false)} title={`${section}: ${vi ? 'bảng số đầy đủ' : 'full tables'}`} description={dates.before ? `${dates.now}, ${vi ? 'so với' : 'against'} ${dates.before}` : dates.now} closeLabel={vi ? 'Đóng' : 'Close'} className="max-w-[72rem]">
        <Tabs defaultValue="compare" className="ov rp rp-full">
          <TabsList>
            <TabsTrigger value="compare">{vi ? 'So sánh' : 'Compare'}</TabsTrigger>
            <TabsTrigger value="detail">{vi ? 'Chi tiết' : 'Details'}</TabsTrigger>
          </TabsList>
          <TabsContent value="compare">{compare}</TabsContent>
          <TabsContent value="detail">{detail}</TabsContent>
        </Tabs>
      </Drawer>
    </>
  )
}

/**
 * Danh sách sang trang. Mọi trang cùng nằm một chỗ và chỉ hiện một, nên trang ít dòng hay tên dài đều không làm trang web nhảy.
 * Ít hơn một trang thì không có nút.
 */
export function Paged<T>({ vi, rows, size, name, item, head, foot, className }: {
  vi: boolean
  rows: readonly T[]
  size: number
  name: string
  item: (row: T, shown: boolean) => ReactNode
  head?: ReactNode
  /** Đứng cùng hàng với nút sang trang. */
  foot?: ReactNode
  className?: string
}) {
  const id = useId()
  const [asked, setPage] = useState(0)
  const start = useRef<{ x: number; y: number } | null>(null)
  const pages = Math.max(1, Math.ceil(rows.length / size))
  const page = Math.min(asked, pages - 1)
  const move = (by: number): void => setPage(Math.max(0, Math.min(pages - 1, page + by)))
  const first = page * size
  return (
    <div className={`rp-paged ${className ?? ''}`}>
      {head}
      <div id={id} className="rp-pages" style={{ '--rows': pages > 1 ? size : rows.length } as CSSProperties}
        onTouchStart={(event: TouchEvent) => { const touch = event.touches[0]; start.current = touch ? { x: touch.clientX, y: touch.clientY } : null }}
        onTouchEnd={(event: TouchEvent) => {
          const touch = event.changedTouches[0]
          if (!start.current || !touch) return
          const [dx, dy] = [touch.clientX - start.current.x, touch.clientY - start.current.y]
          if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.5) move(dx < 0 ? 1 : -1)
        }}>
        {Array.from({ length: pages }, (_, at) => (
          <ul key={at} aria-label={name} data-off={at === page ? undefined : true} inert={at !== page}>
            {rows.slice(at * size, (at + 1) * size).map((row) => item(row, at === page))}
          </ul>
        ))}
      </div>
      {pages > 1 || foot ? (
        <div className="rp-pager">
          {foot ?? <span />}
          {pages > 1 ? (
            <div role="group" aria-label={`${name}: ${vi ? 'sang trang' : 'pages'}`} onKeyDown={(event) => { if (event.key === 'ArrowRight') move(1); if (event.key === 'ArrowLeft') move(-1) }}>
              <span aria-live="polite">{num(first + 1)} {vi ? 'đến' : 'to'} {num(Math.min(rows.length, first + size))} {vi ? 'trong' : 'of'} {num(rows.length)}</span>
              <Button variant="secondary" size="sm" iconOnly aria-controls={id} aria-label={vi ? 'Trang trước' : 'Previous page'} disabled={page === 0} onClick={() => move(-1)}><ChevronLeft /></Button>
              <Button variant="secondary" size="sm" iconOnly aria-controls={id} aria-label={vi ? 'Trang sau' : 'Next page'} disabled={page === pages - 1} onClick={() => move(1)}><ChevronRight /></Button>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

export type CompareRow = { name: string; help?: HelpContent; figure: Figure; show: Show; good?: 1 | -1 | 0; points?: boolean }

/** Khoảng trước, hiện tại, thay đổi. Xem "Tất cả" thì chỉ còn cột hiện tại. */
export function CompareTable({ vi, rows, before, now }: { vi: boolean; rows: CompareRow[]; before: string | null; now: string }) {
  const missing = vi ? 'Chưa có' : 'None yet'
  const cell = (value: number | null, show: Show): string => (value === null ? missing : show(value))
  return (
    <div className="rp-table rp-compare">
      <Table stickyHeader containerClassName="overflow-visible">
        <TableHeader>
          <TableRow>
            <TableHead>{vi ? 'Chỉ số' : 'Figure'}</TableHead>
            {before ? <TableHead numeric>{vi ? 'Khoảng trước' : 'Before'} <small data-date={before} /></TableHead> : null}
            <TableHead numeric>{vi ? 'Hiện tại' : 'Now'} <small data-date={now} /></TableHead>
            {before ? <TableHead numeric>{vi ? 'Thay đổi' : 'Change'}</TableHead> : null}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map(({ name, help, figure, show, good, points }) => (
            <TableRow key={name}>
              <TableCell><Name vi={vi} help={help}>{name}</Name></TableCell>
              {before ? <TableCell numeric>{cell(figure.before, show)}</TableCell> : null}
              <TableCell numeric><b>{cell(figure.now, show)}</b></TableCell>
              {before ? <TableCell numeric>{figure.now === null || figure.before === null ? missing : <Delta {...{ vi, figure, show, good, points }} beside />}</TableCell> : null}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}

export type Column<T> = {
  name: string
  help?: HelpContent
  /** Giá trị để xếp; null luôn đứng cuối. */
  by: (row: T) => number | string | null
  cell: (row: T) => ReactNode
  numeric?: boolean
  total?: ReactNode
}

/** Bảng xếp được theo cột: bấm một lần xếp giảm, bấm nữa xếp tăng. */
export function SortTable<T>({ vi, caption, rows, columns, id, note }: { vi: boolean; caption: string; rows: readonly T[]; columns: Column<T>[]; id: (row: T) => string; note?: string }) {
  const [sort, setSort] = useState<{ at: number; down: boolean } | null>(null)
  const by = sort ? columns[sort.at]?.by : undefined
  const sorted = by && sort
    ? [...rows].sort((a, b) => {
        const [x, y] = [by(a), by(b)]
        if (x === null || y === null) return Number(x === null) - Number(y === null)
        const order = typeof x === 'string' ? x.localeCompare(String(y), 'vi') : x - Number(y)
        return sort.down ? -order : order
      })
    : rows
  return (
    <div className="rp-table">
      <h3>{caption}</h3>
      {note ? <p className="ov-muted">{note}</p> : null}
      {columns.some((column) => column.help) ? (
        <p className="rp-phone-help">{columns.map((column) => (column.help ? <span key={column.name}><Name vi={vi} help={column.help}>{column.name}</Name></span> : null))}</p>
      ) : null}
      <Table aria-label={caption} stickyHeader containerClassName="overflow-visible">
        <TableHeader>
          <TableRow>
            {columns.map((column, at) => {
              const on = sort?.at === at
              const Icon = on ? (sort.down ? ArrowDown : ArrowUp) : ChevronsUpDown
              return (
                <TableHead key={column.name} numeric={column.numeric} aria-sort={on ? (sort.down ? 'descending' : 'ascending') : 'none'}>
                  <Button variant="ghost" className="rp-sort" data-on={on || undefined} onClick={() => setSort(on ? { at, down: !sort.down } : { at, down: Boolean(column.numeric) })}>
                    {column.name}<Icon aria-hidden />
                  </Button>
                  {column.help ? <Name vi={vi} help={column.help}>{''}</Name> : null}
                </TableHead>
              )
            })}
          </TableRow>
        </TableHeader>
        <TableBody>
          {sorted.map((row) => (
            <TableRow key={id(row)}>
              {columns.map((column) => <TableCell key={column.name} numeric={column.numeric}>{column.cell(row)}</TableCell>)}
            </TableRow>
          ))}
        </TableBody>
        {columns.some((column) => column.total !== undefined) ? (
          <TableFooter>
            <TableRow>{columns.map((column) => <TableCell key={column.name} numeric={column.numeric} data-label={column.name}>{column.total}</TableCell>)}</TableRow>
          </TableFooter>
        ) : null}
      </Table>
    </div>
  )
}

/** Khung chờ lần đầu, cùng hình với trang thật: hàng số chính, biểu đồ, thời gian từng chặng. */
export function ReportWaiting({ vi }: { vi: boolean }) {
  return (
    <div className="rp-body" role="status" aria-busy="true">
      <span className="sr-only">{vi ? 'Đang tải báo cáo' : 'Loading the report'}</span>
      <div className="ov-card rp-top" aria-hidden>
        <div className="rp-key">{[0, 1, 2, 3].map((i) => <div key={i} className="rp-key-wait"><Skeleton className="w-3/5" /><Skeleton className="h-7 w-2/5" /><Skeleton className="w-1/4" /></div>)}</div>
        <div className="rp-notes"><Skeleton className="w-40" /><ul data-count={3}>{[0, 1, 2].map((i) => <li key={i} className="grid gap-2"><Skeleton className="h-5 w-4/5" /><Skeleton className="h-5 w-1/2" /><Skeleton className="w-full" /><Skeleton className="w-3/5" /><Skeleton className="w-1/4" /></li>)}</ul></div>
      </div>
      <div className="ov-card rp-section" aria-hidden>
        <Skeleton className="h-5 w-36" />
        <div className="rp-flow"><div><Skeleton className="w-52" /><Skeleton className="h-6 w-80 max-w-full" /><Skeleton className="h-[19rem] w-full" /></div><div><Skeleton className="w-36" /><Skeleton className="h-[21rem] w-full" /></div></div>
      </div>
    </div>
  )
}
