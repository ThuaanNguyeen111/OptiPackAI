import { useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, useWindowDimensions, View } from 'react-native';
import { router, Stack } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { FadeIn, FadeInRight, ZoomIn } from 'react-native-reanimated';
import { ArrowLeft, Check, CircleCheck, CloudOff, PackageX, X } from 'lucide-react-native';
import { CameraButton, ScannerView } from '@/components/ScannerView';
import { Alert } from '@/components/ui/Alert';
import { Badge, ExpressBadge, LocationBadge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Sheet } from '@/components/ui/Sheet';
import { Stepper } from '@/components/ui/Stepper';
import { Text } from '@/components/ui/Text';
import { UserRole } from '@/features/auth/auth-models';
import { useAuth } from '@/features/auth/auth-store';
import { useHideNavBar } from '@/features/home/AppNavBar';
import { cn } from '@/lib/cn';
import { platformName } from '@/lib/platforms';
import { useTheme } from '@/theme/theme';
import { groupBucket, groupStatusLabels, groupStatusTones, pickPlanText, remaining, type PickLine } from './picking-model';
import { usePickSession, type JustPicked, type PickSession, type ScanFeedback } from './use-pick-session';

const FEEDBACK_BOX = { success: 'bg-success', danger: 'bg-danger', info: 'bg-info' } as const;

/** Dải kết quả đè mép dưới camera: mắt đang nhìn camera thì thấy ngay đúng hay sai, và mã vừa đọc.
 * `fadeAfterMs`: kết quả tự lui về lời nhắc, để lần quét sau không lẫn với tin cũ. */
export function ScanBand({ feedback, hint, fadeAfterMs }: {
  feedback: Pick<ScanFeedback, 'tone' | 'text'> & Partial<Pick<ScanFeedback, 'id' | 'title' | 'code'>> | null;
  hint: string;
  fadeAfterMs?: number;
}): React.JSX.Element {
  const { hex } = useTheme();
  const key = feedback ? feedback.id ?? feedback.text : null;
  const [gone, setGone] = useState<typeof key>(null);
  useEffect(() => {
    if (!fadeAfterMs || key === null) return;
    const timer = setTimeout(() => setGone(key), fadeAfterMs);
    return () => clearTimeout(timer);
  }, [key, fadeAfterMs]);
  const shown = feedback && gone !== key ? feedback : null;
  const Mark = shown?.tone === 'success' ? Check : shown?.tone === 'danger' ? X : null;
  return (
    <View accessibilityLiveRegion="assertive">
      {shown ? (
        <Animated.View key={key} entering={FadeIn.duration(150)}>
          <View className={cn('min-h-14 flex-row items-center gap-3 px-4 py-3', FEEDBACK_BOX[shown.tone], !shown.title && 'justify-center')}>
            {Mark ? (
              <Animated.View entering={ZoomIn.springify().damping(12).stiffness(260)}>
                <View className="size-9 items-center justify-center rounded-full bg-surface">
                  <Mark size={22} strokeWidth={3.25} color={hex[shown.tone === 'success' ? 'ui-success' : 'ui-danger']} />
                </View>
              </Animated.View>
            ) : null}
            {shown.title ? (
              <View className="min-w-0 flex-1 gap-0.5">
                <View className="flex-row items-baseline gap-2">
                  <Text className="text-lg font-bold text-surface">{shown.title}</Text>
                  {shown.code ? <Text numberOfLines={1} className="min-w-0 shrink font-mono text-base text-surface">{shown.code}</Text> : null}
                </View>
                <Text className="text-surface">{shown.text}</Text>
              </View>
            ) : (
              <Text className="min-w-0 shrink text-center text-base font-semibold text-surface">{shown.text}</Text>
            )}
          </View>
        </Animated.View>
      ) : (
        <View className="min-h-14 justify-center bg-black/60 px-4 py-3">
          <Text className="text-center text-base text-white">{hint}</Text>
        </View>
      )}
    </View>
  );
}

