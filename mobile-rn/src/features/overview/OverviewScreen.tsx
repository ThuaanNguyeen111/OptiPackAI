import { useCallback, useRef, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { router, useFocusEffect, type Href } from 'expo-router';
import { ChevronRight, TrendingDown, TrendingUp } from 'lucide-react-native';
import Svg, { G, Line, Rect, Text as SvgText } from 'react-native-svg';
import { Alert } from '@/components/ui/Alert';
import { Card } from '@/components/ui/Card';
import { Segmented } from '@/components/ui/Segmented';
import { Text } from '@/components/ui/Text';
import { nativeRouteFor } from '@/features/notifications/notification-nav';
import { openWeb } from '@/features/web/web-store';
import { cn } from '@/lib/cn';
import { errorMessage } from '@/lib/errors';
import { platformName } from '@/lib/platforms';
import { useTheme } from '@/theme/theme';
import type { DashboardSummary } from '@optipack/ops-core/dashboard';
import {
  RANGE_OPTIONS,
  STAGE_CARDS,
  URGENT_TILES,
  changeRate,
  chartMax,
  percent,
  rangeFor,
  type PackingReport,
  type RangePreset,
  type Tile,
} from './overview-model';
import { overview } from './overview-repository';

/** Mở màn app nếu có, không thì trang web tương ứng. */
function go(path: string): void {
  const route = nativeRouteFor(path);
  if (route) router.push(route as Href);
  else openWeb(path);
}

const RETURN_TYPE: Record<string, string> = { return_refund: 'Trả hàng hoàn tiền', refund_only: 'Chỉ hoàn tiền', exchange: 'Đổi hàng' };

export function OverviewScreen(): React.JSX.Element {
  const [preset, setPreset] = useState<RangePreset>('30d');
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [report, setReport] = useState<PackingReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const loadId = useRef(0);

  const load = useCallback(async () => {
    const request = ++loadId.current;
    setLoading(true);
    setError('');
    const range = rangeFor(preset, Date.now());
    try {
      const [next, packing] = await Promise.all([overview.summary(range), overview.packing(range)]);
      if (request !== loadId.current) return;
      setSummary(next);
      setReport(packing);
    } catch (err) {
      if (request === loadId.current) setError(errorMessage(err));
    } finally {
      if (request === loadId.current) setLoading(false);
    }
  }, [preset]);

  useFocusEffect(useCallback(() => {
    void load();
    return () => { loadId.current++; };
  }, [load]));

  return (
    <ScrollView
      contentContainerClassName="gap-4 p-4 pb-10"
      refreshControl={<RefreshControl refreshing={loading && summary !== null} onRefresh={() => void load()} />}
    >
      <Segmented value={preset} options={RANGE_OPTIONS} onChange={setPreset} />
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {!summary ? <Text className="text-ink-muted">{loading ? 'Đang tải số liệu…' : ''}</Text> : <Body summary={summary} report={report} />}
    </ScrollView>
  );
}

function Body({ summary, report }: { summary: DashboardSummary; report: PackingReport | null }): React.JSX.Element {
  const q = summary.actionQueue;
  const urgent = [...URGENT_TILES.danger.map((t) => ({ ...t, danger: true })), ...URGENT_TILES.warning.map((t) => ({ ...t, danger: false }))].filter((t) => q[t.key] > 0);
  const cur = summary.sales.current;
  const generated = summary.range.generatedAt ? new Date(summary.range.generatedAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }) : '';

  return (
    <>
      <Section title="Cần xử lý ngay" hint="Số hiện tại, không theo khoảng ngày">
        {urgent.length === 0 ? <Text className="text-ink-muted">Không có việc gấp.</Text> : (
          <View className="flex-row flex-wrap gap-3">
            {urgent.map((tile) => (
              <Pressable
                key={tile.key}
                accessibilityRole="button"
                accessibilityLabel={`${tile.label}: ${String(q[tile.key])}`}
                onPress={() => go(tile.path)}
                className={cn('min-h-12 basis-[47%] grow gap-1 rounded-lg border p-3 active:opacity-70', tile.danger ? 'border-danger bg-danger-soft' : 'border-warning bg-warning-soft')}
              >
                <Text className="text-2xl font-semibold tabular-nums">{q[tile.key]}</Text>
                <Text className="text-sm">{tile.label}</Text>
              </Pressable>
            ))}
          </View>
        )}
      </Section>

      <Section title="Việc theo bước">
        {STAGE_CARDS.map((stage) => <StageCard key={stage.title} title={stage.title} rows={stage.rows} queue={q} />)}
      </Section>

      <Section title="Hàng hóa trong kỳ" hint={generated ? `Cập nhật lúc ${generated}` : undefined}>
        <View className="flex-row flex-wrap gap-3">
          <Metric label="Đơn nhận" value={cur.ordersReceived} change={summary.sales.change.ordersReceived} hint={`${cur.ordersCanceled} đơn hủy (${percent(cur.cancelRate)})`} />
          <Metric label="Đơn đã đóng gói" value={summary.costs.ordersPacked} hint={report ? `${report.parcels} kiện · ${report.groups} nhóm đơn` : ''} />
          <Metric label="Đơn đã gửi đi" value={summary.costs.ordersShipped} hint={`${summary.delivery.shipmentsCreated} vận đơn`} />
          <Metric label="Đơn đã giao" value={cur.ordersDelivered} change={changeRate(cur.ordersDelivered, summary.sales.previous.ordersDelivered)} hint={`${summary.delivery.shipmentsDelivered} vận đơn giao thành công`} />
        </View>
      </Section>

      <Card className="gap-3 p-4">
        <Text className="text-base font-semibold">Đơn theo ngày</Text>
        <DailyChart daily={summary.sales.daily} />
      </Card>

      {summary.sales.byPlatform.length > 0 ? (
        <Card className="gap-3 p-4">
          <Text className="text-base font-semibold">Đơn theo sàn</Text>
          {summary.sales.byPlatform.map((row) => {
            const max = Math.max(1, ...summary.sales.byPlatform.map((p) => p.ordersReceived));
            return (
              <View key={row.platform} className="gap-1">
                <View className="flex-row justify-between gap-3">
                  <Text className="font-medium">{platformName(row.platform)}</Text>
                  <Text className="tabular-nums">{row.ordersReceived}</Text>
                </View>
                <View className="h-2 overflow-hidden rounded-full bg-surface-sunken">
                  <View className="h-2 rounded-full bg-primary" style={{ width: `${(row.ordersReceived / max) * 100}%` }} />
                </View>
                <Text className="text-sm text-ink-subtle">Đã giao {row.ordersDelivered} · hủy {row.ordersCanceled}</Text>
              </View>
            );
          })}
        </Card>
      ) : null}

      <View className="flex-row flex-wrap gap-3">
        <Kpi label="Hỏa tốc đúng hẹn" value={percent(summary.express.onTimeRate)} hint={summary.express.total === 0 ? 'Chưa có đơn hỏa tốc trong kỳ' : `${summary.express.onTime} đúng · ${summary.express.late} trễ · ${summary.express.pending} chưa tới hạn`} />
        <Kpi label="Giao lần đầu thành công" value={percent(summary.delivery.firstAttemptSuccessRate)} hint={summary.delivery.avgDeliveryHours === null ? `${summary.delivery.shipmentsDelivered}/${summary.delivery.shipmentsCreated}` : `Giao trung bình ${summary.delivery.avgDeliveryHours.toFixed(1).replace('.', ',')} giờ`} />
        <Kpi label="Vận đơn hoàn về kho" value={String(summary.delivery.returnedToWarehouse)} />
        <Kpi label="Sự cố hàng khi đóng gói" value={report ? String(report.issues) : '—'} />
      </View>

      <Pressable accessibilityRole="button" onPress={() => go('/app/returns')} className="active:opacity-70">
        <Card className="gap-2 p-4">
          <View className="flex-row items-center justify-between">
            <Text className="text-base font-semibold">Trả hàng</Text>
            <Text className="text-primary">Mở phiếu →</Text>
          </View>
          <Text className="text-2xl font-semibold tabular-nums">{summary.returns.customerRequests}</Text>
          <Text className="text-sm text-ink-muted">Hoàn trả thành công · tỷ lệ {percent(summary.returns.returnRate)}</Text>
          {summary.returns.byType.map((row) => (
            <View key={row.type} className="flex-row justify-between border-t border-line pt-2">
              <Text>{RETURN_TYPE[row.type] ?? row.type}</Text>
              <Text className="tabular-nums">{row.count}</Text>
            </View>
          ))}
        </Card>
      </Pressable>

      <Pressable accessibilityRole="button" onPress={() => go('/app/inventory')} className="active:opacity-70">
        <Card className="gap-2 p-4">
          <View className="flex-row items-center justify-between">
            <Text className="text-base font-semibold">Kho và vật tư</Text>
            <Text className="text-primary">Tồn kho →</Text>
          </View>
          <Text className="text-ink-muted">{summary.warehouse.shortageSkuCount} SKU thiếu · {summary.warehouse.outOfStockSkuCount} SKU hết hàng</Text>
          {summary.warehouse.shortageSkus.slice(0, 5).map((row) => (
            <View key={row.sku} className="flex-row justify-between gap-3 border-t border-line pt-2">
              <Text className="min-w-0 flex-1 font-mono">{row.sku}</Text>
              <Text className="tabular-nums text-ink-muted">thiếu {row.shortage} · {row.groups} nhóm</Text>
            </View>
          ))}
          {summary.warehouse.materialsBelowReorder.length > 0 ? (
            <Alert tone="warning">Vật tư dưới mức đặt lại: {summary.warehouse.materialsBelowReorder.map((m) => m.code).join(', ')}</Alert>
          ) : null}
        </Card>
      </Pressable>
    </>
  );
}

