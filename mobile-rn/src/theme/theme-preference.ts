import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import type { ThemeMode } from './theme';

/** AOFP-548 — người dùng chọn giao diện trong Menu; «Theo máy» = theo cài đặt sáng/tối của điện thoại. */
export type ThemePreference = 'system' | ThemeMode;

const KEY = 'optipack:theme';
const isPreference = (value: unknown): value is ThemePreference =>
  value === 'system' || value === 'light' || value === 'dark';

export const themePreference = create<{ preference: ThemePreference }>(() => ({ preference: 'system' }));

/** Đọc lựa chọn đã lưu lúc mở app (lỗi đọc thì giữ «Theo máy»). */
export async function restoreThemePreference(): Promise<void> {
  const saved = await AsyncStorage.getItem(KEY).catch(() => null);
  if (isPreference(saved)) themePreference.setState({ preference: saved });
}

export function setThemePreference(preference: ThemePreference): void {
  themePreference.setState({ preference });
  void AsyncStorage.setItem(KEY, preference).catch(() => {});
}

export function resolveThemeMode(preference: ThemePreference, system: 'light' | 'dark' | null | undefined): ThemeMode {
  return preference === 'system' ? (system === 'dark' ? 'dark' : 'light') : preference;
}

/**
 * Tab web trong app (WebView) dùng giao diện của web: web đọc `localStorage['optipack-theme']` lúc nạp
 * (fe/index.html) — ghi vào đó rồi đổi lớp `light`/`dark` ngay, giống `applyTheme` của web.
 */
export function webThemeScript(mode: ThemeMode): string {
  const m = JSON.stringify(mode);
  return `try{localStorage.setItem('optipack-theme',${m});var r=document.documentElement;if(r){r.classList.remove('light','dark');r.classList.add(${m});r.style.colorScheme=${m};}}catch(e){}true;`;
}
