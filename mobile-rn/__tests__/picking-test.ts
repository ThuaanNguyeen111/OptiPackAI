import { ApiError } from '@/lib/api/api-error';
import {
  groupRejections, PickOutbox, pendingQuantity, pickRejectionMessage, staleRejections, type LocalPick,
} from '@/features/picking/pick-outbox';
import {
  activeLine, AlreadyPickedError, deadlineLabel, makePickWrite, matchPickScan, partialPickMessage, pickPlanText, readGroup, readLine,
  readPickResult, resolvePickScan, withPending,
  type PickDetail,
} from '@/features/picking/picking-model';

const groupId = '111111111111111111111111';
const warehouseId = '222222222222222222222222';
const primaryBin = '333333333333333333333333';
const reserveBin = '444444444444444444444444';
const group = readGroup({
  id: groupId, warehouseId, version: 9, pickRound: 2,
  fulfillmentStatus: 'picking', activeOrderCount: 1, platform: 'aurelle',
});
const line = readLine({
  sku: 'AO-SAN', master_sku: 'AO-M', quantity: 3, picked_quantity: 1,
  bin_code: 'A-01', bin_location_id: primaryBin,
  other_bins: [{ bin_code: 'B-09', bin_location_id: reserveBin }],
});
const detail: PickDetail = { group, warehouseId, lines: [line] };

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    getAllKeys: async () => [...values.keys()],
    multiGet: async (keys: readonly string[]) => keys.map((key) => [key, values.get(key) ?? null] as const),
    setItem: async (key: string, value: string) => { values.set(key, value); },
    removeItem: async (key: string) => { values.delete(key); },
  };
}

it('một ô «Quét mã kệ/SKU» như web: SKU → ô chính, ô phụ → trừ ô phụ', () => {
  expect(makePickWrite(detail, resolvePickScan(detail.lines, ' b-09 ', null), 2, 'barcode', 'evt-1')).toEqual({
    groupId,
    body: {
      sku: 'AO-SAN',
      warehouse_id: warehouseId,
      bin_location_id: reserveBin,
      scanned_quantity: 2,
      scan_method: 'barcode',
      expected_pick_round: 2,
      client_event_id: 'evt-1',
    },
  });
  expect(makePickWrite(detail, resolvePickScan(detail.lines, 'ao-m', null), 1, 'barcode', 'evt-2').body.bin_location_id).toBe(primaryBin);
  expect(matchPickScan(line, 'A-01 AO-SAN')?.bin?.id).toBe(primaryBin);
  const open = withPending(detail.lines, () => 1);
  expect(() => makePickWrite(detail, resolvePickScan(open, 'A-01', null), 2, 'manual', 'evt-3')).toThrow(/từ 1 đến 1/);
  expect(() => resolvePickScan([line], 'C-01', null)).toThrow(/không khớp/);
});

it('mã kệ dùng chung: dòng đang chọn thắng, chưa chọn thì bắt chọn SKU', () => {
  const other = { ...line, sku: 'QUAN-30', masterSku: null };
  expect(resolvePickScan([line, other], 'A-01', 'QUAN-30').line.sku).toBe('QUAN-30');
  expect(() => resolvePickScan([line, other], 'A-01', null)).toThrow(/nhiều SKU/);
  expect(resolvePickScan([line, other], 'QUAN-30', 'AO-SAN').line.sku).toBe('QUAN-30');
  const noBin = { ...line, bins: [] };
  expect(() => makePickWrite({ ...detail, lines: [noBin] }, resolvePickScan([noBin], 'AO-SAN', null), 1, 'manual', 'e')).toThrow(/chưa được gán ô/);
});

it('lượt chờ gửi tính là đã lấy: quét lại không ghi dư, tự chuyển sang dòng kế', () => {
  const next = { ...line, sku: 'QUAN-30', masterSku: null, picked: 0, bins: [{ id: reserveBin, code: 'C-02', primary: true }] };
  const open = withPending([line, next], (sku) => (sku === 'AO-SAN' ? 2 : 0));
  expect(activeLine(open, null)?.sku).toBe('QUAN-30');
  expect(activeLine(open, 'AO-SAN')?.sku).toBe('QUAN-30'); // dòng đã chọn nhưng đủ rồi thì bỏ qua
  expect(() => resolvePickScan(open, 'A-01', 'QUAN-30')).toThrow(AlreadyPickedError);
  expect(activeLine([line, next], 'QUAN-30')?.sku).toBe('QUAN-30');
  expect(activeLine(withPending([line], () => 9), null)).toBeNull();
});

