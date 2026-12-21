import AsyncStorage from '@react-native-async-storage/async-storage';
import { api, authStore } from '@/features/auth/auth-store';
import { UserRole } from '@/features/auth/auth-models';
import { defaultFeaturesFor } from '@/features/auth/role-permissions';
import { ApiError } from '@/lib/api/api-error';
import { isId, readList, readRecord } from '@/lib/api/response';
import { env } from '@/lib/env';
import { PickOutbox, type LocalPick } from './pick-outbox';
import { groupBucket, readGroup, readLine, type PickDetail, type PickWrite } from './picking-model';

type Loaded<T> = { data: T; cached: boolean };
const namespace = `optipack:v1:${env.apiBaseUrl}`;
const outbox = new PickOutbox(AsyncStorage, namespace);
const groupPath = (groupId: string) => `/order-groups/${encodeURIComponent(groupId)}`;

export function pickingOwner(state: Pick<ReturnType<typeof authStore.getState>, 'user' | 'features' | 'status'>): string | null {
  const { user, status, features } = state;
  if (status !== 'signedIn' || !user?.id) return null;
  if (user.role !== UserRole.WAREHOUSE_STAFF && user.role !== UserRole.ADMIN) return null;
  return (features ?? defaultFeaturesFor(user.role)).has('picking') ? user.id : null;
}

function mayWrite(owner: string): boolean {
  const current = authStore.getState();
  return !current.mustChangePassword && pickingOwner(current) === owner;
}

function assertOwner(owner: string): void {
  if (!mayWrite(owner)) throw new ApiError('Phiên làm việc đã đổi. Hãy đăng nhập lại.', { status: 401 });
}

async function saveCache(owner: string, key: string, data: unknown) {
  await AsyncStorage.setItem(`${namespace}:${owner}:cache:${key}`, JSON.stringify(data)).catch(() => {});
}

async function liveOrCache<T>(owner: string, key: string, fetch: () => Promise<T>): Promise<Loaded<T>> {
  try {
    assertOwner(owner);
    const data = await fetch();
    assertOwner(owner);
    await saveCache(owner, key, data);
    return { data, cached: false };
  } catch (error) {
    if (!(error instanceof ApiError) || !error.isRetryable) throw error;
    const cached = await AsyncStorage.getItem(`${namespace}:${owner}:cache:${key}`);
    if (cached === null) throw error;
    assertOwner(owner);
    return { data: JSON.parse(cached) as T, cached: true };
  }
}

async function fetchGroup(groupId: string) {
  return readGroup(await api.get(groupPath(groupId)));
}

async function fetchDetail(owner: string, groupId: string): Promise<PickDetail> {
  const group = await fetchGroup(groupId);
  if (groupBucket(group) !== 'work') return { group, warehouseId: group.warehouseId, lines: [] };
  assertOwner(owner);
  let warehouseId = group.warehouseId;
  if (!warehouseId) {
    const warehouses = readList(await api.get('/warehouse/warehouses')).map(readRecord);
    const active = warehouses.find((warehouse) => warehouse.isActive === true && isId(warehouse.id));
    if (active && isId(active.id)) warehouseId = active.id;
  }
  if (!warehouseId) throw new ApiError('Chưa có kho hoạt động để lấy hàng.', { status: 409 });
  assertOwner(owner);
  const lines = readList(await api.get(`/warehouse/${warehouseId}/picking-list/${group.id}`)).map(readLine);
  return { group, warehouseId, lines };
}

export const picking = {
  groups: (owner: string, bucket: ReturnType<typeof groupBucket>) => liveOrCache(owner, `groups:${bucket}`, async () => {
    const statuses = bucket === 'work' ? ['awaiting_packaging', 'picking']
      : bucket === 'review' ? ['partial_needs_review'] : [undefined];
    const pages = await Promise.all(statuses.map(async (status) => readList(await api.get('/order-groups', {
      query: { limit: 100, fulfillment_status: status },
    })).map(readGroup)));
    return [...new Map(pages.flat().map((group) => [group.id, group])).values()];
  }),
  search: async (owner: string, q: string) => {
    assertOwner(owner);
    const result = readList(await api.get('/order-groups', { query: { q } })).map(readGroup);
    assertOwner(owner);
    return result;
  },
  detail: async (owner: string, groupId: string) => {
    // shortcut: giữ lượt mở gần nhất, mở rộng bộ nhớ đệm khi thêm lấy chung nhiều nhóm.
    const result = await liveOrCache(owner, 'last-group', () => fetchDetail(owner, groupId));
    if (result.data.group.id !== groupId) {
      throw new ApiError('Nhóm này chưa có dữ liệu trên máy. Hãy mở lại khi có mạng.', { status: 404 });
    }
    return result;
  },
  entries: (owner: string) => outbox.list(owner),
  enqueue: async (owner: string, write: PickWrite) => {
    assertOwner(owner);
    await outbox.enqueue(owner, write);
  },
  dismiss: async (owner: string, entries: LocalPick | LocalPick[]) => {
    assertOwner(owner);
    await outbox.dismiss(owner, entries);
  },
  sync: (owner: string) => outbox.sync(
    owner,
    ({ groupId, body }) => api.post(`${groupPath(groupId)}/fulfillment/pick-item`, body),
    () => mayWrite(owner),
  ),
  assign: async (owner: string, group: PickDetail['group']) => {
    assertOwner(owner);
    const current = authStore.getState().user;
    const fresh = await fetchGroup(group.id);
    assertOwner(owner);
    if (groupBucket(fresh) !== 'work' || fresh.assignedTo) {
      throw new ApiError('Nhóm đã có người phụ trách hoặc đã đổi trạng thái. Hãy tải lại để kiểm tra.', { status: 409 });
    }
    await api.post(`${groupPath(group.id)}/assign`, current?.role === UserRole.WAREHOUSE_STAFF ? { staff_id: owner } : {});
  },
  // AOFP-520 — nhóm mới chờ xác nhận mới sang "picking" và quét được.
  start: async (owner: string, group: PickDetail['group']) => {
    assertOwner(owner);
    await api.post(`${groupPath(group.id)}/fulfillment/start-pick`, { expected_version: group.version });
  },
  finish: async (owner: string, detail: PickDetail) => {
    assertOwner(owner);
    const fresh = await fetchGroup(detail.group.id);
    assertOwner(owner);
    if (fresh.round !== detail.group.round || fresh.status !== 'picking') {
      throw new ApiError('Lượt lấy hoặc trạng thái đã đổi. Hãy tải lại để kiểm tra.', { status: 409 });
    }
    const group = readGroup(await api.post(`${groupPath(fresh.id)}/fulfillment/pick`, { expected_version: fresh.version }));
    await saveCache(owner, 'last-group', { ...detail, group, lines: [] });
    return group;
  },
  reportMissing: async (owner: string, detail: PickDetail, sku: string, count: number, note: string) => {
    assertOwner(owner);
    const group = readGroup(await api.post(`${groupPath(detail.group.id)}/fulfillment/report-missing`, {
      sku,
      missing_quantity: count,
      warehouse_id: detail.warehouseId,
      expected_version: detail.group.version,
      ...(note.trim() ? { note: note.trim() } : {}),
    }));
    await saveCache(owner, 'last-group', { ...detail, group, lines: [] });
    return group;
  },
};
