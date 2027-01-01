import { RefreshCw, ScanLine, WifiOff } from 'lucide-react'
import { Button } from '../../ui/Button'
import { Input } from '../../ui/Input'
import type { PickLayout } from '../../../hooks/usePickLayout'

const bar = (width: string, height?: string) => <i className="pk-wait" style={{ width, height }} />

/** Khung bố cục lúc đổi nhóm: cùng lưới, cùng chỗ với trang thật nên dữ liệu về không giật. Không có chữ nào của nhóm cũ, ô quét khóa. */
export function PickWaiting({ vi, layout, code, items, trays, mapped, error, onRetry }: { vi: boolean; layout: PickLayout; code: string; items: number; trays: number; mapped: boolean; error: string | null; onRetry: () => void }) {
  const title = error ? (vi ? 'Chưa tải được nhóm này' : 'Could not load this group') : vi ? 'Đang mở nhóm' : 'Opening group'
  const rows = Array.from({ length: Math.min(items, 8) }, (_, i) => i)
  const list = layout.list
  return (
    <div className="pk-bench" data-list={list} data-wide={layout.wide || undefined} data-waiting={error ? 'error' : 'loading'} aria-busy={!error}>
      {list === 'strip' ? (
        <section className="pk-strip" data-few={items <= 2 || undefined} aria-hidden>
          <div className="pk-strip-sum">{bar('96px')}{bar('120px', '4px')}</div>
          <ol>{rows.map((i) => <li key={i}><div className="pk-wait-row">{bar('110px')}{bar('84px')}</div></li>)}</ol>
        </section>
      ) : null}
      <section className="pk-place" data-mapped={mapped ? '' : undefined} role={error ? 'alert' : 'status'}>
        <header>
          <p className="pk-code">{bar('min(340px, 100%)', '34px')}</p>
          <p className="pk-place-text">
            <b>{title}</b>
            <span className="font-mono">{code}</span>
          </p>
        </header>
        {mapped ? (
          <div className="pk-shelf-box" style={{ minHeight: 180 }}>
            <div className="pk-shelf-wait">{[0, 1, 2].map((rack) => <i key={rack} />)}</div>
          </div>
        ) : null}
      </section>
      <div className="pk-load">
        <div className="pk-item" style={{ minHeight: layout.itemHeight }}>
          {error ? (
            <p className="pk-wait-error">
              <WifiOff aria-hidden />
              <span>{error}</span>
            </p>
          ) : (
            <>{bar('220px', '18px')}{bar('320px')}{bar('260px')}</>
          )}
        </div>
        <section className="pk-trays" aria-hidden>
          <header><h2>{vi ? 'Bỏ vào khay' : 'Put in tray'}</h2></header>
          <ul data-many={trays > 4 || undefined}>
            {Array.from({ length: trays }, (_, i) => (
              <li key={i}><div><b className="pk-tray-letter">{String.fromCharCode(65 + i)}</b>{bar('120px')}</div></li>
            ))}
          </ul>
        </section>
      </div>
      <div className="pk-work">
        <div className="pk-scan">
          <div className="pk-barcode">{bar('542px', '64px')}</div>
          <p className="pk-scan-status"><span>{error ? (vi ? 'Ô quét đang khóa' : 'Scanning is locked') : vi ? 'Đang tải, chưa quét được' : 'Loading, scanning is locked'}</span></p>
          <div className="pk-scan-row"><Input aria-label={vi ? 'Quét mã kệ/SKU' : 'Scan bin code or SKU'} prefix={<ScanLine />} disabled className="pk-scan-input" /></div>
        </div>
        <div className="pk-action">
          <Button size="lg" className="pk-confirm" disabled={!error} icon={error ? <RefreshCw /> : <ScanLine />} onClick={onRetry}>
            {error ? (vi ? 'Thử lại' : 'Try again') : vi ? 'Đang tải' : 'Loading'}
          </Button>
        </div>
      </div>
    </div>
  )
}
