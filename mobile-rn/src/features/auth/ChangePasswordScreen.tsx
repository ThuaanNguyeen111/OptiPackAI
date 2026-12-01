import { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { PasswordInput } from '@/components/ui/PasswordInput';
import { Text } from '@/components/ui/Text';
import { errorMessage } from '@/lib/errors';
import { authRepository, authStore } from './auth-store';
import { validatePasswordChange } from './login-logic';

/**
 * Đổi mật khẩu. `forced`: tài khoản đang dùng mật khẩu tạm (BE chặn mọi API khác) nên chỉ có nút đăng xuất.
 * Đổi xong BE đăng xuất mọi phiên khác, app đăng xuất luôn để đăng nhập lại bằng mật khẩu mới.
 */
export function ChangePasswordScreen({ forced = false }: { forced?: boolean }): React.JSX.Element {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [errors, setErrors] = useState<{ current?: string; next?: string; confirm?: string }>({});
  const [formError, setFormError] = useState<string>();
  const [loading, setLoading] = useState(false);

  const submit = async () => {
    const found = validatePasswordChange(current, next, confirm);
    setErrors(found);
    if (Object.keys(found).length) return;
    setLoading(true);
    setFormError(undefined);
    try {
      await authRepository.changePassword(current, next);
      await authStore.getState().logout();
    } catch (err) {
      setFormError(errorMessage(err));
      setLoading(false);
    }
  };

  const body = (
    <ScrollView contentContainerClassName="gap-4 p-4" keyboardShouldPersistTaps="handled">
      <Card padded className="gap-4">
        {forced ? (
          <View className="gap-1">
            <Text className="font-semibold text-2xl">Đổi mật khẩu</Text>
            <Text className="text-ink-muted">Tài khoản cần đổi mật khẩu trước khi dùng.</Text>
          </View>
        ) : null}
        <Alert tone="info">Đổi xong bạn sẽ phải đăng nhập lại.</Alert>
        {formError ? <Alert tone="danger">{formError}</Alert> : null}
        <PasswordInput label="Mật khẩu hiện tại" value={current} onChangeText={setCurrent} error={errors.current} />
        <PasswordInput
          label="Mật khẩu mới"
          value={next}
          onChangeText={setNext}
          error={errors.next}
          hint="Từ 8 ký tự, có chữ hoa, chữ thường, số và ký tự đặc biệt (@$!%*?&)."
          textContentType="newPassword"
        />
        <PasswordInput
          label="Nhập lại mật khẩu mới"
          value={confirm}
          onChangeText={setConfirm}
          error={errors.confirm}
          textContentType="newPassword"
          returnKeyType="go"
          onSubmitEditing={submit}
        />
        <Button loading={loading} onPress={submit}>
          Cập nhật mật khẩu
        </Button>
        {forced ? (
          <Button variant="ghost" disabled={loading} onPress={() => void authStore.getState().logout()}>
            Đăng xuất
          </Button>
        ) : null}
      </Card>
    </ScrollView>
  );
  return forced ? <SafeAreaView className="flex-1">{body}</SafeAreaView> : body;
}
