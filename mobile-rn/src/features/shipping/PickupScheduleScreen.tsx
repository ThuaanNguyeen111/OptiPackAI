import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { Check, ChevronLeft, ChevronRight, ScanLine, X } from 'lucide-react-native';
import { Alert } from '@/components/ui/Alert';
import { Badge, ExpressBadge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Sheet } from '@/components/ui/Sheet';
import { Text } from '@/components/ui/Text';
import { useAuth } from '@/features/auth/auth-store';
import { errorMessage } from '@/lib/errors';
import { cn } from '@/lib/cn';
import { formatKg } from '@/lib/format';
import { useTheme } from '@/theme/theme';
import {
  MISSING_REASON_LABELS,
  addDays,
  codeMatches,
  columnTotals,
  countdownLabel,
  expressEntries,
  expressTone,
  hasWaiting,
  inExpressLane,
  isLate,
  parcelNote,
  rowCodes,
  scheduleColumns,
  searchKey,
  shiftHours,
  shiftLabel,
  vnDate,
  type HandoverMissingReason,
  type PickupSchedule,
  type ScheduleRow,
  type UnbookedRow,
} from '@optipack/ops-core/pickup-schedule';
import { canHandOver, refOf, type ScannedParcel } from './handover-model';
import { HandoverScanner } from './HandoverScanner';
import { shipping } from './shipping-repository';

const RELOAD_MS = 60_000;
const TICK_MS = 30_000;
const REASONS = Object.keys(MISSING_REASON_LABELS) as HandoverMissingReason[];