function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }): React.JSX.Element {
  return (
    <View className="gap-3">
      <View>
        <Text className="text-lg font-semibold">{title}</Text>
        {hint ? <Text className="text-sm text-ink-subtle">{hint}</Text> : null}
      </View>
      {children}
    </View>
  );
}

function StageCard({ title, rows, queue }: { title: string; rows: Tile[]; queue: DashboardSummary['actionQueue'] }): React.JSX.Element {
  const { hex } = useTheme();
  const total = rows.reduce((sum, row) => sum + queue[row.key], 0);
  const live = rows.filter((row) => queue[row.key] > 0);
  return (
    <Card className="gap-2 p-4">
      <View className="flex-row items-baseline justify-between">
        <Text className="text-base font-semibold">{title}</Text>
        <Text className="text-xl font-semibold tabular-nums">{total}</Text>
      </View>
      {live.length === 0 ? <Text className="text-ink-subtle">Không có việc.</Text> : live.map((row) => (
        <Pressable key={row.key} accessibilityRole="button" onPress={() => go(row.path)} className="min-h-11 flex-row items-center justify-between gap-3 border-t border-line active:opacity-70">
          <Text>{row.label}</Text>
          <View className="flex-row items-center gap-1">
            <Text className="font-medium tabular-nums">{queue[row.key]}</Text>
            <ChevronRight size={18} color={hex['ui-ink-subtle']} />
          </View>
        </Pressable>
      ))}
    </Card>
  );
}

