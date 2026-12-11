import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { ChevronRight } from 'lucide-react-native';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Segmented } from '@/components/ui/Segmented';
import { Text } from '@/components/ui/Text';
import { ScanCamera } from '@/components/ScanCamera';
import { useAuth } from '@/features/auth/auth-store';
import { scanTokenFromLink } from '@/features/handoff/handoff-model';
import { errorMessage } from '@/lib/errors';
import { useTheme } from '@/theme/theme';
import type { LocalPick } from './pick-outbox';
import { groupBucket, groupStatusLabels, matchesGroup, sortGroups, type PickGroup } from './picking-model';
import { picking, pickingOwner } from './picking-repository';

const tabs = [
  { value: 'work', label: 'Cần lấy' },
  { value: 'review', label: 'Thiếu hàng' },
  { value: 'done', label: 'Đã xử lý' },
] satisfies { value: ReturnType<typeof groupBucket>; label: string }[];

const openGroup = (groupId: string) => router.push({ pathname: '/pick-group/[groupId]', params: { groupId } });

export function PickQueueScreen() {
  const owner = useAuth(pickingOwner);
  if (!owner) return <Alert tone="danger" className="m-4">Bạn chưa có quyền lấy hàng.</Alert>;
  return <PickQueue key={owner} owner={owner} />;
}

