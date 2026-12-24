import type { PackagingUsageLine } from '../../types/packing-plan'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/Table'

const head = 'h-auto bg-transparent px-0 py-1 text-xs font-normal text-ink-subtle'

/** AOFP-780 — tồn kho trước và sau khi đóng của đúng những thùng, túi, vật tư mà kiện này dùng. */
export function PackagingUsageTable({ lines, vi }: { lines: PackagingUsageLine[]; vi: boolean }) {
  if (lines.length === 0) return null
  const consumed = lines.every((line) => line.consumed)
  return (
    <section className="border-t border-line px-3.5 py-2.5" aria-label={vi ? 'Tồn kho trước và sau khi đóng' : 'Stock before and after packing'}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-2">
        <h4 className="text-xs font-semibold text-ink">{vi ? 'Tồn kho' : 'Stock'}</h4>
        <span className="text-xs text-ink-muted">
          {consumed
            ? vi ? 'Đã trừ khi niêm phong' : 'Deducted at sealing'
            : vi ? 'Sẽ trừ khi niêm phong' : 'Deducted when sealed'}
        </span>
      </div>
      <Table containerClassName="mt-1 overflow-x-auto" className="text-xs">
        <TableHeader className="[&_tr]:border-0">
          <TableRow className="border-0 hover:bg-transparent">
            <TableHead scope="col" className={`${head} pr-2 text-left`}>{vi ? 'Vật tư dùng' : 'Item used'}</TableHead>
            <TableHead scope="col" className={`${head} px-1.5 text-right`}>{vi ? 'Trước' : 'Before'}</TableHead>
            <TableHead scope="col" className={`${head} px-1.5 text-right`}>{vi ? 'Dùng' : 'Used'}</TableHead>
            <TableHead scope="col" className={`${head} pl-1.5 text-right`}>{vi ? 'Sau' : 'After'}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody className="tabular-nums">
          {lines.map((line) => (
            <TableRow key={line.code} className="border-t border-b-0 border-line align-top hover:bg-transparent">
              <TableHead scope="row" className="h-auto bg-transparent px-0 py-1.5 pr-2 text-left text-xs font-medium whitespace-normal text-ink">
                <span className="block">{line.name}</span>
                {line.name !== line.code ? <span className="block font-mono font-normal break-all text-ink-muted">{line.code}</span> : null}
                {line.missing > 0 ? (
                  <span className="block font-medium text-danger">
                    {vi ? `Kho thiếu ${String(line.missing)}` : `Short by ${String(line.missing)}`}
                  </span>
                ) : null}
              </TableHead>
              <TableCell className="px-1.5 py-1.5 text-right text-ink">{line.before ?? '—'}</TableCell>
              <TableCell className="px-1.5 py-1.5 text-right text-ink-muted">{line.quantity}</TableCell>
              <TableCell className="py-1.5 pr-0 pl-1.5 text-right text-sm font-semibold text-ink">{line.after ?? '—'}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </section>
  )
}
