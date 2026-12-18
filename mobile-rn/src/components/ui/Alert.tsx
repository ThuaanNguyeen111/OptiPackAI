import type { ReactNode } from 'react';
import { View } from 'react-native';
import { AlertTriangle, CheckCircle2, Info, XCircle } from 'lucide-react-native';
import { cn } from '@/lib/cn';
import { useTheme, type ThemeHex } from '@/theme/theme';
import { isPlainText } from './plain-text';
import { Text } from './Text';

export type NoticeTone = 'success' | 'info' | 'warning' | 'danger';

// Chép từ fe/src/components/ui/tone-styles.ts.
const tones: Record<NoticeTone, { icon: typeof Info; box: string; color: keyof ThemeHex }> = {
  success: { icon: CheckCircle2, box: 'border-success/40 bg-success-soft', color: 'ui-success' },
  info: { icon: Info, box: 'border-info/40 bg-info-soft', color: 'ui-info' },
  warning: { icon: AlertTriangle, box: 'border-warning/40 bg-warning-soft', color: 'ui-warning' },
  danger: { icon: XCircle, box: 'border-danger/40 bg-danger-soft', color: 'ui-danger' },
};

/** Thông báo trong trang, theo fe/src/components/ui/Alert.tsx. */
export function Alert({
  tone = 'info',
  title,
  children,
  className,
}: {
  tone?: NoticeTone;
  title?: string;
  children?: ReactNode;
  className?: string;
}): React.JSX.Element {
  const { hex } = useTheme();
  const t = tones[tone];
  const Icon = t.icon;
  return (
    <View
      accessibilityRole={tone === 'danger' ? 'alert' : 'summary'}
      className={cn('flex-row items-start gap-3 rounded-lg border px-3 py-2.5', t.box, className)}
    >
      <Icon size={16} color={hex[t.color]} style={{ marginTop: 2 }} />
      <View className="min-w-0 flex-1">
        {title ? <Text className="font-semibold">{title}</Text> : null}
        {isPlainText(children) ? <Text className="text-ink-muted">{children}</Text> : children}
      </View>
    </View>
  );
}
