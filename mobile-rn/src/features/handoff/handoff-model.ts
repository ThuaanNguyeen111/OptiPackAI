import { readCount, readRecord, readText } from '@/lib/api/response';

/**
 * AOFP-545 — app làm máy quét cho trang web đang mở trên máy tính (cùng mã nối với trang
 * /quet-ma/<mã> của web, AOFP-526/534). Web quyết định mã quét được dùng vào việc gì.
 */
export type HandoffBoard = {
  note: { text: string; tone: 'success' | 'danger' | 'info' } | null;
  action: { code: string; label: string } | null;
  items: { title: string; subtitle: string; detail: string; done: number; total: number; active: boolean }[];
};

export type HandoffInfo = { kind: 'photo' | 'scan'; label: string; board: HandoffBoard | null };

const TOKEN = '[\\w-]{20,40}';
const SCAN_LINK = new RegExp(`/quet-ma/(${TOKEN})(?:[/?#]|$)`);
const ANY_LINK = new RegExp(`/(?:quet-ma|chup-anh)/${TOKEN}`);

/** Mã nối trong link QR web hiện (…/quet-ma/<mã>); không phải link quét thì null. */
export function scanTokenFromLink(value: string): string | null {
  return SCAN_LINK.exec(value.trim())?.[1] ?? null;
}

/** Camera còn thấy QR nối trên màn hình máy tính: không gửi link đó như mã hàng. */
export function isHandoffLink(code: string): boolean {
  return ANY_LINK.test(code);
}

/**
 * Cùng 1 mã trong `windowMs` chỉ tính 1 lần; chĩa mãi vào mã cũ thì kéo dài thời gian chờ (như web).
 * Nhớ riêng từng mã: hai nhãn kệ cùng nằm trong khung hình thì camera đọc xen kẽ A, B, A, B.
 */
export function createRepeatGuard(windowMs: number): (code: string, now: number) => boolean {
  const seen = new Map<string, number>();
  return (code, now) => {
    const last = seen.get(code);
    seen.set(code, now);
    return last === undefined || now - last >= windowMs;
  };
}

const TONES = ['success', 'danger', 'info'] as const;

function readBoard(value: unknown): HandoffBoard | null {
  if (!value || typeof value !== 'object') return null;
  const row = readRecord(value);
  const note = row.note && typeof row.note === 'object' ? readRecord(row.note) : null;
  const tone = TONES.find((t) => t === note?.tone);
  const action = row.action && typeof row.action === 'object' ? readRecord(row.action) : null;
  const items = Array.isArray(row.items) ? row.items : [];
  return {
    note: note && tone && readText(note.text) ? { text: readText(note.text), tone } : null,
    action: action && readText(action.code) && readText(action.label)
      ? { code: readText(action.code), label: readText(action.label) }
      : null,
    items: items.flatMap((raw) => {
      if (!raw || typeof raw !== 'object') return [];
      const item = readRecord(raw);
      const done = readCount(item.done);
      const total = readCount(item.total);
      if (!readText(item.title) || done === null || total === null) return [];
      return [{
        title: readText(item.title),
        subtitle: readText(item.subtitle),
        detail: readText(item.detail),
        done,
        total,
        active: item.active === true,
      }];
    }),
  };
}

export function readHandoffInfo(value: unknown): HandoffInfo {
  const row = readRecord(value);
  return {
    kind: row.kind === 'scan' ? 'scan' : 'photo',
    label: readText(row.label),
    board: readBoard(row.board),
  };
}
