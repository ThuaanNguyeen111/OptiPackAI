import { HttpStatus, Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { RedisCacheService } from '../../common/redis/redis-cache.service';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Order, OrderDocument } from './schemas/order.schema';
import { OrderStatus, UNFULFILLED_ORDER_STATUSES } from './enums/order-status.enum';
import { notPackableStatuses, orderSyncPolicy } from './order-sync-policy';
import { computeConsolidationKeyFor, expressConsolidationKey } from './utils/consolidation-key.util';
import { computeRuleKeys, ruleIdOfKey } from './utils/consolidation-rule.util';
import { mapLazadaOrder, type MappedOrderFields } from './mappers/lazada-order.mapper';
import { MarketplaceIntegrationService } from '../marketplace-integration';
import {
  MARKETPLACE_ADAPTERS,
  MarketplaceAdapter,
} from '../marketplace-integration/interfaces/marketplace-adapter.interface';
import {
  extractAdministrativeAreas,
  isMaskedValue,
} from './utils/vn-administrative-area.util';
import { isStorefrontPlatform, MarketplacePlatform, PLATFORM_LABELS, STOREFRONT_PLATFORMS } from '../marketplace-integration/enums/platform.enum';
import { AppException } from '../../common/exceptions/app-exception';
import { ORD_ERROR_CODES } from './orders.errors';
import { NotificationsService } from '../notifications/notifications.service';
import { NotificationType } from '../notifications/enums/notification-type.enum';
import { UserRole } from '../../common/enums/user-role.enum';
import { OrderGroupsService } from '../order-groups/order-groups.service';
import { describeError } from '../../common/utils/log-error.util';
import { isAxiosError } from 'axios';
import { buildOrderSearchFilter } from './utils/order-search.util';

// Lần sync ĐẦU TIÊN của 1 shop (last_polled_at = null) — kéo lịch sử tối đa N
// ngày trước. N do Admin cấu hình (order_sync_settings, mặc định 30).
const DAY_MS = 24 * 60 * 60 * 1000;
// GetOrders trả tối đa 100 đơn/lần; lặp offset theo trang để shop có > 100 đơn
// thay đổi giữa 2 lượt không bị sót. Chặn trên 50 trang/lượt; phần còn lại lượt sau lấy tiếp.
const SYNC_PAGE_SIZE = 100;
const SYNC_MAX_PAGES = 50;
/** Đơn lỗi liên tục ở bấy nhiêu lượt đồng bộ thì báo ADMIN và thôi giữ mốc chờ đơn đó. */
export const SYNC_FAILURE_ALERT_AFTER = 5;

export interface SyncResult {
  fetched: number;
  upserted: number;
  newlyConsolidated: number;
  /** shop đang có lượt đồng bộ khác: lượt này được xếp chạy ngay sau lượt đó. */
  queued?: boolean;
}

/** Giữ khoá đồng bộ 1 shop tối đa chừng này (lượt dài hơn thì khoá tự hết hạn). */
const SYNC_LOCK_TTL_MS = 5 * 60 * 1000;
/** Đang có lượt chạy mà có yêu cầu mới → chạy thêm tối đa chừng này lượt rồi thôi (cron sẽ bắt phần còn lại). */
const SYNC_MAX_RERUNS = 3;

export interface ListOrdersFilter {
  shopId?: string;
  status?: OrderStatus;
  /** Chỉ đơn chờ xác nhận hủy; bỏ đơn mẫu để khớp số ở Tổng quan. */
  needCancelConfirm?: boolean;
  consolidatedGroupId?: string; // xem giải thích ở listOrders() — bổ sung để FE xem được "các đơn trong 1 gói hàng"
  before?: Date; // cursor phân trang — xem giải thích ở listOrders()
  q?: string;
  /** id nhóm có mã chứa chuỗi gõ (controller tra), để tìm theo mã nhóm. */
  searchGroupIds?: Types.ObjectId[];
  limit: number;
  /** Lọc theo bước xử lý trong kho (xem progressFilter ở OrdersController). */
  progress?: { groupIds: Types.ObjectId[]; includeUngrouped: boolean; marketplaceStatus: OrderStatus | null };
}

/**
 * Trạng thái SÀN được hiện thay cho bước kho ở cột Trạng thái (khớp `MARKETPLACE_OVERRIDES` trong
 * fe/src/lib/fulfillment-progress.ts): đơn sàn đã hủy / hoàn / thất lạc… không lọc theo bước kho.
 */
export const MARKETPLACE_OVERRIDE_STATUSES: OrderStatus[] = [
  OrderStatus.UNPAID,
  OrderStatus.CANCELED,
  OrderStatus.RETURNED,
  OrderStatus.FAILED,
  OrderStatus.LOST,
  OrderStatus.LOST_BY_3PL,
  OrderStatus.DAMAGED_BY_3PL,
  OrderStatus.FAILED_DELIVERY,
  OrderStatus.SHIPPED_BACK,
  OrderStatus.SHIPPED_BACK_SUCCESS,
  OrderStatus.SHIPPED_BACK_FAILED,
  OrderStatus.PACKAGE_SCRAPPED,
];

/** Kết quả bổ sung Tỉnh/Quận/Phường cho đơn cũ. */
export interface RecipientAreaBackfillSample {
  platformOrderId: string;
  statuses: string;
  address1Tail: string | null; // 2 đoạn cuối của address1, chữ số đã thay bằng #
  address3: string | null;
  address4: string | null;
  address5: string | null;
  city: string | null;
  provinceName: string | null;
  districtName: string | null;
  wardName: string | null;
}

export interface RecipientAreaBackfillResult {
  fetched: number; // số đơn Lazada trả về trong khoảng thời gian
  matched: number; // số đơn có trong DB được ghi (0 khi dryRun)
  missingWard: number; // đơn không tách được phường — sẽ phải chọn tay ở bước GHN
  missingProvince: number; // đơn không tách được tỉnh
  maskedAddress: number; // đơn có address3/4/5 bị sàn che (dấu *)
  canceledOrders: number; // đơn mà mọi item đều đã huỷ
  samples: RecipientAreaBackfillSample[]; // tối đa 5 đơn chưa huỷ + 2 đơn huỷ, KHÔNG chứa tên/SĐT/số nhà
}

