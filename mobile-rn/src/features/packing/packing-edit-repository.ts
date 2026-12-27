import { api } from '@/features/auth/auth-store';
import { readPlan, type PackingPlan } from './packing-model';
import type { LearnedChange, LearnedProposal, MyFeedback, Procedure, ProcedureHistoryEntry, ProcedureKind, ReconfigureBody, ReconfigureOptions, ReviewItem } from './packing-edit-model';

const planPath = (groupId: string, action = '') => `/order-groups/${encodeURIComponent(groupId)}/packing-plan${action}`;
/** `?warehouse_id=`; bỏ trống = quy trình dùng chung. */
const scope = (warehouseId: string | null): string => (warehouseId ? `?warehouse_id=${encodeURIComponent(warehouseId)}` : '');

export type ProcedureWarehouse = { id: string; code: string; name: string };

/** AOFP-772 — các lời gọi của màn cấu hình lại, quy trình mẫu, đề xuất sửa bước và góp ý. */
export const packingEdit = {
  async reconfigureOptions(groupId: string): Promise<ReconfigureOptions> {
    const raw = await api.get<Partial<ReconfigureOptions>>(planPath(groupId, '/reconfigure-options'));
    return { items: Array.isArray(raw.items) ? raw.items : [], boxes: Array.isArray(raw.boxes) ? raw.boxes : [] };
  },
  /** Lưu là áp ngay; `learned` cho biết cách sửa đã lặp bao nhiêu lần và đã thành luật chưa. */
  async reconfigure(groupId: string, body: ReconfigureBody): Promise<{ plan: PackingPlan; learned: LearnedChange[] }> {
    const raw = await api.post<{ learned?: LearnedChange[] }>(planPath(groupId, '/reconfigure'), body);
    const plan = readPlan(raw);
    if (!plan) throw new Error('Máy chủ không trả kế hoạch sau khi lưu.');
    return { plan, learned: Array.isArray(raw.learned) ? raw.learned : [] };
  },

  async procedures(warehouseId: string | null): Promise<{ procedures: Record<ProcedureKind, Procedure>; warehouses: ProcedureWarehouse[] }> {
    const raw = await api.get<{ procedures: Record<ProcedureKind, Procedure>; warehouses?: ProcedureWarehouse[] }>(`/packing/procedures${scope(warehouseId)}`);
    return { procedures: raw.procedures, warehouses: raw.warehouses ?? [] };
  },
  async saveProcedure(kind: ProcedureKind, warehouseId: string | null, body: Record<string, unknown>): Promise<Procedure> {
    return (await api.put<{ procedure: Procedure }>(`/packing/procedures/${kind}${scope(warehouseId)}`, body)).procedure;
  },
  /** Chỉ Admin. */
  async history(kind: ProcedureKind, warehouseId: string | null): Promise<ProcedureHistoryEntry[]> {
    return (await api.get<{ items?: ProcedureHistoryEntry[] }>(`/packing/procedures/${kind}/history${scope(warehouseId)}`)).items ?? [];
  },
  /** Chỉ Admin. Hoàn tác tạo một bản mới giống bản cũ; lịch sử vẫn giữ. */
  async revert(kind: ProcedureKind, warehouseId: string | null, toVersion: number, expectedVersion: number): Promise<Procedure> {
    return (await api.post<{ procedure: Procedure }>(`/packing/procedures/${kind}/revert${scope(warehouseId)}`, { to_version: toVersion, expected_version: expectedVersion })).procedure;
  },

  async stepProposal(groupId: string, parcelNo: number, body: Record<string, unknown>): Promise<void> {
    await api.post(planPath(groupId, `/parcels/${String(parcelNo)}/guide/step-proposal`), body);
  },
  async feedback(groupId: string, parcelNo: number, body: { topic: string; comment: string; step_no?: number }): Promise<void> {
    await api.post(planPath(groupId, `/parcels/${String(parcelNo)}/guide/feedback`), body);
  },
  /** Góp ý đã có cho đúng bước này của kiện cùng loại hàng, nhiều người +1 nhất trước. */
  async similarFeedback(groupId: string, parcelNo: number, step: number): Promise<MyFeedback[]> {
    return (await api.get<{ items?: MyFeedback[] }>(planPath(groupId, `/parcels/${String(parcelNo)}/guide/feedback-similar`), { query: { step: String(step) } })).items ?? [];
  },
  async support(id: string): Promise<number> {
    return (await api.post<{ supportCount: number }>(`/packing/guide-feedback/${encodeURIComponent(id)}/support`, {})).supportCount;
  },
  // ---- AOFP-846 — màn duyệt của Admin
  async pendingFeedback(): Promise<ReviewItem[]> {
    return (await api.get<{ items?: ReviewItem[] }>('/packing/guide-feedback', { query: { unreviewed: 'true', limit: '50' } })).items ?? [];
  },
  /** `body` từ `approveBody`, hoặc `{ decision: 'rejected', note }`. */
  async review(id: string, body: Record<string, unknown>): Promise<void> {
    await api.post(`/packing/guide-feedback/${encodeURIComponent(id)}/review`, body);
  },
  async learned(view: 'pending' | 'rules'): Promise<LearnedProposal[]> {
    return (await api.get<{ items?: LearnedProposal[] }>('/packing/reconfigure-proposals', { query: { view } })).items ?? [];
  },
  async decideLearned(id: string, action: 'approve' | 'reject' | 'disable'): Promise<void> {
    await api.post(`/packing/reconfigure-proposals/${encodeURIComponent(id)}/decision`, { action });
  },
  async myFeedback(): Promise<MyFeedback[]> {
    return (await api.get<{ items?: MyFeedback[] }>('/packing/guide-feedback/mine')).items ?? [];
  },
};
