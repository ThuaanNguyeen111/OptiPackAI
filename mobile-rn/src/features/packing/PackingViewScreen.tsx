import { useState } from 'react';
import { View } from 'react-native';
import { EmbedView } from '@/components/EmbedView';
import { Segmented } from '@/components/ui/Segmented';

export type ViewMode = '3d' | 'guide';

const MODES: { value: ViewMode; label: string }[] = [
  { value: '3d', label: 'Hình 3D' },
  { value: 'guide', label: 'Hướng dẫn' },
];

/** Cảnh 3D + hướng dẫn từng bước của một kiện: trang nhúng của web (không viết lại three.js cho app). */
export function PackingViewScreen({ groupId, parcel, mode: initial }: { groupId: string; parcel: number; mode: ViewMode }): React.JSX.Element {
  const [mode, setMode] = useState<ViewMode>(initial);
  const base = `/embed/packing/${encodeURIComponent(groupId)}`;
  const path = mode === '3d' ? `${base}?parcel=${String(parcel)}` : `${base}/guide?parcel=${String(parcel)}`;
  return (
    <View className="flex-1">
      <View className="px-4 py-3">
        <Segmented value={mode} options={MODES} onChange={setMode} />
      </View>
      <EmbedView key={path} path={path} />
    </View>
  );
}
