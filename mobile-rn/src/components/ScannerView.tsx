import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Linking, Pressable, View } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { useIsFocused } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { CameraOff, Flashlight, FlashlightOff, type LucideIcon } from 'lucide-react-native';
import { Button } from '@/components/ui/Button';
import { Text } from '@/components/ui/Text';
import { cn } from '@/lib/cn';
import { createSteadyGate, insideFrame } from '@/lib/scan-frame';

/** Mã phải nằm yên trong khung chừng này mới nhận; mất dấu quá LOST_MS thì đếm lại (AOFP-680). */
const HOLD_MS = 1000;
const LOST_MS = 600;
const ASIDE_MS = 1500;
/** Chiều cao khung ngắm (khớp `h-28` / `h-64` bên dưới). */
const FRAME_HEIGHT = { wide: 112, square: 256 };

/** Nút tròn 48 trên nền camera. */
export function CameraButton({ Icon, label, onPress, on = false }: {
  Icon: LucideIcon;
  label: string;
  onPress: () => void;
  on?: boolean;
}): React.JSX.Element {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: on }}
      onPress={onPress}
      className={cn('h-12 w-12 items-center justify-center rounded-full active:opacity-70', on ? 'bg-white' : 'bg-white/15')}
    >
      <Icon size={22} color={on ? '#000' : '#fff'} />
    </Pressable>
  );
}

const CORNERS = [
  'left-0 top-0 rounded-tl-lg border-l-4 border-t-4',
  'right-0 top-0 rounded-tr-lg border-r-4 border-t-4',
  'bottom-0 left-0 rounded-bl-lg border-b-4 border-l-4',
  'bottom-0 right-0 rounded-br-lg border-b-4 border-r-4',
];

/**
 * Camera quét liên tục, dùng chung cho mọi chỗ quét. Mã phải nằm yên trong khung ~1 giây mới nhận (lia qua thì bỏ),
 * nhận xong nghỉ 1,5 giây, chĩa mãi vào một mã chỉ báo một lần — xem `createSteadyGate`.
 * Mã kệ/SKU nằm ngang nên khung ngắm dẹt; QR thì khung vuông.
 */
/** Màu góc khung ngắm khi vừa đọc được mã. */
const FRAME_TONE = { success: 'border-success', danger: 'border-danger', info: 'border-info' } as const;

