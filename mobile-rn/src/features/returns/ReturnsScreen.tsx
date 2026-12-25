import { useCallback, useEffect, useRef, useState } from 'react';
import { FlatList, Pressable, View } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { ChevronRight, PackageX, Search } from 'lucide-react-native';
import { Alert } from '@/components/ui/Alert';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { ScrollTabs } from '@/components/ui/ScrollTabs';
import { Text } from '@/components/ui/Text';
import { useAuth } from '@/features/auth/auth-store';
import { UserRole } from '@/features/auth/auth-models';
import { errorMessage } from '@/lib/errors';
import { formatWhen } from '@/lib/format';
import { useTheme } from '@/theme/theme';
import { RETURN_STATUS_LABELS, RETURN_TYPE_LABELS, slipMatchesQuery, type ReturnRequest } from '@optipack/ops-core/returns';
import type { Shipment } from '@optipack/ops-core/shipments';
import { RETURN_TABS, followReturnTab, type ReturnTab } from './returns-model';
import { returns } from './returns-repository';
import { shipping } from '@/features/shipping/shipping-repository';

export const openReturn = (id: string) => router.push({ pathname: '/return/[id]', params: { id } });

export function ReturnsScreen(): React.JSX.Element {
  const { hex } = useTheme();
  const [tab, setTab] = useState<ReturnTab>('requested');
  const [items, setItems] = useState<ReturnRequest[] | null>(null);
  /** Luôn tải để tab «Hãng đang hoàn về» có số đếm như web. */
  const [carrier, setCarrier] = useState<Shipment[]>([]);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const reasonsAsked = useRef(false);
  const role = useAuth((s) => s.user?.role);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const loadId = useRef(0);

  const load = useCallback(async () => {
    const request = ++loadId.current;
    setLoading(true);
    setError('');
    try {
      const [next, returning] = await Promise.all([
        tab === 'carrier_returning' ? Promise.resolve([]) : returns.list(tab),
        returns.carrierReturning().catch((err: unknown) => {
          if (tab === 'carrier_returning') throw err;
          return [];
        }),
      ]);
      if (request !== loadId.current) return;
      setItems(next);
      setCarrier(returning);
      if (tab === 'carrier_returning' && !reasonsAsked.current) {
        reasonsAsked.current = true;
        shipping.failureReasons().then((rows) => setReasons(Object.fromEntries(rows.map((row) => [row.code, row.label]))), () => undefined);
      }
    } catch (err) {
      if (request === loadId.current) setError(errorMessage(err));
    } finally {
      if (request === loadId.current) setLoading(false);
    }
  }, [tab]);

  // Mở từ Tổng quan (`?status=received`): vào thẳng tab đó, dùng một lần rồi xóa khỏi địa chỉ.
  const params = useLocalSearchParams<{ status?: string }>();
  const wanted = RETURN_TABS.find((option) => option.value === params.status)?.value ?? null;
  const [applied, setApplied] = useState<ReturnTab | null>(null);
  if (wanted !== applied) {
    setApplied(wanted);
    if (wanted) {
      setTab(wanted);
      setItems(null);
      setQuery('');
    }
  }
  useEffect(() => {
    if (wanted) router.setParams({ status: undefined });
  }, [wanted]);

  useFocusEffect(useCallback(() => {
    // Vừa duyệt/từ chối/hủy ở màn chi tiết: sang tab trạng thái mới (đổi tab tự tải lại).
    const follow = followReturnTab.take();
    if (follow && follow !== tab) {
      setTab(follow);
      setItems(null);
      return;
    }
    void load();
    return () => { loadId.current++; };
  }, [load, tab]));

  const carrierMode = tab === 'carrier_returning';
  const visible = (items ?? []).filter((row) => slipMatchesQuery(row, query));
  const tabs = RETURN_TABS.map((option) => ({
    value: option.value,
    label: option.label,
    count: option.value === 'carrier_returning' && carrier.length > 0 ? carrier.length : undefined,
  }));
  const canReceive = role === UserRole.ADMIN || role === UserRole.WAREHOUSE_STAFF;

  return (
    <View className="flex-1">
      <View className="gap-3 pb-1 pt-4">
        <ScrollTabs value={tab} options={tabs} onChange={(value) => { setTab(value); setItems(null); }} />
        <View className={carrierMode ? 'hidden' : 'px-4'}>
          <Input
            accessibilityLabel="Tìm theo mã RMA hoặc SKU"
            placeholder="Mã RMA hoặc SKU"
            value={query}
            maxLength={64}
            autoCorrect={false}
            onChangeText={setQuery}
            suffix={<Search size={20} color={hex['ui-ink-subtle']} />}
          />
        </View>
      </View>
      {carrierMode ? (
        <FlatList
          contentContainerClassName="gap-3 px-4 pb-6 pt-3"
          data={carrier}
          keyExtractor={(item) => item.id}
          refreshing={loading}
          onRefresh={() => void load()}
          ListHeaderComponent={(
            <View className="gap-3">
              {error ? <Alert tone="danger">{error}</Alert> : null}
              <Text className="text-ink-muted">Hãng đã báo hoàn nên không cần duyệt. Khi kiện về tới kho, kho bấm Nhận hàng hoàn rồi kiểm hàng.</Text>
              {canReceive ? <Button onPress={() => router.push('/warehouse-returns')}>Mở Nhận hàng hoàn</Button> : null}
            </View>
          )}
          ListEmptyComponent={loading ? <Text className="py-14 text-center text-ink-muted">Đang tải…</Text> : (
            <View className="items-center gap-3 px-8 py-14">
              <PackageX size={40} color={hex['ui-ink-tertiary']} strokeWidth={1.75} />
              <Text className="text-center text-base text-ink-muted">{error ? 'Kéo xuống để tải lại.' : 'Không có kiện nào hãng đang hoàn về.'}</Text>
            </View>
          )}
          renderItem={({ item }) => <CarrierReturnRow shipment={item} reason={item.lastFailureReason ? reasons[item.lastFailureReason] ?? item.lastFailureReason : null} />}
        />
      ) : (
      <FlatList
        contentContainerClassName="gap-3 px-4 pb-6 pt-3"
        keyboardShouldPersistTaps="handled"
        data={visible}
        keyExtractor={(item) => item.id}
        refreshing={loading && items !== null}
        onRefresh={() => void load()}
        ListHeaderComponent={error ? <Alert tone="danger">{error}</Alert> : undefined}
        ListEmptyComponent={loading ? <Text className="py-14 text-center text-ink-muted">Đang tải…</Text> : (
          <View className="items-center gap-3 px-8 py-14">
            <PackageX size={40} color={hex['ui-ink-tertiary']} strokeWidth={1.75} />
            <Text className="text-center text-base text-ink-muted">
              {error ? 'Kéo xuống để tải lại.' : query.trim() ? 'Không thấy phiếu khớp mã này.' : 'Không có phiếu trả nào ở mục này.'}
            </Text>
          </View>
        )}
        renderItem={({ item }) => <ReturnRow slip={item} />}
      />
      )}
    </View>
  );
}

