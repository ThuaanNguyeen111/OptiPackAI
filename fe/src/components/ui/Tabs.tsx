import * as React from 'react'
import * as TabsPrimitive from '@radix-ui/react-tabs'
import { cn } from '../../lib/cn'

/** B14 — `line` (gạch chân) cho tab trang; `segmented` cho bộ lọc nhỏ. */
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
        'group/tabs flex max-w-full shrink-0 items-center overflow-x-auto overflow-y-hidden text-ink-muted',
        variant === 'line' ? 'gap-4 shadow-[inset_0_-1px_0_var(--ui-line)]' : 'w-fit gap-1 rounded-md bg-surface-alt p-1',
        className,
      )}
      {...props}
    />
  )
}

function TabsTrigger({
  className,
  children,
  count,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Trigger> & { count?: number }) {
  return (
    <TabsPrimitive.Trigger
      data-slot="tabs-trigger"
      className={cn(
        'inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 text-sm font-medium whitespace-nowrap transition-colors hover:text-ink',
        'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus disabled:pointer-events-none disabled:opacity-50',
        // gạch chân
        'group-data-[variant=line]/tabs:h-10 group-data-[variant=line]/tabs:border-b-2 group-data-[variant=line]/tabs:border-transparent',
        'group-data-[variant=line]/tabs:data-[state=active]:border-primary group-data-[variant=line]/tabs:data-[state=active]:text-primary',
        // phân đoạn
        'group-data-[variant=segmented]/tabs:h-7 group-data-[variant=segmented]/tabs:rounded-md group-data-[variant=segmented]/tabs:px-3',
        'group-data-[variant=segmented]/tabs:data-[state=active]:bg-surface group-data-[variant=segmented]/tabs:data-[state=active]:text-ink group-data-[variant=segmented]/tabs:data-[state=active]:shadow-sm',
        className,
      )}
      {...props}
    >
      {children}
      {count === undefined ? null : (
        <span className="rounded-full bg-surface-3 px-1.5 text-xs text-ink-muted tabular-nums">{count}</span>
      )}
    </TabsPrimitive.Trigger>
  )
}

function TabsContent({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.Content>) {
  return <TabsPrimitive.Content data-slot="tabs-content" className={cn('flex-1 outline-none', className)} {...props} />
}

export { Tabs, TabsList, TabsTrigger, TabsContent }