const BACKFILL_PAGE_SIZE = 100; // Lazada GetOrders tối đa 100/lần

@Injectable()
export class OrdersService {
  private readonly logger = new Logger(OrdersService.name);

  constructor(
    @InjectModel(Order.name) private readonly orderModel: Model<OrderDocument>,
    private readonly marketplaceIntegrationService: MarketplaceIntegrationService,
    // Tra adapter qua registry theo `platform` — thêm sàn mới (đã tương thích Lazada,
    // implement getOrders/getOrderItems trên MarketplaceAdapter) KHÔNG
    // cần sửa gì trong service này nữa.
    @Inject(MARKETPLACE_ADAPTERS)
    private readonly adapters: Partial<Record<MarketplacePlatform, MarketplaceAdapter>>,
    private readonly notificationsService: NotificationsService,
    // Tạo group NGAY sau sync,
    // xem tryConsolidate() call site bên dưới. Không circular: đã kiểm
    // tra trước — OrderGroupsModule chủ động KHÔNG import OrdersModule
    // (comment sẵn trong order-groups.module.ts dự đoán đúng việc này).
    private readonly orderGroupsService: OrderGroupsService,
    // Khoá theo shop cho syncShopOrders. @Optional: spec cũ không truyền.
    @Optional() private readonly redis?: RedisCacheService,
  ) {}

  // Chức năng: Đồng bộ đơn của 1 shop (Lazada, website): khóa Redis để mỗi shop chỉ 1 lượt chạy cùng lúc.
  /**
   * ===================================================================
   * ĐỒNG BỘ ĐƠN — TƯƠNG ỨNG "Mainflow 1" (bản polling). Dùng CHUNG cho
   * mọi sàn tương thích Lazada (Lazada thật + AURELLE — xem
   * AURELLE_MARKETPLACE_DESIGN.md Mục 9.3 #5).
   * ===================================================================
   * Nhận `platform` — tra adapter qua registry
   * (MARKETPLACE_ADAPTERS), sàn nào CHƯA implement getOrders/getOrderItems
   * (VD TikTok/Tiki hiện tại) sẽ nhận lỗi rõ ràng ORD_UNSUPPORTED_PLATFORM
   * thay vì lỗi runtime khó hiểu.
   *
   * Gọi tay qua orders.controller.ts (demo) — hoặc từ @Cron() (xem
   * lazada-order-sync.scheduler.ts, quét mọi platform tương thích), KHÔNG
   * cần sửa gì bên trong hàm này khi thêm sàn mới.
   */
  async syncShopOrders(
    platform: MarketplacePlatform,
    shopId: string,
  ): Promise<SyncResult> {
    // webhook và cron cùng ingest 1 shop → 2 đơn cùng người mua gộp chéo / sinh nhóm rỗng.
    // Khoá theo shop: ai đến sau thì bật cờ "chạy lại" rồi trả về; người đang giữ khoá chạy thêm 1 lượt
    // sau khi xong (lượt thêm bắt đầu SAU yêu cầu nên chắc chắn kéo được đơn mới). Redis lỗi → chạy không khoá.
    if (!this.redis) return this.runShopSync(platform, shopId);
    const lockKey = `lock:order-sync:${platform}:${shopId}`;
    const rerunKey = `rerun:order-sync:${platform}:${shopId}`;
    let token: string | null;
    try {
      token = await this.redis.acquireLock(lockKey, SYNC_LOCK_TTL_MS);
      if (!token) {
        await this.redis.setFlag(rerunKey, Math.ceil(SYNC_LOCK_TTL_MS / 1000));
        return { fetched: 0, upserted: 0, newlyConsolidated: 0, queued: true };
      }
    } catch (error: unknown) {
      this.logger.warn(`Không lấy được khoá đồng bộ shop ${shopId} (Redis) — chạy không khoá: ${describeError(error)}`);
      return this.runShopSync(platform, shopId);
    }
    const total: SyncResult = { fetched: 0, upserted: 0, newlyConsolidated: 0 };
    for (let run = 0; token && run <= SYNC_MAX_RERUNS; run += 1) {
      try {
        const r = await this.runShopSync(platform, shopId);
        total.fetched += r.fetched;
        total.upserted += r.upserted;
        total.newlyConsolidated += r.newlyConsolidated;
      } finally {
        await this.redis.releaseLock(lockKey, token).catch((error: unknown) => {
          this.logger.warn(`Nhả khoá đồng bộ shop ${shopId} lỗi (tự hết hạn): ${describeError(error)}`);
        });
      }
      // Nhả khoá TRƯỚC rồi mới xem cờ: tránh mất yêu cầu đến đúng lúc giữa "xem cờ" và "nhả khoá".
      if (!(await this.redis.takeFlag(rerunKey).catch(() => false))) break;
      token = await this.redis.acquireLock(lockKey, SYNC_LOCK_TTL_MS).catch(() => null);
    }
    return total;
  }

