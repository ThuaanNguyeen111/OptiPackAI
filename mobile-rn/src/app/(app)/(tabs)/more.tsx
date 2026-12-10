import { View } from 'react-native';
import { router } from 'expo-router';
import { ComingSoon } from '@/components/ComingSoon';
import { Button } from '@/components/ui/Button';
import { useAuth } from '@/features/auth/auth-store';
import { stockOwner } from '@/features/stock/stock-repository';

export default function MoreTab(): React.JSX.Element {
  const canViewStock = useAuth(stockOwner);
  if (canViewStock) return (
    <View className="p-4">
      <Button variant="secondary" onPress={() => router.push('/stock-overview')}>Kho</Button>
    </View>
  );
  return <ComingSoon title="Thêm" phase={5} />;
}
