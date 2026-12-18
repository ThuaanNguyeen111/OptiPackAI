import type { ReactNode } from 'react';

const isText = (node: ReactNode): boolean => typeof node === 'string' || typeof node === 'number';

/** "Chữ {biến}" là mảng: React Native cấm chữ nằm trần trong View nên phải bọc Text. */
export const isPlainText = (node: ReactNode): boolean => isText(node) || (Array.isArray(node) && node.every(isText));
