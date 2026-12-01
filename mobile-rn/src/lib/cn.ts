import { twMerge } from 'tailwind-merge';

/** Như fe/src/lib/cn.ts: lớp truyền sau thắng lớp mặc định (vd `text-2xl` đè `text-sm` của Text). */
export function cn(...parts: (string | false | null | undefined)[]): string {
  return twMerge(parts.filter(Boolean).join(' '));
}
