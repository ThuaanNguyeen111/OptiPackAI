import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { Alert } from '@/components/ui/Alert';
import { Badge, ExpressBadge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Field } from '@/components/ui/Field';
import { Input } from '@/components/ui/Input';
import { Sheet } from '@/components/ui/Sheet';
import { Text } from '@/components/ui/Text';
import { useAuth } from '@/features/auth/auth-store';
import { UserRole } from '@/features/auth/auth-models';
import { openWeb } from '@/features/web/web-store';
import { errorMessage } from '@/lib/errors';
import { formatWhen } from '@/lib/format';
import { platformName } from '@/lib/platforms';
import { GROUP_FULFILLMENT_STATUS_LABELS, type OrderGroup, type StaffSearchItem } from '@optipack/ops-core/order-groups';
import { ORDER_STATUS_LABELS } from '@optipack/ops-core/orders';
import { canReassignPicker, groupPlatforms, nextStepRoute, type TimelineEntry } from './order-groups-model';
import { orderGroups } from './order-groups-repository';

export function OrderGroupScreen({ id }: { id: string }): React.JSX.Element {
  const role = useAuth((s) => s.user?.role);
  const [group, setGroup] = useState<OrderGroup | null>(null);
  const [timeline, setTimeline] = useState<TimelineEntry[]>([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [assigning, setAssigning] = useState(false);

  const load = useCallback(async () => {
    try {
      setGroup(await orderGroups.get(id));
      setError('');
      // Lịch sử là phần phụ: lỗi thì để trống, không chặn màn.
      setTimeline(await orderGroups.timeline(id).catch((): TimelineEntry[] => []));
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [id]);
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  if (!group) {
    return (
      <View className="flex-1 gap-3 p-4">
        {error ? <Alert tone="danger">{error}</Alert> : <Text className="text-ink-muted">Đang tải nhóm đơn…</Text>}
        {error ? <Button variant="secondary" onPress={() => void load()}>Thử lại</Button> : null}
      </View>
    );
  }

  const next = nextStepRoute(group);
  // Chủ shop chỉ mở được Trả hàng trong các bước kế tiếp.
  const showNext = next !== null && (role !== UserRole.STORE_OWNER || next.href === '/returns');

  return (
    <ScrollView contentContainerClassName="gap-4 p-4 pb-10" keyboardShouldPersistTaps="handled">
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {notice ? <Alert tone="success">{notice}</Alert> : null}
      {group.packingBlocked ? <Alert tone="warning" title="Kẹt đóng gói">SKU chưa có số đo: {group.packingBlocked.skus.join(', ')}</Alert> : null}

      <Card className="gap-2 p-4">
        <View className="flex-row flex-wrap items-center gap-2">
          <Text className="font-mono text-lg">{group.groupCode || group.id.slice(-8)}</Text>
          {group.orderPriority === 'express' ? <ExpressBadge /> : null}
        </View>
        <View className="flex-row flex-wrap gap-2">
          <Badge>{GROUP_FULFILLMENT_STATUS_LABELS[group.fulfillmentStatus]?.vi ?? group.fulfillmentStatus}</Badge>
          {group.isOverdue ? <Badge tone="danger">Trễ hạn</Badge> : null}
          {group.stockShortage ? <Badge tone="warning">Thiếu hàng</Badge> : null}
        </View>
        <Field label="Sàn" value={groupPlatforms(group)} />
        <Field label="Số đơn" value={group.canceledOrderCount > 0 ? `${group.activeOrderCount} còn / ${group.orderCount} (hủy ${group.canceledOrderCount})` : String(group.orderCount)} />
        <Field label="Người lấy" value={group.assignedStaffName ?? 'Chưa giao'} />
        <Field label="Người đóng" value={group.assignedPackerName ?? ''} />
        <Field label="Hạn đóng gói" value={formatWhen(group.packagingDeadline)} />
        <Field label="Hẹn giao" value={formatWhen(group.deliveryDeadline)} />
      </Card>

      {group.stockShortageItems.length > 0 ? (
        <Card className="gap-2 p-4">
          <Text className="text-base font-semibold">Đang thiếu</Text>
          {group.stockShortageItems.map((item) => (
            <View key={item.sku} className="flex-row justify-between gap-3 border-t border-line pt-2">
              <Text className="min-w-0 flex-1 font-mono">{item.sku}</Text>
              <Text className="tabular-nums text-ink-muted">thiếu {item.shortage}</Text>
            </View>
          ))}
        </Card>
      ) : null}

      <Card className="gap-2 p-4">
        <Text className="text-base font-semibold">Đơn trong nhóm</Text>
        {group.orders.map((order) => (
          <Pressable
            key={order.id}
            accessibilityRole="button"
            disabled={role !== UserRole.ADMIN && role !== UserRole.STORE_OWNER}
            onPress={() => router.push({ pathname: '/order/[id]', params: { id: order.id } })}
            className="gap-1 border-t border-line pt-2 active:opacity-70"
          >
            <View className="flex-row justify-between gap-3">
              <Text className="min-w-0 flex-1 font-mono">{order.platformOrderId}</Text>
              <Text className="text-ink-muted">{ORDER_STATUS_LABELS[order.status as keyof typeof ORDER_STATUS_LABELS]?.vi ?? order.status}</Text>
            </View>
            <Text className="text-ink-muted">{[platformName(order.platform), order.recipientName, order.recipientCity].filter(Boolean).join(' · ')}</Text>
            {order.items.map((line, index) => (
              <Text key={`${line.sku}-${String(index)}`} className="text-sm text-ink-subtle">
                {line.sku} ×{line.quantity}{line.variation ? ` · ${line.variation}` : ''}
              </Text>
            ))}
          </Pressable>
        ))}
      </Card>

      <View className="gap-3">
        {showNext && next ? <Button onPress={() => router.push(next.href)}>{next.label}</Button> : null}
        {role !== undefined && canReassignPicker(group, role) ? (
          <Button variant="secondary" onPress={() => setAssigning(true)}>{group.assignedStaffId ? 'Đổi người lấy hàng' : 'Giao người lấy hàng'}</Button>
        ) : null}
        <Button variant="ghost" size="md" onPress={() => openWeb('/app/order-groups')}>Mở bản đầy đủ</Button>
      </View>

      {timeline.length > 0 ? (
        <Card className="gap-2 p-4">
          <Text className="text-base font-semibold">Lịch sử</Text>
          {timeline.slice(0, 20).map((entry) => (
            <View key={entry.id} className="gap-0.5 border-t border-line pt-2">
              <Text>{entry.summary}</Text>
              <Text className="text-sm text-ink-subtle">{[formatWhen(entry.at), entry.actor].filter(Boolean).join(' · ')}</Text>
            </View>
          ))}
        </Card>
      ) : null}

      {assigning ? (
        <AssignSheet
          group={group}
          onClose={() => setAssigning(false)}
          onDone={(updated, name) => {
            setGroup(updated);
            setAssigning(false);
            setNotice(name ? `Đã giao cho ${name}.` : 'Đã tự chọn người lấy hàng.');
          }}
        />
      ) : null}
    </ScrollView>
  );
}

function AssignSheet({ group, onClose, onDone }: { group: OrderGroup; onClose: () => void; onDone: (group: OrderGroup, name: string | null) => void }) {
  const [query, setQuery] = useState('');
  const [staff, setStaff] = useState<StaffSearchItem[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      orderGroups.staff(query).then((rows) => { if (active) setStaff(rows); }, (err: unknown) => { if (active) setError(errorMessage(err)); });
    }, 300);
    return () => { active = false; clearTimeout(timer); };
  }, [query]);

  async function assign(staffId: string | null, name: string | null) {
    setBusy(staffId ?? 'auto');
    setError('');
    try {
      onDone(await orderGroups.assign(group.id, staffId), name);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <Sheet title="Giao người lấy hàng" onClose={onClose}>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <Button variant="secondary" loading={busy === 'auto'} disabled={busy !== null} onPress={() => void assign(null, null)}>Tự chọn người ít việc nhất</Button>
      <Input label="Tìm nhân viên" value={query} onChangeText={setQuery} maxLength={64} autoCorrect={false} />
      <ScrollView style={{ maxHeight: 280 }} keyboardShouldPersistTaps="handled">
        {staff.map((person) => (
          <Pressable
            key={person.staffId}
            accessibilityRole="button"
            disabled={busy !== null || person.onLeave || person.staffId === group.assignedStaffId}
            onPress={() => void assign(person.staffId, person.fullName)}
            className="min-h-12 flex-row items-center justify-between gap-3 border-t border-line py-2 active:opacity-70"
          >
            <View className="min-w-0 flex-1">
              <Text className={person.onLeave ? 'text-ink-subtle' : ''}>{person.fullName}</Text>
              <Text className="text-sm text-ink-subtle">
                {person.onLeave ? 'Đang nghỉ phép' : person.staffId === group.assignedStaffId ? 'Đang được giao nhóm này' : `${person.activeWorkload} nhóm đang làm`}
              </Text>
            </View>
          </Pressable>
        ))}
      </ScrollView>
    </Sheet>
  );
}
