import { StockReservationService } from './stock-reservation.service';
import { stockKeyOf } from '../master-skus/stock-key.util';
import {
  MarketplaceSkuMapping,
  MarketplaceSkuMappingDocument,
} from '../master-skus/schemas/marketplace-sku-mapping.schema';
import {
  resolveMasterSkus,
  stockFilterFor,
} from '../master-skus/stock-key.util';
import {
  InventoryMovement,
  InventoryMovementDocument,
} from '../warehouse/schemas/inventory-movement.schema';
import { Injectable, Logger, HttpStatus, Optional } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { ClientSession, Connection, Model, Types } from 'mongoose';
import {
  StockLot,
  StockLotDocument,
} from '../warehouse/schemas/stock-lot.schema';
import {
  MarketplaceStatusOutbox,
  MarketplaceStatusOutboxDocument,
} from '../marketplace-writeback/schemas/status-outbox.schema';
import {
  ActivityLog,
  ActivityLogDocument,
} from '../activity-log/schemas/activity-log.schema';
import { recordActivity } from '../activity-log/activity-log.util';
import { enqueueStatusPush } from '../marketplace-writeback/status-outbox.util';
import { notPackableStatuses } from '../orders/order-sync-policy';
import { StockLotLedger, netLotsInHand } from '../warehouse/stock-lot.ledger';
import { OrderGroup, OrderGroupDocument } from './schemas/order-group.schema';
import { GroupFulfillmentStatus } from './enums/group-fulfillment-status.enum';
import { isValidStatusTransition } from './enums/allowed-status-transitions';
import { isStorefrontPlatform } from '../marketplace-integration/enums/platform.enum';
import { Order, OrderDocument } from '../orders/schemas/order.schema';
import { OrderStatus } from '../orders/enums/order-status.enum';
import { AppException } from '../../common/exceptions/app-exception';
import { ORD_GROUP_ERROR_CODES } from './order-groups.errors';
import { PickableItem } from '../../common/interfaces/packaging.interface';
import {
  SkuBinAssignment,
  SkuBinAssignmentDocument,
} from '../warehouse/schemas/sku-bin-assignment.schema';
import { PickEvent, PickEventDocument } from './schemas/pick-event.schema';
import { NotificationsService } from '../notifications/notifications.service';
import { NotificationType } from '../notifications/enums/notification-type.enum';
import { UserRole } from '../../common/enums/user-role.enum';
import { User, UserDocument } from '../users/schemas/user.schema';
import { OrderGroupsService } from './order-groups.service';
import { groupCodeLabel } from './utils/group-code.util';
import {
  EXPRESS_CONFIRM_MINUTES,
  EXPRESS_QC_CANCEL_REASON,
  EXPRESS_SHORT_REASON,
  applyShortAllowance,
} from './utils/express-shortage';

/** giao thiếu đơn AURELLE: chờ khách xác nhận tối đa ngần này giờ, quá hạn = tự giao phần có sẵn. */
export const CUSTOMER_CONFIRM_HOURS = 24;

/**
 * Tách từ OrderGroupsService: lấy hàng theo lượt (quét món, báo thiếu,
 * quyết định thiếu hàng, xác nhận lấy xong) và danh sách món cần lấy.
 * Trạng thái, giữ chỗ và FIFO giữa các ô vẫn đi qua OrderGroupsService (core);
 * các hàm điều chỉnh hàng đã lấy mà đóng gói dùng (adjustPickedUnits,
 * returnSurplusPickedUnits, takeReplacementUnit) ở lại core vì luồng huỷ đơn của core gọi chúng.
 */
/**
 * Kết quả quét lấy hàng. Ô không đủ thì chỉ trừ phần có trong ô —
 * `decrementedBy` < `requestedQuantity`, `shortBy` = số còn phải lấy ở ô khác.
 * Lần gửi lại theo client_event_id chỉ có 3 field đầu.
 */
export interface PickItemResult {
  sku: string;
  decrementedBy: number;
  remainingStock: number;
  requestedQuantity?: number;
  shortBy?: number;
}

@Injectable()
export class OrderGroupPickingService {
  private readonly logger = new Logger(OrderGroupPickingService.name);
  private readonly lots: StockLotLedger;

  constructor(
    @InjectModel(OrderGroup.name)
    private readonly orderGroupModel: Model<OrderGroupDocument>,
    @InjectModel(Order.name)
    private readonly orderModel: Model<OrderDocument>,
    @InjectModel(SkuBinAssignment.name)
    private readonly skuBinAssignmentModel: Model<SkuBinAssignmentDocument>,
    @InjectModel(PickEvent.name)
    private readonly pickEventModel: Model<PickEventDocument>,
    @InjectModel(User.name)
    private readonly userModel: Model<UserDocument>,
    private readonly notificationsService: NotificationsService,
    @InjectConnection() private readonly connection: Connection,
    @InjectModel(InventoryMovement.name)
    private readonly inventoryMovementModel: Model<InventoryMovementDocument>,
    @InjectModel(MarketplaceSkuMapping.name)
    private readonly mappingModel: Model<MarketplaceSkuMappingDocument>,
    private readonly stockReservationService: StockReservationService,
    private readonly core: OrderGroupsService,
    @Optional()
    @InjectModel(StockLot.name)
    stockLotModel?: Model<StockLotDocument>,
    @Optional()
    @InjectModel(MarketplaceStatusOutbox.name)
    private readonly statusOutboxModel?: Model<MarketplaceStatusOutboxDocument>,
    @Optional()
    @InjectModel(ActivityLog.name)
    private readonly activityLogModel?: Model<ActivityLogDocument>,
  ) {
    this.lots = new StockLotLedger(stockLotModel);
  }

