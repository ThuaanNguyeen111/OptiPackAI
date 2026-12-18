import { useEffect, useRef, useState } from 'react';
import { ScrollView, useWindowDimensions, Vibration, View } from 'react-native';
import { router } from 'expo-router';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { CheckCircle2, X } from 'lucide-react-native';
import { CameraButton, ScannerView } from '@/components/ScannerView';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Text } from '@/components/ui/Text';
import { PickList, PickRow, ScanBand } from '@/features/picking/PickGroupScreen';
import { ApiError } from '@/lib/api/api-error';
import { errorMessage } from '@/lib/errors';
import { useTheme } from '@/theme/theme';
import { isHandoffLink, type HandoffInfo } from './handoff-model';
import { handoff } from './handoff-repository';

const POLL_MS = 1000; // như trang web /quet-ma: kết quả quét hiện gần như ngay

type Failed = { id: number; code: string; note: string };

function fatalText(err: unknown): string {
  if (err instanceof ApiError && err.errorCode === 'PROOF_PHOTO_HANDOFF_TAKEN') {
    return 'Mã nối này đang dùng trên điện thoại khác. Trên máy tính bấm «Quét bằng điện thoại» để lấy mã mới.';
  }
  return 'Mã nối đã đóng hoặc hết hạn. Trên máy tính bấm «Quét bằng điện thoại» để lấy mã mới.';
}

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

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
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const [info, setInfo] = useState<HandoffInfo | null>(null);
  const [fatal, setFatal] = useState('');
  const [failed, setFailed] = useState<Failed[]>([]);
  const [manual, setManual] = useState('');
  const queue = useRef<Promise<void>>(Promise.resolve());
  const nextId = useRef(1);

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
        setFailed((prev) => prev.filter((item) => item.code !== code));
      } catch (err: unknown) {
        if (isClosed(err)) setFatal(fatalText(err));
        setFailed((prev) => [{ id, code, note: errorMessage(err) }, ...prev].slice(0, 10));
      }
    });
  }

  if (fatal) {
    return (
      <SafeAreaView className="flex-1 gap-4 bg-surface p-4">
        <Text accessibilityRole="header" className="text-xl font-semibold">Quét cho máy tính</Text>
        <Alert tone="warning">{fatal}</Alert>
        <Button variant="secondary" onPress={leave}>Thoát</Button>
      </SafeAreaView>
    );
  }

  const board = info?.board ?? null;
  const action = board?.action ?? null;
  const note = failed[0] ? { tone: 'danger' as const, text: `Chưa gửi được ${failed[0].code}: ${failed[0].note}` } : board?.note ?? null;
  const submit = () => { send(manual); setManual(''); };

  return (
    <View className="flex-1">
      <ScannerView
        topInset={insets.top}
        height={Math.round(height * 0.42)}
        left={<CameraButton Icon={X} label="Thoát" onPress={leave} />}
        title={(
          <>
            <Text accessibilityRole="header" className="text-base font-semibold text-white">Quét cho máy tính</Text>
            <Text className="text-white" numberOfLines={1}>{info?.label || 'Đang nối…'}</Text>
          </>
        )}
        footer={<ScanBand feedback={note} hint="Quét mã ô kệ hoặc SKU" />}
        onScan={send}
      />
      <ScrollView contentContainerClassName="gap-4 pt-4" contentContainerStyle={{ paddingBottom: insets.bottom + 24 }} keyboardShouldPersistTaps="handled">
        <View className="gap-4 px-4">
          {action ? (
            <Button icon={<CheckCircle2 size={20} color={hex['ui-on-primary']} />} onPress={() => send(action.code)}>
              {action.label}
            </Button>
          ) : null}
          <View className="flex-row items-end gap-2">
            <View className="flex-1">
              <Input
                accessibilityLabel="Nhập mã ô kệ hoặc SKU"
                placeholder="Nhập mã ô kệ hoặc SKU"
                autoCapitalize="characters"
                autoCorrect={false}
                value={manual}
                onChangeText={setManual}
                onSubmitEditing={submit}
                returnKeyType="send"
              />
            </View>
            <Button size="md" variant="secondary" disabled={!manual.trim()} onPress={submit}>Gửi</Button>
          </View>
          {board ? null : (
            <Text className="text-base text-ink-muted">{info ? 'Chờ máy tính gửi danh sách cần quét' : 'Đang nối với máy tính'}</Text>
          )}
        </View>
        {board ? (
          <PickList picked={sum(board.items.map((item) => item.done))} total={sum(board.items.map((item) => item.total))}>
            {board.items.map((item, i) => (
              <PickRow key={`${item.title}-${i}`} bin={/^Ô (.+)/.exec(item.subtitle)?.[1] ?? null} sku={item.title} note={item.detail}
                done={item.done} total={item.total} selected={item.active} />
            ))}
          </PickList>
        ) : null}
      </ScrollView>
    </View>
  );
}
