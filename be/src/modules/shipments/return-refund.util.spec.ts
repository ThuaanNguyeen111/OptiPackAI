import { OrderStatus } from '../orders/enums/order-status.enum';
import { computeReturnRefund } from '../storefront/aurelle-return-api';
import { ReturnStatus, ReturnType } from './enums/return.enums';
import { quoteReturnRefund } from './return-refund.util';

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

  it('có món không tìm được giá → không đưa ra tổng sai', () => {
    expect(quoteReturnRefund(rma(), [item('AO', 85_000)]).amount).toBeNull();
  });
});