  // Chức năng: Lượt đồng bộ thật: gọi API sàn lấy đơn đổi từ mốc lần trước (theo trang), chuẩn hóa rồi xử lý từng đơn.
  private async runShopSync(
    platform: MarketplacePlatform,
    shopId: string,
  ): Promise<SyncResult> {
    const adapter = this.adapters[platform];
    // Gọi qua `adapter.getOrders(...)`/`adapter.getOrderItems(...)` TRỰC
    // TIẾP ở dưới (không tách riêng thành biến cục bộ) — tách method khỏi
    // object gốc bị ESLint `unbound-method` cảnh báo (rủi ro mất đúng
    // `this` khi tách rời). `adapter` là `const` nên TypeScript vẫn thu
    // hẹp kiểu đúng cho các field optional sau guard bên dưới.
    if (!adapter?.getOrders || !adapter.getOrderItems) {
      throw new AppException(
        ORD_ERROR_CODES.UNSUPPORTED_PLATFORM,
        `Sàn ${PLATFORM_LABELS[platform]} chưa hỗ trợ đồng bộ đơn hàng (adapter chưa implement getOrders/getOrderItems).`,
        HttpStatus.NOT_IMPLEMENTED,
        { platform },
      );
    }

    const shopDoc = await this.marketplaceIntegrationService.getConnectedShop(
      shopId,
      platform,
    );
    const accessToken =
      await this.marketplaceIntegrationService.getValidAccessToken(
        shopId,
        platform,
      );

    const policy = orderSyncPolicy();
    const updatedAfter =
      shopDoc.last_polled_at ?? new Date(Date.now() - policy.sync.firstSyncLookbackDays * DAY_MS);
    let syncStartedAt = new Date();

    const rawOrders: Awaited<ReturnType<typeof adapter.getOrders>> = [];
    try {
      for (let page = 0; page < SYNC_MAX_PAGES; page += 1) {
        const batch = await adapter.getOrders(accessToken, { updatedAfter, offset: page * SYNC_PAGE_SIZE, limit: SYNC_PAGE_SIZE });
        rawOrders.push(...batch);
        if (batch.length < SYNC_PAGE_SIZE) break;
        if (page === SYNC_MAX_PAGES - 1) {
          // Còn đơn chưa lấy hết: KHÔNG tiến last_polled_at quá mốc cũ để lượt sau lấy tiếp.
          syncStartedAt = updatedAfter;
          this.logger.warn(`Sync ${platform} shop ${shopId}: quá ${String(SYNC_MAX_PAGES * SYNC_PAGE_SIZE)} đơn trong 1 lượt — lượt sau lấy tiếp.`);
        }
      }
    } catch (error) {
      this.logger.error(`Sync đơn ${platform} thất bại cho shop ${shopId} (bước GetOrders): ${describeError(error)}`);
      throw new AppException(
        ORD_ERROR_CODES.SYNC_FAILED,
        `Không lấy được danh sách đơn từ ${PLATFORM_LABELS[platform]} cho shop ${shopId} — vui lòng thử lại.`,
        HttpStatus.BAD_GATEWAY,
        { shopId, platform },
      );
    }

    let upserted = 0;
    let newlyConsolidated = 0;
    // Đơn lỗi lượt này + mốc sớm nhất phải giữ lại để lượt sau kéo lại đơn đó.
    const previousFailures = new Map((shopDoc.sync_failures ?? []).map((f) => [f.order_id, f.count]));
    const syncFailures: { order_id: string; count: number; last_error: string }[] = [];
    let holdBefore: Date | null = null;

    // Tuần tự (KHÔNG Promise.all) — mỗi đơn cần thêm 1 lần gọi
    // GetOrderItems riêng, chạy tuần tự để không dồn dập request lên
    // sàn trong 1 khoảnh khắc (API Call Limit của Lazada là 10.000/ngày —
    // đủ dư cho quy mô hiện tại, nhưng tuần tự vẫn là lựa chọn AN TOÀN
    // mặc định khi chưa đo tải thật; chuyển sang xử lý theo lô nhỏ [vd
    // Promise.all từng nhóm 5] chỉ khi đã xác nhận cần tăng thông lượng).
    for (const rawOrder of rawOrders) {
      try {
        const rawItems = await adapter.getOrderItems(accessToken, rawOrder.order_id);
        const mapped = mapLazadaOrder(rawOrder, rawItems, platform);
        const { consolidated } = await this.ingestMappedOrder(platform, shopId, shopDoc._id, mapped, (orderId, partnerRef) =>
          adapter.acknowledgeOrder?.(accessToken, orderId, partnerRef),
        );
        upserted += 1;
        if (consolidated) newlyConsolidated += 1;
      } catch (error) {
        // 1 đơn lỗi (vd field lạ chưa map được) KHÔNG được làm hỏng cả
        // batch — log lại order_id cụ thể, tiếp tục xử lý đơn tiếp theo.
        this.logger.error(
          `Xử lý đơn ${platform} order_id=${String(rawOrder.order_id)} thất bại, bỏ qua đơn này, tiếp tục các đơn còn lại: ${describeError(error)}`,
          error instanceof Error && !isAxiosError(error) ? error.stack : undefined,
        );
        const id = String(rawOrder.order_id);
        const reason = describeError(error).slice(0, 500);
        const count = (previousFailures.get(id) ?? 0) + 1;
        syncFailures.push({ order_id: id, count, last_error: reason });
        if (count < SYNC_FAILURE_ALERT_AFTER) {
          // Không đọc được giờ sửa của đơn → giữ nguyên mốc cũ (an toàn: lượt sau kéo lại cả lô).
          const at = new Date(rawOrder.updated_at);
          const hold = Number.isNaN(at.getTime()) ? updatedAfter : at;
          if (!holdBefore || hold < holdBefore) holdBefore = hold;
        } else if (count === SYNC_FAILURE_ALERT_AFTER) {
          await this.alertSyncFailure(platform, shopId, id, reason);
        }
      }
    }

    // Có đơn lỗi tạm thời → mốc chỉ tiến tới ngay trước đơn lỗi sớm nhất (lượt sau
    // lấy `updated_at > mốc` nên kéo lại được đơn đó); không có → tiến như cũ.
    const polledAt = holdBefore
      ? new Date(Math.max(updatedAfter.getTime(), Math.min(syncStartedAt.getTime(), holdBefore.getTime() - 1000)))
      : syncStartedAt;
    await this.marketplaceIntegrationService.markShopPolled(shopDoc._id, polledAt, syncFailures);

    this.logger.log(
      `Sync ${platform} shop ${shopId}: lấy ${String(rawOrders.length)} đơn, upsert ${String(upserted)}, gộp mới ${String(newlyConsolidated)}.`,
    );

    return { fetched: rawOrders.length, upserted, newlyConsolidated };
  }

