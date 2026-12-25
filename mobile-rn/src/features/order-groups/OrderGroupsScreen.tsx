import { useCallback, useEffect, useRef, useState } from 'react';
import { FlatList, Pressable, View } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { ChevronRight, PackageX, Search } from 'lucide-react-native';
import { Alert } from '@/components/ui/Alert';
import { Badge, ExpressBadge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { ScrollTabs } from '@/components/ui/ScrollTabs';
import { Text } from '@/components/ui/Text';
import { useAuth } from '@/features/auth/auth-store';
import { openWeb } from '@/features/web/web-store';
import { errorMessage } from '@/lib/errors';
import { formatWhen } from '@/lib/format';
import { useTheme } from '@/theme/theme';
import type { GroupStageId } from '@optipack/ops-core/group-stages';
import { GROUP_FULFILLMENT_STATUS_LABELS, type OrderGroup } from '@optipack/ops-core/order-groups';
import { GROUPS_FILTER_LABELS, STAGE_TABS, groupPlatforms, isOwnGroupsRole, readGroupsLink, type GroupsFilter } from './order-groups-model';
import { orderGroups } from './order-groups-repository';

export const openOrderGroup = (id: string) => router.push({ pathname: '/order-group/[id]', params: { id } });

export function OrderGroupsScreen(): React.JSX.Element {
  const { hex } = useTheme();
  const own = isOwnGroupsRole(useAuth((s) => s.user?.role));
  const [stage, setStage] = useState<GroupStageId>('wait');
  const [filter, setFilter] = useState<GroupsFilter | null>(null);
  const [query, setQuery] = useState('');
  const [submitted, setSubmitted] = useState('');
  const [rows, setRows] = useState<OrderGroup[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const loadId = useRef(0);

  const load = useCallback(async () => {
    const request = ++loadId.current;
    setLoading(true);
    setError('');
    try {
      const next = await (filter ? orderGroups.filtered(filter, submitted) : orderGroups.list(stage, submitted, own));
      if (request === loadId.current) setRows(next);
    } catch (err) {
      if (request === loadId.current) setError(errorMessage(err));
    } finally {
      if (request === loadId.current) setLoading(false);
    }
  }, [stage, filter, submitted, own]);

  // Mở từ Tổng quan: áp dụng bộ lọc trên địa chỉ một lần rồi xóa, để lần sau vào tab không bị lọc nữa.
  const params = useLocalSearchParams<{ status?: string; express?: string; overdue?: string; due_soon?: string; shortage?: string }>();
  const link = own ? null : readGroupsLink(params);
  const linkKey = link ? JSON.stringify(link) : '';
  const [applied, setApplied] = useState('');
  if (linkKey !== applied) {
    setApplied(linkKey);
    if (link) {
      setRows(null);
      setQuery('');
      setSubmitted('');
      if ('stage' in link) {
        setFilter(null);
        setStage(link.stage);
      } else setFilter(link.filter);
    }
  }
  useEffect(() => {
    if (linkKey) router.setParams({ status: undefined, express: undefined, overdue: undefined, due_soon: undefined, shortage: undefined });
  }, [linkKey]);

  useFocusEffect(useCallback(() => {
    void load();
    return () => { loadId.current++; };
  }, [load]));

  useEffect(() => {
    const timer = setTimeout(() => setSubmitted(query.trim()), 400);
    return () => clearTimeout(timer);
  }, [query]);

  return (
    <View className="flex-1">
      <View className="gap-3 pb-1 pt-4">
        {filter ? (
          <View className="flex-row items-center justify-between gap-3 px-4">
            <Text className="min-w-0 flex-1 font-medium">Đang lọc: {GROUPS_FILTER_LABELS[filter]}</Text>
            <Button variant="secondary" size="sm" onPress={() => { setFilter(null); setRows(null); }}>Bỏ lọc</Button>
          </View>
        ) : <ScrollTabs value={stage} options={STAGE_TABS} onChange={(value) => { setStage(value); setRows(null); }} />}
        <View className="px-4">
          <Input
            accessibilityLabel="Tìm nhóm đơn"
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
        data={rows ?? []}
        keyExtractor={(item) => item.id}
        refreshing={loading && rows !== null}
        onRefresh={() => void load()}
        ListHeaderComponent={error ? <Alert tone="danger">{error}</Alert> : undefined}
        ListEmptyComponent={loading ? <Text className="py-14 text-center text-ink-muted">Đang tải…</Text> : (
          <View className="items-center gap-3 px-8 py-14">
            <PackageX size={40} color={hex['ui-ink-tertiary']} strokeWidth={1.75} />
            <Text className="text-center text-base text-ink-muted">
              {error ? 'Kéo xuống để tải lại.' : submitted ? 'Không thấy nhóm khớp.' : filter ? 'Không có nhóm nào khớp bộ lọc.' : own ? 'Không có nhóm nào giao cho bạn ở chặng này.' : 'Không có nhóm nào ở chặng này.'}
            </Text>
          </View>
        )}
        ListFooterComponent={own ? undefined : <Button variant="ghost" size="md" onPress={() => openWeb('/app/order-groups')}>Lọc thiếu hàng: mở bản đầy đủ</Button>}
        renderItem={({ item }) => <GroupRow group={item} />}
      />
    </View>
  );
}

function GroupRow({ group }: { group: OrderGroup }): React.JSX.Element {
  const { hex } = useTheme();
  const orders = group.canceledOrderCount > 0 ? `${group.activeOrderCount}/${group.orderCount} đơn` : `${group.orderCount} đơn`;
  return (
    <Pressable accessibilityRole="button" onPress={() => openOrderGroup(group.id)} className="active:opacity-70">
      <Card className="flex-row items-center gap-3 p-4">
        <View className="min-w-0 flex-1 gap-2">
          <Text numberOfLines={1} className="font-mono text-base">{group.groupCode || group.id.slice(-8)}</Text>
          <Text numberOfLines={1} className="text-ink-muted">
            {[groupPlatforms(group), orders, group.recipientNames.join(', '), group.assignedStaffName ? `Lấy: ${group.assignedStaffName}` : ''].filter(Boolean).join(' · ')}
          </Text>
          <View className="flex-row flex-wrap items-center gap-2">
            <Badge>{GROUP_FULFILLMENT_STATUS_LABELS[group.fulfillmentStatus]?.vi ?? group.fulfillmentStatus}</Badge>
            {group.orderPriority === 'express' ? <ExpressBadge /> : null}
            {group.isOverdue ? <Badge tone="danger">Trễ hạn</Badge> : null}
            {group.stockShortage ? <Badge tone="warning">Thiếu hàng</Badge> : null}
            <Text className="text-sm text-ink-subtle">{formatWhen(group.updatedAt)}</Text>
          </View>
        </View>
        <ChevronRight size={20} color={hex['ui-ink-subtle']} />
      </Card>
    </Pressable>
  );
}
