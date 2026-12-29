import mongoose, { Types } from 'mongoose';
import { assertDemoSeedAllowed } from './demo-identifiers';
import { ProductCategory } from '../src/common/enums/product-category.enum';
import { MarketplacePlatform } from '../src/modules/marketplace-integration/enums/platform.enum';
import { GroupFulfillmentStatus } from '../src/modules/order-groups/enums/group-fulfillment-status.enum';
import { OrderGroup, OrderGroupSchema } from '../src/modules/order-groups/schemas/order-group.schema';
import { PickEvent, PickEventSchema } from '../src/modules/order-groups/schemas/pick-event.schema';
import { OrderStatus } from '../src/modules/orders/enums/order-status.enum';
import { Order, OrderSchema } from '../src/modules/orders/schemas/order.schema';
import { PackingPlan, PackingPlanSchema } from '../src/modules/packing/schemas/packing-plan.schema';
import { garmentThicknessCm } from '../src/modules/product-master/garment-thickness';
import { ProductMaster, ProductMasterSchema } from '../src/modules/product-master/schemas/product-master.schema';

/**
 * ===================================================================
 * Dữ liệu thử cho AOFP-768, 769, 848, 874, 881 (PR #723)
 * ===================================================================
 * Tạo các nhóm đơn website của MỘT shop thử (`is_demo`): không báo trạng thái về website, không tính vào
 * Tổng quan. Không nạp AppModule nên không chạy cron: nhóm tạo ở bước "đã lấy hàng", MÁY CHỦ ĐANG CHẠY tự
 * tính kế hoạch (cron packing-plan-auto-compute). Nhóm hỏa tốc sau đó được đưa thẳng tới "đã đóng gói",
 * không trừ thùng hay vật tư. Tự đóng gói các nhóm còn lại trên màn hình thì có trừ tồn vật tư như thường.
 *
 *   ALLOW_DEMO_SEED=true npx ts-node -T -r dotenv/config scripts/seed-feature-test.ts           (xem sẽ tạo gì)
 *   ... --apply    xoá bản cũ rồi tạo lại
 *   ... --clean    chỉ xoá
 * ===================================================================
 */
const SHOP_ID = '209900000104';
const SHOP_NAME = 'Shop thử tính năng';
const PLATFORM = MarketplacePlatform.AURELLE;
const EXPRESS_HOURS = 48; // dài hơn 3 giờ thật để hệ thống không tự huỷ trong lúc đang thử
const WAIT_MS = 150_000; // máy chủ giải lần lượt từng nhóm, 8 nhóm mất khoảng 1–2 phút

const PRODUCTS: Record<string, { name: string; cm: [number, number, number]; kg: number; category: ProductCategory; fold?: boolean; fragile?: boolean; upright?: boolean; stackKg: number | null }> = {
  'THU-AOTHUN': { name: 'Áo thun (thử)', cm: [36, 24, 4], kg: 0.22, category: ProductCategory.T_SHIRT, fold: true, stackKg: 5 },
  'THU-QUANJEAN': { name: 'Quần jean (thử)', cm: [38, 30, 6], kg: 0.65, category: ProductCategory.TROUSERS, fold: true, stackKg: 5 },
  'THU-GIAY': { name: 'Giày có hộp (thử)', cm: [33, 21, 12], kg: 0.9, category: ProductCategory.SHOES, stackKg: 5 },
  'THU-NUOCHOA': { name: 'Nước hoa, dễ vỡ, đặt đứng (thử)', cm: [8, 6, 15], kg: 0.35, category: ProductCategory.OTHER, fragile: true, upright: true, stackKg: null },
};

interface OrderSpec { name: string; phone: string; street: string; ward: string; items: Record<string, number>; cod?: boolean }
interface GroupSpec { key: string; use: string; express?: boolean; orders: OrderSpec[] }
const at = (name: string, n: number, street: string, ward: string, items: Record<string, number>, cod = false): OrderSpec => ({ name, phone: `09000005${String(n).padStart(2, '0')}`, street, ward, items, cod });