  // Chức năng: Báo Admin khi 1 đơn đồng bộ lỗi liên tục.
  /** Báo ADMIN 1 đơn đồng bộ lỗi liên tục; lỗi gửi thông báo không làm hỏng lượt sync. */
  private async alertSyncFailure(platform: MarketplacePlatform, shopId: string, platformOrderId: string, reason: string): Promise<void> {
    try {
      await this.notificationsService.notify({
        recipientRole: UserRole.ADMIN,
        type: NotificationType.SYNC_FAILED,
        severity: 'warning',
        title: `Đơn ${PLATFORM_LABELS[platform]} không đồng bộ được`,
        // Không gắn relatedEntity: đơn chưa từng vào DB nên không có id để mở.
        message: `Đơn ${platformOrderId} không đồng bộ được: ${reason} (shop ${shopId}, lỗi ${String(SYNC_FAILURE_ALERT_AFTER)} lượt liên tiếp).`,
      });
    } catch (error) {
      this.logger.error(`Không gửi được thông báo đơn ${platformOrderId} đồng bộ lỗi: ${describeError(error)}`);
    }
  }

  // Chức năng: Xử lý 1 đơn đã chuẩn hóa: tính khóa gom, lưu (upsert), gom vào nhóm, tạo nhóm đơn, tự hủy nhóm nếu đơn hết xử lý được.
  /**
   * Xử lý 1 đơn ĐÃ chuẩn hóa (MappedOrderFields): tính khoá gom, lưu (upsert), báo sàn
   * đã nhận (nếu có), báo cần xác nhận hủy, gom nhóm, tạo nhóm đơn, tự hủy nhóm nếu đơn không còn
   * đóng gói được. Tách khỏi `syncShopOrders()` để sàn KHÔNG cùng vỏ
   * Lazada (Tiki — `TikiOrderSyncService`) dùng CHUNG đúng 1 luồng, không chép lại.
   */
  async ingestMappedOrder(
    platform: MarketplacePlatform,
    shopId: string,
    shopMongoId: Types.ObjectId,
    mapped: MappedOrderFields,
    acknowledge?: (platformOrderId: string, partnerReference: string) => Promise<void> | undefined,
  ): Promise<{ order: OrderDocument; consolidated: boolean }> {
    const policy = orderSyncPolicy();
    // Khoá gom theo trường Admin chọn (mặc định trùng công thức cũ).
    // SĐT bị sàn che (VD "8**5") → không tự gom (khoá riêng của đơn).
    mapped.consolidation_key = computeConsolidationKeyFor(
      platform,
      mapped.recipient,
      policy.consolidation.keyFields,
      `${shopId}:${mapped.platform_order_id}`,
    );
    // Đơn giao hỏa tốc (AURELLE) không gộp với đơn nào: nhóm riêng, giao qua Ahamove.
    if (mapped.delivery_option === 'express') {
      mapped.consolidation_key = expressConsolidationKey(platform, `${shopId}:${mapped.platform_order_id}`);
    }
    // Khoá theo quy tắc gộp bổ sung (rỗng khi chưa có quy tắc / đơn hỏa tốc / bị che).
    const consolidationKeys = computeRuleKeys(
      { platform, platform_order_id: mapped.platform_order_id, delivery_option: mapped.delivery_option, recipient: mapped.recipient },
      policy.consolidation.rules,
    );

    // Đọc trạng thái need_cancel_confirm TRƯỚC KHI update — để chỉ
    // bắn Notification đúng 1 LẦN lúc chuyển từ false -> true, không
    // spam lại mỗi 10 phút trong lúc đơn vẫn đang chờ seller phản hồi
    // (cron chạy liên tục, nếu không check sẽ tạo Notification mới
    // mỗi lần sync trong khi bản chất là CÙNG 1 sự kiện chưa xử lý).
    const previous = await this.orderModel
      .findOne({
        platform,
        shop_id: shopId,
        platform_order_id: mapped.platform_order_id,
      })
      .select('need_cancel_confirm raw_statuses')
      .lean();
    // Người bán đã hủy trong OptiPack (sellerCancelOrder) mà website chưa kịp
    // nhận ghi ngược → lượt sync không được "hồi sinh" đơn về pending.
    if (previous?.raw_statuses.includes('seller_canceled')) {
      mapped.status = OrderStatus.CANCELED;
      mapped.raw_statuses = [...new Set([...mapped.raw_statuses, 'seller_canceled'])];
      mapped.items = mapped.items.map((item) => ({ ...item, status: OrderStatus.CANCELED }));
    }

    const orderDoc = await this.orderModel.findOneAndUpdate(
      {
        platform,
        shop_id: shopId,
        platform_order_id: mapped.platform_order_id,
      },
      {
        $set: {
          ...mapped,
          consolidation_keys: consolidationKeys,
          platform,
          shop_id: shopId,
          marketplace_shop: shopMongoId,
        },
        $setOnInsert: {
          is_consolidated: false,
          consolidated_group_id: null,
          is_active: true,
        },
      },
      { upsert: true, new: true },
    );


    // Mục 7.6 AURELLE_MARKETPLACE_DESIGN.md — báo sàn đã lưu đơn
    // thành công, sàn chuyển occupied_quantity sang cho OptiPack.
    // Lazada không implement acknowledgeOrder (seller tự giao hàng,
    // không ghi ngược Lazada — quyết định đã chốt) → `?.()` no-op.
    // Best-effort — lỗi ghi ngược KHÔNG được làm hỏng cả lượt sync.
    try {
      await acknowledge?.(mapped.platform_order_id, orderDoc._id.toString());
    } catch (ackError) {
      this.logger.warn(
        `Acknowledge đơn ${mapped.platform_order_id} (${platform}) thất bại — không chặn sync.`,
        ackError,
      );
    }

    // Chỉ bắn khi CHUYỂN từ chưa cần xác nhận -> cần xác nhận (xem
    // giải thích đọc `previous` ở trên) — báo cả Store Owner lẫn
    // Admin, mức `critical` vì có hạn chót cứng (cancel_trigger_time),
    // bỏ lỡ sẽ bị Lazada TỰ ĐỘNG hủy đơn, hậu quả không đảo ngược được.
    if (mapped.need_cancel_confirm && !previous?.need_cancel_confirm) {
      const deadlineText = mapped.cancel_trigger_time
        ? mapped.cancel_trigger_time.toLocaleString('vi-VN')
        : 'không xác định';
      const title = `Đơn hàng #${mapped.platform_order_number ?? mapped.platform_order_id} cần xác nhận hủy`;
      // Chỉ Lazada thật ghi nhận field này (AURELLE giữ field để đúng
      // hình dạng API — Mục 5.2 AURELLE_MARKETPLACE_DESIGN.md — nhưng
      // không có luồng hủy nào bật need_cancel_confirm=true) — nhắc
      // đúng nơi seller cần vào theo từng sàn.
      const sellerCenterHint =
        platform === MarketplacePlatform.LAZADA
          ? 'trên Lazada Seller Center'
          : `trên ${PLATFORM_LABELS[platform]}`;
      const message = `Khách hàng yêu cầu hủy đơn #${mapped.platform_order_number ?? mapped.platform_order_id}. Vui lòng phản hồi ${sellerCenterHint} trước ${deadlineText} — nếu không, đơn sẽ TỰ ĐỘNG bị hủy.`;
      const orderNo = `#${mapped.platform_order_number ?? mapped.platform_order_id}`;
      const email = {
        intro: `Khách hàng yêu cầu hủy đơn ${orderNo}. Nếu không phản hồi trước hạn, đơn sẽ tự động bị hủy.`,
        facts: [['Mã đơn', orderNo], ['Sàn', PLATFORM_LABELS[platform]], ['Hạn phản hồi', deadlineText]] as [string, string][],
        action: `Phản hồi yêu cầu hủy ${sellerCenterHint} trước ${deadlineText}.`,
        actionTone: 'danger' as const,
      };

      await this.notificationsService.notify({
        recipientRole: UserRole.STORE_OWNER,
        type: NotificationType.CANCEL_CONFIRMATION_REQUIRED,
        severity: 'critical',
        title,
        message,
        relatedEntityType: 'order',
        relatedEntityId: String(orderDoc._id),
        email,
      });
      await this.notificationsService.notify({
        recipientRole: UserRole.ADMIN,
        type: NotificationType.CANCEL_CONFIRMATION_REQUIRED,
        severity: 'critical',
        title,
        message,
        relatedEntityType: 'order',
        relatedEntityId: String(orderDoc._id),
        email,
      });
    }

    const wasConsolidated = await this.tryConsolidate(orderDoc);

    // Tạo OrderGroup THẬT
    // NGAY trong vòng sync, không đợi cron backfill (tối đa 15 phút
    // sau) — Warehouse/Packaging "không thấy đơn" ngay sau khi sync
    // xong, phải đợi tới lần backfill kế tiếp mới có group để làm
    // việc. Reload document TRƯỚC KHI gọi — tryConsolidate() ở trên
    // dùng updateOne() (không phải orderDoc.save()), nên biến
    // `orderDoc` trong bộ nhớ CHƯA có consolidated_group_id mới nhất.
    try {
      const freshOrder = await this.orderModel.findById(orderDoc._id);
      if (freshOrder) {
        const group =
          await this.orderGroupsService.getOrCreateGroupForOrder(freshOrder);
        // Nếu đơn vừa sync rơi vào 1 trạng
        // thái không còn fulfill được (khách hủy qua webhook, sự cố
        // logistics...), kiểm tra xem CẢ NHÓM có còn đơn nào fulfill
        // được không — hết thì tự động hủy nhóm + nhả giữ chỗ đóng gói
        // (xem order-groups.service.ts). BEST-EFFORT, dùng chung cho cả
        // cron lẫn webhook vì cả 2 đều gọi qua syncShopOrders() này.
        if (notPackableStatuses().includes(freshOrder.status)) {
          // Lỗi thì bật cờ để cron 5 phút xử lý lại nhóm.
          await this.orderGroupsService
            .handleOrderBecameUnfulfillable(group._id.toString())
            .catch(async (cancelError: unknown) => {
              this.logger.error(
                `Kiểm tra tự động hủy nhóm ${group._id.toString()} thất bại — không chặn lượt sync, cron sẽ thử lại.`,
                cancelError,
              );
              await this.orderModel.updateOne({ _id: freshOrder._id }, { $set: { group_resync_pending: true } });
            });
        }
        // Nhóm đang chờ khách AURELLE xác nhận giao thiếu: đơn vừa đồng bộ có thể mang câu
        // trả lời (đồng ý / hủy) → mở khóa đóng gói ngay, không chờ cron hết hạn.
        if (group.customer_confirmation) {
          await this.orderGroupsService
            .resolveCustomerConfirmation(group._id.toString())
            .catch((resolveError: unknown) => {
              this.logger.warn(`Xét xác nhận giao thiếu của nhóm ${group._id.toString()} lỗi — cron sẽ xét lại.`, resolveError);
            });
        }
      }
    } catch (groupError) {
      // KHÔNG fail cả lượt sync chỉ vì 1 đơn tạo group lỗi — cron
      // backfill (order-group-backfill.scheduler.ts) là lưới an
      // toàn, sẽ tự thử lại cho đơn này ở lượt kế tiếp.
      this.logger.warn(
        `Tạo OrderGroup ngay sau sync thất bại cho đơn ${orderDoc.platform_order_id} — cron backfill sẽ thử lại.`,
        groupError,
      );
    }
    return { order: orderDoc, consolidated: wasConsolidated };
  }

