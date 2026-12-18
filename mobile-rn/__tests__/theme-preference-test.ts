import { resolveThemeMode, webThemeScript } from '@/theme/theme-preference';

jest.mock('@react-native-async-storage/async-storage', () => jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'));

it('Theo máy theo cài đặt điện thoại, Sáng/Tối ghi đè; web nhận cùng chế độ', () => {
  expect(resolveThemeMode('system', 'dark')).toBe('dark');
  expect(resolveThemeMode('system', null)).toBe('light');
  expect(resolveThemeMode('light', 'dark')).toBe('light');
  expect(resolveThemeMode('dark', 'light')).toBe('dark');
  expect(webThemeScript('dark')).toContain(`localStorage.setItem('optipack-theme',"dark")`);
});