  // Chức năng: Quét 1 món khi lấy hàng: kiểm SKU thuộc nhóm, không vượt số đặt → trừ tồn ô, trừ lô cũ nhất, trừ giữ chỗ, ghi pick_events (1 transaction, gửi lại không trừ 2 lần).
  /**
   * ===================================================================
   * Điểm yếu #10 mục 1+4. Quét/nhập tay 1 SKU khi
   * lấy hàng — trừ tồn kho ATOMIC (Rule #7), có idempotency chống trừ
   * trùng khi Mobile App gửi lại do mất mạng.
   * ===================================================================
   */
  async pickItem(
    groupId: string,
    warehouseId: string,
    sku: string,
    scannedQuantity: number,
    scanMethod: 'barcode' | 'manual',
    clientEventId?: string,
    binLocationId?: string, // K3
    actorId = 'system', // K3 — ghi sổ cái
    expectedPickRound?: number,
    onlyPickerId?: string, // có giá trị (nhân viên kho) = nhóm phải đang giao cho người này
  ): Promise<PickItemResult> {
    // Idempotency TRƯỚC mọi kiểm tra khác — Mobile App gửi lại sau khi
    // mất mạng phải nhận lại kết quả CŨ, kể cả khi group đã sang trạng
    // thái khác do lần gửi đầu đã được xử lý.
    if (clientEventId) {
      const already = await this.findPickEventByClientId(clientEventId);
      if (already) return already;
    }

    const group = await this.core.loadGroupOrThrow(groupId);
    // Sau bước chống trùng: lượt đã ghi trước khi đổi người vẫn trả lại kết quả cũ.
    if (onlyPickerId) this.core.assertPickerOwns(group, onlyPickerId, 'act');
    const round = (group.pick_round as number | undefined) ?? 0;
    if (expectedPickRound !== undefined && round !== expectedPickRound) {
      throw new AppException(
        ORD_GROUP_ERROR_CODES.STATE_CONFLICT,
        'Nhóm đã mở lượt lấy mới. Đối chiếu hàng thực tế và quét lại theo lượt mới.',
        HttpStatus.CONFLICT,
        { groupId, expectedPickRound, currentPickRound: round },
      );
    }
    // Chỉ quét được khi group đang PICKING.
    if (group.fulfillment_status !== GroupFulfillmentStatus.PICKING) {
      throw new AppException(
        ORD_GROUP_ERROR_CODES.PICK_NOT_ALLOWED,
        `Chỉ quét lấy hàng khi group đang "picking" (hiện "${group.fulfillment_status}").`,
        HttpStatus.CONFLICT,
        { groupId, status: group.fulfillment_status },
      );
    }

    // Xác nhận SKU quét THẬT SỰ thuộc group, theo số lượng ĐẶT
    // trực tiếp — lấy hàng không phụ thuộc SKU đã có hồ sơ đóng gói hay chưa.
    const ordered = await this.core.getOrderedSkuQuantities(group);
    const orderedQuantity = ordered.get(sku);
    if (orderedQuantity === undefined) {
      throw new AppException(
        ORD_GROUP_ERROR_CODES.ITEM_NOT_IN_GROUP,
        `SKU "${sku}" không thuộc Order Group "${groupId}".`,
        HttpStatus.NOT_FOUND,
        { groupId, sku },
      );
    }

    // Giữ chỗ theo kho: quét phải đúng kho của nhóm đơn (đổi kho chỉ khi chưa quét gì).
    await this.ensurePickWarehouse(group, warehouseId, round);

    // K4b (main) — SKU đã nối SKU nội bộ: trừ vào tồn CHUNG; chưa nối: theo sàn+shop+SKU.
    const masterSku = (
      await resolveMasterSkus(
        this.mappingModel,
        group.platform,
        group.shop_id,
        [sku],
      )
    ).get(sku);

    let result: PickItemResult;
    const session = await this.connection.startSession();
    try {
      result = await session.withTransaction(async () => {
        // Chạm document group trong CÙNG transaction: 2 lần quét đồng thời →
        // xung đột ghi → withTransaction chạy lại và kiểm tra lại "không vượt số đặt".
        const touched = await this.orderGroupModel.updateOne(
          {
            _id: group._id,
            ...this.core.roundFilter(round),
            fulfillment_status: GroupFulfillmentStatus.PICKING,
            warehouse_id: group.warehouse_id ?? null,
          },
          { $set: { last_picked_at: new Date() } },
          { session },
        );
        if (touched.matchedCount === 0) {
          throw new AppException(
            ORD_GROUP_ERROR_CODES.STATE_CONFLICT,
            'Nhóm vừa đổi trạng thái, lượt lấy hoặc kho. Hãy tải lại rồi quét lại.',
            HttpStatus.CONFLICT,
            { groupId },
          );
        }
        // Lần quét ĐẦU TIÊN của nhóm: báo website "Kho đang chuẩn bị hàng" (cùng
        // transaction; khóa cố định `first_pick` nên quét lại / lượt lấy sau không báo trùng).
        if (!group.last_picked_at) {
          await enqueueStatusPush(
            this.statusOutboxModel,
            {
              orderGroupId: group._id,
              status: 'processing',
              discriminator: 'first_pick',
            },
            session,
          );
        }

        const pickedRows = await this.pickEventModel
          .find({
            order_group_id: group._id,
            seller_sku: sku,
            ...this.core.roundFilter(round),
          })
          .select('scanned_quantity')
          .session(session)
          .lean();
        const alreadyPicked = pickedRows.reduce(
          (sum, e) => sum + e.scanned_quantity,
          0,
        );
        if (alreadyPicked + scannedQuantity > orderedQuantity) {
          throw new AppException(
            ORD_GROUP_ERROR_CODES.PICK_EXCEEDS_ORDERED,
            `SKU "${sku}" chỉ cần ${String(orderedQuantity)}, đã quét ${String(alreadyPicked)} — không quét thêm ${String(scannedQuantity)}.`,
            HttpStatus.CONFLICT,
            { groupId, sku, orderedQuantity, alreadyPicked, scannedQuantity },
          );
        }

        // warehouse_id ép ObjectId — tránh miss khi FE gửi string (assignment lưu ObjectId).
        const warehouseObjectId = Types.ObjectId.isValid(warehouseId)
          ? new Types.ObjectId(warehouseId)
          : warehouseId;
        // Phạm vi tồn: kho + (SKU nội bộ | sàn+shop+SKU) [+ ô nếu chỉ định].
        const scope = {
          warehouse_id: warehouseObjectId,
          ...stockFilterFor(masterSku, group.platform, group.shop_id, sku),
          ...(binLocationId
            ? { bin_location_id: new Types.ObjectId(binLocationId) }
            : {}),
        };
        // Ô không đủ số cần lấy: trừ HẾT phần đang có trong ô, phần còn lại
        // trả `shortBy` để nhân viên sang ô kế.
        const target = await this.findPickTarget(
          scope,
          scannedQuantity,
          Boolean(binLocationId),
          session,
        );
        if (!target) {
          throw new AppException(
            ORD_GROUP_ERROR_CODES.INSUFFICIENT_STOCK,
            `SKU "${sku}" không đủ tồn kho tại kho "${warehouseId}" (cần ${String(scannedQuantity)}) — dùng POST .../fulfillment/report-missing để báo thiếu hàng.`,
            HttpStatus.CONFLICT,
            { sku, warehouseId, requestedQuantity: scannedQuantity },
          );
        }
        const take = Math.min(target.quantity_on_hand, scannedQuantity);
        // Không lấy phần tồn đang giữ cho nhóm khác (nhóm giữ trước được giữ trước).
        if (warehouseObjectId instanceof Types.ObjectId) {
          await this.stockReservationService.assertNotReservedByOthers(
            group._id,
            { master: masterSku, platform: group.platform, shopId: group.shop_id, sku },
            warehouseObjectId,
            take,
            session,
          );
        }
        // Atomic check-and-decrement — điều kiện `quantity_on_hand: {$gte}` trong CÙNG 1 lệnh.
        const doc = await this.skuBinAssignmentModel.findOneAndUpdate(
          { _id: target._id, quantity_on_hand: { $gte: take } },
          { $inc: { quantity_on_hand: -take } },
          { returnDocument: 'after', session },
        );
        if (!doc) {
          throw new AppException(
            ORD_GROUP_ERROR_CODES.INSUFFICIENT_STOCK,
            `SKU "${sku}" không đủ tồn kho tại kho "${warehouseId}" (cần ${String(take)}) — dùng POST .../fulfillment/report-missing để báo thiếu hàng.`,
            HttpStatus.CONFLICT,
            { sku, warehouseId, requestedQuantity: take },
          );
        }

        // Trừ lô theo FIFO (ngày nhập cũ nhất trước) trong ô vừa trừ tồn.
        const lotAllocations = await this.lots.consume(
          doc,
          take,
          doc.quantity_on_hand + take,
          session,
        );

        // K3 (main) — sổ cái biến động kho, cùng transaction.
        await this.inventoryMovementModel.create(
          [
            {
              warehouse_id: doc.warehouse_id,
              assignment_id: doc._id,
              bin_location_id: doc.bin_location_id,
              platform: doc.platform,
              shop_id: doc.shop_id,
              seller_sku: doc.seller_sku,
              master_sku: doc.master_sku ?? null,
              type: 'pick',
              delta: -take,
              quantity_before: doc.quantity_on_hand + take,
              quantity_after: doc.quantity_on_hand,
              reason_code: null,
              note: null,
              ref_type: 'order_group',
              ref_id: groupId,
              lot_allocations: lotAllocations,
              actor_id: actorId,
              created_at: new Date(),
            },
          ],
          { session },
        );

        // Audit lần quét (luôn ghi, kể cả không có client_event_id). Lưu lượt +
        // kho + ô để nhập lại đúng chỗ nếu lượt lấy bị hủy.
        await this.pickEventModel.create(
          [
            {
              // Lưu ObjectId (không phải chuỗi) để getActuallyPickedItemsForGroup đọc bằng
              // group._id tìm thấy pick_events → gợi ý đóng gói dùng đúng số đã quét.
              order_group_id: group._id,
              seller_sku: sku,
              scanned_quantity: take,
              scan_method: scanMethod,
              client_event_id: clientEventId ?? null,
              remaining_stock_after: doc.quantity_on_hand,
              pick_round: round,
              warehouse_id: new Types.ObjectId(warehouseId),
              bin_location_id: doc.bin_location_id,
              lot_allocations: lotAllocations,
            },
          ],
          { session },
        );

        // K5 (main) — tiêu phần đã giữ chỗ tương ứng số vừa quét, cùng transaction.
        await this.stockReservationService.consume(
          groupId,
          stockKeyOf(masterSku, group.platform, group.shop_id, sku),
          take,
          session,
        );

        return {
          sku,
          decrementedBy: take,
          remainingStock: doc.quantity_on_hand,
          requestedQuantity: scannedQuantity,
          shortBy: scannedQuantity - take,
        };
      });
    } catch (error: unknown) {
      // 2 request cùng client_event_id tới đồng thời: bản thua đụng unique
      // index → trả kết quả của bản thắng, không trừ tồn lần 2.
      if (clientEventId && this.isDuplicateKeyError(error)) {
        const already = await this.findPickEventByClientId(clientEventId);
        if (already) return already;
      }
      throw error;
    } finally {
      await session.endSession();
    }

    this.logger.log(
      `Pick item: group ${groupId} (lượt ${String(round)}), SKU ${sku}, số lượng ${String(result.decrementedBy)}/${String(scannedQuantity)} (${scanMethod}) — còn lại ${String(result.remainingStock)}.`,
    );
    return result;
  }

  // Chức năng: Chọn dòng tồn để trừ khi quét: có chỉ định ô thì dùng ô đó (thiếu trả shortBy), không thì ô đủ hàng có lô cũ nhất.
  /**
   * Chọn dòng tồn để trừ khi quét lấy hàng.
   * - Có chỉ định ô: dòng còn hàng của ô đó (ô ít hơn số cần thì trừ hết ô, phần thiếu trả `shortBy`).
   * - Không chỉ định ô: dòng đủ hàng có lô cũ nhất; không dòng nào đủ thì dòng còn hàng có lô cũ nhất.
   */
  private async findPickTarget(
    scope: Record<string, unknown>,
    quantity: number,
    binChosen: boolean,
    session: ClientSession,
  ): Promise<{ _id: Types.ObjectId; quantity_on_hand: number } | null> {
    const pick = (
      filter: Record<string, unknown>,
    ): Promise<{ _id: Types.ObjectId; quantity_on_hand: number } | null> =>
      this.skuBinAssignmentModel
        .findOne(filter)
        .sort({ quantity_on_hand: -1 })
        .select('_id quantity_on_hand')
        .session(session)
        .lean<{ _id: Types.ObjectId; quantity_on_hand: number }>()
        .exec();
    const inStock = { ...scope, quantity_on_hand: { $gt: 0 } };
    if (binChosen) return pick(inStock);
    const fullId = await this.core.pickFifoAssignmentId(scope, quantity, session);
    const full = await pick({
      ...scope,
      ...(fullId ? { _id: fullId } : {}),
      quantity_on_hand: { $gte: quantity },
    });
    if (full) return full;
    const partialId = await this.core.pickFifoAssignmentId(scope, 1, session);
    return pick({ ...inStock, ...(partialId ? { _id: partialId } : {}) });
  }

