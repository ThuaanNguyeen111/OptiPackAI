import AsyncStorage from '@react-native-async-storage/async-storage';
import { api, authStore, type AuthState } from '@/features/auth/auth-store';
import { UserRole } from '@/features/auth/auth-models';
import { Outbox } from '@/features/picking/pick-outbox';
import { readReturn, readReturnList } from '@/features/returns/returns-model';
import { readShipmentList } from '@/features/shipping/shipping-model';
import { activeWarehouse, type Warehouse } from '@/features/stock/stock-model';
import { createStockRepository } from '@/features/stock/stock-repository';
import { ApiError } from '@/lib/api/api-error';
import { readList } from '@/lib/api/response';
import { env } from '@/lib/env';
import type { ReturnRequest } from '@optipack/ops-core/returns';
import type { Shipment } from '@optipack/ops-core/shipments';
import { inspectLines, receiveKey, type BinPick, type InspectDraft, type PackagingInput, type ReceiveWrite } from './warehouse-returns-model';

const outbox = new Outbox<ReceiveWrite>(AsyncStorage, `optipack:v1:${env.apiBaseUrl}`, 'receive', receiveKey);
const stock = createStockRepository(api);

/** Khớp `@Roles` của BE: nhận và kiểm hàng hoàn là việc của kho + Admin. */
export function warehouseReturnsOwner({ status, user }: Pick<AuthState, 'status' | 'user'>): string | null {
  if (status !== 'signedIn' || !user?.id) return null;
  return user.role === UserRole.WAREHOUSE_STAFF || user.role === UserRole.ADMIN ? user.id : null;
}

const mayWrite = (owner: string) => warehouseReturnsOwner(authStore.getState()) === owner && !authStore.getState().mustChangePassword;

async function total(status: string): Promise<number> {
  return readReturnList(await api.get('/returns', { query: { status, limit: 1 } })).total;
}

export const warehouseReturns = {
  async returning(): Promise<Shipment[]> {
    return readShipmentList(await api.get('/shipments', { query: { status: 'returning_to_warehouse', limit: 100 } }));
  },
  async slips(status: 'awaiting_receipt' | 'waiting_decision' | 'received'): Promise<ReturnRequest[]> {
    return readReturnList(await api.get('/returns', { query: { status, limit: 100 } })).items;
  },
  async get(id: string): Promise<ReturnRequest> {
    return readReturn(await api.get(`/returns/${encodeURIComponent(id)}`));
  },
  /** Số việc chờ ở kho (hiện trên mục Menu). */
  async pendingCount(): Promise<number> {
    const [returning, awaiting, received] = await Promise.all([
      api.get('/shipments', { query: { status: 'returning_to_warehouse', limit: 100 } }).then((res) => readShipmentList(res).length),
      total('awaiting_receipt'),
      total('received'),
    ]);
    return returning + awaiting + received;
  },

  entries: (owner: string) => outbox.list(owner),
  async enqueue(owner: string, write: ReceiveWrite): Promise<void> {
    await outbox.enqueue(owner, write);
  },
  dismiss: (owner: string, entry: Awaited<ReturnType<typeof outbox.list>>[number]) => outbox.dismiss(owner, entry),
  sync: (owner: string) => outbox.sync(
    owner,
    ({ kind, groupId, version }) => api.post(
      kind === 'shipment' ? `/shipments/${encodeURIComponent(groupId)}/receive-return` : `/returns/${encodeURIComponent(groupId)}/receive`,
      { expected_version: version },
    ),
    () => mayWrite(owner),
  ),

  async warehouses(): Promise<Warehouse[]> {
    return readList(await api.get('/warehouse/warehouses')).flatMap((row) => {
      const warehouse = activeWarehouse([row]);
      return warehouse ? [warehouse] : [];
    });
  },
  /** 23/12/2026 — mã vật liệu chỉ dùng một lần (`reusable = false`), như web: kiểm hàng hoàn tự chọn Loại bỏ. */
  async singleUseCodes(): Promise<string[]> {
    return readList(await api.get('/packaging-materials', { query: { include_inactive: 'true' } })).flatMap((row) => {
      const material = row as { code?: unknown; reusable?: unknown };
      return typeof material.code === 'string' && material.reusable === false ? [material.code.trim().toUpperCase()] : [];
    });
  },
  stock: (warehouse: Warehouse) => stock.overview(warehouse),
  /** Mã ô quét được → ô trong kho đã chọn. */
  async binByCode(warehouseId: string, code: string): Promise<BinPick> {
    const { bin } = await stock.bin(warehouseId, code);
    if (!bin.active) throw new ApiError('Ô này không còn hoạt động.', { status: 409 });
    return { warehouseId, id: bin.id, code: bin.code };
  },
  /** Ảnh tải lên một lần ở màn kiểm (`uploadProofPhotos`): hỏi xác nhận ô khác rồi gửi lại không phải tải lại ảnh. */
  async inspect(slip: ReturnRequest, lines: InspectDraft[], urls: string[], confirmOtherBin: boolean, packaging: PackagingInput[]): Promise<ReturnRequest> {
    return readReturn(await api.post(`/returns/${encodeURIComponent(slip.id)}/inspect`, {
      expected_version: slip.version,
      lines: inspectLines(lines, confirmOtherBin),
      ...(packaging.length ? { packaging } : {}),
      ...(urls.length ? { photo_urls: urls } : {}),
    }));
  },
};