/** Đọc được một mã thì camera nghỉ chừng này: đủ để nhìn kết quả rồi mới đưa nhãn kế. */
const SCAN_REST_MS = 1500;
/** Kết quả quét ở dải dưới camera, rồi lui về lời nhắc. */
const FEEDBACK_SHOW_MS = 3000;

const binOf = (line: PickLine) => line.bins.find((bin) => bin.primary)?.code ?? null;

export function PickGroupScreen({ owner, groupId }: { owner: string; groupId: string }): React.JSX.Element {
  const session = usePickSession(owner, groupId);
  const { group, lines, active, canScan, detail, error, busy } = session;
  const { hex } = useTheme();
  const insets = useSafeAreaInsets();
  const isAdmin = useAuth((state) => state.user?.role === UserRole.ADMIN);
  const unassigned = Boolean(group && groupBucket(group) === 'work' && !group.assignedTo);

  // Món cuối vừa quét trúng: vẫn ở màn quét cho hết lúc hiện dấu tích rồi mới sang màn «Đã lấy đủ».
  const scanLine = active ?? (session.justPicked ? lines.find((line) => line.sku === session.justPicked?.sku) : undefined);
  if (canScan && scanLine) return <ScanMode session={session} active={scanLine} unassigned={unassigned} isAdmin={isAdmin} />;

  const total = lines.reduce((sum, line) => sum + line.quantity, 0);
  const allPicked = canScan && !active;
  const action = allPicked
    ? { label: 'Hoàn tất lấy hàng', onPress: session.finish }
    : unassigned
      ? { label: isAdmin ? 'Tự động phân công' : 'Nhận việc', onPress: session.assign }
      : group?.status === 'awaiting_packaging' && group.orderCount > 0
        ? { label: 'Bắt đầu lấy hàng', onPress: session.start }
        : null;
  const closed = Boolean(group && groupBucket(group) !== 'work');

  return (
    <View className="flex-1">
      <Stack.Screen options={{ headerShown: true, title: group?.code ?? 'Lượt lấy hàng' }} />
      <ScrollView
        contentContainerClassName="gap-4 pb-8 pt-4"
        refreshControl={<RefreshControl refreshing={busy && detail !== null} onRefresh={() => void session.refresh()} />}
      >
        <View className="gap-3 px-4">
          <SessionAlerts session={session} />
          {!detail && !error ? <ActivityIndicator color={hex['ui-primary']} accessibilityLabel="Đang tải lượt lấy hàng" /> : null}
          {!detail && error ? <Button variant="secondary" onPress={() => void session.refresh()}>Tải lại</Button> : null}
          {group ? (
            allPicked ? (
              <Outcome Icon={CircleCheck} title={`Đã lấy đủ ${total} món`} text="Kiểm lại hàng trong khay rồi hoàn tất để chuyển sang đóng gói." />
            ) : groupBucket(group) === 'review' ? (
              <Outcome warning Icon={PackageX} title="Đang chờ xử lý thiếu hàng" text="Bộ phận đóng gói sẽ quyết định giao thiếu hay chờ đủ hàng." />
            ) : groupBucket(group) === 'done' ? (
              <Outcome Icon={CircleCheck} title={groupStatusLabels[group.status] ?? 'Đã xử lý'} text="Lượt lấy này đã xong." />
            ) : (
              <Card className="gap-2 p-4">
                <View className="flex-row flex-wrap items-center gap-2">
                  <Badge tone={groupStatusTones[group.status]}>{groupStatusLabels[group.status] ?? 'Khác'}</Badge>
                  {group.express ? <ExpressBadge /> : null}
                </View>
                <Text className="text-base">
                  {[platformName(group.platform), `${group.orderCount} đơn`, total > 0 ? `${total} món ở ${lines.length} vị trí` : ''].filter(Boolean).join(' · ')}
                </Text>
              </Card>
            )
          ) : null}
          {group?.status === 'picking' && group.round === null ? (
            <Alert tone="warning">Máy chủ chưa cung cấp số lượt lấy hàng. Hãy cập nhật máy chủ trước khi quét.</Alert>
          ) : null}
        </View>
        {lines.length > 0 ? <LineList lines={lines} /> : null}
      </ScrollView>
      {action ? (
        <View className="gap-2 border-t border-frame bg-surface px-4 pt-3" style={{ paddingBottom: insets.bottom + 12 }}>
          {!session.canChangeStatus && !busy ? (
            <Text className="text-center text-ink-muted">Cần có mạng và gửi xong mọi lượt quét.</Text>
          ) : null}
          <Button loading={busy} disabled={!session.canChangeStatus} onPress={() => void action.onPress()}>{action.label}</Button>
        </View>
      ) : closed ? (
        <View className="border-t border-frame bg-surface px-4 pt-3" style={{ paddingBottom: insets.bottom + 12 }}>
          <Button onPress={() => router.dismissTo('/pick')}>Chọn nhóm khác</Button>
        </View>
      ) : null}
    </View>
  );
}