  // Chức năng: Đồng bộ đơn Lazada (giữ tên cũ cho route POST /orders/lazada/sync).
  /**
   * GIỮ TƯƠNG THÍCH NGƯỢC — `POST /orders/lazada/sync`
   * (orders.controller.ts) và FE đã tích hợp theo đúng tên method/route
   * này (xem INTEGRATION_GUIDE_ORDERS.md) — KHÔNG đổi route, chỉ ủy
   * quyền sang `syncShopOrders()` đã tổng quát hóa.
   */
  async syncLazadaOrders(shopId: string): Promise<SyncResult> {
    return this.syncShopOrders(MarketplacePlatform.LAZADA, shopId);
  }

  // Chức năng: Có tín hiệu webhook từ sàn → đồng bộ shop ngay, không chờ cron.
  /**
   * ===================================================================
   * sync 1 shop khi có TÍN HIỆU (webhook) thay vì chờ
   * cron. Theo AURELLE_MARKETPLACE_DESIGN.md Mục 8.1: "Payload chỉ có mã
   * đơn; OptiPack gọi /orders/get + /order/items/get để lấy chi tiết —
   * MỘT LUỒNG XỬ LÝ CHUNG với kéo định kỳ".
   * ===================================================================
   * KHÔNG có API "lấy 1 đơn theo order_id" ở tầng nghiệp vụ (Mục 7.3 chỉ
   * lọc theo cửa sổ thời gian) — nên "sync 1 đơn" ở đây nghĩa là chạy lại
   * `syncShopOrders()` NGAY (thay vì đợi cron), tận dụng đúng
   * `last_polled_at` để chỉ kéo đúng phần thay đổi gần nhất (luôn bao
   * gồm đơn vừa đổi trạng thái vì webhook luôn bắn SAU khi sàn đã cập
   * nhật `updated_at`). `orderId` chỉ dùng để LOG — không lọc được ở
   * tầng gọi API, nhưng vẫn hữu ích khi tra soát log webhook.
   */
  async syncSingleOrder(
    platform: MarketplacePlatform,
    shopId: string,
    orderId: string,
  ): Promise<SyncResult> {
    this.logger.log(
      `Webhook báo đơn ${orderId} (${platform}, shop ${shopId}) đổi trạng thái — chạy sync ngay.`,
    );
    return this.syncShopOrders(platform, shopId);
  }

