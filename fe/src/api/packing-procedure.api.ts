import { apiRequest } from '../lib/api'

/** AOFP-772 — quy trình mẫu: các bước thao tác chung của một kiện (BE: packing-procedure.service.ts). */
export type ProcedureKind = 'carton' | 'mailer'
export type ProcedureReason = 'faster' | 'safer' | 'missing_step' | 'wrong_in_practice' | 'other'

export type ProcedureStep = {
  code: string
  text: string
  tip: string | null
  /** placements = khối bước đặt món của bộ giải; builtin = bước có sẵn; custom = bước kho tự thêm. */
  type: 'placements' | 'builtin' | 'custom'
  /** Bước có cổng chặn ở BE: sửa câu được, không xoá được. */
  locked: boolean
}

export type Procedure = {
  kind: ProcedureKind
  /** Kho đang xem; null = quy trình dùng chung. BE trước bản theo kho không trả. */
  warehouseId?: string | null
  /** Kho này chưa có quy trình riêng: các bước đang lấy từ bản dùng chung. */
  inherited?: boolean
  /** Version của phạm vi đang xem (kho, hoặc dùng chung). 0 = chưa ai lưu cho phạm vi này. */
  version: number
  steps: ProcedureStep[]
  updatedByName: string | null
  updatedAt: string | null
}

export type ProcedureHistoryEntry = Procedure & {
  reason: ProcedureReason
  note: string | null
  revertedFrom: number | null
  active: boolean
}

/** Bước gửi lên khi lưu: bước mới thêm chưa có mã (BE tự cấp). */
export type ProcedureStepInput = { code: string | null; text: string; tip: string | null }

export type ProcedureWarehouse = { id: string; code: string; name: string }

/** `?warehouse_id=`; bỏ trống = quy trình dùng chung. */
const scope = (warehouseId: string | null): string => (warehouseId ? `?warehouse_id=${encodeURIComponent(warehouseId)}` : '')

/** Hai quy trình (thùng, túi) của một kho, kèm danh sách kho để chọn. `warehouseId: null` = bản dùng chung. */
export async function listProcedures(warehouseId: string | null = null): Promise<{ procedures: Record<ProcedureKind, Procedure>; warehouses: ProcedureWarehouse[] }> {
  const res = await apiRequest<{ procedures: Record<ProcedureKind, Procedure>; warehouses?: ProcedureWarehouse[] }>(`/packing/procedures${scope(warehouseId)}`, { auth: true })
  return { procedures: res.procedures, warehouses: res.warehouses ?? [] }
}

export async function saveProcedure(
  kind: ProcedureKind,
  body: { expected_version: number; steps: ProcedureStepInput[]; reason: ProcedureReason; note: string | null },
  warehouseId: string | null = null,
): Promise<Procedure> {
  return (await apiRequest<{ procedure: Procedure }>(`/packing/procedures/${kind}${scope(warehouseId)}`, { method: 'PUT', auth: true, body })).procedure
}

export async function listProcedureHistory(kind: ProcedureKind, warehouseId: string | null = null): Promise<ProcedureHistoryEntry[]> {
  return (await apiRequest<{ items: ProcedureHistoryEntry[] }>(`/packing/procedures/${kind}/history${scope(warehouseId)}`, { auth: true })).items
}

export async function revertProcedure(kind: ProcedureKind, toVersion: number, expectedVersion: number, warehouseId: string | null = null): Promise<Procedure> {
  return (
    await apiRequest<{ procedure: Procedure }>(`/packing/procedures/${kind}/revert${scope(warehouseId)}`, {
      method: 'POST',
      auth: true,
      body: { to_version: toVersion, expected_version: expectedVersion },
    })
  ).procedure
}
