import { Types } from 'mongoose';
import { AppException } from '../../common/exceptions/app-exception';
import { UserRole } from '../../common/enums/user-role.enum';
import { GroupFulfillmentStatus } from '../order-groups/enums/group-fulfillment-status.enum';
import { chargesPerParcel, type ChargeOrder } from '../shipping/utils/cod.util';
import { ShipmentStatus } from './enums/shipment-status.enum';
import { LostParcelsService } from './lost-parcels.service';
import { SHIPMENT_ERROR_CODES } from './shipments.errors';

type Doc = Record<string, unknown>;

/** Phần tử chắc chắn phải có trong ca test; thiếu thì báo lỗi rõ. */
function must<T>(value: T | undefined): T {
  if (value === undefined) throw new Error('thiếu dữ liệu trong ca test');
  return value;
}

// ---- kho dữ liệu giả: đủ các toán tử mà service dùng, để chạy trọn luồng qua nhiều bước.
const text = (v: unknown): string => (v instanceof Types.ObjectId ? v.toString() : JSON.stringify(v ?? null).replace(/^"|"$/g, ''));
const same = (a: unknown, b: unknown): boolean => text(a) === text(b);

function values(doc: unknown, path: string[]): unknown[] {
  if (Array.isArray(doc)) return doc.flatMap((d) => values(d, path));
  const [head, ...rest] = path;
  if (head === undefined) return [doc];
  if (doc === null || doc === undefined) return [undefined];
  const next = (doc as Doc)[head];
  if (rest.length === 0) return Array.isArray(next) ? [next, ...(next as unknown[])] : [next];
  return values(next, rest);
}

function matches(doc: unknown, filter: Doc): boolean {
  return Object.entries(filter).every(([key, cond]) => {
    if (key === '$or') return (cond as Doc[]).some((f) => matches(doc, f));
    const found = values(doc, key.split('.'));
    if (cond !== null && typeof cond === 'object' && !(cond instanceof Types.ObjectId)) {
      return Object.entries(cond as Doc).every(([op, arg]) => {
        if (op === '$ne') return !found.some((v) => same(v, arg));
        if (op === '$in') return found.some((v) => (arg as unknown[]).some((a) => same(v, a)));
        if (op === '$type') return found.some((v) => typeof v === arg);
        if (op === '$elemMatch') return found.some((v) => !Array.isArray(v) && v !== undefined && matches(v, arg as Doc));
        throw new Error(`toán tử chưa hỗ trợ: ${op}`);
      });
    }
    return found.some((v) => same(v, cond));
  });
}

function assign(target: Doc | unknown[], path: string[], value: unknown, filters: Doc[], add = false): void {
  const [head = '', ...rest] = path;
  const named = /^\$\[(\w+)\]$/.exec(head);
  if (named) {
    const name = named[1] ?? '';
    const conds = filters.filter((f) => Object.keys(f)[0]?.startsWith(`${name}.`))
      .map((f) => Object.fromEntries(Object.entries(f).map(([k, v]) => [k.slice(name.length + 1), v])));
    for (const el of target as Doc[]) if (conds.every((c) => matches(el, c))) assign(el, rest, value, filters, add);
    return;
  }
  const obj = target as Doc;
  if (rest.length === 0) obj[head] = add ? Number(obj[head] ?? 0) + Number(value) : value;
  else assign(obj[head] as Doc, rest, value, filters, add);
}

const chain = <T>(value: T): Promise<T> & Record<'session' | 'sort' | 'limit', () => Promise<T>> => {
  const p = Promise.resolve(value) as Promise<T> & Record<'session' | 'sort' | 'limit', () => Promise<T>>;
  p.session = p.sort = p.limit = () => chain(value);
  return p;
};