  // Chức năng: Lượt lấy hàng bị hủy: cộng lại số đã quét về đúng dòng tồn, đánh dấu để không cộng 2 lần.
  /**
   * Nhập lại tồn cho MỘT lượt lấy hàng bị hủy: cộng số đã quét
   * về đúng dòng tồn (kho + sàn + shop + SKU), đánh dấu event đã nhập để không
   * nhập lại 2 lần. Chạy trong transaction của caller.
   */
  private async restockPickRound(
    group: OrderGroupDocument,
    round: number,
    session: ClientSession,
    actorId = 'system',
  ): Promise<{ units: number; skipped: number }> {
    const events = await this.pickEventModel
      .find({
        order_group_id: group._id,
        ...this.core.roundFilter(round),
        restocked_at: null,
      })
      .session(session)
      .lean();
    let units = 0;
    let skipped = 0;
    // Gom theo kho + ô + SKU: trả về ĐÚNG ô đã trừ (K3); event cũ không có ô thì
    // trả vào dòng tồn đầu tiên khớp phạm vi.
    const perLine = new Map<
      string,
      {
        warehouse: Types.ObjectId;
        bin: Types.ObjectId | null;
        sku: string;
        qty: number;
        ids: Types.ObjectId[];
        events: typeof events;
      }
    >();
    // Số đã lấy (ròng) theo SKU của lượt bị hủy, kể cả event cũ không lưu kho.
    const pickedBySku = new Map<string, number>();
    for (const event of events) {
      pickedBySku.set(event.seller_sku, (pickedBySku.get(event.seller_sku) ?? 0) + event.scanned_quantity);
      if (!event.warehouse_id) {
        skipped += 1;
        continue;
      }
      const bin = event.bin_location_id ?? null;
      const key = `${event.warehouse_id.toString()}|${bin?.toString() ?? '-'}|${event.seller_sku}`;
      const line = perLine.get(key) ?? {
        warehouse: event.warehouse_id,
        bin,
        sku: event.seller_sku,
        qty: 0,
        ids: [],
        events: [],
      };
      line.qty += event.scanned_quantity;
      line.ids.push(event._id);
      line.events.push(event);
      perLine.set(key, line);
    }
    // K4b (main) — SKU đã nối SKU nội bộ thì tồn nằm ở dòng gộp theo master_sku.
    const masters = await resolveMasterSkus(
      this.mappingModel,
      group.platform,
      group.shop_id,
      Array.from(pickedBySku.keys()),
    );
    // Lượt bị hủy không còn tính là "đã lấy": trả bộ đếm của giữ chỗ trong cùng
    // transaction, để reconcile (sau đó) giữ lại đủ "đặt − đã lấy" cho lượt mới.
    for (const [sku, qty] of pickedBySku) {
      if (qty <= 0) continue;
      await this.stockReservationService.unconsume(
        group._id.toString(),
        stockKeyOf(masters.get(sku), group.platform, group.shop_id, sku),
        qty,
        session,
      );
    }
    for (const line of perLine.values()) {
      // Event điều chỉnh âm (món hỏng/đã trả kệ lúc đóng) có thể làm
      // dòng ròng về 0 — không còn gì để nhập lại, chỉ đánh dấu đã xử lý.
      if (line.qty <= 0) {
        await this.pickEventModel.updateMany(
          { _id: { $in: line.ids } },
          { $set: { restocked_at: new Date() } },
          { session },
        );
        continue;
      }
      const doc = await this.skuBinAssignmentModel.findOneAndUpdate(
        {
          warehouse_id: line.warehouse,
          ...stockFilterFor(
            masters.get(line.sku),
            group.platform,
            group.shop_id,
            line.sku,
          ),
          ...(line.bin ? { bin_location_id: line.bin } : {}),
        },
        { $inc: { quantity_on_hand: line.qty } },
        { returnDocument: 'after', session },
      );
      if (!doc) {
        // Dòng tồn đã bị xóa/đổi — không nuốt im lặng: coi như cần đối soát tay.
        skipped += line.ids.length;
        continue;
      }
      // Trả về ĐÚNG lô đã lấy (lô lấy sau cùng trả trước).
      const restoredLots = await this.lots.restore(
        doc,
        line.qty,
        netLotsInHand(line.events),
        doc.quantity_on_hand - line.qty,
        session,
      );
      await this.inventoryMovementModel.create(
        [
          {
            warehouse_id: doc.warehouse_id,
            assignment_id: doc._id,
            bin_location_id: doc.bin_location_id,
            platform: doc.platform,
            shop_id: doc.shop_id,
            seller_sku: doc.seller_sku,
            master_sku: doc.master_sku ?? null,
            lot_allocations: restoredLots,
            type: 'pick_cancel',
            delta: line.qty,
            quantity_before: doc.quantity_on_hand - line.qty,
            quantity_after: doc.quantity_on_hand,
            reason_code: null,
            note: `Hủy lượt lấy ${String(round)}`,
            ref_type: 'order_group',
            ref_id: group._id.toString(),
            actor_id: actorId,
            created_at: new Date(),
          },
        ],
        { session },
      );
      await this.pickEventModel.updateMany(
        { _id: { $in: line.ids } },
        { $set: { restocked_at: new Date() } },
        { session },
      );
      units += line.qty;
    }
    return { units, skipped };
  }

  // Chức năng: Nút «Bắt đầu lấy hàng»: nhóm từ Chờ lấy hàng sang Đang lấy hàng, từ đó mới quét được.
  /**
   * «Bắt đầu lấy hàng»: nhóm mới nằm ở `awaiting_packaging` (đã gán người + giữ
   * chỗ) tới khi nhân viên xác nhận; chỉ từ đó mới quét được.
   */
  async startPicking(groupId: string, actorId: string | null, expectedVersion: number): Promise<OrderGroupDocument> {
    const current = await this.core.loadGroupOrThrow(groupId);
    if (current.__v !== expectedVersion) throw this.core.versionConflict(groupId, expectedVersion);
    if (current.fulfillment_status !== GroupFulfillmentStatus.AWAITING_PACKAGING) {
      throw new AppException(
        ORD_GROUP_ERROR_CODES.INVALID_TRANSITION,
        'Chỉ bắt đầu lấy hàng được khi nhóm đang chờ xử lý.',
        HttpStatus.CONFLICT,
        { groupId, status: current.fulfillment_status },
      );
    }
    const started = await this.core.transitionFulfillmentStatus(groupId, GroupFulfillmentStatus.PICKING, expectedVersion);
    await recordActivity(this.activityLogModel, {
      category: 'picking',
      action: 'order_group.picking_started',
      summary: 'Bắt đầu lấy hàng',
      actorId,
      orderGroupId: started._id,
      entityType: 'order_group',
      entityId: started._id,
      fromStatus: GroupFulfillmentStatus.AWAITING_PACKAGING,
      toStatus: GroupFulfillmentStatus.PICKING,
    });
    return started;
  }

