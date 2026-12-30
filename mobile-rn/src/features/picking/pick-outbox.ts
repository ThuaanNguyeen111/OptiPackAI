import { ApiError } from '@/lib/api/api-error';
import type { PickWrite } from './picking-model';

export type LocalEntry<W> = W & { createdAt: number; error?: string; errorCode?: string | null };
export type LocalPick = LocalEntry<PickWrite>;
export type Storage = {
  getAllKeys(): Promise<readonly string[]>;
  multiGet(keys: readonly string[]): Promise<readonly (readonly [string, string | null])[]>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
};

/** `sent`: lượt vừa gửi được kèm câu trả lời của máy chủ (để báo ô không đủ). */
type SyncResult<W> = { sentGroups: Set<string>; waiting: boolean; sent: { entry: LocalEntry<W>; response: unknown }[] };

/**
 * Hàng đợi ghi khi mất mạng: mỗi lượt ghi là một bản ghi riêng (khoá `keyOf`), để thêm lần mới không ghi đè
 * lần đang đồng bộ. Dùng cho lượt quét lấy hàng và cho nhận hàng hoàn (`kind` tách vùng lưu).
 */
export class Outbox<W extends { groupId: string }> {
  private readonly running = new Map<string, Promise<SyncResult<W>>>();

  constructor(
    private readonly storage: Storage,
    private readonly namespace: string,
    private readonly kind: string,
    private readonly keyOf: (write: W) => string,
  ) {}

  private prefix(owner: string) {
    return `${this.namespace}:${owner}:${this.kind}:`;
  }

  async list(owner: string): Promise<LocalEntry<W>[]> {
    const prefix = this.prefix(owner);
    const keys = (await this.storage.getAllKeys()).filter((key) => key.startsWith(prefix));
    if (keys.length === 0) return [];
    const pairs = await this.storage.multiGet(keys);
    return pairs.flatMap(([key, value]) => {
      if (value === null) return [];
      const entry = JSON.parse(value) as LocalEntry<W>;
      if (!entry?.groupId || key !== prefix + this.keyOf(entry) || !Number.isFinite(entry.createdAt)) {
        throw new Error('Không đọc được thao tác đã lưu.');
      }
      return [entry];
    }).sort((a, b) => a.createdAt - b.createdAt);
  }

  async enqueue(owner: string, write: W): Promise<void> {
    const entry: LocalEntry<W> = { ...write, createdAt: Date.now() };
    await this.storage.setItem(this.prefix(owner) + this.keyOf(write), JSON.stringify(entry));
  }

  /** Chỉ xoá lượt đã bị máy chủ từ chối; lượt còn chờ gửi giữ nguyên. */
  async dismiss(owner: string, entries: LocalEntry<W> | LocalEntry<W>[]): Promise<void> {
    for (const entry of Array.isArray(entries) ? entries : [entries]) {
      if (entry.error) await this.storage.removeItem(this.prefix(owner) + this.keyOf(entry));
    }
  }

  sync(owner: string, send: (entry: W) => Promise<unknown>, maySend: () => boolean): Promise<SyncResult<W>> {
    const active = this.running.get(owner);
    if (active) return active;
    const next = this.drain(owner, send, maySend).finally(() => { this.running.delete(owner); });
    this.running.set(owner, next);
    return next;
  }

  private async drain(owner: string, send: (entry: W) => Promise<unknown>, maySend: () => boolean): Promise<SyncResult<W>> {
    const sentGroups = new Set<string>();
    const sent: SyncResult<W>['sent'] = [];
    const entries = (await this.list(owner)).filter((entry) => !entry.error);
    for (const entry of entries) {
      if (!maySend()) return { sentGroups, waiting: true, sent };
      const key = this.prefix(owner) + this.keyOf(entry);
      let response: unknown;
      try {
        response = await send(entry);
      } catch (error) {
        if (!(error instanceof ApiError) || error.isRetryable || error.isUnauthorized) {
          return { sentGroups, waiting: true, sent };
        }
        await this.storage.setItem(key, JSON.stringify({ ...entry, error: error.message, errorCode: error.errorCode }));
        continue;
      }
      await this.storage.removeItem(key);
      sentGroups.add(entry.groupId);
      sent.push({ entry, response });
    }
    return { sentGroups, waiting: false, sent };
  }
}

