import { useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, Pressable, ScrollView, View } from 'react-native';
import { ScanCamera } from '@/components/ScanCamera';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { LocationBadge } from '@/components/ui/Badge';
import { Sheet } from '@/components/ui/Sheet';
import { Text } from '@/components/ui/Text';
import type { StockOverview, Warehouse } from '@/features/stock/stock-model';
import { ApiError } from '@/lib/api/api-error';
import { errorMessage } from '@/lib/errors';
import type { BinPick } from './warehouse-returns-model';
import { warehouseReturns } from './warehouse-returns-repository';

export function useReturnStock() {
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [warehouseId, setWarehouseId] = useState('');
  const [stock, setStock] = useState<StockOverview | null>(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const warehouse = warehouses.find((item) => item.id === warehouseId) ?? warehouses[0];

  useEffect(() => {
    let active = true;
    warehouseReturns.warehouses().then((rows) => {
      if (active) {
        setWarehouses(rows);
        if (rows.length === 0) setError('Chưa có kho hoạt động.');
      }
    }, (err: unknown) => { if (active) setError(errorMessage(err)); });
    return () => { active = false; };
  }, [attempt]);

  useEffect(() => {
    if (!warehouse) return;
    let active = true;
    warehouseReturns.stock(warehouse).then((next) => {
      if (active) {
        setStock(next);
        setError('');
      }
    }, (err: unknown) => { if (active) setError(errorMessage(err)); });
    return () => { active = false; };
  }, [warehouse, attempt]);

  return {
    warehouses, warehouse, stock: stock?.warehouse.id === warehouse?.id ? stock : null, error,
    choose: (id: string) => {
      if (id === warehouse?.id) return;
      setStock(null);
      setError('');
      setWarehouseId(id);
    },
    retry: () => { setStock(null); setError(''); setAttempt((n) => n + 1); },
  };
}

export function ReturnWarehousePicker({ selection, disabled }: { selection: ReturnType<typeof useReturnStock>; disabled: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <View className="gap-2">
      <Text className="font-medium">Kho nhận hàng</Text>
      {selection.warehouse ? (
        selection.warehouses.length > 1 ? (
          <Button variant="secondary" size="md" disabled={disabled} onPress={() => setOpen(true)}>
            {[selection.warehouse.code, selection.warehouse.name].filter(Boolean).join(' · ')}
          </Button>
        ) : <Text>{[selection.warehouse.code, selection.warehouse.name].filter(Boolean).join(' · ')}</Text>
      ) : <Text className="text-ink-muted">{selection.error ? 'Chưa chọn được kho.' : 'Đang tải kho…'}</Text>}
      {selection.error ? (
        <>
          <Alert tone="warning">{selection.error}</Alert>
          <Button variant="secondary" size="md" disabled={disabled} onPress={selection.retry}>Tải lại kho</Button>
        </>
      ) : selection.warehouse && !selection.stock ? <Text className="text-ink-muted">Đang tải ô kệ…</Text> : null}
      {open ? (
        <Sheet title="Chọn kho nhận hàng" onClose={() => setOpen(false)}>
          <ScrollView className="max-h-72" contentContainerClassName="gap-2">
            {selection.warehouses.map((warehouse) => (
              <Button key={warehouse.id} variant={warehouse.id === selection.warehouse?.id ? 'primary' : 'secondary'} size="md" onPress={() => {
                selection.choose(warehouse.id);
                setOpen(false);
              }}>{[warehouse.code, warehouse.name].filter(Boolean).join(' · ')}</Button>
            ))}
          </ScrollView>
        </Sheet>
      ) : null}
    </View>
  );
}

export function ReturnBinPicker({ stock, sku, value, onChange, disabled }: {
  stock: StockOverview | null; sku: string; value: BinPick | null; onChange: (bin: BinPick) => void; disabled: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState('');
  const scanRequest = useRef(0);
  const byBin = useMemo(() => {
    const rows = new Map<string, string[]>();
    for (const item of stock?.items ?? []) {
      const codes = rows.get(item.binId) ?? [];
      codes.push(item.sku, item.masterSku);
      rows.set(item.binId, codes);
    }
    return rows;
  }, [stock]);
  const needle = query.trim().toLowerCase();
  const bins = (stock?.bins ?? []).filter((bin) => bin.active && (!needle || bin.code.toLowerCase().includes(needle) || byBin.get(bin.id)?.some((code) => code.toLowerCase().includes(needle))));

  function select(bin: BinPick) {
    scanRequest.current++;
    onChange(bin);
    setOpen(false);
    setError('');
  }

  async function scan(code: string) {
    if (!stock) return;
    const request = ++scanRequest.current;
    try {
      const bin = await warehouseReturns.binByCode(stock.warehouse.id, code);
      if (request === scanRequest.current) select(bin);
    } catch (err) {
      if (request === scanRequest.current) setError(err instanceof ApiError && err.status === 404 ? `Không thấy ô ${code} trong kho.` : errorMessage(err));
    }
  }

  return (
    <View className="gap-2">
      <Text className="font-medium">Ô nhập lại</Text>
      <View className="flex-row flex-wrap items-center gap-2">
        {value ? <LocationBadge bin={value.code} large /> : <Text className="text-ink-muted">Chưa chọn ô</Text>}
        <Button size="md" variant="secondary" disabled={disabled || !stock} onPress={() => { setQuery(''); setError(''); setOpen(true); }}>
          {value ? 'Đổi ô' : 'Chọn ô kệ'}
        </Button>
      </View>
      {open && stock ? (
        <Sheet title={`Chọn ô nhập lại ${sku}`} onClose={() => { scanRequest.current++; setOpen(false); }}>
          <Input accessibilityLabel="Tìm mã kệ hoặc SKU" placeholder="Tìm mã kệ hoặc SKU" value={query} onChangeText={setQuery} autoCapitalize="characters" autoCorrect={false} />
          {error ? <Alert tone="danger">{error}</Alert> : null}
          <FlatList
            className="max-h-72"
            keyboardShouldPersistTaps="handled"
            data={bins}
            keyExtractor={(bin) => bin.id}
            ListEmptyComponent={<Text className="py-3 text-center text-ink-muted">Không có ô khớp.</Text>}
            renderItem={({ item: bin }) => (
              <Pressable accessibilityRole="button" accessibilityLabel={`Chọn ô ${bin.code}`} className="min-h-12 flex-row items-center gap-3 border-b border-line py-2" onPress={() => select({ warehouseId: stock.warehouse.id, id: bin.id, code: bin.code })}>
                <View className="min-w-0 flex-1">
                  <Text className="font-mono">{bin.code}</Text>
                  <Text numberOfLines={1} className="text-ink-muted">{[...new Set(byBin.get(bin.id)?.filter(Boolean))].join(' · ') || 'Ô trống'}</Text>
                </View>
                {bin.occupancy === 'full' ? <Text className="text-warning">Đầy</Text> : null}
              </Pressable>
            )}
          />
          <Button size="md" variant="secondary" onPress={() => setScanning(true)}>Quét mã ô</Button>
          {scanning ? <ScanCamera title="Quét mã ô" hint="Đưa mã trên nhãn ô kệ vào khung." onClose={() => setScanning(false)} onScan={(code) => { setScanning(false); void scan(code); }} /> : null}
        </Sheet>
      ) : null}
    </View>
  );
}
