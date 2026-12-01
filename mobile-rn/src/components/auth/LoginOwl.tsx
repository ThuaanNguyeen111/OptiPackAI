import { useEffect, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Platform, View } from 'react-native';
import Svg, { Circle, Ellipse, Path } from 'react-native-svg';
import { Text } from '@/components/ui/Text';
import type { OwlMood, OwlState } from '@/features/auth/owl-logic';
import { cn } from '@/lib/cn';
import { useTheme } from '@/theme/theme';

// Màu riêng của hình con cú, giữ nguyên từ fe/src/components/auth/LoginOwl.tsx (hình minh hoạ, không đổi theo sáng/tối).
const FACE = '#d4ecdd';
const BEAK = '#e8a54b';
/** Mắt, lông mày luôn đậm vì nằm trên mặt sáng. */
const FEATURE = '#152d35';
// Nền tối gần trùng màu thân cú nên ở chế độ tối thân sáng lên một bậc.
const BODY = {
  light: { ink: '#152d35', belly: '#2a4a54', wing: '#0f2228' },
  dark: { ink: '#3b6470', belly: '#4f7a86', wing: '#2c4f59' },
};

const native = Platform.OS !== 'web';

function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled().then(setReduced);
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduced);
    return () => sub.remove();
  }, []);
  return reduced;
}

/** Tư thế nghỉ của từng biểu cảm (như `.login-owl.is-*` của web): nghiêng, hạ thấp, co lại. */
const POSE: Record<OwlMood, { tilt: number; lift: number; scale: number }> = {
  idle: { tilt: 0, lift: 0, scale: 1 },
  greet: { tilt: 0, lift: 0, scale: 1 },
  watch: { tilt: -6, lift: 0, scale: 1 },
  shy: { tilt: 0, lift: 2, scale: 0.97 },
  error: { tilt: 0, lift: 0, scale: 1 },
  ok: { tilt: 3, lift: 0, scale: 1 },
  welcome: { tilt: 3, lift: 0, scale: 1.06 },
};

/** Hình con cú (SVG chép từ web) + chuyển động: đổi tư thế, nhún khi chào, lắc khi lỗi. */
export function LoginOwl({ mood }: { mood: OwlMood }): React.JSX.Element {
  const reduced = useReducedMotion();
  const tilt = useState(() => new Animated.Value(0))[0];
  const lift = useState(() => new Animated.Value(0))[0];
  const scale = useState(() => new Animated.Value(1))[0];
  const bob = useState(() => new Animated.Value(0))[0];
  const shake = useState(() => new Animated.Value(0))[0];

  useEffect(() => {
    const pose = POSE[mood];
    const ease = { duration: reduced ? 0 : 350, easing: Easing.out(Easing.cubic), useNativeDriver: native };
    const moves = [
      Animated.timing(tilt, { toValue: pose.tilt, ...ease }),
      Animated.timing(lift, { toValue: pose.lift, ...ease }),
      Animated.timing(scale, { toValue: pose.scale, ...ease }),
    ];
    if (!reduced && (mood === 'greet' || mood === 'welcome')) {
      const half = mood === 'greet' ? 900 : 600;
      const hop = Animated.sequence([
        Animated.timing(bob, { toValue: -3, duration: half, easing: Easing.inOut(Easing.sin), useNativeDriver: native }),
        Animated.timing(bob, { toValue: 0, duration: half, easing: Easing.inOut(Easing.sin), useNativeDriver: native }),
      ]);
      moves.push(Animated.sequence([hop, hop]));
    }
    if (!reduced && mood === 'error') {
      shake.setValue(0);
      moves.push(
        Animated.sequence(
          [-1, 1, 0].map((v) => Animated.timing(shake, { toValue: v, duration: 150, useNativeDriver: native })),
        ),
      );
    }
    const anim = Animated.parallel(moves);
    anim.start();
    return () => anim.stop();
  }, [mood, reduced, tilt, lift, scale, bob, shake]);

  const rotate = Animated.add(tilt, Animated.multiply(shake, 3)).interpolate({
    inputRange: [-360, 360],
    outputRange: ['-360deg', '360deg'],
  });

  return (
    <Animated.View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{
        width: 48,
        height: 54,
        transformOrigin: '50% 100%',
        transform: [
          { translateX: Animated.multiply(shake, 3) },
          { translateY: Animated.add(lift, bob) },
          { rotate },
          { scale },
        ],
      }}
    >
      <OwlSvg mood={mood} />
    </Animated.View>
  );
}

