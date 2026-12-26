import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, AppState, FlatList, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Card, CardTitle } from '@/components/ui/Card';
import { Text } from '@/components/ui/Text';
import { api } from '@/features/auth/auth-store';
import { errorMessage } from '@/lib/errors';
import { useTheme } from '@/theme/theme';
import { STOCK_LIVE_MS, StockItemFacts } from './StockScreen';
import { createStockRepository } from './stock-repository';

const stock = createStockRepository(api);

export function StockBinScreen({ warehouseId, binCode }: { warehouseId: string; binCode: string }) {
  const { hex } = useTheme();
  const [detail, setDetail] = useState<Awaited<ReturnType<typeof stock.bin>> | null>(null);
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
      const result = await stock.bin(warehouseId, binCode);
      if (request.current === id) setDetail(result);
    } catch (err) {
      if (request.current === id && !quiet) {
        setDetail(null);
        setError(errorMessage(err));
      }
    } finally {
      if (request.current === id) setLoading(false);
    }
  }, [binCode, warehouseId]);

  useFocusEffect(useCallback(() => {
    void load();
    // Tồn đổi theo lượt lấy/nhập trên web hay máy khác: tự hỏi lại khi đang mở màn.
    const timer = setInterval(() => { if (AppState.currentState === 'active') void load(true); }, STOCK_LIVE_MS);
    return () => { clearInterval(timer); request.current++; };
  }, [load]));

  if (!detail) return (
    <View className="gap-3 p-4">
      {loading ? <ActivityIndicator color={hex['ui-primary']} accessibilityLabel="Đang tải ô kệ" /> : (
        <>
          <Alert tone="danger">{error}</Alert>
          <Button variant="secondary" onPress={() => void load()}>Tải lại</Button>
        </>
      )}
    </View>
  );

  const { bin, items, quantity, zone } = detail;
  return (
    <FlatList
      data={items}
      keyExtractor={(item) => item.id}
      contentContainerClassName="gap-3 p-4 pb-8"
      refreshing={loading}
      onRefresh={() => void load()}
      ListHeaderComponent={(
        <Card padded className="gap-2">
          <CardTitle className="font-mono">{bin.code || binCode}</CardTitle>
          {zone ? <Text className="text-ink-muted">{zone}</Text> : null}
          <Text>Tổng tồn {quantity}{bin.capacity === null ? '' : ` / ${bin.capacity}`} · {items.length} dòng SKU</Text>
          {!bin.active ? <Alert tone="warning">Ô đã ngừng hoạt động.</Alert> : null}
        </Card>
      )}
      ListEmptyComponent={<Alert tone="info">Ô này chưa được gán SKU.</Alert>}
      renderItem={({ item }) => <Card padded className="gap-1"><StockItemFacts item={item} /></Card>}
    />
  );
}
