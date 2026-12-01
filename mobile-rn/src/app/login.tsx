import { useEffect, useRef, useState } from 'react';
import { Keyboard, View, type TextInput } from 'react-native';
import { router } from 'expo-router';
import { ArrowRight } from 'lucide-react-native';
import { AuthScreen, AuthTitle } from '@/components/auth/AuthScreen';
import { OwlCluster } from '@/components/auth/LoginOwl';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Checkbox } from '@/components/ui/Checkbox';
import { Input } from '@/components/ui/Input';
import { PasswordInput } from '@/components/ui/PasswordInput';
import { Segmented } from '@/components/ui/Segmented';
import { Text } from '@/components/ui/Text';
import type { LoginOutcome } from '@/features/auth/auth-models';
import { authRepository, authStore, useAuth } from '@/features/auth/auth-store';
import { GoogleSignInCanceled } from '@/features/auth/google-sign-in';
import {
  ACCOUNT_LOCKED_MESSAGE,
  isAccountLockedMessage,
  isValidTotp,
  validateEmail,
  validatePassword,
} from '@/features/auth/login-logic';
import { deriveOwl, OWL_GREET_MS, welcomeOwl } from '@/features/auth/owl-logic';
import { errorMessage } from '@/lib/errors';
import { useTheme } from '@/theme/theme';

type MfaMode = 'totp' | 'backup';