  // Chức năng: Nút «Hoàn tất lấy hàng»: chỉ cho sang Đã lấy xong khi mọi SKU đã quét đủ số đặt; thiếu thì báo 409 kèm danh sách.
  /**
   * "Đã lấy xong": chỉ cho `picked` khi MỌI
   * SKU đã quét đủ số đặt trong lượt hiện tại. Thiếu → 409 kèm danh sách,
   * nhân viên dùng report-missing (partial) thay vì bấm lấy xong.
   */
  async confirmPicked(
    groupId: string,
    expectedVersion: number,
    actorId: string | null = null,
  ): Promise<OrderGroupDocument> {
    const group = await this.core.loadGroupOrThrow(groupId);
    // Bấm trùng "lấy xong": bên đến sau thấy nhóm đã picked → phải là 409 version.
    if (group.__v !== expectedVersion) throw this.core.versionConflict(groupId, expectedVersion);
    if (group.fulfillment_status === GroupFulfillmentStatus.PICKING) {
      // Hỏa tốc: khách đã đồng ý nhận phần còn lại → các món thiếu không cần lấy đủ.
      const allowance = group.short_allowance?.pick_round === group.pick_round ? group.short_allowance.items : [];
      const ordered = applyShortAllowance(await this.core.getOrderedSkuQuantities(group), allowance);
      const picked = await this.core.getPickedSkuQuantities(group);
      const missing = Array.from(ordered.entries())
        .map(([sku, orderedQuantity]) => ({
          sku,
          orderedQuantity,
          pickedQuantity: picked.get(sku) ?? 0,
        }))
        .filter((row) => row.pickedQuantity < row.orderedQuantity);

      if (missing.length > 0) {
        throw new AppException(
          ORD_GROUP_ERROR_CODES.PICK_INCOMPLETE,
          `Còn ${String(missing.length)} SKU chưa quét đủ — quét tiếp hoặc dùng report-missing nếu thiếu hàng.`,
          HttpStatus.CONFLICT,
          { groupId, missing },
        );
      }
    }
    // Chỉ PICKING mới được đi qua route "lấy xong". PARTIAL_NEEDS_REVIEW → PICKED
    // là cạnh hợp lệ trong bảng transition, nhưng CHỈ dành cho decidePartial()
    // (Packaging Staff/Admin duyệt) — nếu không chặn ở đây, Warehouse Staff
    // gọi route này sẽ bỏ qua bước duyệt thiếu hàng.
    if (group.fulfillment_status !== GroupFulfillmentStatus.PICKING) {
      throw new AppException(
        ORD_GROUP_ERROR_CODES.INVALID_TRANSITION,
        `Không thể xác nhận lấy xong khi nhóm đang ở trạng thái "${group.fulfillment_status}" — thiếu hàng phải chờ Packaging Staff/Admin duyệt (decide-partial).`,
        HttpStatus.BAD_REQUEST,
        {
          groupId,
          from: group.fulfillment_status,
          to: GroupFulfillmentStatus.PICKED,
        },
      );
    }
    return this.core.transitionFulfillmentStatus(
      groupId,
      GroupFulfillmentStatus.PICKED,
      expectedVersion,
      undefined,
      actorId,
    );
  }

  // Chức năng: Quét phải đúng kho của nhóm (kho giữ chỗ); chưa quét gì thì cho đổi kho, đã quét thì báo 409.
  /**
   * Giữ chỗ tính trong kho của nhóm đơn, nên quét phải ở đúng kho đó.
   * Nhóm đơn chưa gắn kho (dữ liệu cũ) → gắn kho đang quét. Kho khác kho đã gắn:
   * lượt lấy chưa quét món nào → đổi kho + tính lại giữ chỗ; đã quét → 409, vì giữ
   * chỗ và tồn đã trừ đều nằm ở kho cũ.
   */
  private async ensurePickWarehouse(
    group: OrderGroupDocument,
    warehouseId: string,
    round: number,
  ): Promise<void> {
    if (!Types.ObjectId.isValid(warehouseId)) return;
    const wid = new Types.ObjectId(warehouseId);
    const current = group.warehouse_id ?? null;
    if (current?.equals(wid)) return;
    if (current) {
      const scanned = await this.pickEventModel.exists({
        order_group_id: group._id,
        ...this.core.roundFilter(round),
      });
      if (scanned) {
        throw new AppException(
          ORD_GROUP_ERROR_CODES.WRONG_WAREHOUSE,
          'Nhóm đơn đang lấy hàng ở kho khác (đã quét món trong lượt này) — quét tiếp ở đúng kho đó.',
          HttpStatus.CONFLICT,
          {
            groupId: group._id.toString(),
            expectedWarehouseId: current.toString(),
            warehouseId,
          },
        );
      }
    }
    const changed = await this.orderGroupModel.updateOne(
      {
        _id: group._id,
        ...this.core.roundFilter(round),
        fulfillment_status: GroupFulfillmentStatus.PICKING,
        warehouse_id: current,
        last_picked_at: group.last_picked_at ?? null,
      },
      { $set: { warehouse_id: wid } },
    );
    if (changed.matchedCount === 0) {
      throw new AppException(
        ORD_GROUP_ERROR_CODES.STATE_CONFLICT,
        'Nhóm đã thay đổi trong lúc chọn kho. Hãy tải lại rồi quét lại.',
        HttpStatus.CONFLICT,
        { groupId: group._id.toString() },
      );
    }
    group.warehouse_id = wid;
    await this.core.reconcileReservation(group._id.toString());
  }

  // Chức năng: Tìm lần quét đã xử lý theo client_event_id để trả lại kết quả cũ (chống trừ trùng khi gửi lại).
  private async findPickEventByClientId(
    clientEventId: string,
  ): Promise<{
    sku: string;
    decrementedBy: number;
    remainingStock: number;
  } | null> {
    const already = await this.pickEventModel.findOne({
      client_event_id: clientEventId,
    });
    if (!already) return null;
    return {
      sku: already.seller_sku,
      decrementedBy: already.scanned_quantity,
      remainingStock: already.remaining_stock_after,
    };
  }

  // Chức năng: Nhận biết lỗi trùng khóa MongoDB (11000).
  private isDuplicateKeyError(error: unknown): boolean {
    return (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      error.code === 11000
    );
  }

  // Chức năng: Báo thiếu hàng khi lấy: kiểm SKU và số thiếu, nhóm dừng ở Thiếu hàng — chờ quyết định, báo Store Owner + đóng gói.
  /**
   * ===================================================================
   * Report Missing Item, đúng UC-07 Alt Flow gốc.
   * Group DỪNG LẠI ở PARTIAL_NEEDS_REVIEW, KHÔNG tự
   * động đi tiếp — chờ Packaging Staff/Admin quyết định qua
   * decidePartial(). Thông báo Store Owner NGAY qua "cổng thông báo
   * chung" — đúng yêu cầu user: tất cả kênh (in-app + email).
   * ===================================================================
   */
  async reportMissing(
    groupId: string,
    reporterId: string,
    sku: string,
    missingQuantity: number,
    expectedVersion: number,
    note?: string,
    warehouseId?: string,
  ): Promise<OrderGroupDocument> {
    // Kiểm dữ liệu trước khi dừng nhóm: SKU phải thuộc nhóm, số thiếu ≤ số còn cần lấy.
    const current = await this.core.loadGroupOrThrow(groupId);
    const ordered = (await this.core.getOrderedSkuQuantities(current)).get(sku);
    if (ordered === undefined) {
      throw new AppException(
        ORD_GROUP_ERROR_CODES.MISSING_REPORT_INVALID,
        `SKU "${sku}" không thuộc nhóm đơn này — không báo thiếu được.`,
        HttpStatus.BAD_REQUEST,
        { groupId, sku },
      );
    }
    const picked = (await this.core.getPickedSkuQuantities(current, sku)).get(sku) ?? 0;
    const stillNeeded = Math.max(0, ordered - picked);
    if (missingQuantity > stillNeeded) {
      throw new AppException(
        ORD_GROUP_ERROR_CODES.MISSING_REPORT_INVALID,
        `SKU "${sku}" chỉ còn cần ${String(stillNeeded)} (đặt ${String(ordered)}, đã lấy ${String(picked)}) — không báo thiếu ${String(missingQuantity)}.`,
        HttpStatus.BAD_REQUEST,
        { groupId, sku, ordered, picked, stillNeeded, missingQuantity },
      );
    }

    const reporter = Types.ObjectId.isValid(reporterId)
      ? await this.userModel.findById(reporterId).select('name').lean()
      : null;
    const reporterName = reporter?.name ?? 'Nhân viên kho';
    const trimmedNote = note?.trim() ? note.trim().slice(0, 500) : null;
    const report = {
      sku,
      quantity: missingQuantity,
      still_needed: stillNeeded,
      ordered,
      note: trimmedNote,
      reporter_id: Types.ObjectId.isValid(reporterId) ? new Types.ObjectId(reporterId) : null,
      reporter_name: reporterName,
      warehouse_id: warehouseId && Types.ObjectId.isValid(warehouseId) ? new Types.ObjectId(warehouseId) : null,
      pick_round: current.pick_round,
      at: new Date(),
    };

    // Đổi trạng thái + lưu báo cáo + nhật ký trong CÙNG transaction.
    const session = await this.connection.startSession();
    let group: OrderGroupDocument;
    try {
      group = await session.withTransaction(async () => {
        const moved = await this.core.transitionFulfillmentStatus(
          groupId,
          GroupFulfillmentStatus.PARTIAL_NEEDS_REVIEW,
          expectedVersion,
          session,
        );
        await this.orderGroupModel.updateOne({ _id: moved._id }, { $set: { missing_report: report } }, { session });
        await recordActivity(this.activityLogModel, {
          category: 'orders',
          action: 'order_group.missing_reported',
          summary: `Báo thiếu ${sku}: thiếu ${String(missingQuantity)}/${String(stillNeeded)} còn cần — ${reporterName}${trimmedNote ? ` (${trimmedNote})` : ''}`,
          orderGroupId: moved._id,
          entityType: 'order_group',
          entityId: moved._id,
          skus: [sku],
          actorId: reporterId,
        }, session);
        moved.set('missing_report', report);
        return moved;
      });
    } finally {
      await session.endSession();
    }

    const { title, message } =
      this.notificationsService.buildMissingItemMessage({
        groupCode: groupCodeLabel(group.group_code),
        sku,
        requestedQuantity: missingQuantity,
        reportedBy: reporterName,
      });

    // Báo cả Packaging Staff — họ (hoặc Admin) là người quyết
    // decide-partial.
    for (const recipientRole of [
      UserRole.STORE_OWNER,
      UserRole.PACKAGING_STAFF,
    ]) {
      await this.notificationsService.notify({
        recipientRole,
        type: NotificationType.MISSING_ITEM,
        severity: 'critical',
        title: note ? `${title} — Ghi chú: ${note}` : title,
        message,
        relatedEntityType: 'order_group',
        relatedEntityId: groupId,
        email: {
          intro: `Nhân viên kho ghi nhận sản phẩm không đủ số lượng khi soạn hàng. Nhóm đơn đang tạm dừng, chờ xác nhận trước khi xử lý tiếp.`,
          facts: [
            ['Nhóm đơn', groupCodeLabel(group.group_code)],
            ['Mã SKU', sku],
            ['Số lượng thiếu', String(missingQuantity)],
            ['Người báo', reporterName],
            ...(note ? ([['Ghi chú', note]] as [string, string][]) : []),
          ],
          action: 'Kiểm tra tồn kho và phê duyệt phương án xử lý trong thời gian sớm nhất.',
          actionTone: 'danger',
        },
      });
    }

    this.logger.warn(
      `Report missing: group ${groupId}, SKU ${sku}, thiếu ${String(missingQuantity)} — đã thông báo Store Owner + Packaging Staff.`,
    );
    // Hỏa tốc có đơn website: hỏi khách / hủy NGAY, không chờ Packaging Staff (express-shortage.ts).
    if (group.order_priority === 'express') {
      const handled = await this.handleExpressShortage(group, sku, missingQuantity, reporterId).catch((error: unknown) => {
        this.logger.error(`Xử lý hỏa tốc thiếu hàng nhóm ${groupId} lỗi: ${error instanceof Error ? error.message : String(error)}`);
        return false;
      });
      if (handled) return this.core.loadGroupOrThrow(groupId);
    }
    return group;
  }

