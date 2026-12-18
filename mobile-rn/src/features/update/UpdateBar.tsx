import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Platform, Pressable, View } from 'react-native';
import {
  createDownloadResumable,
  cacheDirectory,
  getContentUriAsync,
} from 'expo-file-system/legacy';
import { startActivityAsync } from 'expo-intent-launcher';
import { Download, X } from 'lucide-react-native';
import { Text } from '@/components/ui/Text';
import { useTheme } from '@/theme/theme';
import {
  currentRelease,
  isNewerRelease,
  LATEST_APK_URL,
  latestReleaseTag,
  releaseLabel,
} from './app-update';

/** Hỏi GitHub lúc mở app, rồi khi quay lại app nếu đã quá chừng này. */
const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;
/** Intent.FLAG_GRANT_READ_URI_PERMISSION: cho màn cài của Android đọc file APK trong bộ nhớ app. */
const GRANT_READ_URI = 1;

type Phase =
  { kind: 'idle' } | { kind: 'downloading'; percent: number } | { kind: 'failed'; text: string };

/**
 * Thanh «Có bản mới» trên thanh dưới: bấm Cập nhật là tải APK mới nhất rồi mở màn cài của Android
 * (Android không cho app tự cài lặng lẽ, người dùng chỉ bấm «Cài đặt»). «Để sau» ẩn tới lần mở app sau.
 */
export function UpdateBar(): React.JSX.Element | null {
  const { hex } = useTheme();
  const [latest, setLatest] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' });
  const checkedAt = useRef(0);
  const installed = currentRelease();

  const check = useCallback(() => {
    if (Platform.OS !== 'android' || !installed || Date.now() - checkedAt.current < CHECK_EVERY_MS)
      return;
    checkedAt.current = Date.now();
    latestReleaseTag().then(
      (tag) => setLatest(tag && isNewerRelease(tag, installed) ? tag : null),
      () => {
        checkedAt.current = 0;
      },
    );
  }, [installed]);

  useEffect(() => {
    check();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') check();
    });
    return () => sub.remove();
  }, [check]);

  if (!latest || dismissed) return null;

  const update = async (): Promise<void> => {
    setPhase({ kind: 'downloading', percent: 0 });
    try {
      const target = `${cacheDirectory ?? ''}optipack-${latest}.apk`;
      const task = createDownloadResumable(
        LATEST_APK_URL,
        target,
        {},
        ({ totalBytesWritten, totalBytesExpectedToWrite }) => {
          if (totalBytesExpectedToWrite > 0) {
            setPhase({
              kind: 'downloading',
              percent: Math.round((totalBytesWritten / totalBytesExpectedToWrite) * 100),
            });
          }
        },
      );
      const result = await task.downloadAsync();
      if (!result || result.status !== 200) throw new Error('Tải APK không thành công.');
      await startActivityAsync('android.intent.action.VIEW', {
        data: await getContentUriAsync(result.uri),
        type: 'application/vnd.android.package-archive',
        flags: GRANT_READ_URI,
      });
      setPhase({ kind: 'idle' });
    } catch {
      setPhase({ kind: 'failed', text: 'Chưa tải được bản mới. Kiểm tra mạng rồi bấm thử lại.' });
    }
  };

  const busy = phase.kind === 'downloading';
  return (
    <View
      accessibilityLiveRegion="polite"
      className="flex-row items-center gap-2 border-t border-frame bg-primary-soft px-3 py-2"
    >
      <Download size={20} color={hex['ui-primary']} />
      <View className="min-w-0 flex-1">
        <Text className="font-semibold">Có bản mới {releaseLabel(latest)}</Text>
        <Text numberOfLines={2} className="text-sm text-ink-muted">
          {busy
            ? `Đang tải… ${String(phase.percent)}%`
            : phase.kind === 'failed'
              ? phase.text
              : 'Bấm Cập nhật, rồi chọn «Cài đặt».'}
        </Text>
      </View>
      <Pressable
        accessibilityRole="button"
        disabled={busy}
        onPress={() => void update()}
        className="min-h-11 justify-center rounded-md bg-primary px-4 active:opacity-70 disabled:opacity-60"
      >
        <Text className="font-semibold text-on-primary">
          {phase.kind === 'failed' ? 'Thử lại' : 'Cập nhật'}
        </Text>
      </Pressable>
      {busy ? null : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Để sau"
          onPress={() => setDismissed(true)}
          className="size-11 items-center justify-center rounded-md active:opacity-70"
        >
          <X size={20} color={hex['ui-ink-muted']} />
        </Pressable>
      )}
    </View>
  );
}
