import { createContext } from 'react'
import type { MaterialLookEntry } from '../../../api/packaging-materials.api'

/**
 * 27/11/2026 — file GLB Admin gắn cho vật liệu chống sốc (trang Vật liệu đóng gói), theo loại vật liệu.
 * Thiếu = file Blender mặc định (MATERIAL_MODELS).
 */
export const MaterialModelOverrides = createContext<Partial<Record<string, string>>>({})

/** 27/11/2026 — cấu hình hình 3D Admin lưu theo mã vật tư (màu, chuyển động, tốc độ). Thiếu = mặc định. */
export const MaterialLooks = createContext<Record<string, MaterialLookEntry>>({})

/** Cấu hình của vật liệu chống sốc vẽ theo loại: mã đầu tiên cùng loại có cấu hình. */
export function lookForMaterialType(looks: Record<string, MaterialLookEntry>, type: string): MaterialLookEntry | undefined {
  return Object.values(looks).find((l) => l.kind === 'cushioning' && l.material_type === type)
}
