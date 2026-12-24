import { OrderStatus } from '../orders/enums/order-status.enum';
import { InspectionResult, isShopFaultReason, ReturnReason, ReturnStatus, ReturnType } from './enums/return.enums';

/**
 * 23/12/2026 — SỐ TIỀN HOÀN CHO KHÁCH của 1 phiếu trả, để OptiPack hiện cùng con số khách thấy trên website.
 * Cùng công thức với website (`computeReturnRefund`): đơn giá × số trả, KHÔNG gồm phí vận chuyển.
 * Chỉ để hiện: hệ thống không tự chuyển tiền.
 */
export interface ReturnRefundLine {
  sku: string;
  name: string | null;
  variation: string | null;
  unitPrice: number | null;
  amount: number | null;
}

export interface ReturnRefundQuote {
  /** null = phiếu không hoàn tiền (đổi hàng, giao thất bại, từ chối, hủy) hoặc không tìm được giá của một món. */
  amount: number | null;
  state: 'expected' | 'refunded' | 'none';
  lines: ReturnRefundLine[];
}

interface PricedItem {
  sku: string;
  name: string;
  variation?: string;
  quantity: number;
  unit_price: number;
  status: OrderStatus;
}

const skuKey = (sku: string): string => sku.trim().toUpperCase();

/** Trạng thái tiền của phiếu: đã đóng = đã hoàn; đang xử lý = dự kiến; còn lại không hoàn. */
export function refundStateOf(type: ReturnType, status: ReturnStatus): ReturnRefundQuote['state'] {
  if (type !== ReturnType.RETURN_REFUND && type !== ReturnType.REFUND_ONLY) return 'none';
  if (status === ReturnStatus.REJECTED || status === ReturnStatus.CANCELED) return 'none';
  return status === ReturnStatus.CLOSED ? 'refunded' : 'expected';
}

/**
 * Số lượng được hoàn tiền sau khi kho kiểm: lỗi do shop thì hoàn đủ; còn lại chỉ hoàn món đạt
 * (nhập lại kho được), món hỏng không hoàn.
 */
export function refundableItems(
  items: { seller_sku: string; quantity: number; reason_code: ReturnReason }[],
  inspection: { seller_sku: string; quantity: number; result: InspectionResult }[],
): { seller_sku: string; quantity: number }[] {
  return items.map((item) => ({
    seller_sku: item.seller_sku,
    quantity: isShopFaultReason(item.reason_code)
      ? item.quantity
      : inspection
          .filter((line) => line.seller_sku === item.seller_sku && line.result === InspectionResult.RESTOCK)
          .reduce((sum, line) => sum + line.quantity, 0),
  }));
}

// Chức năng: Tính tiền hoàn của 1 phiếu trả từ hàng của đơn gốc (kèm tên, phân loại, đơn giá từng món).
export function quoteReturnRefund(
  rma: {
    type: ReturnType;
    status: ReturnStatus;
    items: { seller_sku: string; quantity: number }[];
    refund_items?: { seller_sku: string; quantity: number }[] | null;
  },
  orderItems: readonly PricedItem[],
): ReturnRefundQuote {
  const decided = rma.refund_items && rma.refund_items.length > 0 ? rma.refund_items : null;
  // Kho kiểm mọi món đều không đạt → phiếu không hoàn tiền.
  const state = decided?.every((i) => i.quantity === 0) ? 'none' : refundStateOf(rma.type, rma.status);
  const lines = rma.items.map((item): ReturnRefundLine => {
    const bought = orderItems.filter((i) => i.status !== OrderStatus.CANCELED && skuKey(i.sku) === skuKey(item.seller_sku));
    const first = bought[0] ?? orderItems.find((i) => skuKey(i.sku) === skuKey(item.seller_sku));
    if (!first) return { sku: item.seller_sku, name: null, variation: null, unitPrice: null, amount: null };
    const max = bought.reduce((sum, i) => sum + i.quantity, 0);
    const quantity = decided ? (decided.find((i) => i.seller_sku === item.seller_sku)?.quantity ?? 0) : item.quantity;
    return {
      sku: item.seller_sku,
      name: first.name,
      variation: first.variation ?? null,
      unitPrice: first.unit_price,
      amount: state === 'none' ? null : Math.round(first.unit_price * Math.min(quantity, max > 0 ? max : quantity)),
    };
  });
  const complete = state !== 'none' && lines.length > 0 && lines.every((line) => line.amount !== null);
  return { state, lines, amount: complete ? lines.reduce((sum, line) => sum + (line.amount ?? 0), 0) : null };
}