function Metric({ label, value, change, hint }: { label: string; value: number; change?: number | null; hint: string }): React.JSX.Element {
  const { hex } = useTheme();
  const up = (change ?? 0) >= 0;
  return (
    <Card className="basis-[47%] grow gap-1 p-3">
      <Text className="text-sm text-ink-muted">{label}</Text>
      <View className="flex-row items-center gap-2">
        <Text className="text-2xl font-semibold tabular-nums">{value}</Text>
        {change !== undefined && change !== null ? (
          <View className="flex-row items-center gap-0.5">
            {up ? <TrendingUp size={16} color={hex['status-good']} /> : <TrendingDown size={16} color={hex['status-danger']} />}
            <Text className={cn('text-sm tabular-nums', up ? 'text-status-good' : 'text-status-danger')}>{percent(Math.abs(change))}</Text>
          </View>
        ) : null}
      </View>
      {hint ? <Text className="text-xs text-ink-subtle">{hint}</Text> : null}
    </Card>
  );
}

function Kpi({ label, value, hint }: { label: string; value: string; hint?: string }): React.JSX.Element {
  return (
    <Card className="basis-[47%] grow gap-1 p-3">
      <Text className="text-sm text-ink-muted">{label}</Text>
      <Text className="text-xl font-semibold tabular-nums">{value}</Text>
      {hint ? <Text className="text-xs text-ink-subtle">{hint}</Text> : null}
    </Card>
  );
}