  // Chức năng: Gom đơn: tìm đơn khác cùng khóa gom (cùng người nhận) trong khoảng thời gian cho phép để vào chung nhóm.
  /**
   * ===================================================================
   * BƯỚC "Matching customer's information?" TRONG Mainflow 1
   * ===================================================================
   * Tra `consolidation_key` qua PARTIAL INDEX đã khai ở order.schema.ts
   * (chỉ index đơn UNFULFILLED) — O(log n), không quét toàn bảng.
   * Trả về `true` nếu đơn NÀY vừa được gộp vào 1 nhóm (mới tạo nhóm
   * hoặc nhập vào nhóm đã có sẵn).
   */
  private async tryConsolidate(order: OrderDocument): Promise<boolean> {
    // Tiêu chí gom do Admin cấu hình (order_sync_settings).
    const { consolidation, statuses } = orderSyncPolicy();
    if (!consolidation.enabled) return false; // tắt gom: mỗi đơn một nhóm
    if (!statuses.consolidatable.includes(order.status)) {
      return false; // đơn đã fulfill xong (shipped/delivered/...) không xét gộp
    }

    // Đơn đã thuộc 1 nhóm rồi (re-sync) thì KHÔNG chuyển nhóm — tránh kéo
    // 1 đơn đang được xử lý sang nhóm khác chỉ vì lượt sync sau.
    if (order.consolidated_group_id) {
      return false;
    }

    // Cùng platform + shop: nhóm mang platform/shop_id của MỘT shop, gộp
    // đơn khác shop vào sẽ trừ tồn/tra hồ sơ SKU sai phạm vi (trừ website tự xây, xem scope).
    // Gộp theo khoá cơ bản HOẶC khoá của bất kỳ quy tắc bổ sung nào đang bật
    // (GUIDE_DOC/CONSOLIDATION_RULES_DESIGN.md mục 5.2). Mỗi nhánh $or mang giới hạn thời
    // gian riêng và dùng 1 partial index riêng (consolidation_key / consolidation_keys).
    const sinceFor = (hours: number | null): Record<string, unknown> =>
      hours !== null && order.created_at
        ? { created_at: { $gte: new Date(order.created_at.getTime() - hours * 3_600_000) } }
        : {};
    const rulesById = new Map(consolidation.rules.filter((r) => r.enabled).map((r) => [r.id, r]));
    const orBranches: Record<string, unknown>[] = [
      { consolidation_key: order.consolidation_key, ...sinceFor(consolidation.timeWindowHours) },
    ];
    for (const key of order.consolidation_keys ?? []) {
      const rule = rulesById.get(ruleIdOfKey(key));
      if (!rule) continue; // khoá của quy tắc đã tắt/xoá (chưa kịp tính lại) → bỏ qua
      orBranches.push({ consolidation_keys: key, ...sinceFor(rule.maxWindowHours ?? consolidation.timeWindowHours) });
    }

    // website tự xây (AURELLE, Chợ Phiên) tìm cả đơn của shop kia; đơn khác shop
    // chỉ nhận khi SKU nối chung SKU nội bộ (canShareGroupAcrossShops, kiểm ở vòng dưới).
    const scope = isStorefrontPlatform(order.platform)
      ? { platform: { $in: STOREFRONT_PLATFORMS } }
      : { platform: order.platform, shop_id: order.shop_id };
    const candidates = await this.orderModel
      .find({
        ...scope,
        // Giữ nguyên điều kiện của partial index (đủ 6 trạng thái) để Mongo dùng index;
        // điều kiện thứ 2 lọc theo tập con Admin chọn.
        status: { $in: UNFULFILLED_ORDER_STATUSES },
        $and: [{ status: { $in: statuses.consolidatable } }],
        $or: orBranches,
        _id: { $ne: order._id },
        is_active: true,
      })
      .sort({ created_at: 1 })
      .limit(20);

    // Chỉ nhập vào nhóm còn "mở" (chưa qua bước lấy hàng xong) — nhóm đã
    // picked/duyệt/đóng gói có danh sách đơn cố định, đơn đến muộn tự lập
    // nhóm mới thay vì chen vào phương án đã tính.
    let sibling: OrderDocument | null = null;
    for (const candidate of candidates) {
      const otherShop = candidate.platform !== order.platform || candidate.shop_id !== order.shop_id;
      if (otherShop && !(await this.orderGroupsService.canShareGroupAcrossShops(order, candidate))) continue;
      if (
        !candidate.consolidated_group_id ||
        (await this.orderGroupsService.isGroupOpenForNewOrders(
          candidate.consolidated_group_id.toString(),
        ))
      ) {
        sibling = candidate;
        break;
      }
    }

    if (!sibling) {
      return false; // không có đơn nào khác cùng người nhận đang chờ xử lý — giữ standalone
    }

    // Nhóm đã tồn tại (sibling đã từng gộp với 1 đơn khác trước đó) →
    // dùng LẠI group_id đó, không tạo nhóm mới. Chưa có → tạo mới.
    const groupId = sibling.consolidated_group_id ?? new Types.ObjectId();

    // Chỉ gán khi đơn còn chưa có nhóm (lượt khác có thể vừa gán): không ghi đè nhóm đã có.
    const own = await this.orderModel.updateOne(
      { _id: order._id, consolidated_group_id: null },
      { $set: { is_consolidated: true, consolidated_group_id: groupId } },
    );
    if (own.matchedCount === 0) return false;

    if (!sibling.consolidated_group_id) {
      await this.orderModel.updateOne(
        { _id: sibling._id, consolidated_group_id: null },
        { $set: { is_consolidated: true, consolidated_group_id: groupId } },
      );
    }

    const viaRule =
      sibling.consolidation_key === order.consolidation_key
        ? null
        : (order.consolidation_keys ?? []).find((k) => (sibling.consolidation_keys ?? []).includes(k));
    const reason = viaRule ? `quy tắc "${rulesById.get(ruleIdOfKey(viaRule))?.name ?? ruleIdOfKey(viaRule)}"` : 'consolidation_key';
    this.logger.log(
      `Gộp đơn ${order.platform_order_id} vào nhóm ${groupId.toString()} (cùng ${reason} với đơn ${sibling.platform_order_id}).`,
    );

    return true;
  }

