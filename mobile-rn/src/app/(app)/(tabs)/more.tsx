import { View } from 'react-native';
import { router } from 'expo-router';
import { WebPage } from '@/components/WebPage';
import { Button } from '@/components/ui/Button';
import { useAuth } from '@/features/auth/auth-store';
import { stockOwner } from '@/features/stock/stock-repository';

/** Thêm = web đầy đủ menu (nút menu ở thanh trên). Người xem được kho giữ lối vào màn Kho native (quét camera). */
export default function MoreTab(): React.JSX.Element {
  const canViewStock = useAuth(stockOwner);
  return (
    <View className="flex-1">
      {canViewStock ? (
        <View className="border-b border-line bg-surface px-3 py-2">
          <Button variant="secondary" size="sm" onPress={() => router.push('/stock-overview')}>Kho (quét mã)</Button>
        </View>
      ) : null}
      <WebPage path="/app" />
    </View>
  );
}