const CHART_TOP = 8;
const CHART_HEIGHT = 140;
const AXIS = 28;

/** Cột đôi theo ngày: đơn nhận + đã giao. Trục Y 0 / nửa / đỉnh như web. */
function DailyChart({ daily }: { daily: DashboardSummary['sales']['daily'] }): React.JSX.Element {
  const { hex } = useTheme();
  const [width, setWidth] = useState(0);
  if (daily.length === 0) return <Text className="text-ink-muted">Chưa có đơn trong kỳ.</Text>;
  const max = chartMax(daily);
  const plot = Math.max(0, width - AXIS);
  const slot = daily.length > 0 ? plot / daily.length : 0;
  const bar = Math.max(1, Math.min(10, (slot - 2) / 2));
  const y = (value: number) => CHART_HEIGHT - (value / max) * CHART_HEIGHT;
  const dd = (date: string) => `${date.slice(8, 10)}/${date.slice(5, 7)}`;
  return (
    <View className="gap-2" onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
      {width > 0 ? (
        <Svg width={width} height={CHART_TOP + CHART_HEIGHT + 18} accessibilityLabel="Biểu đồ đơn nhận và đã giao theo ngày">
          {/* Chừa CHART_TOP để nhãn trục trên cùng không bị cắt. */}
          <G transform={`translate(0 ${String(CHART_TOP)})`}>
          {[0, max / 2, max].map((tick) => (
            <Line key={tick} x1={AXIS} x2={width} y1={y(tick)} y2={y(tick)} stroke={hex['ui-line']} strokeWidth={1} />
          ))}
          {[0, max / 2, max].map((tick) => (
            <SvgText key={`t${String(tick)}`} x={AXIS - 6} y={y(tick) + 4} fontSize={10} fill={hex['ui-ink-subtle']} textAnchor="end">{String(tick)}</SvgText>
          ))}
          {daily.map((day, index) => {
            const x = AXIS + index * slot + (slot - bar * 2) / 2;
            return (
              <G key={day.date}>
                <Rect x={x} y={y(day.ordersReceived)} width={bar} height={CHART_HEIGHT - y(day.ordersReceived)} fill={hex['stage-pick']} />
                <Rect x={x + bar} y={y(day.ordersDelivered)} width={bar} height={CHART_HEIGHT - y(day.ordersDelivered)} fill={hex['stage-ship']} />
              </G>
            );
          })}
          <SvgText x={AXIS} y={CHART_HEIGHT + 14} fontSize={10} fill={hex['ui-ink-subtle']}>{dd(daily[0].date)}</SvgText>
          <SvgText x={width} y={CHART_HEIGHT + 14} fontSize={10} fill={hex['ui-ink-subtle']} textAnchor="end">{dd(daily[daily.length - 1].date)}</SvgText>
        </G>
        </Svg>
      ) : null}
      <View className="flex-row gap-4">
        <Legend color={hex['stage-pick']} label="Đơn nhận" />
        <Legend color={hex['stage-ship']} label="Đã giao" />
      </View>
    </View>
  );
}

function Legend({ color, label }: { color: string; label: string }): React.JSX.Element {
  return (
    <View className="flex-row items-center gap-1.5">
      <View className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: color }} />
      <Text className="text-sm text-ink-muted">{label}</Text>
    </View>
  );
}
