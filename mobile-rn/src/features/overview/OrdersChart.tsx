import { useRef, useState } from 'react';
import { ScrollView, View } from 'react-native';
import Svg, { G, Line, Rect, Text as SvgText } from 'react-native-svg';
import { Segmented } from '@/components/ui/Segmented';
import { Text } from '@/components/ui/Text';
import { useTheme } from '@/theme/theme';
import { dayMonth, num, vnd, weekday } from '@optipack/ops-core/dashboard-format';
import type { OrdersDay } from '@optipack/ops-core/dashboard-money';
import { chartScale, dayBars, peakDay, showsDate, type ChartUnit } from './overview-model';

const AXIS = 30;
const TOP = 34;
const PLOT = 150;
const BOTTOM = 36;
/** Chỗ cho một ngày: số tiền ("12,5") dài hơn số đơn nên cần rộng hơn. */
const MIN_SLOT: Record<ChartUnit, number> = { orders: 40, money: 56 };

/** Đơn và doanh thu theo ngày. Kỳ dài cuộn ngang được; số của ngày đang chạm hiện dưới biểu đồ để ngón tay không che. */
export function OrdersChart({ days, today }: { days: OrdersDay[]; today: string }): React.JSX.Element {
  const { hex } = useTheme();
  const [width, setWidth] = useState(0);
  const [unit, setUnit] = useState<ChartUnit>('orders');
  const [selected, setSelected] = useState<string | null>(null);
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);

  const bars = days.map((day) => dayBars(day, unit));
  const { max, ticks } = chartScale(Math.max(0, ...bars.flat()), unit === 'orders');
  const peak = peakDay(days, unit);
  const slot = Math.max(MIN_SLOT[unit], days.length ? (width - AXIS) / days.length : 0);
  const chartWidth = slot * days.length;
  const bar = Math.min(18, slot * 0.36);
  const y = (value: number) => TOP + PLOT * (1 - value / max);
  // Ngày bằng 0 không vẽ cột; số nhỏ vẫn có vạch tối thiểu 2 điểm.
  const height = (value: number) => (value > 0 ? Math.max(2, (value / max) * PLOT) : 0);
  const active = days.find((day) => day.date === selected);
  const colors = [hex['chart-placed'], hex['chart-delivered']];
  const names = unit === 'orders' ? ['Đơn nhận', 'Đã giao'] : ['Doanh thu đặt hàng', 'Doanh thu đã giao'];

  return (
    <View className="gap-3">
      <Segmented value={unit} options={[{ value: 'orders', label: 'Số đơn' }, { value: 'money', label: 'Số tiền' }]} onChange={setUnit} />
      <View className="flex-row flex-wrap gap-x-4 gap-y-1">
        {names.map((name, i) => (
          <View key={name} className="flex-row items-center gap-1.5">
            <View className="h-2.5 w-2.5 rounded-xs" style={{ backgroundColor: colors[i] }} />
            <Text className="text-sm text-ink-muted">{name}</Text>
          </View>
        ))}
        {unit === 'money' ? <Text className="text-sm text-ink-subtle">Đơn vị: triệu ₫</Text> : null}
      </View>
      <View className="flex-row" onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
        {width > 0 && peak === null ? (
          <Text className="flex-1 py-10 text-center text-ink-muted">Không có đơn nào trong {days.length} ngày này</Text>
        ) : width > 0 ? (
          <>
            <View className="shrink-0" style={{ width: AXIS }}>
              <Svg width={AXIS} height={TOP + PLOT + BOTTOM}>
              {ticks.map((tick) => (
                <SvgText key={tick} x={AXIS - 6} y={y(tick) + 4} fontSize={11} fill={hex['ui-ink-subtle']} textAnchor="end">{num(tick, 1)}</SvgText>
              ))}
              </Svg>
            </View>
            <ScrollView
              className="flex-1"
              ref={scroll}
              horizontal
              scrollEnabled={chartWidth > width - AXIS + 1}
              showsHorizontalScrollIndicator={false}
              onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: false })}
            >
              <Svg width={chartWidth} height={TOP + PLOT + BOTTOM} accessibilityLabel={`Biểu đồ ${names.join(' và ')} theo ngày`}>
                {ticks.map((tick) => <Line key={tick} x1={0} x2={chartWidth} y1={y(tick)} y2={y(tick)} stroke={hex[tick ? 'ui-line' : 'ui-line-strong']} strokeWidth={1} />)}
                {days.map((day, i) => {
                  const middle = i * slot + slot / 2;
                  const isPeak = i === peak;
                  const on = day.date === selected;
                  return (
                    <G key={day.date}>
                      {on ? <Rect x={i * slot} y={0} width={slot} height={TOP + PLOT + BOTTOM} rx={4} fill={hex['ui-surface-alt']} /> : null}
                      {bars[i].map((value, k) => {
                        const h = height(value);
                        const x = middle + (k ? 1 : -1 - bar);
                        return (
                          <G key={k}>
                            {h ? <Rect x={x} y={TOP + PLOT - h} width={bar} height={h} rx={2} fill={colors[k]} /> : null}
                            <SvgText x={x + bar / 2} y={TOP + PLOT - h - 4} fontSize={11} fill={hex['ui-ink']} textAnchor="middle">{num(value, 1)}</SvgText>
                          </G>
                        );
                      })}
                      {isPeak ? <SvgText x={Math.min(chartWidth - 26, Math.max(26, middle))} y={12} fontSize={11} fontWeight="700" fill={hex['ui-ink']} textAnchor="middle">Cao nhất</SvgText> : null}
                      <SvgText x={middle} y={TOP + PLOT + 15} fontSize={11} fontWeight={day.date === today ? '700' : '400'} fill={hex['ui-ink-muted']} textAnchor="middle">
                        {day.date === today ? 'Nay' : weekday(day.date, true, true)}
                      </SvgText>
                      {showsDate(i, days.length) || on ? <SvgText x={middle} y={TOP + PLOT + 30} fontSize={11} fill={hex['ui-ink-subtle']} textAnchor="middle">{dayMonth(day.date)}</SvgText> : null}
                      <Rect
                        x={i * slot} y={0} width={slot} height={TOP + PLOT + BOTTOM} fill="transparent"
                        onPress={() => setSelected(on ? null : day.date)}
                        accessibilityLabel={`${weekday(day.date, true)} ${dayMonth(day.date)}: nhận ${String(day.ordersReceived)}, giao ${String(day.ordersDelivered)}`}
                      />
                    </G>
                  );
                })}
              </Svg>
            </ScrollView>
          </>
        ) : null}
      </View>
      {active ? (
        <View className="gap-1.5 rounded-md bg-surface-alt p-3">
          <Text className="font-semibold">{active.date === today ? 'Hôm nay' : weekday(active.date, true)}, {dayMonth(active.date)}</Text>
          <Pair label="Đơn nhận" value={num(active.ordersReceived)} />
          <Pair label="Đã giao" value={num(active.ordersDelivered)} />
          <Pair label="Doanh thu đặt hàng" value={vnd(active.receivedVnd)} />
          <Pair label="Doanh thu đã giao" value={vnd(active.revenueNetVnd)} />
          <Pair label="Đơn hủy" value={num(active.whereNow.canceled)} />
        </View>
      ) : peak !== null ? <Text className="text-sm text-ink-subtle">Chạm một ngày để xem chi tiết</Text> : null}
    </View>
  );
}

function Pair({ label, value }: { label: string; value: string }): React.JSX.Element {
  return (
    <View className="flex-row justify-between gap-3">
      <Text className="text-ink-muted">{label}</Text>
      <Text className="font-medium tabular-nums">{value}</Text>
    </View>
  );
}
