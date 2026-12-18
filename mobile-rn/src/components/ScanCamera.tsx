import { useRef } from 'react';
import { Modal } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { X } from 'lucide-react-native';
import { CameraButton, ScannerView } from '@/components/ScannerView';
import { Text } from '@/components/ui/Text';

/** Quét một mã rồi đóng: toàn màn hình, như máy quét của app ngân hàng. */
export function ScanCamera({ title, hint, square, onClose, onScan }: {
  title: string;
  hint?: string;
  square?: boolean;
  onClose: () => void;
  onScan: (value: string) => void;
}): React.JSX.Element {
  const insets = useSafeAreaInsets();
  const picked = useRef(false);
  return (
    <Modal visible animationType="slide" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
      <ScannerView
        className="flex-1"
        square={square}
        topInset={insets.top}
        left={<CameraButton Icon={X} label="Đóng" onPress={onClose} />}
        title={<Text accessibilityRole="header" numberOfLines={1} className="text-lg font-semibold text-white">{title}</Text>}
        footer={hint ? (
          <Text className="bg-black/60 px-6 pt-4 text-center text-base text-white" style={{ paddingBottom: insets.bottom + 24 }}>{hint}</Text>
        ) : null}
        onScan={(value) => {
          if (picked.current) return;
          picked.current = true;
          onScan(value);
        }}
      />
    </Modal>
  );
}