  // Chức năng: Bổ sung tỉnh / huyện / phường cho đơn cũ đã đồng bộ trước khi có các trường này.
  /**
   * (C1 — GHN) — bổ sung province/district/ward cho đơn đã đồng bộ
   * TRƯỚC khi có 3 field này. Đọc lại địa chỉ từ Lazada GetOrders (không gọi
   * GetOrderItems — chỉ cần address_shipping), phân trang 100 đơn/lần, ghi bằng
   * bulkWrite mỗi trang (Rule DB #14). KHÔNG upsert (không tạo đơn mới), KHÔNG
   * đụng field khác của đơn. Chạy lại bao nhiêu lần cũng ra cùng kết quả.
   * dryRun = chỉ đọc + trả mẫu để đối chiếu cách tách địa chỉ với dữ liệu thật.
   */
  async backfillRecipientAreas(
    shopId: string,
    options: { lookbackDays: number; dryRun: boolean },
  ): Promise<RecipientAreaBackfillResult> {
    const adapter = this.adapters[MarketplacePlatform.LAZADA];
    if (!adapter?.getOrders) {
      throw new AppException(
        ORD_ERROR_CODES.UNSUPPORTED_PLATFORM,
        'Lazada chưa hỗ trợ đọc đơn hàng để bổ sung địa chỉ.',
        HttpStatus.NOT_IMPLEMENTED,
        { platform: MarketplacePlatform.LAZADA },
      );
    }
    const accessToken =
      await this.marketplaceIntegrationService.getValidAccessToken(
        shopId,
        MarketplacePlatform.LAZADA,
      );
    const updatedAfter = new Date(
      Date.now() - options.lookbackDays * 24 * 60 * 60 * 1000,
    );
    const result: RecipientAreaBackfillResult = {
      fetched: 0,
      matched: 0,
      missingWard: 0,
      missingProvince: 0,
      maskedAddress: 0,
      canceledOrders: 0,
      samples: [],
    };

    let activeSampleCount = 0;
    let canceledSampleCount = 0;

    for (let offset = 0; ; offset += BACKFILL_PAGE_SIZE) {
      const page = await adapter.getOrders(accessToken, {
        updatedAfter,
        offset,
        limit: BACKFILL_PAGE_SIZE,
      });
      result.fetched += page.length;

      const operations = page.map((raw) => {
        const address = raw.address_shipping;
        // Cùng thứ tự phần tử với mapLazadaOrder (address3/4/5 + city).
        const areas = extractAdministrativeAreas([
          address.address3,
          address.address4,
          address.address5,
          address.city,
        ]);
        if (areas.ward_name === null) result.missingWard += 1;
        if (areas.province_name === null) result.missingProvince += 1;
        if (
          [address.address3, address.address4, address.address5].some(
            (part) => part !== undefined && isMaskedValue(part),
          )
        ) {
          result.maskedAddress += 1;
        }
        // Mẫu: tối đa 5 đơn chưa huỷ + 2 đơn huỷ. Đơn huỷ bị Lazada che gần hết
        // địa chỉ nên không đại diện cho đơn sẽ thực sự đi giao.
        const isCanceledOnly = raw.statuses.every((st) => st === 'canceled');
        if (isCanceledOnly) result.canceledOrders += 1;
        const canTakeSample = isCanceledOnly
          ? canceledSampleCount < 2
          : activeSampleCount < 5;
        if (canTakeSample) {
          if (isCanceledOnly) canceledSampleCount += 1;
          else activeSampleCount += 1;
          result.samples.push({
            platformOrderId: String(raw.order_id),
            statuses: raw.statuses.join(','),
            address1Tail: address.address1
              ? address.address1
                  .split(',')
                  .slice(-2)
                  .join(',')
                  .replace(/[0-9]/g, '#')
                  .trim()
              : null,
            address3: address.address3 ?? null,
            address4: address.address4 ?? null,
            address5: address.address5 ?? null,
            city: address.city || null,
            provinceName: areas.province_name,
            districtName: areas.district_name,
            wardName: areas.ward_name,
          });
        }
        return {
          updateOne: {
            filter: {
              platform: MarketplacePlatform.LAZADA,
              shop_id: shopId,
              platform_order_id: String(raw.order_id),
            },
            update: {
              $set: {
                'recipient.province_name': areas.province_name,
                'recipient.district_name': areas.district_name,
                'recipient.ward_name': areas.ward_name,
              },
            },
          },
        };
      });

      if (!options.dryRun && operations.length > 0) {
        const write = await this.orderModel.bulkWrite(operations, {
          ordered: false,
        });
        result.matched += write.matchedCount;
      }
      if (page.length < BACKFILL_PAGE_SIZE) break;
    }

    return result;
  }

