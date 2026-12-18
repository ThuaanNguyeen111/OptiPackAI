import { isNewerRelease, releaseLabel, releaseParts } from '@/features/update/app-update';

jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { extra: {} } } }));

describe('so bản phát hành', () => {
  it('đọc số từ tag, URL hoặc số trần', () => {
    expect(releaseParts('android-2026.12.18')).toEqual([2026, 12, 18]);
    expect(releaseParts('https://github.com/x/y/releases/tag/android-2026.12.18.2')).toEqual([2026, 12, 18, 2]);
    expect(releaseParts('v1')).toBeNull();
  });

  it('bản sau ngày hoặc cùng ngày lần thứ 2 là mới hơn; bằng hoặc cũ hơn thì không', () => {
    expect(isNewerRelease('android-2026.12.18.2', 'android-2026.12.18')).toBe(true);
    expect(isNewerRelease('android-2026.12.19', 'android-2026.12.18.2')).toBe(true);
    expect(isNewerRelease('android-2026.12.18', 'android-2026.12.18')).toBe(false);
    expect(isNewerRelease('android-2026.12.17', 'android-2026.12.18')).toBe(false);
    expect(isNewerRelease('android-2026.12.18', 'android-2026.12.18.0')).toBe(false);
  });

  it('tag lạ không báo nhầm', () => {
    expect(isNewerRelease('nightly', 'android-2026.12.18')).toBe(false);
  });

  it('nhãn ngày cho người đọc', () => {
    expect(releaseLabel('android-2026.12.18.2')).toBe('18/12/2026');
  });
});
