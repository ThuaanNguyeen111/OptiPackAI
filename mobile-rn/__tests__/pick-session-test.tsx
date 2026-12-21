import { act, renderHook, waitFor } from '@testing-library/react-native';
import { ApiError } from '@/lib/api/api-error';
import { PickOutbox } from '@/features/picking/pick-outbox';
import { readGroup, readLine, type PickDetail, type PickWrite } from '@/features/picking/picking-model';
import { usePickSession } from '@/features/picking/use-pick-session';

// AOFP-683 — chạy phiên lấy hàng thật, chỉ thay máy chủ: ô kệ luôn báo không đủ hàng.
const groupId = '111111111111111111111111';
const warehouseId = '222222222222222222222222';
const owner = 'picker-a';

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    values,
    getAllKeys: async () => [...values.keys()],
    multiGet: async (keys: readonly string[]) => keys.map((key) => [key, values.get(key) ?? null] as const),
    setItem: async (key: string, value: string) => { values.set(key, value); },
    removeItem: async (key: string) => { values.delete(key); },
  };
}

const mockStorage = memoryStorage();
const mockOutbox = new PickOutbox(mockStorage, 'test');
const line = readLine({
  sku: 'QUANDAI-006-TRANG-M', quantity: 25, picked_quantity: 0,
  bin_code: 'A-01', bin_location_id: '333333333333333333333333',
});
const groupWith = (status: string) => readGroup({
  id: groupId, warehouseId, version: 3, pickRound: 1, fulfillmentStatus: status, activeOrderCount: 1, platform: 'chophien',
  assignedStaffId: owner,
});
let mockServer: PickDetail = { group: groupWith('picking'), warehouseId, lines: [line] };
const mockSend = jest.fn((write: PickWrite): Promise<unknown> => Promise.reject(new ApiError(`thiếu tồn ${write.body.sku}`, {
  status: 409, errorCode: 'ORD_GROUP_INSUFFICIENT_STOCK',
})));

jest.mock('@/features/picking/picking-repository', () => ({
  picking: {
    detail: async () => ({ data: mockServer, cached: false }),
    entries: (who: string) => mockOutbox.list(who),
    enqueue: (who: string, write: PickWrite) => mockOutbox.enqueue(who, write),
    dismiss: (who: string, list: Parameters<PickOutbox['dismiss']>[1]) => mockOutbox.dismiss(who, list),
    sync: (who: string) => mockOutbox.sync(who, mockSend, () => true),
  },
}));
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  return { useFocusEffect: (effect: () => void | (() => void)) => useEffect(effect, [effect]) };
});
let mockUuid = 0;
jest.mock('expo-crypto', () => ({ randomUUID: () => `evt-${String(++mockUuid)}` }));

async function scanAndConfirm(session: { current: ReturnType<typeof usePickSession> }, quantity: number, code = 'A-01') {
  await act(async () => { expect(session.current.check(code, 'barcode')).toBe(''); });
  await waitFor(() => expect(session.current.staged?.sku).toBe(line.sku));
  await act(async () => { session.current.confirm(quantity); });
}

