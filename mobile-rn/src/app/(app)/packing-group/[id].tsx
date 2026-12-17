import { useLocalSearchParams } from 'expo-router';
import { Alert } from '@/components/ui/Alert';
import { PackingGroupScreen } from '@/features/packing/PackingGroupScreen';
import { isId } from '@/lib/api/response';

export default function PackingGroupRoute(): React.JSX.Element {
  const { id } = useLocalSearchParams<{ id?: string }>();
  if (!isId(id)) return <Alert tone="danger" className="m-4">Không mở được nhóm đơn.</Alert>;
  return <PackingGroupScreen key={id} id={id} />;
}
