import { useRef, useState } from 'react';
import { Image, Linking, Modal, Pressable, View } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Camera, X } from 'lucide-react-native';
import { CameraButton } from '@/components/ScannerView';
import { Button } from '@/components/ui/Button';
import { Text } from '@/components/ui/Text';
import { MAX_PROOF_PHOTOS } from '@/features/proof-photos/proof-photos';
import { useTheme } from '@/theme/theme';

/** Ảnh bằng chứng (tối đa 3): chụp bằng camera của app, xem lại, xoá. Trả về uri file trên máy. */
export function PhotoCapture({ label, photos, onChange, disabled = false }: {
  label: string;
  photos: string[];
  onChange: (photos: string[]) => void;
  disabled?: boolean;
}): React.JSX.Element {
  const { hex } = useTheme();
  const [open, setOpen] = useState(false);
  const full = photos.length >= MAX_PROOF_PHOTOS;
  return (
    <View className="gap-2">
      <Text className="text-base font-medium">{label}</Text>
      <View className="flex-row flex-wrap gap-2">
        {photos.map((uri, index) => (
          <View key={uri} className="h-20 w-20 overflow-hidden rounded-md border border-frame">
            <Image source={{ uri }} accessibilityLabel={`Ảnh ${String(index + 1)}`} className="h-full w-full" />
            {disabled ? null : (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Xoá ảnh ${String(index + 1)}`}
                onPress={() => onChange(photos.filter((item) => item !== uri))}
                hitSlop={8}
                className="absolute right-1 top-1 h-7 w-7 items-center justify-center rounded-full bg-black/60 active:opacity-70"
              >
                <X size={16} color="#fff" />
              </Pressable>
            )}
          </View>
        ))}
        {full || disabled ? null : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Chụp ảnh"
            onPress={() => setOpen(true)}
            className="h-20 w-20 items-center justify-center gap-1 rounded-md border border-dashed border-line-strong bg-surface active:opacity-70"
          >
            <Camera size={22} color={hex['ui-ink-muted']} />
            <Text className="text-sm text-ink-muted">Chụp</Text>
          </Pressable>
        )}
      </View>
      {open ? (
        <ShutterCamera
          onClose={() => setOpen(false)}
          onShot={(uri) => {
            const next = [...photos, uri].slice(0, MAX_PROOF_PHOTOS);
            onChange(next);
            if (next.length >= MAX_PROOF_PHOTOS) setOpen(false);
          }}
          left={MAX_PROOF_PHOTOS - photos.length}
        />
      ) : null}
    </View>
  );
}

function ShutterCamera({ onClose, onShot, left }: { onClose: () => void; onShot: (uri: string) => void; left: number }): React.JSX.Element {
  const insets = useSafeAreaInsets();
  const camera = useRef<CameraView>(null);
  const [permission, requestPermission] = useCameraPermissions();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const ready = permission?.granted === true && !failed;

  async function shoot() {
    if (busy) return;
    setBusy(true);
    try {
      // 0.6: ảnh đủ đọc, nhẹ để gửi qua mạng kho (BE còn thu về 1600 px).
      const photo = await camera.current?.takePictureAsync({ quality: 0.6 });
      if (photo?.uri) onShot(photo.uri);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal visible animationType="slide" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
      <View className="flex-1 bg-black">
        {ready ? (
          <CameraView ref={camera} style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 }} facing="back" onMountError={() => setFailed(true)} />
        ) : null}
        <View className="flex-row items-center gap-3 bg-black/60 px-3 pb-2" style={{ paddingTop: insets.top + 8 }}>
          <CameraButton Icon={X} label="Đóng" onPress={onClose} />
          <Text accessibilityRole="header" className="min-w-0 flex-1 text-lg font-semibold text-white">Chụp ảnh · còn {left}</Text>
        </View>
        <View className="flex-1 items-center justify-center px-8">
          {!ready && permission ? (
            <View className="items-center gap-3">
              <Text className="text-center text-base text-white">
                {failed ? 'Không mở được camera.' : 'Cho phép dùng camera để chụp ảnh.'}
              </Text>
              <Button
                size="md"
                variant="secondary"
                onPress={() => {
                  if (failed) setFailed(false);
                  else void (permission.canAskAgain ? requestPermission() : Linking.openSettings());
                }}
              >
                {failed ? 'Thử lại' : permission.canAskAgain ? 'Cho phép camera' : 'Mở cài đặt'}
              </Button>
            </View>
          ) : null}
        </View>
        <View className="items-center bg-black/60 pt-4" style={{ paddingBottom: insets.bottom + 24 }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Chụp"
            accessibilityState={{ disabled: !ready || busy }}
            disabled={!ready || busy}
            onPress={() => void shoot()}
            className="h-[72px] w-[72px] items-center justify-center rounded-full border-4 border-white active:opacity-70"
          >
            <View className="h-14 w-14 rounded-full bg-white" />
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}