function Outcome({ Icon, title, text, warning = false }: {
  Icon: typeof CircleCheck;
  title: string;
  text: string;
  warning?: boolean;
}): React.JSX.Element {
  const { hex } = useTheme();
  return (
    <View className={cn('gap-1 rounded-lg border-2 p-4', warning ? 'border-warning bg-warning-soft' : 'border-success bg-success-soft')}>
      <View className="flex-row items-center gap-2">
        <Icon size={22} color={hex[warning ? 'ui-warning' : 'ui-success']} />
        <Text accessibilityRole="header" className={cn('min-w-0 flex-1 text-lg font-semibold', warning ? 'text-warning' : 'text-success')}>{title}</Text>
      </View>
      <Text className="text-base">{text}</Text>
    </View>
  );
}

function SessionAlerts({ session }: { session: PickSession }): React.JSX.Element {
  return (
    <>
      {session.error ? <Alert tone="danger">{session.error}</Alert> : null}
      {session.notice ? (
        <View accessibilityLiveRegion="polite">
          <Alert tone="warning" title="Ô không đủ hàng">
            <Text>{session.notice}</Text>
            <Button size="md" variant="secondary" className="mt-2 self-start" onPress={session.dismissNotice}>Đã hiểu</Button>
          </Alert>
        </View>
      ) : null}
      {session.rejected.map((item) => {
        const times = item.entries.length;
        return (
          <View key={item.sku} accessibilityLiveRegion="polite" className="gap-2 rounded-lg bg-danger-soft p-3">
            <Text className="font-semibold">
              {times > 1
                ? `${times} lượt quét ${item.sku} chưa ghi được`
                : `Chưa ghi được ${item.quantity} × ${item.sku}`}
            </Text>
            <Text>{item.message}</Text>
            <Text>Đếm lại hàng trong khay, bỏ {times > 1 ? 'các lượt này' : 'lượt này'} rồi quét lại hoặc báo thiếu.</Text>
            <Button size="md" variant="secondary" loading={session.busy} disabled={session.busy}
              onPress={() => void session.dismiss(item.entries)}>
              {times > 1 ? `Bỏ ${times} lượt` : 'Bỏ lượt này'}
            </Button>
          </View>
        );
      })}
    </>
  );
}

