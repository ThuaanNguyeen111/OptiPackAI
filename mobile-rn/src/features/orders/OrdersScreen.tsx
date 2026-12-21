import { useCallback, useEffect, useRef, useState } from 'react';
import { FlatList, Pressable, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { ChevronRight, PackageX, Search } from 'lucide-react-native';
import { Alert } from '@/components/ui/Alert';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Text } from '@/components/ui/Text';
import { openWeb } from '@/features/web/web-store';
import { errorMessage } from '@/lib/errors';
import { formatVnd, formatWhen } from '@/lib/format';
import { useTheme } from '@/theme/theme';
import { ORDER_STATUS_LABELS, displayOrderNumber, type MarketplaceOrderListItem } from '@optipack/ops-core/orders';
import { orders } from './orders-repository';
import { orderPlatformsLabel } from './orders-model';

export const openOrder = (id: string) => router.push({ pathname: '/order/[id]', params: { id } });

/** Đơn đa kênh (chủ shop + Admin): tìm theo mã đơn / mã nhóm / người nhận, tải thêm theo trang. */
export function OrdersScreen(): React.JSX.Element {
  const { hex } = useTheme();
  const [query, setQuery] = useState('');
  const [submitted, setSubmitted] = useState('');
  const [rows, setRows] = useState<MarketplaceOrderListItem[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [more, setMore] = useState(false);
  const [error, setError] = useState('');
  const loadId = useRef(0);

  const load = useCallback(async () => {
    const request = ++loadId.current;
    setLoading(true);
    setError('');
    try {
      const page = await orders.list(submitted, null);
      if (request !== loadId.current) return;
      setRows(page.orders);
      setCursor(page.nextCursor);
    } catch (err) {
      if (request === loadId.current) setError(errorMessage(err));
    } finally {
      if (request === loadId.current) setLoading(false);
    }
  }, [submitted]);

  useFocusEffect(useCallback(() => {
    void load();
    return () => { loadId.current++; };
  }, [load]));

  // Gõ xong 0,4 s mới hỏi BE, đỡ gọi theo từng chữ.
  useEffect(() => {
    const timer = setTimeout(() => setSubmitted(query.trim()), 400);
    return () => clearTimeout(timer);
  }, [query]);

  async function loadMore() {
    if (!cursor || more || loading) return;
    setMore(true);
    try {
      const page = await orders.list(submitted, cursor);
      setRows((current) => [...(current ?? []), ...page.orders.filter((row) => !current?.some((old) => old.id === row.id))]);
      setCursor(page.nextCursor);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setMore(false);
    }
  }

  return (
    <View className="flex-1">
      <View className="px-4 pb-1 pt-4">
        <Input
          accessibilityLabel="Tìm đơn"
          placeholder="Mã đơn, mã nhóm, tên hoặc SĐT người nhận"
          value={query}
          maxLength={64}
          autoCorrect={false}
          onChangeText={setQuery}
          suffix={<Search size={20} color={hex['ui-ink-subtle']} />}
        />
      </View>
      <FlatList
        contentContainerClassName="gap-3 px-4 pb-6 pt-3"
        keyboardShouldPersistTaps="handled"
        data={rows ?? []}
        keyExtractor={(item) => item.id}
        refreshing={loading && rows !== null}
        onRefresh={() => void load()}
        onEndReachedThreshold={0.4}
        onEndReached={() => void loadMore()}
        ListHeaderComponent={error ? <Alert tone="danger">{error}</Alert> : undefined}
        ListEmptyComponent={loading ? <Text className="py-14 text-center text-ink-muted">Đang tải…</Text> : (
          <View className="items-center gap-3 px-8 py-14">
            <PackageX size={40} color={hex['ui-ink-tertiary']} strokeWidth={1.75} />
            <Text className="text-center text-base text-ink-muted">
              {error ? 'Kéo xuống để tải lại.' : submitted ? 'Không thấy đơn khớp.' : 'Chưa có đơn nào.'}
            </Text>
          </View>
        )}
        ListFooterComponent={(
          <View className="gap-3 pt-2">
            {more ? <Text className="text-center text-ink-muted">Đang tải thêm…</Text> : null}
            <Button variant="ghost" size="md" onPress={() => openWeb('/app/orders')}>Đồng bộ, lọc theo shop: mở bản đầy đủ</Button>
          </View>
        )}
        renderItem={({ item }) => <OrderRow order={item} platforms={orderPlatformsLabel(item, rows ?? [])} />}
      />
    </View>
  );
}

function OrderRow({ order, platforms }: { order: MarketplaceOrderListItem; platforms: string }): React.JSX.Element {
  const { hex } = useTheme();
  return (
    <Pressable accessibilityRole="button" onPress={() => openOrder(order.id)} className="active:opacity-70">
      <Card className="flex-row items-center gap-3 p-4">
        <View className="min-w-0 flex-1 gap-2">
          <View className="flex-row items-baseline justify-between gap-3">
            <Text numberOfLines={1} className="min-w-0 flex-1 font-mono text-base">{displayOrderNumber(order)}</Text>
            <Text className="font-medium tabular-nums">{formatVnd(order.totalAmount)}</Text>
          </View>
          <Text numberOfLines={1} className="text-ink-muted">
            {[platforms, order.recipientName, order.recipientCity, `${order.itemCount} SP`].filter(Boolean).join(' · ')}
          </Text>
          <View className="flex-row flex-wrap items-center gap-2">
            <Badge>{ORDER_STATUS_LABELS[order.status]?.vi ?? order.status}</Badge>
            {order.consolidatedGroupCode ? <Badge tone="pick">{order.consolidatedGroupCode}</Badge> : null}
            <Text className="text-sm text-ink-subtle">{formatWhen(order.createdAt)}</Text>
          </View>
        </View>
        <ChevronRight size={20} color={hex['ui-ink-subtle']} />
      </Card>
    </Pressable>
  );
}