export function ScannerView({ onScan, paused = false, frameTone = null, square = false, left, title, footer, topInset = 0, height, className }: {
  onScan: (code: string) => void;
  /** Đang mở tấm nhập tay: vẫn hiện hình nhưng không nhận mã. */
  paused?: boolean;
  /** Kết quả lần đọc vừa rồi: góc khung ngắm đổi màu theo. */
  frameTone?: keyof typeof FRAME_TONE | null;
  square?: boolean;
  left?: ReactNode;
  title?: ReactNode;
  /** Nằm đè mép dưới camera, vd dải kết quả quét. */
  footer?: ReactNode;
  topInset?: number;
  /** Không truyền thì theo `className` (vd `flex-1`). */
  height?: number;
  className?: string;
}): React.JSX.Element {
  // Chỉ một camera chạy một lúc: rời màn hình thì tắt.
  const focused = useIsFocused();
  const [permission, requestPermission] = useCameraPermissions();
  const [failed, setFailed] = useState(false);
  const [torch, setTorch] = useState(false);
  const gate = useRef(createSteadyGate({ holdMs: HOLD_MS, lostMs: LOST_MS, rearmMs: 1000, restMs: 1500 }));
  // Đang giữ một mã: khung đổi màu + nhắc «Giữ yên…». Chỉ render lại khi bật/tắt, không theo từng khung hình.
  const [holding, setHolding] = useState(false);
  const holdingOn = useRef(false);
  const holdTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showHolding = (on: boolean) => {
    if (holdTimer.current) clearTimeout(holdTimer.current);
    holdTimer.current = on ? setTimeout(() => showHolding(false), LOST_MS) : null;
    if (holdingOn.current !== on) {
      holdingOn.current = on;
      setHolding(on);
    }
  };
  useEffect(() => () => { if (holdTimer.current) clearTimeout(holdTimer.current); }, []);
  const [middle, setMiddle] = useState<number | null>(null);
  // Thấy mã nhưng nằm ngoài khung: số lần tăng để gia hạn lời nhắc.
  const [aside, setAside] = useState(0);
  const half = (square ? FRAME_HEIGHT.square : FRAME_HEIGHT.wide) / 2;
  const frame = middle === null ? null : { top: middle - half, bottom: middle + half };

  useEffect(() => {
    if (aside === 0) return;
    const timer = setTimeout(() => setAside(0), ASIDE_MS);
    return () => clearTimeout(timer);
  }, [aside]);

  const ready = permission?.granted === true && !failed;

  return (
    <View className={cn('overflow-hidden bg-black', className)} style={height ? { height } : undefined}>
      {ready && focused ? (
        <CameraView
          style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 }}
          facing="back"
          enableTorch={torch}
          onMountError={() => setFailed(true)}
          onBarcodeScanned={({ data, bounds }) => {
            const code = data.trim();
            if (!code) return;
            const inside = insideFrame(bounds, frame);
            if (paused) {
              // Vẫn báo cho cổng để mã vừa nhận còn đang chĩa không bị nhận lại khi chạy tiếp.
              if (inside) gate.current.see(code, Date.now(), true);
              showHolding(false);
              return;
            }
            if (!inside) {
              setAside((count) => count + 1);
              return;
            }
            setAside(0);
            const result = gate.current.see(code, Date.now());
            showHolding(result === 'holding');
            if (result === 'accept') onScan(code);
          }}
        />
      ) : null}
      {focused ? <StatusBar style="light" /> : null}
      <View className="flex-row items-center gap-3 bg-black/60 px-3 pb-2" style={{ paddingTop: topInset + 8 }}>
        {left}
        <View className="min-w-0 flex-1">{title}</View>
        {ready ? (
          <CameraButton
            Icon={torch ? Flashlight : FlashlightOff}
            label={torch ? 'Tắt đèn' : 'Bật đèn'}
            on={torch}
            onPress={() => setTorch(!torch)}
          />
        ) : null}
      </View>
      <View
        className="flex-1 items-center justify-center px-8"
        onLayout={({ nativeEvent: { layout } }) => setMiddle(layout.y + layout.height / 2)}
      >
        {ready ? (
          <View pointerEvents="none" className={cn('justify-center', square ? 'h-64 w-64' : 'h-28 w-full max-w-sm')}>
            {aside > 0 || (holding && !paused) ? (
              <Text accessibilityLiveRegion="polite" className="self-center rounded-md bg-black/60 px-3 py-2 text-center text-base font-medium text-white">
                {aside > 0 ? 'Đưa nhãn vào giữa khung' : 'Giữ yên…'}
              </Text>
            ) : null}
            {CORNERS.map((corner) => (
              <View
                key={corner}
                className={cn('absolute h-8 w-8', frameTone ? FRAME_TONE[frameTone] : holding && !paused ? FRAME_TONE.info : 'border-white', corner)}
              />
            ))}
          </View>
        ) : permission ? (
          <View className="items-center gap-3">
            <CameraOff size={28} color="#fff" />
            <Text className="text-center text-base text-white">
              {failed ? 'Không mở được camera. Bạn vẫn nhập mã bằng tay được.' : 'Cho phép dùng camera để quét mã.'}
            </Text>
            {failed ? (
              <Button size="md" variant="secondary" onPress={() => setFailed(false)}>Thử lại</Button>
            ) : (
              <Button
                size="md"
                variant="secondary"
                onPress={() => void (permission.canAskAgain ? requestPermission().catch(() => setFailed(true)) : Linking.openSettings())}
              >
                {permission.canAskAgain ? 'Cho phép camera' : 'Mở cài đặt'}
              </Button>
            )}
          </View>
        ) : null}
      </View>
      {footer}
    </View>
  );
}
