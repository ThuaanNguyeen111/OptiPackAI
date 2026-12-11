import { useEffect, useState } from 'react'
import { ScanBarcode, Smartphone, Unlink } from 'lucide-react'
import { createPhotoHandoff, revokeHandoff, setHandoffBoard, type HandoffBoard, type PhotoHandoff } from '../../api/photo-handoff.api'
import { formatApiError } from '../../lib/api'
import { Button } from '../ui/Button'
import { Spinner } from '../ui/Spinner'
import { useHandoffPoll } from './use-handoff-poll'

const POLL_MS = 1000

/**
 * AOFP-526 — dùng điện thoại làm máy quét cho trang đóng gói trên web: hiện QR, điện thoại quét mã vạch,
 * mỗi mã về đây (~1 giây) và nơi gọi ghi nhận như bắn súng quét. Mã nối sống 60 phút.
 * AOFP-534 — `board`: danh sách cần quét + kết quả gần nhất, đẩy sang điện thoại mỗi khi đổi.
 */
export function PhoneScanLink({ vi, label, onCodes, board }: { vi: boolean; label: string; onCodes: (codes: string[]) => void; board?: HandoffBoard }) {
  const [link, setLink] = useState<PhotoHandoff | null>(null)
  const [starting, setStarting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [count, setCount] = useState(0)
  const [showQr, setShowQr] = useState(true)
  const { expired, phoneConnected } = useHandoffPoll(link?.token ?? null, POLL_MS, (batch) => {
    if (batch.codes.length === 0) return
    setCount(batch.totalCodes)
    setShowQr(false)
    onCodes(batch.codes)
  })

  // AOFP-527 — Ngắt, rời trang hay tạo mã mới đều đóng mã cũ: điện thoại đang mở thấy "mã hết hạn".
  const token = link?.token
  useEffect(() => {
    if (!token) return
    return () => {
      revokeHandoff(token).catch(() => undefined)
    }
  }, [token])

  const boardJson = board ? JSON.stringify(board) : null
  useEffect(() => {
    if (!token || !boardJson) return
    // Lỗi mạng bỏ qua: lần đổi sau gửi lại cả bảng.
    setHandoffBoard(token, JSON.parse(boardJson) as HandoffBoard).catch(() => undefined)
  }, [token, boardJson])

  async function start() {
    setStarting(true)
    setError(null)
    try {
      setLink(await createPhotoHandoff(label, 'scan'))
      setCount(0)
      setShowQr(true)
    } catch (err: unknown) {
      setError(formatApiError(err))
    } finally {
      setStarting(false)
    }
  }

  if (!link || expired) {
    return (
      <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
        <Button variant="secondary" size="sm" icon={<Smartphone />} loading={starting} onClick={() => void start()}>
          {vi ? 'Quét bằng điện thoại' : 'Scan with phone'}
        </Button>
        <span>{expired ? (vi ? 'Mã nối đã hết hạn — nối lại.' : 'Link expired — connect again.') : vi ? 'Không có súng quét? Dùng camera điện thoại.' : 'No scanner? Use your phone camera.'}</span>
        {error ? <span className="text-danger">{error}</span> : null}
      </div>
    )
  }

  return (
    <div className="rounded-md border border-primary/40 bg-primary-soft/40 px-3 py-2 text-xs">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <span className="flex items-center gap-1.5 font-medium text-ink">
          {count > 0 ? <ScanBarcode className="size-4 text-primary" aria-hidden /> : <Spinner label="" />}
          {count > 0
            ? vi
              ? `Điện thoại đang quét · đã nhận ${String(count)} mã`
              : `Phone scanning · ${String(count)} code(s) received`
            : phoneConnected
              ? vi
                ? 'Điện thoại đã kết nối — quét món đầu tiên'
                : 'Phone connected — scan the first item'
              : vi
                ? 'Quét mã QR này bằng camera điện thoại'
                : 'Scan this QR code with your phone camera'}
        </span>
        <span className="ml-auto flex gap-1">
          {count > 0 ? (
            <Button variant="ghost" size="sm" onClick={() => setShowQr((v) => !v)}>
              {showQr ? (vi ? 'Ẩn QR' : 'Hide QR') : vi ? 'Hiện QR' : 'Show QR'}
            </Button>
          ) : null}
          <Button variant="ghost" size="sm" icon={<Unlink />} onClick={() => setLink(null)}>
            {vi ? 'Ngắt' : 'Disconnect'}
          </Button>
        </span>
      </div>
      {showQr ? (
        <div className="mt-2 flex items-center gap-3">
          <img src={link.qr} alt={vi ? 'Mã QR nối điện thoại làm máy quét' : 'QR code to use the phone as a scanner'} className="size-32 shrink-0 rounded border border-line bg-white p-1" />
          <p className="text-ink-muted">
            {vi
              ? 'Quét mã này bằng camera điện thoại, hoặc trong app OptiPack: Lấy hàng → Nối máy tính. Máy có cài app sẽ mở thẳng app. Rồi đưa camera vào mã vạch từng món, mỗi món quét xong hiện ngay ở đây. Mã nối dùng được 60 phút cho 1 điện thoại.'
              : 'Scan this with your phone camera, or in the OptiPack app: Picking → Connect computer. Phones with the app open it directly. Then point the camera at each item barcode; each scan shows up here. The link lasts 60 minutes.'}
          </p>
        </div>
      ) : null}
    </div>
  )
}
