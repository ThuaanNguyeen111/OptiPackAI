import { useEffect, useState } from 'react';
import { router } from 'expo-router';
import { AuthScreen, AuthTitle } from '@/components/auth/AuthScreen';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Text } from '@/components/ui/Text';
import { authRepository } from '@/features/auth/auth-store';
import { validateEmail } from '@/features/auth/login-logic';
import { errorMessage } from '@/lib/errors';

const RESEND_SECONDS = 60;

/** Quên mật khẩu theo fe/src/pages/ForgotPasswordPage.tsx: gửi xong phải chờ 60 giây mới gửi lại. */
export default function ForgotPasswordScreen(): React.JSX.Element {
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string>();
  const [loading, setLoading] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  const send = async () => {
    const target = sentTo ?? email.trim();
    const invalid = validateEmail(target);
    if (invalid) return setError(invalid);
    setLoading(true);
    setError(undefined);
    try {
      setInfo(await authRepository.forgotPassword(target));
      setSentTo(target);
      setCooldown(RESEND_SECONDS);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  const back = (
    <Button variant="link" className="self-start" onPress={() => router.back()}>
      <Text className="text-ink-subtle">← Quay lại đăng nhập</Text>
    </Button>
  );

  if (sentTo) {
    return (
      <AuthScreen>
        <AuthTitle
          title="Kiểm tra hòm thư"
          lead={`${info ?? 'Nếu email tồn tại trong hệ thống, hướng dẫn đặt lại mật khẩu đã được gửi.'} ${sentTo}`}
        />
        {error ? <Alert tone="danger">{error}</Alert> : null}
        <Button variant="secondary" loading={loading} disabled={cooldown > 0} onPress={send}>
          {loading ? 'Đang gửi lại…' : cooldown > 0 ? `Gửi lại sau ${cooldown}s` : 'Gửi lại liên kết'}
        </Button>
        {back}
      </AuthScreen>
    );
  }

  return (
    <AuthScreen>
      <AuthTitle title="Quên mật khẩu?" lead="Nhập email của bạn để nhận liên kết đặt lại mật khẩu" />
      <Input
        label="Email"
        placeholder="ten@congty.vn"
        value={email}
        onChangeText={setEmail}
        error={error}
        autoFocus
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="email-address"
        returnKeyType="send"
        onSubmitEditing={send}
      />
      <Button loading={loading} onPress={send}>
        {loading ? 'Đang gửi…' : 'Gửi liên kết khôi phục'}
      </Button>
      {back}
    </AuthScreen>
  );
}
