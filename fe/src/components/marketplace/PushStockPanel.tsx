import { useState } from 'react'
import { Upload } from 'lucide-react'
import { pushStorefrontStock, type StockPushResult } from '../../api/marketplace.api'
import { formatApiError } from '../../lib/api'
import { Button } from '../ui/Button'
import { Checkbox } from '../ui/Choice'

/** Đẩy tồn bán được sang các website đã kết nối ngay, không chờ lượt tự chạy mỗi phút. */
export function PushStockPanel({ vi }: { vi: boolean }) {
  const [force, setForce] = useState(false)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<StockPushResult | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function push(): Promise<void> {
    setBusy(true)
    setError(null)
    setResult(null)
    try {
      setResult(await pushStorefrontStock(force))
    } catch (err: unknown) {
      setError(formatApiError(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-2">
      <p className="text-sm font-semibold text-ink">{vi ? 'Tồn trên website và Tiki' : 'Stock on storefronts and Tiki'}</p>
      <p className="text-xs text-ink-muted">
        {vi
          ? 'Hệ thống tự đẩy mỗi phút. Số bán được của kho ghi lên AURELLE, Chợ Phiên và kho nhà bán trên Tiki.'
          : 'Pushed every minute. Sellable warehouse stock is written to AURELLE, Chợ Phiên, and the Tiki seller warehouse.'}
      </p>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Button variant="secondary" size="sm" loading={busy} icon={<Upload />} onClick={() => void push()}>
          {vi ? 'Đẩy tồn lên sàn ngay' : 'Push stock now'}
        </Button>
        <Checkbox
          label={vi ? 'Gửi lại cả mã không đổi số' : 'Resend unchanged SKUs too'}
          checked={force}
          onChange={(e) => setForce(e.target.checked)}
        />
      </div>
      {result ? (
        <p role="status" className={result.failed > 0 ? 'text-xs text-warning' : 'text-xs text-success'}>
          {vi
            ? `Đã kiểm ${result.checked} mã: đẩy ${result.pushed}, không đổi ${result.unchanged}, kho không quản ${result.unmanaged}, lỗi ${result.failed}.`
            : `Checked ${result.checked}: pushed ${result.pushed}, unchanged ${result.unchanged}, unmanaged ${result.unmanaged}, failed ${result.failed}.`}
        </p>
      ) : null}
      {error ? <p role="alert" className="text-xs text-danger">{error}</p> : null}
    </div>
  )
}
