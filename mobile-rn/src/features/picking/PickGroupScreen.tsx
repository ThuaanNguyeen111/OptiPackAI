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
import { useTheme } from '@/theme/theme';
import { pendingQuantity, type LocalPick } from './pick-outbox';
import { findPick, groupBucket, groupStatusLabels, makePickWrite, remaining, type PickDetail, type ScanMethod } from './picking-model';
import { picking } from './picking-repository';

export function PickGroupScreen({ owner, groupId }: { owner: string; groupId: string }) {
  const { hex } = useTheme();
  const isAdmin = useAuth((state) => state.user?.role === UserRole.ADMIN);
  const [detail, setDetail] = useState<PickDetail | null>(null);
  const [cached, setCached] = useState(false);
  const [entries, setEntries] = useState<LocalPick[]>([]);
  const [queueRead, setQueueRead] = useState(false);
  const [bin, setBin] = useState('');
  const [sku, setSku] = useState('');
  const [method, setMethod] = useState<ScanMethod>('manual');
  const [quantity, setQuantity] = useState('1');
  const [camera, setCamera] = useState<'bin' | 'sku' | null>(null);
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

  function record() {
    if (running.current || !detail || !canScan) return;
    let write;
    try {
      const { line } = findPick(detail.lines, bin, sku);
      write = makePickWrite(detail, bin, sku, Number(quantity.trim()), method, randomUUID(),
        pendingQuantity(entries, groupId, detail.group.round, line.sku));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Kiểm tra lại mã ô và SKU.');
      return;
    }
    void run(async () => {
      await picking.enqueue(owner, write);
      setEntries(await picking.entries(owner));
      setSku('');
      setQuantity('1');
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
      {canScan ? (
        <Card padded className="gap-3">
          <CardTitle>Ghi nhận món</CardTitle>
          <Input accessibilityLabel="Mã ô kệ" label="Mã ô kệ" value={bin} editable={!busy}
            autoCapitalize="characters" autoCorrect={false} onChangeText={setBin} />
          <Button variant="secondary" size="sm" disabled={busy} onPress={() => setCamera('bin')}>Quét ô kệ</Button>
          <Input accessibilityLabel="Mã SKU" label="Mã SKU" value={sku} editable={!busy}
            autoCapitalize="characters" autoCorrect={false}
            onChangeText={(value) => { setSku(value); setMethod('manual'); }} />
          <Button variant="secondary" size="sm" disabled={busy} onPress={() => setCamera('sku')}>Quét SKU</Button>
          <Input accessibilityLabel="Số lượng lấy" label="Số lượng lấy" inputMode="numeric" value={quantity}
            editable={!busy} onChangeText={setQuantity} onSubmitEditing={record} />
          <Button disabled={busy || !bin.trim() || !sku.trim()} onPress={record}>Ghi nhận lấy</Button>
        </Card>
      ) : null}
      {detail?.lines.map((line) => {
        const waiting = pendingQuantity(entries, groupId, group?.round ?? null, line.sku);
        return (
          <Card key={line.sku} padded className="gap-2">
            <CardTitle>{line.sku}</CardTitle>
            <Text className="text-ink-muted">{line.bins.length > 0 ? line.bins.map((item) => item.code).join(' · ') : 'Chưa gán ô kệ'}</Text>
            <Text>Đã lấy {line.picked}/{line.quantity}{waiting > 0 ? ` · Chờ gửi ${waiting}` : ''}</Text>
            {line.allocations.map((order, i) => (
              <Text key={`${order.orderCode}:${i}`} className="text-ink-muted">{order.orderCode} × {order.quantity}</Text>
            ))}
            {remaining(line) > 0 ? (
              <View className="flex-row flex-wrap gap-2">
                {canScan && line.bins.length > 0 ? (
                  <Button size="sm" variant="secondary" disabled={busy} onPress={() => {
                    setSku(line.sku);
                    setMethod('manual');
                    scroll.current?.scrollTo({ y: 0, animated: true });
                  }}>Chọn SKU</Button>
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
          title={camera === 'bin' ? 'Quét mã ô kệ' : 'Quét mã SKU'}
          onClose={() => setCamera(null)}
          onScan={(value) => {
            if (camera === 'bin') setBin(value);
            else {
              setSku(value);
              setMethod('barcode');
            }
            setCamera(null);
          }}
        />
      ) : null}
    </ScrollView>
  );
}
