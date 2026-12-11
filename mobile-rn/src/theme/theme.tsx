import { createContext, useContext, type ReactNode } from 'react';
import { useColorScheme, View } from 'react-native';
import { vars } from 'nativewind';
import tokens from './tokens.json';
import { resolveThemeMode, themePreference } from './theme-preference';

export type ThemeMode = 'light' | 'dark';
export type ThemeHex = (typeof tokens.hex)['light'];

const varStyles = { light: vars(tokens.vars.light), dark: vars(tokens.vars.dark) };

const ThemeContext = createContext<{ mode: ThemeMode; hex: ThemeHex }>({ mode: 'light', hex: tokens.hex.light });

/**
 * Đặt biến màu --ui-* ở gốc cây (giống `html.light` / `html.dark` trên web) nên lớp
 * `bg-primary`, `text-ink`… tự đổi theo chế độ. Chế độ theo lựa chọn trong Menu (AOFP-548), mặc định theo máy.
 */
export function ThemeProvider({ children }: { children: ReactNode }): React.JSX.Element {
  const system = useColorScheme();
  const preference = themePreference((s) => s.preference);
  const mode = resolveThemeMode(preference, system);
  return (
    <ThemeContext.Provider value={{ mode, hex: tokens.hex[mode] }}>
      <View style={varStyles[mode]} className="flex-1 bg-surface-sunken">
        {children}
      </View>
    </ThemeContext.Provider>
  );
}

/** Màu hex cho chỗ không nhận className (icon, vòng xoay). Khoá là tên biến web bỏ `--`, vd `ui-primary`. */
export function useTheme(): { mode: ThemeMode; hex: ThemeHex } {
  return useContext(ThemeContext);
}
