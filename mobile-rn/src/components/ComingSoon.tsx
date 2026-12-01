import { View } from 'react-native';
import { Card, CardDescription, CardTitle } from '@/components/ui/Card';

/** Tab chưa chuyển từ app Flutter sang. Xoá khi màn thật xong. */
export function ComingSoon({ title, phase }: { title: string; phase: number }): React.JSX.Element {
  return (
    <View className="flex-1 p-4">
      <Card padded className="gap-1">
        <CardTitle>{title}</CardTitle>
        <CardDescription>Màn này đang được chuyển sang app mới (giai đoạn {phase}). Tạm thời dùng app cũ.</CardDescription>
      </Card>
    </View>
  );
}
