import { WebPage } from '@/components/WebPage';

/** Hoàn hàng = thẻ Hoàn hàng ở trang kho của web (nhận, kiểm hàng hoàn). */
export default function WarehouseReturnsTab(): React.JSX.Element {
  return <WebPage path="/app/warehouse?tab=returns" />;
}
