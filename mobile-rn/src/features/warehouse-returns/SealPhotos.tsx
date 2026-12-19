import { useEffect, useState } from 'react';
import { Image, Pressable, View } from 'react-native';
import { Sheet } from '@/components/ui/Sheet';
import { Text } from '@/components/ui/Text';
import { api } from '@/features/auth/auth-store';
import { asRecord } from '@optipack/ops-core/parse';

/** Ảnh đã niêm phong kiện trước khi giao, cùng nguồn với màn web. */
export function SealPhotos({ groupId }: { groupId: string }) {
  const [photos, setPhotos] = useState<{ groupId: string; urls: string[] } | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    if (groupId) {
      api.get(`/history/order-groups/${encodeURIComponent(groupId)}/timeline`).then((response) => {
        const rows = asRecord(response)?.items;
        const photos = Array.isArray(rows) ? rows.flatMap((raw) => {
          const row = asRecord(raw);
          return row?.action === 'packing.parcel_sealed' && Array.isArray(row.photoUrls)
            ? row.photoUrls.filter((url): url is string => typeof url === 'string' && /^https?:\/\//i.test(url)) : [];
        }) : [];
        if (active) setPhotos({ groupId, urls: [...new Set(photos)] });
      }, () => undefined);
    }
    return () => { active = false; };
  }, [groupId]);

  const urls = photos?.groupId === groupId ? photos.urls : [];
  if (urls.length === 0) return null;
  return (
    <View className="gap-2">
      <Text className="font-medium">Ảnh lúc niêm phong (trước khi giao)</Text>
      <View className="flex-row flex-wrap gap-2">
        {urls.map((url, i) => (
          <Pressable key={url} accessibilityRole="button" accessibilityLabel={`Xem ảnh niêm phong ${String(i + 1)}`} onPress={() => setPreview(url)} className="size-20 overflow-hidden rounded-md border border-line">
            <Image source={{ uri: url }} className="h-full w-full" />
          </Pressable>
        ))}
      </View>
      {preview && urls.includes(preview) ? <Sheet title="Ảnh niêm phong" onClose={() => setPreview(null)}><Image source={{ uri: preview }} accessibilityLabel="Ảnh niêm phong" resizeMode="contain" className="h-80 w-full" /></Sheet> : null}
    </View>
  );
}
