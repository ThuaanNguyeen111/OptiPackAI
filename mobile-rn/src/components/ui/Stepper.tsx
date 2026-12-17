import { View } from 'react-native';
import { Minus, Plus } from 'lucide-react-native';
import { useTheme } from '@/theme/theme';
import { Button } from './Button';
import { Text } from './Text';

/** Chọn số bằng −/+, nút 48 để bấm bằng ngón cái. */
export function Stepper({ value, max, label, onChange }: {
  value: number;
  max: number;
  label: string;
  onChange: (value: number) => void;
}): React.JSX.Element {
  const { hex } = useTheme();
  return (
    <View className="flex-row items-center gap-2">
      <Button variant="secondary" size="md" className="w-12 px-0" accessibilityLabel={`Giảm ${label}`} disabled={value <= 1}
        icon={<Minus size={20} color={hex['ui-ink']} />} onPress={() => onChange(value - 1)} />
      <Text accessibilityLabel={`${label}: ${value}`} accessibilityLiveRegion="polite" className="min-w-10 text-center text-xl font-semibold">
        {value}
      </Text>
      <Button variant="secondary" size="md" className="w-12 px-0" accessibilityLabel={`Tăng ${label}`} disabled={value >= max}
        icon={<Plus size={20} color={hex['ui-ink']} />} onPress={() => onChange(value + 1)} />
    </View>
  );
}
