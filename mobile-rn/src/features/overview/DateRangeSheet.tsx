import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { ChevronLeft, ChevronRight } from 'lucide-react-native';
import { Button } from '@/components/ui/Button';
import { Sheet } from '@/components/ui/Sheet';
import { Text } from '@/components/ui/Text';
import { cn } from '@/lib/cn';
import { useTheme } from '@/theme/theme';
import { dayRange } from '@optipack/ops-core/dashboard-format';
import { monthGrid, pickDay, shiftMonth } from './overview-model';

const WEEKDAYS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];

/** Chọn từ ngày đến ngày trên lịch tháng; không cần thư viện native. */
export function DateRangeSheet({ from, to, today, onApply, onClose }: {
  from: string;
  to: string;
  today: string;
  onApply: (from: string, to: string) => void;
  onClose: () => void;
}): React.JSX.Element {
  const { hex } = useTheme();
  const [picked, setPicked] = useState<{ from: string; to: string | null }>({ from, to });
  const [month, setMonth] = useState(to.slice(0, 7));
  const end = picked.to ?? picked.from;
  const atLatest = month >= today.slice(0, 7);
  return (
    <Sheet title="Chọn khoảng ngày" onClose={onClose}>
      <View className="flex-row items-center justify-between">
        <Pressable accessibilityRole="button" accessibilityLabel="Tháng trước" onPress={() => setMonth(shiftMonth(month, -1))} className="h-12 w-12 items-center justify-center rounded-md active:bg-surface-alt">
          <ChevronLeft size={22} color={hex['ui-ink']} />
        </Pressable>
        <Text className="text-base font-semibold">Tháng {Number(month.slice(5))}/{month.slice(0, 4)}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Tháng sau" accessibilityState={{ disabled: atLatest }} disabled={atLatest} onPress={() => setMonth(shiftMonth(month, 1))} className={cn('h-12 w-12 items-center justify-center rounded-md active:bg-surface-alt', atLatest && 'opacity-40')}>
          <ChevronRight size={22} color={hex['ui-ink']} />
        </Pressable>
      </View>
      <View>
        <View className="flex-row">
          {WEEKDAYS.map((name) => <Text key={name} className="flex-1 pb-1 text-center text-sm text-ink-subtle">{name}</Text>)}
        </View>
        <View className="flex-row flex-wrap">
          {monthGrid(month).map((day, i) => {
            if (!day) return <View key={`x${String(i)}`} className="h-11 w-[14.28%]" />;
            const edge = day === picked.from || day === picked.to;
            const inside = day > picked.from && day < end;
            const off = day > today;
            return (
              <Pressable
                key={day}
                accessibilityRole="button"
                accessibilityLabel={`Ngày ${String(Number(day.slice(8)))} tháng ${String(Number(day.slice(5, 7)))}`}
                accessibilityState={{ selected: edge || inside, disabled: off }}
                disabled={off}
                onPress={() => setPicked(pickDay(picked, day))}
                className={cn('h-11 w-[14.28%] items-center justify-center', inside && 'bg-primary-soft', edge && 'rounded-md bg-primary', off && 'opacity-40')}
              >
                <Text className={cn('text-base tabular-nums', edge ? 'font-semibold text-on-primary' : day === today && 'font-semibold')}>{Number(day.slice(8))}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>
      <Text className="text-ink-muted">{picked.to ? `Xem ${dayRange(picked.from, picked.to)}` : 'Chọn ngày cuối, hoặc bấm Xem để xem riêng ngày này'}</Text>
      <Button onPress={() => onApply(picked.from, end)}>Xem</Button>
    </Sheet>
  );
}
