import { useLocalSearchParams } from 'expo-router';
import { Alert } from '@/components/ui/Alert';
import { useAuth } from '@/features/auth/auth-store';
import { InspectReturnScreen } from '@/features/warehouse-returns/InspectReturnScreen';
import { warehouseReturnsOwner } from '@/features/warehouse-returns/warehouse-returns-repository';
import { isId } from '@/lib/api/response';

export default function InspectReturnRoute(): React.JSX.Element {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const owner = useAuth(warehouseReturnsOwner);
  if (!owner || !isId(id)) return <Alert tone="danger" className="m-4">Không mở được phiếu để kiểm.</Alert>;
  return <InspectReturnScreen key={`${owner}:${id}`} id={id} />;
}
