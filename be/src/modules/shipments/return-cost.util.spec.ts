import { ReturnStatus, ReturnType } from './enums/return.enums';
import { computeReturnCost, type ReturnCostInput, type ReturnedParcel } from './return-cost.util';

const parcel = (over: Partial<ReturnedParcel> = {}): ReturnedParcel => ({
  parcelNo: 1, kind: 'box', packCode: 'BOX-M', packName: 'Thùng M', packPriceVnd: 5_000,
  materials: [{ code: 'TAPE', name: 'Bịch và băng keo', quantity: 1, costVnd: 2_000 }],
  feeTotalVnd: 30_000, ...over,
});
const input = (over: Partial<ReturnCostInput> = {}): ReturnCostInput => ({
  platform: 'aurelle', type: ReturnType.RETURN_REFUND, status: ReturnStatus.CLOSED, boxState: null,
  packagingInspection: [{ material_code: 'BOX-M', quantity: 1, recovered_to_reuse: true }],
  recordedReturnFee: null, parcels: [parcel()], replacement: null, ...over,
});

describe('computeReturnCost — phiếu mẫu Thuận chốt 24–25/12/2026', () => {
  it('A: hoàn tiền, đúng thùng còn tốt → lỗ 32.000', () => {
    const c = computeReturnCost(input());
    expect(c).toMatchObject({ status: 'ready', totalVnd: 32_000, box: { state: 'own_reusable', costVnd: 0, recoveredVnd: 5_000 } });
    expect(c.returnShipping).toEqual({ amountVnd: 30_000, source: 'outbound', estimated: true });
    expect(c.outboundShipping.amountVnd).toBe(0); // khách đã trả ship chuyến đi cho hãng
  });

  it('B: gửi về bằng bịch khác → mất thêm thùng, lỗ 37.000', () => {
    expect(computeReturnCost(input({ boxState: 'other_packaging', packagingInspection: [] }))).toMatchObject({ totalVnd: 37_000, box: { state: 'other_packaging', costVnd: 5_000 } });
  });

  it('D: đổi hàng vì shop giao sai, thùng hỏng → lỗ 74.000', () => {
    const c = computeReturnCost(input({
      type: ReturnType.EXCHANGE, packagingInspection: [{ material_code: 'BOX-M', quantity: 1, recovered_to_reuse: false }],
      replacement: { feeVnd: 30_000, packagingVnd: 7_000 },
    }));
    expect(c).toMatchObject({ totalVnd: 74_000, box: { state: 'own_damaged' }, exchangePackagingVnd: 7_000 });
  });

  it('E: giao thất bại, thùng còn tốt → đi 30.000 + về bằng chuyến đi 30.000 = 60.000; bịch do nhân viên mở nên không lỗ', () => {
    const c = computeReturnCost(input({ type: ReturnType.FAILED_DELIVERY }));
    expect(c).toMatchObject({ totalVnd: 60_000, materials: { costVnd: 0, recoveredVnd: 2_000 }, outboundShipping: { amountVnd: 30_000 }, returnShipping: { amountVnd: 30_000, source: 'outbound', estimated: true } });
  });

  it('F: chưa kiểm xong → chưa tính, không ra 0', () => {
    expect(computeReturnCost(input({ status: ReturnStatus.RECEIVED }))).toMatchObject({ status: 'pending', totalVnd: null });
  });

  it('G: phiếu Lazada → chưa áp dụng', () => {
    expect(computeReturnCost(input({ platform: 'lazada' }))).toMatchObject({ status: 'not_applicable', totalVnd: null });
  });
});