  // Chức năng: Danh sách đơn trang Đơn hàng: lọc shop, trạng thái, bước kho, ô tìm thông minh; phân trang cursor.
  /**
   * ===================================================================
   * DANH SÁCH ĐƠN — PHÂN TRANG KIỂU CURSOR
   * ===================================================================
   * skip(N) buộc Mongo phải DUYỆT QUA N document rồi mới bỏ đi — chi
   * phí tăng TUYẾN TÍNH theo N, rất chậm ở các trang xa (vd skip(50000)).
   * Cursor dùng `created_at < before` (before = created_at của document
   * CUỐI CÙNG trang trước) — tận dụng ĐÚNG compound index (b) đã khai ở
   * order.schema.ts, chi phí KHÔNG đổi dù đang ở trang gần hay trang xa.
   */
  async listOrders(
    filter: ListOrdersFilter,
  ): Promise<{ orders: OrderDocument[]; nextCursor: string | null }> {
    const query: Record<string, unknown> = { is_active: true };

    if (filter.shopId) {
      query.shop_id = filter.shopId;
    }
    if (filter.status) {
      query.status = filter.status;
    }
    if (filter.needCancelConfirm) {
      query.need_cancel_confirm = true;
      query.is_demo = { $ne: true };
    }
    // Index thường (d) `{ consolidated_group_id: 1 }` ở order.schema.ts. KHÔNG lọc thêm
    // is_consolidated: nhóm 1 đơn có consolidated_group_id nhưng is_consolidated=false,
    // lọc thêm thì trả rỗng. ListOrdersQueryDto đã @IsMongoId() nên không tự validate ở đây.
    if (filter.consolidatedGroupId) {
      query.consolidated_group_id = new Types.ObjectId(
        filter.consolidatedGroupId,
      );
    }
    if (filter.before) {
      query.created_at = { $lt: filter.before };
    }
    // Ô tìm thông minh (orders/utils/order-search.util.ts): tên sàn, mã đơn (chứa chuỗi), mã nhóm,
    // tên người nhận bỏ dấu, SĐT.
    const search = buildOrderSearchFilter(filter.q, filter.searchGroupIds);
    if (search) query.$and = [...((query.$and as Record<string, unknown>[] | undefined) ?? []), search];

    // Lọc theo bước kho (khớp cột): trạng thái sàn thường + nhóm ở đúng bước; với "Đã hủy"/"Hoàn hàng"
    // gộp thêm đơn mà chính sàn đã hủy/hoàn (cột hiện nhãn sàn).
    if (filter.progress) {
      const { groupIds, includeUngrouped, marketplaceStatus } = filter.progress;
      const byGroup: Record<string, unknown>[] = [{ consolidated_group_id: { $in: groupIds } }];
      if (includeUngrouped) byGroup.push({ consolidated_group_id: null });
      const branches: Record<string, unknown>[] = [{ status: { $nin: MARKETPLACE_OVERRIDE_STATUSES }, $or: byGroup }];
      if (marketplaceStatus) branches.push({ status: marketplaceStatus });
      query.$and = [...((query.$and as Record<string, unknown>[] | undefined) ?? []), { $or: branches }];
    }

    // +1 để biết có "trang sau" hay không mà KHÔNG cần thêm 1 lần
    // count() riêng (count trên collection lớn cũng tốn chi phí).
    const orders = await this.orderModel
      .find(query)
      .sort({ created_at: -1 })
      .limit(filter.limit + 1);

    const hasMore = orders.length > filter.limit;
    const page = hasMore ? orders.slice(0, filter.limit) : orders;
    const lastOrder = page.at(-1);
    const nextCursor =
      hasMore && lastOrder?.created_at
        ? lastOrder.created_at.toISOString()
        : null;

    return { orders: page, nextCursor };
  }

  // Chức năng: Chi tiết 1 đơn theo id.
  /**
   * ===================================================================
   * CHI TIẾT 1 ĐƠN — GET /orders/:id
   * ===================================================================
   * Tra theo `_id` — dùng ĐÚNG index unique mặc định Mongo tự tạo cho
   * MỌI collection (`_id`), KHÔNG cần khai thêm index nào ở order.schema.ts
   * — độ phức tạp tra cứu O(log n) bất kể collection lớn cỡ nào, đây đã
   * là tối ưu nhất có thể cho truy vấn "lấy đúng 1 document theo khóa
   * chính", không có kỹ thuật nào nhanh hơn thao tác này.
   *
   * 2 lớp validate TÁCH BIỆT có chủ đích (không gộp thành 1 lỗi chung):
   *   (a) `id` sai ĐỊNH DẠNG ObjectId (vd FE gõ tay id lạ) → 400, lỗi
   *       CHẮC CHẮN do request sai, KHÔNG cần chạm Mongo để biết.
   *   (b) `id` đúng định dạng nhưng KHÔNG tồn tại/đã bị vô hiệu hóa
   *       (is_active=false) → 404, đây mới thực sự là "not found".
   * Tách 2 lỗi này giúp FE debug nhanh hơn (400 = do FE tự gõ/gửi sai,
   * 404 = dữ liệu thực sự không có) thay vì gộp chung 1 mã lỗi mơ hồ.
   */
  async findOrderDetail(id: string): Promise<OrderDocument> {
    if (!Types.ObjectId.isValid(id)) {
      throw new AppException(
        ORD_ERROR_CODES.INVALID_ORDER_ID,
        'Mã không hợp lệ.',
        HttpStatus.BAD_REQUEST,
        { id },
      );
    }

    const order = await this.orderModel.findOne({ _id: id, is_active: true });

    if (!order) {
      throw new AppException(
        ORD_ERROR_CODES.ORDER_NOT_FOUND,
        `Không tìm thấy đơn hàng với id "${id}".`,
        HttpStatus.NOT_FOUND,
        { id },
      );
    }

    return order;
  }
}
