import { useCallback, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { Alert } from '@/components/ui/Alert';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Field } from '@/components/ui/Field';
import { Input } from '@/components/ui/Input';
import { Sheet } from '@/components/ui/Sheet';
import { Text } from '@/components/ui/Text';
import { useAuth } from '@/features/auth/auth-store';
import { openWeb } from '@/features/web/web-store';
import { errorMessage } from '@/lib/errors';
import { formatVnd, formatWhen } from '@/lib/format';
import { platformName } from '@/lib/platforms';
import { ORDER_STATUS_LABELS, displayOrderNumber, type MarketplaceOrderDetail, type MarketplaceOrderListItem } from '@optipack/ops-core/orders';
import { CANCEL_REASONS, canCancelOrder } from './orders-model';
import { orders } from './orders-repository';

export function OrderScreen({ id }: { id: string }): React.JSX.Element {
  const role = useAuth((s) => s.user?.role);
  const [order, setOrder] = useState<MarketplaceOrderDetail | null>(null);
  const [siblings, setSiblings] = useState<MarketplaceOrderListItem[]>([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [cancelling, setCancelling] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const next = await orders.get(id);
      setOrder(next);
      setError('');
      setSiblings(next.consolidatedGroupId ? (await orders.siblings(next.consolidatedGroupId)).filter((row) => row.id !== next.id) : []);
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [id]);
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  async function cancel(reason: string) {
    if (!order) return;
    setBusy(true);
    setError('');
    try {
      await orders.cancel(order.id, reason);
      setCancelling(false);
      setNotice('Đã hủy đơn.');
      await load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  if (!order) {
    return (
      <View className="flex-1 gap-3 p-4">
        {error ? <Alert tone="danger">{error}</Alert> : <Text className="text-ink-muted">Đang tải đơn…</Text>}
        {error ? <Button variant="secondary" onPress={() => void load()}>Thử lại</Button> : null}
      </View>
    );
  }

  const address = [order.recipientAddressLine1, order.recipientAddressLine2, order.recipientCity].filter(Boolean).join(', ');

  return (
    <ScrollView contentContainerClassName="gap-4 p-4 pb-10" keyboardShouldPersistTaps="handled">
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {notice ? <Alert tone="success">{notice}</Alert> : null}
      {order.needCancelConfirm || order.isCancelPending ? (
        <Alert tone="warning" title="Khách xin hủy">Sàn đang chờ xác nhận hủy đơn này. Xác nhận ở bản đầy đủ.</Alert>
      ) : null}

      <Card className="gap-2 p-4">
        <View className="flex-row flex-wrap items-center gap-2">
          <Text className="font-mono text-lg">{displayOrderNumber(order)}</Text>
          <Badge>{ORDER_STATUS_LABELS[order.status]?.vi ?? order.status}</Badge>
          {order.deliveryOption === 'express' ? <Badge tone="warning">Hỏa tốc</Badge> : null}
        </View>
        <Field label="Sàn" value={platformName(order.platform)} />
        <Field label="Nhóm đơn" value={order.consolidatedGroupCode ?? ''} mono />
        <Field label="Tổng" value={formatVnd(order.totalAmount)} />
        <Field label="Ghi nhận" value={formatWhen(order.createdAt)} />
        {order.consolidatedGroupId ? (
          <Button variant="ghost" size="md" onPress={() => router.push({ pathname: '/order-group/[id]', params: { id: order.consolidatedGroupId ?? '' } })}>
            Xem nhóm đơn
          </Button>
        ) : null}
      </Card>

      <Card className="gap-2 p-4">
        <Text className="text-base font-semibold">Người nhận</Text>
        <Field label="Tên" value={order.recipientName} />
        <Field label="Điện thoại" value={order.recipientPhone} />
        <Field label="Địa chỉ" value={address} />
      </Card>

      <Card className="gap-2 p-4">
        <Text className="text-base font-semibold">Sản phẩm</Text>
        {order.items.map((item, index) => (
          <View key={`${item.sku}-${String(index)}`} className="gap-0.5 border-t border-line pt-2">
            <View className="flex-row justify-between gap-3">
              <Text className="min-w-0 flex-1 font-mono">{item.sku}</Text>
              <Text className="font-medium tabular-nums">×{item.quantity}</Text>
            </View>
            <Text numberOfLines={2} className="text-ink-muted">{[item.name, item.variation].filter(Boolean).join(' · ')}</Text>
            <Text className="text-sm tabular-nums text-ink-subtle">{formatVnd(item.lineTotal)}</Text>
          </View>
        ))}
      </Card>

      {siblings.length > 0 ? (
        <Card className="gap-2 p-4">
          <Text className="text-base font-semibold">Đơn khác cùng nhóm</Text>
          {siblings.map((row) => (
            <Pressable key={row.id} accessibilityRole="button" onPress={() => router.push({ pathname: '/order/[id]', params: { id: row.id } })} className="flex-row justify-between gap-3 border-t border-line pt-2 active:opacity-70">
              <Text className="min-w-0 flex-1 font-mono">{displayOrderNumber(row)}</Text>
              <Text className="text-ink-muted">{ORDER_STATUS_LABELS[row.status]?.vi ?? row.status}</Text>
            </Pressable>
          ))}
        </Card>
      ) : null}

      <View className="gap-3">
        {role !== undefined && canCancelOrder(order, role) ? (
          <Button variant="secondary" onPress={() => setCancelling(true)}>Hủy đơn</Button>
        ) : null}
        <Button variant="ghost" size="md" onPress={() => openWeb(`/app/orders/${order.id}`)}>Mở bản đầy đủ</Button>
      </View>

      {cancelling ? <CancelSheet busy={busy} onClose={() => setCancelling(false)} onSubmit={(reason) => void cancel(reason)} /> : null}
    </ScrollView>
  );
}

function CancelSheet({ busy, onClose, onSubmit }: { busy: boolean; onClose: () => void; onSubmit: (reason: string) => void }) {
  const [reason, setReason] = useState('');
  return (
    <Sheet title="Hủy đơn" onClose={onClose}>
      <View className="flex-row flex-wrap gap-2">
        {CANCEL_REASONS.map((text) => (
          <Button key={text} variant="secondary" size="sm" onPress={() => setReason(text)}>{text}</Button>
        ))}
      </View>
      <Input label="Lý do (bắt buộc)" value={reason} onChangeText={setReason} maxLength={300} editable={!busy} multiline />
      <Button variant="danger" loading={busy} disabled={!reason.trim()} onPress={() => onSubmit(reason)}>Hủy đơn</Button>
    </Sheet>
  );
}
