/**
 * AOFP-534 — Code39 để hiện mã kệ/SKU trên màn hình quét được (súng quét, camera điện thoại).
 * Mỗi ký tự 9 vạch/khe xen kẽ (bắt đầu bằng vạch), 1 = rộng. Bảng sinh từ bwip-js.
 */
const CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ-.'
const PATTERNS =
  '000110100 100100001 001100001 101100000 000110001 100110000 001110000 000100101 100100100 001100100 100001001 001001001 101001000 000011001 100011000 001011000 000001101 100001100 001001100 000011100 100000011 001000011 101000010 000010011 100010010 001010010 000000111 100000110 001000110 000010110 110000001 011000001 111000000 010010001 110010000 011010000 010000101 110000100'.split(' ')
const START_STOP = '010010100'
const WIDE = 3

/** Vạch đen theo đơn vị hẹp = 1, kèm tổng bề rộng. null nếu có ký tự Code39 không mã hoá được. */
export function code39Bars(text: string): { bars: { x: number; w: number }[]; width: number } | null {
  const value = text.toUpperCase()
  const patterns: string[] = [START_STOP]
  for (const ch of value) {
    const i = CHARS.indexOf(ch)
    if (i < 0) return null
    patterns.push(PATTERNS[i])
  }
  patterns.push(START_STOP)
  const bars: { x: number; w: number }[] = []
  let x = 0
  patterns.forEach((pattern, p) => {
    if (p > 0) x += 1 // khe hẹp giữa hai ký tự
    for (let k = 0; k < 9; k++) {
      const w = pattern[k] === '1' ? WIDE : 1
      if (k % 2 === 0) bars.push({ x, w })
      x += w
    }
  })
  return { bars, width: x }
}