  // Chức năng: Hỏa tốc thiếu hàng (đơn website): đơn còn món giao được thì hỏi khách 30 phút, không còn món nào thì hủy ngay.
  /**
   * Hỏa tốc thiếu hàng (đơn website). Chia phần thiếu cho đơn mới nhất trước (giống chờ bổ sung);
   * cộng với phần khách đã đồng ý thiếu ở lần trước (cùng lượt lấy). Đơn còn món giao được → hỏi khách 30 phút;
   * đơn không còn món nào → hủy ngay (website gửi mail xin lỗi). Trả false nếu không có đơn website bị thiếu.
   */
  private async handleExpressShortage(
    group: OrderGroupDocument,
    sku: string,
    missingQuantity: number,
    actorId: string,
  ): Promise<boolean> {
    const orders = await this.orderModel
      .find({ consolidated_group_id: group._id, status: { $nin: notPackableStatuses() } })
      .sort({ created_at: 1, _id: 1 })
      .select('_id items platform origin')
      .lean();
    const missing = new Map<string, Map<string, number>>();
    const add = (orderId: string, s: string, q: number): void => {
      const per = missing.get(orderId) ?? new Map<string, number>();
      per.set(s, (per.get(s) ?? 0) + q);
      missing.set(orderId, per);
    };
    if (group.short_allowance?.pick_round === group.pick_round) {
      for (const a of group.short_allowance.items) add(a.order_id, a.sku, a.quantity);
    }
    for (const back of OrderGroupPickingService.allocateBackorder(orders, [{ sku, shortage: missingQuantity }])) {
      for (const i of back.items) add(back.orderId, i.sku, i.missing_quantity);
    }
    const toCancel: string[] = [];
    const toHold: {
      order: (typeof orders)[number];
      items: { sku: string; ordered: number; shipped: number }[];
    }[] = [];
    for (const order of orders) {
      if (order.origin === 'replacement' || !isStorefrontPlatform(order.platform)) continue;
      const miss = missing.get(String(order._id));
      if (!miss) continue;
      const ordered = new Map<string, number>();
      for (const item of order.items) {
        if (item.status === OrderStatus.CANCELED) continue;
        ordered.set(item.sku, (ordered.get(item.sku) ?? 0) + item.quantity);
      }
      const items = [...ordered].map(([s, q]) => ({ sku: s, ordered: q, shipped: Math.max(0, q - (miss.get(s) ?? 0)) }));
      if (items.every((i) => i.shipped === 0)) toCancel.push(String(order._id));
      else toHold.push({ order, items });
    }
    if (toCancel.length === 0 && toHold.length === 0) return false;

    if (toHold.length > 0) {
      const now = new Date();
      const deadline = new Date(now.getTime() + EXPRESS_CONFIRM_MINUTES * 60 * 1000);
      const shortItems = toHold.flatMap(({ order, items }) =>
        items
          .filter((i) => i.shipped < i.ordered)
          .map((i) => ({ order_id: String(order._id), sku: i.sku, quantity: i.ordered - i.shipped })),
      );
      const held = await this.orderGroupModel.findOneAndUpdate(
        { _id: group._id, fulfillment_status: GroupFulfillmentStatus.PARTIAL_NEEDS_REVIEW },
        {
          $set: {
            customer_confirmation: {
              order_ids: toHold.map((h) => h.order._id),
              requested_at: now,
              deadline_at: deadline,
              express: true,
              short_items: shortItems,
            },
          },
          $inc: { __v: 1 },
        },
        { returnDocument: 'after' },
      );
      if (!held) return false;
      for (const { order, items } of toHold) {
        await this.orderModel.updateOne(
          { _id: order._id },
          {
            $set: {
              short_shipped_amount: OrderGroupPickingService.shortAmountOf(order.items, items),
              short_ship_decision: 'pending' as const,
            },
          },
        );
        await enqueueStatusPush(this.statusOutboxModel, {
          orderGroupId: group._id,
          orderId: order._id,
          status: 'short_shipped',
          reason: EXPRESS_SHORT_REASON,
          shippedItems: items.map((i) => ({ sku: i.sku, shipped_quantity: i.shipped })),
          confirmDeadlineAt: deadline,
          discriminator: `express-round${String(group.pick_round)}-${String(now.getTime())}`,
        });
      }
      await recordActivity(this.activityLogModel, {
        category: 'picking',
        action: 'order_group.partial_awaiting_customer',
        summary: `Hỏa tốc thiếu ${sku} — hỏi khách nhận phần còn lại hay hủy, hạn ${deadline.toLocaleTimeString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit' })} (${String(toHold.length)} đơn)`,
        actorId,
        orderGroupId: group._id,
        entityType: 'order_group',
        entityId: group._id,
        skus: [sku],
      });
    }
    for (const orderId of toCancel) {
      await this.core.sellerCancelOrder(orderId, EXPRESS_QC_CANCEL_REASON, actorId).catch((error: unknown) => {
        this.logger.error(`Hủy đơn hỏa tốc ${orderId} (không còn món giao được) lỗi: ${error instanceof Error ? error.message : String(error)}`);
      });
    }
    return true;
  }

