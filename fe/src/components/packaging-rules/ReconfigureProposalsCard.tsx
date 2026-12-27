import { useCallback, useEffect, useState } from 'react'
import { Check, X } from 'lucide-react'
import { decideReconfigureProposal, listReconfigureProposals, type ReconfigureProposal } from '../../api/packing-plan.api'
import { categoryLabel } from '../packing/product-models'
import { formatApiError } from '../../lib/api'
import { formatDateTime } from '../../utils/format'
import { Badge } from '../ui/Badge'
import { Button } from '../ui/Button'
import { Checkbox } from '../ui/Choice'
import { EmptyState } from '../ui/EmptyState'
import { LoadingSkeleton } from '../ui/Spinner'
import { Tabs, TabsList, TabsTrigger } from '../ui/Tabs'
import { SettingsCard } from './settings-ui'

type View = 'pending' | 'rules'

/**
 * AOFP-772 — cách sửa gom từ các lần người đóng cấu hình lại kế hoạch. Nhân viên chỉ lưu cấu hình, hệ thống tự gom:
 * sửa giống nhau cộng vào một dòng, đủ nhiều thì tự thành luật. Admin chỉ còn ca chưa thống nhất hoặc chưa đủ ngưỡng,
 * và xem / tắt các luật đang bật.
 */