function ScanMode({ session, active, unassigned, isAdmin }: {
  session: PickSession;
  active: PickLine;
  unassigned: boolean;
  isAdmin: boolean;
}): React.JSX.Element {
  const { group, lines, pending, cached, canChangeStatus, justPicked } = session;
  const { hex } = useTheme();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  useHideNavBar();
  // Số lượng người dùng tự chỉnh chỉ thuộc về dòng đó, ở đúng lúc còn từng ấy món.
  const left = remaining(active);
  const [edited, setEdited] = useState<{ sku: string; left: number; value: number } | null>(null);
  const quantity = edited?.sku === active.sku && edited.left === left ? edited.value : left;
  const [typing, setTyping] = useState(false);
  const [missing, setMissing] = useState<PickLine | null>(null);
  // Chạm chọn dòng khác thì bỏ mã đã quét của dòng cũ (như web).
  const staged = session.staged?.sku === active.sku ? session.staged : null;
  const miss = session.miss?.sku === active.sku ? session.miss : null;
  // Vừa đọc được mã: camera nghỉ một nhịp, khung ngắm mang màu kết quả.
  const [resting, setResting] = useState(false);
  useEffect(() => {
    if (!resting) return;
    const timer = setTimeout(() => setResting(false), SCAN_REST_MS);
    return () => clearTimeout(timer);
  }, [resting]);

  const bin = binOf(active);
  const others = active.bins.filter((item) => !item.primary);
  const total = lines.reduce((sum, line) => sum + line.quantity, 0);
  const picked = lines.reduce((sum, line) => sum + line.picked, 0);

  return (
    <View className="flex-1">
      <Stack.Screen options={{ headerShown: false }} />
      <ScannerView
        topInset={insets.top}
        // Nửa trên là camera, nửa dưới là việc cần làm: vừa tầm ngón cái.
        height={Math.round(height * 0.42)}
        left={<CameraButton Icon={ArrowLeft} label="Quay lại" onPress={() => router.back()} />}
        title={(
          <>
            <Text accessibilityRole="header" numberOfLines={1} className="text-base font-semibold text-white">{group?.code}</Text>
            <Text className="text-white">{picked}/{total} món{pending.length > 0 ? (cached ? ` · ${pending.length} lượt chờ gửi` : ' · đang gửi') : ''}</Text>
          </>
        )}
        footer={<ScanBand fadeAfterMs={FEEDBACK_SHOW_MS} feedback={session.feedback} hint={staged
          ? `Khớp ${staged.label} · bấm Xác nhận lấy`
          : bin ? `Quét mã ô ${bin} hoặc SKU` : 'Quét mã ô kệ hoặc SKU'} />}
        paused={typing || missing !== null || justPicked !== null || resting}
        frameTone={resting ? session.feedback?.tone ?? null : null}
        // Quét mã khác thì thay mã đang chờ, như gõ lại ô quét trên web; mã cũ thì bỏ qua.
        onScan={(code) => {
          if (code === staged?.code) return;
          session.check(code, 'barcode');
          setResting(true);
        }}
      />
      <ScrollView contentContainerClassName="gap-5 pt-4" contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}>
        <View className="gap-4 px-4">
          <SessionAlerts session={session} />
          {justPicked ? <PickedCard picked={justPicked} next={session.active} /> : (
            <Animated.View key={active.sku} entering={FadeInRight.duration(240)}>
              <Card className="gap-4 p-4">
                <View className="gap-1.5">
                  <LocationBadge large bin={bin} />
                  <Text accessibilityRole="header" className="font-mono text-lg">{active.sku}</Text>
                  {pickPlanText(active) ? (
                    <Text>
                      <Text className="font-medium">Lấy lần lượt: </Text>
                      <Text className="font-mono">{pickPlanText(active)}</Text>
                    </Text>
                  ) : null}
                  {others.length > 0 ? <Text className="text-ink-muted">Hết hàng thì lấy ở ô phụ {others.map((item) => item.code).join(', ')}</Text> : null}
                  {active.allocations.length > 1 ? (
                    <Text className="text-ink-muted">Chia cho {active.allocations.map((order) => `${order.orderCode} × ${order.quantity}`).join(', ')}</Text>
                  ) : null}
                </View>

                {bin ? (
                  // Khung quét như web: ô mã → khớp → số lượng → «Xác nhận lấy» (khoá tới khi quét đúng).
                  <View className="gap-3 rounded-md border border-line bg-surface-alt p-3.5">
                    <Text className="font-medium">Quét mã kệ/SKU</Text>
                    <View className="flex-row items-center gap-2">
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={staged ? `Mã đã quét ${staged.code}. Chạm để nhập mã khác` : 'Nhập mã ô kệ hoặc SKU'}
                        onPress={() => setTyping(true)}
                        className="min-h-12 min-w-0 flex-1 justify-center rounded-md border border-line-strong bg-surface px-3 active:opacity-70"
                      >
                        <Text numberOfLines={1} className={staged ? 'font-mono text-base font-semibold' : 'text-ink-muted'}>
                          {staged ? staged.code : `Quét hoặc nhập ${bin}`}
                        </Text>
                      </Pressable>
                      {staged ? null : (
                        <Button variant="secondary" size="md" disabled={session.busy}
                          onPress={() => { session.check(active.sku, 'manual'); }}>Nhập SKU</Button>
                      )}
                    </View>
                    {staged ? (
                      <View className="flex-row items-center gap-1.5 self-start rounded-md bg-success-soft px-2.5 py-1.5">
                        <Check size={16} strokeWidth={3} color={hex['ui-success']} />
                        <Text className="font-semibold text-success">Khớp {staged.label}</Text>
                      </View>
                    ) : null}
                    {staged?.otherBin ? (
                      <Text className="font-medium text-warning">Lấy từ ô {staged.otherBin} thay ô chính {bin}.</Text>
                    ) : null}
                    <View className="flex-row flex-wrap items-center justify-between gap-2">
                      <Text className="text-ink-muted">Lấy lần này / còn cần</Text>
                      <Stepper label="số món lấy lần này" value={quantity} max={left} of={left}
                        onChange={(value) => setEdited({ sku: active.sku, left, value })} />
                    </View>
                    <Button disabled={!staged} icon={<CircleCheck size={20} color={hex[staged ? 'ui-on-primary' : 'ui-ink-muted']} />}
                      onPress={() => { session.confirm(quantity); }}>Xác nhận lấy</Button>
                    {staged ? null : miss ? (
                      <View accessibilityLiveRegion="polite" className="flex-row items-start gap-1.5 rounded-md bg-danger-soft px-2.5 py-1.5">
                        <X size={16} strokeWidth={3} color={hex['ui-danger']} style={{ marginTop: 3 }} />
                        <Text className="min-w-0 flex-1 text-danger">
                          <Text className="font-semibold text-danger">{miss.title} </Text>
                          <Text className="font-mono text-danger">{miss.code}</Text>
                          {` · ${miss.text}`}
                        </Text>
                      </View>
                    ) : <Text className="text-ink-muted">Quét đúng mã kệ hoặc SKU.</Text>}
                  </View>
                ) : <Alert tone="warning">Món này chưa được gán ô kệ. Báo Admin gán ô, hoặc báo thiếu.</Alert>}

                <Button variant="secondary" size="md" disabled={session.busy}
                  icon={<PackageX size={20} color={hex['ui-ink']} />} onPress={() => setMissing(active)}>Báo thiếu</Button>
                {unassigned ? (
                  <Button size="md" loading={session.busy} disabled={!canChangeStatus} onPress={() => void session.assign()}>
                    {isAdmin ? 'Tự động phân công' : 'Nhận việc'}
                  </Button>
                ) : null}
              </Card>
            </Animated.View>
          )}
          {cached ? (
            <Pressable accessibilityRole="button" onPress={() => void session.sync()}
              className="min-h-12 flex-row items-center gap-3 rounded-md bg-surface-alt px-3 py-2 active:opacity-70">
              <CloudOff size={20} color={hex['ui-ink-muted']} />
              <Text className="min-w-0 flex-1 text-ink-muted">
                Mất mạng, cứ quét tiếp. {pending.length > 0 ? `${pending.length} lượt đã lưu trên máy, chạm để gửi lại.` : 'Chạm để thử lại.'}
              </Text>
            </Pressable>
          ) : null}
        </View>
        <LineList lines={lines} activeSku={active.sku} onChoose={(line) => session.choose(line.sku)} />
      </ScrollView>

      {typing ? (
        <ManualSheet
          placeholder={bin ?? active.sku}
          onClose={() => setTyping(false)}
          onSubmit={(code) => {
            const failed = session.check(code, 'manual');
            if (!failed) setTyping(false);
            return failed;
          }}
        />
      ) : null}
      {missing ? (
        <MissingSheet line={missing} session={session} onClose={() => setMissing(null)} />
      ) : null}
    </View>
  );
}

