import { api } from '@/features/auth/auth-store';
import { mapDashboardSummary, type DashboardSummary } from '@optipack/ops-core/dashboard';
import { readPackingReport, type PackingReport } from './overview-model';

export const overview = {
  async summary(range: { from: string; to: string }): Promise<DashboardSummary> {
    const raw = await api.get<{ summary?: unknown }>('/dashboard/summary', { query: range });
    return mapDashboardSummary(raw.summary);
  },
  /** Số kiện + sự cố đóng gói; báo cáo là phần phụ nên lỗi thì trả null. */
  async packing(range: { from: string; to: string }): Promise<PackingReport | null> {
    try {
      return readPackingReport(await api.get('/packing/reports/summary', { query: range }));
    } catch {
      return null;
    }
  },
};
