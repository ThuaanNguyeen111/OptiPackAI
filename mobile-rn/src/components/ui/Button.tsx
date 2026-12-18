import type { ReactNode } from 'react';
import { ActivityIndicator, Pressable, type PressableProps } from 'react-native';
import { cn } from '@/lib/cn';
import { useTheme, type ThemeHex } from '@/theme/theme';
import { isPlainText } from './plain-text';
import { Text } from './Text';

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'link';
type ButtonSize = 'sm' | 'md' | 'lg';

// Màu chép từ fe/src/components/ui/Button.tsx; `hover:` của web thành `active:` (lúc đang nhấn).
const variantClasses: Record<ButtonVariant, { box: string; text: string; spinner: keyof ThemeHex }> = {
  primary: { box: 'bg-primary active:bg-primary-hover', text: 'text-on-primary', spinner: 'ui-on-primary' },
  secondary: { box: 'border border-frame bg-surface active:bg-surface-alt', text: 'text-ink', spinner: 'ui-ink' },
  ghost: { box: 'active:bg-surface-alt', text: 'text-ink-muted', spinner: 'ui-ink-muted' },
  danger: { box: 'bg-danger active:opacity-90', text: 'text-on-danger', spinner: 'ui-on-danger' },
  link: { box: '', text: 'text-primary', spinner: 'ui-primary' },
};

// Mobile cao hơn web (32/36/40) để bấm bằng một tay.
const sizeClasses: Record<ButtonSize, string> = { sm: 'h-10 px-3', md: 'h-12 px-4', lg: 'h-[52px] px-5' };

type ButtonProps = Omit<PressableProps, 'children'> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Đang gửi: hiện vòng xoay, khoá bấm. */
  loading?: boolean;
  icon?: ReactNode;
  className?: string;
  children?: ReactNode;
};

export function Button({
  variant = 'primary',
  size = 'lg',
  loading = false,
  icon,
  className,
  children,
  disabled,
  ...props
}: ButtonProps): React.JSX.Element {
  const { hex } = useTheme();
  const v = variantClasses[variant];
  const off = Boolean(disabled) || loading;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: off, busy: loading }}
      disabled={off}
      className={cn(
        'flex-row items-center justify-center gap-2 rounded-md',
        variant === 'link' ? 'px-0' : sizeClasses[size],
        v.box,
        off && 'opacity-50',
        className,
      )}
      {...props}
    >
      {loading ? <ActivityIndicator size="small" color={hex[v.spinner]} /> : icon}
      {isPlainText(children) ? <Text className={cn('font-semibold text-base', v.text)}>{children}</Text> : children}
    </Pressable>
  );
}
