import { useCallback, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, RefreshControl, View } from 'react-native';
import { router, useFocusEffect, type Href } from 'expo-router';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Text } from '@/components/ui/Text';
import { api, useAuth } from '@/features/auth/auth-store';
import { openWeb } from '@/features/web/web-store';
import { cn } from '@/lib/cn';
import { useTheme } from '@/theme/theme';
import { nativeRouteFor, resolveNotificationPath } from './notification-nav';
import { NotificationsRepository, type AppNotification } from './notifications-repository';
import { refreshUnread } from './unread-store';

const repo = new NotificationsRepository(api);

function when(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' });
}

/** Thông báo của người dùng (như chuông trên web). Chạm: đánh dấu đã đọc rồi mở đúng trang web của việc đó. */
export function NotificationsScreen(): React.JSX.Element {
  const { hex } = useTheme();
  const role = useAuth((s) => s.user?.role ?? null);
  const [items, setItems] = useState<AppNotification[] | null>(null);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      setItems(await repo.list());
      void refreshUnread();
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không tải được thông báo.');
    }
  }, []);

  // Mở tab và mỗi lần quay lại tab thì tải lại (vừa đọc / vừa xử lý xong việc trên web).
  useFocusEffect(useCallback(() => void load(), [load]));

  const open = async (n: AppNotification): Promise<void> => {
    if (!n.isRead) {
      setItems((cur) => cur?.map((x) => (x.id === n.id ? { ...x, isRead: true } : x)) ?? cur);
      void repo.markRead(n.id).then(refreshUnread, () => undefined);
    }
    const path = resolveNotificationPath(n, role);
    const route = nativeRouteFor(path);
    if (route) router.push(route as Href);
    else openWeb(path);
  };

  const readAll = async (): Promise<void> => {
    try {
      await repo.markAllRead();
      void refreshUnread();
      setItems((cur) => cur?.map((x) => ({ ...x, isRead: true })) ?? cur);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không đánh dấu được.');
    }
  };

  if (!items && !error) {
    return (
      <View className="flex-1 items-center justify-center">
        <ActivityIndicator color={hex['ui-primary']} />
      </View>
    );
  }
  const unread = items?.some((n) => !n.isRead) ?? false;
  return (
    <FlatList
      data={items ?? []}
      keyExtractor={(n) => n.id}
      contentContainerClassName="gap-2 p-4"
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => {
            setRefreshing(true);
            void load().finally(() => setRefreshing(false));
          }}
        />
      }
      ListHeaderComponent={
        <View className="gap-2">
          {error ? <Alert tone="danger">{error}</Alert> : null}
          {unread ? (
            <Button variant="secondary" size="sm" onPress={() => void readAll()}>Đánh dấu tất cả đã đọc</Button>
          ) : null}
        </View>
      }
      ListEmptyComponent={error ? undefined : <Alert tone="info">Chưa có thông báo nào.</Alert>}
      renderItem={({ item: n }) => (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${n.isRead ? '' : 'Chưa đọc. '}${n.title}`}
          onPress={() => void open(n)}
          className={cn(
            'rounded-lg border px-3 py-3 active:bg-surface-alt',
            n.isRead ? 'border-line bg-surface' : 'border-primary/40 bg-primary/5',
          )}
        >
          <View className="flex-row items-start gap-2">
            {!n.isRead ? <View className="mt-1.5 size-2 rounded-full bg-primary" /> : null}
            <View className="min-w-0 flex-1 gap-0.5">
              <Text className={cn('font-semibold', n.severity === 'critical' && 'text-danger', n.severity === 'warning' && 'text-warning')}>
                {n.title}
              </Text>
              {n.message ? <Text className="text-sm text-ink-muted">{n.message}</Text> : null}
              <Text className="text-xs text-ink-subtle">{when(n.createdAt)}</Text>
            </View>
          </View>
        </Pressable>
      )}
    />
  );
}
