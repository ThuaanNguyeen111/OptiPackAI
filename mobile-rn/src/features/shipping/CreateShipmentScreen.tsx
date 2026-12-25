import { useEffect, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { router } from 'expo-router';
import { Check } from 'lucide-react-native';
import { Alert } from '@/components/ui/Alert';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Text } from '@/components/ui/Text';
import type { PickGroup } from '@/features/picking/picking-model';
import { openDocument } from '@/features/web/web-documents';
import { openWeb } from '@/features/web/web-store';
import { errorMessage } from '@/lib/errors';
import { cn } from '@/lib/cn';
import { platformName } from '@/lib/platforms';
import { useTheme } from '@/theme/theme';
import { compactAddress, quoteUnavailableText } from '@optipack/ops-core/shipping-display';
import { dedupeRecipients, type RecipientPreview } from '@optipack/ops-core/shipping-recipients';
import type { PickupShift } from '@optipack/ops-core/shipments';
import type { ShippingGroupQuote, ShippingServiceQuote } from '@optipack/ops-core/shipping-quote';
import { PickupShiftField } from './PickupShiftField';
import { formatVnd, shiftClosed } from './shipping-model';
import { shipping } from './shipping-repository';

const keyOf = (quote: Pick<ShippingServiceQuote, 'carrierCode' | 'serviceCode'>) => `${quote.carrierCode}:${quote.serviceCode}`;