/** AOFP-771 — lịch bàn giao kiện cho hãng theo ngày. Điều phối quét kiện để bàn giao; Nhân viên kho chỉ xem. */
export function PickupScheduleScreen(): React.JSX.Element {
  const { hex } = useTheme();
  const canEdit = useAuth((s) => canHandOver(s.user?.role));
  const [now, setNow] = useState(() => Date.now());
  const [date, setDate] = useState(() => vnDate(Date.now()));
  const [schedule, setSchedule] = useState<PickupSchedule | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState('');
  const [scanning, setScanning] = useState(false);
  const [missing, setMissing] = useState<ScannedParcel | null>(null);
  // Phản hồi về trễ của ngày cũ không được ghi đè lịch đang xem.
  const loadId = useRef(0);

  const load = useCallback(async () => {
    const request = ++loadId.current;
    setLoading(true);
    try {
      const next = await shipping.schedule(date);
      if (request !== loadId.current) return;
      setSchedule(next);
      setError('');
    } catch (err) {
      if (request === loadId.current) setError(errorMessage(err));
    } finally {
      if (request === loadId.current) setLoading(false);
    }
  }, [date]);

  useFocusEffect(useCallback(() => {
    void load();
    const reload = setInterval(() => void load(), RELOAD_MS);
    return () => {
      loadId.current++;
      clearInterval(reload);
    };
  }, [load]));

  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(tick);
  }, []);

  const today = vnDate(now);
  const view = schedule?.date === date ? schedule : null;
  const rows = view?.rows ?? [];
  const key = searchKey(query);
  const matches = (row: ScheduleRow) => codeMatches(key, rowCodes(row));
  const late = rows.filter((row) => !inExpressLane(row) && isLate(row, now) && matches(row));
  const express = (view ? expressEntries(view) : []).filter((entry) => (entry.row ? matches(entry.row) : codeMatches(key, [entry.groupCode])));
  // Dựng cột từ mọi vận đơn rồi mới lọc: tổng kiện của ca không đổi khi đang tìm.
  const columns = scheduleColumns(rows, [], now)
    .map((column) => ({ ...column, total: columnTotals(column.rows), rows: column.rows.filter(matches) }))
    .filter((column) => column.rows.length > 0);
  // Đơn hỏa tốc chưa có vận đơn đã nằm ở mục Hỏa tốc.
  const unbooked = (view?.unbooked ?? []).filter((group) => !(group.express && group.handoverDeadline) && codeMatches(key, [group.groupCode]));
  const waiting = rows.flatMap((row) => row.parcels).filter((parcel) => parcel.waiting).length;
  const empty = view !== null && late.length + express.length + columns.length + unbooked.length === 0;

  const pickDate = (next: string) => {
    setNotice('');
    setError('');
    setDate(next);
  };

  const card = (row: ScheduleRow, badge?: ReactNode) => (
    <RowCard key={row.shipmentId} row={row} badge={badge} canEdit={canEdit} onMissing={(parcel) => setMissing({ row, parcel })} />
  );

  return (
    <View className="flex-1">
      <ScrollView
        contentContainerClassName="gap-4 p-4 pb-10"
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={loading && view !== null} onRefresh={() => void load()} colors={[hex['ui-primary']]} tintColor={hex['ui-primary']} />}
      >
        <View className="flex-row items-center gap-2">
          <DayButton label="Ngày trước" onPress={() => pickDate(addDays(date, -1))}><ChevronLeft size={22} color={hex['ui-ink']} /></DayButton>
          <View className="min-w-0 flex-1 items-center">
            <Text accessibilityRole="header" className="text-lg font-semibold tabular-nums">{date === today ? 'Hôm nay' : `Ngày ${date.slice(8)}/${date.slice(5, 7)}`}</Text>
            {view ? <Text className="text-ink-muted">{waiting > 0 ? `${waiting} kiện chờ bàn giao` : 'Không có kiện chờ bàn giao'}</Text> : null}
          </View>
          <DayButton label="Ngày sau" onPress={() => pickDate(addDays(date, 1))}><ChevronRight size={22} color={hex['ui-ink']} /></DayButton>
        </View>
        {date !== today ? <Button variant="ghost" size="sm" onPress={() => pickDate(today)}>Về hôm nay</Button> : null}

        {error ? <Alert tone="danger">{error}</Alert> : null}
        {notice ? <Alert tone="success">{notice}</Alert> : null}
        {view === null ? (
          error ? <Button variant="secondary" onPress={() => void load()}>Thử lại</Button> : <ActivityIndicator color={hex['ui-primary']} className="py-10" />
        ) : (
          <>
            <Input
              accessibilityLabel="Tìm trong lịch"
              placeholder="Tìm mã vận đơn, mã nhóm, mã hãng"
              value={query}
              onChangeText={setQuery}
              autoCapitalize="characters"
              autoCorrect={false}
              suffix={query ? (
                <Pressable accessibilityRole="button" accessibilityLabel="Xóa ô tìm" hitSlop={8} onPress={() => setQuery('')} className="px-3">
                  <X size={18} color={hex['ui-ink-muted']} />
                </Pressable>
              ) : null}
            />
            {empty ? (
              <Text className="py-6 text-center text-ink-muted">
                {key ? `Không thấy «${query.trim()}» trong lịch ngày này.` : 'Không có vận đơn nào cần bàn giao trong ngày này.'}
              </Text>
            ) : null}

            {late.length > 0 ? (
              <Section title="Quá ca lấy" note={canEdit ? 'Hãng chưa tới lấy. Mở vận đơn để kiểm tra với hãng và đổi ca.' : 'Hãng chưa tới lấy.'}>
                {late.map((row) => card(row, <Badge tone="danger">{row.pickupShift ? shiftLabel(row.pickupShift) : 'Hẹn ngày trước'}</Badge>))}
              </Section>
            ) : null}

            {express.length > 0 ? (
              <Section title="Hỏa tốc">
                {express.map((entry) => {
                  const tone = expressTone(entry.deadline, entry.etaTo, now, view.expressWarnMinutes);
                  const badge = (
                    <View className="flex-row flex-wrap gap-2">
                      <ExpressBadge />
                      <Badge tone={tone === 'ok' ? 'default' : tone}>{countdownLabel(entry.deadline, now, true)}</Badge>
                    </View>
                  );
                  if (entry.row) return card(entry.row, badge);
                  return entry.unbooked ? <UnbookedCard key={entry.key} group={entry.unbooked} badge={badge} canEdit={canEdit} /> : null;
                })}
              </Section>
            ) : null}

            {columns.map((column) => (
              <Section
                key={column.key}
                title={`${column.carrierName} · ${column.shift ? shiftHours(column.shift) : 'Không theo ca'}`}
                note={`${column.total.parcels} kiện · ${formatKg(column.total.weightG)}`}
              >
                {column.rows.map((row) => card(row))}
              </Section>
            ))}

            {unbooked.length > 0 ? (
              <Section title="Chưa có vận đơn" note="Đã đóng gói xong, chưa hẹn hãng.">
                {unbooked.map((group) => <UnbookedCard key={group.orderGroupId} group={group} canEdit={canEdit} />)}
              </Section>
            ) : null}
          </>
        )}
      </ScrollView>

      {canEdit && view !== null && rows.some(hasWaiting) ? (
        <View className="border-t border-line bg-surface p-4">
          <Button icon={<ScanLine size={20} color={hex['ui-on-primary']} />} onPress={() => { setNotice(''); setScanning(true); }}>Quét kiện để bàn giao</Button>
        </View>
      ) : null}

      {scanning ? (
        <HandoverScanner
          rows={rows}
          reload={load}
          onClose={() => setScanning(false)}
          onDone={(count) => { setScanning(false); setNotice(`Đã bàn giao ${count} kiện.`); void load(); }}
        />
      ) : null}
      {missing ? (
        <MissingSheet
          item={missing}
          onClose={() => setMissing(null)}
          onDone={() => { setNotice(`Đã ghi kiện ${missing.parcel.parcelNo} của ${missing.row.shipmentCode} là thiếu.`); setMissing(null); void load(); }}
        />
      ) : null}
    </View>
  );
}

