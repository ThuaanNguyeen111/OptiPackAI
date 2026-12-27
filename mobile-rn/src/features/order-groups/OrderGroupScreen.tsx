import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { ArrowRight, Layers, Users } from 'lucide-react-native';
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
import { cn } from '@/lib/cn';
import { useTheme } from '@/theme/theme';
import { GROUP_FULFILLMENT_STATUS_LABELS, type OrderGroup, type StaffSearchItem } from '@optipack/ops-core/order-groups';
import { ORDER_STATUS_LABELS } from '@optipack/ops-core/orders';
import { canReassignPicker, canSplitOrder, groupPlatforms, hasPackingPlan, isOwnGroupsRole, nextStepRoute, ownWorkRoute, splitNoteError, type TimelineEntry } from './order-groups-model';
import { orderGroups } from './order-groups-repository';

export function OrderGroupScreen({ id }: { id: string }): React.JSX.Element {
  const role = useAuth((s) => s.user?.role);
  const own = isOwnGroupsRole(role);
  const [group, setGroup] = useState<OrderGroup | null>(null);
  const [timeline, setTimeline] = useState<TimelineEntry[]>([]);
  /** AOFP-763 — "2 kiện · 9.300 ₫" hoặc "Ước tính ~2 kiện · 9.300 ₫"; null = chưa có. */
  const [packaging, setPackaging] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [assigning, setAssigning] = useState(false);
  /** Đơn đang mở hộp tách; `created` = nhóm mới vừa tách ra. */
  const [splitting, setSplitting] = useState<string | null>(null);
  const [created, setCreated] = useState<OrderGroup | null>(null);
  const { hex } = useTheme();

  const load = useCallback(async () => {
    try {
      const loaded = await orderGroups.get(id, own);
      setGroup(loaded);
      setError('');
      // Bao bì là phần phụ: lỗi thì không hiện dòng này, không chặn màn.
      setPackaging(loaded.fulfillmentStatus === 'canceled' ? null : await orderGroups.packaging(id, hasPackingPlan(loaded.fulfillmentStatus)).catch((): null => null));
      // Lịch sử là phần phụ: lỗi thì để trống, không chặn màn.
      setTimeline(await orderGroups.timeline(id).catch((): TimelineEntry[] => []));
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [id, own]);
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  if (!group) {
    return (
      <View className="flex-1 gap-3 p-4">
        {error ? <Alert tone="danger">{error}</Alert> : <Text className="text-ink-muted">Đang tải nhóm đơn…</Text>}
        {error ? <Button variant="secondary" onPress={() => void load()}>Thử lại</Button> : null}
      </View>
    );
  }

  const next = own ? ownWorkRoute(group, role) : nextStepRoute(group);
  // Chủ shop chỉ mở được Trả hàng trong các bước kế tiếp.
  const showNext = next !== null && (role !== UserRole.STORE_OWNER || next.href === '/returns');
  const canOpenOrder = role === UserRole.ADMIN || role === UserRole.STORE_OWNER;
  const splitOpen = role !== undefined && canSplitOrder(group, role);

  return (
    <ScrollView contentContainerClassName="gap-4 p-4 pb-10" keyboardShouldPersistTaps="handled">
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {notice ? <Alert tone="success">{notice}</Alert> : null}
      {created ? (
        <Alert tone="success" title={`Đã tách — nhóm mới ${created.groupCode || created.id.slice(-8)}`}>
          <Button variant="secondary" size="md" onPress={() => router.push({ pathname: '/order-group/[id]', params: { id: created.id } })}>Mở nhóm mới</Button>
        </Alert>
      ) : null}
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
        <Field label="Số đơn" value={group.canceledOrderCount > 0 ? (group.activeOrderCount === 0 ? `Đã hủy cả ${group.orderCount} đơn` : `${group.activeOrderCount}/${group.orderCount} đơn còn xử lý, ${group.canceledOrderCount} đơn đã hủy`) : String(group.orderCount)} />
        <Field label="Người lấy" value={group.assignedStaffName ?? 'Chưa giao'} />
        <Field label="Người đóng" value={group.assignedPackerName ?? ''} />
        <Field label="Hạn đóng gói" value={formatWhen(group.packagingDeadline)} />
        {packaging ? <Field label="Bao bì" value={packaging} /> : null}
        <Field label="Hẹn giao" value={formatWhen(group.deliveryDeadline)} />
      </Card>

      {group.activeOrderCount >= 2 ? <ConsolidationCard group={group} /> : null}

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

      <View className="gap-2">
        <Text className="text-base font-semibold">Đơn trong nhóm</Text>
        {group.orders.map((order, index) => {
          const canceled = order.status === 'canceled';
          const contact = [order.recipientPhone, order.recipientCity].filter((part) => part && part !== 'N/A').join(' · ');
          const canSplit = splitOpen && !canceled;
          return (
            // Khớp web AOFP-666: mỗi đơn 1 thẻ — mã + sàn + trạng thái, người nhận, hàng, chân thẻ nút.
            <Card key={order.id} className={cn('overflow-hidden', canceled && 'opacity-60')}>
              <View className="gap-1 p-4">
                <View className="flex-row items-start justify-between gap-3">
                  <View className="min-w-0 flex-1">
                    <Text className="font-mono text-base">{order.platformOrderId || `Đơn ${index + 1}`}</Text>
                    <Text className="text-ink-muted">{platformName(order.platform)}</Text>
                  </View>
                  <Badge>{ORDER_STATUS_LABELS[order.status as keyof typeof ORDER_STATUS_LABELS]?.vi ?? order.status}</Badge>
                </View>
                {order.recipientName && order.recipientName !== 'N/A' ? <Text className="font-medium">{order.recipientName}</Text> : null}
                {contact ? <Text className="text-ink-muted">{contact}</Text> : null}
              </View>
              {order.items.length > 0 ? (
                <View className="gap-1.5 border-t border-line bg-surface-alt px-4 py-2">
                  {order.items.map((line, lineIndex) => (
                    <View key={`${line.sku}-${String(lineIndex)}`}>
                      <View className="flex-row items-baseline justify-between gap-3">
                        <Text className="min-w-0 flex-1 font-mono">{line.sku}</Text>
                        <Text className="font-mono font-medium tabular-nums">×{line.quantity}</Text>
                      </View>
                      {line.name || line.variation ? (
                        <Text className="text-sm text-ink-muted">{line.name}{line.variation ? ` (${line.variation})` : ''}</Text>
                      ) : null}
                    </View>
                  ))}
                </View>
              ) : null}
              {canOpenOrder || canSplit ? (
                <View className="flex-row items-center justify-between gap-3 border-t border-line px-4">
                  {canOpenOrder ? (
                    <Button variant="link" size="sm" onPress={() => router.push({ pathname: '/order/[id]', params: { id: order.id } })}>Mở đơn</Button>
                  ) : <View />}
                  {canSplit ? <Button variant="link" size="sm" onPress={() => setSplitting(order.id)}>Tách đơn này</Button> : null}
                </View>
              ) : null}
            </Card>
          );
        })}
      </View>

      <View className="gap-3">
        {showNext && next ? (
          // Khớp web AOFP-647: nhãn nhỏ "Bước tiếp theo" trên, tên bước dưới, mũi tên bên phải.
          <Button className="h-auto min-h-14 justify-between py-2" onPress={() => router.push(next.href)}>
            <View className="min-w-0 flex-1">
              <Text className="text-xs text-on-primary opacity-80">{own ? 'Trang làm việc của bạn' : 'Bước tiếp theo'}</Text>
              <Text className="text-base font-semibold text-on-primary">{next.label}</Text>
            </View>
            <ArrowRight size={20} color={hex['ui-on-primary']} />
          </Button>
        ) : null}
        {role !== undefined && canReassignPicker(group, role) ? (
          <Button variant="secondary" onPress={() => setAssigning(true)}>{group.assignedStaffId ? 'Đổi người lấy hàng' : 'Giao người lấy hàng'}</Button>
        ) : null}
        {own ? null : <Button variant="ghost" size="md" onPress={() => openWeb('/app/order-groups')}>Mở bản đầy đủ</Button>}
      </View>

      {timeline.length > 0 ? (
        <Card className="gap-2 p-4">
          <Text className="text-base font-semibold">Lịch sử</Text>
          {/* Khớp web AOFP-669: dòng thời gian có chấm, mốc mới nhất trên cùng. */}
          {timeline.slice(0, 20).map((entry, index, shown) => (
            <View key={entry.id} className="flex-row gap-3">
              <View className="items-center">
                <View className={cn('mt-1.5 size-2.5 rounded-full', index === 0 ? 'bg-primary' : 'bg-ink-subtle')} />
                {index < shown.length - 1 ? <View className="w-px flex-1 bg-line" /> : null}
              </View>
              <View className="min-w-0 flex-1 gap-0.5 pb-3">
                <Text>{entry.summary}</Text>
                <Text className="text-sm text-ink-subtle">{[formatWhen(entry.at), entry.actor].filter(Boolean).join(' · ')}</Text>
              </View>
            </View>
          ))}
        </Card>
      ) : null}

      {splitting ? (
        <SplitSheet
          group={group}
          orderId={splitting}
          onChangeOrder={setSplitting}
          onClose={() => setSplitting(null)}
          onDone={(result) => {
            setGroup(result.sourceGroup);
            setCreated(result.newGroup);
            setSplitting(null);
            void load();
          }}
        />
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

/** Khớp web AOFP-661/664: hộp "Gộp N đơn" — sàn (đa sàn), thông tin trùng giữa các đơn, người nhận. */
function ConsolidationCard({ group }: { group: OrderGroup }): React.JSX.Element {
  const { hex } = useTheme();
  const reason = group.consolidation;
  const rows = [
    { label: 'SĐT', value: reason?.sharedPhone },
    { label: 'Địa chỉ', value: reason?.sharedAddress },
    { label: 'Tỉnh/thành', value: reason?.sharedCity },
  ].filter((row): row is { label: string; value: string } => Boolean(row.value));
  const differ = group.recipientNamesDiffer;
  return (
    <Card className={cn('overflow-hidden', differ && 'border-warning')}>
      <View className={cn('gap-0.5 px-4 py-3', differ ? 'bg-warning-soft' : 'bg-surface-alt')}>
        <View className="flex-row items-center gap-2">
          <Layers size={18} color={hex['ui-ink-muted']} />
          <Text className="text-base font-semibold">Gộp {group.activeOrderCount} đơn</Text>
        </View>
        {(reason?.platforms.length ?? 0) > 1 ? <Text className="pl-7 text-ink-muted">{groupPlatforms(group)}</Text> : null}
      </View>
      <View className="gap-2 px-4 py-3">
        {rows.length > 0 ? (
          <>
            <Text className="text-sm text-ink-subtle">Trùng các thông tin:</Text>
            {rows.map((row) => (
              <View key={row.label} className="flex-row gap-3">
                <Text className="w-24 text-ink-subtle">{row.label}</Text>
                <Text className="min-w-0 flex-1 font-medium">{row.value}</Text>
              </View>
            ))}
          </>
        ) : (
          <Text className="text-ink-muted">Gộp theo quy tắc gộp đơn của shop hoặc do người điều phối gộp tay.</Text>
        )}
        {group.recipientNames.length > 0 ? (
          <View className="flex-row gap-3">
            <View className="w-24 flex-row items-start gap-1">
              {differ ? <Users size={14} color={hex['ui-warning']} /> : null}
              <Text className={differ ? 'font-medium text-warning' : 'text-ink-subtle'}>{differ ? 'Khác tên' : 'Người nhận'}</Text>
            </View>
            <View className="min-w-0 flex-1 gap-0.5">
              {group.recipientNames.map((name) => <Text key={name} className="font-medium">{name}</Text>)}
            </View>
          </View>
        ) : null}
        {group.hasMaskedRecipientName ? <Text className="text-sm text-ink-subtle">Có đơn bị sàn che tên nên không so được tên.</Text> : null}
      </View>
    </Card>
  );
}

/** Tách 1 đơn thành nhóm riêng (giữ nguyên SKU); lý do ghi vào lịch sử. */
function SplitSheet({ group, orderId, onChangeOrder, onClose, onDone }: {
  group: OrderGroup;
  orderId: string;
  onChangeOrder: (orderId: string) => void;
  onClose: () => void;
  onDone: (result: { sourceGroup: OrderGroup; newGroup: OrderGroup }) => void;
}): React.JSX.Element {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const noteError = splitNoteError(note);
  const length = note.trim().length;

  async function submit() {
    setBusy(true);
    setError('');
    try {
      onDone(await orderGroups.split(group, orderId, note));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet title="Tách một đơn khỏi nhóm" onClose={onClose}>
      <Text className="text-ink-muted">Đơn được tách thành nhóm riêng, giữ nguyên SKU. Cần lý do để ghi lịch sử.</Text>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <View accessibilityRole="radiogroup" className="gap-2">
        {group.orders.filter((order) => order.status !== 'canceled').map((order, index) => (
          <Pressable
            key={order.id}
            accessibilityRole="radio"
            accessibilityState={{ checked: order.id === orderId }}
            disabled={busy}
            onPress={() => onChangeOrder(order.id)}
            className={cn('rounded-md border px-4 py-3 active:opacity-70', order.id === orderId ? 'border-primary bg-primary-soft' : 'border-frame')}
          >
            <Text className="font-mono">{order.platformOrderId || `Đơn ${index + 1}`}</Text>
            <Text className="text-ink-muted">{[platformName(order.platform), order.recipientName].filter(Boolean).join(' · ')}</Text>
          </Pressable>
        ))}
      </View>
      <Input label="Lý do tách" hint="3–300 ký tự" error={noteError ?? undefined} value={note} onChangeText={setNote} maxLength={300} editable={!busy} multiline />
      <Button variant="secondary" loading={busy} disabled={length < 3 || length > 300} onPress={() => void submit()}>Tách khỏi nhóm này</Button>
    </Sheet>
  );
}
