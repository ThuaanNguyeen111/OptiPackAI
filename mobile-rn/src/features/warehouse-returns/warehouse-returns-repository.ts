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
import { mapQuarantineLine, type QuarantineLine, type ReturnRequest } from '@optipack/ops-core/returns';
import type { Shipment } from '@optipack/ops-core/shipments';
import { inspectLines, receiveKey, type BinPick, type InspectDraft, type PackagingInput, type ReceiveWrite } from './warehouse-returns-model';

const outbox = new Outbox<ReceiveWrite>(AsyncStorage, `optipack:v1:${env.apiBaseUrl}`, 'receive', receiveKey);
const stock = createStockRepository(api);

/** Khớp `@Roles` của BE: nhận, kiểm, xử lý cách ly là việc của kho + Admin. */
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
  async slips(status: 'awaiting_receipt' | 'received'): Promise<ReturnRequest[]> {
    return readReturnList(await api.get('/returns', { query: { status, limit: 100 } })).items;
  },
  async quarantine(): Promise<QuarantineLine[]> {
    const res = await api.get('/returns/quarantine');
    return Array.isArray(res) ? res.map(mapQuarantineLine).filter((line): line is QuarantineLine => line !== null) : [];
  },
  async get(id: string): Promise<ReturnRequest> {
    return readReturn(await api.get(`/returns/${encodeURIComponent(id)}`));
  },
  /** Số việc chờ ở kho (hiện trên mục Menu), gồm cả hàng cách ly như web. */
  async pendingCount(): Promise<number> {
    const [returning, awaiting, received, quarantine] = await Promise.all([
      api.get('/shipments', { query: { status: 'returning_to_warehouse', limit: 100 } }).then((res) => readShipmentList(res).length),
      total('awaiting_receipt'),
      total('received'),
      warehouseReturns.quarantine(),
    ]);
    return returning + awaiting + received + quarantine.length;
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
  async resolveQuarantine(line: QuarantineLine, action: 'restock' | 'discard', bin: BinPick | null, confirmOtherBin: boolean): Promise<void> {
    await api.post(`/returns/${encodeURIComponent(line.returnId)}/quarantine/${String(line.lineIndex)}/resolve`, {
      action,
      ...(action === 'restock' && bin ? { warehouse_id: bin.warehouseId, bin_location_id: bin.id } : {}),
      ...(confirmOtherBin ? { confirm_other_bin: true } : {}),
    });
  },
};
