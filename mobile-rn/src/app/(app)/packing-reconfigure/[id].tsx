import { useLocalSearchParams } from 'expo-router';
import { Alert } from '@/components/ui/Alert';
import { ReconfigureScreen } from '@/features/packing/ReconfigureScreen';
import { isId } from '@/lib/api/response';

export default function PackingReconfigureRoute(): React.JSX.Element {
  const { id } = useLocalSearchParams<{ id?: string }>();
  if (!isId(id)) return <Alert tone="danger" className="m-4">Không mở được nhóm đơn.</Alert>;
  return <ReconfigureScreen key={id} id={id} />;
}
