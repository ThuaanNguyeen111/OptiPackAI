import { useEffect, useRef, useState } from 'react';
import { Modal, Pressable, ScrollView, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { X } from 'lucide-react-native';
import { CameraButton, ScannerView } from '@/components/ScannerView';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Text } from '@/components/ui/Text';
import { ScanBand } from '@/features/picking/PickGroupScreen';
import { ApiError } from '@/lib/api/api-error';
import { errorMessage } from '@/lib/errors';
import { formatKg } from '@/lib/format';
import { useTheme } from '@/theme/theme';
import { parcelKey, type ScheduleRow } from '@optipack/ops-core/pickup-schedule';
import { matchHandover, refOf, scannedParcels } from './handover-model';
import { shipping } from './shipping-repository';

/** Đọc được một mã thì camera nghỉ một nhịp, đủ nhìn kết quả rồi đưa kiện kế. */
const REST_MS = 1500;
const FEEDBACK_MS = 4000;

type Feedback = { id: number; tone: 'success' | 'danger'; text: string };

/** Quét liên tục nhãn từng kiện, rồi bàn giao cả lượt. Kiện chỉ được ghi khi bấm «Bàn giao». */
export function HandoverScanner({ rows, reload, onClose, onDone }: {
  rows: ScheduleRow[];
  reload: () => Promise<void>;
  onClose: () => void;
  onDone: (count: number) => void;
}): React.JSX.Element {
  const { hex } = useTheme();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const [keys, setKeys] = useState<string[]>([]);
  const [typed, setTyped] = useState('');
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [resting, setResting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [leaving, setLeaving] = useState(false);
  const seq = useRef(0);
  const scanned = scannedParcels(rows, keys);
  const weightG = scanned.reduce((sum, { parcel }) => sum + (parcel.weightG ?? 0), 0);
  const carrier = scanned[0]?.row.carrierName ?? scanned[0]?.row.carrierCode ?? '';

  useEffect(() => {
    if (!resting) return;
    const timer = setTimeout(() => setResting(false), REST_MS);
    return () => clearTimeout(timer);
  }, [resting, feedback]);

  const read = (code: string): boolean => {
    const result = matchHandover(rows, code, scanned);
    seq.current += 1;
    setError('');
    setResting(true);
    if (result.kind === 'reject') {
      setFeedback({ id: seq.current, tone: 'danger', text: result.text });
      return false;
    }
    setKeys((current) => [...current, parcelKey(result.row.shipmentId, result.parcel.parcelNo)]);
    setFeedback({ id: seq.current, tone: 'success', text: `Đã thêm kiện ${result.parcel.carrierOrderCode ?? ''}` });
    return true;
  };

  const close = () => {
    if (busy) return;
    if (scanned.length > 0) setLeaving(true);
    else onClose();
  };

  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      await shipping.handOver(scanned.map(refOf));
      onDone(scanned.length);
    } catch (err) {
      // Máy chủ ghi cả lượt hoặc không ghi gì. Tải lại để kiện vừa bị người khác bàn giao rơi khỏi danh sách.
      const conflict = err instanceof ApiError && err.status === 409;
      setError(conflict ? `${errorMessage(err)} Danh sách đã cập nhật, kiểm tra rồi bàn giao lại.` : errorMessage(err));
      await reload();
      setBusy(false);
    }
  };

  return (
    <Modal visible animationType="slide" statusBarTranslucent navigationBarTranslucent onRequestClose={close}>
      <View className="flex-1 bg-surface-sunken">
        <ScannerView
          topInset={insets.top}
          height={Math.round(height * 0.42)}
          left={<CameraButton Icon={X} label="Đóng" onPress={close} />}
          title={(
            <>
              <Text accessibilityRole="header" className="text-base font-semibold text-white">Bàn giao cho hãng</Text>
              <Text numberOfLines={1} className="text-white">{scanned.length > 0 ? `${carrier} · ${scanned.length} kiện · ${formatKg(weightG)}` : 'Chưa quét kiện nào'}</Text>
            </>
          )}
          footer={<ScanBand fadeAfterMs={FEEDBACK_MS} feedback={feedback} hint="Quét mã của hãng trên nhãn từng kiện" />}
          paused={busy || leaving || resting}
          frameTone={resting ? feedback?.tone ?? null : null}
          onScan={read}
        />
        <ScrollView contentContainerClassName="gap-4 p-4" keyboardShouldPersistTaps="handled">
          {error ? <Alert tone="danger">{error}</Alert> : null}
          <View className="flex-row items-end gap-2">
            <View className="min-w-0 flex-1">
              <Input
                label="Nhãn mờ thì gõ mã hãng"
                value={typed}
                onChangeText={setTyped}
                autoCapitalize="characters"
                autoCorrect={false}
                editable={!busy}
                onSubmitEditing={() => { if (typed.trim() && read(typed)) setTyped(''); }}
              />
            </View>
            <Button size="md" variant="secondary" disabled={!typed.trim() || busy} onPress={() => { if (read(typed)) setTyped(''); }}>Thêm</Button>
          </View>
          {scanned.length > 0 ? (
            <View className="overflow-hidden rounded-lg border-[1.5px] border-frame bg-surface">
              {/* Kiện vừa quét ở trên cùng. */}
              {[...scanned].reverse().map(({ row, parcel }, index) => (
                <View key={parcelKey(row.shipmentId, parcel.parcelNo)} className={`flex-row items-center pl-3 ${index > 0 ? 'border-t border-line' : ''}`}>
                  <View className="min-w-0 flex-1 py-2">
                    <Text numberOfLines={1} className="font-mono">{parcel.carrierOrderCode}</Text>
                    <Text numberOfLines={1} className="text-sm text-ink-muted">Kiện {parcel.parcelNo} · {row.groupCode}</Text>
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Bỏ kiện ${parcel.carrierOrderCode ?? ''}`}
                    disabled={busy}
                    onPress={() => setKeys((current) => current.filter((key) => key !== parcelKey(row.shipmentId, parcel.parcelNo)))}
                    className="size-12 items-center justify-center active:opacity-70"
                  >
                    <X size={18} color={hex['ui-ink-muted']} />
                  </Pressable>
                </View>
              ))}
            </View>
          ) : null}
        </ScrollView>
        <View className="gap-3 border-t border-line bg-surface px-4 pt-3" style={{ paddingBottom: insets.bottom + 12 }}>
          {leaving ? (
            <>
              <Text>Chưa bàn giao {scanned.length} kiện vừa quét. Đóng thì phải quét lại.</Text>
              <View className="flex-row gap-3">
                <View className="flex-1"><Button size="md" variant="secondary" onPress={onClose}>Bỏ danh sách</Button></View>
                <View className="flex-1"><Button size="md" onPress={() => setLeaving(false)}>Quét tiếp</Button></View>
              </View>
            </>
          ) : (
            <Button loading={busy} disabled={scanned.length === 0} onPress={() => void submit()}>
              {scanned.length > 0 ? `Bàn giao ${scanned.length} kiện` : 'Bàn giao'}
            </Button>
          )}
        </View>
      </View>
    </Modal>
  );
}
