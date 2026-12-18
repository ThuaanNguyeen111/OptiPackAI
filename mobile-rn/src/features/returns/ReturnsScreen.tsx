import { useCallback, useRef, useState } from 'react';
import { FlatList, Pressable, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { ChevronRight, PackageX, Search } from 'lucide-react-native';
import { Alert } from '@/components/ui/Alert';
import { Badge } from '@/components/ui/Badge';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { ScrollTabs } from '@/components/ui/ScrollTabs';
import { Text } from '@/components/ui/Text';
import { errorMessage } from '@/lib/errors';
import { useTheme } from '@/theme/theme';
import { RETURN_STATUS_LABELS, RETURN_TYPE_LABELS, slipMatchesQuery, type ReturnRequest } from '@optipack/ops-core/returns';
import { RETURN_TABS, type ReturnTab } from './returns-model';
import { returns } from './returns-repository';

const TABS = RETURN_TABS.map((tab) => ({ value: tab.value, label: tab.label }));

export const openReturn = (id: string) => router.push({ pathname: '/return/[id]', params: { id } });

export function ReturnsScreen(): React.JSX.Element {
  const { hex } = useTheme();
  const [tab, setTab] = useState<ReturnTab>('requested');
  const [items, setItems] = useState<ReturnRequest[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const loadId = useRef(0);

  const load = useCallback(async () => {
    const request = ++loadId.current;
    setLoading(true);
    setError('');
    try {
      const next = await returns.list(tab);
      if (request === loadId.current) setItems(next);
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

  const visible = (items ?? []).filter((row) => slipMatchesQuery(row, query));

  return (
    <View className="flex-1">
      <View className="gap-3 pb-1 pt-4">
        <ScrollTabs value={tab} options={TABS} onChange={(value) => { setTab(value); setItems(null); }} />
        <View className="px-4">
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
