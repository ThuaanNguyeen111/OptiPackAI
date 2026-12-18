import Constants from 'expo-constants';

export const RELEASES_URL = 'https://github.com/ThuaanNguyeen111/OptiPackAI/releases';
/** Tên file cố định nên link `latest` luôn là APK mới nhất (cũng là nút «Tải app» trên web). */
export const LATEST_APK_URL = `${RELEASES_URL}/latest/download/optipack.apk`;

/** `android-2026.12.18.2` (hoặc URL …/tag/android-2026.12.18.2, hoặc `2026.12.18.2`) → [2026, 12, 18, 2]. */
export function releaseParts(value: string): number[] | null {
  const match = /(\d{4}(?:\.\d+)+)\/?$/.exec(value.trim());
  return match ? match[1].split('.').map(Number) : null;
}

/** Bản trên GitHub mới hơn bản đang cài? Không đọc được số nào thì coi như không (khỏi báo nhầm). */
export function isNewerRelease(latest: string, current: string): boolean {
  const a = releaseParts(latest);
  const b = releaseParts(current);
  if (!a || !b) return false;
  for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
    const diff = (a[i] ?? 0) - (b[i] ?? 0);
    if (diff !== 0) return diff > 0;
  }
  return false;
}

/** Bản đang cài: `expo.extra.release` trong app.json, đặt đúng tag trước mỗi lần build APK phát hành. */
export function currentRelease(): string | null {
  const release: unknown = Constants.expoConfig?.extra?.release;
  return typeof release === 'string' && release ? release : null;
}

/** Tag bản mới nhất: GitHub chuyển `…/releases/latest` sang `…/releases/tag/<tag>` (không tốn hạn mức API). */
export async function latestReleaseTag(): Promise<string | null> {
  const res = await fetch(`${RELEASES_URL}/latest`, { method: 'HEAD' });
  const match = /\/releases\/tag\/([^/?#]+)/.exec(res.url);
  return match ? decodeURIComponent(match[1]) : null;
}

/** «android-2026.12.18.2» → «18/12/2026» cho người đọc. */
export function releaseLabel(tag: string): string {
  const parts = releaseParts(tag);
  if (!parts || parts.length < 3) return tag;
  const [year, month, day] = parts;
  return `${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}/${String(year)}`;
}
