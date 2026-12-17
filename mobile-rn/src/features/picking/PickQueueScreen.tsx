import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, View } from 'react-native';
import { router, useFocusEffect, useNavigation } from 'expo-router';
import { Check, ChevronRight, MonitorSmartphone, PackageCheck, Search } from 'lucide-react-native';
import { Alert } from '@/components/ui/Alert';
import { Badge, ExpressBadge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Segmented } from '@/components/ui/Segmented';
import { Text } from '@/components/ui/Text';
import { ScanCamera } from '@/components/ScanCamera';
import { useAuth } from '@/features/auth/auth-store';
import { scanTokenFromLink } from '@/features/handoff/handoff-model';
import { cn } from '@/lib/cn';
import { errorMessage } from '@/lib/errors';
import { platformName } from '@/lib/platforms';
import { useTheme } from '@/theme/theme';
import type { LocalPick } from './pick-outbox';
import { deadlineLabel, groupBucket, groupStatusLabels, groupStatusTones, matchesGroup, sortGroups, type PickGroup } from './picking-model';
import { picking, pickingOwner } from './picking-repository';

const tabs = [
  { value: 'work', label: 'Cần lấy' },
  { value: 'review', label: 'Thiếu hàng' },
  { value: 'done', label: 'Đã xử lý' },
] satisfies { value: ReturnType<typeof groupBucket>; label: string }[];

