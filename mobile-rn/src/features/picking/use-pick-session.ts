import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Vibration } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { randomUUID } from 'expo-crypto';
import { ApiError } from '@/lib/api/api-error';
import { errorMessage } from '@/lib/errors';
import { groupRejections, pendingQuantity, staleRejections, type LocalPick } from './pick-outbox';
import {
  activeLine, AlreadyPickedError, groupBucket, makePickWrite, partialPickMessage, readPickResult, remaining, resolvePickScan, withPending,
  type PickDetail, type ScanMethod,
} from './picking-model';
import { picking } from './picking-repository';

const RETRY_MS = 15_000;
/** Đang mở lượt lấy: hỏi lại máy chủ để thấy món người khác vừa quét (trên web hay máy khác). */
export const LIVE_MS = 3_000;
const FEEDBACK_MS = { success: 2500, info: 2500, danger: 5000 } as const;
/** Quét trúng: giữ dấu tích trên món vừa lấy chừng này rồi mới sang món kế (camera nghỉ, khỏi quét đúp). */
export const PICKED_HOLD_MS = 900;

/** `title` + `code`: lần quét bằng camera/nhập mã — dải kết quả ghi rõ đúng/sai và mã vừa đọc. */
export type ScanFeedback = { id: number; tone: 'success' | 'danger' | 'info'; text: string; title?: string; code?: string };
/** Lần quét sai gần nhất của dòng đang lấy: giữ trong khung quét tới lần quét sau. */
export type ScanMiss = { sku: string; code: string; title: string; text: string };
/** Món vừa quét trúng, hiện dấu tích trong lúc giữ. `bin` là ô đã lấy (ô phụ nếu quét ô phụ). */
export type JustPicked = { id: number; sku: string; bin: string | null; count: number };
/** Mã vừa quét khớp, chờ người lấy nhập số lượng rồi bấm «Xác nhận lấy» (như web). */
export type StagedScan = { sku: string; code: string; method: ScanMethod; label: string; otherBin: string | null };

/**
 * Một lượt lấy hàng. Quét đúng mã là ghi ngay trên máy rồi gửi ngầm, nên quét tiếp được liền
 * và không phụ thuộc mạng; các nút đổi trạng thái (nhận việc, hoàn tất, báo thiếu) thì chờ máy chủ.
 */
