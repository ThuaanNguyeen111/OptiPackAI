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
  /** 0 = chưa ai sửa, đang dùng quy trình mặc định. */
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

export async function listProcedures(): Promise<Record<ProcedureKind, Procedure>> {
  return (await apiRequest<{ procedures: Record<ProcedureKind, Procedure> }>('/packing/procedures', { auth: true })).procedures
}

export async function saveProcedure(
  kind: ProcedureKind,
  body: { expected_version: number; steps: ProcedureStepInput[]; reason: ProcedureReason; note: string | null },
): Promise<Procedure> {
  return (await apiRequest<{ procedure: Procedure }>(`/packing/procedures/${kind}`, { method: 'PUT', auth: true, body })).procedure
}

export async function listProcedureHistory(kind: ProcedureKind): Promise<ProcedureHistoryEntry[]> {
  return (await apiRequest<{ items: ProcedureHistoryEntry[] }>(`/packing/procedures/${kind}/history`, { auth: true })).items
}

export async function revertProcedure(kind: ProcedureKind, toVersion: number, expectedVersion: number): Promise<Procedure> {
  return (
    await apiRequest<{ procedure: Procedure }>(`/packing/procedures/${kind}/revert`, {
      method: 'POST',
      auth: true,
      body: { to_version: toVersion, expected_version: expectedVersion },
    })
  ).procedure
}