/**
 * Quét trúng: dấu tích nở ra trên chính món vừa lấy, kèm món kế tiếp, rồi thẻ món mới trượt vào.
 * Người lấy thấy rõ mình vừa xong món nào trước khi mắt chuyển sang ô kế.
 */
function PickedCard({ picked, next }: { picked: JustPicked; next: PickLine | null }): React.JSX.Element {
  const { hex } = useTheme();
  const nextBin = next ? binOf(next) : null;
  const then = !next
    ? 'Đã lấy đủ cả nhóm'
    : next.sku === picked.sku
      ? `Còn ${remaining(next)} món ${next.sku}`
      : `Tiếp theo: ${nextBin ? `ô ${nextBin} · ` : ''}${next.sku}`;
  return (
    <View
      key={picked.id}
      accessibilityLiveRegion="polite"
      accessibilityLabel={`Đã lấy ${picked.count} ${picked.sku}. ${then}`}
      className="items-center gap-3 rounded-lg border-2 border-success bg-success-soft px-4 py-6"
    >
      <Animated.View entering={ZoomIn.springify().damping(12).stiffness(260)}>
        <View className="size-[72px] items-center justify-center rounded-full bg-success">
          <Check size={44} strokeWidth={3.25} color={hex['ui-surface']} />
        </View>
      </Animated.View>
      <View className="items-center gap-1">
        <Text className="text-center text-xl font-bold text-success">Đã lấy {picked.count} × {picked.sku}</Text>
        {picked.bin ? <Text className="font-mono text-base text-ink-muted">ô {picked.bin}</Text> : null}
      </View>
      <Text className="text-center text-base">{then}</Text>
    </View>
  );
}

