import { WebPage } from '@/components/WebPage';

/** Lịch sử = lịch sử thao tác của web (Admin tự chuyển sang /app/admin/history). */
export default function HistoryTab(): React.JSX.Element {
  return <WebPage path="/app/history" />;
}