it('quét bị từ chối nhiều lần chỉ ra 1 thẻ; bỏ là mất ngay; nhóm xong thì tự dọn', async () => {
  const { result } = await renderHook(() => usePickSession(owner, groupId));
  await waitFor(() => expect(result.current.canScan).toBe(true));
  expect(result.current.canChangeStatus).toBe(true);

  // Lần 1: quét đúng ô, xác nhận 25 → máy chủ từ chối.
  await scanAndConfirm(result, 25);
  await waitFor(() => expect(result.current.rejected).toHaveLength(1));
  expect(result.current.rejected[0]).toMatchObject({ sku: line.sku, quantity: 25 });
  expect(result.current.rejected[0]?.message).toMatch(/không đủ hàng/);
  // Lượt bị từ chối không tính là đã lấy: dòng vẫn cần 25, quét lại được; nhưng khoá báo thiếu / hoàn tất.
  expect(result.current.active?.sku).toBe(line.sku);
  expect(result.current.canChangeStatus).toBe(false);

  // Lần 2 và 3 cùng món: vẫn 1 thẻ, đếm 3 lượt.
  await scanAndConfirm(result, 25);
  await waitFor(() => expect(result.current.rejected[0]?.entries).toHaveLength(2));
  await scanAndConfirm(result, 10);
  await waitFor(() => expect(result.current.rejected[0]?.entries).toHaveLength(3));
  expect(result.current.rejected).toHaveLength(1);
  expect(result.current.rejected[0]?.quantity).toBe(60);
  expect(mockSend).toHaveBeenCalledTimes(3);

  // Bỏ 3 lượt một lần: thẻ mất, máy sạch, mở lại báo thiếu được.
  await act(async () => { await result.current.dismiss(result.current.rejected[0]?.entries ?? []); });
  expect(result.current.rejected).toEqual([]);
  expect(mockStorage.values.size).toBe(0);
  expect(result.current.canChangeStatus).toBe(true);

  // Quét lại bị từ chối, rồi nhóm được xử lý xong ở nơi khác: tải lại là thẻ cũ tự dọn.
  await scanAndConfirm(result, 25);
  await waitFor(() => expect(result.current.rejected).toHaveLength(1));
  mockServer = { group: groupWith('picked'), warehouseId, lines: [] };
  await act(async () => { await result.current.refresh(); });
  expect(result.current.rejected).toEqual([]);
  expect(mockStorage.values.size).toBe(0);
  expect(result.current.canChangeStatus).toBe(true);
});

it('ô không đủ: máy chủ trừ hết ô, app báo còn bao nhiêu và chuyển sang ô kế (như web)', async () => {
  mockStorage.values.clear();
  const reserveBin = '444444444444444444444444';
  const step = (bin: string, code: string, zone: 'pick' | 'reserve', quantity: number) => ({
    bin_location_id: bin, bin_code: code, zone_type: zone, quantity, quantity_on_hand: quantity,
  });
  mockServer = {
    group: groupWith('picking'), warehouseId,
    lines: [readLine({
      sku: line.sku, quantity: 25, picked_quantity: 0, bin_code: 'A-01', bin_location_id: '333333333333333333333333',
      other_bins: [{ bin_code: 'KR-01', bin_location_id: reserveBin }],
      pick_plan: [step('333333333333333333333333', 'A-01', 'pick', 20), step(reserveBin, 'KR-01', 'reserve', 5)],
    })],
  };
  mockSend.mockImplementationOnce(async () => {
    // Sau lần trừ, danh sách lấy hàng: đã lấy 20, ô chính là ô dự trữ còn hàng.
    mockServer = {
      ...mockServer,
      lines: [readLine({
        sku: line.sku, quantity: 25, picked_quantity: 20, bin_code: 'KR-01', bin_location_id: reserveBin,
        pick_plan: [step(reserveBin, 'KR-01', 'reserve', 5)],
      })],
    };
    return { sku: line.sku, decrementedBy: 20, remainingStock: 0, requestedQuantity: 25, shortBy: 5 };
  });

  const { result } = await renderHook(() => usePickSession(owner, groupId));
  await waitFor(() => expect(result.current.canScan).toBe(true));
  await scanAndConfirm(result, 25);

  await waitFor(() => expect(result.current.notice).toBe(
    'Ô A-01 chỉ còn 20 cái, đã trừ hết. Còn 5 cái: sang ô KR-01 (khu dự trữ) rồi quét tiếp.',
  ));
  expect(result.current.rejected).toEqual([]);
  expect(result.current.active?.picked).toBe(20);
  expect(result.current.active?.bins.find((bin) => bin.primary)?.code).toBe('KR-01');

  // Lấy tiếp ở ô dự trữ: lần xác nhận kế xoá câu báo cũ.
  mockSend.mockImplementationOnce(async () => ({ sku: line.sku, decrementedBy: 5, remainingStock: 0, requestedQuantity: 5, shortBy: 0 }));
  await scanAndConfirm(result, 5, 'KR-01');
  expect(result.current.notice).toBeNull();
});
