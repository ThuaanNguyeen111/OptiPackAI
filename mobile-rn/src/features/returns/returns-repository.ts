import { api } from '@/features/auth/auth-store';
import type { ReturnRequest } from '@optipack/ops-core/returns';
import type { Shipment } from '@optipack/ops-core/shipments';
import { readShipmentList } from '@/features/shipping/shipping-model';
import { readReturn, readReturnList, type ReturnTab } from './returns-model';

const path = (id: string, action = '') => `/returns/${encodeURIComponent(id)}${action}`;

export const returns = {
  async list(tab: Exclude<ReturnTab, 'carrier_returning'>): Promise<ReturnRequest[]> {
    return readReturnList(await api.get('/returns', { query: { status: tab === 'all' ? undefined : tab, limit: 100 } })).items;
  },
  /** Vận đơn hãng đang hoàn về kho (tab «Hãng đang hoàn về»). */
  async carrierReturning(): Promise<Shipment[]> {
    return readShipmentList(await api.get('/shipments', { query: { status: 'returning_to_warehouse', limit: 100 } }));
  },
  async get(id: string): Promise<ReturnRequest> {
    return readReturn(await api.get(path(id)));
  },
  async approve(slip: ReturnRequest, note: string): Promise<ReturnRequest> {
    return readReturn(await api.post(path(slip.id, '/approve'), { expected_version: slip.version, ...(note.trim() ? { note: note.trim() } : {}) }));
  },
  async reject(slip: ReturnRequest, note: string): Promise<ReturnRequest> {
    return readReturn(await api.post(path(slip.id, '/reject'), { expected_version: slip.version, note: note.trim() }));
  },
  async cancel(slip: ReturnRequest, note: string): Promise<ReturnRequest> {
    return readReturn(await api.post(path(slip.id, '/cancel'), { expected_version: slip.version, note: note.trim() }));
  },
  async createReplacement(id: string): Promise<ReturnRequest> {
    return readReturn(await api.post(path(id, '/create-replacement')));
  },
};