describe('computeReturnCost — nguồn phí ship chuyến về', () => {
  it('phí đã ghi được ưu tiên, kể cả 0 đ (hãng miễn phí hoàn), và không còn là ước tính', () => {
    expect(computeReturnCost(input({ recordedReturnFee: { amountVnd: 0, source: 'manual' } }))).toMatchObject({ totalVnd: 2_000, estimated: false, returnShipping: { source: 'manual' } });
  });
  it('không biết phí chuyến đi → 30.000, ghi rõ là ước tính', () => {
    expect(computeReturnCost(input({ parcels: [parcel({ feeTotalVnd: null })] })).returnShipping).toEqual({ amountVnd: 30_000, source: 'default', estimated: true });
  });
  it('khách gửi 1 lần cho đơn 2 kiện → tính 1 lần theo kiện lớn, không cộng dồn', () => {
    expect(computeReturnCost(input({ parcels: [parcel(), parcel({ parcelNo: 2, feeTotalVnd: 41_000 })] })).returnShipping.amountVnd).toBe(41_000);
  });
  it('giao thất bại 2 kiện → về bằng tổng phí đi của 2 kiện', () => {
    const c = computeReturnCost(input({ type: ReturnType.FAILED_DELIVERY, parcels: [parcel(), parcel({ parcelNo: 2, feeTotalVnd: 22_000 })] }));
    expect(c).toMatchObject({ outboundShipping: { amountVnd: 52_000 }, returnShipping: { amountVnd: 52_000, source: 'outbound' } });
  });
  it('giao thất bại, 2 phiếu chung 1 kiện → ship chỉ tính ở 1 phiếu', () => {
    const c = computeReturnCost(input({ type: ReturnType.FAILED_DELIVERY, settledParcelNos: new Set([1]) }));
    expect(c).toMatchObject({ status: 'ready', totalVnd: 0 });
  });
  it('giao thất bại mà không biết phí chuyến đi → chờ nhập phí, không đoán', () => {
    expect(computeReturnCost(input({ type: ReturnType.FAILED_DELIVERY, parcels: [parcel({ feeTotalVnd: null })] }))).toMatchObject({ status: 'missing_fee', totalVnd: null });
  });
  it('trả lại chính đơn hàng đổi → chỉ còn phí chuyến về, chuyến đi và bao bì đã tính ở phiếu đổi', () => {
    expect(computeReturnCost(input({ type: ReturnType.FAILED_DELIVERY, exchangeOrder: true }))).toMatchObject({ totalVnd: 30_000, box: { costVnd: 0, recoveredVnd: 5_000 } });
  });
});

describe('computeReturnCost — bao bì', () => {
  it('2 đơn chung thùng, thùng đã tính ở phiếu trước → chỉ còn ship chuyến về', () => {
    expect(computeReturnCost(input({ packagingInspection: [], settledParcelNos: new Set([1]) }))).toMatchObject({ totalVnd: 30_000, box: { state: 'settled', costVnd: 0 } });
  });
  it('phiếu cũ kho không ghi kiểm thùng → tính như mất, trạng thái "unchecked"', () => {
    expect(computeReturnCost(input({ packagingInspection: [] }))).toMatchObject({ totalVnd: 37_000, box: { state: 'unchecked' } });
  });
  it('giao thất bại mà thùng về bị hỏng → vẫn mất tiền thùng, 65.000', () => {
    expect(computeReturnCost(input({ type: ReturnType.FAILED_DELIVERY, boxState: 'own_damaged', packagingInspection: [{ material_code: 'BOX-M', quantity: 1, recovered_to_reuse: false }] })).totalVnd).toBe(65_000);
  });
  it('bịch niêm phong khách đã xé → không thu hồi', () => {
    const c = computeReturnCost(input({ parcels: [parcel({ kind: 'mailer', packCode: 'BAG', packPriceVnd: 1_500, materials: [] })], packagingInspection: [{ material_code: 'BAG', quantity: 1, recovered_to_reuse: true }] }));
    expect(c).toMatchObject({ box: { state: 'none' }, materials: { costVnd: 1_500 }, totalVnd: 31_500 });
  });
  it('đổi hàng nhưng kiện mới chưa đi → chưa tính', () => {
    expect(computeReturnCost(input({ type: ReturnType.EXCHANGE, replacement: null }))).toMatchObject({ status: 'pending', totalVnd: null });
  });
  it('hoàn tiền không cần trả hàng, phiếu từ chối → không mất gì', () => {
    expect(computeReturnCost(input({ type: ReturnType.REFUND_ONLY })).totalVnd).toBe(0);
    expect(computeReturnCost(input({ status: ReturnStatus.REJECTED })).totalVnd).toBe(0);
  });
});
