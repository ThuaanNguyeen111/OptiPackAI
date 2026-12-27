import { useCallback, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { ArrowDown, ArrowUp } from 'lucide-react-native';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Sheet } from '@/components/ui/Sheet';
import { Text } from '@/components/ui/Text';
import { cn } from '@/lib/cn';
import { errorMessage } from '@/lib/errors';
import { useTheme } from '@/theme/theme';
import { ADJUSTMENT_REASONS, PACKING_REASON_LABELS, type AdjustmentReason } from '@optipack/ops-core/packing';
import {
  initialParcels,
  itemId,
  learnedMessage,
  moveItem,
  reconfigureBody,
  reconfigureProblem,
  reorderItem,
  type ParcelDraft,
  type ReconfigureOptions,
} from './packing-edit-model';
import { packingEdit } from './packing-edit-repository';
import { packing } from './packing-repository';
import type { PackingPlan } from './packing-model';

type Picker = { kind: 'box'; parcelId: number } | { kind: 'move'; id: string } | { kind: 'reason' } | null;

/**
 * AOFP-772 — cấu hình lại kế hoạch trên app (thay Từ chối): mỗi kiện một thẻ, chọn thùng / túi bằng danh sách, chuyển
 * món bằng "Chuyển sang kiện…", thứ tự đặt bằng ↑↓. Hệ thống xếp lại vị trí trong đúng thùng đã chọn; không vừa hoặc
 * thứ tự sai thì máy chủ báo kiện nào, bước nào. Lưu là áp ngay, người sửa tự chấp nhận được.
 */