export function ReconfigureProposalsCard({ vi }: { vi: boolean }) {
  const t = (a: string, b: string): string => (vi ? a : b)
  const [view, setView] = useState<View>('pending')
  const [items, setItems] = useState<ReconfigureProposal[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [picked, setPicked] = useState<string[]>([])
  const [busy, setBusy] = useState(false)

  const load = useCallback((which: View) => {
    listReconfigureProposals(which)
      .then((loaded) => {
        setItems(loaded)
        setError(null)
      })
      .catch((err: unknown) => setError(formatApiError(err)))
  }, [])

  useEffect(() => {
    load(view)
  }, [load, view])

  /** Chạy lần lượt cho từng mục; mục lỗi thì dừng và báo, các mục trước đó đã xong. */
  async function run(targets: ReconfigureProposal[], action: 'approve' | 'reject' | 'disable'): Promise<void> {
    setBusy(true)
    try {
      for (const item of targets) await decideReconfigureProposal(item.id, action)
      setPicked([])
    } catch (err: unknown) {
      setError(formatApiError(err))
    } finally {
      setBusy(false)
      load(view)
    }
  }

  const typesLabel = (types: string[]): string => types.map((code) => categoryLabel(code, vi)).join(' + ')
  const whatOf = (item: ReconfigureProposal): string => {
    if (item.kind === 'box') return t(`Đổi thùng ${item.from} → ${item.to}`, `Box ${item.from} → ${item.to}`)
    if (item.kind === 'order') {
      const order = item.to.split('>').map((code) => categoryLabel(code, vi)).join(' → ')
      return t(`Đặt theo thứ tự ${order}`, `Place in order ${order}`)
    }
    if (item.kind === 'parcel_count') return t(`Đổi số kiện ${item.from} → ${item.to}`, `Parcels ${item.from} → ${item.to}`)
    return t('Chuyển món sang kiện khác', 'Moved items between parcels')
  }
  // Cùng loại hàng + cùng gốc nằm chung một nhóm, để thấy số đông chọn đích nào.
  const groups = new Map<string, ReconfigureProposal[]>()
  for (const item of items ?? []) {
    const key = `${item.typeKey}|${item.kind}|${item.kind === 'box' ? item.from : ''}`
    groups.set(key, [...(groups.get(key) ?? []), item])
  }
  const pickedItems = (items ?? []).filter((item) => picked.includes(item.id))

  return (
    <SettingsCard
      title={t('Cách sửa từ cấu hình lại kế hoạch', 'Changes from reconfigured plans')}
      description={t(
        'Mỗi lần người đóng lưu cấu hình lại, hệ thống tự ghi cách sửa. Sửa giống nhau cộng vào một dòng; đủ nhiều và không ai sửa ngược thì tự thành luật. Ở đây chỉ còn ca cần bạn quyết.',
        'Each time a packer saves a reconfigured plan, the change is recorded. Identical changes add up; frequent, uncontested ones become rules by themselves. Only the cases that need you are listed.',
      )}
      aside={
        <Tabs value={view} onValueChange={(next) => { setItems(null); setPicked([]); setView(next as View) }}>
          <TabsList aria-label={t('Danh sách', 'List')}>
            <TabsTrigger value="pending">{t('Chờ quyết', 'Needs a decision')}</TabsTrigger>
            <TabsTrigger value="rules">{t('Luật đang bật', 'Active rules')}</TabsTrigger>
          </TabsList>
        </Tabs>
      }
    >
      <div className="space-y-3 py-4">
        {error ? (
          <p className="text-sm text-danger" role="alert">
            {error}
          </p>
        ) : null}
        {items === null && !error ? <LoadingSkeleton label={t('Đang tải', 'Loading')} /> : null}
        {items?.length === 0 ? (
          <EmptyState
            title={view === 'pending' ? t('Không có ca nào cần quyết', 'Nothing needs a decision') : t('Chưa có luật nào đang bật', 'No active rules yet')}
          />
        ) : null}

        {view === 'pending' && pickedItems.length > 0 ? (
          <div className="flex flex-wrap items-center justify-end gap-2 rounded-lg border border-line bg-surface-alt p-3" role="group" aria-label={t('Xử lý các mục đã chọn', 'Handle selected items')}>
            <span className="mr-auto text-sm text-ink-muted">{t(`Đã chọn ${String(pickedItems.length)} mục`, `${String(pickedItems.length)} selected`)}</span>
            <Button variant="secondary" size="sm" icon={<X aria-hidden />} disabled={busy} onClick={() => void run(pickedItems, 'reject')}>
              {t('Bỏ các mục đã chọn', 'Dismiss selected')}
            </Button>
            <Button size="sm" icon={<Check aria-hidden />} loading={busy} disabled={pickedItems.every((item) => !item.canBecomeRule)} onClick={() => void run(pickedItems.filter((item) => item.canBecomeRule), 'approve')}>
              {t('Duyệt thành luật', 'Approve as rules')}
            </Button>
          </div>
        ) : null}

        {[...groups.entries()].map(([key, rows]) => (
          <section key={key} className="rounded-lg border border-line">
            <h3 className="border-b border-line px-3 py-2 text-sm font-medium text-ink">
              {t('Kiện gồm', 'Parcels with')} {typesLabel(rows[0]?.productTypes ?? [])}
              {rows[0]?.kind === 'box' ? <span className="font-normal text-ink-muted"> · {t(`đang dùng ${rows[0].from}`, `using ${rows[0].from}`)}</span> : null}
            </h3>
            <ul className="divide-y divide-line">
              {rows.map((item) => (
                <li key={item.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3 py-2 text-sm">
                  {view === 'pending' ? (
                    <Checkbox
                      aria-label={t(`Chọn: ${whatOf(item)}`, `Select: ${whatOf(item)}`)}
                      checked={picked.includes(item.id)}
                      onChange={(event) => setPicked((ids) => (event.target.checked ? [...ids, item.id] : ids.filter((id) => id !== item.id)))}
                    />
                  ) : null}
                  <span className="min-w-0 text-ink">{whatOf(item)}</span>
                  <span className="text-xs text-ink-muted">
                    {t(`${String(item.count)} lần · ${String(item.userCount)} người`, `${String(item.count)} times · ${String(item.userCount)} people`)}
                  </span>
                  {item.contested ? <Badge tone="warning">{t(`Chưa thống nhất · ${String(item.reverseCount)} lần sửa ngược`, `Contested · ${String(item.reverseCount)} reversals`)}</Badge> : null}
                  {!item.canBecomeRule ? <Badge tone="default">{t('Ví dụ, không thành luật', 'Example only')}</Badge> : null}
                  {view === 'rules' ? (
                    <Badge tone={item.autoEnabled ? 'info' : 'success'}>
                      {item.autoEnabled ? t('Tự bật', 'Auto-enabled') : t('Admin duyệt', 'Approved by admin')}
                      {item.enabledAt ? ` · ${formatDateTime(item.enabledAt)}` : ''}
                    </Badge>
                  ) : null}
                  <span className="ml-auto flex gap-2">
                    {view === 'rules' ? (
                      <Button variant="secondary" size="sm" className="text-xs" disabled={busy} onClick={() => void run([item], 'disable')}>
                        {t('Tắt luật', 'Turn off')}
                      </Button>
                    ) : (
                      <>
                        <Button variant="secondary" size="sm" className="text-xs" icon={<X aria-hidden />} disabled={busy} onClick={() => void run([item], 'reject')}>
                          {t('Bỏ', 'Dismiss')}
                        </Button>
                        {item.canBecomeRule ? (
                          <Button size="sm" className="text-xs" icon={<Check aria-hidden />} disabled={busy} onClick={() => void run([item], 'approve')}>
                            {t('Duyệt thành luật', 'Approve as rule')}
                          </Button>
                        ) : null}
                      </>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </SettingsCard>
  )
}
