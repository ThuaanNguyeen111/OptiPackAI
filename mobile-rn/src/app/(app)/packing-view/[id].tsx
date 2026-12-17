import { useLocalSearchParams } from 'expo-router';
import { Alert } from '@/components/ui/Alert';
import { PackingViewScreen } from '@/features/packing/PackingViewScreen';
import { isId } from '@/lib/api/response';

export default function PackingViewRoute(): React.JSX.Element {
  const { id, parcel, mode } = useLocalSearchParams<{ id?: string; parcel?: string; mode?: string }>();
  const no = Number(parcel);
  if (!isId(id) || !Number.isInteger(no) || no < 1) return <Alert tone="danger" className="m-4">Không mở được kiện.</Alert>;
  return <PackingViewScreen groupId={id} parcel={no} mode={mode === 'guide' ? 'guide' : '3d'} />;
}
