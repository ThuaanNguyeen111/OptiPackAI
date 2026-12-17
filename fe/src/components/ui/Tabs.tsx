import * as React from 'react'
import * as TabsPrimitive from '@radix-ui/react-tabs'
import { cn } from '../../lib/cn'

/**
 * B14 — `line` (gạch chân) cho tab trang; `segmented` cho bộ lọc nhỏ. Màn rộng: tab luôn hiện đủ, hết chỗ thì xuống dòng.
 * Màn điện thoại (< 640px): một hàng vuốt ngang — xuống dòng ở đó chiếm nửa màn hình (AOFP-512).
 */
type TabsVariant = 'line' | 'segmented'

function Tabs({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.Root>) {
  return <TabsPrimitive.Root data-slot="tabs" className={cn('flex flex-col gap-3', className)} {...props} />
}

function TabsList({
  className,
  variant = 'line',
  ...props
}: React.ComponentProps<typeof TabsPrimitive.List> & { variant?: TabsVariant }) {
  return (
    <TabsPrimitive.List
      data-slot="tabs-list"
      data-variant={variant}
      className={cn(
        'group/tabs flex max-w-full shrink-0 flex-wrap items-center text-ink-muted',
        'max-sm:flex-nowrap max-sm:overflow-x-auto max-sm:overflow-y-hidden max-sm:[scrollbar-width:none]',
        variant === 'line' ? 'gap-4 border-b border-frame' : 'w-fit gap-1 rounded-lg border border-frame bg-surface p-1',
        className,
      )}
      {...props}
    />
  )
}

const COUNT_TONES = {
  default: 'bg-surface-3 text-ink-muted',
  warning: 'bg-warning-soft text-warning',
  danger: 'bg-danger-soft text-danger',
} as const

function TabsTrigger({
  className,
  children,
  count,
  countTone = 'default',
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Trigger> & {
  /** Số hiện trong chip; chuỗi khi cần ghi chú như "200+". */
  count?: number | string
  /** Màu chip số đếm: `warning` / `danger` cho tab đang có việc cần xử lý. */
  countTone?: keyof typeof COUNT_TONES
}) {
  return (
    <TabsPrimitive.Trigger
      data-slot="tabs-trigger"
      className={cn(
        'inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 text-sm font-medium whitespace-nowrap transition-colors hover:text-ink',
        'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus disabled:pointer-events-none disabled:opacity-50',
        // gạch chân
        'group-data-[variant=line]/tabs:-mb-px group-data-[variant=line]/tabs:h-10 group-data-[variant=line]/tabs:border-b-3 group-data-[variant=line]/tabs:border-transparent',
        'group-data-[variant=line]/tabs:data-[state=active]:border-primary group-data-[variant=line]/tabs:data-[state=active]:font-semibold group-data-[variant=line]/tabs:data-[state=active]:text-ink',
        // phân đoạn
        'group-data-[variant=segmented]/tabs:h-7 group-data-[variant=segmented]/tabs:rounded-md group-data-[variant=segmented]/tabs:px-3',
        'group-data-[variant=segmented]/tabs:data-[state=active]:bg-primary group-data-[variant=segmented]/tabs:data-[state=active]:text-on-primary',
        className,
      )}
      {...props}
    >
      {children}
      {count === undefined ? null : (
        <span className={cn('rounded-full px-1.5 text-xs font-semibold tabular-nums', COUNT_TONES[countTone])}>{count}</span>
      )}
    </TabsPrimitive.Trigger>
  )
}

function TabsContent({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.Content>) {
  return <TabsPrimitive.Content data-slot="tabs-content" className={cn('flex-1 outline-none', className)} {...props} />
}

export { Tabs, TabsList, TabsTrigger, TabsContent }
