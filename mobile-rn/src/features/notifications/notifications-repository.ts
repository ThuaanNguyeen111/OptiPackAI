import type { ApiClient } from '@/lib/api/api-client';
import { readCount, readList, readText } from '@/lib/api/response';

export type AppNotification = {
  id: string;
  type: string;
  severity: 'info' | 'warning' | 'critical';
  title: string;
  message: string;
  relatedEntityType: string | null;
  relatedEntityId: string | null;
  isRead: boolean;
  createdAt: string | null;
};

/** Một dòng `GET /notifications` (BE trả snake_case). Thiếu id thì bỏ. */
export function mapNotification(value: unknown): AppNotification | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  const id = readText(row.id);
  if (!id) return null;
  const severity = row.severity === 'warning' || row.severity === 'critical' ? row.severity : 'info';
  return {
    id,
    type: readText(row.type),
    severity,
    title: readText(row.title),
    message: readText(row.message),
    relatedEntityType: readText(row.related_entity_type) || null,
    relatedEntityId: readText(row.related_entity_id) || null,
    isRead: row.is_read === true,
    createdAt: readText(row.created_at) || null,
  };
}

export class NotificationsRepository {
  constructor(private readonly api: ApiClient) {}

  async list(): Promise<AppNotification[]> {
    const rows = readList(await this.api.get('/notifications', { query: { limit: 50 } }));
    return rows.map(mapNotification).filter((n): n is AppNotification => n !== null);
  }

  /** `GET /notifications/unread-count`; sai dạng → 0. */
  async unreadCount(): Promise<number> {
    const body = await this.api.get('/notifications/unread-count');
    return body && typeof body === 'object' ? (readCount((body as Record<string, unknown>).count) ?? 0) : 0;
  }

  async markRead(id: string): Promise<AppNotification | null> {
    return mapNotification(await this.api.patch(`/notifications/${encodeURIComponent(id)}/read`));
  }

  async markAllRead(): Promise<void> {
    await this.api.patch('/notifications/read-all');
  }
}
