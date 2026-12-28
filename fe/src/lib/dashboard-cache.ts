import { readSession } from './auth-storage'
import { vnToday } from './dashboard-range'

/**
 * Số của Tổng quan và Báo cáo đã xem, để quay lại trang là có ngay trong lúc tải số mới.
 * Đây là tiền của shop: chỉ nằm trong bộ nhớ trang, đăng xuất hoặc đổi tài khoản, đổi vai trò thì bỏ hết.
 */
const MAX_RANGES = 20

/** Mỗi lựa chọn ngày và sàn là một ngăn, trong ngăn là kết quả của từng lệnh. Ngăn vừa ghi nằm cuối. */
const ranges = new Map<string, Map<string, unknown>>()
const listeners = new Set<() => void>()
let account = ''
let generation = 0

export type CacheKey = { account: string; range: string; name: string }
export type CachedQuery = { from?: string; to?: string; platform?: string }

function drop(): void {
  ranges.clear()
  generation += 1
}

function subject(token: string): string {
  try {
    const { sub } = JSON.parse(atob((token.split('.')[1] ?? '').replace(/-/g, '+').replace(/_/g, '/'))) as { sub?: unknown }
    return typeof sub === 'string' ? sub : ''
  } catch {
    return ''
  }
}

/** Phiên vừa hết hạn, đang chờ đăng nhập lại, thì vẫn coi là người cũ; người khác vào thì bỏ hết số cũ. */
function currentAccount(): string {
  const session = readSession()
  if (!session) return account
  const next = `${subject(session.accessToken)}|${session.role}`
  if (next !== account) {
    account = next
    drop()
  }
  return account
}

const DAY = 86_400_000

/**
 * Khoảng ngày kết thúc ở "bây giờ" mang giờ phút khác nhau mỗi lần mở, nên khóa chỉ ghi ngày.
 * Trọn ngày hay tới giờ xem là hai thứ khác nhau, vì mốc so sánh của máy chủ khác nhau.
 */
function rangeKey({ from, to, platform }: CachedQuery): string {
  if (!from || !to) return 'all'
  const end = Date.parse(to)
  const wholeDay = (end + 7 * 3_600_000) % DAY === 0
  return [vnToday(new Date(from)), vnToday(new Date(end - 1)), wholeDay ? 'day' : 'now', platform ?? ''].join('|')
}

export function cacheKey(name: string, query: CachedQuery): CacheKey {
  return { account: currentAccount(), range: rangeKey(query), name }
}

export function readCache({ account: owner, range, name }: CacheKey): unknown {
  return owner === account ? ranges.get(range)?.get(name) : undefined
}

/** Gọi lúc bắt đầu tải. Hàm trả về ghi kết quả, hoặc bỏ số cũ khi nhận undefined; tài khoản đã đổi thì không ghi. */
export function openCache({ account: owner, range, name }: CacheKey): (data: unknown) => void {
  const started = generation
  return (data) => {
    if (started !== generation || owner !== currentAccount()) return
    const slot = ranges.get(range) ?? new Map<string, unknown>()
    if (data === undefined) slot.delete(name)
    else slot.set(name, data)
    ranges.delete(range)
    ranges.set(range, slot)
    for (const oldest of ranges.keys()) {
      if (ranges.size <= MAX_RANGES) break
      ranges.delete(oldest)
    }
    listeners.forEach((listener) => listener())
  }
}

export function clearDashboardCache(): void {
  account = ''
  drop()
  listeners.forEach((listener) => listener())
}

export function subscribeCache(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