/** Danh sách theo lộ trình kệ, như «Danh sách lấy hàng» của web. Chạm một dòng để lấy dòng đó trước. */
function LineList({ lines, activeSku, onChoose }: {
  lines: PickLine[];
  activeSku?: string;
  onChoose?: (line: PickLine) => void;
}): React.JSX.Element {
  return (
    <PickList picked={lines.reduce((sum, line) => sum + line.picked, 0)} total={lines.reduce((sum, line) => sum + line.quantity, 0)}>
      {lines.map((line) => (
        <PickRow
          key={line.sku}
          bin={binOf(line)}
          sku={line.sku}
          done={line.picked}
          total={line.quantity}
          selected={line.sku === activeSku}
          onPress={onChoose && remaining(line) > 0 ? () => onChoose(line) : undefined}
        />
      ))}
    </PickList>
  );
}

export function PickList({ picked, total, children }: { picked: number; total: number; children: ReactNode }): React.JSX.Element {
  return (
    <Card className="mx-4 gap-2 p-4">
      <View className="flex-row items-baseline justify-between gap-3">
        <Text accessibilityRole="header" className="text-base font-bold">Danh sách lấy hàng</Text>
        <Text className="text-ink-muted">{picked}/{total} món</Text>
      </View>
      <View className="mb-1 h-1.5 overflow-hidden rounded-full bg-surface-3">
        <View className="h-full rounded-full bg-success" style={{ width: `${total > 0 ? Math.min(100, (picked / total) * 100) : 0}%` }} />
      </View>
      {children}
    </Card>
  );
}

