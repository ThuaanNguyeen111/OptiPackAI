import { UserRole } from '@/features/auth/auth-models';
import type { AuthState } from '@/features/auth/auth-store';
import { defaultFeaturesFor } from '@/features/auth/role-permissions';
import { ApiError } from '@/lib/api/api-error';
import { isId, readList } from '@/lib/api/response';
import { activeWarehouse, cleanBinCode, readBinDetail, readBinSummary, readItem, readZone, type Occupancy, type StockOverview, type Warehouse } from './stock-model';

type Reader = { get(path: string, options?: { query: { occupancy: Occupancy } }): Promise<unknown> };
const warehousePath = '/warehouse/warehouses';

export function stockOwner({ status, user, features }: Pick<AuthState, 'status' | 'user' | 'features'>): string | null {
  if (status !== 'signedIn' || !user?.id) return null;
  if (user.role !== UserRole.WAREHOUSE_STAFF && user.role !== UserRole.ADMIN) return null;
  return (features ?? defaultFeaturesFor(user.role)).has('inventory') ? user.id : null;
}

export function createStockRepository(client: Reader) {
  async function bins(warehouseId: string, occupancy?: Occupancy) {
    const options = occupancy ? { query: { occupancy } } : undefined;
    return readList(await client.get(`${warehousePath}/${warehouseId}/bin-locations`, options)).map(readBinSummary);
  }

  return {
    bins,
    async overview(selectedWarehouse?: Warehouse): Promise<StockOverview | null> {
      const warehouse = selectedWarehouse ?? activeWarehouse(await client.get(warehousePath));
      if (!warehouse) return null;
      const path = `${warehousePath}/${warehouse.id}`;
      const [allBins, assignments, zones] = await Promise.all([
        bins(warehouse.id),
        client.get(`${path}/sku-bin-assignments`),
        client.get(`${path}/zones`),
      ]);
      return { warehouse, bins: allBins, items: readList(assignments).map(readItem), zones: readList(zones).map(readZone) };
    },
    async bin(warehouseId: string, rawCode: string) {
      const code = cleanBinCode(rawCode);
      if (!isId(warehouseId) || !code) throw new ApiError('Mã kho hoặc mã ô không hợp lệ.', { status: 400 });
      return readBinDetail(await client.get(`${warehousePath}/${warehouseId}/bins/by-code/${encodeURIComponent(code)}`));
    },
  };
}
