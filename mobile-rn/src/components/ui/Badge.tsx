import { View } from 'react-native';
import { MapPin, Zap, type LucideIcon } from 'lucide-react-native';
import { cn } from '@/lib/cn';
import { mixHex } from '@/lib/mix-hex';
import { useTheme, type ThemeHex } from '@/theme/theme';
import { Text } from './Text';

/** Tone của web (fe/src/lib/stage-colors.ts + styles/stages.css). */
const TONES = {
  pick: 'stage-pick',
  pack: 'stage-pack',
  ship: 'stage-ship',
  return: 'stage-return',
  danger: 'status-danger',
  warning: 'status-warning',
  success: 'status-good',
} as const satisfies Record<string, keyof ThemeHex>;

export type BadgeTone = keyof typeof TONES | 'default';

/** Nhãn trạng thái: nền nhạt của màu bước, chữ đậm hơn — cùng công thức màu với web. */
export function Badge({ tone = 'default', Icon, children }: { tone?: BadgeTone; Icon?: LucideIcon; children: string }): React.JSX.Element {
  const { hex } = useTheme();
  const base = tone === 'default' ? hex['ui-ink-muted'] : hex[TONES[tone]];
  const color = tone === 'default' ? base : mixHex(base, hex['tone-text-mix'], 0.68);
  return (
    // 24 = 14% độ đậm ở dạng hex.
    <View className="flex-row items-center gap-1 self-start rounded-xs px-2 py-0.5" style={{ backgroundColor: `${base}24` }}>
      {Icon ? <Icon size={13} color={color} /> : null}
      <Text className="text-xs font-semibold" style={{ color }}>{children}</Text>
    </View>
  );
}

export function ExpressBadge(): React.JSX.Element {
  return <Badge tone="warning" Icon={Zap}>Hỏa tốc</Badge>;
}

/** Mã ô kệ theo LocationBadge của trang Lấy hàng trên web. `large` cho ô đang phải đi tới. */
export function LocationBadge({ bin, large = false }: { bin: string | null; large?: boolean }): React.JSX.Element {
  const { hex } = useTheme();
  return (
    <View className={cn('max-w-full flex-row items-center gap-1.5 self-start rounded-md border px-2.5 py-0.5',
      large && 'gap-2 px-3 py-1', bin ? 'border-success/40 bg-success-soft' : 'border-warning/40 bg-warning-soft')}>
      <MapPin size={large ? 24 : 14} color={hex[bin ? 'ui-success' : 'ui-warning']} />
      <Text adjustsFontSizeToFit numberOfLines={1}
        className={cn('shrink font-semibold', bin ? 'font-mono text-success' : 'text-warning', large && 'text-3xl')}>
        {bin ?? 'Chưa gán ô'}
      </Text>
    </View>
  );
}