  // Chức năng: Báo hàng hỏng khi lấy (nhiều sản phẩm, kèm ảnh): bỏ món hỏng, xuất hủy, nhóm quay lại lấy món thay.
  /**
   * Báo hàng HỎNG khi lấy hàng (kho), nhiều sản phẩm một lần. Món hỏng bị bỏ hẳn (không về
   * kệ), nhóm ở / quay lại bước lấy hàng để lấy món mới thay; mỗi món hỏng tốn 2 trong kho:
   *  - `already_scanned = false` (còn trên kệ): trừ 1 xuất hủy ngay, món thay trừ khi quét (pick-item);
   *  - `already_scanned = true` (đã quét, kho đã trừ 1): bỏ khỏi số đã lấy, không cộng lại kệ.
   * Kiểm hết các món trước khi ghi; tất cả cùng một transaction, một thông báo. Nhóm đã lấy xong
   * (picked) → về picking, kế hoạch đóng gói cũ bị vô hiệu. Báo Admin + Store Owner.
   */
  async reportDamaged(
    groupId: string,
    reporterId: string,
    input: {
      items: { sku: string; quantity: number; binLocationId?: string; alreadyScanned: boolean; photoUrls: string[] }[];
      warehouseId: string;
      note?: string;
      expectedVersion: number;
    },
  ): Promise<OrderGroupDocument> {
    const { items } = input;
    const current = await this.core.loadGroupOrThrow(groupId);
    if (
      current.fulfillment_status !== GroupFulfillmentStatus.PICKING &&
      current.fulfillment_status !== GroupFulfillmentStatus.PICKED
    ) {
      throw new AppException(
        ORD_GROUP_ERROR_CODES.DAMAGE_REPORT_NOT_ALLOWED,
        'Chỉ báo hàng hỏng được khi nhóm đơn đang lấy hàng hoặc vừa lấy xong.',
        HttpStatus.CONFLICT,
        { groupId, status: current.fulfillment_status },
      );
    }
    const orderedBySku = await this.core.getOrderedSkuQuantities(current);
    const pickedBySku = await this.core.getPickedSkuQuantities(current);
    const scannedWanted = new Map<string, number>();
    for (const item of items) {
      if (!orderedBySku.has(item.sku)) {
        throw new AppException(
          ORD_GROUP_ERROR_CODES.DAMAGE_REPORT_INVALID,
          `SKU "${item.sku}" không thuộc nhóm đơn này — không báo hỏng được.`,
          HttpStatus.BAD_REQUEST,
          { groupId, sku: item.sku },
        );
      }
      if (item.alreadyScanned) {
        const total = (scannedWanted.get(item.sku) ?? 0) + item.quantity;
        scannedWanted.set(item.sku, total);
        const picked = pickedBySku.get(item.sku) ?? 0;
        if (total > picked) {
          throw new AppException(
            ORD_GROUP_ERROR_CODES.DAMAGE_REPORT_INVALID,
            `SKU "${item.sku}" mới quét ${String(picked)} — không báo hỏng ${String(total)} món đã quét.`,
            HttpStatus.BAD_REQUEST,
            { groupId, sku: item.sku, picked, quantity: total },
          );
        }
      }
    }

    const reporter = Types.ObjectId.isValid(reporterId)
      ? await this.userModel.findById(reporterId).select('name').lean()
      : null;
    const reporterName = reporter?.name ?? 'Nhân viên kho';
    const note = input.note?.trim() ? input.note.trim().slice(0, 500) : null;
    const movementNote = `Hàng hỏng khi lấy hàng${note ? `: ${note}` : ''}`;
    const wasPicked = current.fulfillment_status === GroupFulfillmentStatus.PICKED;
    const describe = (item: (typeof items)[number]): string =>
      `${item.sku} ×${String(item.quantity)} (${item.alreadyScanned ? 'đã quét' : 'còn trên kệ'})`;
    const listText = items.map(describe).join(', ');

    const session = await this.connection.startSession();
    try {
      await session.withTransaction(async () => {
        for (const item of items) {
          if (item.alreadyScanned) {
            await this.core.adjustPickedUnits(groupId, [{ sku: item.sku, quantity: item.quantity }], {
              restock: false,
              kind: 'pick_damage',
              note: movementNote,
              actorId: reporterId,
              session,
            });
          } else {
            await this.core.writeOffDamagedUnits(
              groupId,
              item.sku,
              item.quantity,
              input.warehouseId,
              item.binLocationId,
              reporterId,
              movementNote,
              session,
            );
          }
        }
        if (wasPicked) {
          await this.core.transitionFulfillmentStatus(groupId, GroupFulfillmentStatus.PICKING, input.expectedVersion, session);
        }
        // Mỗi sản phẩm hỏng một dòng sổ hoạt động: có ảnh riêng, người xem lịch sử thấy đúng ảnh của từng món.
        for (const item of items) {
          await recordActivity(
            this.activityLogModel,
            {
              category: 'orders',
              action: 'order_group.damage_reported',
              summary: `Báo hỏng ${describe(item)} — ${reporterName}${note ? ` (${note})` : ''}`,
              orderGroupId: current._id,
              entityType: 'order_group',
              entityId: current._id,
              skus: [item.sku],
              quantity: item.quantity,
              actorId: reporterId,
              photoUrls: item.photoUrls,
            },
            session,
          );
        }
      });
    } finally {
      await session.endSession();
    }

    if (wasPicked) await this.core.supersedePlansForRework(groupId);
    await this.core.reconcileReservation(groupId);

    const code = groupCodeLabel(current.group_code);
    const title = `Hàng hỏng khi lấy hàng — đơn ${code}`;
    const message = `${reporterName} báo hỏng: ${listText}. Món hỏng đã bỏ khỏi kho${wasPicked ? '; nhóm quay lại bước lấy hàng' : ''} — cần lấy món mới thay (mỗi món hỏng trừ 2 trong kho).${note ? ` Ghi chú: ${note}` : ''}`;
    for (const recipientRole of [UserRole.ADMIN, UserRole.STORE_OWNER]) {
      await this.notificationsService.notify({
        recipientRole,
        type: NotificationType.PACKING_ISSUE,
        severity: 'warning',
        title,
        message,
        relatedEntityType: 'order_group',
        relatedEntityId: groupId,
      });
    }
    this.logger.warn(`Báo hỏng: nhóm ${groupId}, ${listText} — đã thông báo Admin + Store Owner.`);
    return this.core.loadGroupOrThrow(groupId);
  }

  // Chức năng: Chia số đã lấy của từng SKU cho các đơn (đơn cũ trước) và trả về đơn nào bị thiếu món gì.
  /**
   * Chia số ĐÃ LẤY của từng SKU cho các đơn trong nhóm, đơn cũ trước. Trả về
   * đơn nào bị thiếu: `{ orderId, items: [{ sku, ordered, shipped }] }` (chỉ đơn có thiếu).
   */
  static allocateShortage(
    orders: {
      _id: unknown;
      items: { sku: string; quantity: number; status?: string }[];
    }[],
    picked: Map<string, number>,
  ): {
    orderId: string;
    items: { sku: string; ordered: number; shipped: number }[];
  }[] {
    const remaining = new Map(picked);
    const out: {
      orderId: string;
      items: { sku: string; ordered: number; shipped: number }[];
    }[] = [];
    for (const order of orders) {
      const perSku = new Map<string, { ordered: number; shipped: number }>();
      for (const item of order.items) {
        if (item.status === OrderStatus.CANCELED) continue;
        const left = remaining.get(item.sku) ?? 0;
        const shipped = Math.min(item.quantity, left);
        remaining.set(item.sku, left - shipped);
        const row = perSku.get(item.sku) ?? { ordered: 0, shipped: 0 };
        row.ordered += item.quantity;
        row.shipped += shipped;
        perSku.set(item.sku, row);
      }
      const items = [...perSku].map(([sku, r]) => ({ sku, ...r }));
      if (items.some((i) => i.shipped < i.ordered))
        out.push({ orderId: String(order._id), items });
    }
    return out;
  }

  // Chức năng: Tính tiền phần giao thiếu của 1 đơn = đơn giá × (số đặt − số giao).
  /**
   * Tiền phần giao thiếu của 1 đơn = Σ đơn giá SKU × (số đặt − số giao). Cùng
   * công thức website AURELLE dùng để tính `short_refund_amount` (đơn giá dòng × số thiếu).
   */
  static shortAmountOf(
    orderItems: { sku: string; unit_price: number; status?: string }[],
    shortItems: { sku: string; ordered: number; shipped: number }[],
  ): number {
    let amount = 0;
    for (const s of shortItems) {
      const missing = s.ordered - s.shipped;
      if (missing <= 0) continue;
      const unit = orderItems.find(
        (i) => i.sku === s.sku && i.status !== OrderStatus.CANCELED,
      )?.unit_price ?? 0;
      amount += unit * missing;
    }
    return Math.round(amount);
  }

  // Chức năng: Sau «Lấy lại» mà vẫn thiếu tồn: chia phần thiếu cho đơn mới nhất trước, đơn cũ được giữ hàng trước.
  /**
   * sau "Lấy lại": nhóm vẫn thiếu tồn (stock_shortage) → gửi `backordered` cho từng đơn
   * AURELLE có SKU đang thiếu (chia phần thiếu cho đơn MỚI nhất trước — đơn cũ được giữ hàng trước).
   */
  static allocateBackorder(
    orders: { _id: unknown; items: { sku: string; quantity: number; status?: string }[] }[],
    shortages: { sku: string; shortage: number }[],
  ): { orderId: string; items: { sku: string; missing_quantity: number }[] }[] {
    const left = new Map(shortages.filter((s) => s.shortage > 0).map((s) => [s.sku, s.shortage]));
    const out = new Map<string, Map<string, number>>();
    for (const order of [...orders].reverse()) {
      for (const item of order.items) {
        if (item.status === OrderStatus.CANCELED) continue;
        const need = left.get(item.sku) ?? 0;
        if (need <= 0) continue;
        const take = Math.min(item.quantity, need);
        left.set(item.sku, need - take);
        const perOrder = out.get(String(order._id)) ?? new Map<string, number>();
        perOrder.set(item.sku, (perOrder.get(item.sku) ?? 0) + take);
        out.set(String(order._id), perOrder);
      }
    }
    return [...out].map(([orderId, items]) => ({
      orderId,
      items: [...items].map(([sku, missing_quantity]) => ({ sku, missing_quantity })),
    }));
  }

