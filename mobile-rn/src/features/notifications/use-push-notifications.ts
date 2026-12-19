import { useEffect } from 'react';
import { router, type Href } from 'expo-router';
import { api, authStore, pushService, useAuth } from '@/features/auth/auth-store';
import { openWeb } from '@/features/web/web-store';
import { nativeRouteFor, resolveNotificationPath } from './notification-nav';
import { NotificationsRepository } from './notifications-repository';
import { refreshUnread } from './unread-store';

const repo = new NotificationsRepository(api);

export function usePushNotifications(): void {
  const userId = useAuth((state) => state.user?.id);
  const mustChangePassword = useAuth((state) => state.mustChangePassword);

  useEffect(() => {
    if (!userId || mustChangePassword) return;
    let active = true;
    const open = async (id: string): Promise<void> => {
      // BE kiểm tra người nhận trước khi mở nội dung push, kể cả khi máy đã đổi tài khoản.
      const notification = await repo.markRead(id).catch(() => null);
      const user = authStore.getState().user;
      if (!active || user?.id !== userId) return;
      void refreshUnread();
      if (!notification) {
        router.navigate('/notifications');
        return;
      }
      const path = resolveNotificationPath(notification, user.role);
      const route = nativeRouteFor(path);
      if (route) router.push(route as Href);
      else openWeb(path);
    };
    void pushService.start(() => void refreshUnread(), (id) => void open(id));
    return () => {
      active = false;
      pushService.pause();
    };
  }, [userId, mustChangePassword]);
}
