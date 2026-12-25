import { RETURN_REFUND_LABELS, RETURN_STATUS_LABELS, RETURN_TYPE_LABELS, type ReturnRequest } from '@optipack/ops-core/returns'
import { displayRef } from '../utils/displayRef'
import { formatCurrency } from '../utils/format'

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

function openPrintDocument(title: string, body: string): boolean {
  const frame = document.createElement('iframe')
  frame.setAttribute('aria-hidden', 'true')
  frame.style.position = 'fixed'
  frame.style.right = '0'
  frame.style.bottom = '0'
  frame.style.width = '0'
  frame.style.height = '0'
  frame.style.border = '0'
  document.body.appendChild(frame)
  const doc = frame.contentDocument
  if (!doc) {
    frame.remove()
    return false
  }
  doc.open()
  /* eslint-disable no-restricted-syntax -- bản in chạy trong khung riêng, không có token */
  doc.write(`<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>
<style>
  body{font-family:system-ui,sans-serif;color:#152d35;padding:24px}
  h1{font-size:20px;margin:0 0 4px}
  p{margin:0 0 8px;font-size:13px}
  table{width:100%;border-collapse:collapse;margin-top:12px}
  th,td{border:1px solid #d5dde0;padding:6px 8px;font-size:12px;text-align:left}
</style></head><body>${body}</body></html>`)
  /* eslint-enable no-restricted-syntax */
  doc.close()
  const win = frame.contentWindow
  if (!win) {
    frame.remove()
    return false
  }
  win.focus()
  win.print()
  window.setTimeout(() => frame.remove(), 1000)
  return true
}

/** In phiếu hoặc nhãn trả hàng. false = trình duyệt không mở được hộp thoại in. */
export function printReturnSlip(selected: ReturnRequest, kind: 'slip' | 'label', vi: boolean): boolean {
  const typeLabel = RETURN_TYPE_LABELS[selected.type]
  const statusLabel = RETURN_STATUS_LABELS[selected.status]
  const typeText = typeLabel ? (vi ? typeLabel.vi : typeLabel.en) : selected.type
  const statusText = statusLabel
    ? vi
      ? statusLabel.vi
      : statusLabel.en
    : selected.status
  const rows = selected.items
    .map(
      (item) =>
        `<tr><td>${escapeHtml(item.sellerSku)}</td><td>${String(item.quantity)}</td><td>${escapeHtml(item.reasonLabel || item.reasonCode)}</td></tr>`,
    )
    .join('')
  return kind === 'slip'
      ? openPrintDocument(
          selected.rmaCode,
          `<h1>${escapeHtml(selected.rmaCode)}</h1>
           <p>${escapeHtml(vi ? 'Phiếu trả hàng' : 'Return slip')}</p>
           <p>${escapeHtml(vi ? 'Trạng thái' : 'Status')}: ${escapeHtml(statusText)}</p>
           <p>${escapeHtml(vi ? 'Loại' : 'Type')}: ${escapeHtml(typeText)}</p>
           <p>${escapeHtml(vi ? 'Nhóm đơn' : 'Group')}: ${escapeHtml(displayRef(selected.orderGroupCode))}</p>
           ${typeof selected.refundAmount === 'number' ? `<p>${escapeHtml(RETURN_REFUND_LABELS[selected.refundState ?? 'none'][vi ? 'vi' : 'en'])}: <strong>${escapeHtml(formatCurrency(selected.refundAmount))}</strong></p>` : ''}
           <table><thead><tr><th>SKU</th><th>${escapeHtml(vi ? 'Số lượng' : 'Qty')}</th><th>${escapeHtml(vi ? 'Lý do' : 'Reason')}</th></tr></thead><tbody>${rows}</tbody></table>`,
        )
      : openPrintDocument(
          selected.rmaCode,
          `<h1>${escapeHtml(selected.rmaCode)}</h1>
           <p>${escapeHtml(vi ? 'Nhãn trả hàng' : 'Return label')}</p>
           <p>${escapeHtml(statusText)} · ${escapeHtml(typeText)}</p>
           <table><thead><tr><th>SKU</th><th>${escapeHtml(vi ? 'Số lượng' : 'Qty')}</th></tr></thead><tbody>${selected.items
             .map(
               (item) =>
                 `<tr><td>${escapeHtml(item.sellerSku)}</td><td>${String(item.quantity)}</td></tr>`,
             )
             .join('')}</tbody></table>`,
        )
}
