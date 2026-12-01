import { Pressable, View } from 'react-native';
import { Check } from 'lucide-react-native';
import { cn } from '@/lib/cn';
import { useTheme } from '@/theme/theme';
import { Text } from './Text';

/** Ô tích + nhãn, vùng bấm cao 48. */
export function Checkbox({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
}): React.JSX.Element {
  const { hex } = useTheme();
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked }}
      onPress={() => onChange(!checked)}
      className="min-h-12 flex-row items-center gap-2"
    >
      <View
        className={cn(
          'size-5 items-center justify-center rounded-xs border',
          checked ? 'border-primary bg-primary' : 'border-line-strong bg-surface',
        )}
      >
        {checked ? <Check size={14} color={hex['ui-on-primary']} strokeWidth={3} /> : null}
      </View>
      <Text>{label}</Text>
    </Pressable>
  );
}
