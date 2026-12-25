import { Pressable, View } from 'react-native';
import { cn } from '@/lib/cn';
import { Text } from './Text';

/** Chọn 1 trong vài lựa chọn (vd "Mã 6 số" / "Mã dự phòng"), kiểu tab `segmented` của web. */
export function Segmented<T extends string>({
  value,
  options,
  onChange,
  disabled,
}: {
  value: T;
  /** `disabled` = khóa riêng một lựa chọn (mờ, không bấm được). */
  options: { value: T; label: string; disabled?: boolean }[];
  onChange: (value: T) => void;
  disabled?: boolean;
}): React.JSX.Element {
  return (
    <View accessibilityRole="tablist" className="flex-row gap-1 rounded-lg border border-frame bg-surface p-1">
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value}
            accessibilityRole="tab"
            accessibilityState={{ selected: on, disabled: disabled || o.disabled }}
            disabled={disabled || o.disabled}
            onPress={() => onChange(o.value)}
            className={cn('h-10 flex-1 items-center justify-center rounded-md', on && 'bg-primary', o.disabled && 'opacity-40')}
          >
            <Text className={cn('font-medium', on ? 'text-on-primary' : 'text-ink-muted')}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}
