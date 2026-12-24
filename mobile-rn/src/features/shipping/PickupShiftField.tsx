import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import { Check } from 'lucide-react-native';
import { Button } from '@/components/ui/Button';
import { Text } from '@/components/ui/Text';
import { cn } from '@/lib/cn';
import { useTheme } from '@/theme/theme';
import { shiftLabel } from '@optipack/ops-core/pickup-schedule';
import type { PickupShift } from '@optipack/ops-core/shipments';
import { shipping } from './shipping-repository';

/**
 * AOFP-771 — chọn ca hãng tới kho lấy hàng, mặc định ca sớm nhất còn nhận. Hãng không có ca thì không hiện gì;
 * không lấy được ca vẫn tạo được vận đơn. Đổi hãng: đặt `key` mới ở nơi gọi. `onChange` phải ổn định.
 */
export function PickupShiftField({ carrierCode, value, failedHint = '', onChange }: {
  carrierCode: string;
  value: PickupShift | null;
  /** Câu nói thêm khi không lấy được ca. */
  failedHint?: string;
  onChange: (shift: PickupShift | null) => void;
}): React.JSX.Element | null {
  const { hex } = useTheme();
  const [shifts, setShifts] = useState<PickupShift[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    shipping.pickupShifts(carrierCode).then(
      (list) => {
        if (!active) return;
        setShifts(list);
        setFailed(false);
        onChange(list[0] ?? null);
      },
      () => {
        if (!active) return;
        setShifts([]);
        setFailed(true);
      },
    );
    return () => {
      active = false;
      onChange(null);
    };
  }, [carrierCode, attempt, onChange]);

  if (shifts === null) return <Text className="text-ink-muted">Đang lấy ca lấy hàng…</Text>;
  if (failed) {
    return (
      <View className="gap-2">
        <Text className="text-ink-muted">Không lấy được ca lấy hàng của hãng.{failedHint}</Text>
        <Button variant="secondary" size="md" onPress={() => { setShifts(null); setAttempt(attempt + 1); }}>Lấy lại ca</Button>
      </View>
    );
  }
  if (shifts.length === 0) return null;
  return (
    <View className="gap-2">
      <Text accessibilityRole="header" className="text-base font-semibold">Ca hãng tới lấy</Text>
      <View accessibilityRole="radiogroup" className="gap-2">
        {shifts.map((shift) => {
          const on = shift.id === value?.id;
          return (
            <Pressable
              key={shift.id}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              onPress={() => onChange(shift)}
              className={cn('min-h-12 flex-row items-center gap-3 rounded-md border px-4 active:opacity-70', on ? 'border-primary bg-primary-soft' : 'border-frame bg-surface')}
            >
              <Text className="min-w-0 flex-1 text-base tabular-nums">{shiftLabel(shift)}</Text>
              {on ? <Check size={18} color={hex['ui-primary']} /> : null}
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}