function ReturnRow({ slip }: { slip: ReturnRequest }): React.JSX.Element {
  const { hex } = useTheme();
  const units = slip.items.reduce((total, item) => total + item.quantity, 0);
  return (
    <Pressable accessibilityRole="button" onPress={() => openReturn(slip.id)} className="active:opacity-70">
      <Card className="flex-row items-center gap-3 p-4">
        <View className="min-w-0 flex-1 gap-2">
          <Text className="font-mono text-base">{slip.rmaCode || slip.id.slice(-8)}</Text>
          <Text numberOfLines={1} className="text-ink-muted">
            {[RETURN_TYPE_LABELS[slip.type]?.vi, slip.orderGroupCode, `${units} món`].filter(Boolean).join(' · ')}
          </Text>
          <View className="flex-row flex-wrap gap-2">
            <Badge tone="return">{RETURN_STATUS_LABELS[slip.status]?.vi ?? 'Khác'}</Badge>
            {slip.replacementStatus === 'failed' ? <Badge tone="danger">Tạo đơn thay thế lỗi</Badge> : null}
          </View>
        </View>
        <ChevronRight size={20} color={hex['ui-ink-subtle']} />
      </Card>
    </Pressable>
  );
}

function CarrierReturnRow({ shipment, reason }: { shipment: Shipment; reason: string | null }): React.JSX.Element {
  const parcels = shipment.carrierParcels?.length ?? 0;
  return (
    <Card className="gap-1 p-4">
      <Text className="font-mono text-base">{shipment.trackingCode || shipment.shipmentCode}</Text>
      <Text className="text-ink-muted">
        {[shipment.orderGroupCode, shipment.carrierName, parcels > 1 ? `${parcels} kiện` : ''].filter(Boolean).join(' · ')}
      </Text>
      <Text className="font-medium">{shipment.carrierStatusLabel ?? 'Đang hoàn về kho'}</Text>
      {reason ? <Text className="text-ink-muted">{reason}</Text> : null}
      {shipment.updatedAt ? <Text className="text-sm text-ink-subtle">{formatWhen(shipment.updatedAt)}</Text> : null}
    </Card>
  );
}
