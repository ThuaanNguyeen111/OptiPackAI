import { ApiError } from '@/lib/api/api-error';
import { PickOutbox, pendingQuantity } from '@/features/picking/pick-outbox';
import { makePickWrite, matchPickScan, pickScanLabel, readGroup, readLine, resolvePickScan, type PickDetail } from '@/features/picking/picking-model';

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
  expect(makePickWrite(detail, resolvePickScan(detail.lines, ' b-09 ', null), 2, 'barcode', 'evt-1', 0)).toEqual({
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
  expect(makePickWrite(detail, resolvePickScan(detail.lines, 'ao-m', null), 1, 'barcode', 'evt-2', 0).body.bin_location_id).toBe(primaryBin);
  expect(pickScanLabel(matchPickScan(line, 'A-01')!)).toBe('Khớp ô A-01');
  expect(pickScanLabel(matchPickScan(line, 'b-09')!)).toBe('Khớp ô phụ B-09');
  expect(pickScanLabel(matchPickScan(line, 'AO-SAN')!)).toBe('Khớp SKU AO-SAN');
  expect(matchPickScan(line, 'A-01 AO-SAN')?.bin?.id).toBe(primaryBin);
  expect(() => makePickWrite(detail, resolvePickScan(detail.lines, 'A-01', null), 2, 'manual', 'evt-3', 1)).toThrow(/từ 1 đến 1/);
  expect(() => resolvePickScan([line], 'C-01', null)).toThrow(/không khớp/);
});

it('mã kệ dùng chung: dòng đang chọn thắng, chưa chọn thì bắt chọn SKU', () => {
  const other = { ...line, sku: 'QUAN-30', masterSku: null };
  expect(resolvePickScan([line, other], 'A-01', 'QUAN-30').line.sku).toBe('QUAN-30');
  expect(() => resolvePickScan([line, other], 'A-01', null)).toThrow(/nhiều SKU/);
  expect(resolvePickScan([line, other], 'QUAN-30', 'AO-SAN').line.sku).toBe('QUAN-30');
  const noBin = { ...line, bins: [] };
  expect(() => makePickWrite({ ...detail, lines: [noBin] }, resolvePickScan([noBin], 'AO-SAN', null), 1, 'manual', 'e', 0)).toThrow(/chưa được gán ô/);
});

it('mất mạng giữ lượt quét qua mở lại app và chỉ gửi một lần khi hai màn cùng đồng bộ', async () => {
  const storage = memoryStorage();
  const beforeRestart = new PickOutbox(storage, 'test');
  const write = makePickWrite(detail, resolvePickScan(detail.lines, 'A-01', null), 1, 'manual', 'evt-1', 0);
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
  await queue.enqueue('picker-a', makePickWrite(detail, resolvePickScan(detail.lines, 'A-01', null), 1, 'manual', 'evt-1', 0));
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
