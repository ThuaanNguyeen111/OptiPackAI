import { useCallback, useMemo, useRef, useState } from 'react';
import { RefreshControl, ScrollView, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { ScrollTabs } from '@/components/ui/ScrollTabs';
import { Segmented } from '@/components/ui/Segmented';
import { Text } from '@/components/ui/Text';
import { errorMessage } from '@/lib/errors';
import { PLATFORM_OPTIONS } from '@/lib/platforms';
import type { DashboardSummary } from '@optipack/ops-core/dashboard';
import { comparedDays } from '@optipack/ops-core/dashboard-compare';
import { dayRange } from '@optipack/ops-core/dashboard-format';
import type { DashboardMoney, OrdersByDay } from '@optipack/ops-core/dashboard-money';
import { addDays, vnToday, type RangePreset } from '@optipack/ops-core/dashboard-range';
import { DateRangeSheet } from './DateRangeSheet';
import {
  CostsCard, MoneyCard, OrdersCard, PlatformsCard, QualityCard, ReturnsCard, SalesTiles, StagesSection, StockCard, TopProductsCard, UrgentStrip,
} from './OverviewSections';
import { RANGE_OPTIONS, overviewQueries, type PackingReport } from './overview-model';
import { overview } from './overview-repository';

type Loaded = {
  summary: DashboardSummary | null;
  orders: OrdersByDay | null;
  chart: OrdersByDay | null;
  money: DashboardMoney | null;
  report: PackingReport | null;
};

const PLATFORM_TABS = [{ value: '', label: 'Tất cả sàn' }, ...PLATFORM_OPTIONS];

/** Tổng quan: cùng số liệu và thứ tự với web, xếp một cột (AOFP-762). */
export function OverviewScreen(): React.JSX.Element {
  const [now, setNow] = useState(() => new Date());
  const today = vnToday(now);
  const [preset, setPreset] = useState<RangePreset>('7');
  const [custom, setCustom] = useState({ from: addDays(today, -13), to: today });
  const [platform, setPlatform] = useState('');
  const [choosing, setChoosing] = useState(false);
  const [data, setData] = useState<Loaded | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const loadId = useRef(0);

  const load = useCallback(async () => {
    const request = ++loadId.current;
    const at = new Date();
    const wanted = overviewQueries(preset, custom.from, custom.to, platform, at);
    if (!wanted) return;
    setLoading(true);
    setError('');
    // Một phần lỗi thì các phần khác vẫn hiện.
    let failure = '';
    const safe = <T,>(work: Promise<T>): Promise<T | null> => work.catch((err: unknown) => {
      failure = errorMessage(err);
      return null;
    });
    const orders = safe(overview.ordersByDay(wanted.query));
    const [summary, main, chart, money, report] = await Promise.all([
      safe(overview.summary(wanted.query)),
      orders,
      wanted.singleDay ? safe(overview.ordersByDay(wanted.chartQuery)) : orders,
      safe(overview.money(wanted.query)),
      platform ? Promise.resolve(null) : overview.packing(wanted.query),
    ]);
    if (request !== loadId.current) return;
    setNow(at);
    setData({ summary, orders: main, chart, money, report });
    setError(failure);
    setLoading(false);
  }, [preset, custom, platform]);

  useFocusEffect(useCallback(() => {
    void load();
    return () => { loadId.current++; };
  }, [load]));

  const range = useMemo(() => overviewQueries(preset, custom.from, custom.to, platform, now)?.range ?? null, [preset, custom, platform, now]);
  const change = (apply: () => void) => {
    setData(null); // số của khoảng cũ không được nằm dưới nhãn của khoảng mới
    apply();
  };
  const shown = data?.orders?.range ?? data?.summary?.range;
  const compared = comparedDays(shown, true);
  const viewed = range ? dayRange(range.firstDay, range.lastDay) : '';
  const updated = shown?.generatedAt ? new Date(shown.generatedAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }) : '';

  return (
    <ScrollView
      contentContainerClassName="gap-5 p-4 pb-10"
      refreshControl={<RefreshControl refreshing={loading && data !== null} onRefresh={() => void load()} />}
    >
      <View className="gap-3">
        <Segmented
          value={preset}
          options={RANGE_OPTIONS}
          onChange={(next) => (next === 'custom' ? setChoosing(true) : change(() => setPreset(next)))}
        />
        <View className="-mx-4">
          <ScrollTabs value={platform} options={PLATFORM_TABS} onChange={(next) => change(() => setPlatform(next))} />
        </View>
        {range ? (
          <Text className="text-sm text-ink-muted">
            {`Đang xem ${viewed}`}{shown?.previousFrom ? `, so với ${compared}` : ''}{updated ? `. Cập nhật ${updated}` : ''}
          </Text>
        ) : null}
        {preset === 'custom' ? <Button variant="secondary" size="sm" onPress={() => setChoosing(true)}>Đổi khoảng ngày</Button> : null}
      </View>

      {error ? (
        <View className="gap-2">
          <Alert tone="danger">{error}</Alert>
          <Button variant="secondary" size="md" onPress={() => void load()}>Tải lại</Button>
        </View>
      ) : null}
      {!data ? <Text className="py-10 text-center text-ink-muted">{loading ? 'Đang tải số liệu…' : ''}</Text> : (
        <>
          {data.summary ? <UrgentStrip queue={data.summary.actionQueue} /> : null}
          {data.orders ? <SalesTiles orders={data.orders} split={platform === ''} /> : null}
          {data.money ? <MoneyCard money={data.money} platform={platform} days={compared} /> : null}
          {data.orders && data.chart ? <OrdersCard orders={data.orders} chart={data.chart} summary={data.summary} report={data.report} today={today} viewed={viewed} /> : null}
          {data.orders ? <PlatformsCard orders={data.orders} /> : null}
          {data.orders && data.summary ? <CostsCard orders={data.orders} costs={data.summary.costs} /> : null}
          {data.orders ? <TopProductsCard products={data.orders.topProducts} viewed={viewed} /> : null}
          {data.summary ? <QualityCard summary={data.summary} report={data.report} filtered={platform !== ''} /> : null}
          {data.orders ? <ReturnsCard returns={data.orders.returns} money={data.money} viewed={viewed} /> : null}
          {data.summary ? <StockCard warehouse={data.summary.warehouse} /> : null}
          {data.summary ? <StagesSection queue={data.summary.actionQueue} /> : null}
        </>
      )}

      {choosing ? (
        <DateRangeSheet
          from={custom.from}
          to={custom.to}
          today={today}
          onClose={() => setChoosing(false)}
          onApply={(from, to) => {
            setChoosing(false);
            change(() => {
              setCustom({ from, to });
              setPreset('custom');
            });
          }}
        />
      ) : null}
    </ScrollView>
  );
}
