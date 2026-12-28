/** Dùng chung với app: packages/ops-core/src/dashboard-format.ts. */
import { num } from '@optipack/ops-core/dashboard-format'

export * from '@optipack/ops-core/dashboard-format'

/** Số phút, tối đa 1 chữ số lẻ; null là chưa có dữ liệu. */
export const minutes = (value: number | null, vi: boolean): string => (value === null ? (vi ? 'Chưa có' : 'None yet') : `${num(value, 1)} ${vi ? 'phút' : 'min'}`)
