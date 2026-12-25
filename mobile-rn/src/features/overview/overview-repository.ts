import { api } from '@/features/auth/auth-store';
import { mapDashboardSummary, type DashboardSummary } from '@optipack/ops-core/dashboard';
import { mapDashboardMoney, mapOrdersByDay, type DashboardMoney, type OrdersByDay } from '@optipack/ops-core/dashboard-money';
import { readPackingReport, type ApiRange, type PackingReport } from './overview-model';

export const overview = {
  async summary(range: ApiRange): Promise<DashboardSummary> {
    const raw = await api.get<{ summary?: unknown }>('/dashboard/summary', { query: range });
    return mapDashboardSummary(raw.summary);
  },
  async ordersByDay(range: ApiRange): Promise<OrdersByDay> {
    return mapOrdersByDay(await api.get('/dashboard/orders-by-day', { query: range }));
  },
  async money(range: ApiRange): Promise<DashboardMoney> {
    const raw = await api.get<{ money?: unknown }>('/dashboard/money', { query: range });
    return mapDashboardMoney(raw.money);
  },
  /** Báo cáo đóng gói không tách được theo sàn; là phần phụ nên lỗi thì trả null. */
  async packing({ from, to }: ApiRange): Promise<PackingReport | null> {
    try {
      return readPackingReport(await api.get('/packing/reports/summary', { query: { from, to } }));
    } catch {
      return null;
    }
  },
};
