import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { Check, ExternalLink, Printer } from 'lucide-react-native';
import { PhotoCapture } from '@/components/PhotoCapture';
import { Alert } from '@/components/ui/Alert';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Sheet } from '@/components/ui/Sheet';
import { Text } from '@/components/ui/Text';
import { useAuth } from '@/features/auth/auth-store';
import { openDocument } from '@/features/web/web-documents';
import { openWeb } from '@/features/web/web-store';
import { errorMessage } from '@/lib/errors';
import { cn } from '@/lib/cn';
import { useTheme } from '@/theme/theme';
import { carrierBookingProblems } from '@optipack/ops-core/carrier-display';
import { compactAddress } from '@optipack/ops-core/shipping-display';
import {
  SHIPMENT_STATUS_LABELS,
  deliveryCountdown,
  eventLabel,
  type Shipment,
  type ShipmentEvent,
} from '@optipack/ops-core/shipments';
import { pickupSlots, retryNeedsReason, shipmentActions, type ShipmentAction } from './shipping-model';
import { shipping } from './shipping-repository';

type Dialog = 'deliver' | 'fail' | 'retry' | 'pickup' | null;

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' }) : '');

export function ShipmentScreen({ id }: { id: string }): React.JSX.Element {
  const { hex } = useTheme();
  const role = useAuth((s) => s.user?.role);
  const [shipment, setShipment] = useState<Shipment | null>(null);
  const [events, setEvents] = useState<ShipmentEvent[]>([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState<ShipmentAction | 'print' | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  // «Còn 25 phút để giao» phải tự chạy khi màn để yên.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);

  const load = useCallback(async () => {
    try {
      const [next, history] = await Promise.all([shipping.get(id), shipping.events(id).catch(() => [])]);
      setShipment(next);
      setEvents(history);
      setError('');
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [id]);

  useFocusEffect(useCallback(() => { void load(); }, [load]));

  async function run(action: ShipmentAction | 'print', task: () => Promise<Shipment | void>, done: string) {
    setBusy(action);
    setError('');
    setNotice('');
    try {
      const next = await task();
      if (next) setShipment(next);
      setDialog(null);
      setNotice(done);
      setEvents(await shipping.events(id).catch(() => events));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  if (!shipment) {
    return (
      <View className="flex-1 gap-3 p-4">
        {error ? <Alert tone="danger">{error}</Alert> : <Text className="text-ink-muted">Đang tải vận đơn…</Text>}
        {error ? <Button variant="secondary" onPress={() => void load()}>Thử lại</Button> : null}
      </View>
    );
  }

  const actions = role === undefined ? [] : shipmentActions(shipment, role);
  const clock = shipment.status === 'out_for_delivery' || shipment.status === 'awaiting_pickup' ? deliveryCountdown(shipment.dueAt, now, true) : null;
  const problems = carrierBookingProblems(shipment, true);
  const address = shipment.toLocation
    ? compactAddress(shipment.toLocation.street, shipment.toLocation.wardName, shipment.toLocation.provinceName)
    : shipment.recipientAddress;

  return (
    <ScrollView contentContainerClassName="gap-4 p-4 pb-10" keyboardShouldPersistTaps="handled">
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {notice ? <Alert tone="success">{notice}</Alert> : null}
      {problems.map((line) => <Alert key={line} tone="warning">{line}</Alert>)}

      <Card className="gap-3 p-4">
        <View className="flex-row flex-wrap items-center gap-2">
          <Text className="font-mono text-lg">{shipment.trackingCode ?? shipment.shipmentCode}</Text>
          <Badge tone="ship">{SHIPMENT_STATUS_LABELS[shipment.status]?.vi ?? 'Khác'}</Badge>
          {clock ? <Badge tone={clock.tone === 'late' ? 'danger' : clock.tone === 'soon' ? 'warning' : 'default'}>{clock.label}</Badge> : null}
        </View>
        <Field label="Nhóm đơn" value={shipment.orderGroupCode ?? ''} mono />
        <Field label="Hãng" value={[shipment.carrierName, shipment.serviceName].filter(Boolean).join(' · ')} />
        <Field label="Giao tới" value={address ?? ''} />
        <Field label="Người nhận" value={shipment.toLocation?.phone ?? ''} />
        <Field label="Tài xế" value={[shipment.shipperName, shipment.shipperPhone].filter(Boolean).join(' · ')} />
        <Field label="Hẹn hãng lấy" value={when(shipment.pickupAt ?? null)} />
        <Field label="Lần giao" value={shipment.attemptCount ? `${shipment.attemptCount}/${shipment.maxAttempts}` : ''} />
        {shipment.carrierIncidentLabel ? <Alert tone="danger">{shipment.carrierIncidentLabel}</Alert> : null}
      </Card>

      {(shipment.carrierParcels?.length ?? 0) > 0 ? (
        <Card className="gap-2 p-4">
          <Text className="text-base font-semibold">Kiện</Text>
          {shipment.carrierParcels?.map((parcel) => (
            <View key={parcel.parcelNo} className="flex-row items-center justify-between gap-3 border-t border-line pt-2">
              <Text className="text-ink-muted">Kiện {parcel.parcelNo}</Text>
              <Text className="min-w-0 flex-1 text-right font-mono">{parcel.carrierOrderCode ?? 'Chưa có mã hãng'}</Text>
              {parcel.carrierStatusLabel ? <Badge>{parcel.carrierStatusLabel}</Badge> : null}
            </View>
          ))}
        </Card>
      ) : null}

      <View className="gap-3">
        {actions.includes('deliver') ? <Button onPress={() => setDialog('deliver')}>Giao thành công</Button> : null}
        {actions.includes('fail') ? <Button variant="secondary" onPress={() => setDialog('fail')}>Giao thất bại</Button> : null}
        {actions.includes('retry') ? <Button onPress={() => setDialog('retry')}>Giao lại</Button> : null}
        {actions.includes('receiveReturn') ? (
          <Button
            loading={busy === 'receiveReturn'}
            onPress={() => void run('receiveReturn', () => shipping.receiveReturn(shipment.id, shipment.version), 'Đã nhận hàng hoàn về kho.')}
          >
            Nhận hàng hoàn
          </Button>
        ) : null}
        {actions.includes('pickup') ? <Button variant="secondary" onPress={() => setDialog('pickup')}>Hẹn hãng đến lấy</Button> : null}
        {actions.includes('sync') ? (
          <Button variant="secondary" loading={busy === 'sync'} onPress={() => void run('sync', () => shipping.sync(shipment.id), 'Đã cập nhật trạng thái từ hãng.')}>
            Cập nhật từ hãng
          </Button>
        ) : null}
        <Button
          variant="secondary"
          loading={busy === 'print'}
          icon={<Printer size={18} color={hex['ui-ink']} />}
          onPress={() => void run('print', () => openDocument(`/documents/shipping-label/${encodeURIComponent(shipment.orderGroupId)}`), 'Đã mở nhãn vận chuyển.')}
        >
          In nhãn vận chuyển
        </Button>
        <Button variant="ghost" size="md" icon={<ExternalLink size={18} color={hex['ui-ink-muted']} />} onPress={() => openWeb('/app/shipping')}>
          Sửa địa chỉ, huỷ ở hãng: mở bản đầy đủ
        </Button>
      </View>

      {events.length > 0 ? (
        <Card className="gap-3 p-4">
          <Text className="text-base font-semibold">Lịch sử</Text>
          {events.map((event) => (
            <View key={event.id} className="gap-0.5 border-t border-line pt-2">
              <View className="flex-row justify-between gap-3">
                <Text className="min-w-0 flex-1 font-medium">{eventLabel(event.eventType, true)}</Text>
                <Text className="text-sm text-ink-muted tabular-nums">{when(event.occurredAt)}</Text>
              </View>
              {event.reasonLabel || event.note ? <Text className="text-ink-muted">{[event.reasonLabel, event.note].filter(Boolean).join(' · ')}</Text> : null}
            </View>
          ))}
        </Card>
      ) : null}

      {dialog === 'deliver' ? (
        <DeliverSheet busy={busy === 'deliver'} onClose={() => setDialog(null)} onSubmit={(note, photos) => void run('deliver', () => shipping.deliver(shipment, note, photos), 'Đã ghi giao thành công.')} />
      ) : null}
      {dialog === 'fail' ? (
        <FailSheet busy={busy === 'fail'} onClose={() => setDialog(null)} onSubmit={(reason, note, photos) => void run('fail', () => shipping.fail(shipment, reason, note, photos), 'Đã ghi giao thất bại.')} />
      ) : null}
      {dialog === 'retry' ? (
        <RetrySheet
          busy={busy === 'retry'}
          needsReason={retryNeedsReason(shipment, now)}
          notBefore={when(shipment.nextAttemptNotBefore ?? null)}
          onClose={() => setDialog(null)}
          onSubmit={(reason) => void run('retry', () => shipping.retry(shipment, reason), 'Đã chuyển sang giao lại.')}
        />
      ) : null}
      {dialog === 'pickup' ? (
        <PickupSheet busy={busy === 'pickup'} onClose={() => setDialog(null)} onSubmit={(at) => void run('pickup', () => shipping.schedulePickup(shipment.id, at), 'Đã hẹn hãng đến lấy.')} />
      ) : null}
    </ScrollView>
  );
}

function Field({ label, value, mono = false }: { label: string; value: string; mono?: boolean }): React.JSX.Element | null {
  if (!value) return null;
  return (
    <View className="flex-row gap-3">
      <Text className="w-28 text-ink-muted">{label}</Text>
      <Text className={cn('min-w-0 flex-1', mono && 'font-mono')}>{value}</Text>
    </View>
  );
}

function DeliverSheet({ busy, onClose, onSubmit }: { busy: boolean; onClose: () => void; onSubmit: (note: string, photos: string[]) => void }) {
  const [note, setNote] = useState('');
  const [photos, setPhotos] = useState<string[]>([]);
  return (
    <Sheet title="Giao thành công" onClose={onClose}>
      <PhotoCapture label="Ảnh giao hàng (không bắt buộc)" photos={photos} onChange={setPhotos} disabled={busy} />
      <Input label="Ghi chú" value={note} onChangeText={setNote} maxLength={300} editable={!busy} />
      <Button loading={busy} onPress={() => onSubmit(note, photos)}>Xác nhận đã giao</Button>
    </Sheet>
  );
}

function FailSheet({ busy, onClose, onSubmit }: { busy: boolean; onClose: () => void; onSubmit: (reason: string, note: string, photos: string[]) => void }) {
  const { hex } = useTheme();
  const [reasons, setReasons] = useState<{ code: string; label: string }[]>([]);
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [photos, setPhotos] = useState<string[]>([]);
  const [loadError, setLoadError] = useState('');
  useEffect(() => {
    shipping.failureReasons().then(setReasons).catch((err: unknown) => setLoadError(errorMessage(err)));
  }, []);
  // BE bắt ghi chú khi chọn «Lý do khác» (SHP_NOTE_REQUIRED).
  const noteMissing = reason === 'other' && !note.trim();
  return (
    <Sheet title="Giao thất bại" onClose={onClose}>
      {loadError ? <Alert tone="danger">{loadError}</Alert> : null}
      <View accessibilityRole="radiogroup" className="gap-1">
        {reasons.map((item) => {
          const on = item.code === reason;
          return (
            <Pressable
              key={item.code}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              onPress={() => setReason(item.code)}
              className={cn('min-h-12 flex-row items-center gap-3 rounded-md border px-3 active:opacity-70', on ? 'border-primary bg-primary-soft' : 'border-frame bg-surface')}
            >
              <Text className="min-w-0 flex-1 text-base">{item.label}</Text>
              {on ? <Check size={18} color={hex['ui-primary']} /> : null}
            </Pressable>
          );
        })}
      </View>
      <Input label="Ghi chú" value={note} onChangeText={setNote} maxLength={300} editable={!busy} error={noteMissing ? 'Chọn «Lý do khác» thì phải ghi chú.' : undefined} />
      <PhotoCapture label="Ảnh hiện trường (không bắt buộc)" photos={photos} onChange={setPhotos} disabled={busy} />
      <Button variant="danger" loading={busy} disabled={!reason || noteMissing} onPress={() => onSubmit(reason, note, photos)}>Ghi giao thất bại</Button>
    </Sheet>
  );
}

function RetrySheet({ busy, needsReason, notBefore, onClose, onSubmit }: {
  busy: boolean; needsReason: boolean; notBefore: string; onClose: () => void; onSubmit: (reason: string) => void;
}) {
  const [reason, setReason] = useState('');
  const short = needsReason && reason.trim().length < 3;
  return (
    <Sheet title="Giao lại" onClose={onClose}>
      {needsReason ? <Alert tone="warning">Chưa tới giờ giao lại ({notBefore}). Muốn giao sớm thì ghi lý do.</Alert> : null}
      {needsReason ? <Input label="Lý do giao sớm" value={reason} onChangeText={setReason} maxLength={300} editable={!busy} /> : null}
      <Button loading={busy} disabled={short} onPress={() => onSubmit(reason)}>Giao lại</Button>
    </Sheet>
  );
}

/** Hẹn hãng đến kho lấy kiện: chọn nhanh mốc giờ, không cần bộ chọn ngày giờ. */
function PickupSheet({ busy, onClose, onSubmit }: { busy: boolean; onClose: () => void; onSubmit: (iso: string) => void }) {
  const [choice, setChoice] = useState<number | null>(null);
  // Chốt mốc lúc mở tấm, để danh sách không đổi giữa chừng.
  const [slots] = useState(() => pickupSlots(new Date()));
  return (
    <Sheet title="Hẹn hãng đến lấy" onClose={onClose}>
      <View className="flex-row flex-wrap gap-2">
        {slots.map((slot, index) => (
          <Pressable
            key={slot.label}
            accessibilityRole="radio"
            accessibilityState={{ checked: choice === index }}
            onPress={() => setChoice(index)}
            className={cn('h-12 items-center justify-center rounded-md border px-4 active:opacity-70', choice === index ? 'border-primary bg-primary' : 'border-frame bg-surface')}
          >
            <Text className={cn('font-medium', choice === index ? 'text-on-primary' : 'text-ink')}>{slot.label}</Text>
          </Pressable>
        ))}
      </View>
      <Button loading={busy} disabled={choice === null} onPress={() => choice !== null && onSubmit(slots[choice].at.toISOString())}>Lưu lịch hẹn</Button>
    </Sheet>
  );
}
