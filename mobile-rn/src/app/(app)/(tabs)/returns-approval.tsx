import { WebPage } from '@/components/WebPage';

/** Duyệt hoàn = trang trả hàng của web (Admin tự chuyển sang /app/admin/returns). */
export default function ReturnsApprovalTab(): React.JSX.Element {
  return <WebPage path="/app/returns" />;
}
