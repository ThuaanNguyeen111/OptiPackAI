import { api } from '@/features/auth/auth-store';
import { mapOrderGroup, type OrderGroup } from '@optipack/ops-core/order-groups';
import { PACK_TABS, readPlan, type PackTab, type PackingPlan } from './packing-model';

const planPath = (groupId: string, action = '') => `/order-groups/${encodeURIComponent(groupId)}/packing-plan${action}`;

function readGroups(raw: unknown): OrderGroup[] {
  return Array.isArray(raw) ? raw.map(mapOrderGroup).filter((row): row is OrderGroup => row !== null) : [];
}

/** POST trả `{ plan }` có kế hoạch; null ở đây là BE trả sai. */
async function post(groupId: string, action: string, body: Record<string, unknown>): Promise<PackingPlan> {
  const plan = readPlan(await api.post(planPath(groupId, action), body));
  if (!plan) throw new Error('Máy chủ không trả kế hoạch sau thao tác.');
  return plan;
}

export const packing = {
  /** Nhân viên đóng gói: BE tự lọc chỉ nhóm giao cho người đó. */
  async queue(tab: PackTab): Promise<OrderGroup[]> {
    const statuses = PACK_TABS.find((item) => item.value === tab)?.statuses ?? [];
    const lists = await Promise.all(statuses.map(async (status) => readGroups(await api.get('/order-groups', { query: { fulfillment_status: status } }))));
    const byId = new Map(lists.flat().map((group) => [group.id, group]));
    return [...byId.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  },
  async plan(groupId: string): Promise<PackingPlan | null> {
    return readPlan(await api.get(planPath(groupId)));
  },
  /** Cài đặt «niêm phong phải có ảnh». Lỗi thì coi như không bắt (BE vẫn chặn đúng). */
  async requireSealPhoto(): Promise<boolean> {
    try {
      const raw = await api.get<{ settings?: { requireSealPhoto?: unknown } }>('/packing/settings');
      return raw.settings?.requireSealPhoto === true;
    } catch {
      return false;
    }
  },
  approve(groupId: string, plan: PackingPlan, overrideReason: string): Promise<PackingPlan> {
    return post(groupId, '/approve', { expected_version: plan.version, ...(overrideReason.trim() ? { override_reason: overrideReason.trim() } : {}) });
  },
  slipsPrinted(groupId: string, plan: PackingPlan, parcelNo: number): Promise<PackingPlan> {
    return post(groupId, '/slips-printed', { expected_version: plan.version, parcel_no: parcelNo });
  },
  seal(groupId: string, plan: PackingPlan, parcelNo: number, weightKg: number, photoUrls: string[]): Promise<PackingPlan> {
    return post(groupId, `/parcels/${String(parcelNo)}/seal`, { expected_version: plan.version, weight_kg: weightKg, ...(photoUrls.length ? { photo_urls: photoUrls } : {}) });
  },
  /** AOFP-772 — gọi thẳng khi kế hoạch chờ chấp nhận hoặc tính lỗi; kho quét bù rồi kế hoạch tự tính lại. */
  backToPicking(groupId: string, plan: PackingPlan, items: { sku: string; quantity: number; restock?: boolean }[], note: string): Promise<PackingPlan> {
    return post(groupId, '/back-to-picking', { expected_version: plan.version, items, ...(note.trim() ? { note: note.trim() } : {}) });
  },
  finish(groupId: string, plan: PackingPlan): Promise<PackingPlan> {
    return post(groupId, '/finish', { expected_version: plan.version });
  },
  /** Kiện chưa có hướng dẫn: nhờ BE viết (trang hướng dẫn nhúng không tự xin). */
  writeGuide(groupId: string, parcelNo: number): Promise<PackingPlan> {
    return post(groupId, `/parcels/${String(parcelNo)}/guide`, {});
  },
  /** `approve`: giao phần có sẵn; false: lấy lại (trả hàng đã lấy về kệ). */
  async decidePartial(group: OrderGroup, approve: boolean): Promise<void> {
    await api.post(`/order-groups/${encodeURIComponent(group.id)}/fulfillment/decide-partial`, { approve, expected_version: group.version });
  },
};

export const slipPath = (groupId: string, parcelNo: number) => `/documents/packing-slip/${encodeURIComponent(groupId)}?parcel=${String(parcelNo)}`;
export const groupLabelPath = (groupId: string, parcelNo: number) => `/documents/group-label/${encodeURIComponent(groupId)}?parcel=${String(parcelNo)}`;