export function usePickSession(owner: string, groupId: string) {
  const [detail, setDetail] = useState<PickDetail | null>(null);
  const [cached, setCached] = useState(false);
  const [entries, setEntries] = useState<LocalPick[]>([]);
  const [queueRead, setQueueRead] = useState(false);
  const [chosenSku, setChosenSku] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<ScanFeedback | null>(null);
  const [justPicked, setJustPicked] = useState<JustPicked | null>(null);
  const [staged, setStaged] = useState<StagedScan | null>(null);
  const [miss, setMiss] = useState<ScanMiss | null>(null);
  /** Ô vừa quét không đủ: «Ô … chỉ còn 20, đã trừ hết. Còn 5: sang ô …». Giữ tới lần xác nhận lấy kế. */
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const syncing = useRef(false);
  const syncAgain = useRef(false);
  const feedbackId = useRef(0);
  /** Tăng mỗi lần quét / tải lại: kết quả hỏi ngầm về sau một lần như vậy là cũ, bỏ. */
  const generation = useRef(0);

  const group = detail?.group;
  const groupEntries = entries.filter((entry) => entry.groupId === groupId);
  const pending = groupEntries.filter((entry) => !entry.error);
  const lines = useMemo(
    () => (detail ? withPending(detail.lines, (sku) => pendingQuantity(entries, groupId, detail.group.round, sku)) : []),
    [detail, entries, groupId],
  );
  const active = activeLine(lines, chosenSku);
  const canScan = queueRead && group?.status === 'picking' && group.orderCount > 0 && group.round !== null
    && Boolean(detail?.warehouseId) && lines.length > 0;
  const canChangeStatus = queueRead && !cached && groupEntries.length === 0;

  // Camera gọi `scan` dồn dập: đọc số mới nhất ở đây, không chờ lần vẽ sau.
  const latest = useRef({ detail, entries, chosenSku, canScan });
  useEffect(() => {
    latest.current = { detail, entries, chosenSku, canScan };
  }, [detail, entries, chosenSku, canScan]);

  const say = useCallback((tone: ScanFeedback['tone'], text: string, read?: { title: string; code: string }) => {
    Vibration.vibrate(tone === 'success' ? 80 : tone === 'danger' ? [0, 140, 90, 140] : 40);
    setFeedback({ id: ++feedbackId.current, tone, text, ...read });
  }, []);

  /** Xoá lượt bị từ chối: ẩn ngay trên màn, không chờ tải lại xong. */
  const drop = useCallback(async (list: LocalPick[]) => {
    await picking.dismiss(owner, list);
    const gone = new Set(list.map((entry) => entry.body.client_event_id));
    setEntries((prev) => prev.filter((entry) => !gone.has(entry.body.client_event_id)));
  }, [owner]);

  /** Đọc chi tiết trước, hàng đợi sau: lượt quét thêm trong lúc chờ máy chủ vẫn nằm trong hàng đợi vừa đọc. */
  const reload = useCallback(async () => {
    generation.current += 1;
    const [result] = await Promise.allSettled([picking.detail(owner, groupId)]);
    const [saved] = await Promise.allSettled([picking.entries(owner)]);
    setQueueRead(saved.status === 'fulfilled');
    if (saved.status === 'fulfilled') {
      // Nhóm đã rời bước lấy hàng hoặc đã sang lượt mới: lượt bị từ chối cũ không còn gì để đối chiếu, tự dọn.
      const fresh = result.status === 'fulfilled' && !result.value.cached ? result.value.data.group : null;
      const stale = fresh ? staleRejections(saved.value, groupId, fresh.round, groupBucket(fresh) === 'work' && fresh.status === 'picking') : [];
      if (stale.length > 0) await picking.dismiss(owner, stale).catch(() => {});
      const gone = new Set(stale.map((entry) => entry.body.client_event_id));
      setEntries(saved.value.filter((entry) => !gone.has(entry.body.client_event_id)));
    }
    if (result.status === 'rejected') {
      setDetail(null);
      throw result.reason;
    }
    setDetail(result.value.data);
    setCached(result.value.cached);
    if (saved.status === 'rejected') throw saved.reason;
    return { saved: saved.value, cached: result.value.cached, detail: result.value.data };
  }, [groupId, owner]);

  const sync = useCallback(async () => {
    syncAgain.current = true;
    if (syncing.current) return;
    syncing.current = true;
    try {
      while (syncAgain.current) {
        syncAgain.current = false;
        const before = latest.current.detail;
        const result = await picking.sync(owner);
        if (!result.waiting || result.sentGroups.has(groupId)) {
          const loaded = await reload();
          // Ô không đủ: BE trừ hết ô. Báo ô vừa hết và ô kế (theo danh sách vừa tải), như web.
          const shorts = result.sent.flatMap(({ entry, response }) => {
            const got = entry.groupId === groupId ? readPickResult(response) : null;
            return got && got.shortBy > 0 ? [{ entry, got }] : [];
          });
          const last = shorts[shorts.length - 1];
          if (last) {
            const { body } = last.entry;
            const bin = before?.lines.find((line) => line.sku === body.sku)?.bins.find((item) => item.id === body.bin_location_id)?.code ?? body.sku;
            const line = loaded.detail.lines.find((item) => item.sku === body.sku);
            if (line && remaining(line) > 0) {
              const next = line.plan.find((step) => step.binId !== body.bin_location_id) ?? null;
              setNotice(partialPickMessage({ bin, taken: last.got.taken, shortBy: last.got.shortBy, next }));
              setChosenSku(line.sku);
            }
          }
        }
        if (result.waiting) {
          setCached(true);
          break;
        }
        setError('');
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      syncing.current = false;
    }
  }, [groupId, owner, reload]);

  /** Nút đổi trạng thái / tải lại: chạy từng việc một, lỗi 409 thì tải lại để thấy trạng thái mới. */
  const run = useCallback(async (action: () => Promise<void>) => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (err) {
      setError(errorMessage(err));
      if (err instanceof ApiError && err.status === 409) await reload().catch(() => {});
    } finally {
      running.current = false;
      setBusy(false);
    }
  }, [reload]);

  useFocusEffect(useCallback(() => {
    void run(async () => {
      const loaded = await reload();
      if (!loaded.cached && loaded.saved.some((entry) => entry.groupId === groupId && !entry.error)) await sync();
    });
  }, [groupId, reload, run, sync]));

  useEffect(() => {
    if (!justPicked) return;
    const timer = setTimeout(() => setJustPicked(null), PICKED_HOLD_MS);
    return () => clearTimeout(timer);
  }, [justPicked]);

  // Cập nhật ngầm khi không có lượt nào chờ gửi; lỗi mạng thì im, lần sau hỏi lại.
  const live = Boolean(group && groupBucket(group) === 'work') && pending.length === 0 && !cached;
  useFocusEffect(useCallback(() => {
    if (!live) return;
    const timer = setInterval(() => {
      if (running.current || syncing.current || AppState.currentState !== 'active') return;
      const asked = generation.current;
      picking.detail(owner, groupId).then((result) => {
        if (asked === generation.current && !result.cached) setDetail(result.data);
      }, () => {});
    }, LIVE_MS);
    return () => clearInterval(timer);
  }, [live, owner, groupId]));

  // Hiện kết quả một lúc rồi trả chỗ cho lời nhắc ô kế tiếp.
  useEffect(() => {
    if (!feedback) return;
    const timer = setTimeout(() => setFeedback(null), FEEDBACK_MS[feedback.tone]);
    return () => clearTimeout(timer);
  }, [feedback]);

  const waiting = cached && pending.length > 0;
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => void sync(), RETRY_MS);
    return () => clearInterval(timer);
  }, [waiting, sync]);

  /** Quét khớp là ghi luôn số còn cần (như web); `quantity` chỉ áp cho dòng đang lấy. Trả câu lỗi, rỗng là đã ghi. */
  const scan = useCallback((code: string, method: ScanMethod, quantity: number | null = null): string => {
    const now = latest.current;
    if (!now.detail || !now.canScan || running.current) return 'Đang tải lượt lấy hàng. Thử lại sau giây lát.';
    const { detail: current, entries: queued } = now;
    let write;
    try {
      const open = withPending(current.lines, (sku) => pendingQuantity(queued, groupId, current.group.round, sku));
      const target = activeLine(open, now.chosenSku);
      const found = resolvePickScan(open, code, target?.sku ?? null);
      const count = quantity !== null && found.line === target ? quantity : remaining(found.line);
      write = makePickWrite({ ...current, lines: open }, found, count, method, randomUUID());
      const place = found.match.kind === 'other_bin' ? ` từ ô phụ ${found.match.code}` : '';
      const entry: LocalPick = { ...write, createdAt: Date.now() };
      latest.current = { ...now, entries: [...queued, entry] };
      setEntries((prev) => [...prev, entry]);
      say('success', `Đã lấy ${count} × ${found.line.sku}${place}`);
      const bin = found.match.kind === 'other_bin' ? found.match.code : found.line.bins.find((item) => item.primary)?.code ?? null;
      setJustPicked({ id: feedbackId.current, sku: found.line.sku, bin, count });
    } catch (err) {
      const text = err instanceof Error ? err.message : 'Kiểm tra lại mã kệ/SKU.';
      say(err instanceof AlreadyPickedError ? 'info' : 'danger', text);
      return text;
    }
    generation.current += 1;
    const id = write.body.client_event_id;
    picking.enqueue(owner, write).then(sync, () => {
      setEntries((prev) => prev.filter((entry) => entry.body.client_event_id !== id));
      say('danger', 'Máy chưa lưu được lượt quét. Quét lại món này.');
    });
    return '';
  }, [groupId, owner, say, sync]);

  /** Quét: chỉ đối chiếu mã, chưa ghi. Khớp thì chọn dòng đó và chờ xác nhận số lượng. Trả câu lỗi, rỗng là khớp. */
  const check = useCallback((code: string, method: ScanMethod): string => {
    const now = latest.current;
    if (!now.detail || !now.canScan || running.current) return 'Đang tải lượt lấy hàng. Thử lại sau giây lát.';
    const { detail: current, entries: queued } = now;
    try {
      const open = withPending(current.lines, (sku) => pendingQuantity(queued, groupId, current.group.round, sku));
      const target = activeLine(open, now.chosenSku);
      try {
        const found = resolvePickScan(open, code, target?.sku ?? null);
        const label = found.match.kind === 'sku' ? `SKU ${found.line.sku}` : `${found.match.kind === 'other_bin' ? 'ô phụ' : 'ô'} ${found.match.code}`;
        setChosenSku(found.line.sku);
        latest.current = { ...now, chosenSku: found.line.sku };
        setStaged({ sku: found.line.sku, code, method, label, otherBin: found.match.kind === 'other_bin' ? found.match.code : null });
        setMiss(null);
        say('success', `Khớp ${label}${found.match.kind === 'sku' ? '' : ` · SKU ${found.line.sku}`}. Chọn số lượng rồi bấm Xác nhận lấy.`, { title: 'Đúng mã', code });
        return '';
      } catch (err) {
        const already = err instanceof AlreadyPickedError;
        const raw = err instanceof Error ? err.message : 'Kiểm tra lại mã kệ/SKU.';
        const want = target ? [target.bins.find((bin) => bin.primary)?.code, target.sku].filter(Boolean).join(' hoặc SKU ') : '';
        // «Sai mã X: …» đã có mã ở dòng riêng: dòng dưới nói cần quét gì.
        const text = raw.startsWith('Sai mã') && want ? `Cần quét ô ${want}.` : raw;
        const title = already ? 'Đã lấy đủ' : 'Sai mã';
        if (target) setMiss({ sku: target.sku, code, title, text });
        say(already ? 'info' : 'danger', text, { title, code });
        return raw;
      }
    } catch (err) {
      const text = err instanceof Error ? err.message : 'Kiểm tra lại mã kệ/SKU.';
      say('danger', text);
      return text;
    }
  }, [groupId, say]);

  /** «Xác nhận lấy»: ghi đúng mã đã quét với số lượng người lấy chọn. */
  const confirm = useCallback((quantity: number): string => {
    if (!staged) return 'Quét mã ô kệ hoặc SKU trước.';
    setStaged(null);
    setMiss(null);
    setNotice(null);
    return scan(staged.code, staged.method, quantity);
  }, [scan, staged]);

  return {
    detail, group, lines, active, cached, pending, busy, error, feedback, justPicked, staged, miss, notice, canScan, canChangeStatus,
    dismissNotice: () => setNotice(null),
    check,
    confirm,
    rejected: groupRejections(groupEntries),
    choose: setChosenSku,
    scan,
    sync,
    refresh: () => run(async () => { await reload(); await sync(); }),
    dismiss: (list: LocalPick[]) => run(async () => { await drop(list); await reload(); }),
    assign: () => run(async () => { if (group) await picking.assign(owner, group); await reload(); }),
    start: () => run(async () => { if (group) await picking.start(owner, group); await reload(); }),
    finish: () => run(async () => {
      if (detail) setDetail({ ...detail, group: await picking.finish(owner, detail), lines: [] });
    }),
    reportMissing: (sku: string, count: number, note: string) => run(async () => {
      if (detail) setDetail({ ...detail, group: await picking.reportMissing(owner, detail, sku, count, note), lines: [] });
    }),
  };
}

export type PickSession = ReturnType<typeof usePickSession>;
