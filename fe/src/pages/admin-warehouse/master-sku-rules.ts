/**
 * 20/12/2026 — luật kiểm các nút ở tab SKU nội bộ, khớp BE (`master-skus.service.ts`,
 * `dto/master-sku.dto.ts`). Hàm thuần để test; BE vẫn kiểm lại mọi thứ.
 */

export const SKU_NAME_MIN = 2
export const SKU_NAME_MAX = 150
export const REPLACE_REASON_MIN = 3
export const REPLACE_REASON_MAX = 300

/** Tên SKU: 2–150 ký tự sau khi bỏ khoảng trắng đầu/cuối. */
export function skuNameIssue(name: string, vi = true): string | null {
  const length = name.trim().length
  if (length < SKU_NAME_MIN) return vi ? `Tên tối thiểu ${SKU_NAME_MIN} ký tự.` : `Name needs at least ${SKU_NAME_MIN} characters.`
  if (length > SKU_NAME_MAX) return vi ? `Tên tối đa ${SKU_NAME_MAX} ký tự (đang ${length}).` : `Name max ${SKU_NAME_MAX} characters.`
  return null
}

/** Số mẫu: số nguyên 1–999 (ghép thành 3 chữ số trong mã). */
export function parseModelNo(raw: string | number): number | null {
  const text = String(raw).trim()
  if (!/^\d{1,3}$/.test(text)) return null
  const value = Number(text)
  return value >= 1 && value <= 999 ? value : null
}

export function modelNoIssue(raw: string | number, vi = true): string | null {
  return parseModelNo(raw) === null ? (vi ? 'Số mẫu là số nguyên từ 1 đến 999.' : 'Model number must be a whole number 1–999.') : null
}

export function reasonIssue(reason: string, vi = true): string | null {
  const length = reason.trim().length
  if (length < REPLACE_REASON_MIN) return vi ? `Lý do tối thiểu ${REPLACE_REASON_MIN} ký tự.` : `Reason needs at least ${REPLACE_REASON_MIN} characters.`
  if (length > REPLACE_REASON_MAX) return vi ? `Lý do tối đa ${REPLACE_REASON_MAX} ký tự (đang ${length}).` : `Reason max ${REPLACE_REASON_MAX} characters.`
  return null
}

export function buildSkuCode(categoryCode: string, modelNo: number, colorCode: string, size: string): string {
  return `${categoryCode}-${String(modelNo).padStart(3, '0')}-${colorCode}-${size}`
}

/** Những gì còn thiếu trước khi tạo SKU — hiện ngay dưới nút Tạo. */
export function createSkuMissing(input: {
  category: string
  modelNo: string | number
  color: string
  size: string
  name: string
}, vi = true): string[] {
  const missing: string[] = []
  if (!input.category) missing.push(vi ? 'chọn danh mục' : 'pick a category')
  const model = modelNoIssue(input.modelNo, vi)
  if (model) missing.push(model)
  if (!input.color) missing.push(vi ? 'chọn màu' : 'pick a color')
  if (!input.size) missing.push(vi ? 'chọn size' : 'pick a size')
  const name = skuNameIssue(input.name, vi)
  if (name) missing.push(name)
  return missing
}

export type ReplaceCategory = { code: string; name: string; sizeScale: string[] }

export type ReplaceDraft = {
  code: string
  isActive: boolean
  replacedBy: string | null
  categoryCode: string
  modelNo: number
  colorCode: string
  size: string
  mappingCount: number
  nextCategory: string
  nextModel: string
  reason: string
}

/**
 * Lý do chặn Thay thế phía trình duyệt, cùng thứ tự với BE `evaluateReplace`:
 * SKU tắt/đã thay → đang nối sàn → số mẫu sai → danh mục không hợp lệ → size ngoài thang
 * → không đổi gì → lý do. `lock` = cả form không dùng được (không cần nhập gì thêm).
 * Mã mới đã có thì chỉ BE biết (GET replace-check).
 */
export function replaceIssues(draft: ReplaceDraft, categories: ReplaceCategory[], vi = true): {
  lock: string | null
  issues: string[]
  newCode: string | null
} {
  if (!draft.isActive) {
    return {
      lock: draft.replacedBy
        ? vi ? `SKU đã được thay bằng ${draft.replacedBy}.` : `Already replaced by ${draft.replacedBy}.`
        : vi ? 'SKU đang tắt — bật lại trước khi thay thế.' : 'SKU is off — reactivate it first.',
      issues: [],
      newCode: null,
    }
  }
  if (draft.mappingCount > 0) {
    return {
      lock: vi
        ? `SKU đang nối ${draft.mappingCount} SKU sàn. Mã đã nối sàn không đổi được.`
        : `Mapped to ${draft.mappingCount} seller SKU(s). A mapped code cannot change.`,
      issues: [],
      newCode: null,
    }
  }
  const issues: string[] = []
  const model = parseModelNo(draft.nextModel)
  if (model === null) issues.push(modelNoIssue(draft.nextModel, vi) ?? '')
  const category = categories.find((row) => row.code === draft.nextCategory)
  if (!category) {
    issues.push(vi ? 'Chọn danh mục cấp 2 đang bật.' : 'Pick an active level-2 category.')
  } else if (!category.sizeScale.includes(draft.size)) {
    issues.push(
      vi
        ? `Size ${draft.size} không thuộc thang size của ${category.code} (${category.sizeScale.join(', ') || 'trống'}).`
        : `Size ${draft.size} is not in ${category.code}'s size scale.`,
    )
  }
  const newCode = model === null ? null : buildSkuCode(draft.nextCategory || draft.categoryCode, model, draft.colorCode, draft.size)
  if (newCode !== null && newCode === draft.code) {
    issues.push(vi ? 'Chưa đổi gì — đổi danh mục hoặc số mẫu.' : 'Nothing changed — change the category or model number.')
  }
  const reason = reasonIssue(draft.reason, vi)
  if (reason) issues.push(reason)
  return { lock: null, issues, newCode }
}
