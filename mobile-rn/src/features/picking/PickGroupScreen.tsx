import { useCallback, useRef, useState, type ComponentRef } from 'react';
import { ActivityIndicator, ScrollView, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { randomUUID } from 'expo-crypto';
import { ScanCamera } from '@/components/ScanCamera';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Card, CardTitle } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Text } from '@/components/ui/Text';
import { UserRole } from '@/features/auth/auth-models';
import { useAuth } from '@/features/auth/auth-store';
import { ApiError } from '@/lib/api/api-error';
import { errorMessage } from '@/lib/errors';
import { Check, Minus, Plus, ScanLine } from 'lucide-react-native';
import { useTheme } from '@/theme/theme';
import { pendingQuantity, type LocalPick } from './pick-outbox';
import {
  groupBucket, groupStatusLabels, makePickWrite, matchPickScan, pickScanLabel, remaining, resolvePickScan,
  type PickDetail, type PickLine, type ScanMethod,
} from './picking-model';
import { picking } from './picking-repository';

export function PickGroupScreen({ owner, groupId }: { owner: string; groupId: string }) {
  const { hex } = useTheme();
  const isAdmin = useAuth((state) => state.user?.role === UserRole.ADMIN);
  const [detail, setDetail] = useState<PickDetail | null>(null);
  const [cached, setCached] = useState(false);
  const [entries, setEntries] = useState<LocalPick[]>([]);
  const [queueRead, setQueueRead] = useState(false);
  // AOFP-548 — một ô «Quét mã kệ/SKU» cho dòng đang chọn, như web.
  const [code, setCode] = useState('');
  const [chosenSku, setChosenSku] = useState<string | null>(null);
  const [method, setMethod] = useState<ScanMethod>('manual');
  const [quantity, setQuantity] = useState(1);
  const [camera, setCamera] = useState(false);
  const [reportSku, setReportSku] = useState<string | null>(null);
  const [missing, setMissing] = useState('');
  const [note, setNote] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);

  const reload = useCallback(async () => {
    const [saved, result] = await Promise.allSettled([picking.entries(owner), picking.detail(owner, groupId)]);
    setQueueRead(saved.status === 'fulfilled');
    if (saved.status === 'fulfilled') setEntries(saved.value);
    if (result.status === 'rejected') {
      setDetail(null);
      throw result.reason;
    }
    setDetail(result.value.data);
    setCached(result.value.cached);
    if (saved.status === 'rejected') throw saved.reason;
    return { saved: saved.value, cached: result.value.cached };
  }, [groupId, owner]);

  const run = useCallback(async (action: () => Promise<void>) => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await action();
    } catch (err) {
      setError(errorMessage(err));
      if (err instanceof ApiError && err.status === 409) await reload().catch(() => {});
    } finally {
      running.current = false;
      setBusy(false);
    }
  }, [reload]);

  const sync = useCallback(async () => {
    const result = await picking.sync(owner);
    const saved = await picking.entries(owner);
    setEntries(saved);
    if (result.waiting) {
      setCached(true);
      setNotice('Lượt quét đã lưu trên máy. Đồng bộ lại khi có mạng.');
    }
    if (!result.waiting || result.sentGroups.has(groupId)) await reload();
  }, [groupId, owner, reload]);

  useFocusEffect(useCallback(() => {
    void run(async () => {
      const loaded = await reload();
      if (!loaded.cached && loaded.saved.some((entry) => entry.groupId === groupId && !entry.error)) await sync();
    });
  }, [groupId, reload, run, sync]));

  const group = detail?.group;
  const groupEntries = entries.filter((entry) => entry.groupId === groupId);
  const pending = groupEntries.filter((entry) => !entry.error);
  const confirmed = detail?.lines.reduce((count, line) => count + line.picked, 0) ?? 0;
  const required = detail?.lines.reduce((count, line) => count + line.quantity, 0) ?? 0;
  const canScan = queueRead && group?.status === 'picking' && group.orderCount > 0 && group.round !== null
    && Boolean(detail?.warehouseId);
  const canChangeStatus = queueRead && !cached && groupEntries.length === 0;

  const waitingFor = (line: PickLine) => pendingQuantity(entries, groupId, group?.round ?? null, line.sku);
  // Dòng đang chọn: người dùng chọn, hoặc dòng đầu tiên còn cần lấy (như web).
  const active = detail?.lines.find((line) => line.sku === chosenSku && remaining(line, waitingFor(line)) > 0)
    ?? detail?.lines.find((line) => remaining(line, waitingFor(line)) > 0)
    ?? null;
  const activeLeft = active ? remaining(active, waitingFor(active)) : 0;
  const match = active && code.trim() ? matchPickScan(active, code) : null;
  const primaryBin = active?.bins.find((bin) => bin.primary) ?? null;

  function choose(line: PickLine) {
    setChosenSku(line.sku);
    setCode('');
    setQuantity(1);
    scroll.current?.scrollTo({ y: 0, animated: true });
  }

  function record(scanned = code, how = method) {
    if (running.current || !detail || !canScan) return;
    let write;
    try {
      const resolved = resolvePickScan(detail.lines, scanned, active?.sku ?? null);
      const qty = resolved.line === active ? quantity : 1;
      write = makePickWrite(detail, resolved, qty, how, randomUUID(), waitingFor(resolved.line));
      setChosenSku(resolved.line.sku);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Kiểm tra lại mã kệ/SKU.');
      return;
    }
    void run(async () => {
      await picking.enqueue(owner, write);
      setEntries(await picking.entries(owner));
      setCode('');
      setQuantity(1);
      setMethod('manual');
      if (cached) setNotice('Đã lưu lượt quét trên máy.');
      else await sync();
    });
  }

  function reportMissing() {
    const report = detail?.lines.find((line) => line.sku === reportSku);
    if (!detail || !report || !canChangeStatus) return;
    const count = Number(missing.trim());
    if (!Number.isSafeInteger(count) || count <= 0 || count > remaining(report)) {
      setError('Số thiếu phải nằm trong số món còn cần lấy.');
      return;
    }
    void run(async () => {
      const updated = await picking.reportMissing(owner, detail, report.sku, count, note);
      setReportSku(null);
      setDetail({ ...detail, group: updated, lines: [] });
      setNotice('Đã báo thiếu. Nhóm chuyển sang chờ xử lý.');
    });
  }

  return (
    <ScrollView ref={scroll} className="flex-1" contentContainerClassName="gap-3 p-4 pb-8" keyboardShouldPersistTaps="handled">
      {group ? (
        <View className="gap-1">
          <Text accessibilityRole="header" className="text-xl font-semibold">{group.code}</Text>
          <Text className="text-ink-muted">{group.platform.toUpperCase()} · {groupStatusLabels[group.status] ?? 'Khác'}</Text>
          {groupBucket(group) === 'work' ? (
            <Text className="text-ink-muted">
              {group.assignedTo === owner ? 'Bạn phụ trách' : group.assignedTo ? 'Đã có người phụ trách' : 'Chưa có người phụ trách'}
            </Text>
          ) : null}
          {required > 0 ? <Text className="font-semibold">Máy chủ đã ghi nhận {confirmed}/{required} món</Text> : null}
        </View>
      ) : null}
      {cached ? <Alert tone="warning">Đang xem lượt lấy đã lưu. Đồng bộ trước khi hoàn tất hoặc báo thiếu.</Alert> : null}
      {notice ? <Alert tone="info">{notice}</Alert> : null}
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {busy ? <ActivityIndicator color={hex['ui-primary']} /> : null}
      <View className="flex-row flex-wrap gap-2">
        <Button size="sm" variant="secondary" disabled={busy}
          onPress={() => void run(async () => { await reload(); })}>Tải lại</Button>
        {pending.length > 0 ? (
          <Button size="sm" disabled={busy} onPress={() => void run(sync)}>Đồng bộ lượt quét</Button>
        ) : null}
      </View>
      {pending.length > 0 ? <Alert tone="info">{pending.length} lượt quét chờ gửi.</Alert> : null}
      {groupEntries.filter((entry) => entry.error).map((entry) => (
        <Card key={entry.body.client_event_id} padded className="gap-2">
          <Text className="font-semibold">{entry.body.sku} × {entry.body.scanned_quantity}</Text>
          <Alert tone="danger">{entry.error}</Alert>
          <Text className="text-ink-muted">Đối chiếu số món thực tế trước khi bỏ lượt bị từ chối.</Text>
          <Button size="sm" variant="secondary" disabled={busy}
            onPress={() => void run(async () => {
              await picking.dismiss(owner, entry);
              await reload();
            })}>Bỏ lượt quét lỗi</Button>
        </Card>
      ))}
      {group && groupBucket(group) === 'work' && !group.assignedTo ? (
        <Button disabled={busy || !canChangeStatus} onPress={() => void run(async () => {
          await picking.assign(owner, group);
          await reload();
        })}>{isAdmin ? 'Tự động phân công' : 'Nhận việc lấy hàng'}</Button>
      ) : null}
      {group?.status === 'awaiting_packaging' && group.orderCount > 0 ? (
        <Button disabled={busy || !canChangeStatus} onPress={() => void run(async () => {
          await picking.start(owner, group);
          await reload();
        })}>Bắt đầu lấy hàng</Button>
      ) : null}
      {group?.status === 'picking' && group.round === null ? (
        <Alert tone="warning">Máy chủ chưa cung cấp số lượt lấy hàng. Hãy cập nhật máy chủ trước khi quét.</Alert>
      ) : null}
      {canScan && active ? (
        <Card padded className="gap-4 border-primary/40">
          <View className="gap-1">
            <Text className="text-sm text-ink-muted">Đang lấy</Text>
            <Text accessibilityRole="header" className="text-lg font-semibold">{active.sku}</Text>
            <View className="flex-row flex-wrap items-center gap-2">
              <View className="rounded-md bg-primary-soft px-2 py-1">
                <Text className="font-semibold text-primary">{primaryBin ? `Ô ${primaryBin.code}` : 'Chưa gán ô kệ'}</Text>
              </View>
              {active.bins.filter((bin) => !bin.primary).map((bin) => (
                <Text key={bin.id} className="text-sm text-ink-muted">Ô phụ {bin.code}</Text>
              ))}
            </View>
          </View>

          <View className="gap-1.5">
            <Text className="text-sm font-medium">Quét mã kệ/SKU</Text>
            <View className="flex-row items-center gap-2">
              <View className="flex-1">
                <Input
                  accessibilityLabel="Quét mã kệ/SKU"
                  placeholder={`Quét hoặc nhập ${primaryBin?.code ?? active.sku}`}
                  value={code}
                  editable={!busy && Boolean(primaryBin)}
                  autoCapitalize="characters"
                  autoCorrect={false}
                  returnKeyType="done"
                  onChangeText={(value) => { setCode(value); setMethod('manual'); }}
                  onSubmitEditing={() => record()}
                />
              </View>
              <Button variant="secondary" size="md" accessibilityLabel="Quét bằng camera" disabled={busy || !primaryBin}
                icon={<ScanLine size={20} color={hex['ui-ink']} />} onPress={() => setCamera(true)} />
            </View>
            {match ? (
              <View className="flex-row items-center gap-1.5">
                <Check size={16} color={hex['ui-success']} strokeWidth={3} />
                <Text className="text-sm font-semibold text-success">{pickScanLabel(match)}</Text>
              </View>
            ) : (
              <Button size="sm" variant="link" className="self-start" disabled={busy || !primaryBin}
                onPress={() => { setCode(active.sku); setMethod('manual'); }}>Nhập SKU</Button>
            )}
            {match?.kind === 'other_bin' ? (
              <Text className="text-sm font-medium text-warning">
                Lấy từ ô phụ {match.code} thay ô chính {primaryBin?.code ?? '—'}.
              </Text>
            ) : null}
            {!primaryBin ? <Alert tone="warning">SKU chưa được gán ô kệ — liên hệ Admin.</Alert> : null}
          </View>

          <View className="flex-row items-center justify-between gap-3">
            <Text className="text-sm text-ink-muted">Lấy lần này / còn cần</Text>
            <View className="flex-row items-center gap-2">
              <Button variant="secondary" size="md" accessibilityLabel="Giảm số lượng" disabled={busy || quantity <= 1}
                icon={<Minus size={18} color={hex['ui-ink']} />} onPress={() => setQuantity((n) => Math.max(1, n - 1))} />
              <Text className="min-w-16 text-center text-lg font-semibold" accessibilityLiveRegion="polite">
                {quantity} / {activeLeft}
              </Text>
              <Button variant="secondary" size="md" accessibilityLabel="Tăng số lượng" disabled={busy || quantity >= activeLeft}
                icon={<Plus size={18} color={hex['ui-ink']} />} onPress={() => setQuantity((n) => Math.min(activeLeft, n + 1))} />
            </View>
          </View>

          <Button disabled={busy || !code.trim()} onPress={() => record()}>Ghi nhận lấy</Button>
        </Card>
      ) : null}
      {detail?.lines.map((line) => {
        const waiting = waitingFor(line);
        const isActive = canScan && line === active;
        const primary = line.bins.find((bin) => bin.primary);
        const others = line.bins.filter((bin) => !bin.primary);
        return (
          <Card key={line.sku} padded className={isActive ? 'gap-2 border-2 border-primary' : 'gap-2'}>
            <View className="flex-row items-start justify-between gap-3">
              <View className="min-w-0 flex-1 gap-0.5">
                <Text className="text-xs text-ink-muted">SKU</Text>
                <CardTitle>{line.sku}</CardTitle>
              </View>
              <Text className={remaining(line, waiting) === 0 ? 'font-semibold text-success' : 'font-semibold'}>
                {line.picked}/{line.quantity}
              </Text>
            </View>
            <View className="gap-0.5">
              <Text className="text-xs text-ink-muted">Ô kệ</Text>
              <Text className="font-medium">
                {primary ? primary.code : 'Chưa gán ô kệ'}
                {others.length > 0 ? <Text className="font-normal text-ink-muted">{`  ·  ô phụ ${others.map((bin) => bin.code).join(', ')}`}</Text> : null}
              </Text>
            </View>
            {waiting > 0 ? <Text className="text-sm text-ink-muted">Chờ gửi {waiting}</Text> : null}
            {line.allocations.map((order, i) => (
              <Text key={`${order.orderCode}:${i}`} className="text-ink-muted">{order.orderCode} × {order.quantity}</Text>
            ))}
            {remaining(line) > 0 ? (
              <View className="flex-row flex-wrap gap-2">
                {canScan && !isActive ? (
                  <Button size="sm" variant="secondary" disabled={busy} onPress={() => choose(line)}>Lấy dòng này</Button>
                ) : null}
                {canChangeStatus && reportSku !== line.sku ? (
                  <Button size="sm" variant="secondary" disabled={busy} onPress={() => {
                    setReportSku(line.sku);
                    setMissing(String(remaining(line)));
                    setNote('');
                  }}>Báo thiếu</Button>
                ) : null}
              </View>
            ) : null}
            {reportSku === line.sku ? (
              <View className="gap-2">
                <Input accessibilityLabel="Số lượng thiếu" label="Số lượng thiếu" value={missing} inputMode="numeric"
                  editable={!busy} onChangeText={setMissing} />
                <Input accessibilityLabel="Ghi chú thiếu hàng" label="Ghi chú (tùy chọn)" value={note}
                  editable={!busy} maxLength={500} onChangeText={setNote} />
                <Button disabled={busy || !canChangeStatus} onPress={reportMissing}>Xác nhận báo thiếu</Button>
                <Button variant="secondary" disabled={busy} onPress={() => setReportSku(null)}>Hủy</Button>
              </View>
            ) : null}
          </Card>
        );
      })}
      {canScan && detail ? (
        <Button disabled={busy || !canChangeStatus || required === 0 || !detail.lines.every((line) => remaining(line) === 0)}
          onPress={() => void run(async () => {
            const updated = await picking.finish(owner, detail);
            setDetail({ ...detail, group: updated, lines: [] });
            setNotice('Đã hoàn tất lấy hàng. Chuyển hàng sang bàn đóng gói.');
          })}>Hoàn tất lấy hàng</Button>
      ) : null}
      {camera ? (
        <ScanCamera
          title="Quét mã kệ/SKU"
          onClose={() => setCamera(false)}
          onScan={(value) => {
            setCamera(false);
            setCode(value);
            setMethod('barcode');
            // Mã của dòng khác (quét theo thứ tự kệ ngoài đời): chuyển sang dòng đó.
            if (detail && active && !matchPickScan(active, value)) {
              try {
                const other = resolvePickScan(detail.lines, value, null).line;
                setChosenSku(other.sku);
                setQuantity(1);
              } catch {
                // Không khớp dòng nào: để nguyên mã trong ô, nhãn khớp không hiện.
              }
            }
          }}
        />
      ) : null}
    </ScrollView>
  );
}
