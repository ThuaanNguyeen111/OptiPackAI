import { useLocalSearchParams } from 'expo-router';
import { Alert } from '@/components/ui/Alert';
import { useAuth } from '@/features/auth/auth-store';
import { PickGroupScreen } from '@/features/picking/PickGroupScreen';
import { isId } from '@/features/picking/picking-model';
import { pickingOwner } from '@/features/picking/picking-repository';

export default function PickGroupRoute(): React.JSX.Element {
  const { groupId } = useLocalSearchParams<{ groupId?: string }>();
  const owner = useAuth(pickingOwner);
  if (!owner || !isId(groupId)) return <Alert tone="danger" className="m-4">Không mở được lượt lấy hàng.</Alert>;
  return <PickGroupScreen key={`${owner}:${groupId}`} owner={owner} groupId={groupId} />;
}
