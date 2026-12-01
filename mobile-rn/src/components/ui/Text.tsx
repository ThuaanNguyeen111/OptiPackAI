import { Text as RNText, type TextProps } from 'react-native';
import { cn } from '@/lib/cn';

/** Chữ mặc định giống body của web: Inter 14px, màu ink. RN không kế thừa kiểu chữ từ View cha. */
export function Text({ className, ...props }: TextProps & { className?: string }): React.JSX.Element {
  return <RNText className={cn('font-normal text-sm text-ink', className)} {...props} />;
}
