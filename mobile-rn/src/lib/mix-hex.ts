/** `color-mix(in srgb, a <share>, b)` của web; React Native không có hàm này. */
export function mixHex(a: string, b: string, share: number): string {
  const channel = (hex: string, at: number) => parseInt(hex.slice(at, at + 2), 16);
  return `#${[1, 3, 5]
    .map((at) => Math.round(channel(a, at) * share + channel(b, at) * (1 - share)).toString(16).padStart(2, '0'))
    .join('')}`;
}