  // Chức năng: Báo website các đơn đang chờ bổ sung hàng (backordered) khi nhóm vẫn thiếu tồn.
  private async notifyBackorder(groupId: string, round: number): Promise<number> {
    if (!this.statusOutboxModel) return 0;
    const group = await this.orderGroupModel
      .findById(groupId)
      .select('_id stock_shortage stock_shortage_items')
      .lean();
    if (!group?.stock_shortage || !group.stock_shortage_items?.length) return 0;
    const orders = await this.orderModel
      .find({ consolidated_group_id: group._id, status: { $nin: notPackableStatuses() } })
      .sort({ created_at: 1, _id: 1 })
      .select('_id items platform origin')
      .lean();
    let sent = 0;
    for (const back of OrderGroupPickingService.allocateBackorder(orders, group.stock_shortage_items)) {
      const order = orders.find((o) => String(o._id) === back.orderId);
      if (!order || order.origin === 'replacement' || !isStorefrontPlatform(order.platform)) continue;
      await enqueueStatusPush(this.statusOutboxModel, {
        orderGroupId: group._id,
        orderId: order._id,
        status: 'backordered',
        reason: 'Một số sản phẩm tạm hết — shop đang bổ sung hàng',
        missingItems: back.items,
        discriminator: `round${String(round)}`,
      });
      await recordActivity(this.activityLogModel, {
        category: 'orders',
        action: 'order.backordered',
        summary: `Báo khách chờ bổ sung hàng đơn ${String(order._id).slice(-8)}: ${back.items.map((i) => `${i.sku} thiếu ${String(i.missing_quantity)}`).join(', ')}`,
        orderGroupId: group._id,
        entityType: 'order',
        entityId: order._id,
        skus: back.items.map((i) => i.sku),
      });
      sent += 1;
    }
    return sent;
  }

  // Chức năng: Liệt kê đơn website bị thiếu nếu giao phần đã lấy.
  /** Các đơn AURELLE (không tính đơn thay thế) bị thiếu nếu giao phần đã lấy. */
  private async aurelleShortages(group: OrderGroupDocument): Promise<
    {
      order: { _id: Types.ObjectId; items: { sku: string; unit_price: number; quantity: number; status?: string }[] };
      short: { orderId: string; items: { sku: string; ordered: number; shipped: number }[] };
    }[]
  > {
    const orders = await this.orderModel
      .find({
        consolidated_group_id: group._id,
        status: { $nin: notPackableStatuses() },
      })
      .sort({ created_at: 1, _id: 1 })
      .select('_id items platform origin')
      .lean();
    const picked = await this.core.getPickedSkuQuantities(group);
    const out: Awaited<ReturnType<OrderGroupPickingService['aurelleShortages']>> = [];
    for (const short of OrderGroupPickingService.allocateShortage(orders, picked)) {
      const order = orders.find((o) => String(o._id) === short.orderId);
      if (!order || order.origin === 'replacement' || !isStorefrontPlatform(order.platform)) continue;
      out.push({ order, short });
    }
    return out;
  }

  // Chức năng: Trừ tiền phần thiếu của đơn gửi lại (kiện mất) khi giao phần có sẵn.
  /**
   * Đơn gửi lại không có trên website nên không báo gì, nhưng tiền hãng thu hộ vẫn phải bỏ món không giao.
   */
  private async deductResendShortage(group: OrderGroupDocument): Promise<void> {
    const orders = await this.orderModel
      .find({ consolidated_group_id: group._id, resend_root_order_id: { $ne: null }, status: { $nin: notPackableStatuses() } })
      .select('_id items')
      .lean();
    if (orders.length === 0) return;
    const picked = await this.core.getPickedSkuQuantities(group);
    for (const short of OrderGroupPickingService.allocateShortage(orders, picked)) {
      const order = orders.find((o) => String(o._id) === short.orderId);
      if (!order) continue;
      await this.orderModel.updateOne(
        { _id: order._id },
        { $set: { short_shipped_amount: OrderGroupPickingService.shortAmountOf(order.items, short.items) } },
      );
    }
  }

  // Chức năng: Ghi nhật ký và xếp hàng báo website giao thiếu cho từng đơn bị thiếu.
  private async enqueueShortShipments(
    group: OrderGroupDocument,
    confirmDeadline: Date | null = null,
  ): Promise<void> {
    for (const { order, short } of await this.aurelleShortages(group)) {
      await recordActivity(this.activityLogModel, {
        category: 'orders',
        action: 'order.short_shipped',
        summary: `Giao thiếu đơn ${String(order._id).slice(-8)}: ${short.items
          .filter((i) => i.shipped < i.ordered)
          .map((i) => `${i.sku} giao ${String(i.shipped)}/${String(i.ordered)}`)
          .join(', ')}`,
        orderGroupId: group._id,
        entityType: 'order',
        entityId: order._id,
        skus: short.items.map((i) => i.sku),
      });
      // ghi tiền phần thiếu lên đơn: tiền hãng thu hộ (COD) = tổng − phần thiếu
      // (shipping/utils/cod.util.ts). Đặt tuyệt đối → chạy lại không trừ 2 lần.
      await this.orderModel.updateOne(
        { _id: order._id },
        {
          $set: {
            short_shipped_amount: OrderGroupPickingService.shortAmountOf(order.items, short.items),
            // Chờ khách trả lời trên website; lượt đồng bộ đơn sau sẽ ghi đè bằng giá trị website.
            ...(confirmDeadline ? { short_ship_decision: 'pending' as const } : {}),
          },
        },
      );
      if (!this.statusOutboxModel) continue;
      await enqueueStatusPush(this.statusOutboxModel, {
        orderGroupId: group._id,
        orderId: order._id,
        status: 'short_shipped',
        reason: 'Kho không đủ hàng — giao phần có sẵn',
        shippedItems: short.items.map((i) => ({
          sku: i.sku,
          shipped_quantity: i.shipped,
        })),
        confirmDeadlineAt: confirmDeadline,
        discriminator: `round${String(group.pick_round)}`,
      });
    }
  }

  // Chức năng: «Giao phần có sẵn» khi có đơn website thiếu: giữ nhóm chờ khách đồng ý / hủy trong 24 giờ.
  /**
   * "Giao phần có sẵn" khi nhóm có đơn AURELLE bị thiếu: nhóm VẪN ở partial_needs_review,
   * ghi `customer_confirmation` (hạn 24 giờ), báo website giao thiếu kèm hạn → khách bấm Đồng ý / Hủy.
   */
  private async holdForCustomerConfirmation(
    group: OrderGroupDocument,
    orderIds: Types.ObjectId[],
    expectedVersion: number,
    actorId: string | null,
  ): Promise<OrderGroupDocument> {
    const now = new Date();
    const deadline = new Date(now.getTime() + CUSTOMER_CONFIRM_HOURS * 60 * 60 * 1000);
    const held = await this.orderGroupModel.findOneAndUpdate(
      { _id: group._id, __v: expectedVersion, fulfillment_status: GroupFulfillmentStatus.PARTIAL_NEEDS_REVIEW },
      { $set: { customer_confirmation: { order_ids: orderIds, requested_at: now, deadline_at: deadline } }, $inc: { __v: 1 } },
      { returnDocument: 'after' },
    );
    if (!held) throw this.core.versionConflict(group._id.toString(), expectedVersion);
    await recordActivity(this.activityLogModel, {
      category: 'picking',
      action: 'order_group.partial_awaiting_customer',
      summary: `Thiếu hàng — chọn GIAO PHẦN CÓ SẴN, chờ khách xác nhận trên website tới ${deadline.toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })} (${String(orderIds.length)} đơn website)`,
      actorId,
      orderGroupId: held._id,
      entityType: 'order_group',
      entityId: held._id,
    });
    await this.enqueueShortShipments(held, deadline).catch((error: unknown) => {
      this.logger.error(
        `Báo giao thiếu (chờ khách xác nhận) cho nhóm ${held._id.toString()} thất bại: ${error instanceof Error ? error.message : String(error)}`,
      );
    });
    return held;
  }

  // Chức năng: Nhân viên lấy hàng tự xử lý thiếu hàng khi đã có hàng bổ sung: nhóm quay lại Đang lấy hàng, giữ số đã quét.
  /**
   * Packaging Staff/Admin quyết định group đang PARTIAL_NEEDS_REVIEW —
   * approve=true: tiếp tục với phần có sẵn (PICKED). approve=false:
   * hủy, quay lại AWAITING_PACKAGING làm lại từ đầu.
   */
  /**
   * Nhân viên lấy hàng tự xử lý sự cố THIẾU HÀNG khi đã có hàng để lấy bổ sung: đưa nhóm từ "thiếu hàng —
   * chờ quyết định" về lại "đang lấy hàng" (giữ nguyên lượt lấy và số đã quét). Phần lấy bổ sung đi qua
   * pick-item như mọi lần quét nên TRỪ THÊM tồn kho đúng ô; hết hàng thì pick-item báo không đủ tồn.
   * Không dùng khi đang chờ khách AURELLE xác nhận giao thiếu (khách quyết định trước).
   */
  async resumeAfterMissing(groupId: string, actorId: string | null, expectedVersion: number): Promise<OrderGroupDocument> {
    const current = await this.core.loadGroupOrThrow(groupId);
    if (current.__v !== expectedVersion) throw this.core.versionConflict(groupId, expectedVersion);
    if (current.fulfillment_status !== GroupFulfillmentStatus.PARTIAL_NEEDS_REVIEW) {
      throw new AppException(
        ORD_GROUP_ERROR_CODES.INVALID_TRANSITION,
        'Chỉ xử lý được khi nhóm đang ở trạng thái thiếu hàng — chờ quyết định.',
        HttpStatus.CONFLICT,
        { groupId, status: current.fulfillment_status },
      );
    }
    if (current.customer_confirmation) {
      throw new AppException(
        ORD_GROUP_ERROR_CODES.INVALID_TRANSITION,
        'Đang chờ khách xác nhận giao thiếu — chờ khách trả lời hoặc quá hạn rồi mới lấy bổ sung được.',
        HttpStatus.CONFLICT,
        { groupId },
      );
    }
    const missing = current.missing_report?.sku ?? null;
    const resumed = await this.core.transitionFulfillmentStatus(groupId, GroupFulfillmentStatus.PICKING, expectedVersion);
    await this.orderGroupModel.updateOne({ _id: resumed._id }, { $set: { missing_report: null } });
    await recordActivity(this.activityLogModel, {
      category: 'picking',
      action: 'order_group.missing_resumed',
      summary: `Lấy bổ sung phần thiếu${missing ? ` ${missing}` : ''} — tiếp tục lấy hàng`,
      actorId,
      orderGroupId: resumed._id,
      entityType: 'order_group',
      entityId: resumed._id,
      skus: missing ? [missing] : [],
      fromStatus: GroupFulfillmentStatus.PARTIAL_NEEDS_REVIEW,
      toStatus: GroupFulfillmentStatus.PICKING,
    });
    await this.core.reconcileReservation(groupId);
    return this.core.loadGroupOrThrow(groupId);
  }