export function ReconfigureScreen({ id }: { id: string }): React.JSX.Element {
  const { hex } = useTheme();
  const [plan, setPlan] = useState<PackingPlan | null>(null);
  const [options, setOptions] = useState<ReconfigureOptions | null>(null);
  const [parcels, setParcels] = useState<ParcelDraft[]>([]);
  const [reason, setReason] = useState<AdjustmentReason | ''>('');
  const [note, setNote] = useState('');
  const [picker, setPicker] = useState<Picker>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState('');

  const load = useCallback(async () => {
    try {
      const [nextPlan, nextOptions] = await Promise.all([packing.plan(id), packingEdit.reconfigureOptions(id)]);
      setPlan(nextPlan);
      setOptions(nextOptions);
      setParcels(initialParcels(nextOptions.items, (parcelNo) => nextPlan?.parcels.find((p) => p.parcelNo === parcelNo)?.box.code ?? ''));
      setError('');
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [id]);
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  if (saved) {
    return (
      <View className="flex-1 gap-3 p-4">
        <Alert tone="success" title="Đã lưu cấu hình">{saved}</Alert>
        <Button onPress={() => router.back()}>Về nhóm đơn</Button>
      </View>
    );
  }
  if (!plan || !options) {
    return (
      <View className="flex-1 gap-3 p-4">
        {error ? <Alert tone="danger">{error}</Alert> : <Text className="text-ink-muted">Đang tải kế hoạch…</Text>}
        {error ? <Button variant="secondary" onPress={() => void load()}>Thử lại</Button> : null}
      </View>
    );
  }

  const itemOf = new Map(options.items.map((item) => [itemId(item), item]));
  const numberOf = (parcelId: number): number => parcels.findIndex((p) => p.id === parcelId) + 1;
  const moving = picker?.kind === 'move' ? parcels.find((p) => p.items.includes(picker.id)) : undefined;

  async function save(): Promise<void> {
    if (!plan || !options) return;
    const problem = reconfigureProblem(parcels, reason, note);
    if (problem) {
      setError(problem);
      return;
    }
    setBusy(true);
    setError('');
    try {
      const { learned } = await packingEdit.reconfigure(id, reconfigureBody(plan.version, parcels, options.items, reason, note));
      setSaved(`Kế hoạch đã theo cấu hình mới. Bạn bấm Bắt đầu đóng gói được ngay. ${learnedMessage(learned)}`.trim());
    } catch (err) {
      // VD "Kiện 2 (CTN-005): không xếp vừa …" hoặc "Kiện 1 — Bước 1: AO nằm trên KINH, phải đặt KINH trước."
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <ScrollView contentContainerClassName="gap-4 p-4 pb-10" keyboardShouldPersistTaps="handled">
      <Text className="text-ink-muted">Chọn thùng hoặc túi cho từng kiện và món nào vào kiện nào. Hệ thống tự xếp lại vị trí trong thùng bạn chọn; không vừa thì báo ngay.</Text>

      {parcels.map((parcel) => {
        const box = options.boxes.find((b) => b.code === parcel.boxCode);
        return (
          <Card key={parcel.id} className="gap-3 p-4">
            <View className="flex-row items-center justify-between gap-2">
              <Text className="text-base font-semibold">Kiện {numberOf(parcel.id)}</Text>
              <Text className="text-sm text-ink-subtle">{parcel.items.length} món</Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Chọn thùng cho kiện ${String(numberOf(parcel.id))}`}
              onPress={() => setPicker({ kind: 'box', parcelId: parcel.id })}
              className="min-h-12 justify-center rounded-lg border border-line-strong px-3 active:opacity-70"
            >
              <Text className={cn(!parcel.boxCode && 'text-ink-subtle')}>
                {parcel.boxCode ? `${parcel.boxCode}${box ? ` · ${box.sizeCm.join('×')} cm · còn ${String(box.available)}` : ''}` : 'Chọn thùng hoặc túi'}
              </Text>
            </Pressable>

            {parcel.items.map((key, index) => {
              const item = itemOf.get(key);
              return (
                <View key={key} className="gap-2 border-t border-line pt-2">
                  <View className="flex-row items-center gap-2">
                    <Text className="w-5 text-right tabular-nums text-ink-subtle">{index + 1}</Text>
                    <Text className="min-w-0 flex-1 font-mono">{item?.itemKey ?? key}</Text>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Đưa ${item?.itemKey ?? key} lên`}
                      disabled={index === 0}
                      onPress={() => setParcels((all) => reorderItem(all, parcel.id, index, -1))}
                      className={cn('h-11 w-11 items-center justify-center rounded-lg active:opacity-70', index === 0 && 'opacity-30')}
                    >
                      <ArrowUp size={20} color={hex['ui-ink']} />
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Đưa ${item?.itemKey ?? key} xuống`}
                      disabled={index === parcel.items.length - 1}
                      onPress={() => setParcels((all) => reorderItem(all, parcel.id, index, 1))}
                      className={cn('h-11 w-11 items-center justify-center rounded-lg active:opacity-70', index === parcel.items.length - 1 && 'opacity-30')}
                    >
                      <ArrowDown size={20} color={hex['ui-ink']} />
                    </Pressable>
                  </View>
                  <Button variant="ghost" size="md" onPress={() => setPicker({ kind: 'move', id: key })}>Chuyển sang kiện…</Button>
                </View>
              );
            })}
            {parcel.ordered ? (
              <View className="gap-2">
                <Text className="text-sm text-ink-subtle">Thứ tự đặt món do bạn chọn. Món đỡ bên dưới phải đặt trước món nằm trên nó.</Text>
                <Button variant="ghost" size="md" onPress={() => setParcels((all) => all.map((p) => (p.id === parcel.id ? { ...p, ordered: false } : p)))}>Để hệ thống tính thứ tự</Button>
              </View>
            ) : null}
          </Card>
        );
      })}

      <Pressable accessibilityRole="button" onPress={() => setPicker({ kind: 'reason' })} className="min-h-12 justify-center rounded-lg border border-line-strong px-3 active:opacity-70">
        <Text className={cn(!reason && 'text-ink-subtle')}>{reason ? PACKING_REASON_LABELS[reason].vi : 'Vì sao cấu hình lại? Chọn lý do'}</Text>
      </Pressable>
      <Input label={reason === 'OTHER' ? 'Ghi rõ lý do' : 'Ghi chú thêm (không bắt buộc)'} value={note} onChangeText={setNote} maxLength={500} editable={!busy} multiline />

      {error ? <Alert tone="danger">{error}</Alert> : null}
      <Text className="text-sm text-ink-subtle">Lưu là áp ngay. Bạn chấp nhận và bắt đầu đóng được, không cần người khác duyệt.</Text>
      <Button loading={busy} onPress={() => void save()}>Lưu cấu hình</Button>

      {picker?.kind === 'box' ? (
        <Sheet title={`Thùng của kiện ${String(numberOf(picker.parcelId))}`} onClose={() => setPicker(null)}>
          <ScrollView style={{ maxHeight: 380 }}>
            {options.boxes.map((b) => (
              <Pressable
                key={b.code}
                accessibilityRole="radio"
                accessibilityState={{ checked: parcels.find((p) => p.id === picker.parcelId)?.boxCode === b.code }}
                onPress={() => {
                  setParcels((all) => all.map((p) => (p.id === picker.parcelId ? { ...p, boxCode: b.code } : p)));
                  setPicker(null);
                }}
                className="min-h-12 justify-center border-t border-line px-1 active:opacity-70"
              >
                <Text className="font-medium">{b.code} · {b.sizeCm.join('×')} cm</Text>
                <Text className="text-sm text-ink-subtle">{b.kind === 'mailer' ? 'Túi niêm phong' : 'Thùng'} · còn {b.available}</Text>
              </Pressable>
            ))}
          </ScrollView>
        </Sheet>
      ) : null}

      {picker?.kind === 'move' && moving ? (
        <Sheet title="Chuyển món sang kiện" onClose={() => setPicker(null)}>
          {parcels.filter((p) => p.scope === moving.scope && p.id !== moving.id).map((p) => (
            <Button key={p.id} variant="secondary" onPress={() => { setParcels((all) => moveItem(all, picker.id, p.id)); setPicker(null); }}>
              {`Kiện ${String(numberOf(p.id))}${p.boxCode ? ` · ${p.boxCode}` : ''}`}
            </Button>
          ))}
          {moving.items.length > 1 ? (
            <Button variant="secondary" onPress={() => { setParcels((all) => moveItem(all, picker.id, null)); setPicker(null); }}>Kiện mới</Button>
          ) : null}
          <Text className="text-sm text-ink-subtle">Chỉ chuyển giữa các kiện của cùng một đơn, hoặc cùng người nhận đang đóng chung.</Text>
        </Sheet>
      ) : null}

      {picker?.kind === 'reason' ? (
        <Sheet title="Vì sao cấu hình lại?" onClose={() => setPicker(null)}>
          <ScrollView style={{ maxHeight: 380 }}>
            {ADJUSTMENT_REASONS.map((code) => (
              <Pressable
                key={code}
                accessibilityRole="radio"
                accessibilityState={{ checked: reason === code }}
                onPress={() => { setReason(code); setPicker(null); }}
                className={cn('min-h-12 justify-center border-t border-line px-1', reason === code && 'bg-primary-soft')}
              >
                <Text className={reason === code ? 'font-semibold' : ''}>{PACKING_REASON_LABELS[code].vi}</Text>
              </Pressable>
            ))}
          </ScrollView>
        </Sheet>
      ) : null}
    </ScrollView>
  );
}
