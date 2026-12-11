import { useEffect, useRef, useState } from 'react';
import { ScrollView, Vibration, View } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { CheckCircle2, Circle } from 'lucide-react-native';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Text } from '@/components/ui/Text';
import { ApiError } from '@/lib/api/api-error';
import { cn } from '@/lib/cn';
import { errorMessage } from '@/lib/errors';
import { useTheme } from '@/theme/theme';
import { createRepeatGuard, isHandoffLink, type HandoffInfo } from './handoff-model';
import { handoff } from './handoff-repository';

const POLL_MS = 1000; // như trang web /quet-ma: kết quả quét hiện gần như ngay
const SAME_CODE_MS = 2000;

type Failed = { id: number; code: string; note: string };

const NOTE_BOX = {
  success: 'border-success bg-success-soft',
  danger: 'border-danger bg-danger-soft',
  info: 'border-line bg-surface-alt',
} as const;

function fatalText(err: unknown): string {
  if (err instanceof ApiError && err.errorCode === 'PROOF_PHOTO_HANDOFF_TAKEN') {
    return 'Mã nối này đang dùng trên điện thoại khác. Trên máy tính bấm «Quét bằng điện thoại» để lấy mã mới.';
  }
  return 'Mã nối đã đóng hoặc hết hạn. Trên máy tính bấm «Quét bằng điện thoại» để lấy mã mới.';
}

const isClosed = (err: unknown) => err instanceof ApiError && (err.errorCode?.startsWith('PROOF_PHOTO_HANDOFF_') ?? false);

function leave() {
  if (router.canGoBack()) router.back();
  else router.replace('/');
}

/**
 * AOFP-545 — app làm máy quét cho trang Lấy hàng trên máy tính. Mở bằng nút «Nối máy tính» hoặc
 * quét QR bằng camera thường (App Links /quet-ma/<mã>). Mỗi mã gửi lần lượt; web ghi lấy hàng
 * rồi gửi kết quả về qua bảng (note / danh sách / nút Hoàn tất).
 */
