type Bounds = { origin: { x: number; y: number }; size: { width: number; height: number } };

/**
 * Tâm mã có nằm trong khung ngắm không (trục dọc: nhãn các tầng kệ xếp chồng nhau). Kệ dán nhãn sát nhau,
 * camera đọc cả nhãn bên cạnh, mà lượt lấy đã ghi thì không hoàn tác được.
 * Máy không báo vị trí (bounds rỗng) hoặc chưa đo được khung → coi như trong khung, để vẫn quét được.
 */
export function insideFrame(bounds: Bounds | undefined, frame: { top: number; bottom: number } | null): boolean {
  if (!frame || !bounds || !(bounds.size.height > 0)) return true;
  const middle = bounds.origin.y + bounds.size.height / 2;
  return middle >= frame.top && middle <= frame.bottom;
}

/** Kết quả một lần camera thấy mã: nhận, đang giữ chờ đủ thời gian, hoặc bỏ qua. */
export type SteadyResult = 'accept' | 'holding' | 'idle';

type Track = { since: number; last: number; spent: boolean };

/**
 * Cổng nhận mã cho camera quét liên tục (AOFP-680): camera báo mã nhiều lần mỗi giây, nhận ngay lần đầu thì
 * mã lướt qua khi lia máy cũng bị nhận.
 * - Mã phải được thấy liên tục (hai lần thấy cách nhau ≤ `lostMs`) đủ `holdMs` mới được nhận.
 *   Theo dõi riêng từng mã, vì hai nhãn cùng trong khung thì camera đọc xen kẽ A, B, A, B.
 * - Nhận xong: nghỉ `restMs`. Mọi mã đang thấy lúc đó (cả nhãn bên cạnh) bị khoá tới khi rời khung ≥ `rearmMs`,
 *   nên chĩa yên một nhãn chỉ nhận một lần; muốn quét lại thì đưa máy ra rồi chĩa lại.
 * - `paused` (màn đang mở tấm khác): không bắt đầu giữ mã nào, nhưng vẫn giữ khoá mã đã nhận còn đang chĩa.
 */
export function createSteadyGate({ holdMs, lostMs, rearmMs, restMs }: {
  holdMs: number;
  lostMs: number;
  rearmMs: number;
  restMs: number;
}): { see: (code: string, now: number, paused?: boolean) => SteadyResult } {
  const tracks = new Map<string, Track>();
  let restUntil = 0;
  return {
    see(code, now, paused = false) {
      for (const [key, track] of tracks) {
        if (now - track.last > (track.spent ? rearmMs : lostMs)) tracks.delete(key);
      }
      const track = tracks.get(code);
      if (track?.spent) {
        track.last = now;
        return 'idle';
      }
      if (paused) {
        tracks.delete(code);
        return 'idle';
      }
      if (!track) {
        // Thấy lần đầu trong lúc nghỉ: thời gian giữ chỉ tính từ khi hết nghỉ.
        tracks.set(code, { since: Math.max(now, restUntil), last: now, spent: false });
        return now < restUntil ? 'idle' : 'holding';
      }
      track.last = now;
      if (now < restUntil) return 'idle';
      if (now - track.since < holdMs) return 'holding';
      for (const other of tracks.values()) {
        if (now - other.last <= lostMs) other.spent = true;
      }
      restUntil = now + restMs;
      return 'accept';
    },
  };
}
