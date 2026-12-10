import { useRef, useState } from 'react';
import { Modal, View } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Text } from '@/components/ui/Text';

export function ScanCamera({ title, onClose, onScan }: {
  title: string;
  onClose: () => void;
  onScan: (value: string) => void;
}) {
  const [permission, requestPermission] = useCameraPermissions();
  const [error, setError] = useState(false);
  const picked = useRef(false);

  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <SafeAreaView className="flex-1 gap-4 bg-surface p-4">
        <Text accessibilityRole="header" className="text-lg font-semibold">{title}</Text>
        {error ? (
          <Alert tone="warning">Không mở được camera. Bạn có thể nhập mã từ bàn phím.</Alert>
        ) : permission?.granted ? (
          <View className="flex-1 overflow-hidden rounded-lg bg-black">
            <CameraView
              style={{ flex: 1 }}
              facing="back"
              onMountError={() => setError(true)}
              onBarcodeScanned={({ data }) => {
                if (picked.current || !data.trim()) return;
                picked.current = true;
                onScan(data.trim());
              }}
            />
          </View>
        ) : (
          <View className="gap-3">
            <Text>Cho phép camera để quét mã ô kệ hoặc SKU.</Text>
            {permission?.canAskAgain ? (
              <Button onPress={() => void requestPermission().catch(() => setError(true))}>Cấp quyền camera</Button>
            ) : null}
          </View>
        )}
        <Button variant="secondary" onPress={onClose}>Về ô nhập mã</Button>
      </SafeAreaView>
    </Modal>
  );
}
