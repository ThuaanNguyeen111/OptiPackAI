'use client'

import { useEffect, useState } from 'react'

/** Sản phẩm nhiều biến thể hơn mức này thì thu gọn, bấm "Xem thêm". */
const SHOWN = 4

/** `DAM-014-XANHLA-L` → màu XANHLA, size L. Mã không đủ phần thì coi cả đoạn còn lại là màu. */
function splitVariant(rest: string): { color: string; size: string } {
  const cut = rest.lastIndexOf('-')
  return cut > 0 ? { color: rest.slice(0, cut), size: rest.slice(cut + 1) } : { color: rest, size: '' }
}

/**
 * 23/12/2026 — cột Mã SKU: phần đầu chung (DAM-014) ghi một lần, mỗi biến thể một dòng thẳng cột màu / size,
 * nút cuối dòng copy MÃ ĐẦY ĐỦ (DAM-014-XANHLA-L). Các mã không chung phần đầu thì hiện nguyên mã.
 */
export function SkuList({ skus }: { skus: string[] }) {
  const [open, setOpen] = useState(false)
  const [result, setResult] = useState<{ sku: string; ok: boolean } | null>(null)

  useEffect(() => {
    if (!result) return
    const timer = window.setTimeout(() => setResult(null), 1600)
    return () => window.clearTimeout(timer)
  }, [result])

  if (!skus.length) return <>—</>
  const parts = skus.map((sku) => sku.split('-'))
  const prefix = parts[0]?.slice(0, 2).join('-') ?? ''
  const shared = parts.every((part) => part.length > 2 && part.slice(0, 2).join('-') === prefix)

  async function copy(sku: string) {
    try {
      await navigator.clipboard.writeText(sku)
      setResult({ sku, ok: true })
    } catch {
      setResult({ sku, ok: false })
    }
  }

  return <div className="admin-sku-list">
    {shared && <strong>{prefix}</strong>}
    <ul>
      {(open ? skus : skus.slice(0, SHOWN)).map((sku) => {
        const { color, size } = splitVariant(sku.slice(prefix.length + 1))
        const state = result?.sku === sku ? result : null
        return <li key={sku}>
          {shared ? <><span>{color}</span><span className="admin-sku-size">{size}</span></> : <span className="admin-sku-full">{sku}</span>}
          <button type="button" className={state ? (state.ok ? 'done' : 'failed') : undefined} title={`Copy ${sku}`} aria-label={`Copy mã ${sku}`} onClick={() => void copy(sku)}>
            {state
              ? (state.ok ? 'Đã copy' : 'Lỗi')
              : <><svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true"><rect x="5.5" y="5.5" width="8" height="8" rx="1.5" /><path d="M10.5 5.5v-2A1.5 1.5 0 0 0 9 2H4a1.5 1.5 0 0 0-1.5 1.5V9A1.5 1.5 0 0 0 4 10.5h1.5" /></svg>Copy</>}
          </button>
        </li>
      })}
    </ul>
    {skus.length > SHOWN && <button type="button" className="admin-sku-more" onClick={() => setOpen((value) => !value)}>{open ? 'Thu gọn' : `Xem thêm ${String(skus.length - SHOWN)} mã`}</button>}
    <span className="admin-sr-only" role="status">{result ? (result.ok ? `Đã copy ${result.sku}` : 'Không copy được, hãy chọn mã và copy tay') : ''}</span>
  </div>
}
