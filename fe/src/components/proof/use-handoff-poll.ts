import { useEffect, useRef, useState } from 'react'
import { getHandoffItems } from '../../api/photo-handoff.api'
import { getApiErrorCode } from '../../lib/api'

export interface HandoffBatch {
  /** Ảnh mới từ lần hỏi trước. */
  urls: string[]
  /** Mã vạch mới từ lần hỏi trước (giữ cả mã lặp: quét 2 món giống nhau là 2 lần). */
  codes: string[]
  totalUrls: number
  totalCodes: number
}

/**
 * AOFP-525/526 — hỏi máy chủ mỗi `everyMs` xem điện thoại đã gửi gì theo mã nối `token`; chỉ báo phần mới
 * (đếm theo vị trí, không theo giá trị). `token` null = dừng.
 */
export function useHandoffPoll(token: string | null, everyMs: number, onBatch: (batch: HandoffBatch) => void): { expired: boolean; phoneConnected: boolean } {
  const [expiredToken, setExpiredToken] = useState<string | null>(null)
  // AOFP-527 — đã có điện thoại mở link (giữ mã); theo token để mã mới bắt đầu lại từ "chưa".
  const [connectedToken, setConnectedToken] = useState<string | null>(null)
  const onBatchRef = useRef(onBatch)
  useEffect(() => {
    onBatchRef.current = onBatch
  }, [onBatch])

  useEffect(() => {
    if (!token) return
    const controller = new AbortController()
    let seenUrls = 0
    let seenCodes = 0
    let inFlight = false
    const timer = window.setInterval(() => {
      if (inFlight) return
      inFlight = true
      getHandoffItems(token, controller.signal)
        .then(({ urls, codes, phoneConnected }) => {
          if (phoneConnected) setConnectedToken(token)
          if (urls.length <= seenUrls && codes.length <= seenCodes) return
          const batch = { urls: urls.slice(seenUrls), codes: codes.slice(seenCodes), totalUrls: urls.length, totalCodes: codes.length }
          seenUrls = urls.length
          seenCodes = codes.length
          onBatchRef.current(batch)
        })
        .catch((err: unknown) => {
          if (getApiErrorCode(err) === 'PROOF_PHOTO_HANDOFF_EXPIRED') {
            setExpiredToken(token)
            window.clearInterval(timer)
          }
        })
        .finally(() => {
          inFlight = false
        })
    }, everyMs)
    return () => {
      window.clearInterval(timer)
      controller.abort()
    }
  }, [token, everyMs])

  return { expired: token !== null && expiredToken === token, phoneConnected: token !== null && connectedToken === token }
}