function OwlSvg({ mood }: { mood: OwlMood }): React.JSX.Element {
  const { ink: INK, belly: BELLY, wing: WING } = BODY[useTheme().mode];
  const eyesShut = mood === 'shy';
  const browsDown = mood === 'error';
  const happy = mood === 'ok' || mood === 'greet' || mood === 'welcome';
  const look = mood === 'watch' ? { dx: 1.2, dy: 0.5 } : { dx: 0, dy: 0 };
  const brow = (down: string, up: string, flat: string) => (browsDown ? down : happy ? up : flat);
  const line = { fill: 'none', stroke: FEATURE, strokeLinecap: 'round' as const };
  return (
    <Svg viewBox="0 2 64 64" width={48} height={54}>
      {/* thân */}
      <Ellipse cx={32} cy={42} rx={22} ry={24} fill={INK} />
      <Ellipse cx={32} cy={46} rx={14} ry={16} fill={BELLY} />
      <Circle cx={26} cy={48} r={2.2} fill={FACE} opacity={0.35} />
      <Circle cx={34} cy={52} r={1.8} fill={FACE} opacity={0.3} />
      <Circle cx={38} cy={44} r={1.6} fill={FACE} opacity={0.28} />
      {/* đầu + túm lông tai */}
      <Circle cx={32} cy={26} r={18} fill={INK} />
      <Path d="M16 18 L12 6 L24 14 Z" fill={INK} />
      <Path d="M48 18 L52 6 L40 14 Z" fill={INK} />
      {/* mặt */}
      <Ellipse cx={32} cy={28} rx={14} ry={12} fill={FACE} />
      <Path d={brow('M20 22 Q26 26 30 23', 'M20 23 Q26 20 30 22', 'M20 22 Q26 20 30 22')} strokeWidth={1.8} {...line} />
      <Path d={brow('M34 23 Q38 26 44 22', 'M34 22 Q38 20 44 23', 'M34 22 Q38 20 44 22')} strokeWidth={1.8} {...line} />
      {eyesShut ? (
        <>
          <Path d="M22 28 Q26 31 30 28" strokeWidth={2} {...line} />
          <Path d="M34 28 Q38 31 42 28" strokeWidth={2} {...line} />
        </>
      ) : (
        <>
          <Circle cx={26} cy={28} r={4.5} fill="#fff" />
          <Circle cx={26 + look.dx} cy={28 + look.dy} r={2.2} fill={FEATURE} />
          <Circle cx={38} cy={28} r={4.5} fill="#fff" />
          <Circle cx={38 + look.dx} cy={28 + look.dy} r={2.2} fill={FEATURE} />
        </>
      )}
      {/* mỏ, cánh, chân */}
      <Path d="M32 32 L28 36 L36 36 Z" fill={BEAK} />
      <Ellipse cx={0} cy={0} rx={6} ry={10} fill={WING} transform="translate(14 48) rotate(-20)" />
      <Ellipse cx={0} cy={0} rx={6} ry={10} fill={WING} transform="translate(50 48) rotate(20)" />
      <Path d="M24 64 Q26 61 28 64 M30 64 Q32 61 34 64 M36 64 Q38 61 40 64" strokeWidth={2} {...line} stroke={BEAK} />
    </Svg>
  );
}

const BUBBLE: Record<'neutral' | 'ok' | 'error', { box: string; tail: string; text: string }> = {
  neutral: { box: 'border-line bg-primary-soft', tail: 'border-line bg-primary-soft', text: 'text-ink' },
  ok: { box: 'border-success/40 bg-success-soft', tail: 'border-success/40 bg-success-soft', text: 'text-ink' },
  error: { box: 'border-danger/40 bg-danger-soft', tail: 'border-danger/40 bg-danger-soft', text: 'text-danger' },
};

/** Lời của cú: bật ra mỗi khi đổi câu. Là vùng đọc tự động cho trình đọc màn hình (như `role=status` của web). */
function OwlBubble({ mood, message }: OwlState): React.JSX.Element {
  const reduced = useReducedMotion();
  const pop = useState(() => new Animated.Value(1))[0];
  useEffect(() => {
    if (reduced) return;
    pop.setValue(0);
    const anim = Animated.timing(pop, {
      toValue: 1,
      duration: 450,
      easing: Easing.out(Easing.exp),
      useNativeDriver: native,
    });
    anim.start();
    return () => anim.stop();
  }, [message, reduced, pop]);

  const tone = BUBBLE[mood === 'error' ? 'error' : mood === 'ok' || mood === 'welcome' ? 'ok' : 'neutral'];
  return (
    <Animated.View
      accessibilityRole="text"
      accessibilityLiveRegion="polite"
      style={{
        opacity: pop,
        transform: [
          { translateY: pop.interpolate({ inputRange: [0, 1], outputRange: [-6, 0] }) },
          { scale: pop.interpolate({ inputRange: [0, 1], outputRange: [0.96, 1] }) },
        ],
      }}
    >
      {/* Animated.View không nhận className của NativeWind nên khung nằm ở View trong. */}
      <View className={cn('relative rounded-lg border px-3 py-2', tone.box)}>
        {/* Đuôi chỉ sang cú bên trái. */}
        <View
          className={cn('absolute -left-[5px] top-1/2 -mt-[4.5px] size-[9px] rotate-45 border-b border-l', tone.tail)}
        />
        <Text className={cn('font-medium text-[13px] leading-[18px]', tone.text)}>{message}</Text>
      </View>
    </Animated.View>
  );
}

/** Cú đứng bên trái, lời bên phải. Khung cao cố định để form không nhảy khi cú đổi câu (như web). */
export function OwlCluster({ owl }: { owl: OwlState }): React.JSX.Element {
  return (
    <View className="min-h-[62px] flex-row items-center gap-3">
      <LoginOwl mood={owl.mood} />
      <View className="flex-1 items-start">
        <OwlBubble mood={owl.mood} message={owl.message} />
      </View>
    </View>
  );
}
