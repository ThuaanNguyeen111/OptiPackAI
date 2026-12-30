import { Badge } from '@/components/ui/Badge';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, AppState, FlatList, Keyboard, Pressable, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { ChevronRight, ScanLine } from 'lucide-react-native';
import { ScanCamera } from '@/components/ScanCamera';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Segmented } from '@/components/ui/Segmented';
import { Text } from '@/components/ui/Text';
import { api, useAuth } from '@/features/auth/auth-store';
import { errorMessage } from '@/lib/errors';
import { platformName } from '@/lib/platforms';
import { useTheme } from '@/theme/theme';
import { cleanBinCode, stockTotals, type BinSummary, type Occupancy, type StockItem, type StockOverview } from './stock-model';
import { createStockRepository, stockOwner } from './stock-repository';

const stock = createStockRepository(api);
const modes = [{ value: 'bins', label: 'Theo ô' }, { value: 'sku', label: 'Theo SKU' }] as const;
const occupancyOptions = [
  { value: 'all', label: 'Tất cả' }, { value: 'empty', label: 'Ô trống' },
  { value: 'in_use', label: 'Ô đang chứa' }, { value: 'full', label: 'Ô đầy' },
] as const;
const itemOptions = [
  { value: 'all', label: 'Tất cả' }, { value: 'available', label: 'Còn hàng' },
  { value: 'zero', label: 'SKU hết hàng tại ô' },
] as const;
const occupancyLabels: Record<Occupancy, { label: string; color: string }> = {
  empty: { label: 'Trống', color: 'text-ink-muted' },
  in_use: { label: 'Đang chứa', color: 'text-success' },
  full: { label: 'Đầy', color: 'text-warning' },
};

type Entry =
  | { key: string; code: string; bin: BinSummary }
  | { key: string; code: string; item: StockItem };

export function StockScreen() {
  const owner = useAuth(stockOwner);
  if (!owner) return <Alert tone="danger" className="m-4">Bạn chưa có quyền xem kho.</Alert>;
  return <StockOverviewScreen key={owner} />;
}

/** Đang mở màn kho: hỏi lại tồn chừng này một lần (như màn Lấy hàng). */
export const STOCK_LIVE_MS = 3_000;

function StockOverviewScreen() {
  const { hex } = useTheme();
  const [overview, setOverview] = useState<StockOverview | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const request = useRef(0);

  /** `quiet`: lần tự cập nhật ngầm — không hiện vòng tải, lỗi mạng thì giữ số cũ. */
  const load = useCallback(async (quiet = false) => {
    const id = ++request.current;
    if (!quiet) {
      setLoading(true);
      setError('');
    }
    try {
      const result = await stock.overview();
      if (request.current === id) setOverview(result);
    } catch (err) {
      if (request.current === id && !quiet) {
        setOverview(null);
        setError(errorMessage(err));
      }
    } finally {
      if (request.current === id) setLoading(false);
    }
  }, []);

  useFocusEffect(useCallback(() => {
    void load();
    // Tồn đổi theo lượt lấy/nhập trên web hay máy khác: tự hỏi lại khi đang mở màn.
    const timer = setInterval(() => { if (AppState.currentState === 'active') void load(true); }, STOCK_LIVE_MS);
    return () => { clearInterval(timer); request.current++; };
  }, [load]));

  if (overview) return <StockList key={overview.warehouse.id} overview={overview} refreshing={loading} refresh={load} />;
  return (
    <View className="gap-3 p-4">
      {loading ? <ActivityIndicator color={hex['ui-primary']} accessibilityLabel="Đang tải kho" /> : (
        <>
          <Alert tone={error ? 'danger' : 'info'}>{error || 'Chưa có kho đang hoạt động.'}</Alert>
          <Button variant="secondary" onPress={() => void load()}>Tải lại</Button>
        </>
      )}
    </View>
  );
}