const GROUPS: GroupSpec[] = [
  { key: 'A', use: '#711 #716 #719 — cấu hình lại, lót đáy, tiền bao bì (thùng, có món dễ vỡ)', orders: [at('Khách thử A', 1, '12 Pasteur', 'Phường Sài Gòn', { 'THU-AOTHUN': 2, 'THU-QUANJEAN': 1, 'THU-GIAY': 1, 'THU-NUOCHOA': 1 })] },
  { key: 'B', use: '#711 #719 — chỉ đồ mềm (đổi giữa túi và thùng)', orders: [at('Khách thử B', 2, '20 Lê Lợi', 'Phường Bến Thành', { 'THU-AOTHUN': 2, 'THU-QUANJEAN': 1 })] },
  { key: 'C', use: '#657 — cùng SĐT, hai người nhận: phải ra 2 kiện', orders: [
    at('Khách thử C Lan', 3, '30 Nguyễn Trãi', 'Phường Bến Thành', { 'THU-AOTHUN': 1 }),
    at('Khách thử C Minh', 3, '30 Nguyễn Trãi', 'Phường Bến Thành', { 'THU-QUANJEAN': 1 }),
  ] },
  { key: 'D', use: '#657 — đối chứng, hai đơn cùng một người: đóng chung kiện', orders: [
    at('Khách thử D', 4, '31 Nguyễn Trãi', 'Phường Bến Thành', { 'THU-AOTHUN': 1 }),
    at('Khách thử D', 4, '31 Nguyễn Trãi', 'Phường Bến Thành', { 'THU-QUANJEAN': 1 }),
  ] },
  { key: 'E1', use: '#658 — hỏa tốc, nội thành', express: true, orders: [at('Khách thử E1', 11, '40 Lý Tự Trọng', 'Phường Bến Thành', { 'THU-AOTHUN': 1 }, true)] },
  { key: 'E2', use: '#658 — hỏa tốc, gần E1', express: true, orders: [at('Khách thử E2', 12, '55 Đồng Khởi', 'Phường Sài Gòn', { 'THU-AOTHUN': 1 })] },
  { key: 'E3', use: '#658 — hỏa tốc, gần E1', express: true, orders: [at('Khách thử E3', 13, '60 Nguyễn Huệ', 'Phường Sài Gòn', { 'THU-QUANJEAN': 1 }, true)] },
  { key: 'E4', use: '#658 — hỏa tốc, ngoại thành (với Ahamove thật phải báo quá xa)', express: true, orders: [at('Khách thử E4', 14, '100 Tỉnh Lộ 8', 'Xã Củ Chi', { 'THU-AOTHUN': 1 })] },
];

async function clean(db: mongoose.mongo.Db): Promise<void> {
  const demo = { shop_id: SHOP_ID, is_demo: true };
  const ids = (await db.collection('order_groups').find(demo).project({ _id: 1 }).toArray()).map((g) => g._id as Types.ObjectId);
  const shipments = (await db.collection('shipments').find({ order_group_id: { $in: ids } }).project({ _id: 1 }).toArray()).map((s) => s._id as Types.ObjectId);
  const names = (await db.listCollections({}, { nameOnly: true }).toArray()).map((c) => c.name).filter((n) => !n.startsWith('system.'));
  const removed: string[] = [];
  if (ids.length > 0) {
    // Mọi bản ghi gắn với nhóm thử (kế hoạch, lượt quét, vận đơn, thông báo, góp ý…); nhóm xoá sau cùng để chạy lại được nếu đứt giữa chừng.
    await Promise.all(names.map(async (n) => {
      const { deletedCount } = await db.collection(n).deleteMany({ $or: [{ order_group_id: { $in: ids } }, { shipment_id: { $in: shipments } }] });
      if (deletedCount > 0) removed.push(`${n} ${String(deletedCount)}`);
    }));
  }
  const orderIds = (await db.collection('orders').find(demo).project({ _id: 1 }).toArray()).map((o) => o._id as Types.ObjectId);
  const related = [...ids, ...orderIds, ...shipments];
  // Có nơi lưu chuỗi, có nơi lưu ObjectId.
  const notes = await db.collection('notifications').deleteMany({ related_entity_id: { $in: [...related, ...related.map(String)] } });
  if (notes.deletedCount > 0) removed.push(`notifications ${String(notes.deletedCount)}`);
  for (const n of ['orders', 'product_master', 'order_groups']) {
    const { deletedCount } = await db.collection(n).deleteMany(demo);
    if (deletedCount > 0) removed.push(`${n} ${String(deletedCount)}`);
  }
  console.log(`Đã xoá: ${removed.join(', ') || 'không có gì'}`);
}

