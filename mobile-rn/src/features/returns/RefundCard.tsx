import { View } from 'react-native';
import { Card } from '@/components/ui/Card';
import { Text } from '@/components/ui/Text';
import { cn } from '@/lib/cn';
import { formatVnd } from '@/lib/format';
import { RETURN_REFUND_LABELS, type ReturnRequest } from '@optipack/ops-core/returns';

/** Tiền hoàn cho khách, như web (RefundSummary). Phiếu không hoàn tiền thì không hiện. */
export function RefundCard({ slip }: { slip: ReturnRequest }): React.JSX.Element | null {
  if (typeof slip.refundAmount !== 'number' || !slip.refundState || slip.refundState === 'none') return null;
  const done = slip.refundState === 'refunded';
  return (
    <Card className="gap-1 p-4">
      <View className="flex-row items-center justify-between gap-3">
        <Text className="font-medium">{RETURN_REFUND_LABELS[slip.refundState].vi} cho khách</Text>
        <Text className={cn('text-lg font-bold tabular-nums', done && 'text-success')}>{formatVnd(slip.refundAmount)}</Text>
      </View>
      <Text className="text-ink-muted">
        {done ? 'Không gồm phí vận chuyển.' : 'Không gồm phí vận chuyển. Ghi nhận khi kho lưu kết quả kiểm.'}
      </Text>
    </Card>
  );
}
