import { View } from 'react-native';
import { Text } from '@/components/ui/Text';
import { cn } from '@/lib/cn';

/** Một dòng «nhãn — giá trị» trong thẻ chi tiết; giá trị rỗng thì không vẽ. */
export function Field({ label, value, mono = false }: { label: string; value: string; mono?: boolean }): React.JSX.Element | null {
  if (!value) return null;
  return (
    <View className="flex-row gap-3">
      <Text className="w-28 text-ink-muted">{label}</Text>
      <Text className={cn('min-w-0 flex-1', mono && 'font-mono')}>{value}</Text>
    </View>
  );
}