it('hạn đóng gói hiện thành còn / trễ bao lâu', () => {
  const now = Date.parse('2026-12-13T03:00:00Z');
  expect(deadlineLabel('2026-12-13T03:25:30Z', now)).toEqual({ text: 'Còn 25 phút', late: false });
  expect(deadlineLabel('2026-12-13T00:30:00Z', now)).toEqual({ text: 'Trễ 2 giờ', late: true });
  expect(deadlineLabel('2026-12-16T04:00:00Z', now)?.text).toBe('Còn 3 ngày');
  expect(deadlineLabel(null, now)).toBeNull();
});

it('mất mạng giữ lượt quét qua mở lại app và chỉ gửi một lần khi hai màn cùng đồng bộ', async () => {
  const storage = memoryStorage();
  const beforeRestart = new PickOutbox(storage, 'test');
  const write = makePickWrite(detail, resolvePickScan(detail.lines, 'A-01', null), 1, 'manual', 'evt-1');
  const send = jest.fn().mockRejectedValueOnce(ApiError.network(false)).mockResolvedValueOnce({});
  await beforeRestart.enqueue('picker-a', write);

  expect((await beforeRestart.sync('picker-a', send, () => true)).waiting).toBe(true);
  const afterRestart = new PickOutbox(storage, 'test');
  expect(await afterRestart.list('picker-b')).toEqual([]);
  expect(pendingQuantity(await afterRestart.list('picker-a'), groupId, 2, 'AO-SAN')).toBe(1);

  await Promise.all([
    afterRestart.sync('picker-a', send, () => true),
    afterRestart.sync('picker-a', send, () => true),
  ]);
  expect(send).toHaveBeenCalledTimes(2);
  expect(send.mock.calls.map(([entry]) => entry.body.client_event_id)).toEqual(['evt-1', 'evt-1']);
  expect(await afterRestart.list('picker-a')).toEqual([]);
});

it('lỗi lượt cũ dừng gửi lại, giữ cảnh báo cho nhân viên đối chiếu', async () => {
  const queue = new PickOutbox(memoryStorage(), 'test');
  await queue.enqueue('picker-a', makePickWrite(detail, resolvePickScan(detail.lines, 'A-01', null), 1, 'manual', 'evt-1'));
  const send = jest.fn().mockRejectedValue(new ApiError('Nhóm đã mở lượt lấy mới.', { status: 409 }));
  await queue.sync('picker-a', send, () => true);
  await queue.sync('picker-a', send, () => true);

  const [failed] = await queue.list('picker-a');
  expect(send).toHaveBeenCalledTimes(1);
  expect(failed.error).toBe('Nhóm đã mở lượt lấy mới.');
  expect(pendingQuantity([failed], groupId, 2, 'AO-SAN')).toBe(0);
  await queue.dismiss('picker-a', failed);
  expect(await queue.list('picker-a')).toEqual([]);
});

it('lỗi thiếu tồn hiển thị lời hướng dẫn, kể cả lượt đã lưu từ phiên bản cũ', async () => {
  const queue = new PickOutbox(memoryStorage(), 'test');
  const raw = `SKU "AO-SAN" không đủ tồn kho tại kho "${warehouseId}" (cần 2) — dùng POST .../fulfillment/report-missing để báo thiếu hàng.`;
  const send = jest.fn().mockRejectedValue(new ApiError(raw, { status: 409, errorCode: 'ORD_GROUP_INSUFFICIENT_STOCK' }));
  await queue.enqueue('picker-a', makePickWrite(detail, resolvePickScan(detail.lines, 'A-01', null), 2, 'manual', 'evt-2'));
  await queue.sync('picker-a', send, () => true);

  const [failed] = await queue.list('picker-a');
  expect(failed.error).toBe(raw);
  expect(failed.errorCode).toBe('ORD_GROUP_INSUFFICIENT_STOCK');
  const message = 'Ô đang lấy không đủ hàng. Kiểm tra ô phụ hoặc báo thiếu nếu hết hàng.';
  expect(pickRejectionMessage(failed)).toBe(message);
  expect(pickRejectionMessage({ error: raw })).toBe(message);
  expect(pickRejectionMessage({ error: `Debug: ${warehouseId}` })).toBe('Chưa thể xác nhận số món vừa lấy.');
});