export function HandoffScanScreen({ token }: { token: string }) {
  const { hex } = useTheme();
  const [permission, requestPermission] = useCameraPermissions();
  const [info, setInfo] = useState<HandoffInfo | null>(null);
  const [fatal, setFatal] = useState('');
  const [cameraError, setCameraError] = useState(false);
  const [failed, setFailed] = useState<Failed[]>([]);
  const [manual, setManual] = useState('');
  const queue = useRef<Promise<void>>(Promise.resolve());
  const nextId = useRef(1);
  const allow = useRef(createRepeatGuard(SAME_CODE_MS));

  useEffect(() => {
    let stop = false;
    let loaded = false;
    const load = () => {
      handoff.info(token).then(
        (next) => {
          if (stop) return;
          loaded = true;
          setInfo(next);
        },
        (err: unknown) => {
          if (stop) return;
          // Mất mạng chốc lát thì hỏi lại lần sau; mã đóng / máy khác giữ thì dừng hẳn.
          if (isClosed(err) || !loaded) {
            setFatal(isClosed(err) ? fatalText(err) : errorMessage(err));
            clearInterval(timer);
          }
        },
      );
    };
    load();
    const timer = setInterval(load, POLL_MS);
    return () => {
      stop = true;
      clearInterval(timer);
    };
  }, [token]);

  function send(raw: string) {
    const code = raw.trim();
    if (!code || isHandoffLink(code) || fatal) return;
    Vibration.vibrate(60);
    const id = nextId.current++;
    // Gửi lần lượt để web nhận đúng thứ tự quét.
    queue.current = queue.current.then(async () => {
      try {
        await handoff.sendCode(token, code);
      } catch (err: unknown) {
        if (isClosed(err)) setFatal(fatalText(err));
        setFailed((prev) => [{ id, code, note: errorMessage(err) }, ...prev].slice(0, 10));
      }
    });
  }

  if (fatal) {
    return (
      <SafeAreaView className="flex-1 gap-4 bg-surface p-4">
        <Text accessibilityRole="header" className="text-lg font-semibold">Quét cho máy tính</Text>
        <Alert tone="warning">{fatal}</Alert>
        <Button variant="secondary" onPress={leave}>Thoát</Button>
      </SafeAreaView>
    );
  }

  const board = info?.board ?? null;
  const doneCount = board ? board.items.filter((i) => i.total > 0 && i.done >= i.total).length : 0;

  return (
    <SafeAreaView className="flex-1 bg-surface">
      <ScrollView contentContainerClassName="gap-3 p-4" keyboardShouldPersistTaps="handled">
        <View className="flex-row items-center justify-between gap-2">
          <View className="min-w-0 flex-1">
            <Text accessibilityRole="header" className="text-lg font-semibold">Quét cho máy tính</Text>
            <Text className="text-sm text-ink-muted" numberOfLines={2}>{info?.label || 'Đang nối…'}</Text>
          </View>
          <Button size="sm" variant="secondary" onPress={leave}>Thoát</Button>
        </View>

        <View className="h-64 overflow-hidden rounded-lg bg-black">
          {cameraError ? (
            <Text className="m-auto p-6 text-center text-white">Không mở được camera. Gõ mã bên dưới.</Text>
          ) : permission?.granted ? (
            <>
              <CameraView
                style={{ flex: 1 }}
                facing="back"
                onMountError={() => setCameraError(true)}
                onBarcodeScanned={({ data }) => {
                  const code = data.trim();
                  if (code && allow.current(code, Date.now())) send(code);
                }}
              />
              {/* Khung ngắm: mã vạch kệ/SKU nằm ngang nên khung dẹt. */}
              <View pointerEvents="none" className="absolute inset-x-8 top-1/2 h-24 -translate-y-12 rounded-md border-2 border-white/80" />
            </>
          ) : (
            <View className="m-auto items-center gap-3 p-6">
              <Text className="text-center text-white">Cho phép camera để quét mã kệ/SKU.</Text>
              {permission?.canAskAgain !== false ? (
                <Button size="sm" onPress={() => void requestPermission().catch(() => setCameraError(true))}>
                  Cấp quyền camera
                </Button>
              ) : null}
            </View>
          )}
        </View>
        <Text className="text-sm text-ink-muted">
          Đưa mã kệ hoặc SKU vào khung — máy rung nhẹ là đã gửi lên máy tính. Quét lại cùng mã: đưa ra khỏi khung rồi đưa vào.
        </Text>

        <View className="flex-row items-end gap-2">
          <View className="flex-1">
            <Input
              accessibilityLabel="Gõ mã kệ/SKU nếu không quét được"
              placeholder="Gõ mã kệ/SKU nếu không quét được"
              autoCapitalize="characters"
              autoCorrect={false}
              value={manual}
              onChangeText={setManual}
              onSubmitEditing={() => { send(manual); setManual(''); }}
              returnKeyType="send"
            />
          </View>
          <Button variant="secondary" disabled={!manual.trim()} onPress={() => { send(manual); setManual(''); }}>
            Gửi
          </Button>
        </View>

        {board?.note ? (
          <View accessibilityRole="summary" className={cn('rounded-md border-2 px-3 py-2.5', NOTE_BOX[board.note.tone])}>
            <Text className={cn('text-base font-semibold', board.note.tone === 'success' ? 'text-success' : board.note.tone === 'danger' ? 'text-danger' : 'text-ink')}>
              {board.note.text}
            </Text>
          </View>
        ) : null}

        {board?.action ? (
          <Button icon={<CheckCircle2 size={18} color={hex['ui-on-primary']} />} onPress={() => board.action && send(board.action.code)}>
            {board.action.label}
          </Button>
        ) : null}

        {board ? (
          <View className="gap-2">
            <Text className="text-sm font-semibold">Cần quét · xong {doneCount}/{board.items.length}</Text>
            {board.items.map((item, i) => {
              const done = item.total > 0 && item.done >= item.total;
              return (
                <View
                  key={`${item.title}-${i}`}
                  className={cn(
                    'flex-row items-start gap-2.5 rounded-md border px-3 py-2',
                    item.active ? 'border-2 border-primary bg-primary-soft' : done ? 'border-line bg-success-soft' : 'border-line bg-surface',
                  )}
                >
                  {done
                    ? <CheckCircle2 size={20} color={hex['ui-success']} accessibilityLabel="Đã đủ" />
                    : <Circle size={20} color={hex['ui-ink-muted']} accessibilityLabel="Chưa đủ" />}
                  <View className="min-w-0 flex-1">
                    <Text className="font-bold">{item.title}</Text>
                    {item.subtitle ? <Text className="text-sm font-medium text-primary">{item.subtitle}</Text> : null}
                    {item.detail ? <Text className="text-xs text-ink-muted">{item.detail}</Text> : null}
                  </View>
                  <Text className={cn('font-bold', done ? 'text-success' : 'text-ink')}>{item.done}/{item.total}</Text>
                </View>
              );
            })}
          </View>
        ) : info ? (
          <Alert tone="info">Đã nối. Chờ máy tính gửi danh sách cần quét…</Alert>
        ) : null}

        {failed.length > 0 ? (
          <View className="gap-1.5">
            <Text className="text-xs font-semibold">Mã chưa gửi được</Text>
            {failed.map((item) => (
              <Text key={item.id} className="text-sm text-danger">{item.code}: {item.note}</Text>
            ))}
          </View>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}
