import { ApiError } from '@/lib/api/api-error';
import type { PickWrite } from './picking-model';

export type LocalPick = PickWrite & { createdAt: number; error?: string };
type Storage = {
  getAllKeys(): Promise<readonly string[]>;
  multiGet(keys: readonly string[]): Promise<readonly (readonly [string, string | null])[]>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
};

type SyncResult = { sentGroups: Set<string>; waiting: boolean };

/** Mỗi lần quét là một bản ghi riêng, để thêm lần mới không ghi đè lần đang đồng bộ. */
export class PickOutbox {
  private readonly running = new Map<string, Promise<SyncResult>>();

  constructor(private readonly storage: Storage, private readonly namespace: string) {}

  private prefix(owner: string) {
    return `${this.namespace}:${owner}:pick:`;
  }

  async list(owner: string): Promise<LocalPick[]> {
    const prefix = this.prefix(owner);
    const keys = (await this.storage.getAllKeys()).filter((key) => key.startsWith(prefix));
    if (keys.length === 0) return [];
    const pairs = await this.storage.multiGet(keys);
    return pairs.flatMap(([key, value]) => {
      if (value === null) return [];
      const entry = JSON.parse(value) as LocalPick;
      if (!entry?.body || key !== prefix + entry.body.client_event_id || !Number.isFinite(entry.createdAt)) {
        throw new Error('Không đọc được lượt quét đã lưu.');
      }
      return [entry];
    }).sort((a, b) => a.createdAt - b.createdAt);
  }

  async enqueue(owner: string, write: PickWrite): Promise<void> {
    const entry: LocalPick = { ...write, createdAt: Date.now() };
    await this.storage.setItem(this.prefix(owner) + write.body.client_event_id, JSON.stringify(entry));
  }

  async dismiss(owner: string, entry: LocalPick): Promise<void> {
    if (entry.error) await this.storage.removeItem(this.prefix(owner) + entry.body.client_event_id);
  }

  sync(owner: string, send: (entry: PickWrite) => Promise<unknown>, maySend: () => boolean): Promise<SyncResult> {
    const active = this.running.get(owner);
    if (active) return active;
    const next = this.drain(owner, send, maySend).finally(() => { this.running.delete(owner); });
    this.running.set(owner, next);
    return next;
  }

  private async drain(owner: string, send: (entry: PickWrite) => Promise<unknown>, maySend: () => boolean): Promise<SyncResult> {
    const sentGroups = new Set<string>();
    const entries = (await this.list(owner)).filter((entry) => !entry.error);
    for (const entry of entries) {
      if (!maySend()) return { sentGroups, waiting: true };
      const key = this.prefix(owner) + entry.body.client_event_id;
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

export function pendingQuantity(entries: LocalPick[], detailId: string, round: number | null, sku: string): number {
  return entries.reduce((total, entry) => {
    const { body } = entry;
    return entry.groupId === detailId && body.expected_pick_round === round && body.sku === sku && !entry.error
      ? total + body.scanned_quantity
      : total;
  }, 0);
}
