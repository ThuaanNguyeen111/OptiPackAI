import type { CSSProperties, ReactNode } from 'react'
import { RefreshCw, ScanLine, WifiOff } from 'lucide-react'
import { Button } from '../../ui/Button'
import { Input } from '../../ui/Input'
import { layoutProps, type PickLayout } from '../../../hooks/usePickLayout'

const bar = (width: string, height?: string) => <i className="pk-wait" style={{ width, height }} />

/**
 * Khung bố cục lúc đổi nhóm: cùng lưới, cùng chỗ với trang thật nên dữ liệu về không giật. Không có chữ nào
 * của nhóm cũ, ô quét khóa. Tải lỗi thì báo ngay trong khung, nút Thử lại nằm đúng chỗ nút xác nhận.
 */
export function PickWaiting({ vi, layout, code, items, trays, error, onRetry, footer }: { vi: boolean; layout: PickLayout; code: string; items: number; trays: number; error: string | null; onRetry: () => void; footer?: ReactNode }) {
  const title = error ? (vi ? 'Chưa tải được nhóm này' : 'Could not load this group') : vi ? 'Đang mở nhóm' : 'Opening group'
  // Khung hẹp chưa chia sẵn chiều cao: chừa đúng chiều cao kệ của kho này (kệ cao 126 px, kệ thấp 23 px mỗi tầng).
  const shelf = !layout.wide && layout.mapped ? ({ '--face': `${String((layout.beside ? 7.875 : layout.tiers * 1.4375) - 0.25)}rem` } as CSSProperties) : undefined
  return (
    <div className="pk-bench" data-waiting={error ? 'error' : 'loading'} data-trays={trays > 0 || undefined} aria-busy={!error} {...layoutProps(layout)}>
      <section className="pk-place" style={shelf} data-mapped={layout.mapped ? '' : undefined} data-beside={layout.mapped && layout.beside ? '' : undefined} role={error ? 'alert' : 'status'}>
        <header>
          <p className="pk-code">{bar('min(25rem, 100%)', '2.75rem')}</p>
          <p className="pk-place-text">
            <b>{title}</b>
            <span className="font-mono">{code}</span>
          </p>
        </header>
        {layout.mapped ? (
          <div className="pk-shelf-box">
            <div className="pk-shelf-wait">
              {(layout.beside ? [0] : [0, 1, 2]).map((rack) => (
                <i key={rack} />
              ))}
            </div>
          </div>
        ) : null}
        <div className="pk-aisle" data-plain={layout.mapped ? undefined : ''} data-line={layout.beside && !layout.wide ? '' : undefined} />
      </section>
      <div className="pk-work">
        <div className="pk-item">
          {error ? (
            <p className="pk-wait-error">
              <WifiOff aria-hidden />
              <span>{error}</span>
            </p>
          ) : (
            <>
              {bar('14rem', '1.25rem')}
              {bar('20rem')}
              {bar('17rem')}
            </>
          )}
        </div>
        <div className="pk-scan">
          <div className="pk-barcode">{bar('33.875rem', '4rem')}</div>
          <p className="pk-scan-status">
            <span>{error ? (vi ? 'Ô quét đang khóa' : 'Scanning is locked') : vi ? 'Đang tải, chưa quét được' : 'Loading, scanning is locked'}</span>
          </p>
          <div className="pk-scan-row">
            <Input aria-label={vi ? 'Quét mã kệ/SKU' : 'Scan bin code or SKU'} prefix={<ScanLine />} disabled className="pk-scan-input" />
          </div>
        </div>
        <div className="pk-action">
          <Button size="lg" className="pk-confirm" disabled={!error} icon={error ? <RefreshCw /> : <ScanLine />} onClick={onRetry}>
            {error ? (vi ? 'Thử lại' : 'Try again') : vi ? 'Đang tải' : 'Loading'}
          </Button>
        </div>
      </div>
      {trays > 0 ? (
        <section className="pk-trays" aria-hidden>
          <header>
            <h2>{vi ? 'Bỏ vào khay' : 'Put in tray'}</h2>
          </header>
          <ul>
            {Array.from({ length: trays }, (_, i) => (
              <li key={i}>
                <div>
                  <b className="pk-tray-letter">{String.fromCharCode(65 + i)}</b>
                  {bar('8rem')}
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <section className="pk-list" data-footer={footer ? '' : undefined}>
        <header>
          <p>
            <b>{vi ? 'Các món của nhóm' : 'Items'}</b>
          </p>
          <div className="pk-progress" />
        </header>
        <ol aria-hidden>
          {Array.from({ length: items }, (_, i) => (
            <li key={i}>
              <div className="pk-wait-row">
                {bar(['11rem', '9rem', '12rem'][i % 3]!)}
                {bar('7rem')}
              </div>
            </li>
          ))}
        </ol>
        {footer}
      </section>
    </div>
  )
}