/** Đăng nhập theo fe/src/pages/LoginPage.tsx và luồng của app Flutter (login_screen.dart). */
export default function LoginScreen(): React.JSX.Element {
  const { hex } = useTheme();
  const pendingUser = useAuth((s) => s.pendingUser);
  const pendingMustChange = useAuth((s) => s.pendingMustChange);
  const sessionExpired = useAuth((s) => s.sessionExpired);
  const passwordRef = useRef<React.ComponentRef<typeof TextInput>>(null);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(true);
  const [errors, setErrors] = useState<{ email?: string; password?: string }>({});
  const [formError, setFormError] = useState<string>();
  const [loading, setLoading] = useState(false);
  const [locked, setLocked] = useState(false);
  const [focus, setFocus] = useState<'email' | 'password' | null>(null);
  const [greetDone, setGreetDone] = useState(false);

  const [mfaStep, setMfaStep] = useState(false);
  const [mfaMode, setMfaMode] = useState<MfaMode>('totp');
  const [mfaCode, setMfaCode] = useState('');
  const [mfaError, setMfaError] = useState<string>();
  /** Có khi bước MFA đi từ Google: gửi kèm mã ở `POST /auth/google/mfa`. */
  const [googleChallenge, setGoogleChallenge] = useState<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setGreetDone(true), OWL_GREET_MS);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    void authRepository.rememberedEmail().then((saved) => {
      if (saved) setEmail((cur) => cur || saved);
    });
  }, []);

  /** Chạy một lần đăng nhập, gom xử lý lỗi chung (khoá 72 giờ, huỷ Google, lỗi BE). */
  const run = async (attempt: () => Promise<LoginOutcome>, onMfa: (o: Extract<LoginOutcome, { kind: 'mfa' }>) => void) => {
    Keyboard.dismiss();
    setLoading(true);
    setFormError(undefined);
    setMfaError(undefined);
    try {
      const outcome = await attempt();
      if (outcome.kind === 'mfa') onMfa(outcome);
      else await authRepository.setRememberedEmail(remember && email.trim() ? email.trim() : null);
    } catch (err) {
      if (err instanceof GoogleSignInCanceled) return;
      const message = errorMessage(err);
      if (isAccountLockedMessage(message)) setLocked(true);
      else {
        setFormError(message);
        if (mfaStep) setMfaError(message);
      }
    } finally {
      setLoading(false);
    }
  };

  const submitCredentials = () => {
    const next = { email: validateEmail(email), password: validatePassword(password) };
    setErrors(next);
    if (next.email || next.password) return;
    void run(
      () => authStore.getState().login(email, password),
      () => setMfaStep(true),
    );
  };

  const submitMfa = () => {
    const code = mfaCode.trim();
    if (mfaMode === 'totp' && !isValidTotp(code)) return setMfaError('Nhập mã xác thực 6 số.');
    if (mfaMode === 'backup' && !code) return setMfaError('Nhập mã dự phòng.');
    const body = mfaMode === 'totp' ? { mfaToken: code } : { backupCode: code };
    void run(
      () =>
        googleChallenge
          ? authStore.getState().loginWithGoogleMfa(googleChallenge, body)
          : authStore.getState().login(email, password, body),
      () => setMfaError('Mã chưa đúng. Thử lại.'),
    );
  };

  const loginWithGoogle = () =>
    void run(
      () => authStore.getState().loginWithGoogle(),
      ({ challenge }) => {
        // BE cũ chưa có challenge: chỉ còn cách đăng nhập bằng email + mật khẩu.
        if (!challenge) return setFormError('Tài khoản bật xác thực 2 lớp. Đăng nhập bằng email và mật khẩu.');
        setGoogleChallenge(challenge);
        setMfaStep(true);
      },
    );

  const backToLogin = () => {
    setMfaStep(false);
    setGoogleChallenge(null);
    setMfaCode('');
    setMfaError(undefined);
    setFormError(undefined);
  };

  if (pendingUser) {
    return (
      <AuthScreen>
        <AuthTitle title="Chào mừng trở lại" lead={pendingUser.name} />
        <OwlCluster owl={welcomeOwl(pendingMustChange)} />
        <Text className="font-medium text-ink-muted">Đăng nhập thành công</Text>
        <Button onPress={() => authStore.getState().enterWorkspace()}>
          <Text className="font-semibold text-base text-on-primary">
            {pendingMustChange ? 'Đổi mật khẩu' : 'Vào trang làm việc'}
          </Text>
          <ArrowRight size={16} color={hex['ui-on-primary']} />
        </Button>
      </AuthScreen>
    );
  }

  if (locked) {
    return (
      <AuthScreen>
        <AuthTitle title="Tài khoản đã bị khóa" lead={ACCOUNT_LOCKED_MESSAGE} />
        <Button variant="secondary" onPress={() => setLocked(false)}>
          Quay lại đăng nhập
        </Button>
      </AuthScreen>
    );
  }

  if (mfaStep) {
    return (
      <AuthScreen>
        <AuthTitle title="Xác thực 2 lớp" lead="Mở ứng dụng xác thực để lấy mã, hoặc dùng mã dự phòng." />
        <Segmented
          value={mfaMode}
          disabled={loading}
          options={[
            { value: 'totp', label: 'Mã 6 số' },
            { value: 'backup', label: 'Mã dự phòng' },
          ]}
          onChange={(m) => {
            setMfaMode(m);
            setMfaCode('');
            setMfaError(undefined);
          }}
        />
        <Input
          key={mfaMode}
          autoFocus
          value={mfaCode}
          onChangeText={(v) => setMfaCode(mfaMode === 'totp' ? v.replace(/\D/g, '').slice(0, 6) : v)}
          placeholder={mfaMode === 'totp' ? '482913' : '48213096'}
          keyboardType={mfaMode === 'totp' ? 'number-pad' : 'default'}
          autoCapitalize="none"
          autoComplete={mfaMode === 'totp' ? 'one-time-code' : 'off'}
          textContentType={mfaMode === 'totp' ? 'oneTimeCode' : 'none'}
          className="text-center text-xl tracking-[4px]"
          error={mfaError}
          editable={!loading}
          returnKeyType="go"
          onSubmitEditing={submitMfa}
        />
        <Button loading={loading} onPress={submitMfa}>
          {loading ? 'Đang xác thực…' : 'Xác nhận'}
        </Button>
        <Button variant="link" className="self-start" disabled={loading} onPress={backToLogin}>
          <Text className="text-ink-subtle">← Quay lại đăng nhập</Text>
        </Button>
      </AuthScreen>
    );
  }

  return (
    <AuthScreen>
      <AuthTitle title="Đăng nhập" lead="Dùng tài khoản nhân viên do Admin cấp." />
      {sessionExpired ? (
        <Alert tone="warning" title="Phiên đăng nhập đã hết hạn">
          Đăng nhập lại — các thao tác chưa gửi vẫn được giữ.
        </Alert>
      ) : null}
      {/* Lỗi đăng nhập và lỗi nhập liệu do cú nói (như web), ô nhập chỉ viền đỏ. */}
      <OwlCluster
        owl={deriveOwl({
          email,
          password,
          formError,
          emailError: errors.email,
          passwordError: errors.password,
          emailFocused: focus === 'email',
          passwordFocused: focus === 'password',
          greetDone,
        })}
      />

      <Input
        label="Email"
        placeholder="ten@congty.vn"
        value={email}
        onChangeText={(v) => {
          setEmail(v);
          setErrors((e) => ({ ...e, email: undefined }));
          setFormError(undefined);
        }}
        onFocus={() => setFocus('email')}
        onBlur={() => setFocus((f) => (f === 'email' ? null : f))}
        invalid={Boolean(errors.email)}
        editable={!loading}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="email"
        keyboardType="email-address"
        textContentType="username"
        returnKeyType="next"
        onSubmitEditing={() => passwordRef.current?.focus()}
      />
      <PasswordInput
        ref={passwordRef}
        label="Mật khẩu"
        value={password}
        onChangeText={(v) => {
          setPassword(v);
          setErrors((e) => ({ ...e, password: undefined }));
          setFormError(undefined);
        }}
        onFocus={() => setFocus('password')}
        onBlur={() => setFocus((f) => (f === 'password' ? null : f))}
        invalid={Boolean(errors.password)}
        editable={!loading}
        autoComplete="password"
        textContentType="password"
        returnKeyType="go"
        onSubmitEditing={submitCredentials}
      />

      <View className="flex-row items-center justify-between">
        <Checkbox checked={remember} onChange={setRemember} label="Ghi nhớ" />
        <Button variant="link" disabled={loading} onPress={() => router.push('/forgot-password')}>
          Quên mật khẩu?
        </Button>
      </View>

      <Button loading={loading} onPress={submitCredentials}>
        {loading ? (
          <Text className="font-semibold text-base text-on-primary">Đang đăng nhập…</Text>
        ) : (
          <>
            <Text className="font-semibold text-base text-on-primary">Đăng nhập</Text>
            <ArrowRight size={16} color={hex['ui-on-primary']} />
          </>
        )}
      </Button>

      <View className="flex-row items-center gap-3">
        <View className="h-px flex-1 bg-line" />
        <Text className="text-ink-subtle">hoặc</Text>
        <View className="h-px flex-1 bg-line" />
      </View>

      <Button variant="secondary" disabled={loading} onPress={loginWithGoogle}>
        Tiếp tục với Google
      </Button>
      <Text className="text-center text-ink-subtle">Chưa có tài khoản? Liên hệ Admin để được cấp.</Text>
    </AuthScreen>
  );
}