function DayButton({ label, onPress, children }: { label: string; onPress: () => void; children: ReactNode }): React.JSX.Element {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} className="size-12 items-center justify-center rounded-md border border-frame bg-surface active:opacity-70">
      {children}
    </Pressable>
  );
}

function Section({ title, note, children }: { title: string; note?: string; children: ReactNode }): React.JSX.Element {
  return (
    <View className="gap-2">
      <View>
        <Text accessibilityRole="header" className="text-base font-semibold">{title}</Text>
        {note ? <Text className="text-ink-muted tabular-nums">{note}</Text> : null}
      </View>
      {children}
    </View>
  );
}

/** Một vận đơn: chạm đầu thẻ mở chi tiết (đổi ca ở đó); chạm kiện còn chờ để ghi thiếu. */
function RowCard({ row, badge, canEdit, onMissing }: {
  row: ScheduleRow; badge?: ReactNode; canEdit: boolean; onMissing: (parcel: ScannedParcel['parcel']) => void;
}): React.JSX.Element {
  const { hex } = useTheme();
  return (
    <Card className="overflow-hidden">
      <Pressable
        accessibilityRole={canEdit ? 'button' : undefined}
        accessibilityLabel={canEdit ? `Mở vận đơn ${row.shipmentCode}` : undefined}
        disabled={!canEdit}
        onPress={() => router.push({ pathname: '/shipment/[id]', params: { id: row.shipmentId } })}
        className="flex-row items-center gap-3 p-3 active:bg-surface-alt"
      >
        <View className="min-w-0 flex-1 gap-1">
          {badge}
          <Text numberOfLines={1} className="font-mono">{row.shipmentCode}</Text>
          <Text numberOfLines={1} className="text-sm text-ink-muted">{row.groupCode}</Text>
        </View>
        {canEdit ? <ChevronRight size={20} color={hex['ui-ink-subtle']} /> : null}
      </Pressable>
      {row.parcels.map((parcel) => (
        <View key={parcel.parcelNo} className="min-h-12 flex-row items-center gap-3 border-t border-line pl-3">
          <View className="min-w-0 flex-1 py-2">
            <Text numberOfLines={1} className="font-mono text-sm">{parcel.carrierOrderCode ?? '—'}</Text>
            <Text className="text-sm text-ink-muted">
              {`Kiện ${parcel.parcelNo}`}{parcel.weightG ? ` · ${formatKg(parcel.weightG)}` : ''}
            </Text>
            <Text className={cn('text-sm', parcel.missingReason && parcel.waiting ? 'font-medium text-danger' : 'text-ink-muted')}>{parcelNote(parcel, true)}</Text>
          </View>
          {parcel.carrierOrderCode && !parcel.atShop ? <Check size={18} color={hex['ui-success']} style={{ marginRight: 12 }} /> : null}
          {parcel.waiting && canEdit ? (
            <Pressable accessibilityRole="button" accessibilityLabel={`Ghi thiếu kiện ${parcel.parcelNo} của ${row.shipmentCode}`} onPress={() => onMissing(parcel)} className="h-12 justify-center px-3 active:opacity-70">
              <Text className="font-medium text-primary">Ghi thiếu</Text>
            </Pressable>
          ) : null}
        </View>
      ))}
    </Card>
  );
}

