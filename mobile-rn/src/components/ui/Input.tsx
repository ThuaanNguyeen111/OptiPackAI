import { useState, type ReactNode } from 'react';
import { TextInput, View } from 'react-native';
import { cn } from '@/lib/cn';
import { useTheme } from '@/theme/theme';
import { Text } from './Text';

type InputProps = React.ComponentProps<typeof TextInput> & {
  label?: string;
  hint?: string;
  error?: string;
  /** Viền đỏ mà không có dòng lỗi dưới ô (lỗi đã nói ở chỗ khác, vd bong bóng của cú). */
  invalid?: boolean;
  /** Nút / icon cuối ô, vd hiện mật khẩu. */
  suffix?: ReactNode;
  className?: string;
};

/** Ô nhập theo fe/src/components/ui/control-styles.ts, cao 48 cho mobile. `ref` đi thẳng vào TextInput (React 19). */
export function Input({ label, hint, error, invalid, suffix, className, onFocus, onBlur, ...props }: InputProps): React.JSX.Element {
  const { hex } = useTheme();
  const [focused, setFocused] = useState(false);
  return (
    <View className="gap-1.5">
      {label ? <Text className="font-medium">{label}</Text> : null}
      <View
        className={cn(
          'h-12 flex-row items-center rounded-md border bg-surface',
          error || invalid ? 'border-danger' : focused ? 'border-focus' : 'border-line-strong',
        )}
      >
        <TextInput
          placeholderTextColor={hex['ui-ink-tertiary']}
          className={cn('h-full flex-1 px-3 py-0 font-normal text-base text-ink', className)}
          onFocus={(e) => {
            setFocused(true);
            onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            onBlur?.(e);
          }}
          aria-invalid={Boolean(error) || invalid}
          {...props}
        />
        {suffix ? <View className="pr-2">{suffix}</View> : null}
      </View>
      {error ? <Text className="text-danger">{error}</Text> : hint ? <Text className="text-ink-subtle">{hint}</Text> : null}
    </View>
  );
}
