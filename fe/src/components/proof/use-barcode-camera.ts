import { useEffect, useRef, useState } from 'react'

/** BarcodeDetector chưa có trong lib DOM của TypeScript — khai báo phần dùng tới. */
interface DetectedBarcode {
  rawValue: string
}
interface BarcodeDetectorLike {
  detect(source: HTMLVideoElement): Promise<DetectedBarcode[]>
}
type BarcodeDetectorCtor = new () => BarcodeDetectorLike

/**
 * AOFP-538 — Safari / mọi trình duyệt trên iPhone (và Chrome Windows) chưa có BarcodeDetector: dùng bản
 * zxing-wasm (tải lười, chỉ máy cần mới tải), file .wasm phục vụ từ chính web, không gọi CDN.
 */
async function createDetector(): Promise<BarcodeDetectorLike> {
  const Native = (window as unknown as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector
  if (Native) return new Native()
  const [{ BarcodeDetector, prepareZXingModule }, { default: wasmUrl }] = await Promise.all([
    import('barcode-detector/ponyfill'),
    import('zxing-wasm/reader/zxing_reader.wasm?url'),
  ])
  prepareZXingModule({ overrides: { locateFile: (path: string, prefix: string) => (path.endsWith('.wasm') ? wasmUrl : prefix + path) } })
  return new BarcodeDetector({ formats: ['code_128', 'code_39', 'ean_13', 'qr_code'] })
}

/** Cùng một mã trong khoảng này coi là 1 lần quét (camera thấy mã liên tục nhiều khung hình). */
const SAME_CODE_MS = 2000
const DETECT_EVERY_MS = 250

export type CameraState = 'starting' | 'on' | 'unsupported' | 'blocked'

// mediaDevices không có ở trang http (không phải localhost) dù kiểu DOM ghi luôn có.
const hasCamera = (): boolean => (navigator.mediaDevices as MediaDevices | undefined)?.getUserMedia !== undefined

/**
 * Camera sau đọc mã vạch / QR (AOFP-526 quét cho máy tính, AOFP-544 shipper giả lập).
 * Gắn `videoRef` vào thẻ <video>; mỗi mã mới gọi `onCode` một lần.
 */
export function useBarcodeCamera(onCode: (code: string) => void) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const [camera, setCamera] = useState<CameraState>(() => (hasCamera() ? 'starting' : 'unsupported'))
  const onCodeRef = useRef(onCode)
  useEffect(() => {
    onCodeRef.current = onCode
  })

  useEffect(() => {
    if (!hasCamera()) return
    let stream: MediaStream | null = null
    let timer = 0
    let stopped = false
    const last = { code: '', at: 0 }
    const start = async (): Promise<void> => {
      let detector: BarcodeDetectorLike
      try {
        detector = await createDetector()
      } catch {
        setCamera('unsupported')
        return
      }
      let media: MediaStream
      try {
        media = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false })
      } catch {
        setCamera('blocked')
        return
      }
      if (stopped) return media.getTracks().forEach((t) => t.stop())
      stream = media
      const video = videoRef.current
      if (!video) return
      video.srcObject = media
      await video.play()
      setCamera('on')
      timer = window.setInterval(() => {
        if (video.readyState < 2) return
        detector
          .detect(video)
          .then((codes) => {
            const code = codes[0]?.rawValue?.trim()
            if (!code) return
            const now = Date.now()
            if (code === last.code && now - last.at < SAME_CODE_MS) {
              last.at = now // vẫn đang chĩa vào mã cũ — chờ rời mã rồi quét lại mới tính lần 2
              return
            }
            last.code = code
            last.at = now
            onCodeRef.current(code)
          })
          .catch(() => undefined)
      }, DETECT_EVERY_MS)
    }
    void start().catch(() => setCamera('blocked'))
    return () => {
      stopped = true
      window.clearInterval(timer)
      stream?.getTracks().forEach((t) => t.stop())
    }
  }, [])

  return { videoRef, camera }
}
