import { useState, type ReactNode } from 'react'
import { ArrowDown, ArrowUp, ChevronDown, ChevronsUpDown } from 'lucide-react'
import type { Figure } from '../../lib/report-model'
import { changeOf } from '../../lib/report-operations'
import { Button } from '../ui/Button'
import { HelpLabel, type HelpContent } from '../ui/HelpTip'
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '../ui/Table'
import { num } from './overview-format'

export type Show = (value: number) => string

/** So với khoảng ngày trước. `good`: tăng là tốt (1), giảm là tốt (-1), chỉ ghi mức thay đổi (0). Không có gì để so thì không hiện. */
export function Delta({ vi, figure, show, good = 1, points = false }: { vi: boolean; figure: Figure; show: Show; good?: 1 | -1 | 0; points?: boolean }) {
  if (figure.now === null || figure.before === null) return null
  const change = changeOf(figure.now, figure.before, points)
  if (!change || change.amount >= 1000) return <span className="rp-delta">{vi ? 'trước' : 'was'} {show(figure.before)}</span>
  if (!change.way) return <span className="rp-delta">{vi ? 'không đổi' : 'no change'}</span>
  const Arrow = change.way === 'up' ? ArrowUp : ArrowDown
  const word = change.way === 'up' ? (vi ? 'tăng' : 'up') : vi ? 'giảm' : 'down'
  return (
    <span className="rp-delta" data-mood={good === 0 ? undefined : (change.way === 'up') === (good > 0) ? 'good' : 'bad'}>
      <Arrow aria-hidden />{word} {num(change.amount, 1)}{points ? (vi ? ' điểm %' : ' pts') : '%'}
    </span>
  )
}

/** Tên kèm "?" nếu có lời giải thích. */
export const Name = ({ vi, help, children }: { vi: boolean; help?: HelpContent | null; children: string }): ReactNode =>
  help ? <HelpLabel help={help} label={vi ? 'Giải thích' : 'About'}>{children}</HelpLabel> : children

/** Khối con trong một mục: tên, ghi chú bên phải, nội dung. */
export function Block({ title, aside, children }: { title: ReactNode; aside?: ReactNode; children: ReactNode }) {
  return (
    <div className="rp-block">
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

export const FullTables = ({ vi, children }: { vi: boolean; children: ReactNode }): ReactNode => (
  <details className="rp-full"><summary><ChevronDown aria-hidden />{vi ? 'Bảng số đầy đủ' : 'Full tables'}</summary>{children}</details>
)

export type CompareRow = { name: string; help?: HelpContent; figure: Figure; show: Show; good?: 1 | -1 | 0; points?: boolean }

/** Khoảng trước, hiện tại, thay đổi. Xem "Tất cả" thì chỉ còn cột hiện tại. */
export function CompareTable({ vi, rows, before, now }: { vi: boolean; rows: CompareRow[]; before: string | null; now: string }) {
  const missing = vi ? 'Chưa có' : 'None yet'
  const cell = (value: number | null, show: Show): string => (value === null ? missing : show(value))
  return (
    <div className="rp-table rp-compare">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{vi ? 'Chỉ số' : 'Figure'}</TableHead>
            {before ? <TableHead numeric>{vi ? 'Khoảng trước' : 'Before'} <small>{before}</small></TableHead> : null}
            <TableHead numeric>{vi ? 'Hiện tại' : 'Now'} <small>{now}</small></TableHead>
            {before ? <TableHead numeric>{vi ? 'Thay đổi' : 'Change'}</TableHead> : null}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map(({ name, help, figure, show, good, points }) => (
            <TableRow key={name}>
              <TableCell><Name vi={vi} help={help}>{name}</Name></TableCell>
              {before ? <TableCell numeric>{cell(figure.before, show)}</TableCell> : null}
              <TableCell numeric><b>{cell(figure.now, show)}</b></TableCell>
              {before ? <TableCell numeric>{figure.now === null || figure.before === null ? missing : <Delta {...{ vi, figure, show, good, points }} />}</TableCell> : null}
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
export function SortTable<T>({ vi, caption, rows, columns, id }: { vi: boolean; caption: string; rows: readonly T[]; columns: Column<T>[]; id: (row: T) => string }) {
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
      <h4>{caption}</h4>
      {columns.some((column) => column.help) ? (
        <p className="rp-phone-help">{columns.map((column) => (column.help ? <span key={column.name}><Name vi={vi} help={column.help}>{column.name}</Name></span> : null))}</p>
      ) : null}
      <Table aria-label={caption}>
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
