import { create } from 'zustand';
import { api } from '@/features/auth/auth-store';
import { NotificationsRepository } from './notifications-repository';

const repo = new NotificationsRepository(api);

/** Số thông báo chưa đọc trên tab Thông báo. Lỗi mạng: giữ số cũ. */
export const useUnread = create<{ count: number }>(() => ({ count: 0 }));

export async function refreshUnread(): Promise<void> {
  try {
    useUnread.setState({ count: await repo.unreadCount() });
  } catch {
    // Giữ số cũ; lần sau thử lại.
  }
}