  // Chức năng: Đóng gói / Admin quyết định nhóm thiếu hàng: đồng ý = giao phần có sẵn (Đã lấy xong), từ chối = lấy lại từ đầu.
  async decidePartial(
    groupId: string,
    approve: boolean,
    expectedVersion: number,
    actorId: string | null = null,
  ): Promise<OrderGroupDocument> {
    if (approve) {
      // Có đơn AURELLE bị thiếu → CHƯA cho đóng gói: báo khách (email + website) và chờ
      // khách đồng ý / hủy tối đa 24 giờ (quá hạn = tự giao phần có sẵn). Xem resolveCustomerConfirmation.
      const current = await this.core.loadGroupOrThrow(groupId);
      if (current.__v !== expectedVersion) throw this.core.versionConflict(groupId, expectedVersion);
      if (current.customer_confirmation) {
        throw new AppException(
          ORD_GROUP_ERROR_CODES.INVALID_TRANSITION,
          `Đang chờ khách xác nhận giao thiếu (hạn ${current.customer_confirmation.deadline_at.toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}). Khách trả lời hoặc quá hạn thì nhóm tự sang đóng gói.`,
          HttpStatus.CONFLICT,
          { groupId, deadlineAt: current.customer_confirmation.deadline_at },
        );
      }
      if (current.fulfillment_status === GroupFulfillmentStatus.PARTIAL_NEEDS_REVIEW) {
        const shortages = await this.aurelleShortages(current);
        if (shortages.length > 0) return this.holdForCustomerConfirmation(current, shortages.map((s) => s.order._id), expectedVersion, actorId);
      }
      const picked = await this.core.transitionFulfillmentStatus(
        groupId,
        GroupFulfillmentStatus.PICKED,
        expectedVersion,
      );
      await recordActivity(this.activityLogModel, {
        category: 'picking',
        action: 'order_group.partial_approved',
        summary: 'Thiếu hàng — chọn GIAO PHẦN CÓ SẴN',
        actorId,
        orderGroupId: picked._id,
        entityType: 'order_group',
        entityId: picked._id,
        fromStatus: GroupFulfillmentStatus.PARTIAL_NEEDS_REVIEW,
        toStatus: GroupFulfillmentStatus.PICKED,
      });
      await this.deductResendShortage(picked);
      // Đi tiếp với phần có sẵn = giao thiếu → báo từng đơn AURELLE bị thiếu.
      await this.enqueueShortShipments(picked).catch((error: unknown) => {
        this.logger.error(
          `Báo giao thiếu cho nhóm ${groupId} thất bại: ${error instanceof Error ? error.message : String(error)}`,
        );
      });
      return picked;
    }

    // Hủy lượt lấy hiện tại → mở LƯỢT MỚI
    // (pick_round + 1) cùng lúc chuyển trạng thái, để lấy lại không bị
    // cộng dồn số đã quét của lượt cũ. Tồn kho KHÔNG tự cộng lại (roadmap
    // BE-4): hàng đã lấy ra phải được kho đối soát/restock tay.
    const group = await this.core.loadGroupOrThrow(groupId);
    // Vào thẳng PICKING (lượt mới): nhân viên phụ trách đã có từ lúc tạo
    // nhóm, không còn trạng thái treo chờ một API "bắt đầu lấy lại".
    if (
      !isValidStatusTransition(
        group.fulfillment_status,
        GroupFulfillmentStatus.PICKING,
      )
    ) {
      throw new AppException(
        ORD_GROUP_ERROR_CODES.INVALID_TRANSITION,
        `Không thể chuyển Order Group từ trạng thái "${group.fulfillment_status}" sang "${GroupFulfillmentStatus.PICKING}".`,
        HttpStatus.BAD_REQUEST,
        {
          groupId,
          from: group.fulfillment_status,
          to: GroupFulfillmentStatus.PICKING,
        },
      );
    }
    // Mở lượt mới VÀ nhập lại tồn của lượt cũ trong CÙNG transaction:
    // hàng đã lấy của lượt bị hủy được trả về kệ (theo đúng kho lúc quét), không
    // còn "mất" khỏi tồn. Event cũ chưa lưu kho thì không nhập lại được — báo log.
    const session = await this.connection.startSession();
    let restocked = { units: 0, skipped: 0 };
    let result: OrderGroupDocument;
    try {
      result = await session.withTransaction(async () => {
        const doc = await this.orderGroupModel.findOneAndUpdate(
          { _id: group._id, __v: expectedVersion },
          {
            // Lấy lại thì bỏ đề nghị giao thiếu đang chờ khách (nếu có).
            $set: { fulfillment_status: GroupFulfillmentStatus.PICKING, customer_confirmation: null },
            $inc: { __v: 1, pick_round: 1 },
          },
          { returnDocument: 'after', session },
        );
        if (!doc) {
          throw new AppException(
            ORD_GROUP_ERROR_CODES.STATE_CONFLICT,
            'Order Group đã bị thay đổi bởi thao tác khác — vui lòng tải lại dữ liệu mới nhất rồi thử lại.',
            HttpStatus.CONFLICT,
            { groupId, expectedVersion },
          );
        }
        restocked = await this.restockPickRound(
          group,
          group.pick_round,
          session,
        );
        return doc;
      });
    } finally {
      await session.endSession();
    }
    // K5 (main) — lượt mới cần giữ chỗ lại phần đã tiêu ở lượt bị hủy.
    await this.core.reconcileReservation(groupId);
    // Tồn THẬT SỰ không đủ (giữ chỗ lại vẫn thiếu) → báo khách AURELLE "đang chờ bổ
    // sung hàng"; còn hàng ở ô khác (lấy nhầm) thì không làm phiền khách.
    await this.notifyBackorder(groupId, result.pick_round).catch((error: unknown) => {
      this.logger.error(
        `Báo chờ bổ sung hàng cho nhóm ${groupId} thất bại: ${error instanceof Error ? error.message : String(error)}`,
      );
    });
    await recordActivity(this.activityLogModel, {
      actorId,
      category: 'picking',
      action: 'order_group.pick_round_restarted',
      summary: `Thiếu hàng — chọn LẤY LẠI: hủy lượt ${String(group.pick_round)}, mở lượt ${String(result.pick_round)}; nhập lại ${String(restocked.units)} sản phẩm về kệ`,
      orderGroupId: group._id,
      entityType: 'order_group',
      entityId: group._id,
      fromStatus: group.fulfillment_status,
      toStatus: GroupFulfillmentStatus.PICKING,
      quantity: restocked.units,
    });
    this.logger.warn(
      `Group ${groupId} hủy lượt lấy ${String(group.pick_round)} → lượt ${String(result.pick_round)}: đã nhập lại ${String(restocked.units)} sản phẩm vào kho` +
        (restocked.skipped > 0
          ? `; ${String(restocked.skipped)} lần quét cũ chưa lưu kho nên cần kho đối soát tay.`
          : '.'),
    );
    return result;
  }

  // Chức năng: Chi tiết 1 món trong danh sách lấy hàng của nhóm (số đặt, đã quét).
  /**
   * chi tiết 1 món hàng riêng lẻ trong group (phục
   * vụ Stepper số lượng/confirm từng item). Dùng danh sách
   * LẤY HÀNG (không bắt hồ sơ đóng gói).
   */
  async getPickableItemDetail(
    groupId: string,
    sku: string,
  ): Promise<PickableItem> {
    const { items } = await this.core.getPickableItemsForGroup(groupId);
    const item = items.find((i) => i.sku === sku);
    if (!item) {
      throw new AppException(
        ORD_GROUP_ERROR_CODES.ITEM_NOT_IN_GROUP,
        `SKU "${sku}" không thuộc Order Group "${groupId}".`,
        HttpStatus.NOT_FOUND,
        { groupId, sku },
      );
    }
    return item;
  }
}
