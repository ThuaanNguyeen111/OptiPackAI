import { Plus, RefreshCw, Store, Trash2, Unplug } from 'lucide-react'
import { useState } from 'react'
import { useAuth } from '../../context/use-auth'
import type { useLazadaConnection } from '../../hooks/useLazadaConnection'
import { formatApiError } from '../../lib/api'
import { formatDateTime } from '../../utils/format'
import { UserRole } from '../../types/auth'
import { Button } from '../ui/Button'
import { useConfirm } from '../ui/use-confirm'
import { Spinner } from '../ui/Spinner'

type ConnectionApi = ReturnType<typeof useLazadaConnection>

type LazadaConnectPanelProps = {
  api: ConnectionApi
  locale: 'vi' | 'en'
}

export function LazadaConnectPanel({ api, locale }: LazadaConnectPanelProps) {
  const vi = locale === 'vi'
  const { session } = useAuth()
  const isAdmin = session?.role === UserRole.ADMIN
  const [disconnectingId, setDisconnectingId] = useState<string | null>(null)
  const { confirm, confirmDialog } = useConfirm()
  const waiting = api.phase === 'waiting'
  const opening = api.phase === 'opening'

  async function disconnect(shopId: string, shopName: string | null) {
    const label = shopName || shopId
    const ok = await confirm({
      title: vi ? 'Ngắt kết nối shop' : 'Disconnect shop',
      message: vi
        ? `Ngắt kết nối shop ${label}? Token hết hiệu lực, đơn đã kéo vẫn giữ. Kết nối lại bằng OAuth.`
        : `Disconnect ${label}? The token stops working. Orders already pulled stay. Reconnect with OAuth.`,
      confirmLabel: vi ? 'Ngắt kết nối' : 'Disconnect',
      cancelLabel: vi ? 'Huỷ' : 'Cancel',
      danger: true,
    })
    if (!ok) return
    setDisconnectingId(shopId)
    void api
      .disconnectShop(shopId)
      .catch((err: unknown) => api.setError(formatApiError(err)))
      .finally(() => setDisconnectingId(null))
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-sm font-medium text-ink">
            <Store className="h-4 w-4 text-primary-hover" strokeWidth={1.75} />
            Lazada
          </div>
        </div>
        <Button
          type="button"
          variant="primary"
          className="h-9 min-h-9 text-xs"
          disabled={opening || waiting}
          onClick={() => void api.startConnect()}
        >
          {opening ? (
            <Spinner label="" className="size-3.5" />
          ) : (
            <Plus className="h-3.5 w-3.5" />
          )}
          {vi ? 'Kết nối shop Lazada' : 'Connect Lazada shop'}
        </Button>
      </div>

      {api.error ? (
        <p className="rounded-lg border border-danger/30 bg-danger/5 px-3 py-2 text-xs text-danger">
          {api.error}
        </p>
      ) : null}

      {waiting ? (
        <div className="space-y-3 rounded-lg border border-primary/25 bg-primary/5 p-4">
          <div className="flex items-start gap-2">
            <Spinner label="" className="mt-0.5 shrink-0 text-primary-hover" />
            <div>
              <p className="text-sm font-medium text-ink">
                {vi
                  ? 'Đang chờ cấp quyền trên tab Lazada…'
                  : 'Waiting for authorization in the Lazada tab…'}
              </p>
              <ol className="mt-1 list-decimal space-y-0.5 pl-4 text-xs text-ink-subtle">
                <li>
                  {vi
                    ? 'Đăng nhập seller và bấm Cho phép trên Lazada.'
                    : 'Sign in as the seller and allow access on Lazada.'}
                </li>
                <li>
                  {vi
                    ? 'Link cấp quyền chỉ dùng một lần và hết hạn sau 10 phút. Hết hạn thì bấm Kết nối lại, đừng mở lại link cũ.'
                    : 'The authorization link is single-use and expires after 10 minutes. Request a new one instead of reopening an old link.'}
                </li>
              </ol>
            </div>
          </div>
          <Button
            type="button"
            variant="ghost"
            className="h-9 min-h-9 text-xs"
            onClick={api.cancelWaiting}
          >
            {vi ? 'Hủy chờ' : 'Cancel'}
          </Button>
        </div>
      ) : null}

      {api.lastSync ? (
        <p className="rounded-lg border border-line bg-surface px-3 py-2 text-xs text-ink">
          {vi
            ? `Đồng bộ xong: kéo ${api.lastSync.fetched} đơn, cập nhật ${api.lastSync.upserted}, gộp mới ${api.lastSync.newlyConsolidated}.`
            : `Sync finished: fetched ${api.lastSync.fetched}, updated ${api.lastSync.upserted}, newly grouped ${api.lastSync.newlyConsolidated}.`}
        </p>
      ) : null}

      {api.shopsLoading && api.shops.length === 0 ? (
        <p className="inline-flex items-center gap-2 text-xs text-ink-subtle">
          <Spinner label="" className="size-3.5" />
          {vi ? 'Đang đọc shop từ máy chủ…' : 'Loading shops from the server…'}
        </p>
      ) : null}

      {api.shops.length > 0 ? (
        <ul className="space-y-2">
          {api.shops.map((shop) => {
            const active = shop.shopId === api.activeShopId
            return (
              <li
                key={shop.shopId}
                className={`flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-surface px-4 py-3 ${
                  active
                    ? 'border-primary/40 ring-1 ring-primary/20'
                    : 'border-line'
                }`}
              >
                <Button
                  variant="ghost"
                  onClick={() => api.selectShop(shop.shopId)}
                  className="h-auto justify-start whitespace-normal font-normal min-w-0 flex-1 text-left block"
                >
                  <p className="text-sm font-semibold text-ink">
                    {shop.shopName || (vi ? 'Shop Lazada' : 'Lazada shop')}
                  </p>
                  <p className="mt-0.5 font-mono text-xs text-ink-muted">
                    shopId {shop.shopId}
                  </p>
                  <p
                    className={`mt-0.5 text-xs ${
                      shop.isActive === false ? 'text-ink-subtle' : 'text-success'
                    }`}
                  >
                    {shop.isActive === false
                      ? vi
                        ? 'Đã ngắt'
                        : 'Disconnected'
                      : vi
                        ? 'Đang kết nối'
                        : 'Connected'}
                    {shop.isActive === false && shop.disconnectedAt
                      ? ` ${formatDateTime(shop.disconnectedAt)}`
                      : ''}
                    {shop.lastPolledAt
                      ? ` · ${vi ? 'đồng bộ' : 'synced'} ${formatDateTime(shop.lastPolledAt)}`
                      : ''}
                  </p>
                  {shop.accessTokenExpiresAt ? (
                    <p className="text-xs text-ink-subtle">
                      {vi ? 'Token tới' : 'Token until'}{' '}
                      {formatDateTime(shop.accessTokenExpiresAt)}
                    </p>
                  ) : null}
                </Button>
                <div className="flex items-center gap-2">
                  {active ? (
                    <span className="rounded-md border border-primary/20 bg-primary/10 px-2 py-1 text-xs font-medium text-primary-hover">
                      {vi ? 'Đang chọn' : 'Selected'}
                    </span>
                  ) : null}
                  {shop.fromServer ? (
                    <>
                      {isAdmin && shop.isActive !== false ? (
                        <Button
                          type="button"
                          variant="ghost"
                          className="h-8 min-h-8 text-xs text-danger hover:text-danger"
                          disabled={disconnectingId === shop.shopId}
                          onClick={() => void disconnect(shop.shopId, shop.shopName)}
                        >
                          {disconnectingId === shop.shopId ? (
                            <Spinner label="" className="size-3.5" />
                          ) : (
                            <Unplug className="h-3.5 w-3.5" />
                          )}
                          {vi ? 'Ngắt kết nối' : 'Disconnect'}
                        </Button>
                      ) : null}
                      <Button
                        type="button"
                        variant="secondary"
                        className="h-8 min-h-8 text-xs"
                        disabled={api.syncingShopId === shop.shopId || shop.isActive === false}
                        onClick={() => void api.syncShop(shop.shopId)}
                      >
                        {api.syncingShopId === shop.shopId ? (
                          <Spinner label="" className="size-3.5" />
                        ) : (
                          <RefreshCw className="h-3.5 w-3.5" />
                        )}
                        {vi ? 'Đồng bộ ngay' : 'Sync now'}
                      </Button>
                    </>
                  ) : (
                    <Button
                      type="button"
                      variant="ghost"
                      className="h-8 min-h-8 text-xs text-danger hover:text-danger"
                      onClick={() => api.forgetShop(shop.shopId)}
                      title={
                        vi
                          ? 'Chỉ ẩn shop lưu trên trình duyệt này'
                          : 'Hides the shop saved in this browser only'
                      }
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      {vi ? 'Ẩn' : 'Hide'}
                    </Button>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      ) : !waiting ? (
        <p className="rounded-lg border border-dashed border-line px-3 py-4 text-center text-xs text-ink-subtle">
          {vi
            ? 'Máy chủ chưa có shop Lazada nào. Bấm Kết nối shop Lazada — link chỉ sống 10 phút và dùng một lần.'
            : 'The server has no Lazada shop yet. Connect one — the link lasts 10 minutes and can be used once.'}
        </p>
      ) : null}
      {confirmDialog}
    </div>
  )
}
