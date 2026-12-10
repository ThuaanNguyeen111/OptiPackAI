import { useLocalSearchParams } from 'expo-router';
import { Alert } from '@/components/ui/Alert';
import { useAuth } from '@/features/auth/auth-store';
import { StockBinScreen } from '@/features/stock/StockBinScreen';
import { cleanBinCode } from '@/features/stock/stock-model';
import { stockOwner } from '@/features/stock/stock-repository';
import { isId } from '@/lib/api/response';

export default function StockBinRoute() {
  const params = useLocalSearchParams<{ warehouseId?: string; binCode?: string }>();
  const owner = useAuth(stockOwner);
  const binCode = cleanBinCode(params.binCode);
  if (!owner || !isId(params.warehouseId) || !binCode) {
    return <Alert tone="danger" className="m-4">Không mở được ô kệ.</Alert>;
  }
  return <StockBinScreen key={`${owner}:${params.warehouseId}:${binCode}`} warehouseId={params.warehouseId} binCode={binCode} />;
}
