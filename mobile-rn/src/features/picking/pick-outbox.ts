import { ApiError } from '@/lib/api/api-error';
import type { PickWrite } from './picking-model';

export type LocalEntry<W> = W & { createdAt: number; error?: string };
export type LocalPick = LocalEntry<PickWrite>;
export type Storage = {
  getAllKeys(): Promise<readonly string[]>;
  multiGet(keys: readonly string[]): Promise<readonly (readonly [string, string | null])[]>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
};

type SyncResult = { sentGroups: Set<string>; waiting: boolean };

/**
 * Hàng đợi ghi khi mất mạng: mỗi lượt ghi là một bản ghi riêng (khoá `keyOf`), để thêm lần mới không ghi đè
 * lần đang đồng bộ. Dùng cho lượt quét lấy hàng và cho nhận hàng hoàn (`kind` tách vùng lưu).
 */
export class Outbox<W extends { groupId: string }> {
  private readonly running = new Map<string, Promise<SyncResult>>();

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

  async dismiss(owner: string, entry: LocalEntry<W>): Promise<void> {
    if (entry.error) await this.storage.removeItem(this.prefix(owner) + this.keyOf(entry));
  }

  sync(owner: string, send: (entry: W) => Promise<unknown>, maySend: () => boolean): Promise<SyncResult> {
    const active = this.running.get(owner);
    if (active) return active;
    const next = this.drain(owner, send, maySend).finally(() => { this.running.delete(owner); });
    this.running.set(owner, next);
    return next;
  }

  private async drain(owner: string, send: (entry: W) => Promise<unknown>, maySend: () => boolean): Promise<SyncResult> {
    const sentGroups = new Set<string>();
    const entries = (await this.list(owner)).filter((entry) => !entry.error);
    for (const entry of entries) {
      if (!maySend()) return { sentGroups, waiting: true };
      const key = this.prefix(owner) + this.keyOf(entry);
      try {
        await send(entry);
      } catch (error) {
        if (!(error instanceof ApiError) || error.isRetryable || error.isUnauthorized) {
          return { sentGroups, waiting: true };
        }
        await this.storage.setItem(key, JSON.stringify({ ...entry, error: error.message }));
        continue;
      }
      await this.storage.removeItem(key);
      sentGroups.add(entry.groupId);
    }
    return { sentGroups, waiting: false };
  }
}

/** Lượt quét lấy hàng: khoá theo client_event_id. */
export class PickOutbox extends Outbox<PickWrite> {
  constructor(storage: Storage, namespace: string) {
    super(storage, namespace, 'pick', (write) => write.body.client_event_id);
  }
}

export function pendingQuantity(entries: LocalPick[], detailId: string, round: number | null, sku: string): number {
  return entries.reduce((total, entry) => {
    const { body } = entry;
    return entry.groupId === detailId && body.expected_pick_round === round && body.sku === sku && !entry.error
      ? total + body.scanned_quantity
      : total;
  }, 0);
}
