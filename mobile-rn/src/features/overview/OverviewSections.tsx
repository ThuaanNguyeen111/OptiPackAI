import { useState, type ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { router, type Href } from 'expo-router';
import { ChevronDown, ChevronRight, ChevronUp } from 'lucide-react-native';
import { Alert } from '@/components/ui/Alert';
import { Card } from '@/components/ui/Card';
import { Text } from '@/components/ui/Text';
import { nativeRouteFor } from '@/features/notifications/notification-nav';
import { openWeb } from '@/features/web/web-store';
import { cn } from '@/lib/cn';
import { platformName } from '@/lib/platforms';
import { useTheme } from '@/theme/theme';
import type { DashboardActionQueue, DashboardSummary } from '@optipack/ops-core/dashboard';
import { beforeText, compare, comparedDays, comparisonText, sentence } from '@optipack/ops-core/dashboard-compare';
import { money as amount, num, percent as share, signed, vnd } from '@optipack/ops-core/dashboard-format';
import {
  operatingCosts, orderSteps, salesTiles, type DashboardMoney, type OrdersByDay, type OrderStep, type SalesTileKey, type TopProduct,
} from '@optipack/ops-core/dashboard-money';
import { OrdersChart } from './OrdersChart';
import { MONEY_NAMES, STAGE_CARDS, URGENT_TILES, moneySides, notCountedText, percent, type MoneyRow, type PackingReport, type Tile } from './overview-model';

/** Mở màn app nếu có, không thì trang web tương ứng. */
function go(path: string): void {
  const route = nativeRouteFor(path);
  if (route) router.push(route as Href);
  else openWeb(path);
}

function Block({ title, note, action, children }: { title: string; note?: string; action?: { label: string; path: string }; children: ReactNode }): React.JSX.Element {
  return (
    <Card className="gap-3 p-4">
      <View className="flex-row items-start justify-between gap-3">
        <View className="min-w-0 flex-1 gap-0.5">
          <Text accessibilityRole="header" className="text-base font-semibold">{title}</Text>
          {note ? <Text className="text-sm text-ink-subtle">{note}</Text> : null}
        </View>
        {action ? (
          <Pressable accessibilityRole="button" onPress={() => go(action.path)} hitSlop={12} className="active:opacity-70">
            <Text className="font-medium text-primary underline">{action.label}</Text>
          </Pressable>
        ) : null}
      </View>
      {children}
    </Card>
  );
}

function Line({ label, value, note, strong }: { label: string; value: string; note?: string; strong?: boolean }): React.JSX.Element {
  return (
    <View className="gap-0.5 border-t border-line pt-2">
      <View className="flex-row justify-between gap-3">
        <Text className={cn('min-w-0 flex-1', strong && 'font-semibold')}>{label}</Text>
        <Text className={cn('tabular-nums', strong ? 'font-bold' : 'font-medium')}>{value}</Text>
      </View>
      {note ? <Text className="text-sm text-ink-subtle">{note}</Text> : null}
    </View>
  );
}

/** Thanh ngang so độ lớn. */
function Meter({ part }: { part: number }): React.JSX.Element {
  const { hex } = useTheme();
  return (
    <View className="h-1.5 overflow-hidden rounded-full bg-surface-sunken">
      <View className="h-1.5 rounded-full" style={{ backgroundColor: hex['chart-placed'], width: `${String(Math.min(100, Math.max(0, part * 100)))}%` }} />
    </View>
  );
}

/** `days`: tên khoảng ngày so sánh, lấy từ `comparedDays`. */
const versus = (now: number, before: number, days: string, show = num): string => comparisonText(compare(now, before, show(before), days, true));

// ---------------------------------------------------------------- việc gấp

export function UrgentStrip({ queue }: { queue: DashboardActionQueue }): React.JSX.Element | null {
  const tiles = [...URGENT_TILES.danger.map((t) => ({ ...t, danger: true })), ...URGENT_TILES.warning.map((t) => ({ ...t, danger: false }))].filter((t) => queue[t.key] > 0);
  if (tiles.length === 0) return null;
  return (
    <View className="gap-2">
      <Text accessibilityRole="header" className="text-base font-semibold">Cần xử lý ngay</Text>
      <View className="flex-row flex-wrap gap-2">
        {tiles.map((tile) => (
          <Pressable
            key={tile.key}
            accessibilityRole="button"
            accessibilityLabel={`${tile.label}: ${String(queue[tile.key])}`}
            onPress={() => go(tile.path)}
            className={cn('min-h-12 flex-row items-center gap-2 rounded-lg border px-3 active:opacity-70', tile.danger ? 'border-danger bg-danger-soft' : 'border-warning bg-warning-soft')}
          >
            <Text className="text-lg font-bold tabular-nums">{queue[tile.key]}</Text>
            <Text>{tile.label}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

// ---------------------------------------------------------------- 4 ô kinh doanh

const TILE_LABELS: Record<SalesTileKey, string> = {
  placed: 'Doanh thu đặt hàng',
  delivered: 'Doanh thu đã giao',
  average: 'Giá trị trung bình mỗi đơn',
  units: 'Số món đã bán',
};

export function SalesTiles({ orders, split }: { orders: OrdersByDay; split: boolean }): React.JSX.Element {
  const { total } = orders;
  const days = comparedDays(orders.range, true);
  const notes: Record<SalesTileKey, string> = {
    placed: `${num(total.ordersCounted)} đơn hợp lệ, có thể chưa giao`,
    delivered: `${num(total.ordersDelivered)} đơn đã giao, đã trừ tiền hoàn`,
    average: 'Doanh thu đặt hàng chia số đơn hợp lệ',
    units: `Trong ${num(total.ordersCounted)} đơn hợp lệ`,
  };
  return (
    <View className="flex-row flex-wrap gap-3">
      {salesTiles(orders).map((tile) => {
        const text = (value: number) => (tile.key === 'units' ? num(value) : vnd(value));
        const c = compare(tile.value, tile.before, text(tile.before), days, true);
        return (
          <Card key={tile.key} className="basis-[46%] grow gap-1 p-3">
            <Text className="text-sm font-medium text-ink-muted">{TILE_LABELS[tile.key]}</Text>
            <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} className="text-xl font-bold tabular-nums">{text(tile.value)}</Text>
            <Text className={cn('text-sm font-medium', c.way === 'down' ? 'text-status-danger' : c.way === 'up' ? 'text-status-good' : 'text-ink-subtle')}>{sentence(comparisonText(c))}</Text>
            <Text className="text-xs text-ink-subtle">{notes[tile.key]}</Text>
            {split ? (
              <View className="mt-auto gap-1 border-t border-line pt-1.5">
                {([['AURELLE và Chợ Phiên', tile.ownStores], ['Lazada và Tiki', tile.marketplaces]] as const).map(([name, value]) => (
                  <View key={name}>
                    <Text className="text-xs text-ink-subtle">{name}</Text>
                    <Text className="text-sm font-medium tabular-nums">{text(value)}</Text>
                  </View>
                ))}
              </View>
            ) : null}
          </Card>
        );
      })}
    </View>
  );
}

// ---------------------------------------------------------------- khung tiền

export function MoneyCard({ money, platform, days }: { money: DashboardMoney; platform: string; days: string }): React.JSX.Element {
  const { hex } = useTheme();
  const title = 'Doanh thu và chi phí';
  if (money.platforms.length === 0) {
    return (
      <Block title={title}>
        <Text className="text-ink-muted">Không tính cho {platformName(platform)}. Khung này chỉ tính đơn AURELLE và Chợ Phiên.</Text>
      </Block>
    );
  }
  const { current, previous, notCounted } = money;
  const sides = moneySides(current.totals);
  const pending = notCountedText(notCounted);
  const side = (name: string, total: number, rows: MoneyRow[]) => (
    <View className="gap-2">
      <View className="flex-row justify-between gap-3">
        <Text className="font-semibold">{name}</Text>
        <Text className="font-bold tabular-nums">{signed(total)}</Text>
      </View>
      {rows.map((row) => (
        <Line
          key={row.line}
          label={MONEY_NAMES[row.line]}
          value={signed(row.amount)}
          note={row.line === 'return_shipping' && current.returnLoss.estimatedCount ? `${num(current.returnLoss.estimatedCount)} phiếu ước tính` : undefined}
        />
      ))}
    </View>
  );
  return (
    <Block title={title} note={`Chỉ gồm đơn ${money.platforms.map(platformName).join(' và ')}. Đơn vị: ₫`}>
      <View className="gap-1 rounded-md p-3" style={{ backgroundColor: hex.carton }}>
        <Text className="font-semibold text-[#152d35]">Còn lại sau phí vận chuyển và bao bì</Text>
        <Text numberOfLines={1} adjustsFontSizeToFit className="text-3xl font-bold tabular-nums text-[#152d35]">{vnd(current.totals.remaining)}</Text>
        <Text className="text-sm text-[#2f2a1c]">Chưa trừ giá nhập hàng và chi phí khác</Text>
        <Text className="text-sm text-[#2f2a1c]">{sentence(beforeText(vnd(previous.totals.remaining), days, true))}</Text>
      </View>
      <Line strong label={MONEY_NAMES.revenue} value={amount(current.totals.revenue)} note={`${num(current.deliveredOrders)} đơn đã giao, ${versus(current.totals.revenue, previous.totals.revenue, days, vnd)}`} />
      {side('Chi phí', sides.costTotal, sides.costs)}
      {side('Khoản bù đắp', sides.offsetTotal, sides.offsets)}
      {pending ? <Text className="text-sm text-ink-muted">Chưa ghi nhận: {pending}</Text> : null}
    </Block>
  );
}

// ---------------------------------------------------------------- đơn hàng

const STEP_NAMES: Record<OrderStep['key'], string> = { received: 'Nhận', packed: 'Đã đóng gói', shipped: 'Đã gửi đi', delivered: 'Đã giao' };

export function OrdersCard({ orders, chart, summary, report, today, viewed }: {
  orders: OrdersByDay;
  chart: OrdersByDay;
  summary: DashboardSummary | null;
  report: PackingReport | null;
  today: string;
  /** Khoảng ngày đang xem, vd. "20/12 – 26/12". */
  viewed: string;
}): React.JSX.Element {
  const { total, previous } = orders;
  const days = comparedDays(orders.range, true);
  const steps = orderSteps(total);
  return (
    <>
      <Block title="Đơn và doanh thu theo ngày" note={`${num(total.ordersReceived)} đơn nhận (${versus(total.ordersReceived, previous.ordersReceived, days)}), ${num(total.ordersDelivered)} đơn đã giao (${versus(total.ordersDelivered, previous.ordersDelivered, days)})`}>
        <OrdersChart days={chart.days} today={today} />
      </Block>
      <Block title={`Đơn nhận ${viewed} đã đi tới đâu`} note="Chỉ theo dõi các đơn nhận trong khoảng ngày đang chọn, tính tới lúc xem">
        {steps.map((step) => (
          <View key={step.key} className="gap-1.5">
            <View className="flex-row items-baseline justify-between gap-3">
              <Text className="font-medium">{STEP_NAMES[step.key]}</Text>
              <Text className="tabular-nums">
                <Text className="text-lg font-bold">{num(step.count)}</Text>
                {step.ofPrevious === null ? ' đơn' : ` đơn, ${share(step.ofPrevious, 1)} của bước trước`}
              </Text>
            </View>
            <Meter part={total.ordersReceived ? step.count / total.ordersReceived : 0} />
          </View>
        ))}
        {summary ? (
          <View className="gap-2">
            <Line label="Việc đã làm" value={viewed} strong note="Gồm cả đơn nhận từ trước, nên khác số ở trên" />
            <Line label="Đơn đã đóng gói" value={num(summary.costs.ordersPacked)} note={report ? `${num(report.parcels)} kiện, ${num(report.groups)} nhóm đơn` : undefined} />
            <Line label="Đơn đã gửi đi" value={num(summary.costs.ordersShipped)} note={`${num(summary.delivery.shipmentsCreated)} vận đơn`} />
            <Line label="Đơn đã giao" value={num(total.ordersDelivered)} note={`${num(summary.delivery.shipmentsDelivered)} vận đơn giao xong`} />
          </View>
        ) : null}
      </Block>
    </>
  );
}

export function PlatformsCard({ orders }: { orders: OrdersByDay }): React.JSX.Element | null {
  const rows = [...orders.total.byPlatform].filter((row) => row.platform).sort((a, b) => b.revenueNetVnd - a.revenueNetVnd || b.ordersReceived - a.ordersReceived);
  if (rows.length === 0) return null;
  const most = Math.max(1, ...rows.map((row) => row.revenueNetVnd));
  return (
    <Block title="Kết quả theo sàn" note="Doanh thu sau hoàn trả của đơn đã giao. Lazada và Tiki tính tổng tiền đơn, chưa trừ chi phí.">
      {rows.map((row) => (
        <View key={row.platform} className="gap-1.5 border-t border-line pt-2">
          <View className="flex-row justify-between gap-3">
            <Text className="font-medium">{platformName(row.platform)}</Text>
            <Text className="font-medium tabular-nums">{vnd(row.revenueNetVnd)}</Text>
          </View>
          <Meter part={row.revenueNetVnd / most} />
          <Text className="text-sm text-ink-subtle">Nhận {num(row.ordersReceived)}, giao {num(row.ordersDelivered)}, hủy {num(row.ordersCanceled)} ({share(row.ordersCanceled, row.ordersReceived)})</Text>
        </View>
      ))}
    </Block>
  );
}

export function CostsCard({ orders, costs }: { orders: OrdersByDay; costs: DashboardSummary['costs'] }): React.JSX.Element {
  const { shippingPerOrder, packagingPerOrder, rate } = operatingCosts(costs, orders);
  const days = comparedDays(orders.range, true);
  const text = (value: number | null) => (value === null ? 'Chưa có' : vnd(value));
  const before = (value: number | null, show: (v: number) => string) => beforeText(value === null ? null : show(value), days, true);
  return (
    <Block title="Chi phí vận hành mỗi đơn" note="Mọi sàn đang xem, tính theo ngày gửi và ngày đóng xong">
      <Line label="Phí vận chuyển hãng thu mỗi đơn" value={text(shippingPerOrder.value)} note={`${num(costs.ordersShipped)} đơn đã gửi, ${before(shippingPerOrder.before, vnd)}`} />
      <Line label="Bao bì mỗi đơn" value={text(packagingPerOrder.value)} note={`${num(costs.ordersPacked)} đơn đã đóng, ${before(packagingPerOrder.before, vnd)}`} />
      <Line label="Tỷ lệ chi phí trên doanh thu đặt hàng" value={percent(rate.value)} note={sentence(before(rate.before, (value) => percent(value)))} />
    </Block>
  );
}

export function TopProductsCard({ products, viewed }: { products: TopProduct[]; viewed: string }): React.JSX.Element {
  const most = Math.max(1, ...products.map((item) => item.quantity));
  return (
    <Block title="10 sản phẩm bán chạy" note={`Đơn đặt ${viewed}, không tính đơn hủy và chờ thanh toán`}>
      {products.length === 0 ? <Text className="text-ink-muted">Chưa bán được món nào {viewed}</Text> : products.map((item, i) => (
        <View key={item.sku} className="gap-1.5 border-t border-line pt-2">
          <View className="flex-row gap-3">
            <Text className="w-5 font-semibold tabular-nums text-ink-subtle">{i + 1}</Text>
            <View className="min-w-0 flex-1 gap-0.5">
              <Text numberOfLines={2} className="font-medium">{item.name || item.sku}</Text>
              {item.variation ? <Text className="text-sm text-ink-muted">{item.variation}</Text> : null}
              <Text className="font-mono text-xs text-ink-subtle">{item.sku}</Text>
            </View>
            <View className="items-end gap-0.5">
              <Text className="font-bold tabular-nums">{num(item.quantity)} món</Text>
              <Text className="text-sm tabular-nums text-ink-muted">{vnd(item.revenueVnd)}</Text>
              <Text className="text-xs text-ink-subtle">{num(item.orders)} đơn</Text>
            </View>
          </View>
          <Meter part={item.quantity / most} />
        </View>
      ))}
    </Block>
  );
}

// ---------------------------------------------------------------- vận hành

export function QualityCard({ summary, report, filtered }: { summary: DashboardSummary; report: PackingReport | null; filtered: boolean }): React.JSX.Element {
  const { express, delivery } = summary;
  return (
    <Block title="Chất lượng đóng gói và giao hàng">
      <Line label="Hỏa tốc đúng hẹn" value={percent(express.onTimeRate)} note={express.total === 0 ? 'Không phát sinh' : `${num(express.onTime)} đúng hẹn, ${num(express.late)} trễ, ${num(express.pending)} chưa đến hạn`} />
      <Line label="Giao lần đầu thành công" value={percent(delivery.firstAttemptSuccessRate)} note={delivery.avgDeliveryHours === null ? undefined : `Thời gian giao trung bình ${num(delivery.avgDeliveryHours, 1)} giờ`} />
      <Line label="Vận đơn hoàn về kho" value={num(delivery.returnedToWarehouse)} />
      <Line label="Sự cố hàng hóa khi đóng gói" value={report ? num(report.issues) : '—'} note={report ? undefined : filtered ? 'Chỉ có khi xem tất cả sàn' : 'Chưa tải được'} />
    </Block>
  );
}

const RETURN_TYPES: [string, string][] = [['return_refund', 'Trả hàng hoàn tiền'], ['refund_only', 'Chỉ hoàn tiền'], ['exchange', 'Đổi hàng']];

export function ReturnsCard({ returns, money, viewed }: { returns: OrdersByDay['returns']; money: DashboardMoney | null; viewed: string }): React.JSX.Element {
  const loss = money && money.platforms.length > 0 ? money.current.returnLoss : null;
  return (
    <Block title="Trả hàng" action={{ label: 'Mở phiếu', path: '/app/returns' }}>
      <View>
        <Text className="text-2xl font-bold tabular-nums">{num(returns.closed)} phiếu</Text>
        <Text className="text-sm text-ink-muted">{returns.rate === null ? `Chưa có đơn giao ${viewed}` : `${percent(returns.rate)} số đơn đã giao ${viewed} có trả hàng`}</Text>
      </View>
      {RETURN_TYPES.map(([type, name]) => <Line key={type} label={name} value={num(returns.byType.find((row) => row.type === type)?.count ?? 0)} />)}
      {loss ? <Line strong label="Lỗ do trả hàng" value={vnd(loss.totalVnd)} note={`${num(loss.count)} phiếu${loss.estimatedCount ? `, ${num(loss.estimatedCount)} phiếu ước tính` : ''}. Chỉ để xem, đã nằm trong khung tiền phía trên.`} /> : null}
    </Block>
  );
}

export function StockCard({ warehouse }: { warehouse: DashboardSummary['warehouse'] }): React.JSX.Element {
  return (
    <Block title="Kho và vật tư" note={`${num(warehouse.shortageSkuCount)} SKU thiếu, ${num(warehouse.outOfStockSkuCount)} SKU hết hàng`} action={{ label: 'Tồn kho', path: '/app/inventory' }}>
      {warehouse.shortageSkus.slice(0, 5).map((row) => (
        <View key={row.sku} className="flex-row justify-between gap-3 border-t border-line pt-2">
          <Text className="min-w-0 flex-1 font-mono">{row.sku}</Text>
          <Text className="tabular-nums text-ink-muted">thiếu {num(row.shortage)}, {num(row.groups)} nhóm</Text>
        </View>
      ))}
      {warehouse.materialsBelowReorder.length > 0 ? (
        <Alert tone="warning">Vật tư dưới mức đặt lại: {warehouse.materialsBelowReorder.map((m) => m.code).join(', ')}</Alert>
      ) : null}
    </Block>
  );
}

/** Để cuối trang và thu gọn được: đầu trang dành cho số kinh doanh. */
export function StagesSection({ queue }: { queue: DashboardActionQueue }): React.JSX.Element {
  const { hex } = useTheme();
  const [open, setOpen] = useState(false);
  const count = (rows: Tile[]) => rows.reduce((sum, row) => sum + queue[row.key], 0);
  const Chevron = open ? ChevronUp : ChevronDown;
  return (
    <Card className="p-4">
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)} className="min-h-12 flex-row items-center justify-between gap-3 active:opacity-70">
        <View className="min-w-0 flex-1 gap-0.5">
          <Text className="text-base font-semibold">Việc theo bước</Text>
          <Text className="text-sm text-ink-subtle">{STAGE_CARDS.map((stage) => `${stage.title} ${num(count(stage.rows))}`).join(', ')}</Text>
        </View>
        <Chevron size={20} color={hex['ui-ink-subtle']} />
      </Pressable>
      {open ? STAGE_CARDS.map((stage) => (
        <View key={stage.title} className="mt-3 border-t border-line pt-3">
          <Text className="font-semibold">{stage.title}</Text>
          {stage.rows.map((row) => (
            <Pressable key={row.key} accessibilityRole="button" onPress={() => go(row.path)} className="min-h-12 flex-row items-center justify-between gap-3 active:opacity-70">
              <Text className={cn(queue[row.key] === 0 && 'text-ink-subtle')}>{row.label}</Text>
              <View className="flex-row items-center gap-1">
                <Text className="font-medium tabular-nums">{queue[row.key]}</Text>
                <ChevronRight size={18} color={hex['ui-ink-subtle']} />
              </View>
            </Pressable>
          ))}
        </View>
      )) : null}
    </Card>
  );
}