it('lượt bị từ chối cùng SKU gộp 1 thẻ, bỏ một lần là sạch; nhóm xong hoặc sang lượt mới thì là lượt cũ', async () => {
  const queue = new PickOutbox(memoryStorage(), 'test');
  const send = jest.fn().mockRejectedValue(new ApiError('thiếu tồn', { status: 409, errorCode: 'ORD_GROUP_INSUFFICIENT_STOCK' }));
  for (const id of ['evt-a', 'evt-b', 'evt-c']) {
    await queue.enqueue('picker-a', makePickWrite(detail, resolvePickScan(detail.lines, 'A-01', null), 2, 'manual', id));
  }
  await queue.sync('picker-a', send, () => true);
  const failed = await queue.list('picker-a');

  const [card, ...rest] = groupRejections(failed);
  expect(rest).toEqual([]);
  expect(card).toMatchObject({ sku: 'AO-SAN', quantity: 6 });
  expect(card?.entries).toHaveLength(3);
  expect(card?.message).toMatch(/không đủ hàng/);

  expect(staleRejections(failed, groupId, 2, true)).toEqual([]);
  expect(staleRejections(failed, groupId, 3, true)).toHaveLength(3);
  expect(staleRejections(failed, groupId, 2, false)).toHaveLength(3);
  expect(staleRejections(failed, 'nhom-khac', 2, false)).toEqual([]);

  const waiting: LocalPick = { ...makePickWrite(detail, resolvePickScan(detail.lines, 'A-01', null), 1, 'manual', 'evt-d'), createdAt: 1 };
  await queue.enqueue('picker-a', waiting);
  await queue.dismiss('picker-a', [...(card?.entries ?? []), waiting]);
  expect((await queue.list('picker-a')).map((entry) => entry.body.client_event_id)).toEqual(['evt-d']);
});

it('kế hoạch lấy theo ô (pick_plan) và câu báo ô không đủ, như web', () => {
  const planned = readLine({
    sku: 'QUAN', quantity: 25, picked_quantity: 0, bin_code: 'KA-01', bin_location_id: primaryBin,
    other_bins: [{ bin_code: 'KR-01', bin_location_id: reserveBin }],
    pick_plan: [
      { bin_location_id: primaryBin, bin_code: 'KA-01', zone_type: 'pick', quantity: 20, quantity_on_hand: 20 },
      { bin_location_id: reserveBin, bin_code: 'KR-01', zone_type: 'reserve', quantity: 5, quantity_on_hand: 9 },
    ],
    pick_plan_shortfall: 0,
  });
  expect(pickPlanText(planned)).toBe('KA-01: 20 · KR-01 (dự trữ): 5');
  expect(pickPlanText({ plan: planned.plan.slice(0, 1), shortfall: 0 })).toBe('');
  expect(pickPlanText({ plan: planned.plan.slice(0, 1), shortfall: 3 })).toBe('KA-01: 20 · kho còn thiếu 3');
  // Máy chủ cũ chưa có pick_plan.
  expect(line.plan).toEqual([]);
  expect(line.shortfall).toBe(0);

  expect(readPickResult({ sku: 'QUAN', decrementedBy: 20, remainingStock: 0, requestedQuantity: 25, shortBy: 5 })).toEqual({ taken: 20, shortBy: 5 });
  expect(readPickResult({ sku: 'QUAN', decrementedBy: 2, remainingStock: 3 })).toEqual({ taken: 2, shortBy: 0 });
  expect(readPickResult(undefined)).toBeNull();

  expect(partialPickMessage({ bin: 'KA-01', taken: 20, shortBy: 5, next: planned.plan[1] ?? null }))
    .toBe('Ô KA-01 chỉ còn 20 cái, đã trừ hết. Còn 5 cái: sang ô KR-01 (khu dự trữ) rồi quét tiếp.');
  expect(partialPickMessage({ bin: 'KA-01', taken: 20, shortBy: 5, next: null })).toMatch(/hãy báo thiếu/);
});
