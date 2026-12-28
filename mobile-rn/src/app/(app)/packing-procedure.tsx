import { useLocalSearchParams } from 'expo-router';
import { ProcedureScreen } from '@/features/packing/ProcedureScreen';
import { isId } from '@/lib/api/response';

export default function PackingProcedureRoute(): React.JSX.Element {
  const { warehouse } = useLocalSearchParams<{ warehouse?: string }>();
  return <ProcedureScreen warehouse={isId(warehouse) ? warehouse : undefined} />;
}
