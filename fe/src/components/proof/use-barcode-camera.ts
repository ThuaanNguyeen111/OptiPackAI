import { useEffect, useRef, useState } from 'react'

/** BarcodeDetector chưa có trong lib DOM của TypeScript — khai báo phần dùng tới. */
interface DetectedBarcode {
  rawValue: string
}
interface BarcodeDetectorLike {
  detect(source: HTMLVideoElement): Promise<DetectedBarcode[]>
}
type BarcodeDetectorCtor = new () => BarcodeDetectorLike

/** Cùng một mã trong khoảng này coi là 1 lần quét (camera thấy mã liên tục nhiều khung hình). */
const SAME_CODE_MS = 2000
const DETECT_EVERY_MS = 250

export type CameraState = 'starting' | 'on' | 'unsupported' | 'blocked'

function detectorCtor(): BarcodeDetectorCtor | null {
  const Detector = (window as unknown as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector
  // mediaDevices không có ở trang http (không phải localhost) dù kiểu DOM ghi luôn có.
  const media = navigator.mediaDevices as MediaDevices | undefined
  return Detector && media ? Detector : null
}

/**
 * Camera sau của điện thoại đọc mã vạch / QR bằng BarcodeDetector (Chrome Android).
 * Gắn `videoRef` vào thẻ <video>; mỗi mã mới gọi `onCode` một lần.
 */
export function useBarcodeCamera(onCode: (code: string) => void) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const [camera, setCamera] = useState<CameraState>(() => (detectorCtor() ? 'starting' : 'unsupported'))
  const onCodeRef = useRef(onCode)
  useEffect(() => {
    onCodeRef.current = onCode
  })

  useEffect(() => {
    const Detector = detectorCtor()
    if (!Detector) return
    let stream: MediaStream | null = null
    let timer = 0
    let stopped = false
    const last = { code: '', at: 0 }
    const detector = new Detector()
    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: 'environment' }, audio: false })
      .then(async (media) => {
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
      })
      .catch(() => setCamera('blocked'))
    return () => {
      stopped = true
      window.clearInterval(timer)
      stream?.getTracks().forEach((t) => t.stop())
    }
  }, [])

  return { videoRef, camera }
}
