import type { ReactNode } from 'react';
import { KeyboardAvoidingView, Modal, Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Alert } from './Alert';
import { Text } from './Text';

/** Tấm trượt từ dưới lên. Chạm ra ngoài hoặc nút Back của máy là đóng. */
export function Sheet({ title, error, onClose, children }: {
  title: string;
  /** Gửi lỗi: báo ngay trong tấm, vì tấm che mất phần đầu màn. */
  error?: string;
  onClose: () => void;
  children: ReactNode;
}): React.JSX.Element {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible transparent animationType="slide" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
      <KeyboardAvoidingView behavior="padding" className="flex-1 justify-end">
        <Pressable accessibilityRole="button" accessibilityLabel="Đóng" onPress={onClose} className="absolute inset-0 bg-overlay" />
        <View className="gap-4 rounded-t-xl bg-surface px-4 pt-3" style={{ paddingBottom: insets.bottom + 16 }}>
          <View className="h-1 w-9 self-center rounded-full bg-line-strong" />
          <Text accessibilityRole="header" className="text-lg font-semibold">{title}</Text>
          {error ? <Alert tone="danger">{error}</Alert> : null}
          {children}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
