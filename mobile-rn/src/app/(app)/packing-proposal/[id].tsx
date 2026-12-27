import { useLocalSearchParams } from 'expo-router';
import { Alert } from '@/components/ui/Alert';
import { StepProposalScreen } from '@/features/packing/StepProposalScreen';
import { isId } from '@/lib/api/response';

export default function PackingProposalRoute(): React.JSX.Element {
  const { id, parcel } = useLocalSearchParams<{ id?: string; parcel?: string }>();
  const parcelNo = Number(parcel);
  if (!isId(id) || !Number.isInteger(parcelNo) || parcelNo < 1) return <Alert tone="danger" className="m-4">Không mở được kiện.</Alert>;
  return <StepProposalScreen key={`${id}-${String(parcelNo)}`} id={id} parcelNo={parcelNo} />;
}
