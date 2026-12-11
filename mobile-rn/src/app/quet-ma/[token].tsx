import { useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Alert } from '@/components/ui/Alert';
import { HandoffScanScreen } from '@/features/handoff/HandoffScanScreen';
import { scanTokenFromLink } from '@/features/handoff/handoff-model';

/** AOFP-545 — cùng đường dẫn với trang web `/quet-ma/<mã>` để App Links mở thẳng màn này. */
export default function HandoffScanRoute(): React.JSX.Element {
  const { token } = useLocalSearchParams<{ token?: string }>();
  const valid = typeof token === 'string' && scanTokenFromLink(`/quet-ma/${token}`) === token;
  if (!valid) {
    return (
      <SafeAreaView className="flex-1 bg-surface p-4">
        <Alert tone="danger">Mã nối không hợp lệ. Quét lại QR trên máy tính.</Alert>
      </SafeAreaView>
    );
  }
  return <HandoffScanScreen key={token} token={token} />;
}
