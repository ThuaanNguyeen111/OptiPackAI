import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, View } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { CalendarClock, ChevronRight, ExternalLink, ScanLine, Search, Truck } from 'lucide-react-native';
import { ScanCamera } from '@/components/ScanCamera';
import { Alert } from '@/components/ui/Alert';
import { Badge, ExpressBadge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { ScrollTabs } from '@/components/ui/ScrollTabs';
import { Text } from '@/components/ui/Text';
import type { PickGroup } from '@/features/picking/picking-model';
import { openWeb } from '@/features/web/web-store';
import { ApiError } from '@/lib/api/api-error';
import { errorMessage } from '@/lib/errors';
import { platformName } from '@/lib/platforms';
import { useTheme } from '@/theme/theme';
import {
  SHIPMENT_STATUS_LABELS,
  SHIPMENT_TABS,
  deliverySlaBadge,
  isShipmentDeliveryOverdue,
  pickupMissed,
  type QueueTab,
  type Shipment,
} from '@optipack/ops-core/shipments';
import { bookingProblems, findShipment, looksLikeGroupCode, readShippingParams, shippingStepFor, type GroupShippingStep } from './shipping-model';
import { shipping } from './shipping-repository';

const TABS = SHIPMENT_TABS.map((tab) => ({ value: tab.id, label: tab.vi }));

const EMPTY: Record<QueueTab, string> = {
  packed: 'Chưa có nhóm nào đóng gói xong chờ tạo vận đơn.',
  awaiting_pickup: 'Không có kiện nào chờ hãng đến lấy.',
  out_for_delivery: 'Không có kiện nào đang giao.',
  delivery_failed: 'Không có kiện nào giao thất bại.',
  returning_to_warehouse: 'Không có kiện nào đang hoàn về.',
  delivered: 'Chưa có kiện nào giao xong.',
  returned_to_warehouse: 'Chưa có kiện nào hoàn về kho.',
  cancelled: 'Không có vận đơn nào đã huỷ hoặc mất hàng.',
  lost: '',
  in_transit: '',
};

type Rows = { tab: 'packed'; groups: PickGroup[] } | { tab: Exclude<QueueTab, 'packed'>; shipments: Shipment[] };

export const openShipment = (id: string) => router.push({ pathname: '/shipment/[id]', params: { id } });
const openNewShipment = (groupId: string) => router.push({ pathname: '/shipment-new/[groupId]', params: { groupId } });

export function ShippingScreen(): React.JSX.Element {
  const { hex } = useTheme();
  const [tab, setTab] = useState<QueueTab>('packed');
  const [rows, setRows] = useState<Rows | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [scanning, setScanning] = useState(false);
  const [looking, setLooking] = useState(false);
  const [notice, setNotice] = useState('');
  /** Mở từ ô «Lỗi đặt vận đơn» ở Tổng quan: chỉ hiện vận đơn đặt hãng lỗi. */
  const [bookingOnly, setBookingOnly] = useState(false);
  /** Giờ lúc tải danh sách, để biết vận đơn nào đã quá ca. */
  const [loadedAt, setLoadedAt] = useState(() => Date.now());
  const loadId = useRef(0);
  const params = useLocalSearchParams<{ tab?: string; issue?: string }>();

  // Áp tab/bộ lọc Tổng quan gửi sang một lần cho mỗi bộ tham số, rồi xoá tham số để lần chạm sau vẫn áp lại.
  const applied = useRef('');
  useEffect(() => {
    const key = `${String(params.tab ?? '')}|${String(params.issue ?? '')}`;
    const wanted = readShippingParams(params);
    if (!wanted) {
      applied.current = '';
      return;
    }
    if (key === applied.current) return;
    applied.current = key;
    setRows(null); // màn đang được mở (focus) nên useFocusEffect sẽ tải lại
    setTab(wanted.tab);
    setBookingOnly(wanted.bookingOnly);
    setQuery('');
    router.setParams({ tab: undefined, issue: undefined });
  }, [params]);

  const load = useCallback(async () => {
    const request = ++loadId.current;
    setLoading(true);
    setError('');
    try {
      const next: Rows = tab === 'packed'
        ? { tab, groups: await shipping.packedGroups() }
        : { tab, shipments: await shipping.list(tab) };
      if (request === loadId.current) {
        setRows(next);
        setLoadedAt(Date.now());
      }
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

  /**
   * Mã quét/gõ: tìm trong danh sách đang mở trước; không thấy thì hỏi BE — mã nhóm (phiếu đơn hàng) và mã
   * trên nhãn kiện đều được, thử loại trông giống trước. Nhóm → mở vận đơn để in nhãn, hoặc tạo vận đơn.
   */
  async function lookUp(code: string) {
    const term = code.trim();
    if (!term) return;
    setError('');
    setNotice('');
    const local = rows?.tab === 'packed'
      ? rows.groups.find((group) => group.code.toUpperCase() === term.toUpperCase() || group.id === term.toLowerCase())
      : null;
    if (local) return openNewShipment(local.id);
    const hit = rows && rows.tab !== 'packed' ? findShipment(rows.shipments, term) : null;
    if (hit) return openShipment(hit.id);
    setLooking(true);
    setNotice(`Đang tìm mã ${term}…`);
    try {
      const byGroup = async (): Promise<GroupShippingStep | null> => {
        const group = await shipping.findGroup(term);
        return group ? shippingStepFor(group, await shipping.ofGroup(group.id)) : null;
      };
      const byParcel = async (): Promise<GroupShippingStep | null> => {
        try {
          return { kind: 'shipment', id: (await shipping.byParcelCode(term)).id };
        } catch (err) {
          if (err instanceof ApiError && err.status === 404) return null;
          throw err;
        }
      };
      const step = looksLikeGroupCode(term)
        ? (await byGroup()) ?? (await byParcel())
        : (await byParcel()) ?? (await byGroup());
      setNotice(step?.kind === 'wait' ? step.text : '');
      if (!step) setError(`Không thấy nhóm đơn hay vận đơn nào có mã ${term}.`);
      else if (step.kind === 'shipment') openShipment(step.id);
      else if (step.kind === 'create') openNewShipment(step.groupId);
    } catch (err) {
      setNotice('');
      setError(errorMessage(err));
    } finally {
      setLooking(false);
    }
  }

  const q = query.trim().toUpperCase();
  const groups = rows?.tab === 'packed' ? rows.groups.filter((group) => !q || group.code.toUpperCase().includes(q)) : [];
  const shipments = rows && rows.tab !== 'packed'
    ? rows.shipments
      .filter((row) => !bookingOnly || bookingProblems(row).length > 0)
      .filter((row) => !q || [row.shipmentCode, row.trackingCode, row.orderGroupCode].some((v) => (v ?? '').toUpperCase().includes(q)))
    : [];

  const header = (
    <View className="gap-3">
      {tab === 'packed' || tab === 'awaiting_pickup' ? (
        <Button variant="secondary" size="md" icon={<CalendarClock size={18} color={hex['ui-ink']} />} onPress={() => router.push('/pickup-schedule')}>
          Lịch bàn giao, quét kiện cho hãng
        </Button>
      ) : null}
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {notice ? <Alert tone="info">{notice}</Alert> : null}
      {bookingOnly ? (
        <Alert tone="danger" title="Vận đơn đặt hãng lỗi">
          <Text>Bấm vào vận đơn để xem lý do và tạo lại ở hãng.</Text>
          <Button variant="secondary" size="md" onPress={() => setBookingOnly(false)}>Xem cả tab Chờ hãng lấy</Button>
        </Alert>
      ) : null}
    </View>
  );
  const empty = loading ? <ListSkeleton /> : (
    <View className="items-center gap-3 px-8 py-14">
      <Truck size={40} color={hex['ui-ink-tertiary']} strokeWidth={1.75} />
      <Text className="text-center text-base text-ink-muted">
        {error ? 'Kéo xuống để tải lại.' : q ? 'Không thấy mã này trong tab đang mở.' : bookingOnly ? 'Không còn vận đơn nào đặt hãng lỗi.' : EMPTY[tab]}
      </Text>
      {q ? <Button size="md" variant="secondary" loading={looking} onPress={() => void lookUp(query)}>Tìm mã nhóm hoặc mã trên nhãn</Button> : null}
    </View>
  );

  return (
    <View className="flex-1">
      <View className="gap-3 pb-1 pt-4">
        <ScrollTabs value={tab} options={TABS} onChange={(value) => { setTab(value); setRows(null); setBookingOnly(false); }} />
        <View className="flex-row items-center gap-2 px-4">
          <View className="flex-1">
            <Input
              accessibilityLabel="Tìm mã nhóm, mã vận đơn hoặc mã hãng"
              placeholder="Mã nhóm, SHP hoặc mã hãng"
              value={query}
              maxLength={64}
              autoCorrect={false}
              autoCapitalize="characters"
              onChangeText={setQuery}
              onSubmitEditing={() => void lookUp(query)}
              returnKeyType="search"
              suffix={looking ? <ActivityIndicator size="small" color={hex['ui-ink-muted']} /> : <Search size={20} color={hex['ui-ink-subtle']} />}
            />
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Quét mã nhóm đơn hoặc nhãn kiện"
            onPress={() => setScanning(true)}
            className="h-12 w-12 items-center justify-center rounded-md bg-primary active:bg-primary-hover"
          >
            <ScanLine size={22} color={hex['ui-on-primary']} />
          </Pressable>
        </View>
      </View>
      {scanning ? (
        <ScanCamera
          title="Quét mã nhóm đơn hoặc nhãn kiện"
          hint="Mã vạch trên phiếu đơn hàng (mã nhóm) hoặc trên nhãn vận chuyển."
          onClose={() => setScanning(false)}
          onScan={(code) => { setScanning(false); void lookUp(code); }}
        />
      ) : null}
      {tab === 'packed' ? (
        <FlatList
          contentContainerClassName="gap-3 px-4 pb-6 pt-3"
          keyboardShouldPersistTaps="handled"
          data={groups}
          keyExtractor={(item) => item.id}
          refreshing={loading && rows !== null}
          onRefresh={() => void load()}
          ListHeaderComponent={header}
          ListEmptyComponent={empty}
          ListFooterComponent={<FullVersionLink />}
          renderItem={({ item }) => <GroupRow group={item} />}
        />
      ) : (
        <FlatList
          contentContainerClassName="gap-3 px-4 pb-6 pt-3"
          keyboardShouldPersistTaps="handled"
          data={shipments}
          keyExtractor={(item) => item.id}
          refreshing={loading && rows !== null}
          onRefresh={() => void load()}
          ListHeaderComponent={header}
          ListEmptyComponent={empty}
          ListFooterComponent={<FullVersionLink />}
          renderItem={({ item }) => <ShipmentRow shipment={item} missed={pickupMissed(item, loadedAt)} />}
        />
      )}
    </View>
  );
}

/** Giao chung chuyến, sửa địa chỉ, huỷ ở hãng… làm ở bản web. */
function FullVersionLink(): React.JSX.Element {
  const { hex } = useTheme();
  return (
    <Button variant="ghost" size="md" icon={<ExternalLink size={18} color={hex['ui-ink-muted']} />} onPress={() => openWeb('/app/shipping')}>
      Giao chung chuyến, sửa địa chỉ: mở bản đầy đủ
    </Button>
  );
}

function GroupRow({ group }: { group: PickGroup }): React.JSX.Element {
  const { hex } = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`Tạo vận đơn cho ${group.code}`} onPress={() => openNewShipment(group.id)} className="active:opacity-70">
      <Card className="flex-row items-center gap-3 p-4">
        <View className="min-w-0 flex-1 gap-2">
          <View className="flex-row flex-wrap items-center gap-2">
            <Text className="font-mono text-base">{group.code}</Text>
            {group.express ? <ExpressBadge /> : null}
          </View>
          <Text className="text-ink-muted">{[platformName(group.platform), `${group.orderCount} đơn`].join(' · ')}</Text>
        </View>
        <Text className="font-medium text-primary">Tạo vận đơn</Text>
        <ChevronRight size={20} color={hex['ui-ink-subtle']} />
      </Card>
    </Pressable>
  );
}

function ShipmentRow({ shipment, missed }: { shipment: Shipment; missed: boolean }): React.JSX.Element {
  const { hex } = useTheme();
  const sla = deliverySlaBadge(shipment.dueAt, shipment.isOverdue === true || isShipmentDeliveryOverdue(shipment), true);
  const status = SHIPMENT_STATUS_LABELS[shipment.status]?.vi ?? 'Khác';
  const parcels = shipment.carrierParcels?.length ?? 0;
  const problems = bookingProblems(shipment);
  return (
    <Pressable accessibilityRole="button" onPress={() => openShipment(shipment.id)} className="active:opacity-70">
      <Card className="flex-row items-center gap-3 p-4">
        <View className="min-w-0 flex-1 gap-2">
          <Text className="font-mono text-base">{shipment.trackingCode ?? shipment.shipmentCode}</Text>
          <Text numberOfLines={1} className="text-ink-muted">
            {[shipment.orderGroupCode, shipment.carrierName, parcels > 1 ? `${parcels} kiện` : ''].filter(Boolean).join(' · ')}
          </Text>
          <View className="flex-row flex-wrap gap-2">
            <Badge tone="ship">{status}</Badge>
            {sla && sla.tone !== 'ok' ? <Badge tone={sla.tone === 'overdue' ? 'danger' : 'warning'}>{sla.label}</Badge> : null}
            {missed ? <Badge tone="danger">Quá ca lấy</Badge> : null}
            {shipment.carrierIncidentLabel ? <Badge tone="danger">{shipment.carrierIncidentLabel}</Badge> : null}
            {problems.length > 0 ? <Badge tone="danger">Lỗi đặt vận đơn</Badge> : null}
          </View>
          {problems.length > 0 ? (
            <Text numberOfLines={3} className="text-sm text-danger">
              {problems.length > 1 ? `${problems[0]} (và ${problems.length - 1} kiện khác)` : problems[0]}
            </Text>
          ) : null}
        </View>
        <ChevronRight size={20} color={hex['ui-ink-subtle']} />
      </Card>
    </Pressable>
  );
}

function ListSkeleton(): React.JSX.Element {
  return (
    <View accessibilityLabel="Đang tải danh sách" className="gap-3">
      {[0, 1, 2, 3].map((row) => (
        <Card key={row} className="h-[100px] justify-center gap-3 p-4">
          <View className="h-4 w-40 rounded-sm bg-surface-alt" />
          <View className="h-3.5 w-56 rounded-sm bg-surface-alt" />
        </Card>
      ))}
    </View>
  );
}
