import { useLocalSearchParams } from 'expo-router';
import { Alert } from '@/components/ui/Alert';
import { ReturnScreen } from '@/features/returns/ReturnScreen';
import { isId } from '@/lib/api/response';

export default function ReturnRoute(): React.JSX.Element {
  const { id } = useLocalSearchParams<{ id?: string }>();
  if (!isId(id)) return <Alert tone="danger" className="m-4">Không mở được phiếu trả.</Alert>;
  return <ReturnScreen key={id} id={id} />;
}