function UnbookedCard({ group, badge, canEdit }: { group: UnbookedRow; badge?: ReactNode; canEdit: boolean }): React.JSX.Element {
  const { hex } = useTheme();
  return (
    <Card className="overflow-hidden">
      <Pressable
        accessibilityRole={canEdit ? 'button' : undefined}
        accessibilityLabel={canEdit ? `Tạo vận đơn cho nhóm ${group.groupCode}` : undefined}
        disabled={!canEdit}
        onPress={() => router.push({ pathname: '/shipment-new/[groupId]', params: { groupId: group.orderGroupId } })}
        className="flex-row items-center gap-3 p-3 active:bg-surface-alt"
      >
        <View className="min-w-0 flex-1 gap-1">
          {badge}
          <Text numberOfLines={1} className="font-mono">{group.groupCode}</Text>
          <Text className="text-sm text-ink-muted">{group.parcelCount} kiện · {formatKg(group.weightG)} · chưa có vận đơn</Text>
        </View>
        {canEdit ? <ChevronRight size={20} color={hex['ui-ink-subtle']} /> : null}
      </Pressable>
    </Card>
  );
}

function MissingSheet({ item, onClose, onDone }: { item: ScannedParcel; onClose: () => void; onDone: () => void }): React.JSX.Element {
  const [busy, setBusy] = useState<HandoverMissingReason | null>(null);
  const [error, setError] = useState('');
  const submit = async (reason: HandoverMissingReason) => {
    setBusy(reason);
    setError('');
    try {
      await shipping.handOver([], [{ ...refOf(item), reason }]);
      onDone();
    } catch (err) {
      setError(errorMessage(err));
      setBusy(null);
    }
  };
  return (
    <Sheet title={`Kiện ${item.parcel.parcelNo} chưa bàn giao được`} error={error} onClose={onClose}>
      <Text className="font-mono">{item.parcel.carrierOrderCode}</Text>
      <Text className="text-ink-muted">Chọn lý do. Kiện vẫn chờ bàn giao, quét được sau.</Text>
      {REASONS.map((reason) => {
        const label = MISSING_REASON_LABELS[reason].vi;
        return (
          <Button key={reason} variant="secondary" loading={busy === reason} disabled={busy !== null} onPress={() => void submit(reason)}>
            {label.charAt(0).toUpperCase() + label.slice(1)}
          </Button>
        );
      })}
    </Sheet>
  );
}