function fakeModel(docs: Doc[]) {
  const update = (filter: Doc, change: { $set?: Doc; $inc?: Doc }, options: { arrayFilters?: Doc[] } = {}): Doc | null => {
    const doc = docs.find((d) => matches(d, filter));
    if (!doc) return null;
    // MongoDB xét arrayFilters trên bản cũ; ở đây ghi `state` sau cùng để không tự làm trượt điều kiện.
    const sets = Object.entries(change.$set ?? {}).sort(([a], [b]) => Number(a.endsWith('.state')) - Number(b.endsWith('.state')));
    for (const [k, v] of sets) assign(doc, k.split('.'), v, options.arrayFilters ?? []);
    for (const [k, v] of Object.entries(change.$inc ?? {})) assign(doc, k.split('.'), v, options.arrayFilters ?? [], true);
    return doc;
  };
  return {
    docs,
    findById: jest.fn((id: unknown) => chain(docs.find((d) => same(d._id, id)) ?? null)),
    findOne: jest.fn((f: Doc) => chain(docs.find((d) => matches(d, f)) ?? null)),
    find: jest.fn((f: Doc) => chain(docs.filter((d) => matches(d, f)))),
    create: jest.fn((d: Doc | Doc[]) => {
      if (Array.isArray(d)) {
        docs.push(...d);
        return Promise.resolve(d);
      }
      const doc = { _id: new Types.ObjectId(), ...d };
      docs.push(doc);
      return Promise.resolve(doc);
    }),
    updateOne: jest.fn((f: Doc, c: Doc, o?: Doc) => Promise.resolve(update(f, c, o))),
    findOneAndUpdate: jest.fn((f: Doc, c: Doc, o?: Doc) => Promise.resolve(update(f, c, o))),
  };
}

