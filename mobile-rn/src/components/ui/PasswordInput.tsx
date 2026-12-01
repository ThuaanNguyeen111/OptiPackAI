import { useState } from 'react';
import { Pressable } from 'react-native';
import { Eye, EyeOff } from 'lucide-react-native';
import { useTheme } from '@/theme/theme';
import { Input } from './Input';

/** Ô mật khẩu có nút hiện / ẩn. */
export function PasswordInput(props: React.ComponentProps<typeof Input>): React.JSX.Element {
  const { hex } = useTheme();
  const [show, setShow] = useState(false);
  return (
    <Input
      secureTextEntry={!show}
      autoCapitalize="none"
      autoCorrect={false}
      {...props}
      suffix={
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={show ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
          hitSlop={8}
          onPress={() => setShow((v) => !v)}
          className="size-10 items-center justify-center rounded-md active:bg-surface-alt"
        >
          {show ? <EyeOff size={18} color={hex['ui-ink-subtle']} /> : <Eye size={18} color={hex['ui-ink-subtle']} />}
        </Pressable>
      }
    />
  );
}
