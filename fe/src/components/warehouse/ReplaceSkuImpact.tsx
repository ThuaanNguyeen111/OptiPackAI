import type { ReactElement } from 'react'
import type { SkuReplaceWebsite } from '../../api/catalog.api'
import { platformName } from '../../lib/platforms'

/**
 * Nội dung hộp xác nhận "Thay thế SKU": nói trước mã nào đổi theo, chỗ nào hệ thống tự đổi và chỗ nào
 * Admin phải sửa tay (Lazada, Tiki — OptiPack không ghi mã người bán lên sàn).
 */
export function ReplaceSkuImpact({
  oldCode,
  newCode,
  mappingCount,
  website,
  vi,
}: {
  oldCode: string
  newCode: string
  mappingCount: number
  website: SkuReplaceWebsite
  vi: boolean
}): ReactElement {
  return (
    <div className="space-y-3 text-sm text-ink-muted">
      <p className="text-ink">
        <span className="font-mono">{oldCode}</span> → <span className="font-mono font-semibold">{newCode}</span>
      </p>
      <div>
        <p className="font-medium text-ink">{vi ? 'Đổi theo ngay trong kho' : 'Changes in the warehouse'}</p>
        <p>
          {vi
            ? `Tồn ở ô kệ và Khu lưu trữ, lô hàng, giữ chỗ đơn và ${String(mappingCount)} liên kết SKU sàn chuyển sang mã mới. Số lượng giữ nguyên.`
            : `Shelf and storage stock, lots, order reservations and ${String(mappingCount)} marketplace links move to the new code. Quantities stay the same.`}
        </p>
      </div>
      {website.renamed.length > 0 ? (
        <div>
          <p className="font-medium text-ink">
            {vi ? 'Website tự đổi mã biến thể' : 'Storefront variants renamed automatically'}
          </p>
          <ul className="mt-1 space-y-0.5">
            {website.renamed.map((row) => (
              <li key={`${row.platform}|${row.shopId}|${row.from}`}>
                {platformName(row.platform)} · <span className="font-mono">{row.from}</span> →{' '}
                <span className="font-mono">{row.to}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {website.manual.length > 0 ? (
        <div className="rounded-lg border border-warning/40 bg-warning-soft px-3 py-2 text-warning">
          <p className="font-medium">
            {vi ? 'Phải sửa tay, hệ thống không tự đổi được' : 'Needs a manual change'}
          </p>
          <ul className="mt-1 space-y-1">
            {website.manual.map((row) => (
              <li key={`${row.platform}|${row.shopId}|${row.sellerSku}`}>
                {platformName(row.platform)} · {row.shopId} · <span className="font-mono">{row.sellerSku}</span>
                <span className="block text-xs">{row.reason}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <p className="text-xs">
        {vi
          ? 'Lịch sử nhập–xuất và đơn cũ giữ mã cũ vì là bản ghi lúc đó. SKU cũ bị tắt và không dùng lại được.'
          : 'Past stock history and old orders keep the old code. The old SKU is switched off.'}
      </p>
    </div>
  )
}
