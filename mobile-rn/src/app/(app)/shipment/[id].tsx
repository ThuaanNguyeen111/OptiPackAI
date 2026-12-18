import { useLocalSearchParams } from 'expo-router';
import { Alert } from '@/components/ui/Alert';
import { ShipmentScreen } from '@/features/shipping/ShipmentScreen';
import { isId } from '@/lib/api/response';

export default function ShipmentRoute(): React.JSX.Element {
  const { id } = useLocalSearchParams<{ id?: string }>();
  if (!isId(id)) return <Alert tone="danger" className="m-4">Không mở được vận đơn.</Alert>;
  return <ShipmentScreen key={id} id={id} />;
}
