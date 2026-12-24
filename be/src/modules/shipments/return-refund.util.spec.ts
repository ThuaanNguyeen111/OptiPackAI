import { OrderStatus } from '../orders/enums/order-status.enum';
import { computeReturnRefund } from '../storefront/aurelle-return-api';
import { InspectionResult, ReturnReason, ReturnStatus, ReturnType } from './enums/return.enums';
import { quoteReturnRefund, refundableItems } from './return-refund.util';

const item = (sku: string, unit_price: number, quantity = 1, status = OrderStatus.DELIVERED) => ({ sku, name: `Tên ${sku}`, variation: 'Be / S', quantity, unit_price, status });

describe('quoteReturnRefund — tiền hoàn cho khách của phiếu trả', () => {
  const rma = (over: Record<string, unknown> = {}) => ({
    type: ReturnType.RETURN_REFUND,
    status: ReturnStatus.RECEIVED,
    items: [{ seller_sku: 'AO', quantity: 2 }, { seller_sku: 'QUAN', quantity: 1 }],
    ...over,
  });
  // Đơn lưu mỗi đơn vị 1 dòng: 2 áo = 2 dòng.
  const bought = [item('AO', 85_000), item('AO', 85_000), item('QUAN', 120_000)];

  it('đang xử lý → dự kiến, bằng đúng số website sẽ hoàn', () => {
    const quote = quoteReturnRefund(rma(), bought);
    const website = computeReturnRefund('return_refund', [{ sku: 'AO', quantity: 2 }, { sku: 'QUAN', quantity: 1 }], [
      { sku_snapshot: 'AO', quantity: 2, line_total: 170_000 },
      { sku_snapshot: 'QUAN', quantity: 1, line_total: 120_000 },
    ]);
    expect(quote).toMatchObject({ state: 'expected', amount: 290_000 });
    expect(quote.amount).toBe(website);
    expect(quote.lines[0]).toEqual({ sku: 'AO', name: 'Tên AO', variation: 'Be / S', unitPrice: 85_000, amount: 170_000 });
  });

  it('phiếu đã đóng → đã hoàn', () => {
    expect(quoteReturnRefund(rma({ status: ReturnStatus.CLOSED }), bought)).toMatchObject({ state: 'refunded', amount: 290_000 });
  });

  it.each([
    { status: ReturnStatus.REJECTED },
    { status: ReturnStatus.CANCELED },
    { type: ReturnType.EXCHANGE },
    { type: ReturnType.FAILED_DELIVERY },
  ])('không hoàn tiền: %o', (over) => {
    const quote = quoteReturnRefund(rma(over), bought);
    expect(quote).toMatchObject({ state: 'none', amount: null });
    expect(quote.lines[0]?.name).toBe('Tên AO');
  });

  it('kho kiểm xong: chỉ hoàn số lượng đạt; mọi món hỏng → không hoàn tiền', () => {
    const closed = (ao: number, quan: number) =>
      quoteReturnRefund(rma({ status: ReturnStatus.CLOSED, refund_items: [{ seller_sku: 'AO', quantity: ao }, { seller_sku: 'QUAN', quantity: quan }] }), bought);
    expect(closed(1, 0)).toMatchObject({ state: 'refunded', amount: 85_000 });
    expect(closed(1, 0).lines.map((line) => line.amount)).toEqual([85_000, 0]);
    expect(closed(0, 0)).toMatchObject({ state: 'none', amount: null });
  });

  it('phiếu cũ chưa ghi kết quả hoàn → giữ nguyên số đã báo', () => {
    expect(quoteReturnRefund(rma({ status: ReturnStatus.CLOSED, refund_items: null }), bought).amount).toBe(290_000);
  });

  it('có món không tìm được giá → không đưa ra tổng sai', () => {
    expect(quoteReturnRefund(rma(), [item('AO', 85_000)]).amount).toBeNull();
  });
});

describe('refundableItems — kho kiểm xong thì hoàn tiền bao nhiêu món', () => {
  const inspected = [
    { seller_sku: 'AO', quantity: 1, result: InspectionResult.RESTOCK },
    { seller_sku: 'AO', quantity: 1, result: InspectionResult.DISCARD },
  ];
  const quantityFor = (reason_code: ReturnReason) => refundableItems([{ seller_sku: 'AO', quantity: 2, reason_code }], inspected)[0]?.quantity;

  it.each([ReturnReason.SIZE_NOT_FIT, ReturnReason.CHANGED_MIND, ReturnReason.OTHER])('%s: món hỏng không hoàn', (reason) => {
    expect(quantityFor(reason)).toBe(1);
  });

  it.each([ReturnReason.DEFECTIVE, ReturnReason.WRONG_ITEM, ReturnReason.NOT_AS_DESCRIBED])('%s (lỗi của shop): hoàn đủ', (reason) => {
    expect(quantityFor(reason)).toBe(2);
  });
});