function PickQueue({ owner }: { owner: string }) {
  const { hex } = useTheme();
  const [groups, setGroups] = useState<PickGroup[] | null>(null);
  const [entries, setEntries] = useState<LocalPick[]>([]);
  const [cached, setCached] = useState(false);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [remote, setRemote] = useState<{ query: string; groups: PickGroup[] } | null>(null);
  const [tab, setTab] = useState<ReturnType<typeof groupBucket>>('work');
  const [mine, setMine] = useState(false);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [searching, setSearching] = useState(false);
  const [pairing, setPairing] = useState(false);
  const loadId = useRef(0);

  const load = useCallback(async () => {
    const request = ++loadId.current;
    setLoading(true);
    setError('');
    const [saved, result] = await Promise.allSettled([picking.entries(owner), picking.groups(owner, tab)]);
    if (request !== loadId.current) return;
    if (saved.status === 'fulfilled') setEntries(saved.value);
    if (result.status === 'fulfilled') {
      setGroups(sortGroups(result.value.data));
      setCached(result.value.cached);
    } else {
      setGroups(null);
      setError(errorMessage(result.reason));
    }
    if (saved.status === 'rejected') setError('Không đọc được hàng đợi đã lưu trên máy.');
    setLoading(false);
  }, [owner, tab]);

  useFocusEffect(useCallback(() => {
    void load();
    return () => { loadId.current++; };
  }, [load]));

  async function sync() {
    setSyncing(true);
    setError('');
    try {
      const result = await picking.sync(owner);
      setEntries(await picking.entries(owner));
      if (result.waiting) setError('Còn lượt quét đang chờ gửi. Thử đồng bộ khi mạng ổn định.');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSyncing(false);
    }
  }

  async function search() {
    const term = query.trim();
    if (term.length < 4) return;
    setSearching(true);
    setError('');
    try {
      setRemote({ query: term, groups: sortGroups(await picking.search(owner, term)) });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSearching(false);
    }
  }

  const visible = remote?.query === query.trim()
    ? remote.groups
    : (groups ?? []).filter((group) => groupBucket(group) === tab && (!mine || group.assignedTo === owner)
      && matchesGroup(group, query));
  const pendingGroups = [...new Set(entries.map((entry) => entry.groupId))];

  return (
    <View className="flex-1">
      <View className="gap-2 px-4 pb-2 pt-4">
        <Segmented value={tab} options={tabs} onChange={(value) => { setTab(value); setRemote(null); }} />
        <Input
          accessibilityLabel="Tìm nhóm đơn hoặc mã đơn sàn"
          placeholder="Mã nhóm hoặc mã đơn sàn"
          value={query}
          maxLength={64}
          onChangeText={(text) => { setQuery(text); setRemote(null); }}
          onSubmitEditing={() => void search()}
          returnKeyType="search"
          editable={!searching}
        />
        <View className="flex-row flex-wrap gap-2">
          <Button size="sm" variant="secondary" accessibilityState={{ selected: mine }}
            onPress={() => { setMine(!mine); setRemote(null); }}>
            {mine ? 'Của tôi ✓' : 'Của tôi'}
          </Button>
          <Button size="sm" variant="secondary" disabled={query.trim().length < 4}
            loading={searching} onPress={() => void search()}>Tìm trên máy chủ</Button>
          <Button size="sm" variant="secondary" onPress={() => setPairing(true)}>Nối máy tính</Button>
        </View>
      </View>
      {pairing ? (
        <ScanCamera
          title="Quét QR «Quét bằng điện thoại» trên máy tính"
          onClose={() => setPairing(false)}
          onScan={(value) => {
            setPairing(false);
            const token = scanTokenFromLink(value);
            if (token) router.push({ pathname: '/quet-ma/[token]', params: { token } });
            else setError('Đây không phải QR nối máy quét. Trên trang Lấy hàng của máy tính, bấm «Quét bằng điện thoại» rồi quét QR hiện ra.');
          }}
        />
      ) : null}
      <FlatList
        keyboardShouldPersistTaps="handled"
        contentContainerClassName="gap-3 px-4 pb-6"
        data={visible}
        keyExtractor={(item) => item.id}
        refreshing={loading && groups !== null}
        onRefresh={() => void load()}
        ListHeaderComponent={(
          <View className="gap-2">
            {cached ? <Alert tone="warning">Đang xem danh sách đã lưu trên máy.</Alert> : null}
            {error ? <Alert tone="danger">{error}</Alert> : null}
            {entries.length > 0 ? (
              <Card padded className="gap-2">
                <Text className="font-semibold">{entries.filter((entry) => !entry.error).length} lượt quét chờ gửi</Text>
                {entries.some((entry) => entry.error) ? <Text className="text-danger">Có lượt quét cần kiểm tra.</Text> : null}
                {pendingGroups.map((id) => (
                  <Button key={id} size="sm" variant="secondary" onPress={() => openGroup(id)}>
                    {`Mở nhóm ${groups?.find((group) => group.id === id)?.code ?? id.slice(-10)}`}
                  </Button>
                ))}
                {entries.some((entry) => !entry.error) ? (
                  <Button size="sm" loading={syncing} onPress={() => void sync()}>Đồng bộ lượt quét</Button>
                ) : null}
              </Card>
            ) : null}
          </View>
        )}
        ListEmptyComponent={loading
          ? <ActivityIndicator color={hex['ui-primary']} />
          : <Text className="py-8 text-center text-ink-muted">{error ? 'Kéo xuống để thử tải lại.' : 'Không có nhóm phù hợp.'}</Text>}
        renderItem={({ item }) => (
          <Pressable accessibilityRole="button" onPress={() => openGroup(item.id)}>
            <Card padded className="flex-row items-center gap-3">
              <View className="min-w-0 flex-1 gap-1">
                <Text className="font-semibold">{item.code}</Text>
                <Text className="text-ink-muted">{item.platform.toUpperCase()} · {item.orderCount} đơn · {groupStatusLabels[item.status] ?? 'Khác'}</Text>
                {item.express || item.overdue ? (
                  <Text className={item.overdue ? 'text-danger' : 'text-warning'}>
                    {[item.express ? 'Hỏa tốc' : '', item.overdue ? 'Quá hạn' : ''].filter(Boolean).join(' · ')}
                  </Text>
                ) : null}
              </View>
              <ChevronRight size={18} color={hex['ui-ink-muted']} />
            </Card>
          </Pressable>
        )}
      />
    </View>
  );
}
