import { useLocalSearchParams } from 'expo-router';
import { Alert } from '@/components/ui/Alert';
import { CreateShipmentScreen } from '@/features/shipping/CreateShipmentScreen';
import { isId } from '@/lib/api/response';

export default function CreateShipmentRoute(): React.JSX.Element {
  const { groupId } = useLocalSearchParams<{ groupId?: string }>();
  if (!isId(groupId)) return <Alert tone="danger" className="m-4">Không mở được nhóm đơn.</Alert>;
  return <CreateShipmentScreen key={groupId} groupId={groupId} />;
}
