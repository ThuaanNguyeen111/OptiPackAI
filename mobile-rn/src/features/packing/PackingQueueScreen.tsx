import { useCallback, useRef, useState } from 'react';
import { FlatList, Pressable, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { ChevronRight, PackageX, Search } from 'lucide-react-native';
import { Alert } from '@/components/ui/Alert';
import { Badge, ExpressBadge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { ScrollTabs } from '@/components/ui/ScrollTabs';
import { Text } from '@/components/ui/Text';
import { openWeb } from '@/features/web/web-store';
import { errorMessage } from '@/lib/errors';
import { formatWhen } from '@/lib/format';
import { useTheme } from '@/theme/theme';
import { GROUP_FULFILLMENT_STATUS_LABELS, type OrderGroup } from '@optipack/ops-core/order-groups';
import { PACK_TABS, type PackTab } from './packing-model';
import { packing } from './packing-repository';
import { groupPlatforms } from '@/features/order-groups/order-groups-model';

const TABS = PACK_TABS.map((tab) => ({ value: tab.value, label: tab.label }));

export const openPackingGroup = (id: string) => router.push({ pathname: '/packing-group/[id]', params: { id } });

const matches = (group: OrderGroup, query: string): boolean => {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return [group.groupCode ?? '', group.id, ...group.recipientNames, ...group.orders.map((o) => o.platformOrderId)].some((text) => text.toLowerCase().includes(q));
};

export function PackingQueueScreen(): React.JSX.Element {
  const { hex } = useTheme();
  const [tab, setTab] = useState<PackTab>('pending');
  const [rows, setRows] = useState<OrderGroup[] | null>(null);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const loadId = useRef(0);

  const load = useCallback(async () => {
    const request = ++loadId.current;
    setLoading(true);
    setError('');
    try {
      const next = await packing.queue(tab);
      if (request === loadId.current) setRows(next);
    } catch (err) {
      if (request === loadId.current) setError(errorMessage(err));
    } finally {
      if (request === loadId.current) setLoading(false);
    }
  }, [tab]);

  useFocusEffect(useCallback(() => {
    void load();
    return () => { loadId.current++; };
  }, [load]));

  const visible = (rows ?? []).filter((group) => matches(group, query));

  return (
    <View className="flex-1">
      <View className="gap-3 pb-1 pt-4">
        <ScrollTabs value={tab} options={TABS} onChange={(value) => { setTab(value); setRows(null); }} />
        <View className="px-4">
          <Input
            accessibilityLabel="Tìm nhóm cần đóng gói"
            placeholder="Mã nhóm, mã đơn hoặc người nhận"
            value={query}
            maxLength={64}
            autoCorrect={false}
            onChangeText={setQuery}
            suffix={<Search size={20} color={hex['ui-ink-subtle']} />}
          />
        </View>
      </View>
      <FlatList
        contentContainerClassName="gap-3 px-4 pb-6 pt-3"
        keyboardShouldPersistTaps="handled"
        data={visible}
        keyExtractor={(item) => item.id}
        refreshing={loading && rows !== null}
        onRefresh={() => void load()}
        ListHeaderComponent={error ? <Alert tone="danger">{error}</Alert> : undefined}
        ListEmptyComponent={loading ? <Text className="py-14 text-center text-ink-muted">Đang tải…</Text> : (
          <View className="items-center gap-3 px-8 py-14">
            <PackageX size={40} color={hex['ui-ink-tertiary']} strokeWidth={1.75} />
            <Text className="text-center text-base text-ink-muted">
              {error ? 'Kéo xuống để tải lại.' : query.trim() ? 'Không thấy nhóm khớp.' : 'Không có nhóm nào ở mục này.'}
            </Text>
          </View>
        )}
        ListFooterComponent={<Button variant="ghost" size="md" onPress={() => openWeb('/app/packing')}>Đổi thùng, chuyển món, xếp tay: mở bản đầy đủ</Button>}
        renderItem={({ item }) => <Row group={item} />}
      />
    </View>
  );
}

function Row({ group }: { group: OrderGroup }): React.JSX.Element {
  const { hex } = useTheme();
  return (
    <Pressable accessibilityRole="button" onPress={() => openPackingGroup(group.id)} className="active:opacity-70">
      <Card className="flex-row items-center gap-3 p-4">
        <View className="min-w-0 flex-1 gap-2">
          <Text numberOfLines={1} className="font-mono text-base">{group.groupCode || group.id.slice(-8)}</Text>
          <Text numberOfLines={1} className="text-ink-muted">
            {[groupPlatforms(group), `${group.activeOrderCount || group.orderCount} đơn`, group.recipientNames.join(', ')].filter(Boolean).join(' · ')}
          </Text>
          <View className="flex-row flex-wrap items-center gap-2">
            <Badge tone="pack">{GROUP_FULFILLMENT_STATUS_LABELS[group.fulfillmentStatus]?.vi ?? group.fulfillmentStatus}</Badge>
            {group.orderPriority === 'express' ? <ExpressBadge /> : null}
            {group.isOverdue ? <Badge tone="danger">Trễ hạn</Badge> : null}
            {group.packagingDeadline ? <Text className="text-sm text-ink-subtle">Hạn {formatWhen(group.packagingDeadline)}</Text> : null}
          </View>
        </View>
        <ChevronRight size={20} color={hex['ui-ink-subtle']} />
      </Card>
    </Pressable>
  );
}
