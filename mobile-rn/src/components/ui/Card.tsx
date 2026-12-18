import type { ReactNode } from 'react';
import { View, type ViewProps } from 'react-native';
import { cn } from '@/lib/cn';
import { Text } from './Text';

/** Thẻ theo fe/src/components/ui/Card.tsx. */
export function Card({
  className,
  padded = false,
  ...props
}: ViewProps & { className?: string; padded?: boolean }): React.JSX.Element {
  return <View className={cn('rounded-lg border-[1.5px] border-frame bg-surface', padded && 'p-4', className)} {...props} />;
}

export function CardTitle({ className, children }: { className?: string; children: ReactNode }): React.JSX.Element {
  return <Text className={cn('font-bold text-lg', className)}>{children}</Text>;
}

export function CardDescription({ className, children }: { className?: string; children: ReactNode }): React.JSX.Element {
  return <Text className={cn('text-ink-muted', className)}>{children}</Text>;
}