const EMPTY: Record<ReturnType<typeof groupBucket>, string> = {
  work: 'Chưa có nhóm đơn nào cần lấy. Đơn mới sẽ tự hiện ở đây.',
  review: 'Không có nhóm nào đang thiếu hàng.',
  done: 'Chưa có nhóm nào đã xử lý.',
};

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
  const [now, setNow] = useState(() => Date.now());
  const loadId = useRef(0);
  const navigation = useNavigation();

  // «Còn 25 phút» phải tự chạy khi màn hình để yên.
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);

  useLayoutEffect(() => {
    navigation.setOptions({
      headerRight: () => (
        <Pressable accessibilityRole="button" onPress={() => setPairing(true)} className="h-12 flex-row items-center gap-2 px-4 active:opacity-70">
          <MonitorSmartphone size={20} color={hex['ui-primary']} />
          <Text className="text-base font-medium text-primary">Nối máy tính</Text>
        </Pressable>
      ),
    });
  }, [navigation, hex]);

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
  const rejectedGroups = [...new Set(entries.filter((entry) => entry.error).map((entry) => entry.groupId))];

  const waiting = entries.filter((entry) => !entry.error).length;

  return (
    <View className="flex-1">
      <View className="gap-3 px-4 pb-1 pt-4">
        <Segmented value={tab} options={tabs} onChange={(value) => { setTab(value); setRemote(null); }} />
        <View className="flex-row items-center gap-2">
          <View className="flex-1">
            <Input
              accessibilityLabel="Tìm nhóm đơn hoặc mã đơn sàn"
              placeholder="Mã nhóm hoặc mã đơn"
              value={query}
              maxLength={64}
              autoCorrect={false}
              onChangeText={(text) => { setQuery(text); setRemote(null); }}
              onSubmitEditing={() => void search()}
              returnKeyType="search"
              editable={!searching}
              suffix={searching ? <ActivityIndicator size="small" color={hex['ui-ink-muted']} /> : <Search size={20} color={hex['ui-ink-subtle']} />}
            />
          </View>
          <Pressable
            accessibilityRole="switch"
            accessibilityState={{ checked: mine }}
            onPress={() => { setMine(!mine); setRemote(null); }}
            className={cn('h-12 flex-row items-center gap-1.5 rounded-md border px-3 active:opacity-70', mine ? 'border-primary bg-primary' : 'border-frame bg-surface')}
          >
            {mine ? <Check size={18} color={hex['ui-on-primary']} /> : null}
            <Text className={cn('text-base font-medium', mine ? 'text-on-primary' : 'text-ink')}>Của tôi</Text>
          </Pressable>
        </View>
      </View>
      {pairing ? (
        <ScanCamera
          square
          title="Nối máy tính"
          hint="Trên trang Lấy hàng của máy tính, bấm «Quét bằng điện thoại» rồi đưa QR vào khung."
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
        contentContainerClassName="gap-3 px-4 pb-6 pt-3"
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        data={visible}
        keyExtractor={(item) => item.id}
        refreshing={loading && groups !== null}
        onRefresh={() => void load()}
        ListHeaderComponent={(
          <>
            {cached || error || entries.length > 0 ? (
              <View className="gap-3">
                {cached ? <Alert tone="warning">Mất mạng. Đang xem danh sách đã lưu trên máy.</Alert> : null}
                {error ? <Alert tone="danger">{error}</Alert> : null}
                {waiting > 0 ? (
                  <View className="flex-row items-center gap-3">
                    <Text className="min-w-0 flex-1 text-base font-medium">{waiting} lượt quét chờ gửi</Text>
                    <Button size="md" variant="secondary" loading={syncing} onPress={() => void sync()}>Gửi ngay</Button>
                  </View>
                ) : null}
                {rejectedGroups.map((id) => (
                  <View key={id} className="flex-row items-center gap-3">
                    <Text className="min-w-0 flex-1 text-base font-medium text-danger">
                      Có lượt quét lỗi ở {groups?.find((group) => group.id === id)?.code ?? id.slice(-10)}
                    </Text>
                    <Button size="md" variant="secondary" onPress={() => openGroup(id)}>Mở</Button>
                  </View>
                ))}
              </View>
            ) : null}
          </>
        )}
        ListEmptyComponent={loading ? <QueueSkeleton /> : (
          <View className="items-center gap-3 px-8 py-14">
            <PackageCheck size={40} color={hex['ui-ink-tertiary']} strokeWidth={1.75} />
            <Text className="text-center text-base text-ink-muted">
              {error ? 'Kéo xuống để tải lại.' : query.trim() ? 'Không thấy nhóm này trong danh sách.' : EMPTY[tab]}
            </Text>
            {query.trim().length >= 4 && !remote ? (
              <Button size="md" variant="secondary" loading={searching} onPress={() => void search()}>Tìm trong mọi nhóm đơn</Button>
            ) : null}
          </View>
        )}
        renderItem={({ item }) => <GroupRow group={item} now={now} mine={item.assignedTo === owner} />}
      />
    </View>
  );
}

function GroupRow({ group, now, mine }: { group: PickGroup; now: number; mine: boolean }): React.JSX.Element {
  const { hex } = useTheme();
  const due = groupBucket(group) === 'work' ? deadlineLabel(group.deadline, now) : null;
  const late = group.overdue || due?.late === true;
  return (
    <Pressable accessibilityRole="button" onPress={() => openGroup(group.id)} className="active:opacity-70">
      <Card className="flex-row items-center gap-3 p-4">
        <View className="min-w-0 flex-1 gap-2">
          <View className="flex-row flex-wrap items-center gap-2">
            <Text className="font-mono text-base">{group.code}</Text>
            {group.express ? <ExpressBadge /> : null}
          </View>
          <Text className="text-ink-muted">
            {[platformName(group.platform), `${group.orderCount} đơn`, mine ? 'Bạn đang giữ' : ''].filter(Boolean).join(' · ')}
          </Text>
          <View className="flex-row flex-wrap gap-2">
            <Badge tone={groupStatusTones[group.status]}>{groupStatusLabels[group.status] ?? 'Khác'}</Badge>
            {late || due ? <Badge tone={late ? 'danger' : group.express ? 'warning' : 'default'}>{due?.text ?? 'Quá hạn đóng gói'}</Badge> : null}
          </View>
        </View>
        <ChevronRight size={20} color={hex['ui-ink-subtle']} />
      </Card>
    </Pressable>
  );
}

function QueueSkeleton(): React.JSX.Element {
  return (
    <View accessibilityLabel="Đang tải danh sách lấy hàng" className="gap-3">
      {[0, 1, 2, 3].map((row) => (
        <Card key={row} className="h-[108px] justify-center gap-3 p-4">
          <View className="h-4 w-40 rounded-sm bg-surface-3" />
          <View className="h-3.5 w-56 rounded-sm bg-surface-alt" />
        </Card>
      ))}
    </View>
  );
}