/** Tạo vận đơn cho nhóm đã đóng gói: chọn hãng/dịch vụ theo báo giá, tạo, rồi mở nhãn để in. */
export function CreateShipmentScreen({ groupId }: { groupId: string }): React.JSX.Element {
  const { hex } = useTheme();
  const [group, setGroup] = useState<PickGroup | null>(null);
  const [quote, setQuote] = useState<ShippingGroupQuote | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [shift, setShift] = useState<PickupShift | null>(null);
  /** Tăng khi ca vừa chọn đã đóng, để tải lại danh sách ca. */
  const [shiftLoad, setShiftLoad] = useState(0);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  /** null = đang tải; lỗi thì để trống, không chặn tạo vận đơn. */
  const [recipients, setRecipients] = useState<RecipientPreview[] | null>(null);

  useEffect(() => {
    let active = true;
    Promise.all([shipping.group(groupId), shipping.quote(groupId)])
      .then(([nextGroup, nextQuote]) => {
        if (!active) return;
        setGroup(nextGroup);
        setQuote(nextQuote);
        const recommended = nextQuote.recommended ? keyOf(nextQuote.recommended) : null;
        const usable = nextQuote.quotes.find((item) => !item.unavailableReason && keyOf(item) === recommended)
          ?? nextQuote.quotes.find((item) => !item.unavailableReason);
        setPicked(usable ? keyOf(usable) : null);
      })
      .catch((err: unknown) => { if (active) setError(errorMessage(err)); });
    shipping.recipients(groupId)
      .then((rows) => { if (active) setRecipients(rows); }, () => { if (active) setRecipients([]); });
    return () => { active = false; };
  }, [groupId, attempt]);

  const choice = quote?.quotes.find((item) => keyOf(item) === picked);

  async function create() {
    if (!choice) return;
    setBusy(true);
    setError('');
    try {
      const shipment = await shipping.create(groupId, choice.carrierCode, choice.serviceCode, shift?.id);
      router.replace({ pathname: '/shipment/[id]', params: { id: shipment.id } });
      // Tạo xong thì in nhãn ngay; in lỗi vẫn còn nút In ở màn vận đơn.
      await openDocument(`/documents/shipping-label/${encodeURIComponent(groupId)}`).catch(() => undefined);
    } catch (err) {
      setError(errorMessage(err));
      if (shiftClosed(err)) setShiftLoad((count) => count + 1);
    } finally {
      setBusy(false);
    }
  }

  if (!group || !quote) {
    return (
      <View className="flex-1 gap-3 p-4">
        {error ? <Alert tone="danger">{error}</Alert> : <Text className="text-ink-muted">Đang lấy báo giá…</Text>}
        {error ? <Button variant="secondary" onPress={() => { setError(''); setAttempt(attempt + 1); }}>Thử lại</Button> : null}
      </View>
    );
  }

  return (
    <ScrollView contentContainerClassName="gap-4 p-4 pb-10">
      <Card className="gap-1 p-4">
        <Text className="font-mono text-lg">{group.code}</Text>
        <Text className="text-ink-muted">{[platformName(group.platform), `${group.orderCount} đơn`].join(' · ')}</Text>
      </Card>
      <DeliverTo recipients={recipients} />
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <Text accessibilityRole="header" className="text-base font-semibold">Chọn hãng và dịch vụ</Text>
      <View accessibilityRole="radiogroup" className="gap-2">
        {quote.quotes.length === 0 ? <Alert tone="warning">Chưa có hãng nào báo giá cho nhóm này.</Alert> : null}
        {quote.quotes.map((item) => {
          const key = keyOf(item);
          const on = key === picked;
          const off = item.unavailableReason !== null;
          return (
            <Pressable
              key={key}
              accessibilityRole="radio"
              accessibilityState={{ checked: on, disabled: off }}
              disabled={off}
              onPress={() => setPicked(key)}
              className={cn('gap-1 rounded-md border p-4 active:opacity-70', on ? 'border-primary bg-primary-soft' : 'border-frame bg-surface', off && 'opacity-60')}
            >
              <View className="flex-row items-center gap-2">
                <Text className="min-w-0 flex-1 text-base font-semibold">{item.carrierName} · {item.serviceName}</Text>
                {on ? <Check size={20} color={hex['ui-primary']} /> : null}
              </View>
              {off ? (
                <Text className="text-ink-muted">{quoteUnavailableText(item.unavailableReason ?? '', true)}</Text>
              ) : (
                <View className="flex-row flex-wrap items-center gap-2">
                  <Text className="font-medium tabular-nums">{formatVnd(item.totalCostVnd)}</Text>
                  <Text className="text-ink-muted">
                    {item.etaMaxDays > item.etaMinDays ? `${item.etaMinDays}–${item.etaMaxDays} ngày` : `${item.etaMinDays} ngày`}
                  </Text>
                  {quote.recommended && keyOf(quote.recommended) === key ? <Badge tone="success">Gợi ý</Badge> : null}
                  {item.isSample ? <Badge>Giá mẫu</Badge> : null}
                </View>
              )}
            </Pressable>
          );
        })}
      </View>
      {choice ? <PickupShiftField key={`${choice.carrierCode}-${shiftLoad}`} carrierCode={choice.carrierCode} value={shift} failedHint=" Vẫn tạo được vận đơn, hệ thống tự lấy ca sớm nhất." onChange={setShift} /> : null}
      <Button loading={busy} disabled={!picked} onPress={() => void create()}>Tạo vận đơn & in nhãn</Button>
      <Button variant="ghost" size="md" onPress={() => openWeb('/app/shipping')}>Sửa địa chỉ, giao chung chuyến: mở bản đầy đủ</Button>
    </ScrollView>
  );
}

/** Khớp web AOFP-656: người điều phối phải thấy kiện giao tới đâu trước khi tạo vận đơn (nhất là hỏa tốc). */
function DeliverTo({ recipients }: { recipients: RecipientPreview[] | null }): React.JSX.Element | null {
  if (recipients !== null && recipients.length === 0) return null;
  return (
    <Card className="gap-2 p-4">
      <Text className="text-base font-semibold">Giao tới</Text>
      {recipients === null ? <Text className="text-ink-muted">Đang tải địa chỉ giao…</Text> : dedupeRecipients(recipients).map((row) => (
        <View key={row.orderId} className="gap-0.5 border-t border-line pt-2">
          <Text>{compactAddress(row.street, row.wardName, row.provinceName) || row.address || 'Chưa có địa chỉ'}</Text>
          <Text className="text-ink-muted">{[row.name, row.phone, row.isDemo ? 'Địa chỉ mô phỏng' : ''].filter(Boolean).join(' · ')}</Text>
          {row.errorMessage ? <Alert tone="danger">{row.errorMessage}</Alert> : null}
        </View>
      ))}
    </Card>
  );
}