export function PickRow({ bin, sku, note, done, total, selected = false, onPress }: {
  bin: string | null;
  sku: string;
  note?: string;
  done: number;
  total: number;
  selected?: boolean;
  onPress?: () => void;
}): React.JSX.Element {
  const { hex } = useTheme();
  const full = total > 0 && done >= total;
  return (
    <Pressable
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityState={{ selected, disabled: !onPress }}
      disabled={!onPress}
      onPress={onPress}
      className={cn('min-h-16 flex-row items-center gap-3 rounded-lg border-[1.5px] border-line bg-surface px-3 py-2.5 active:opacity-70',
        full ? 'border-success/40 bg-success-soft' : selected && 'border-primary bg-primary-soft')}
    >
      {full ? (
        <View accessibilityLabel="Đã đủ" className="size-6 items-center justify-center rounded-full bg-success">
          <Check size={14} strokeWidth={3} color={hex['ui-surface']} />
        </View>
      ) : <View className="size-6 rounded-full border-2 border-line-strong" />}
      <View className="min-w-0 flex-1 gap-1">
        <Text numberOfLines={1} className="font-mono">{sku}</Text>
        <LocationBadge bin={bin} />
        {note ? <Text className="text-ink-muted">{note}</Text> : null}
      </View>
      <Text className={cn('font-mono text-base', full && 'text-success')}>{done}/{total}</Text>
    </Pressable>
  );
}

function ManualSheet({ placeholder, onClose, onSubmit }: {
  placeholder: string;
  onClose: () => void;
  /** Trả câu lỗi, rỗng là đã ghi. */
  onSubmit: (code: string) => string;
}): React.JSX.Element {
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const submit = () => setError(onSubmit(code));
  return (
    <Sheet title="Nhập mã ô kệ hoặc SKU" onClose={onClose}>
      <Input
        autoFocus
        accessibilityLabel="Mã ô kệ hoặc SKU"
        placeholder={`Ví dụ ${placeholder}`}
        value={code}
        error={error}
        autoCapitalize="characters"
        autoCorrect={false}
        returnKeyType="done"
        submitBehavior="submit"
        onChangeText={(value) => { setCode(value); setError(''); }}
        onSubmitEditing={() => { if (code.trim()) submit(); }}
      />
      <Button disabled={!code.trim()} onPress={submit}>Đối chiếu mã</Button>
    </Sheet>
  );
}

function MissingSheet({ line, session, onClose }: { line: PickLine; session: PickSession; onClose: () => void }): React.JSX.Element {
  const left = remaining(line);
  const [count, setCount] = useState(left);
  const [note, setNote] = useState('');
  return (
    <Sheet title={`Báo thiếu ${line.sku}`} onClose={onClose}>
      <Text className="text-base text-ink-muted">Nhóm đơn sẽ dừng lấy và chờ quyết định giao thiếu hay chờ đủ hàng.</Text>
      <View className="flex-row items-center justify-between gap-3">
        <Text className="text-base font-medium">Số món thiếu</Text>
        <Stepper label="số món thiếu" value={Math.min(count, left)} max={left} onChange={setCount} />
      </View>
      <Input label="Ghi chú (không bắt buộc)" accessibilityLabel="Ghi chú thiếu hàng" value={note} maxLength={500} onChangeText={setNote} />
      {session.canChangeStatus ? null : <Text className="text-warning">Cần có mạng và gửi xong mọi lượt quét mới báo thiếu được.</Text>}
      <Button loading={session.busy} disabled={!session.canChangeStatus}
        onPress={() => void session.reportMissing(line.sku, Math.min(count, left), note).then(onClose)}>Báo thiếu</Button>
    </Sheet>
  );
}
