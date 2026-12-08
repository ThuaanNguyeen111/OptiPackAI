import { useEffect, useState } from 'react'
import { Plus, RefreshCw, Store, Unplug } from 'lucide-react'
import {
  disconnectMarketplaceShop,
  fetchMarketplaceConnectUrl,
  listMarketplaceShops,
} from '../../api/marketplace.api'
import { syncPlatformOrders } from '../../api/orders.api'
import { useAuth } from '../../context/use-auth'
import { formatApiError } from '../../lib/api'
import { formatDateTime } from '../../utils/format'
import { UserRole } from '../../types/auth'
import type { ConnectedMarketplaceShop } from '../../types/marketplace-orders'
import { Button } from '../ui/Button'
import { useConfirm } from '../ui/use-confirm'
import { Spinner } from '../ui/Spinner'

type DirectConnectPanelProps = {
  locale: 'vi' | 'en'
  platform: 'aurelle' | 'chophien' | 'tiki'
}

const PLATFORM_LABEL = { aurelle: 'AURELLE', chophien: 'Chợ Phiên', tiki: 'Tiki' } as const

/** Panel kết nối thẳng bằng app key/secret (AURELLE, Chợ Phiên, Tiki): không có trang đăng nhập sàn. */
export function DirectConnectPanel({ locale, platform }: DirectConnectPanelProps) {
  const label = PLATFORM_LABEL[platform]
  const vi = locale === 'vi'
  const { session } = useAuth()
  const isAdmin = session?.role === UserRole.ADMIN
  const [shops, setShops] = useState<ConnectedMarketplaceShop[]>([])
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [syncingId, setSyncingId] = useState<string | null>(null)
  const [disconnectingId, setDisconnectingId] = useState<string | null>(null)
  const { confirm, confirmDialog } = useConfirm()

  async function refresh() {
    const rows = await listMarketplaceShops(platform)
    setShops(rows)
  }

  useEffect(() => {
    let cancelled = false
    void listMarketplaceShops(platform)
      .then((rows) => {
        if (!cancelled) setShops(rows)
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(formatApiError(err))
      })
    return () => {
      cancelled = true
    }
  }, [platform])

  function startConnect() {
    setBusy(true)
    setError(null)
    setNotice(null)
    void fetchMarketplaceConnectUrl(platform)
      .then(({ authUrl }) => {
        const popup = window.open(authUrl, `optipack-${platform}-connect`)
        if (!popup) {
          setError(
            vi
              ? 'Trình duyệt chặn cửa sổ kết nối. Cho phép popup rồi thử lại.'
              : 'The browser blocked the connect window. Allow popups and try again.',
          )
          return
        }
        const timer = window.setInterval(() => {
          if (!popup.closed) return
          window.clearInterval(timer)
          void refresh().catch((err: unknown) => setError(formatApiError(err)))
        }, 1000)
      })
      .catch((err: unknown) => setError(formatApiError(err)))
      .finally(() => setBusy(false))
  }

  async function disconnect(shopId: string, shopName: string | null) {
    const label = shopName || shopId
    const ok = await confirm({
      title: vi ? 'Ngắt kết nối shop' : 'Disconnect shop',
      message: vi
        ? `Ngắt kết nối shop ${label}? Token hết hiệu lực, đơn đã kéo vẫn giữ. Kết nối lại bằng nút Kết nối.`
        : `Disconnect ${label}? The token stops working. Orders already pulled stay. Reconnect with the Connect button.`,
      confirmLabel: vi ? 'Ngắt kết nối' : 'Disconnect',
      cancelLabel: vi ? 'Huỷ' : 'Cancel',
      danger: true,
    })
    if (!ok) return
    setDisconnectingId(shopId)
    setError(null)
    void disconnectMarketplaceShop(platform, shopId)
      .then(() => refresh())
      .catch((err: unknown) => setError(formatApiError(err)))
      .finally(() => setDisconnectingId(null))
  }

  function syncShop(shopId: string) {
    setSyncingId(shopId)
    setError(null)
    setNotice(null)
    void syncPlatformOrders(platform, shopId)
      .then((result) => {
        setNotice(
          vi
            ? `Đã kéo ${result.fetched} đơn, ghi ${result.upserted}.`
            : `Fetched ${result.fetched}, saved ${result.upserted}.`,
        )
        return refresh()
      })
      .catch((err: unknown) => setError(formatApiError(err)))
      .finally(() => setSyncingId(null))
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-2 text-sm font-medium text-ink">
          <Store className="h-4 w-4 text-primary-hover" strokeWidth={1.75} />
          {label}
        </div>
        <Button
          type="button"
          variant="primary"
          className="h-9 min-h-9 text-xs"
          disabled={busy}
          onClick={startConnect}
        >
          {busy ? (
            <Spinner label="" className="size-3.5" />
          ) : (
            <Plus className="h-3.5 w-3.5" />
          )}
          {vi ? `Kết nối shop ${label}` : `Connect ${label} shop`}
        </Button>
      </div>
      {error ? (
        <p className="rounded-lg border border-danger/30 bg-danger/5 px-3 py-2 text-xs text-danger">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p className="rounded-lg border border-success/30 bg-success/5 px-3 py-2 text-xs text-success">
          {notice}
        </p>
      ) : null}
      {shops.length === 0 ? (
        <p className="text-xs text-ink-muted">
          {vi ? `Chưa có shop ${label} trên máy chủ.` : `No ${label} shop on the server yet.`}
        </p>
      ) : (
        <ul className="space-y-2">
          {shops.map((shop) => (
            <li
              key={shop.shopId}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line px-3 py-2"
            >
              <div className="min-w-0">
                <p className="text-sm font-medium text-ink">
                  {shop.shopName || shop.shopId}
                </p>
                <p className="text-xs text-ink-muted">
                  {shop.shopId}
                  {shop.isActive
                    ? ''
                    : vi
                      ? ` · Đã ngắt${shop.disconnectedAt ? ` ${shop.disconnectedAt.slice(0, 16).replace('T', ' ')}` : ''}`
                      : ` · Disconnected${shop.disconnectedAt ? ` ${shop.disconnectedAt.slice(0, 16).replace('T', ' ')}` : ''}`}
                  {shop.lastPolledAt
                    ? ` · ${vi ? 'đồng bộ' : 'synced'} ${formatDateTime(shop.lastPolledAt)}`
                    : ''}
                </p>
              </div>
              {isAdmin ? (
                <div className="flex items-center gap-2">
                  {shop.isActive !== false ? (
                    <Button
                      type="button"
                      variant="ghost"
                      className="h-8 text-xs text-danger hover:text-danger"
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
                  className="h-8 text-xs"
                  disabled={shop.isActive === false || syncingId === shop.shopId}
                  onClick={() => syncShop(shop.shopId)}
                >
                  {syncingId === shop.shopId ? (
                    <Spinner label="" className="size-3.5" />
                  ) : (
                    <RefreshCw className="h-3.5 w-3.5" />
                  )}
                  {vi ? 'Đồng bộ ngay' : 'Sync now'}
                </Button>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {confirmDialog}
    </div>
  )
}