//!=============================================
// Hãng làm mất kiện: xác nhận → hỏi khách → gửi lại hoặc khép lại → báo website đúng một kết cục.
// Đơn KA-1: áo 300.000 (kiện 1) + quần 200.000 (kiện 2) + ship 30.000, thu COD 530.000.
//!=============================================
describe('LostParcelsService', () => {
  const coord = { userId: 'coord', role: 3 };
  const orderId = new Types.ObjectId();
  const groupId = new Types.ObjectId();
  const LOSS = `SHP-1.2.${orderId.toString()}`;

  let shipments: ReturnType<typeof fakeModel>;
  let orders: ReturnType<typeof fakeModel>;
  let groups: ReturnType<typeof fakeModel>;
  let events: ReturnType<typeof fakeModel>;
  let outbox: { updateOne: jest.Mock };
  let notify: jest.Mock;
  let transition: jest.Mock;
  let available: number;
  let contents: Record<string, { parcelNo: number; contents: { orderId: string; sku: string; quantity: number }[] }[]>;
  let service: LostParcelsService;

  const parcel = (no: number, carrier_status: string, over: Doc = {}): Doc => ({
    parcel_no: no, order_id: orderId, order_ids: [orderId], carrier_order_code: `GHN${String(no)}`, carrier_status,
    carrier_status_at: new Date('2026-12-20T03:00:00Z'), cod_amount: no === 1 ? 318_000 : 212_000, ...over,
  });
  const shipment = (): Doc => must(shipments.docs[0]);
  const parcelDoc = (no: number, s = shipment()): Doc => must((s.carrier_parcels as Doc[]).find((p) => p.parcel_no === no));
  const pushes = (): Doc[] => outbox.updateOne.mock.calls.map((c) => (c as [Doc, { $setOnInsert: Doc }])[1].$setOnInsert);
  const pushed = (): unknown[] => pushes().map((p) => p.status);
  const push = (status: string, s = shipment(), id = orderId): Promise<boolean> =>
    service.pushOrderStatus(s as never, { orderId: id, status: status as never }, new Date(), null, {} as never);

  beforeEach(() => {
    orders = fakeModel([{
      _id: orderId, platform: 'aurelle', shop_id: 'S', platform_order_id: '710000001', status: 'shipped', payment_method: 'COD',
      total_amount: 530_000, currency: 'VND', recipient: { full_name: 'An' }, consolidated_group_id: groupId,
      items: [
        { sku: 'AO', name: 'Áo', quantity: 1, unit_price: 300_000, status: 'shipped' },
        { sku: 'QUAN', name: 'Quần', variation: 'M', quantity: 1, unit_price: 200_000, status: 'shipped' },
      ],
    }]);
    shipments = fakeModel([{
      _id: new Types.ObjectId(), __v: 0, shipment_code: 'SHP-1', order_group_id: groupId, direction: 'forward', status: ShipmentStatus.OUT_FOR_DELIVERY,
      attempt_count: 1, carrier_name: 'GHN', carrier_incident: 'lost', carrier_parcels: [parcel(1, 'delivering'), parcel(2, 'lost')],
    }]);
    groups = fakeModel([{ _id: groupId, __v: 0, fulfillment_status: GroupFulfillmentStatus.SHIPPED }]);
    events = fakeModel([]);
    outbox = { updateOne: jest.fn().mockResolvedValue({}) };
    notify = jest.fn().mockResolvedValue(undefined);
    available = 5;
    contents = {
      [groupId.toString()]: [
        { parcelNo: 1, contents: [{ orderId: orderId.toString(), sku: 'AO', quantity: 1 }] },
        { parcelNo: 2, contents: [{ orderId: orderId.toString(), sku: 'QUAN', quantity: 1 }] },
      ],
    };
    transition = jest.fn((id: string, target: string) => {
      const g = must(groups.docs.find((d) => same(d._id, id)));
      g.fulfillment_status = target;
      return Promise.resolve(g);
    });
    service = new LostParcelsService(
      shipments as never, events as never, orders as never, groups as never, outbox as never,
      { startSession: () => Promise.resolve({ withTransaction: (fn: () => Promise<void>) => fn(), endSession: () => Promise.resolve() }) } as never,
      {
        findOrderGroupById: (id: string) => Promise.resolve(groups.docs.find((d) => same(d._id, id))),
        transitionFulfillmentStatus: transition,
        getOrCreateGroupForOrder: (order: Doc) => {
          const existing = groups.docs.find((g) => same(g._id, order.consolidated_group_id));
          if (existing) return Promise.resolve(existing);
          const g = { _id: new Types.ObjectId(), __v: 0, fulfillment_status: GroupFulfillmentStatus.AWAITING_PACKAGING };
          order.consolidated_group_id = g._id;
          groups.docs.push(g);
          return Promise.resolve(g);
        },
      } as never,
      { parcelsOfGroup: (id: string) => Promise.resolve(contents[id] ?? []) } as never,
      {
        // Chia tiền bằng đúng hàm dùng khi tạo vận đơn.
        chargesFor: (parcels: { orderIds: string[]; contents?: { orderId: string; sku: string; quantity: number }[] }[], booked: number[]) =>
          Promise.resolve(chargesPerParcel(
            parcels.map((p) => ({ orderIds: p.orderIds, contents: p.contents ?? [] })),
            new Map(orders.docs.map((o): [string, ChargeOrder] => [String(o._id), o as unknown as ChargeOrder])),
            booked,
          )),
      } as never,
      { notify } as never,
      { availability: () => Promise.resolve({ available }) } as never,
    );
  });

  const confirm = (): Promise<unknown> => service.confirm(String(shipment()._id), 2, 'GHN xác nhận không tìm thấy kiện', coord);
  /** Kiện còn lại giao xong (điều ShipmentsService ghi khi hãng báo). */
  const deliver = (s: Doc, no: number): void => {
    parcelDoc(no, s).carrier_status = 'delivered';
    s.status = ShipmentStatus.DELIVERED;
  };
  /** Vận đơn của đơn gửi lại. */
  const shipResend = (): { order: Doc; shipment: Doc } => {
    const order = must(orders.docs[1]);
    const s: Doc = {
      _id: new Types.ObjectId(), __v: 0, shipment_code: 'SHP-2', order_group_id: order.consolidated_group_id, direction: 'forward',
      status: ShipmentStatus.OUT_FOR_DELIVERY, attempt_count: 1,
      carrier_parcels: [parcel(1, 'delivering', { order_id: order._id, order_ids: [order._id], cod_amount: 212_000 })],
    };
    shipments.docs.push(s);
    contents[String(order.consolidated_group_id)] = [{ parcelNo: 1, contents: [{ orderId: String(order._id), sku: 'QUAN', quantity: 1 }] }];
    return { order, shipment: s };
  };

  it('xác nhận mất: ghi đúng món + đúng phần tiền của kiện, hỏi khách, báo Chủ cửa hàng', async () => {
    await confirm();
    expect(parcelDoc(2)).toMatchObject({ lost_confirmed_by: 'coord', lost_note: 'GHN xác nhận không tìm thấy kiện' });
    expect(parcelDoc(2).losses).toEqual([expect.objectContaining({
      loss_id: LOSS, items: [{ sku: 'QUAN', quantity: 1 }], amount: 212_000, in_stock: true, state: 'waiting',
    })]);
    expect(shipment()).toMatchObject({ status: ShipmentStatus.OUT_FOR_DELIVERY, carrier_incident: null, __v: 1 });
    expect(pushes()).toEqual([expect.objectContaining({
      status: 'parcel_lost', lost_parcel: { id: LOSS, items: [{ sku: 'QUAN', quantity: 1 }], in_stock: true },
    })]);
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledWith(expect.objectContaining({ recipientRole: UserRole.STORE_OWNER, severity: 'critical' }));
  });

  it('hết hàng để gửi lại thì nói trước với khách', async () => {
    available = 0;
    await confirm();
    expect(pushes()[0]?.lost_parcel).toMatchObject({ in_stock: false });
  });

  it('không xác nhận được kiện hãng chưa báo mất, và không xác nhận hai lần', async () => {
    await expect(service.confirm(String(shipment()._id), 1, 'nhầm kiện', coord)).rejects.toMatchObject({ errorCode: SHIPMENT_ERROR_CODES.LOST_NOT_ALLOWED });
    await confirm();
    await expect(confirm()).rejects.toBeInstanceOf(AppException);
    expect(outbox.updateOne).toHaveBeenCalledTimes(1);
  });

  it('kiện còn lại giao xong mà khách CHƯA trả lời: vận đơn xong nhưng website chưa báo "đã giao"', async () => {
    deliver(shipment(), 1);
    shipment().status = ShipmentStatus.OUT_FOR_DELIVERY; // hãng báo giao trước khi Điều phối xác nhận mất
    await confirm();
    expect(shipment().status).toBe(ShipmentStatus.DELIVERED);
    expect(transition).toHaveBeenCalledWith(groupId.toString(), GroupFulfillmentStatus.DELIVERED, 0, expect.anything());
    expect(await push('delivered')).toBe(true); // đã nhận xử lý, không gửi thẳng
    expect(pushed()).toEqual(['parcel_lost']);
  });

  it('khách không nhận nữa: website báo giao một phần, chỉ tính tiền phần đã nhận', async () => {
    await confirm();
    deliver(shipment(), 1);
    await service.decide(LOSS, 'decline', coord);
    expect(orders.docs[0]).toMatchObject({ lost_amount: 212_000 });
    expect(orders.docs).toHaveLength(1);
    expect(pushed()).toEqual(['parcel_lost', 'parcel_lost_resolved', 'delivered']);
    expect(pushes()[2]).toMatchObject({
      collected_amount: 318_000,
      shipped_items: [{ sku: 'AO', shipped_quantity: 1 }, { sku: 'QUAN', shipped_quantity: 0 }],
    });
  });

  it('không nhận nữa khi kiện kia còn đi: chờ kiện kia giao xong mới kết luận', async () => {
    await confirm();
    await service.decide(LOSS, 'decline', coord);
    expect(pushed()).toEqual(['parcel_lost', 'parcel_lost_resolved']);
    deliver(shipment(), 1);
    await push('delivered');
    expect(pushes().at(-1)).toMatchObject({ status: 'delivered', collected_amount: 318_000 });
  });

  it('gửi lại: tạo đơn RES đúng hàng, đúng tiền chưa thu; giao xong cả hai mới báo website "đã giao"', async () => {
    await confirm();
    await service.decide(LOSS, 'resend', coord);
    expect(orders.docs[1]).toMatchObject({
      platform_order_id: 'RES-SHP-1-2', origin: 'replacement', total_amount: 212_000, payment_method: 'COD', consolidation_key: `resend:${LOSS}`,
      items: [expect.objectContaining({ sku: 'QUAN', name: 'Quần', variation: 'M', quantity: 1, unit_price: 200_000 })],
    });
    expect(String(must(orders.docs[1]).resend_root_order_id)).toBe(orderId.toString());
    expect((parcelDoc(2).losses as Doc[])[0]).toMatchObject({ state: 'resending', resend_order_code: 'RES-SHP-1-2' });

    deliver(shipment(), 1);
    await push('delivered');
    expect(pushed()).not.toContain('delivered');

    const resend = shipResend();
    await push('out_for_delivery', resend.shipment, resend.order._id as Types.ObjectId);
    expect(pushes().at(-1)).toMatchObject({ status: 'out_for_delivery', order_id: orderId }); // báo về ĐƠN GỐC
    deliver(resend.shipment, 1);
    await push('delivered', resend.shipment, resend.order._id as Types.ObjectId);
    expect(pushes().at(-1)).toMatchObject({ status: 'delivered', order_id: orderId });
    expect(pushes().at(-1)).not.toHaveProperty('shipped_items');
    await expect(service.receivedAt(orderId)).resolves.toEqual(new Date('2026-12-20T03:00:00Z'));
  });

  it('mất hết hàng: vận đơn và nhóm kết thúc; khách không nhận nữa thì đơn website kết thúc, không thu tiền', async () => {
    shipments.docs[0] = { ...shipment(), carrier_parcels: [parcel(1, 'lost', { cod_amount: 530_000 })] };
    contents[groupId.toString()] = [{ parcelNo: 1, contents: [{ orderId: orderId.toString(), sku: 'AO', quantity: 1 }, { orderId: orderId.toString(), sku: 'QUAN', quantity: 1 }] }];
    await service.confirm(String(shipment()._id), 1, 'mất cả kiện', coord);
    expect(shipment().status).toBe(ShipmentStatus.LOST);
    expect(groups.docs[0]).toMatchObject({ fulfillment_status: GroupFulfillmentStatus.CANCELED, lost_in_transit: true });
    await service.decide(`SHP-1.1.${orderId.toString()}`, 'decline', coord);
    expect(pushed()).toEqual(['parcel_lost', 'parcel_lost_resolved', 'lost_canceled']);
    await expect(service.receivedAt(orderId)).resolves.toBeNull();
  });

  it('một kiện giao xong, một kiện quay về kho: khách thấy "nhận một phần", không phải cả đơn đã hoàn', async () => {
    shipments.docs[0] = { ...shipment(), status: ShipmentStatus.RETURNED_TO_WAREHOUSE, carrier_parcels: [parcel(1, 'delivered'), parcel(2, 'returned')] };
    await push('returned');
    expect(pushed()).toEqual(['delivered']);
    expect(pushes()[0]).toMatchObject({ collected_amount: 318_000, reason: 'Phần còn lại giao không thành công và đã quay về cửa hàng.' });
  });

  it('đơn thường một kiện không đi qua đây; đơn nhiều kiện đang đi vẫn gửi mốc như cũ', async () => {
    expect(await push('in_transit')).toBe(false);
    shipments.docs[0] = { ...shipment(), carrier_parcels: [parcel(1, 'delivered')] };
    expect(await push('delivered')).toBe(false);
    expect(outbox.updateOne).not.toHaveBeenCalled();
  });

  it('trả lời hai lần bị chặn; tạo dở đơn gửi lại thì lượt sau làm nốt, không ra hai đơn', async () => {
    await confirm();
    await service.decide(LOSS, 'resend', coord);
    await expect(service.decide(LOSS, 'decline', coord)).rejects.toMatchObject({ errorCode: SHIPMENT_ERROR_CODES.LOST_ALREADY_ANSWERED });
    const loss = must((parcelDoc(2).losses as Doc[])[0]);
    loss.resend_group_id = null;
    loss.resend_order_code = null;
    expect(await service.processAnswers()).toBe(1);
    expect(orders.docs).toHaveLength(2);
    expect(loss.resend_group_id).not.toBeNull();
  });

  it('khách trả lời trên website: lượt quét nhận câu trả lời và báo Điều phối', async () => {
    await confirm();
    expect(await service.processAnswers()).toBe(0);
    must(orders.docs[0]).lost_decisions = [{ loss_id: LOSS, decision: 'decline' }];
    expect(await service.processAnswers()).toBe(1);
    expect((parcelDoc(2).losses as Doc[])[0]).toMatchObject({ state: 'declined', decided_by: 'customer' });
    expect(notify).toHaveBeenCalledWith(expect.objectContaining({ recipientRole: UserRole.SHIPPING_COORDINATOR }));
    expect(await service.processAnswers()).toBe(0);
  });

  it('kiện chung của hai đơn cùng sàn: mỗi khách một câu trả lời, hai đơn gửi lại mã khác nhau', async () => {
    const other = new Types.ObjectId();
    orders.docs.push({ ...must(orders.docs[0]), _id: other, platform_order_id: '710000002', recipient: { full_name: 'Bình' }, total_amount: 200_000, items: [{ sku: 'QUAN', name: 'Quần', quantity: 1, unit_price: 200_000, status: 'shipped' }] });
    parcelDoc(2).order_ids = [orderId, other];
    contents[groupId.toString()]?.[1]?.contents.push({ orderId: other.toString(), sku: 'QUAN', quantity: 1 });
    // Hãng đang thu cả hai đơn ở kiện 2: 212.000 của đơn đầu + 200.000 của đơn sau.
    parcelDoc(2).cod_amount = 412_000;
    await confirm();
    await service.decide(LOSS, 'resend', coord);
    await service.decide(`SHP-1.2.${other.toString()}`, 'resend', coord);
    const [first, second] = orders.docs.slice(2);
    expect([first?.platform_order_id, second?.platform_order_id]).toEqual(['RES-SHP-1-2', 'RES-SHP-1-2-2']);
    expect([String(first?.resend_root_order_id), String(second?.resend_root_order_id)]).toEqual([orderId.toString(), other.toString()]);
    expect(Number(first?.total_amount) + Number(second?.total_amount)).toBe(412_000);
    expect(second?.recipient).toEqual({ full_name: 'Bình' });
  });

  it('đơn gửi lại cũng bị mất: câu hỏi và kết cục vẫn về đơn gốc', async () => {
    await confirm();
    deliver(shipment(), 1);
    await service.decide(LOSS, 'resend', coord);
    const { order, shipment: second } = shipResend();
    parcelDoc(1, second).carrier_status = 'lost';
    await service.confirm(String(second._id), 1, 'mất lần hai', coord);
    expect(pushes().at(-1)).toMatchObject({ status: 'parcel_lost', order_id: orderId });
    await service.decide(`SHP-2.1.${String(order._id)}`, 'decline', coord);
    expect(pushes().at(-1)).toMatchObject({ status: 'delivered', order_id: orderId, collected_amount: 318_000 });
  });
});
