import { useLocalSearchParams } from 'expo-router';
import { Alert } from '@/components/ui/Alert';
import { OrderScreen } from '@/features/orders/OrderScreen';
import { isId } from '@/lib/api/response';

export default function OrderRoute(): React.JSX.Element {
  const { id } = useLocalSearchParams<{ id?: string }>();
  if (!isId(id)) return <Alert tone="danger" className="m-4">Không mở được đơn hàng.</Alert>;
  return <OrderScreen key={id} id={id} />;
}