function StockList({ overview, refreshing, refresh }: { overview: StockOverview; refreshing: boolean; refresh: () => Promise<void> }) {
  const { hex } = useTheme();
  const [mode, setMode] = useState<'bins' | 'sku'>('bins');
  const [occupancy, setOccupancy] = useState<Occupancy | 'all'>('all');
  const [itemFilter, setItemFilter] = useState<(typeof itemOptions)[number]['value']>('all');
  const [filtered, setFiltered] = useState<{ overview: StockOverview; occupancy: Occupancy; bins: BinSummary[]; error?: string }>();
  const [query, setQuery] = useState('');
  const [scan, setScan] = useState(false);
  const [scanError, setScanError] = useState('');
  const { warehouse } = overview;
  const summary = useMemo(() => stockTotals(overview), [overview]);

  useEffect(() => {
    if (mode !== 'bins' || occupancy === 'all') return;
    let active = true;
    void stock.bins(warehouse.id, occupancy).then(
      (bins) => { if (active) setFiltered({ overview, occupancy, bins }); },
      (err: unknown) => { if (active) setFiltered({ overview, occupancy, bins: [], error: errorMessage(err) }); },
    );
    return () => { active = false; };
  }, [mode, occupancy, overview, warehouse.id]);

  const binInfo = useMemo(() => new Map(overview.bins.map((bin) => [bin.id, bin])), [overview.bins]);
  const zoneInfo = useMemo(() => new Map(overview.zones.map((zone) => [zone.id, zone])), [overview.zones]);
  const binSkus = useMemo(() => {
    const index = new Map<string, Set<string>>();
    for (const item of overview.items) {
      const names = index.get(item.binId) ?? new Set<string>();
      names.add(item.masterSku || item.sku);
      index.set(item.binId, names);
    }
    return index;
  }, [overview.items]);

  const hasFilter = mode === 'bins' && occupancy !== 'all';
  const current = hasFilter && filtered?.occupancy === occupancy ? filtered : undefined;
  const loadingFilter = hasFilter && !current;
  const term = query.trim().toUpperCase();
  const visible: Entry[] = mode === 'bins'
    ? (hasFilter ? current?.bins ?? [] : overview.bins)
      .filter((bin) => [bin.code, zoneInfo.get(bin.zoneId)?.code].some((text) => text?.toUpperCase().includes(term)) || !term)
      .map((bin) => ({ key: bin.id, code: bin.code, bin }))
    : overview.items
      .filter((item) => itemFilter === 'all' || (itemFilter === 'available' ? item.quantity > 0 : item.quantity === 0))
      .map((item) => ({ key: item.id, code: binInfo.get(item.binId)?.code || item.binCode, item }))
      .filter(({ code, item }) => [code, item.masterSku, item.sku].some((text) => text.toUpperCase().includes(term)));

  function openBin(value: string) {
    const binCode = cleanBinCode(value);
    if (!binCode) {
      setScanError('Nhập mã ô từ 1 đến 64 ký tự.');
      return;
    }
    setScanError('');
    Keyboard.dismiss();
    router.push({ pathname: '/stock-bin', params: { warehouseId: warehouse.id, binCode } });
  }

  return (
    <>
      <FlatList
        data={visible}
        keyExtractor={(entry) => entry.key}
        contentContainerClassName="gap-2.5 p-4 pb-8"
        keyboardShouldPersistTaps="handled"
        refreshing={refreshing}
        onRefresh={() => void refresh()}
        ListHeaderComponent={(
          <View className="gap-3 pb-1">
            <View className="gap-1">
              <Text accessibilityRole="header" className="text-xl font-semibold">
                {[warehouse.code, warehouse.name].filter(Boolean).join(' · ') || 'Kho đang hoạt động'}
              </Text>
              <Text className="text-ink-muted">
                {summary.bins} ô · {summary.empty} ô trống · {summary.full} ô đầy · {summary.zeroStock} dòng SKU hết hàng
              </Text>
              <Text>Quét mã ô kệ để xem ô đang chứa gì, hoặc tìm SKU để biết hàng nằm ở ô nào.</Text>
            </View>
            <Segmented value={mode} options={[...modes]} onChange={(value) => { setMode(value); setQuery(''); setScanError(''); }} />
            <Input accessibilityLabel={mode === 'bins' ? 'Tìm theo mã ô hoặc khu' : 'Tìm theo SKU hoặc mã ô'}
              placeholder={mode === 'bins' ? 'Mã ô hoặc khu' : 'SKU sàn, SKU nội bộ hoặc mã ô'}
              value={query} onChangeText={(value) => { setQuery(value); setScanError(''); }}
              autoCapitalize="characters" autoCorrect={false} maxLength={64}
              returnKeyType={mode === 'bins' ? 'go' : 'search'}
              onSubmitEditing={mode === 'bins' && query.trim() ? () => openBin(query) : undefined} />
            <View className="flex-row flex-wrap gap-2">
              <Button size="sm" variant="secondary" onPress={() => setScan(true)}
                icon={<ScanLine size={17} color={hex['ui-primary']} />}>Quét mã ô</Button>
              {mode === 'bins' && query.trim() ? <Button size="sm" variant="secondary" onPress={() => openBin(query)}>Tra ô theo mã</Button> : null}
            </View>
            {scanError ? <Alert tone="danger">{scanError}</Alert> : null}
            <View className="flex-row flex-wrap gap-2">
              {mode === 'bins' ? occupancyOptions.map((option) => (
                <Button key={option.value} size="sm" variant={occupancy === option.value ? 'primary' : 'secondary'}
                  accessibilityState={{ selected: occupancy === option.value }} onPress={() => setOccupancy(option.value)}>{option.label}</Button>
              )) : itemOptions.map((option) => (
                <Button key={option.value} size="sm" variant={itemFilter === option.value ? 'primary' : 'secondary'}
                  accessibilityState={{ selected: itemFilter === option.value }} onPress={() => setItemFilter(option.value)}>{option.label}</Button>
              ))}
            </View>
          </View>
        )}
        ListEmptyComponent={loadingFilter ? <ActivityIndicator color={hex['ui-primary']} accessibilityLabel="Đang lọc ô" /> : current?.error ? (
          <View className="gap-2">
            <Alert tone="danger">{current.error}</Alert>
            <Button size="sm" variant="secondary" onPress={() => void refresh()}>Tải lại</Button>
          </View>
        ) : <Text className="py-4 text-center text-ink-muted">{mode === 'bins' ? 'Không có ô phù hợp.' : 'Không có SKU phù hợp.'}</Text>}
        renderItem={({ item: entry }) => {
          const bin = 'bin' in entry ? entry.bin : binInfo.get(entry.item.binId);
          const zone = bin && zoneInfo.get(bin.zoneId);
          const location = zone ? [zone.code, zone.reserve ? 'Khu dự trữ' : 'Khu lấy hàng'].filter(Boolean).join(' · ') : '';
          const allocated = 'bin' in entry && entry.bin.occupancy === 'empty' ? [...(binSkus.get(entry.bin.id) ?? [])] : [];
          const row = 'bin' in entry ? (
            <>
              <Text className="font-mono text-base">{entry.code || 'Chưa có mã'}</Text>
              {location ? <Text className="text-ink-muted">{location}</Text> : null}
              <Text className={occupancyLabels[entry.bin.occupancy].color}>
                {occupancyLabels[entry.bin.occupancy].label} · Tồn {entry.bin.quantity}{entry.bin.capacity === null ? '' : ` / ${entry.bin.capacity}`}
              </Text>
              {allocated.length > 0 ? <Text className="text-ink-muted">Vị trí của {allocated.slice(0, 2).join(', ')}{allocated.length > 2 ? '…' : ''}</Text> : null}
            </>
          ) : (
            <>
              <StockItemFacts item={entry.item} />
              <Text className="text-ink-muted">{[entry.code || 'Ô chưa có mã', location].filter(Boolean).join(' · ')}</Text>
            </>
          );
          const card = (
            <Card padded className="flex-row items-center gap-3">
              <View className="min-w-0 flex-1 gap-1">{row}</View>
              {entry.code ? <ChevronRight size={18} color={hex['ui-ink-muted']} /> : null}
            </Card>
          );
          return entry.code ? <Pressable accessibilityRole="button" onPress={() => openBin(entry.code)}>{card}</Pressable> : card;
        }}
      />
      {scan ? <ScanCamera title="Quét mã ô kệ" onClose={() => setScan(false)} onScan={(code) => { setScan(false); openBin(code); }} /> : null}
    </>
  );
}

export function StockItemFacts({ item }: { item: StockItem }) {
  const scope = item.masterSku ? 'Tồn chung' : [platformName(item.platform), item.shop].filter(Boolean).join(' · ');
  return (
    <>
      <Text className="font-mono">{item.masterSku || item.sku}</Text>
      {item.masterSku && item.sku && item.sku !== item.masterSku ? <Text className="text-ink-muted">SKU sàn {item.sku}</Text> : null}
      {scope ? <Text className="text-ink-muted">{scope}</Text> : null}
      <Text className={item.quantity === 0 ? 'text-danger' : 'text-ink'}>
        Tồn {item.quantity}{item.minQuantity === null ? '' : ` · Tối thiểu ${item.minQuantity}`}
      </Text>
      {item.brandBox || item.compressiblePct ? (
        <View className="flex-row flex-wrap gap-2">
          {item.brandBox ? <Badge>Hộp hãng · đóng riêng</Badge> : null}
          {item.compressiblePct ? <Badge>{`Ép được ${String(item.compressiblePct)}%`}</Badge> : null}
        </View>
      ) : null}
    </>
  );
}