async function main(): Promise<void> {
  assertDemoSeedAllowed();
  const apply = process.argv.includes('--apply');
  const onlyClean = process.argv.includes('--clean');
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('Thiếu MONGODB_URI');
  await mongoose.connect(uri, { autoIndex: false, autoCreate: false });
  const db = mongoose.connection.db;
  if (!db) throw new Error('Chưa kết nối được cơ sở dữ liệu');
  if (!apply && !onlyClean) {
    for (const g of GROUPS) console.log(`${g.key.padEnd(3)} ${String(g.orders.length)} đơn · ${g.use}`);
    console.log(`Sẽ tạo ${String(GROUPS.length)} nhóm của shop ${SHOP_ID}. Thêm --apply để ghi.`);
    return;
  }
  await clean(db);
  if (onlyClean) return;

  const orderModel = mongoose.model(Order.name, OrderSchema);
  const groupModel = mongoose.model(OrderGroup.name, OrderGroupSchema);
  const pickModel = mongoose.model(PickEvent.name, PickEventSchema);
  const productModel = mongoose.model(ProductMaster.name, ProductMasterSchema);
  const planModel = mongoose.model(PackingPlan.name, PackingPlanSchema);
  const warehouse = await db.collection('warehouses').findOne({ is_active: true });
  const now = new Date();

  // Máy chủ chỉ tính kế hoạch khi SKU có mô hình 3D: lấy mô hình của loại hàng, không có thì khối dựng từ kích thước.
  const library = await db.collection('product_models').find({ status: 'active', source: { $in: ['category', 'primitive'] } }).toArray();
  const modelOf = (category: ProductCategory): Types.ObjectId | null =>
    ((library.find((m) => m.source === 'category' && m.category_key === category) ?? library.find((m) => m.source === 'primitive'))?._id) ?? null;

  await productModel.insertMany(Object.entries(PRODUCTS).map(([sku, p]) => ({
    platform: PLATFORM, shop_id: SHOP_ID, is_demo: true, seller_sku: sku, product_name: p.name,
    dimension: { package_length_cm: p.cm[0], package_width_cm: p.cm[1], package_height_cm: garmentThicknessCm(p.category, null) ?? p.cm[2], package_weight_kg: p.kg },
    is_fragile: p.fragile === true, packaging_profile_status: 'ready', orientation_rule: p.upright ? 'upright_only' : 'any',
    max_stack_load_kg: p.stackKg, product_category: p.category, can_fold_in_half: p.fold === true, profile_confirmed_at: now, last_synced_at: now, model_id: modelOf(p.category),
  })));

  const deadline = new Date(now.getTime() + EXPRESS_HOURS * 3_600_000);
  await Promise.all(GROUPS.map(async (spec, gi) => {
    const groupId = new Types.ObjectId();
    const orders = spec.orders.map((o, oi) => {
      const no = `2099${String(now.getTime()).slice(-7)}${String(gi)}${String(oi)}`;
      const items = Object.entries(o.items).map(([sku, quantity], i) => ({
        platform_order_item_id: `${no}-${String(i + 1)}`, sku, name: PRODUCTS[sku]?.name ?? sku, quantity, unit_price: 100_000, status: OrderStatus.PENDING,
      }));
      return {
        platform: PLATFORM, shop_id: SHOP_ID, is_demo: true, platform_order_id: no, status: OrderStatus.PENDING,
        delivery_option: spec.express ? ('express' as const) : ('standard' as const), promised_delivery_at: spec.express ? deadline : null,
        payment_method: o.cod ? 'COD' : 'BANK_TRANSFER',
        recipient: { full_name: o.name, phone: o.phone, address_line1: o.street, city: 'Thành phố Hồ Chí Minh', province_name: 'Thành phố Hồ Chí Minh', ward_name: o.ward, country: 'Vietnam' },
        consolidation_key: `thu-tinh-nang-${spec.key}`, items, total_amount: items.reduce((sum, i) => sum + i.unit_price * i.quantity, 0),
        currency: 'VND', is_consolidated: spec.orders.length > 1, consolidated_group_id: groupId, synced_at: now,
      };
    });
    await orderModel.create(orders, { ordered: true });
    await pickModel.insertMany(orders.flatMap((o) => o.items).map((i) => ({
      order_group_id: groupId, seller_sku: i.sku, scanned_quantity: i.quantity, scan_method: 'manual', remaining_stock_after: 99, pick_round: 0, warehouse_id: warehouse?._id ?? null,
    })));
    // Nhóm tạo SAU CÙNG: máy chủ thấy nhóm "đã lấy hàng" là tính ngay, lúc đó đơn và lượt quét phải có đủ.
    const group = await groupModel.create({
      _id: groupId, platform: PLATFORM, shop_id: SHOP_ID, is_demo: true, order_count: orders.length, active_order_count: orders.length,
      fulfillment_status: GroupFulfillmentStatus.PICKED, shop_name_snapshot: SHOP_NAME, pick_round: 0, last_picked_at: now, warehouse_id: warehouse?._id ?? null,
      ...(spec.express ? { order_priority: 'express', requires_express_carrier: true, delivery_deadline: deadline } : {}),
    });

    let plan = null;
    for (const until = Date.now() + WAIT_MS; Date.now() < until; await new Promise((r) => setTimeout(r, 1500))) {
      plan = await planModel.findOne({ order_group_id: groupId, is_active: true });
      if (plan && plan.status !== 'computing') break;
    }
    const boxes = (plan?.parcels ?? []).map((p) => `kiện ${String(p.parcel_no)} ${p.box.code} ${String(Math.round(p.fill_ratio * 100))}%`).join(' + ');
    let state = plan?.status ?? 'máy chủ chưa tính kế hoạch';
    if (spec.express && plan?.status === 'ready') {
      const by = plan.assigned_packer_id ?? null;
      const when = new Date();
      const session = await mongoose.startSession();
      try {
        await session.withTransaction(async () => {
          const packed = await planModel.updateOne({ _id: plan._id, status: 'ready', is_active: true }, {
            $set: {
              status: 'packed', approved_by: by, approved_at: when, packing_started_by: by, packing_started_at: when, packed_by: by, packed_at: when, pack_mode: 'quick',
              ...Object.fromEntries(plan.parcels.flatMap((p, i) => {
                const kg = p.estimated_weight_g / 1000;
                return Object.entries({
                  status: 'sealed', actual_weight_kg: kg, sealed_by: by, sealed_at: when, weighings: [{ weight_kg: kg, kind: 'seal', is_abnormal: false, by, at: when }],
                  scans: p.placements.map((q) => ({ item_key: q.item_key, sku: q.sku, method: 'bypass', by, at: when, client_event_id: null })),
                }).map(([k, v]) => [`parcels.${String(i)}.${k}`, v]);
              })),
            },
            $inc: { version: 1 },
          }, { session });
          const moved = await groupModel.updateOne({ _id: groupId, fulfillment_status: GroupFulfillmentStatus.PENDING_APPROVAL }, { $set: { fulfillment_status: GroupFulfillmentStatus.PACKED }, $inc: { __v: 1 } }, { session });
          await orderModel.updateMany({ consolidated_group_id: groupId }, { $set: { status: OrderStatus.PACKED, 'items.$[].status': OrderStatus.PACKED } }, { session });
          if (packed.matchedCount !== 1 || moved.matchedCount !== 1) throw new Error(`Nhóm ${spec.key} vừa đổi trạng thái — chạy lại script.`);
        });
      } finally {
        await session.endSession();
      }
      state = 'đã đóng gói';
    }
    console.log(`${spec.key.padEnd(3)} ${group.group_code ?? groupId.toString()} · ${state} · ${boxes || (plan?.failure_reason ?? '')} · ${spec.use}`);
  }));
}

main()
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => void mongoose.disconnect());
