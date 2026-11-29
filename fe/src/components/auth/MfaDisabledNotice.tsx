import { useEffect, useState } from 'react'
import { ShieldOff } from 'lucide-react'
import { Button } from '../ui/Button'
import { Modal } from '../ui/Modal'
import {
  listNotifications,
  markNotificationRead,
} from '../../api/notifications.api'
import { usePortal } from '../../context/use-portal'
import { getAccessToken } from '../../lib/auth-storage'
import type { AppNotification } from '../../types/notifications'
import { setVisibleInterval } from '../../utils/visible-interval'

/** Khớp chuông unread-count — poll 10s đụng Throttler 20 req/phút, trang sau login không load được. */
const POLL_MS = 45_000

export function MfaDisabledNotice() {
  const { locale } = usePortal()
  const vi = locale === 'vi'
  const [notice, setNotice] = useState<AppNotification | null>(null)
  const [ackLoading, setAckLoading] = useState(false)

  useEffect(() => {
    let cancelled = false
    let inFlight = false

    const refresh = (): void => {
      if (inFlight || !getAccessToken()) return
      inFlight = true
      void listNotifications({ is_read: false })
        .then((list) => {
          if (cancelled) return
          const mfaNotice = list.find((item) => item.type === 'mfa_disabled')
          setNotice(mfaNotice ?? null)
        })
        .catch(() => {
          // Chuông thông báo không được làm gián đoạn màn hình chính.
        })
        .finally(() => {
          inFlight = false
        })
    }

    const startId = window.setTimeout(refresh, 1500)
    const stopPolling = setVisibleInterval(refresh, POLL_MS)
    return () => {
      cancelled = true
      window.clearTimeout(startId)
      stopPolling()
    }
  }, [])

  async function handleAck() {
    if (!notice) return
    setAckLoading(true)
    try {
      await markNotificationRead(notice.id)
    } catch {
      // Vẫn đóng popup để không kẹt user nếu đánh dấu đã đọc thất bại.
    } finally {
      setNotice(null)
      setAckLoading(false)
    }
  }

  if (!notice) return null

  return (
    <Modal
      open
      onClose={() => {}}
      dismissible={false}
      layer="system"
      role="alertdialog"
      size="sm"
      title={notice.title}
      icon={<ShieldOff className="text-warning" />}
      footer={
        <Button className="w-full" onClick={() => void handleAck()} loading={ackLoading}>
          {vi ? 'Đã hiểu' : 'Got it'}
        </Button>
      }
    >
      <p className="text-sm leading-relaxed text-ink-muted">{notice.message}</p>
    </Modal>
  )
}
