/** 28/12/2026 — Thời gian giữ kết quả Tổng quan và Báo cáo (Thuận chốt: số được cũ tối đa 30 giây). */
export const DASHBOARD_CACHE_TTL_MS = 30_000;
const MAX_KEYS = 50;
/** `to` lệch giờ máy chủ trong khoảng này là "tới lúc xem", dùng chung một kết quả. */
const LIVE_WINDOW_MS = 60_000;

export interface RangeParams {
  from?: string;
  to?: string;
  platform?: string;
}

/**
 * Lưu tạm kết quả theo (from, to, platform). Web gửi `to` là giờ mở trang tới mili giây, nên lấy nguyên chuỗi làm
 * khóa thì không bao giờ trùng: mọi `to` là "bây giờ" được coi như một. Người vào cùng lúc dùng chung một lần tính.
 */
export class ResultCache<T> {
  private readonly entries = new Map<string, { expiresAt: number; value: Promise<T> }>();

  get({ from, to, platform }: RangeParams, load: (now: Date) => Promise<T>): Promise<T> {
    const nowMs = Date.now();
    const key = [from ?? '', isLive(to, nowMs) ? '' : to, platform ?? ''].join('|');
    const hit = this.entries.get(key);
    if (hit && hit.expiresAt > nowMs) return hit.value;

    if (this.entries.size >= MAX_KEYS) {
      for (const [k, entry] of this.entries) if (entry.expiresAt <= nowMs) this.entries.delete(k);
      if (this.entries.size >= MAX_KEYS) this.entries.clear();
    }
    const entry = { expiresAt: nowMs + DASHBOARD_CACHE_TTL_MS, value: load(new Date(nowMs)) };
    this.entries.set(key, entry);
    // Lỗi thì không lưu.
    entry.value.catch(() => {
      if (this.entries.get(key) === entry) this.entries.delete(key);
    });
    return entry.value;
  }
}

function isLive(to: string | undefined, nowMs: number): boolean {
  return !to || Math.abs(Date.parse(to) - nowMs) <= LIVE_WINDOW_MS;
}

/** Việc giống hệt đang chạy thì chờ chung, không chạy thêm lần nữa. Xong là quên, nên không có số cũ. */
export class InFlight<T> {
  private readonly running = new Map<string, Promise<T>>();

  join(key: string, run: () => Promise<T>): Promise<T> {
    const current = this.running.get(key);
    if (current) return current;
    const started = run().finally(() => this.running.delete(key));
    this.running.set(key, started);
    return started;
  }
}