/** Lượt quét lấy hàng: khoá theo client_event_id. */
export class PickOutbox extends Outbox<PickWrite> {
  constructor(storage: Storage, namespace: string) {
    super(storage, namespace, 'pick', (write) => write.body.client_event_id);
  }
}

export function pickRejectionMessage(entry: Pick<LocalPick, 'error' | 'errorCode'>): string {
  // Lượt quét lưu từ phiên bản cũ chỉ có nội dung lỗi, chưa có mã lỗi.
  if (entry.errorCode === 'ORD_GROUP_INSUFFICIENT_STOCK' || entry.error?.includes('không đủ tồn kho tại kho')) {
    return 'Ô đang lấy không đủ hàng. Kiểm tra ô phụ hoặc báo thiếu nếu hết hàng.';
  }
  switch (entry.errorCode) {
    case 'ORD_GROUP_STOCK_RESERVED_BY_OTHER':
      return 'Một phần hàng đang được giữ cho nhóm đơn khác. Kiểm tra lại số lượng có thể lấy.';
    case 'ORD_GROUP_PICK_EXCEEDS_ORDERED':
      return 'Số món lấy vượt số lượng nhóm đơn còn cần.';
    case 'ORD_GROUP_STATE_CONFLICT':
      return 'Nhóm đơn vừa được cập nhật. Kiểm tra lại danh sách lấy hàng.';
    case 'ORD_GROUP_PICK_NOT_ALLOWED':
      return 'Nhóm đơn hiện không thể tiếp tục lấy hàng.';
    case 'ORD_GROUP_NOT_ASSIGNED_TO_YOU':
      return 'Nhóm đơn không còn giao cho bạn. Báo Admin trước khi lấy tiếp.';
    case 'ORD_GROUP_CLAIM_REQUIRED':
      return 'Nhóm đơn chưa có người lấy. Bấm «Nhận việc» rồi quét lại.';
    case 'ORD_GROUP_WRONG_WAREHOUSE':
      return 'Nhóm đơn đang lấy hàng ở kho khác.';
    case 'ORD_GROUP_ITEM_NOT_IN_GROUP':
      return 'Món này không còn thuộc nhóm đơn.';
    default:
      return 'Chưa thể xác nhận số món vừa lấy.';
  }
}

/** Lượt bị từ chối gộp theo SKU: quét lại cùng món nhiều lần chỉ ra một thẻ. */
export type PickRejection = { sku: string; quantity: number; entries: LocalPick[]; message: string };

export function groupRejections(entries: LocalPick[]): PickRejection[] {
  const bySku = new Map<string, LocalPick[]>();
  for (const entry of entries) {
    if (!entry.error) continue;
    bySku.set(entry.body.sku, [...(bySku.get(entry.body.sku) ?? []), entry]);
  }
  return [...bySku].map(([sku, list]) => ({
    sku,
    quantity: list.reduce((sum, entry) => sum + entry.body.scanned_quantity, 0),
    entries: list,
    // Lượt mới nhất nói đúng tình hình hiện tại nhất.
    message: pickRejectionMessage(list[list.length - 1] ?? {}),
  }));
}

/** Lượt bị từ chối không còn gì để đối chiếu: nhóm đã rời bước lấy hàng, hoặc đã sang lượt lấy khác. */
export function staleRejections(entries: LocalPick[], groupId: string, round: number | null, stillPicking: boolean): LocalPick[] {
  return entries.filter((entry) => entry.error && entry.groupId === groupId
    && (!stillPicking || entry.body.expected_pick_round !== round));
}

export function pendingQuantity(entries: LocalPick[], detailId: string, round: number | null, sku: string): number {
  return entries.reduce((total, entry) => {
    const { body } = entry;
    return entry.groupId === detailId && body.expected_pick_round === round && body.sku === sku && !entry.error
      ? total + body.scanned_quantity
      : total;
  }, 0);
}
