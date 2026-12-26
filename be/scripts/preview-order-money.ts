/**
 * 25/12/2026 — XEM THỬ tiền của các đơn AURELLE, Chợ Phiên trên dữ liệu thật. CHỈ ĐỌC: không ghi, không tạo index,
 * không bật cron, không gọi hãng. Dùng đúng MoneyService của Tổng quan nên số ra giống hệt màn hình.
 *
 *   npx ts-node scripts/preview-order-money.ts          # 30 ngày
 *   npx ts-node scripts/preview-order-money.ts 90       # 90 ngày
 */
import 'dotenv/config';
import { createConnection } from 'mongoose';
import { GoodsCostService } from '../src/modules/dashboard/money/goods-cost.service';
import { PROFIT_LINES } from '../src/modules/dashboard/money/goods-cost.util';
import { MoneyService } from '../src/modules/dashboard/money/money.service';
import { MONEY_LINES } from '../src/modules/dashboard/money/order-money.util';
import { OrderGroup, OrderGroupSchema } from '../src/modules/order-groups/schemas/order-group.schema';
import { PickEvent, PickEventSchema } from '../src/modules/order-groups/schemas/pick-event.schema';
import { Order, OrderSchema } from '../src/modules/orders/schemas/order.schema';
import { PackingPlan, PackingPlanSchema } from '../src/modules/packing/schemas/packing-plan.schema';
import { ReturnCostService } from '../src/modules/shipments/return-cost.service';
import { ReturnRequest, ReturnRequestSchema } from '../src/modules/shipments/schemas/return-request.schema';
import { Shipment, ShipmentSchema } from '../src/modules/shipments/schemas/shipment.schema';
import { InventoryMovement, InventoryMovementSchema } from '../src/modules/warehouse/schemas/inventory-movement.schema';
import { MarketplaceSkuMapping, MarketplaceSkuMappingSchema } from '../src/modules/master-skus/schemas/marketplace-sku-mapping.schema';
import { StockLot, StockLotSchema } from '../src/modules/warehouse/schemas/stock-lot.schema';

const NAMES: Record<(typeof MONEY_LINES)[number] | (typeof PROFIT_LINES)[number], string> = {
  revenue: 'Doanh thu sau hoàn trả',
  shipping_difference: 'Chênh lệch ship',
  return_shipping: 'Ship hàng trả về và hàng đổi',
  packaging: 'Thùng và vật tư đã dùng',
  box_recovered: 'Thùng, bịch thu hồi được',
  compensation: 'Hãng bồi thường',
  goods_cost: 'Giá vốn hàng đã giao, đã mất',
  goods_restocked: 'Hàng nhập lại kho được',
  warehouse_loss: 'Hàng hỏng trong kho',
};
const vnd = (n: number): string => `${n < 0 ? '−' : ''}${Math.abs(n).toLocaleString('vi-VN')} đ`;

async function main(): Promise<void> {
  const days = Number(process.argv[2] ?? 30);
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('Thiếu MONGODB_URI trong be/.env');
  const db = await createConnection(uri, { autoIndex: false, autoCreate: false }).asPromise();
  try {
    const orders = db.model(Order.name, OrderSchema);
    const shipments = db.model(Shipment.name, ShipmentSchema);
    const returns = db.model(ReturnRequest.name, ReturnRequestSchema);
    const plans = db.model(PackingPlan.name, PackingPlanSchema);
    const costs = new ReturnCostService(returns as never, shipments as never, plans as never, orders as never, {} as never);
    const groups = db.model(OrderGroup.name, OrderGroupSchema);
    const goods = new GoodsCostService(
      db.model(PickEvent.name, PickEventSchema) as never,
      db.model(InventoryMovement.name, InventoryMovementSchema) as never,
      groups as never,
      db.model(StockLot.name, StockLotSchema) as never,
      db.model(MarketplaceSkuMapping.name, MarketplaceSkuMappingSchema) as never,
    );
    const money = new MoneyService(orders as never, groups as never, shipments as never, returns as never, plans as never, costs, goods);

    const now = new Date();
    const from = new Date(now.getTime() - days * 86_400_000).toISOString();
    const { current, expected, notCounted } = await money.summary(from, now.toISOString(), undefined, now);
    console.log(`\n=== ${String(days)} ngày gần nhất, AURELLE và Chợ Phiên, ${String(current.deliveredOrders)} đơn đã giao ===`);
    for (const line of MONEY_LINES) console.log(NAMES[line].padEnd(32), vnd(current.totals[line]).padStart(16));
    console.log('Còn lại'.padEnd(32), vnd(current.totals.remaining).padStart(16));
    const { profit } = current;
    console.log(NAMES.goods_cost.padEnd(32), vnd(profit.goodsCostVnd).padStart(16));
    console.log(NAMES.goods_restocked.padEnd(32), vnd(profit.goodsRestockedVnd).padStart(16));
    console.log(NAMES.warehouse_loss.padEnd(32), vnd(profit.warehouseLossVnd).padStart(16));
    console.log('Tiền lời'.padEnd(32), vnd(profit.totalVnd).padStart(16));
    console.log(`Giá vốn ước tính: ${vnd(profit.estimatedCostVnd)}; ${String(profit.unitsWithoutCost)} món chưa có giá; ${String(profit.groupsWithoutGoodsCost)} nhóm cũ không tính được`);
    console.log(`Lỗ do trả hàng (xem riêng): ${vnd(current.returnLoss.totalVnd)}, ${String(current.returnLoss.count)} phiếu`);
    console.log('Chưa tính:', notCounted);
    console.log(`Ô lỗ (chỉ để xem): ${vnd(current.loss.totalVnd)}`, current.loss.byKind.filter((k) => k.count > 0).map((k) => `${k.kind} ${vnd(k.lossVnd)}`).join('; '));
    console.log(`Ô dự kiến: ${String(expected.ordersPlaced)} đơn đặt, đã giao ${String(expected.ordersDelivered)}, chưa giao ${String(expected.ordersPending)}`);
    console.log(`  Doanh thu ${vnd(expected.revenue.doneVnd)} → giao hết ${vnd(expected.revenue.ifAllDeliveredVnd)}; tiền lời ${vnd(expected.profit.doneVnd)} → giao hết ${vnd(expected.profit.ifAllDeliveredVnd)}`);
    console.log('  Phần chưa giao:', expected.pending, expected.estimate);

    for (const line of [...MONEY_LINES, ...PROFIT_LINES]) {
      const { items, total } = await money.entries(line, { from, to: now.toISOString(), limit: 6 }, now);
      if (total === 0) continue;
      console.log(`\n--- ${NAMES[line]}: ${String(total)} dòng, xem ${String(items.length)} dòng mới nhất`);
      for (const e of items) {
        const who = e.orders.map((o) => o.code).join(' + ');
        console.log(e.date.toISOString().slice(0, 10), vnd(e.amountVnd).padStart(14), e.reason.padEnd(16), e.rmaCode ?? '', who, 'parts' in e ? JSON.stringify(e.parts) : `${e.sku} ×${String(e.quantity)}, giá ${e.unitCostVnd === null ? 'chưa có' : vnd(e.unitCostVnd)}, lô ${e.lotCodes.join(' + ')}`);
      }
    }
  } finally {
    await db.close();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
