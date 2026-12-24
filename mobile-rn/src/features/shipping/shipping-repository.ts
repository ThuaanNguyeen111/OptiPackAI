import { api } from '@/features/auth/auth-store';
import { readGroup, type PickGroup } from '@/features/picking/picking-model';
import { uploadProofPhotos } from '@/features/proof-photos/proof-photos';
import { parcelRefBody, type HandoverMissingReason, type ParcelRef, type PickupSchedule } from '@optipack/ops-core/pickup-schedule';
import { mapEvent, mapPickupShift, type PickupShift, type QueueTab, type Shipment, type ShipmentEvent } from '@optipack/ops-core/shipments';
import { mapGroupQuote, type ShippingGroupQuote } from '@optipack/ops-core/shipping-quote';
import { readRecipients, type RecipientPreview } from '@optipack/ops-core/shipping-recipients';
import { readList } from '@/lib/api/response';
import { readSchedule } from './handover-model';
import { readShipment, readShipmentList } from './shipping-model';

const path = (id: string, action = '') => `/shipments/${encodeURIComponent(id)}${action}`;
/** Máy chủ gọi hãng lần lượt từng kiện (khớp CARRIER_REQUEST_TIMEOUT_MS của web). */
const CARRIER_CALL = { timeoutMs: 60_000 };
const note = (text: string) => (text.trim() ? { note: text.trim() } : {});

export const shipping = {
  /** Tab "Chờ tạo vận đơn" là nhóm đã đóng gói; các tab còn lại là vận đơn theo trạng thái (Đang giao gồm cả trung chuyển). */
  async list(tab: Exclude<QueueTab, 'packed'>): Promise<Shipment[]> {
    const statuses = tab === 'out_for_delivery' ? ['out_for_delivery', 'in_transit'] : [tab];
    const pages = await Promise.all(statuses.map(async (status) => readShipmentList(await api.get('/shipments', { query: { status, limit: 100 } }))));
    return pages.flat();
  },
  async packedGroups(): Promise<PickGroup[]> {
    return readList(await api.get('/order-groups', { query: { fulfillment_status: 'packed', limit: 100 } })).map(readGroup);
  },
  async get(id: string): Promise<Shipment> {
    return readShipment(await api.get(path(id)));
  },
  async events(id: string): Promise<ShipmentEvent[]> {
    const res = await api.get(path(id, '/events'));
    return Array.isArray(res) ? res.map(mapEvent).filter((event): event is ShipmentEvent => event !== null) : [];
  },
  /** Mã hãng in trên nhãn kiện → vận đơn. */
  async byParcelCode(code: string): Promise<Shipment> {
    return readShipment(await api.get(`/shipments/carrier/parcel/${encodeURIComponent(code.trim())}`));
  },
  /** Mã nhóm (`NG-…`, id, đuôi id) hoặc mã đơn sàn → nhóm đơn; không thấy thì null. */
  async findGroup(code: string): Promise<PickGroup | null> {
    const rows = readList(await api.get('/order-groups', { query: { q: code.trim(), limit: 5 } })).map(readGroup);
    return rows[0] ?? null;
  },
  /** Địa chỉ hệ thống sẽ gửi hãng cho từng đơn của nhóm. */
  async recipients(groupId: string): Promise<RecipientPreview[]> {
    return readRecipients(await api.get(`/shipping/recipients/${encodeURIComponent(groupId)}`));
  },
  async ofGroup(groupId: string): Promise<Shipment[]> {
    return readShipmentList(await api.get('/shipments', { query: { order_group_id: groupId, limit: 10 } }));
  },
  async group(groupId: string): Promise<PickGroup> {
    return readGroup(await api.get(`/order-groups/${encodeURIComponent(groupId)}`));
  },
  async quote(groupId: string): Promise<ShippingGroupQuote> {
    return mapGroupQuote(await api.get(`/shipping/quote/${encodeURIComponent(groupId)}`));
  },
  async create(groupId: string, carrierCode: string, serviceCode: string, pickupShiftId?: number): Promise<Shipment> {
    return readShipment(await api.post('/shipments', {
      order_group_id: groupId, carrier_code: carrierCode, service_code: serviceCode, ...(pickupShiftId ? { pickup_shift_id: pickupShiftId } : {}),
    }, CARRIER_CALL));
  },
  /** AOFP-771 — ca hãng còn nhận tới lấy hàng, sớm nhất trước; hãng không có ca thì rỗng. */
  async pickupShifts(carrierCode: string): Promise<PickupShift[]> {
    return readList(await api.get('/shipments/pickup-shifts', { query: { carrier_code: carrierCode } }))
      .map(mapPickupShift).filter((shift): shift is PickupShift => shift !== null);
  },
  async changePickupShift(id: string, pickupShiftId: number): Promise<Shipment> {
    return readShipment(await api.post(path(id, '/carrier/pickup-shift'), { pickup_shift_id: pickupShiftId }, CARRIER_CALL));
  },
  async schedule(date: string): Promise<PickupSchedule> {
    return readSchedule(await api.get('/shipments/pickup-schedule', { query: { date } }));
  },
  async handOver(items: ParcelRef[], missing: (ParcelRef & { reason: HandoverMissingReason })[] = []): Promise<void> {
    await api.post('/shipments/handover', { items: items.map(parcelRefBody), missing: missing.map((ref) => ({ ...parcelRefBody(ref), reason: ref.reason })) });
  },
  async schedulePickup(id: string, pickupAt: string): Promise<Shipment> {
    return readShipment(await api.patch(path(id, '/pickup'), { pickup_at: pickupAt }));
  },
  async deliver(shipment: Shipment, text: string, photos: string[]): Promise<Shipment> {
    const urls = await uploadProofPhotos(photos);
    return readShipment(await api.post(path(shipment.id, '/deliver'), {
      expected_version: shipment.version, ...note(text), ...(urls.length ? { photo_urls: urls } : {}),
    }));
  },
  async fail(shipment: Shipment, reasonCode: string, text: string, photos: string[]): Promise<Shipment> {
    const urls = await uploadProofPhotos(photos);
    return readShipment(await api.post(path(shipment.id, '/fail'), {
      expected_version: shipment.version, reason_code: reasonCode, ...note(text), ...(urls.length ? { photo_urls: urls } : {}),
    }));
  },
  async retry(shipment: Shipment, overrideReason: string): Promise<Shipment> {
    return readShipment(await api.post(path(shipment.id, '/retry'), {
      expected_version: shipment.version, ...(overrideReason.trim() ? { override_reason: overrideReason.trim() } : {}),
    }));
  },
  async sync(id: string): Promise<Shipment> {
    return readShipment(await api.post(path(id, '/carrier/sync'), {}));
  },
  async receiveReturn(id: string, expectedVersion: number): Promise<Shipment> {
    return readShipment(await api.post(path(id, '/receive-return'), { expected_version: expectedVersion }));
  },
  async failureReasons(): Promise<{ code: string; label: string }[]> {
    const res = await api.get('/shipments/reason-codes');
    if (!Array.isArray(res)) return [];
    return res.flatMap((row: { code?: unknown; label?: unknown }) => (
      typeof row?.code === 'string' ? [{ code: row.code, label: typeof row.label === 'string' && row.label ? row.label : row.code }] : []
    ));
  },
};
