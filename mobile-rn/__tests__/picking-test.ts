import { ApiError } from '@/lib/api/api-error';
import { PickOutbox, pendingQuantity } from '@/features/picking/pick-outbox';
import { findPick, makePickWrite, readGroup, readLine, type PickDetail } from '@/features/picking/picking-model';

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

it('gửi đúng mã SKU sàn, ô phụ vừa quét và lượt lấy hiện tại', () => {
  expect(makePickWrite(detail, ' b-09 ', 'ao-m', 2, 'barcode', 'evt-1', 0)).toEqual({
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
  expect(() => makePickWrite(detail, 'A-01', 'AO-SAN', 2, 'manual', 'evt-2', 1)).toThrow(/từ 1 đến 1/);
  expect(() => findPick([line], 'C-01', 'AO-SAN')).toThrow(/không thuộc ô/);
  expect(() => findPick([line, { ...line, sku: 'AO-SAN-2' }], 'A-01', 'AO-M')).toThrow(/nhiều SKU/);
});

it('mất mạng giữ lượt quét qua mở lại app và chỉ gửi một lần khi hai màn cùng đồng bộ', async () => {
  const storage = memoryStorage();
  const beforeRestart = new PickOutbox(storage, 'test');
  const write = makePickWrite(detail, 'A-01', 'AO-SAN', 1, 'manual', 'evt-1', 0);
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
  await queue.enqueue('picker-a', makePickWrite(detail, 'A-01', 'AO-SAN', 1, 'manual', 'evt-1', 0));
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
