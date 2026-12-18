import { useEffect, useRef } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { cn } from '@/lib/cn';
import { Text } from './Text';

/** Nhiều tab trạng thái (vd 8 tab vận đơn) không vừa `Segmented`: cuộn ngang, tab đang chọn tự cuộn vào giữa tầm nhìn. */
export function ScrollTabs<T extends string>({ value, options, onChange }: {
  value: T;
  options: { value: T; label: string; count?: number }[];
  onChange: (value: T) => void;
}): React.JSX.Element {
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const offsets = useRef<Partial<Record<T, number>>>({});

  useEffect(() => {
    const x = offsets.current[value];
    if (x !== undefined) scroll.current?.scrollTo({ x: Math.max(0, x - 48), animated: true });
  }, [value]);

  return (
    <ScrollView ref={scroll} horizontal showsHorizontalScrollIndicator={false} accessibilityRole="tablist" contentContainerClassName="gap-2 px-4">
      {options.map((option) => {
        const on = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            onLayout={({ nativeEvent }) => { offsets.current[option.value] = nativeEvent.layout.x; }}
            onPress={() => onChange(option.value)}
            className={cn('h-10 flex-row items-center gap-1.5 rounded-full border px-4 active:opacity-70', on ? 'border-primary bg-primary' : 'border-frame bg-surface')}
          >
            <Text className={cn('font-medium', on ? 'text-on-primary' : 'text-ink-muted')}>{option.label}</Text>
            {option.count ? (
              <View className={cn('min-w-[20px] items-center rounded-full px-1.5', on ? 'bg-on-primary/20' : 'bg-surface-alt')}>
                <Text className={cn('text-xs font-semibold tabular-nums', on ? 'text-on-primary' : 'text-ink-muted')}>{String(option.count)}</Text>
              </View>
            ) : null}
          </Pressable>
        );
      })}
    </ScrollView>
  );
}
